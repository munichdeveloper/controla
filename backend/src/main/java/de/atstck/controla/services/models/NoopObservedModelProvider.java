package de.atstck.controla.services.models;

import java.util.Collection;
import java.util.List;

/** Community default: no model is observed. */
public class NoopObservedModelProvider implements ObservedModelProvider {

    @Override
    public Collection<ObservedModel> observedFor(String instanceId) {
        return List.of();
    }
}
