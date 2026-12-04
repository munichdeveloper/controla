package de.atstck.controla.services;

import java.util.Collection;
import java.util.Map;

/** Community default: no probes, so no statuses. */
class NoopServiceProbeStatusProvider implements ServiceProbeStatusProvider {

    @Override
    public Map<String, ServiceProbeStatus> statusFor(String instanceId, Collection<String> serviceKeys) {
        return Map.of();
    }
}
