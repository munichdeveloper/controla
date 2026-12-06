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

    /** Returns zero if allowed, otherwise the Retry-After value in whole seconds (rounded up). */
    public synchronized long loginRetryAfter(String username, String ip) {
        Instant now = clock.instant();
        return Math.max(loginUsernames.retryAfter(username, now), loginIps.retryAfter(ip, now));
    }

    /** The failure reaching either threshold immediately starts the lock, including its 429 response. */
    public synchronized long loginFailed(String username, String ip) {
        Instant now = clock.instant();
        loginUsernames.record(username, now);
        loginIps.record(ip, now);
        return Math.max(loginUsernames.retryAfter(username, now), loginIps.retryAfter(ip, now));
    }

    /** Recheck before issuing a session: an in-flight login must not clear a newly imposed lock. */
    public synchronized long loginSucceeded(String username, String ip) {
        long retryAfter = loginRetryAfter(username, ip);
        if (retryAfter == 0) loginUsernames.entries.remove(username);
        return retryAfter;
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
                return !now.isBefore(entry.blockedUntil);
            }
            Instant cutoff = now.minus(window);
            while (!entry.attempts.isEmpty() && !entry.attempts.peekFirst().isAfter(cutoff)) {
                entry.attempts.removeFirst();
            }
            return entry.attempts.isEmpty();
        }

        private long retryAfter(String key, Instant now) {
            Entry entry = current(key, now);
            if (entry == null) return 0;
            Instant retryAt = entry.blockedUntil;
            if (retryAt == null && entry.attempts.size() >= limit) {
                retryAt = entry.attempts.peekFirst().plus(window);
            }
            if (retryAt == null) return 0;
            Duration remaining = Duration.between(now, retryAt);
            return Math.max(1, remaining.getSeconds() + (remaining.getNano() > 0 ? 1 : 0));
        }

        private void record(String key, Instant now) {
            Entry entry = current(key, now);
            if (entry == null) {
                entry = new Entry();
                entries.put(key, entry);
            }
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
    }
}
