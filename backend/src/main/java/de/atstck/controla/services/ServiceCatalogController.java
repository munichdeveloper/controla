package de.atstck.controla.services;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.license.CommunityFeatures;
import de.atstck.controla.license.RequiresFeature;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;
import java.util.NoSuchElementException;

@RestController
@RequestMapping("/api/instances")
public class ServiceCatalogController {

    private final ServiceCatalogService catalogService;

    public ServiceCatalogController(ServiceCatalogService catalogService) {
        this.catalogService = catalogService;
    }

    /**
     * GET /api/instances/{id}/services
     * External services used by the workflows of the instance; cached for 5 minutes, {@code refresh=true} bypasses the cache.
     */
    @GetMapping("/{id}/services")
    @RequiresFeature(CommunityFeatures.SERVICES_CATALOG)
    public ResponseEntity<?> getServices(@PathVariable String id,
            @RequestParam(defaultValue = "false") boolean refresh) {
        try {
            return ResponseEntity.ok(catalogService.catalogForCurrentTenant(id, refresh));
        } catch (NoSuchElementException e) {
            return ResponseEntity.status(404).body(Map.of("error", "Instance not found"));
        } catch (ServiceCatalogException e) {
            return ResponseEntity.status(502).body(Map.of("error", ApiMessages.describe(e, ApiMessages.requestLocale())));
        } catch (IllegalStateException e) {
            return ResponseEntity.status(409).body(Map.of("error", ApiMessages.describe(e, ApiMessages.requestLocale())));
        }
    }
}
