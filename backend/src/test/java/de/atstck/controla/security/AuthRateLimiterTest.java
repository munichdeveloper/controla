package de.atstck.controla.security;

import de.atstck.controla.testing.MutableClock;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.*;

class AuthRateLimiterTest {
    @Test
    void lockStartsAtThresholdRatherThanFirstFailureAndIsNotExtendedByRetries() {
        MutableClock clock = new MutableClock(Instant.EPOCH);
        AuthRateLimiter limiter = new AuthRateLimiter(clock);
        limiter.failed("alice");
        clock.advance(Duration.ofMinutes(14));
        for (int i = 0; i < 4; i++) limiter.failed("alice");
        clock.advance(Duration.ofMinutes(1));
        assertThatThrownBy(() -> limiter.checkAllowed("alice"))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getHeaders().getFirst("Retry-After")).isEqualTo("840"));
        clock.advance(Duration.ofMinutes(14));
        limiter.checkAllowed("alice");
    }

    @Test
    void failuresOutsideSlidingWindowDoNotCount() {
        MutableClock clock = new MutableClock(Instant.EPOCH);
        AuthRateLimiter limiter = new AuthRateLimiter(clock);
        for (int i = 0; i < 4; i++) limiter.failed("alice");
        clock.advance(Duration.ofMinutes(15));
        limiter.failed("alice");
        limiter.checkAllowed("alice");
    }

    @Test
    void successDoesNotClearTheIpBudget() {
        AuthRateLimitProperties properties = new AuthRateLimitProperties();
        properties.setLoginIpMaxAttempts(2);
        AuthRateLimiter limiter = new AuthRateLimiter(properties, new MutableClock(Instant.EPOCH));
        limiter.failed("alice", "192.0.2.1");
        limiter.succeeded("alice");
        assertThatThrownBy(() -> limiter.failed("bob", "192.0.2.1")).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> limiter.checkAllowed("alice", "192.0.2.1")).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void settingsBindFromPropertiesAndControlAllBudgetsAndDurations() {
        new ApplicationContextRunner().withUserConfiguration(AuthRateLimiter.class)
                .withPropertyValues("controla.auth.rate-limit.login-username-max-attempts=2",
                        "controla.auth.rate-limit.login-ip-max-attempts=3",
                        "controla.auth.rate-limit.login-window=10s",
                        "controla.auth.rate-limit.login-lock-duration=30s",
                        "controla.auth.rate-limit.reset-email-max-requests=1",
                        "controla.auth.rate-limit.reset-ip-max-requests=2",
                        "controla.auth.rate-limit.reset-window=1m")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    AuthRateLimitProperties settings = context.getBean(AuthRateLimitProperties.class);
                    assertThat(settings.getLoginWindow()).isEqualTo(Duration.ofSeconds(10));
                    MutableClock clock = new MutableClock(Instant.EPOCH);
                    AuthRateLimiter limiter = new AuthRateLimiter(settings, clock);
                    limiter.failed("alice", "192.0.2.1");
                    assertThatThrownBy(() -> limiter.failed("alice", "192.0.2.1"))
                            .isInstanceOfSatisfying(ResponseStatusException.class,
                                    e -> assertThat(e.getHeaders().getFirst("Retry-After")).isEqualTo("30"));
                    clock.advance(Duration.ofSeconds(30));
                    limiter.checkAllowed("alice", "192.0.2.1");
                    limiter.failed("alice", "192.0.2.1");
                    limiter.failed("bob", "192.0.2.1");
                    assertThatThrownBy(() -> limiter.failed("charlie", "192.0.2.1"))
                            .isInstanceOf(ResponseStatusException.class);
                    limiter.requestPasswordReset("alice@example.test", "192.0.2.1");
                    assertThatThrownBy(() -> limiter.requestPasswordReset("alice@example.test", "192.0.2.2"))
                            .isInstanceOfSatisfying(ResponseStatusException.class,
                                    e -> assertThat(e.getHeaders().getFirst("Retry-After")).isEqualTo("60"));
                    limiter.requestPasswordReset("bob@example.test", "192.0.2.1");
                    assertThatThrownBy(() -> limiter.requestPasswordReset("charlie@example.test", "192.0.2.1"))
                            .isInstanceOf(ResponseStatusException.class);
                    clock.advance(Duration.ofMinutes(1));
                    limiter.requestPasswordReset("alice@example.test", "192.0.2.1");
                });
    }

    @Test
    void rejectsInvalidSettings() {
        AuthRateLimitProperties properties = new AuthRateLimitProperties();
        properties.setLoginWindow(Duration.ZERO);
        assertThatThrownBy(() -> new AuthRateLimiter(properties)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void locksAfterFiveFailuresAndExpiresWithoutAffectingOtherUsers() {
        MutableClock clock = new MutableClock(Instant.EPOCH);
        AuthRateLimiter limiter = new AuthRateLimiter(clock);
        for (int i = 0; i < 5; i++) {
            limiter.checkAllowed("alice");
            limiter.failed("alice");
        }
        assertThatThrownBy(() -> limiter.checkAllowed("alice"))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode().value()).isEqualTo(429));
        limiter.checkAllowed("bob");
        clock.advance(Duration.ofMinutes(15));
        limiter.checkAllowed("alice");
        limiter.failed("alice");
        limiter.succeeded("alice");
        for (int i = 0; i < 5; i++) limiter.failed("alice");
        assertThatThrownBy(() -> limiter.checkAllowed("alice")).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void aFullTableNeverLocksOutUninvolvedUsers() {
        MutableClock clock = new MutableClock(Instant.EPOCH);
        AuthRateLimiter limiter = new AuthRateLimiter(clock);
        for (int i = 0; i < 10_000; i++) limiter.failed("random-" + i);
        assertThat(limiter.trackedUsers()).isEqualTo(10_000);

        limiter.checkAllowed("alice");
        limiter.failed("alice");
        assertThat(limiter.trackedUsers()).isEqualTo(10_000);
        for (int i = 10_000; i < 20_000; i++) limiter.failed("random-" + i);
        limiter.checkAllowed("bob");
        limiter.succeeded("bob");
        assertThat(limiter.trackedUsers()).isLessThanOrEqualTo(10_000);
    }
}
