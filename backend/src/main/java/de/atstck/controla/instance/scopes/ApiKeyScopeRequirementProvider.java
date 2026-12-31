package de.atstck.controla.instance.scopes;

import java.util.Collection;
import java.util.Locale;

/**
 * Extension point: every module reports which n8n API key scopes its functions need.
 * All beans are collected by {@link ApiKeyScopeCheckService}; Premium adds its own
 * functions by providing another bean. Keys must be unique, the first requirement
 * reported for a key wins.
 */
public interface ApiKeyScopeRequirementProvider {
    Collection<ApiKeyScopeRequirement> requirements();

    /** Requirements with labels in the given language; providers without translations keep {@link #requirements()}. */
    default Collection<ApiKeyScopeRequirement> requirements(Locale locale) {
        return requirements();
    }
}
