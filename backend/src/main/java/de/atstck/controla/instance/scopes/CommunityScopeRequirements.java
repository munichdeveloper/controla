package de.atstck.controla.instance.scopes;

import de.atstck.controla.instance.scopes.ApiKeyScopeRequirement.Impact;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.List;

/** Scope requirements of the Community functions, derived from the calls in {@code N8nApiClient}. */
@Component
public class CommunityScopeRequirements implements ApiKeyScopeRequirementProvider {

    @Override
    public Collection<ApiKeyScopeRequirement> requirements() {
        return List.of(
                new ApiKeyScopeRequirement("workflows.overview", "Workflow-Übersicht und Export",
                        List.of("workflow:list", "workflow:read"), Impact.REQUIRED),
                new ApiKeyScopeRequirement("monitoring.executions", "Monitoring der Ausführungen und Fehler",
                        List.of("execution:list"), Impact.REQUIRED),
                new ApiKeyScopeRequirement("monitoring.workflowNames", "Workflow-Namen im Monitoring",
                        List.of("workflow:list"), Impact.OPTIONAL),
                new ApiKeyScopeRequirement("instances.status", "Erreichbarkeit und Versionsanzeige",
                        List.of("user:list"), Impact.OPTIONAL));
    }
}
