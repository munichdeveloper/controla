package de.atstck.controla.auth;

import de.atstck.controla.license.CommunityFeatures;
import de.atstck.controla.license.RequiresFeature;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin/users")
@RequiresFeature(CommunityFeatures.AUTH_TWO_FACTOR)
public class AdminTwoFactorController {
    private final TwoFactorService service;

    public AdminTwoFactorController(TwoFactorService service) { this.service = service; }

    @PostMapping("/{id}/2fa/reset")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Void> reset(@PathVariable Long id) {
        service.reset(id);
        return ResponseEntity.noContent().build();
    }
}
