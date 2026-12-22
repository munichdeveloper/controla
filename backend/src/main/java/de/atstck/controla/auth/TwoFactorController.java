package de.atstck.controla.auth;

import de.atstck.controla.license.CommunityFeatures;
import de.atstck.controla.license.RequiresFeature;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/auth/2fa")
@RequiresFeature(CommunityFeatures.AUTH_TWO_FACTOR)
public class TwoFactorController {
    private final TwoFactorService service;

    public TwoFactorController(TwoFactorService service) { this.service = service; }

    @PostMapping("/setup")
    public ResponseEntity<TwoFactorService.Setup> setup(Authentication authentication) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.setup(authentication.getName()));
    }

    @PostMapping("/enable")
    public ResponseEntity<RecoveryCodes> enable(Authentication authentication, @Valid @RequestBody Code request) {
        return codes(service.enable(authentication.getName(), request.code()));
    }

    @PostMapping("/disable")
    public ResponseEntity<Void> disable(Authentication authentication, @Valid @RequestBody Disable request) {
        service.disable(authentication.getName(), request.password(), request.code());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/recovery-codes")
    public ResponseEntity<RecoveryCodes> regenerate(Authentication authentication, @Valid @RequestBody Code request) {
        return codes(service.regenerateRecoveryCodes(authentication.getName(), request.code()));
    }

    private ResponseEntity<RecoveryCodes> codes(List<String> codes) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new RecoveryCodes(codes));
    }

    public record Code(@NotBlank @Size(max = 64) String code) {}
    public record Disable(@NotBlank @Size(max = 1024) String password, @NotBlank @Size(max = 64) String code) {}
    public record RecoveryCodes(List<String> recoveryCodes) {}
}
