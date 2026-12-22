package de.atstck.controla.services;

import java.util.Collection;
import java.util.Map;

/**
 * Extension point supplying probe statuses for detected services. Public API.
 * The Community Edition registers a default that returns no statuses; other editions
 * may provide their own bean, which replaces the default.
 */
public interface ServiceProbeStatusProvider {

    /**
     * @param instanceId  external id of the instance
     * @param serviceKeys keys of the {@link DetectedService}s of the instance
     * @return map from service key to probe status; services without a status are omitted. Never {@code null}.
     */
    Map<String, ServiceProbeStatus> statusFor(String instanceId, Collection<String> serviceKeys);
}
