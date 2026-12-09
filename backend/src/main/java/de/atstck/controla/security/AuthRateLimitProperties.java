package de.atstck.controla.security;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

@Data
@ConfigurationProperties("controla.auth.rate-limit")
public class AuthRateLimitProperties {
    private int loginUsernameMaxAttempts = 5;
    private int loginIpMaxAttempts = 20;
    private Duration loginWindow = Duration.ofMinutes(15);
    private Duration loginLockDuration = Duration.ofMinutes(15);
    private int resetEmailMaxRequests = 3;
    private int resetIpMaxRequests = 10;
    private Duration resetWindow = Duration.ofHours(1);

    void validate() {
        if (loginUsernameMaxAttempts < 1 || loginIpMaxAttempts < 1
                || resetEmailMaxRequests < 1 || resetIpMaxRequests < 1
                || !positive(loginWindow) || !positive(loginLockDuration) || !positive(resetWindow)) {
            throw new IllegalArgumentException("Authentication rate limits and durations must be positive");
        }
    }

    private boolean positive(Duration duration) {
        return duration != null && !duration.isNegative() && !duration.isZero();
    }
}
