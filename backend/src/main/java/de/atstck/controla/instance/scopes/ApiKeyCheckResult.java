package de.atstck.controla.instance.scopes;

import com.fasterxml.jackson.annotation.JsonInclude;
import de.atstck.controla.instance.scopes.ApiKeyScopeRequirement.Impact;

import java.util.List;

/**
 * Result of an API key check.
 *
 * @param keyValid    the key is accepted by the instance
 * @param scopesKnown the instance reported the scopes of the key (n8n 3.7 and newer)
 * @param scopes      scopes of the key, empty when unknown
 * @param missing     functions with missing scopes, empty when the scopes are unknown
 * @param error       short text when the instance could not be checked, otherwise omitted
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ApiKeyCheckResult(boolean keyValid, boolean scopesKnown, List<String> scopes,
                                List<MissingRequirement> missing, String error) {

    /** A function that does not work (completely) with the key. */
    public record MissingRequirement(String key, String label, Impact impact, List<String> missingScopes) {
    }

    static ApiKeyCheckResult unknown(boolean keyValid) {
        return new ApiKeyCheckResult(keyValid, false, List.of(), List.of(), null);
    }

    static ApiKeyCheckResult failed(String error) {
        return new ApiKeyCheckResult(false, false, List.of(), List.of(), error);
    }
}
