package de.atstck.controla.services.models;

import java.time.Instant;
import java.util.Collection;

/**
 * Extension point: models seen at runtime per instance, workflow and node (e.g. from execution data).
 * An observed model replaces a {@code LIKELY} or {@code CHECK} finding of the node by {@code OBSERVED}.
 * The Community Edition observes nothing ({@link NoopObservedModelProvider}).
 */
public interface ObservedModelProvider {

    /** A model seen at runtime. {@code model} may be a plain id or carry the Google prefix {@code models/}. */
    record ObservedModel(String workflowId, String nodeName, String model, Instant observedAt) {
    }

    /** Never {@code null}. */
    Collection<ObservedModel> observedFor(String instanceId);
}
