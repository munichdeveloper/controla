package de.atstck.controla.services;

import java.time.Instant;

/**
 * Probe status of a detected service. Public API.
 *
 * @param state           current state of the probe
 * @param lastCheckedAt   time of the last check, may be {@code null}
 * @param message         human-readable detail, may be {@code null}
 * @param probeWorkflowId id of the n8n workflow performing the probe, may be {@code null}
 */
public record ServiceProbeStatus(ServiceProbeState state, Instant lastCheckedAt, String message,
        String probeWorkflowId) {
}
