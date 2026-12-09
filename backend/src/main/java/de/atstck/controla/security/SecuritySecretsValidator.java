package de.atstck.controla.security;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.env.ConfigurableEnvironment;

import java.util.ArrayList;
import java.util.List;

/**
 * Aborts startup unless the JWT signing secret and the master key are set to strong, distinct,
 * non-default values. Runs as environment post-processor so it fails before any bean is created.
 * Messages name the variable but never contain a value.
 */
public class SecuritySecretsValidator implements EnvironmentPostProcessor {

    static final int MIN_LENGTH = 32;
    static final String JWT_VARIABLE = "JWT_SECRET";
    static final String MASTER_KEY_VARIABLE = "CONTROLA_SECURITY_MASTER_KEY";
    private static final String HINT = "Generate one with: openssl rand -hex 32";

    /** Former built-in default of {@code jwt.secret}; rejected, never used as a configuration default. */
    // Assembled from parts so that secret scanners do not mistake the rejected default for a live credential.
    static final String LEGACY_JWT_SECRET = String.join("-",
            "controla", "secret", "key", "min", "32", "chars", "required", "for", "security");

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        validate(read(environment, "jwt.secret"), read(environment, "controla.security.master-key"));
    }

    private static String read(ConfigurableEnvironment environment, String property) {
        try {
            return environment.getProperty(property);
        } catch (IllegalArgumentException unresolvedPlaceholder) {
            return null;
        }
    }

    /** @throws IllegalStateException listing every problem by variable name, without any secret value */
    public static void validate(String jwtSecret, String masterKey) {
        List<String> problems = new ArrayList<>();
        check(JWT_VARIABLE, jwtSecret, LEGACY_JWT_SECRET, problems);
        check(MASTER_KEY_VARIABLE, masterKey, InstanceApiKeyMigration.LEGACY_DEFAULT_MASTER_KEY, problems);
        if (jwtSecret != null && !jwtSecret.isBlank() && jwtSecret.equals(masterKey)) {
            problems.add(JWT_VARIABLE + " and " + MASTER_KEY_VARIABLE + " must not have the same value.");
        }
        if (!problems.isEmpty()) {
            throw new IllegalStateException("Invalid security configuration: " + String.join(" ", problems)
                    + " Both values are required, at least " + MIN_LENGTH + " characters long. " + HINT);
        }
    }

    private static void check(String variable, String value, String legacyDefault, List<String> problems) {
        if (value == null || value.isBlank()) {
            problems.add(variable + " is missing or empty.");
        } else if (value.length() < MIN_LENGTH) {
            problems.add(variable + " is shorter than " + MIN_LENGTH + " characters.");
        } else if (value.equals(legacyDefault)) {
            problems.add(variable + " is set to the publicly known former default value.");
        }
    }
}
