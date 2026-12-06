package de.atstck.controla.security;

import de.atstck.controla.testing.MutableClock;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.*;

class AuthRateLimiterTest {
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
