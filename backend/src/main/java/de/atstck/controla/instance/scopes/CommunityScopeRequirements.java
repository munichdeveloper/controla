package de.atstck.controla.instance.scopes;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.instance.scopes.ApiKeyScopeRequirement.Impact;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.List;
import java.util.Locale;

/** Scope requirements of the Community functions, derived from the calls in {@code N8nApiClient}. */
@Component
public class CommunityScopeRequirements implements ApiKeyScopeRequirementProvider {

    @Override
    public Collection<ApiKeyScopeRequirement> requirements() {
        return requirements(Locale.GERMAN);
    }

    @Override
    public Collection<ApiKeyScopeRequirement> requirements(Locale locale) {
        return List.of(
                new ApiKeyScopeRequirement("workflows.overview", ApiMessages.get(locale, "scopes.workflows.overview"),
                        List.of("workflow:list", "workflow:read"), Impact.REQUIRED),
                new ApiKeyScopeRequirement("monitoring.executions", ApiMessages.get(locale, "scopes.monitoring.executions"),
                        List.of("execution:list"), Impact.REQUIRED),
                new ApiKeyScopeRequirement("monitoring.workflowNames", ApiMessages.get(locale, "scopes.monitoring.workflowNames"),
                        List.of("workflow:list"), Impact.OPTIONAL),
                new ApiKeyScopeRequirement("instances.status", ApiMessages.get(locale, "scopes.instances.status"),
                        List.of("user:list"), Impact.OPTIONAL));
    }
}
