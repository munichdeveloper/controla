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
    void successfulLoginPreservesOtherInFlightReservations() {
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), new MutableClock());
        var successful = limiter.tryAcquireLoginAttempt("alice", "192.0.2.1");
        List<AuthRateLimiter.LoginAttempt> pending = new ArrayList<>();
        for (int i = 0; i < 4; i++) pending.add(limiter.tryAcquireLoginAttempt("alice", "192.0.2.2"));
        assertThat(limiter.tryAcquireLoginAttempt("alice", "192.0.2.3").retryAfter()).isPositive();
        assertThat(limiter.loginSucceeded(successful)).isZero();
        var last = limiter.tryAcquireLoginAttempt("alice", "192.0.2.3");
        assertThat(last.retryAfter()).isZero();
        assertThat(limiter.tryAcquireLoginAttempt("alice", "192.0.2.3").retryAfter()).isPositive();
        for (var attempt : pending) assertThat(limiter.loginFailed(attempt)).isZero();
        assertThat(limiter.loginFailed(last)).isEqualTo(900);
    }

    @Test
    void distinctCaseSensitiveUsernamesDoNotResetEachOthersFailures() {
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), new MutableClock());
        for (int i = 0; i < 4; i++) fail(limiter, "alice", "192.0.2.1");
        assertThat(limiter.loginSucceeded(limiter.tryAcquireLoginAttempt("Alice", "192.0.2.1"))).isZero();
        assertThat(fail(limiter, "alice", "192.0.2.1")).isEqualTo(900);
    }

    @Test
    void failuresOutsideSlidingWindowDoNotCauseLockout() {
        MutableClock clock = new MutableClock();
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), clock);
        for (int i = 0; i < 4; i++) assertThat(fail(limiter, "alice", "192.0.2.1")).isZero();
        clock.advance(Duration.ofMinutes(15));
        for (int i = 0; i < 4; i++) assertThat(fail(limiter, "alice", "192.0.2.1")).isZero();
        assertThat(fail(limiter, "alice", "192.0.2.1")).isEqualTo(900);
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
        for (int i = 0; i < 5; i++) fail(limiter, "alice", "192.0.2.1");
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
    void cleanupAndWindowExpiryCannotDiscardInFlightReservations() {
        MutableClock clock = new MutableClock();
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), clock);
        List<AuthRateLimiter.LoginAttempt> pending = new ArrayList<>();
        for (int i = 0; i < 5; i++) pending.add(limiter.tryAcquireLoginAttempt("alice", "192.0.2.1"));
        clock.advance(Duration.ofHours(1));
        limiter.cleanUp();
        assertThat(limiter.tryAcquireLoginAttempt("alice", "192.0.2.2").retryAfter()).isPositive();
        for (int i = 0; i < 4; i++) assertThat(limiter.loginFailed(pending.get(i))).isZero();
        assertThat(limiter.loginFailed(pending.get(4))).isEqualTo(900);
    }

    @Test
    void releasedAttemptsDoNotCountAsFailuresOrLeakCapacity() {
        AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), new MutableClock());
        for (int i = 0; i < 30; i++) {
            var attempt = limiter.tryAcquireLoginAttempt("alice", "192.0.2.1");
            assertThat(attempt.retryAfter()).isZero();
            limiter.releaseLoginAttempt(attempt);
            limiter.releaseLoginAttempt(attempt); // finally is safe after recording an outcome, too
        }
        for (int i = 0; i < 4; i++) assertThat(fail(limiter, "alice", "192.0.2.1")).isZero();
        assertThat(fail(limiter, "alice", "192.0.2.1")).isEqualTo(900);
    }

    @Test
    void concurrentLoginAttemptsCannotExceedUsernameOrIpCapacity() throws Exception {
        var executor = Executors.newFixedThreadPool(8);
        try {
            for (boolean sameUsername : List.of(true, false)) {
                AuthRateLimiter limiter = new AuthRateLimiter(new AuthRateLimitProperties(), new MutableClock());
                List<Callable<AuthRateLimiter.LoginAttempt>> requests = new ArrayList<>();
                for (int i = 0; i < 40; i++) {
                    String username = sameUsername ? "alice" : "user-" + i;
                    String ip = sameUsername ? "192.0.2." + i : "192.0.2.1";
                    requests.add(() -> limiter.tryAcquireLoginAttempt(username, ip));
                }
                List<AuthRateLimiter.LoginAttempt> allowed = new ArrayList<>();
                for (var result : executor.invokeAll(requests)) {
                    var attempt = result.get();
                    if (attempt.retryAfter() == 0) allowed.add(attempt);
                    else assertThat(attempt.retryAfter()).isPositive();
                }
                assertThat(allowed).hasSize(sameUsername ? 5 : 20);
                for (int i = 0; i < allowed.size() - 1; i++) {
                    assertThat(limiter.loginFailed(allowed.get(i))).isZero();
                }
                assertThat(limiter.loginFailed(allowed.get(allowed.size() - 1))).isEqualTo(900);
            }
        } finally {
            executor.shutdownNow();
        }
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
                    assertThat(fail(limiter, "alice", "192.0.2.1")).isZero();
                    assertThat(fail(limiter, "alice", "192.0.2.1")).isEqualTo(180);
                    assertThat(fail(limiter, "bob", "192.0.2.1")).isEqualTo(180);
                    assertThat(limiter.loginRetryAfter("carol", "192.0.2.1")).isEqualTo(180);
                    assertThat(limiter.requestPasswordReset("alice@example.test", "192.0.2.1")).isZero();
                    assertThat(limiter.requestPasswordReset("alice@example.test", "192.0.2.2")).isEqualTo(240);
                    assertThat(limiter.requestPasswordReset("bob@example.test", "192.0.2.1")).isZero();
                    assertThat(limiter.requestPasswordReset("carol@example.test", "192.0.2.1")).isEqualTo(240);
                });
    }

    private long fail(AuthRateLimiter limiter, String username, String ip) {
        var attempt = limiter.tryAcquireLoginAttempt(username, ip);
        assertThat(attempt.retryAfter()).isZero();
        return limiter.loginFailed(attempt);
    }
}
