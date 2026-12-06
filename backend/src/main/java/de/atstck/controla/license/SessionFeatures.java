package de.atstck.controla.license;

import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.List;

/** Advertise only alongside the CE session endpoints, never for the separate Premium auth chain. */
@Component
@ConditionalOnMissingBean(name = "customAuthController")
public class SessionFeatures implements FeatureProvider {
    public static final String SESSION_REVOCATION = "auth.session_revocation";

    @Override
    public Collection<FeatureDescriptor> features() {
        return List.of(FeatureDescriptor.community(SESSION_REVOCATION));
    }
}
