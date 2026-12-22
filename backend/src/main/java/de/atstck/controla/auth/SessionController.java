package de.atstck.controla.auth;

import de.atstck.controla.license.RequiresFeature;
import de.atstck.controla.license.SessionFeatures;
import de.atstck.controla.security.AuthCookieService;
import de.atstck.controla.security.SessionVersionService;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** CE session endpoints; the Premium authentication chain has its own implementation. */
@RestController
@RequestMapping("/api/auth")
@ConditionalOnMissingBean(name = "customAuthController")
@RequiresFeature(SessionFeatures.SESSION_REVOCATION)
public class SessionController {
    private final SessionVersionService sessions;
    private final AuthCookieService cookies;
    private final UserRepository users;
    private final PasswordEncoder passwords;

    public SessionController(SessionVersionService sessions, AuthCookieService cookies,
                             UserRepository users, PasswordEncoder passwords) {
        this.sessions = sessions;
        this.cookies = cookies;
        this.users = users;
        this.passwords = passwords;
    }

    @PostMapping("/logout-all")
    public ResponseEntity<Void> logoutAll(Authentication authentication) {
        sessions.revokeAll(authentication.getName());
        return signedOut();
    }

    @PostMapping("/change-password")
    public ResponseEntity<?> changePassword(Authentication authentication, @RequestBody PasswordChange request) {
        User user = users.findByUsername(authentication.getName()).orElseThrow();
        if (request.currentPassword() == null || !passwords.matches(request.currentPassword(), user.getPassword())) {
            return ResponseEntity.badRequest().body("Aktuelles Passwort ist falsch");
        }
        if (request.newPassword() == null || request.newPassword().isBlank()) {
            return ResponseEntity.badRequest().body("Neues Passwort darf nicht leer sein");
        }
        sessions.changePassword(user.getUsername(), passwords.encode(request.newPassword()));
        return signedOut();
    }

    private ResponseEntity<Void> signedOut() {
        return ResponseEntity.noContent()
                .header(HttpHeaders.SET_COOKIE, cookies.clearingCookie().toString())
                .build();
    }

    public record PasswordChange(String currentPassword, String newPassword) {}
}
