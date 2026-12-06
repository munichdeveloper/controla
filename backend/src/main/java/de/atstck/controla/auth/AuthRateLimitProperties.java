package de.atstck.controla.auth;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import org.springframework.validation.annotation.Validated;

import java.time.Duration;

@Component
@ConfigurationProperties(prefix = "controla.auth.rate-limit")
@Validated
@Data
public class AuthRateLimitProperties {
    @Min(1)
    private int loginUsernameMaxAttempts = 5;
    @Min(1)
    private int loginIpMaxAttempts = 20;
    @NotNull
    private Duration loginWindow = Duration.ofMinutes(15);
    @NotNull
    private Duration loginLockDuration = Duration.ofMinutes(15);
    @Min(1)
    private int passwordResetEmailMaxRequests = 3;
    @Min(1)
    private int passwordResetIpMaxRequests = 10;
    @NotNull
    private Duration passwordResetWindow = Duration.ofHours(1);
}
