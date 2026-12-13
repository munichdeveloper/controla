package de.atstck.controla.system;

import de.atstck.controla.license.FeatureDescriptor;
import de.atstck.controla.license.FeatureProvider;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.List;

/**
 * Feature keys of the CE-only {@code system} package. The Premium backend does not scan this package,
 * so the key (and the update hint) never shows up for hosted customers.
 */
@Component
public class SystemFeatures implements FeatureProvider {

    /** Own version and newer-release hint: {@code GET /api/system/version}. Reported even when the check is disabled. */
    public static final String UPDATE_CHECK = "system.update_check";

    @Override
    public Collection<FeatureDescriptor> features() {
        return List.of(FeatureDescriptor.community(UPDATE_CHECK));
    }
}
