package de.atstck.controla.auth;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** Single-instance, in-memory limits. All operations on both dimensions are atomic. */
@Service
public class AuthRateLimiter {
    private final Clock clock;
    private final Counter loginUsernames;
    private final Counter loginIps;
    private final Counter resetEmails;
    private final Counter resetIps;

    @Autowired
    public AuthRateLimiter(AuthRateLimitProperties properties) {
        this(properties, Clock.systemUTC());
    }

    public AuthRateLimiter(AuthRateLimitProperties properties, Clock clock) {
        this.clock = clock;
        loginUsernames = new Counter(properties.getLoginUsernameMaxAttempts(),
                properties.getLoginWindow(), properties.getLoginLockDuration());
        loginIps = new Counter(properties.getLoginIpMaxAttempts(),
                properties.getLoginWindow(), properties.getLoginLockDuration());
        resetEmails = new Counter(properties.getPasswordResetEmailMaxRequests(),
                properties.getPasswordResetWindow(), null);
        resetIps = new Counter(properties.getPasswordResetIpMaxRequests(),
                properties.getPasswordResetWindow(), null);
    }

    /** Counts failures and in-flight authentications together, before any password work starts. */
    public synchronized LoginAttempt tryAcquireLoginAttempt(String username, String ip) {
        Instant now = clock.instant();
        long retryAfter = Math.max(loginUsernames.retryAfter(username, now), loginIps.retryAfter(ip, now));
        if (retryAfter > 0) return new LoginAttempt(null, null, retryAfter);
        return new LoginAttempt(loginUsernames.reserve(username, now), loginIps.reserve(ip, now), 0);
    }

    /** Returns zero if allowed, otherwise the Retry-After value in whole seconds (rounded up). */
    public synchronized long loginRetryAfter(String username, String ip) {
        Instant now = clock.instant();
        return Math.max(loginUsernames.retryAfter(username, now), loginIps.retryAfter(ip, now));
    }

    /** The failure reaching either threshold immediately starts the lock, including its 429 response. */
    public synchronized long loginFailed(LoginAttempt attempt) {
        releaseLoginAttempt(attempt);
        Instant now = clock.instant();
        loginUsernames.record(attempt.username, now);
        loginIps.record(attempt.ip, now);
        // Pending work alone does not turn an ordinary failed attempt into a full lock.
        return Math.max(loginUsernames.lockRetryAfter(attempt.username, now),
                loginIps.lockRetryAfter(attempt.ip, now));
    }

    /** Recheck before issuing a session: an in-flight login must not clear a newly imposed lock. */
    public synchronized long loginSucceeded(LoginAttempt attempt) {
        releaseLoginAttempt(attempt);
        Instant now = clock.instant();
        long retryAfter = Math.max(loginUsernames.lockRetryAfter(attempt.username, now),
                loginIps.lockRetryAfter(attempt.ip, now));
        // Preserve reservations belonging to other requests when clearing failures.
        if (retryAfter == 0) attempt.username.attempts.clear();
        return retryAfter;
    }

    /** Always called in finally, including on infrastructure errors; never counts as a failure. */
    public synchronized void releaseLoginAttempt(LoginAttempt attempt) {
        if (!attempt.released && attempt.retryAfter == 0) {
            attempt.username.inFlight--;
            attempt.ip.inFlight--;
            attempt.released = true;
        }
    }

    /** Reserves an allowed request before mail is sent; rejected requests never extend the window. */
    public synchronized long requestPasswordReset(String email, String ip) {
        Instant now = clock.instant();
        String key = email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
        long retryAfter = Math.max(resetEmails.retryAfter(key, now), resetIps.retryAfter(ip, now));
        if (retryAfter == 0) {
            resetEmails.record(key, now);
            resetIps.record(ip, now);
        }
        return retryAfter;
    }

    @Scheduled(fixedDelay = 60_000)
    public synchronized void cleanUp() {
        Instant now = clock.instant();
        loginUsernames.cleanUp(now);
        loginIps.cleanUp(now);
        resetEmails.cleanUp(now);
        resetIps.cleanUp(now);
    }

    public static final class LoginAttempt {
        private final Entry username;
        private final Entry ip;
        private final long retryAfter;
        private boolean released;

        private LoginAttempt(Entry username, Entry ip, long retryAfter) {
            this.username = username;
            this.ip = ip;
            this.retryAfter = retryAfter;
        }

        public long retryAfter() {
            return retryAfter;
        }
    }

    private static final class Counter {
        private final Map<String, Entry> entries = new HashMap<>();
        private final int limit;
        private final Duration window;
        private final Duration lockDuration;

        private Counter(int limit, Duration window, Duration lockDuration) {
            if (limit < 1 || window == null || window.isNegative() || window.isZero()
                    || (lockDuration != null && (lockDuration.isNegative() || lockDuration.isZero()))) {
                throw new IllegalArgumentException("Auth rate limits and durations must be positive");
            }
            this.limit = limit;
            this.window = window;
            this.lockDuration = lockDuration;
        }

        private Entry current(String key, Instant now) {
            Entry entry = entries.get(key);
            if (entry != null && expired(entry, now)) {
                entries.remove(key);
                return null;
            }
            return entry;
        }

        private boolean expired(Entry entry, Instant now) {
            if (entry.blockedUntil != null) {
                if (now.isBefore(entry.blockedUntil)) return false;
                entry.blockedUntil = null;
            }
            Instant cutoff = now.minus(window);
            while (!entry.attempts.isEmpty() && !entry.attempts.peekFirst().isAfter(cutoff)) {
                entry.attempts.removeFirst();
            }
            return entry.attempts.isEmpty() && entry.inFlight == 0;
        }

        private long retryAfter(String key, Instant now) {
            Entry entry = current(key, now);
            if (entry == null) return 0;
            long locked = lockRetryAfter(entry, now);
            if (locked > 0) return locked;
            if (entry.attempts.size() + entry.inFlight >= limit) {
                // Reservations are released when authentication finishes. Retry soon;
                // only confirmed failures impose the configured lock duration.
                if (entry.inFlight > 0) return 1;
                return secondsUntil(now, entry.attempts.peekFirst().plus(window));
            }
            return 0;
        }

        private long lockRetryAfter(Entry entry, Instant now) {
            expired(entry, now);
            return entry.blockedUntil == null ? 0 : secondsUntil(now, entry.blockedUntil);
        }

        private static long secondsUntil(Instant now, Instant retryAt) {
            Duration remaining = Duration.between(now, retryAt);
            return Math.max(1, remaining.getSeconds() + (remaining.getNano() > 0 ? 1 : 0));
        }

        private Entry entry(String key, Instant now) {
            Entry entry = current(key, now);
            if (entry == null) {
                entry = new Entry();
                entries.put(key, entry);
            }
            return entry;
        }

        private Entry reserve(String key, Instant now) {
            Entry entry = entry(key, now);
            entry.inFlight++;
            return entry;
        }

        private void record(String key, Instant now) {
            record(entry(key, now), now);
        }

        private void record(Entry entry, Instant now) {
            expired(entry, now);
            if (entry.blockedUntil != null || entry.attempts.size() >= limit) return;
            entry.attempts.addLast(now);
            if (lockDuration != null && entry.attempts.size() >= limit) {
                entry.blockedUntil = now.plus(lockDuration);
                entry.attempts.clear();
            }
        }

        private void cleanUp(Instant now) {
            entries.values().removeIf(entry -> expired(entry, now));
        }
    }

    private static final class Entry {
        private final ArrayDeque<Instant> attempts = new ArrayDeque<>();
        private Instant blockedUntil;
        private int inFlight;
    }
}
