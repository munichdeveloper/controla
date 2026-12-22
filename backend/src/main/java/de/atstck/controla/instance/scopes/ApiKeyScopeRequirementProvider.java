package de.atstck.controla.instance.scopes;

import java.util.Collection;

/**
 * Extension point: every module reports which n8n API key scopes its functions need.
 * All beans are collected by {@link ApiKeyScopeCheckService}; Premium adds its own
 * functions by providing another bean. Keys must be unique, the first requirement
 * reported for a key wins.
 */
public interface ApiKeyScopeRequirementProvider {
    Collection<ApiKeyScopeRequirement> requirements();
}
