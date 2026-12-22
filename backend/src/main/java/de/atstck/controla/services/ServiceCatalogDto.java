package de.atstck.controla.services;

import java.time.Instant;
import java.util.List;

/** Response of {@code GET /api/instances/{id}/services}. */
public record ServiceCatalogDto(String instanceId, Instant scannedAt, int workflowCount, List<Entry> services) {

    /** A detected service; {@code probe} is {@code null} when no probe status is known (always in the Community Edition). */
    public record Entry(
            String key,
            ServiceCategory category,
            String label,
            String credentialType,
            String credentialId,
            String credentialName,
            String host,
            boolean dynamicTargets,
            List<DetectedService.Usage> usedBy,
            ServiceProbeStatus probe) {
    }
}
