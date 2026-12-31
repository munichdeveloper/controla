package de.atstck.controla.services.models;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.license.CommunityFeatures;
import de.atstck.controla.license.RequiresFeature;
import de.atstck.controla.services.ServiceCatalogException;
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
public class AiModelsController {

    private final AiModelsService modelsService;

    public AiModelsController(AiModelsService modelsService) {
        this.modelsService = modelsService;
    }

    /**
     * GET /api/instances/{id}/ai-models
     * AI models used per workflow and node with shutdown date; workflow data from the 5-minute cache of
     * {@code /services}, {@code refresh=true} bypasses it.
     */
    @GetMapping("/{id}/ai-models")
    @RequiresFeature(CommunityFeatures.SERVICES_MODELS)
    public ResponseEntity<?> getAiModels(@PathVariable String id,
            @RequestParam(defaultValue = "false") boolean refresh) {
        try {
            return ResponseEntity.ok(modelsService.modelsForCurrentTenant(id, refresh));
        } catch (NoSuchElementException e) {
            return ResponseEntity.status(404).body(Map.of("error", "Instance not found"));
        } catch (ServiceCatalogException e) {
            return ResponseEntity.status(502).body(Map.of("error", ApiMessages.describe(e, ApiMessages.requestLocale())));
        } catch (IllegalStateException e) {
            return ResponseEntity.status(409).body(Map.of("error", ApiMessages.describe(e, ApiMessages.requestLocale())));
        }
    }
}
