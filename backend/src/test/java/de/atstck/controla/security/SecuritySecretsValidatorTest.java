package de.atstck.controla.security;

import org.junit.jupiter.api.Test;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.mock.env.MockPropertySource;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SecuritySecretsValidatorTest {
    private static final String JWT = "a".repeat(32);
    private static final String MASTER = "b".repeat(32);
    private static final String OLD_JWT = "controla-secret-key-min-32-chars-required-for-security";
    private static final String OLD_MASTER = "change-me-to-a-very-secure-random-string-32-chars";

    @Test
    void acceptsValidDistinctValues() {
        assertThatCode(() -> SecuritySecretsValidator.validate(JWT, MASTER)).doesNotThrowAnyException();
    }

    @Test
    void rejectsMissingOrEmptyValues() {
        assertFails(null, MASTER, "JWT_SECRET");
        assertFails("", MASTER, "JWT_SECRET");
        assertFails("   ", MASTER, "JWT_SECRET");
        assertFails(JWT, null, "CONTROLA_SECURITY_MASTER_KEY");
        assertFails(JWT, "", "CONTROLA_SECURITY_MASTER_KEY");
    }

    @Test
    void rejectsTooShortValues() {
        assertFails("c".repeat(31), MASTER, "JWT_SECRET");
        assertFails(JWT, "d".repeat(31), "CONTROLA_SECURITY_MASTER_KEY");
    }

    @Test
    void rejectsFormerBuiltInDefaults() {
        assertFails(OLD_JWT, MASTER, "JWT_SECRET");
        assertFails(JWT, OLD_MASTER, "CONTROLA_SECURITY_MASTER_KEY");
    }

    @Test
    void rejectsEqualValues() {
        assertFails(JWT, JWT, "must not have the same value");
    }

    @Test
    void messageNamesVariablesAndHintButNeverTheValue() {
        String secretLike = "short-secret-value-xyz";
        assertThatThrownBy(() -> SecuritySecretsValidator.validate(secretLike, OLD_MASTER))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("JWT_SECRET")
                .hasMessageContaining("CONTROLA_SECURITY_MASTER_KEY")
                .hasMessageContaining("openssl rand -hex 32")
                .hasMessageNotContaining(secretLike)
                .hasMessageNotContaining(OLD_MASTER);
        assertThatThrownBy(() -> SecuritySecretsValidator.validate(OLD_JWT, JWT))
                .hasMessageNotContaining(OLD_JWT).hasMessageNotContaining(JWT);
        assertThatThrownBy(() -> SecuritySecretsValidator.validate(JWT, JWT)).hasMessageNotContaining(JWT);
    }

    @Test
    void startupHookFailsForUnresolvedPlaceholdersAndPassesForValidEnvironment() {
        SecuritySecretsValidator validator = new SecuritySecretsValidator();
        StandardEnvironment missing = new StandardEnvironment();
        missing.getPropertySources().addFirst(new MockPropertySource()
                .withProperty("jwt.secret", "${UNSET_JWT_SECRET_FOR_TEST}")
                .withProperty("controla.security.master-key", "${UNSET_MASTER_KEY_FOR_TEST}"));
        assertThatThrownBy(() -> validator.postProcessEnvironment(missing, null))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("JWT_SECRET is missing")
                .hasMessageContaining("CONTROLA_SECURITY_MASTER_KEY is missing");

        StandardEnvironment valid = new StandardEnvironment();
        valid.getPropertySources().addFirst(new MockPropertySource()
                .withProperty("jwt.secret", JWT)
                .withProperty("controla.security.master-key", MASTER));
        assertThatCode(() -> validator.postProcessEnvironment(valid, null)).doesNotThrowAnyException();
    }

    private static void assertFails(String jwt, String master, String expectedMessagePart) {
        assertThatThrownBy(() -> SecuritySecretsValidator.validate(jwt, master))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining(expectedMessagePart);
    }
}
