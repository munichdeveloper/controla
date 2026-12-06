package de.atstck.controla.security;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

/** Shared per-user failure budget for password and second-factor verification. */
@Component
public class AuthRateLimiter {
    private static final Duration WINDOW = Duration.ofMinutes(15);
    private static final int MAX_TRACKED_USERS = 10_000;
    /** Insertion order = age: when the table is full, the oldest entry makes room, never a lock for everyone. */
    private final Map<String, Failures> failures = new LinkedHashMap<>();
    private final Clock clock;

    @Autowired
    public AuthRateLimiter() { this(Clock.systemUTC()); }

    public AuthRateLimiter(Clock clock) { this.clock = clock; }

    public synchronized void checkAllowed(String username) {
        Failures state = failures.get(username);
        if (state != null && !clock.instant().isBefore(state.expiresAt)) {
            failures.remove(username);
            state = null;
        }
        if (state != null && state.count >= 5) throw limited();
    }

    public synchronized void failed(String username) {
        checkAllowed(username);
        if (!failures.containsKey(username) && failures.size() >= MAX_TRACKED_USERS) makeRoom();
        Failures state = failures.computeIfAbsent(username,
                ignored -> new Failures(clock.instant().plus(WINDOW)));
        state.count++;
    }

    public synchronized void succeeded(String username) { failures.remove(username); }

    /** Drops expired entries; if the table is still full, drops the oldest one. */
    private void makeRoom() {
        failures.values().removeIf(f -> !clock.instant().isBefore(f.expiresAt));
        if (failures.size() < MAX_TRACKED_USERS) return;
        Iterator<String> oldest = failures.keySet().iterator();
        oldest.next();
        oldest.remove();
    }

    int trackedUsers() { return failures.size(); }

    private ResponseStatusException limited() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many authentication attempts");
    }

    private static final class Failures {
        private int count;
        private final Instant expiresAt;
        private Failures(Instant expiresAt) { this.expiresAt = expiresAt; }
    }
}
