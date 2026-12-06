package de.atstck.controla.auth;

import de.atstck.controla.user.User;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

/** Opaque, single-purpose tokens. Neither a password nor a session JWT is retained here. */
@Component
public class MfaChallengeStore {
    private final Map<String, Challenge> challenges = new HashMap<>();
    private final SecureRandom random = new SecureRandom();
    private final Clock clock;

    @Autowired
    public MfaChallengeStore() { this(Clock.systemUTC()); }

    public MfaChallengeStore(Clock clock) { this.clock = clock; }

    public synchronized String issue(User user, SecretKey derivedKey, boolean cookieRequested) {
        cleanup();
        invalidateUser(user.getId());
        if (challenges.size() >= 10_000) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Too many pending logins");
        }
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        challenges.put(hash(token), new Challenge(user, derivedKey, cookieRequested,
                clock.instant().plus(Duration.ofMinutes(5))));
        return token;
    }

    synchronized Challenge get(String token) {
        if (token == null || token.length() != 43) throw invalid();
        String hash = hash(token);
        Challenge challenge = challenges.get(hash);
        if (challenge == null) throw invalid();
        if (!clock.instant().isBefore(challenge.expiresAt)) {
            challenges.remove(hash);
            throw invalid();
        }
        return challenge;
    }

    synchronized void consume(String token, Challenge expected) {
        if (get(token) != expected || !challenges.remove(hash(token), expected)) throw invalid();
    }

    public synchronized void invalidateUser(Long userId) {
        challenges.values().removeIf(c -> Objects.equals(c.userId, userId));
    }

    @Scheduled(fixedDelay = 60_000)
    public synchronized void cleanup() {
        challenges.values().removeIf(c -> !clock.instant().isBefore(c.expiresAt));
    }

    private String hash(String token) {
        try {
            return Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired MFA login");
    }

    static final class Challenge {
        final Long userId;
        final SecretKey derivedKey;
        final boolean cookieRequested;
        private final String passwordHash;
        private final String encryptedSecret;
        private final String tenantId;
        private final String salt;
        private final Instant expiresAt;

        private Challenge(User user, SecretKey derivedKey, boolean cookieRequested, Instant expiresAt) {
            this.userId = user.getId();
            this.passwordHash = user.getPassword();
            this.encryptedSecret = user.getTotpSecret();
            this.tenantId = user.getTenantId();
            this.salt = user.getSalt();
            this.derivedKey = derivedKey;
            this.cookieRequested = cookieRequested;
            this.expiresAt = expiresAt;
        }

        boolean matches(User user) {
            return user.isEnabled() && user.isTotpEnabled()
                    && Objects.equals(passwordHash, user.getPassword())
                    && Objects.equals(encryptedSecret, user.getTotpSecret())
                    && Objects.equals(salt, user.getSalt())
                    && Objects.equals(tenantId, user.getTenantId());
        }
    }
}
