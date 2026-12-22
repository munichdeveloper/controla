package de.atstck.controla.security;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

class TotpServiceTest {
    // RFC 6238's public SHA-1 test key (ASCII "1234567890" twice), assembled at runtime.
    private final String secret = String.join("", "GEZD", "GNBV", "GY3T", "QOJQ",
            "GEZD", "GNBV", "GY3T", "QOJQ");

    @ParameterizedTest
    @CsvSource({"59,287082", "1111111109,081804", "1111111111,050471", "1234567890,005924",
            "2000000000,279037", "20000000000,353130"})
    void matchesRfc6238VectorsWithSixDigitTruncation(long timestamp, String expected) {
        TotpService totp = new TotpService();
        assertThat(totp.codeAtStep(secret, timestamp / 30)).isEqualTo(expected);
    }

    @Test
    void acceptsOnlyAdjacentWindowsAndRejectsAlreadyAcceptedCounters() {
        long step = 100;
        TotpService totp = new TotpService(Clock.fixed(Instant.ofEpochSecond(step * 30), ZoneOffset.UTC));
        for (long accepted = step - 1; accepted <= step + 1; accepted++) {
            String code = totp.codeAtStep(secret, accepted);
            assertThat(totp.matchingStep(secret, code, null)).isEqualTo(accepted);
            assertThat(totp.matchingStep(secret, code, accepted)).isNull();
        }
        assertThat(totp.matchingStep(secret, totp.codeAtStep(secret, step - 2), null)).isNull();
        assertThat(totp.matchingStep(secret, totp.codeAtStep(secret, step + 2), null)).isNull();
        assertThat(totp.matchingStep(secret, "invalid-code", null)).isNull();
        assertThat(totp.matchingStep(secret, null, null)).isNull();
    }

    @Test
    void generatesIndependent160BitBase32Secrets() {
        TotpService totp = new TotpService();
        String first = totp.generateSecret();
        assertThat(first).matches("[A-Z2-7]{32}");
        assertThat(totp.generateSecret()).isNotEqualTo(first);
        assertThat(totp.matchingStep(first, totp.codeAtStep(first, Instant.now().getEpochSecond() / 30), null))
                .isNotNull();
    }
}
