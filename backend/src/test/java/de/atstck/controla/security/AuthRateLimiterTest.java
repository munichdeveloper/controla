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
}
