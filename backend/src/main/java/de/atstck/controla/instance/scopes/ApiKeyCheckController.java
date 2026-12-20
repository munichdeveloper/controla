package de.atstck.controla.instance.scopes;

import de.atstck.controla.license.CommunityFeatures;
import de.atstck.controla.license.RequiresFeature;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;
import java.util.NoSuchElementException;

@RestController
@RequestMapping("/api/instances")
public class ApiKeyCheckController {

    private final ApiKeyScopeCheckService checkService;

    public ApiKeyCheckController(ApiKeyScopeCheckService checkService) {
        this.checkService = checkService;
    }

    /**
     * POST /api/instances/api-key-check
     * Checks which Controla functions do not (fully) work with the API key.
     */
    @PostMapping("/api-key-check")
    @RequiresFeature(CommunityFeatures.INSTANCES_API_KEY_CHECK)
    public ResponseEntity<?> check(@RequestBody ApiKeyCheckRequest request) {
        try {
            return ResponseEntity.ok(checkService.check(request));
        } catch (NoSuchElementException e) {
            return ResponseEntity.status(404).body(Map.of("error", "Instance not found"));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }
}
