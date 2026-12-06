package de.atstck.controla.auth;

import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.autoconfigure.context.ConfigurationPropertiesAutoConfiguration;
import org.springframework.boot.autoconfigure.validation.ValidationAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;

class AuthRateLimiterTest {
    @Test
    void successfulInFlightLoginCannotClearALockImposedWhileItWasAuthenticating() {
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), new MutableClock());
        assertThat(limiter.loginRetryAfter("alice", "192.0.2.1")).isZero();
        for (int i = 0; i < 5; i++) limiter.loginFailed("alice", "192.0.2.2");
        assertThat(limiter.loginSucceeded("alice", "192.0.2.1")).isEqualTo(900);
        assertThat(limiter.loginRetryAfter("alice", "192.0.2.1")).isEqualTo(900);
    }

    @Test
    void distinctCaseSensitiveUsernamesDoNotResetEachOthersFailures() {
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), new MutableClock());
        for (int i = 0; i < 4; i++) limiter.loginFailed("alice", "192.0.2.1");
        assertThat(limiter.loginSucceeded("Alice", "192.0.2.1")).isZero();
        assertThat(limiter.loginFailed("alice", "192.0.2.1")).isEqualTo(900);
    }

    @Test
    void failuresOutsideSlidingWindowDoNotCauseLockout() {
        MutableClock clock = new MutableClock();
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), clock);
        for (int i = 0; i < 4; i++) assertThat(limiter.loginFailed("alice", "192.0.2.1")).isZero();
        clock.advance(Duration.ofMinutes(15));
        for (int i = 0; i < 4; i++) assertThat(limiter.loginFailed("alice", "192.0.2.1")).isZero();
        assertThat(limiter.loginFailed("alice", "192.0.2.1")).isEqualTo(900);
    }

    @Test
    void resetUsesRollingHourAndNormalizesEmailIdentity() {
        MutableClock clock = new MutableClock();
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), clock);
        assertThat(limiter.requestPasswordReset("Alice@Example.test", "192.0.2.1")).isZero();
        clock.advance(Duration.ofMinutes(30));
        assertThat(limiter.requestPasswordReset("alice@example.test", "192.0.2.1")).isZero();
        assertThat(limiter.requestPasswordReset(" alice@example.test ", "192.0.2.1")).isZero();
        assertThat(limiter.requestPasswordReset("alice@example.test", "192.0.2.2")).isEqualTo(1800);
        clock.advance(Duration.ofMinutes(30));
        assertThat(limiter.requestPasswordReset("alice@example.test", "192.0.2.2")).isZero();
        assertThat(limiter.requestPasswordReset("alice@example.test", "192.0.2.2")).isEqualTo(1800);
    }

    @Test
    void cleanupPreservesActiveLocksAndRemovesExpiredEntries() {
        MutableClock clock = new MutableClock();
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), clock);
        for (int i = 0; i < 5; i++) limiter.loginFailed("alice", "192.0.2.1");
        for (int i = 0; i < 3; i++) limiter.requestPasswordReset("alice@example.test", "192.0.2.1");
        clock.advance(Duration.ofMinutes(1));
        limiter.cleanUp();
        assertThat(limiter.loginRetryAfter("alice", "192.0.2.1")).isEqualTo(840);
        assertThat(limiter.requestPasswordReset("alice@example.test", "192.0.2.1")).isEqualTo(3540);
        clock.advance(Duration.ofHours(1));
        limiter.cleanUp();
        assertThat(limiter.loginRetryAfter("alice", "192.0.2.1")).isZero();
        assertThat(limiter.requestPasswordReset("alice@example.test", "192.0.2.1")).isZero();
    }

    @Test
    void concurrentResetRequestsCannotExceedEmailQuota() throws Exception {
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties());
        var executor = Executors.newFixedThreadPool(8);
        try {
            List<Callable<Long>> requests = new ArrayList<>();
            for (int i = 0; i < 20; i++) {
                requests.add(() -> limiter.requestPasswordReset("alice@example.test", "192.0.2.1"));
            }
            int allowed = 0;
            for (Future<Long> result : executor.invokeAll(requests)) {
                if (result.get() == 0) allowed++;
            }
            assertThat(allowed).isEqualTo(3);
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void allLimitsAndDurationsCanBeConfiguredThroughProperties() {
        new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(ConfigurationPropertiesAutoConfiguration.class,
                        ValidationAutoConfiguration.class))
                .withUserConfiguration(AuthRateLimitProperties.class, AuthRateLimiter.class, ClientIpResolver.class)
                .withPropertyValues(
                        "controla.auth.rate-limit.login-username-max-attempts=2",
                        "controla.auth.rate-limit.login-ip-max-attempts=3",
                        "controla.auth.rate-limit.login-window=2m",
                        "controla.auth.rate-limit.login-lock-duration=3m",
                        "controla.auth.rate-limit.password-reset-email-max-requests=1",
                        "controla.auth.rate-limit.password-reset-ip-max-requests=2",
                        "controla.auth.rate-limit.password-reset-window=4m")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    AuthRateLimitProperties properties = context.getBean(AuthRateLimitProperties.class);
                    assertThat(properties.getLoginWindow()).isEqualTo(Duration.ofMinutes(2));
                    AuthRateLimiter limiter = new AuthRateLimiter(properties, new MutableClock());
                    assertThat(limiter.loginFailed("alice", "192.0.2.1")).isZero();
                    assertThat(limiter.loginFailed("alice", "192.0.2.1")).isEqualTo(180);
                    assertThat(limiter.loginFailed("bob", "192.0.2.1")).isEqualTo(180);
                    assertThat(limiter.loginRetryAfter("carol", "192.0.2.1")).isEqualTo(180);
                    assertThat(limiter.requestPasswordReset("alice@example.test", "192.0.2.1")).isZero();
                    assertThat(limiter.requestPasswordReset("alice@example.test", "192.0.2.2")).isEqualTo(240);
                    assertThat(limiter.requestPasswordReset("bob@example.test", "192.0.2.1")).isZero();
                    assertThat(limiter.requestPasswordReset("carol@example.test", "192.0.2.1")).isEqualTo(240);
                });
    }
}
