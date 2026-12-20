package de.atstck.controla.instance.scopes;

import java.util.List;
import java.util.Objects;

/**
 * A Controla function and the n8n API key scopes it needs.
 *
 * @param key    stable key in the form {@code area.function}, e.g. {@code workflows.overview}
 * @param label  German display text of the function
 * @param scopes n8n scopes the function needs (all of them)
 * @param impact what happens when a scope is missing
 */
public record ApiKeyScopeRequirement(String key, String label, List<String> scopes, Impact impact) {

    /** Consequence of a missing scope. */
    public enum Impact {
        /** The function does not work. */
        REQUIRED,
        /** The function works with limitations. */
        OPTIONAL
    }

    public ApiKeyScopeRequirement {
        Objects.requireNonNull(key, "key");
        Objects.requireNonNull(label, "label");
        Objects.requireNonNull(impact, "impact");
        scopes = List.copyOf(scopes);
    }
}
