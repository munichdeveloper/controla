package de.atstck.controla.license;

import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.List;

/** Feature keys implemented by the Community backend. */
@Component
public class CommunityFeatures implements FeatureProvider {

    /** Diagnostic report of an instance: {@code GET /api/instances/{id}/diagnostics}. */
    public static final String DIAGNOSTICS_REPORT = "diagnostics.report";
    /** Catalog of external services used by an instance: {@code GET /api/instances/{id}/services}. */
    public static final String SERVICES_CATALOG = "services.catalog";
    /** AI models with shutdown dates used by an instance: {@code GET /api/instances/{id}/ai-models}. */
    public static final String SERVICES_MODELS = "services.models";
    public static final String INSTANCES_ARCHIVE = "instances.archive";
    public static final String INSTANCES_DELETE = "instances.delete";
    /** Scope check of an n8n API key: {@code POST /api/instances/api-key-check}. */
    public static final String INSTANCES_API_KEY_CHECK = "instances.apiKeyCheck";
    public static final String AUTH_TWO_FACTOR = "auth.two_factor";

    @Override
    public Collection<FeatureDescriptor> features() {
        return List.of(FeatureDescriptor.community(DIAGNOSTICS_REPORT),
                FeatureDescriptor.community(SERVICES_CATALOG),
                FeatureDescriptor.community(SERVICES_MODELS),
                FeatureDescriptor.community(INSTANCES_ARCHIVE), FeatureDescriptor.community(INSTANCES_DELETE),
                FeatureDescriptor.community(INSTANCES_API_KEY_CHECK),
                FeatureDescriptor.community(AUTH_TWO_FACTOR));
    }
}
