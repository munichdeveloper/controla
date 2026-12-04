package de.atstck.controla.services;

import java.util.List;

public record DetectedService(
        String key,
        ServiceCategory category,
        String label,
        String credentialType,
        String credentialId,
        String credentialName,
        String host,
        boolean dynamicTargets,
        List<Usage> usedBy) {

    public record Usage(String workflowId, String workflowName, boolean workflowActive, List<String> nodeNames) {
    }
}
