package de.atstck.controla.security;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/** In-memory sliding windows. Synchronization makes checks and reset reservations atomic. */
@Component
@EnableConfigurationProperties(AuthRateLimitProperties.class)
@Slf4j
public class AuthRateLimiter {
    private static final int MAX_ENTRIES = 10_000;
    private final Map<String, Failures> users = new LinkedHashMap<>();
    private final Map<String, Failures> ips = new LinkedHashMap<>();
    private final Map<String, Failures> resetEmails = new LinkedHashMap<>();
    private final Map<String, Failures> resetIps = new LinkedHashMap<>();
    private final AuthRateLimitProperties config;
    private final Clock clock;

    public AuthRateLimiter() { this(Clock.systemUTC()); }

    public AuthRateLimiter(Clock clock) { this(new AuthRateLimitProperties(), clock); }

    @Autowired
    public AuthRateLimiter(AuthRateLimitProperties config) { this(config, Clock.systemUTC()); }

    public AuthRateLimiter(AuthRateLimitProperties config, Clock clock) {
        config.validate();
        this.config = config;
        this.clock = clock;
    }

    /** Compatibility entry points shared with second-factor verification. */
    public synchronized void checkAllowed(String username) {
        rejectIfLimited(username, "unknown", remaining(users, username, config.getLoginWindow()));
    }

    public synchronized void failed(String username) {
        recordFailure(users, username, config.getLoginUsernameMaxAttempts());
    }

    public synchronized void checkAllowed(String username, String ip) {
        rejectIfLimited(username, ip, Math.max(remaining(users, username, config.getLoginWindow()),
                remaining(ips, ip, config.getLoginWindow())));
    }

    /** The threshold failure itself returns 429; blocked attempts never prolong the lock. */
    public synchronized void failed(String username, String ip) {
        recordFailure(users, username, config.getLoginUsernameMaxAttempts());
        recordFailure(ips, ip, config.getLoginIpMaxAttempts());
        checkAllowed(username, ip);
    }

    public synchronized void succeeded(String username) { users.remove(username); }

    public synchronized void requestPasswordReset(String email, String ip) {
        String key = email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
        long wait = Math.max(quotaRemaining(resetEmails, key, config.getResetEmailMaxRequests()),
                quotaRemaining(resetIps, ip, config.getResetIpMaxRequests()));
        rejectIfLimited(email, ip, wait);
        state(resetEmails, key, config.getResetWindow()).attempts.addLast(clock.instant());
        state(resetIps, ip, config.getResetWindow()).attempts.addLast(clock.instant());
    }

    private void recordFailure(Map<String, Failures> table, String key, int limit) {
        Failures state = state(table, key, config.getLoginWindow());
        if (state.blockedUntil != null) return;
        state.attempts.addLast(clock.instant());
        if (state.attempts.size() >= limit) state.blockedUntil = clock.instant().plus(config.getLoginLockDuration());
    }

    private long remaining(Map<String, Failures> table, String key, Duration window) {
        Failures state = current(table, key, window);
        return state == null || state.blockedUntil == null ? 0 : secondsUntil(state.blockedUntil);
    }

    private long quotaRemaining(Map<String, Failures> table, String key, int limit) {
        Failures state = current(table, key, config.getResetWindow());
        return state == null || state.attempts.size() < limit ? 0
                : secondsUntil(state.attempts.getFirst().plus(config.getResetWindow()));
    }

    private long secondsUntil(Instant end) {
        return Math.max(1, (Duration.between(clock.instant(), end).toMillis() + 999) / 1000);
    }

    private Failures current(Map<String, Failures> table, String key, Duration window) {
        Failures state = table.get(key);
        if (state == null) return null;
        if (state.blockedUntil != null) {
            if (clock.instant().isBefore(state.blockedUntil)) return state;
            table.remove(key);
            return null;
        }
        Instant cutoff = clock.instant().minus(window);
        while (!state.attempts.isEmpty() && !state.attempts.getFirst().isAfter(cutoff)) state.attempts.removeFirst();
        if (state.attempts.isEmpty()) {
            table.remove(key);
            return null;
        }
        return state;
    }

    private Failures state(Map<String, Failures> table, String key, Duration window) {
        Failures state = current(table, key, window);
        if (state != null) return state;
        if (table.size() >= MAX_ENTRIES) {
            // First reclaim expired state, then bound memory even under a stream of distinct identifiers.
            for (String tracked : table.keySet().toArray(String[]::new)) current(table, tracked, window);
            if (table.size() >= MAX_ENTRIES) table.remove(table.keySet().iterator().next());
        }
        state = new Failures();
        table.put(key, state);
        return state;
    }

    synchronized int trackedUsers() { return users.size(); }

    private void rejectIfLimited(String username, String ip, long seconds) {
        if (seconds == 0) return;
        log.warn("Authentication request throttled: username={} ip={}", logValue(username), logValue(ip));
        throw new LimitedException(seconds);
    }

    private String logValue(String value) {
        return value == null ? "" : value.replaceAll("[\\r\\n\\t]", "_").substring(0, Math.min(value.length(), 255));
    }

    private static final class Failures {
        private final Deque<Instant> attempts = new ArrayDeque<>();
        private Instant blockedUntil;
    }

    private static final class LimitedException extends ResponseStatusException {
        private final HttpHeaders headers = new HttpHeaders();

        private LimitedException(long seconds) {
            super(HttpStatus.TOO_MANY_REQUESTS, "Too many authentication attempts");
            headers.set(HttpHeaders.RETRY_AFTER, Long.toString(seconds));
            headers.setCacheControl("no-store");
        }

        @Override
        public HttpHeaders getHeaders() { return headers; }
    }
}
