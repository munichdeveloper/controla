package de.atstck.controla.auth;

import de.atstck.controla.dto.*;
import de.atstck.controla.passwordreset.PasswordResetService;
import de.atstck.controla.security.AuthCookieService;
import de.atstck.controla.security.CryptoService;
import de.atstck.controla.security.CustomUserDetailsService;
import de.atstck.controla.security.JwtUtil;
import de.atstck.controla.security.UserKeyCache;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.InternalAuthenticationServiceException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import javax.crypto.SecretKey;
import java.util.UUID;

@RestController
@RequestMapping("/api/auth")
@CrossOrigin(origins = "*")
@ConditionalOnMissingBean(name = "customAuthController")
@Slf4j
public class AuthController {

    private final AuthenticationManager authenticationManager;
    private final CustomUserDetailsService userDetailsService;
    private final JwtUtil jwtUtil;
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final CryptoService cryptoService;
    private final UserKeyCache userKeyCache;
    private final PasswordResetService passwordResetService;
    private final AuthCookieService authCookieService;
    private final AuthRateLimiter rateLimiter;
    private final ClientIpResolver clientIpResolver;

    /**
     * Compatibility constructor for standalone callers. Spring-managed edition controllers
     * should use the constructor accepting AuthRateLimiter and ClientIpResolver beans so
     * limits and proxy settings are shared with, and configured by, the application.
     */
    public AuthController(
            AuthenticationManager authenticationManager,
            CustomUserDetailsService userDetailsService,
            JwtUtil jwtUtil,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            CryptoService cryptoService,
            UserKeyCache userKeyCache,
            PasswordResetService passwordResetService,
            AuthCookieService authCookieService) {
        this(authenticationManager, userDetailsService, jwtUtil, userRepository, passwordEncoder,
                cryptoService, userKeyCache, passwordResetService, authCookieService,
                new AuthRateLimiter(new AuthRateLimitProperties()), new ClientIpResolver(false, "none"));
    }

    @Autowired
    public AuthController(
            AuthenticationManager authenticationManager,
            CustomUserDetailsService userDetailsService,
            JwtUtil jwtUtil,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            CryptoService cryptoService,
            UserKeyCache userKeyCache,
            PasswordResetService passwordResetService,
            AuthCookieService authCookieService,
            AuthRateLimiter rateLimiter,
            ClientIpResolver clientIpResolver) {
        this.authenticationManager = authenticationManager;
        this.userDetailsService = userDetailsService;
        this.jwtUtil = jwtUtil;
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.cryptoService = cryptoService;
        this.userKeyCache = userKeyCache;
        this.passwordResetService = passwordResetService;
        this.authCookieService = authCookieService;
        this.rateLimiter = rateLimiter;
        this.clientIpResolver = clientIpResolver;
    }

    // Retained for editions calling the controller directly rather than through Spring MVC.
    public ResponseEntity<?> login(LoginRequestDto request, String sessionCookieOptIn) {
        return login(request, sessionCookieOptIn, null);
    }

    /**
     * POST /api/auth/login
     * Login mit Username und Passwort
     */
    @PostMapping("/login")
    public ResponseEntity<?> login(
            @RequestBody LoginRequestDto request,
            @RequestHeader(value = AuthCookieService.OPT_IN_HEADER, required = false) String sessionCookieOptIn,
            HttpServletRequest servletRequest) {
        String ip = clientIpResolver.resolve(servletRequest);
        AuthRateLimiter.LoginAttempt attempt = rateLimiter.tryAcquireLoginAttempt(request.getUsername(), ip);
        long retryAfter = attempt.retryAfter();
        if (retryAfter > 0) {
            return rateLimited("Login", request.getUsername(), ip, retryAfter);
        }
        log.info("Login attempt for user: {}", request.getUsername());

        try {
            // Authenticate user
            authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(request.getUsername(), request.getPassword())
            );

            log.info("Authentication successful for user: {}", request.getUsername());

            final UserDetails userDetails = userDetailsService.loadUserByUsername(request.getUsername());
            User user = userRepository.findByUsername(request.getUsername())
                    .orElseThrow(() -> new RuntimeException("User not found"));

            SecretKey key = user.getSalt() == null ? null
                    : cryptoService.deriveKey(request.getPassword(), user.getSalt());
            retryAfter = rateLimiter.loginSucceeded(attempt);
            if (retryAfter > 0) {
                return rateLimited("Login", request.getUsername(), ip, retryAfter);
            }

            // Issue the token and cache the derived key only after accepting the login.
            final String jwt = jwtUtil.generateToken(userDetails);
            if (key != null) {
                userKeyCache.putKey(user.getTenantId(), key);
            } else {
                log.warn("User {} has no salt, skipping key derivation", user.getUsername());
            }

            LoginResponseDto response = new LoginResponseDto(
                    jwt,
                    user.getUsername(),
                    user.getEmail(),
                    user.getRole()
            );

            log.info("Login successful for user: {}", request.getUsername());
            // The token stays in the body for older clients. Only clients that ask for it get the
            // session cookie, so the current header-based frontend never holds a cookie its logout
            // cannot clear and its writes cannot carry a CSRF token for.
            if (!AuthCookieService.requested(sessionCookieOptIn)) {
                return ResponseEntity.ok(response);
            }
            return ResponseEntity.ok()
                    .header(HttpHeaders.SET_COOKIE, authCookieService.sessionCookie(jwt).toString())
                    .body(response);

        } catch (InternalAuthenticationServiceException e) {
            // DaoAuthenticationProvider wraps user-store outages in this exception.
            // The finally block releases capacity without recording bad credentials.
            log.error("Authentication service failed for user: {}", request.getUsername(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body("Login fehlgeschlagen");
        } catch (AuthenticationException e) {
            retryAfter = rateLimiter.loginFailed(attempt);
            if (retryAfter > 0) {
                return rateLimited("Login", request.getUsername(), ip, retryAfter);
            }
            log.warn("Bad credentials for user: {}", request.getUsername());
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body("Ungültige Anmeldedaten");
        } catch (Exception e) {
            log.error("Login failed for user: {}", request.getUsername(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body("Login fehlgeschlagen: " + e.getMessage());
        } finally {
            rateLimiter.releaseLoginAttempt(attempt);
        }
    }

    /**
     * POST /api/auth/register
     * Registrierung eines neuen Benutzers
     */
    @PostMapping("/register")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> register(@RequestBody RegisterRequestDto request) {
        try {
            // Prüfen ob Username bereits existiert
            if (userRepository.existsByUsername(request.getUsername())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body("Username bereits vergeben");
            }

            // Prüfen ob Email bereits existiert
            if (userRepository.existsByEmail(request.getEmail())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body("Email bereits vergeben");
            }

            User user = new User();
            user.setUsername(request.getUsername());
            user.setPassword(passwordEncoder.encode(request.getPassword()));
            user.setEmail(request.getEmail());
            user.setRole("USER");
            user.setEnabled(true);

            // Generate Salt
            String salt = cryptoService.generateSalt();
            user.setSalt(salt);

            // Assign a new unique tenant ID for the new user
            user.setTenantId(UUID.randomUUID().toString());

            userRepository.save(user);

            return ResponseEntity.status(HttpStatus.CREATED).body("Benutzer erfolgreich registriert");
        } catch (Exception e) {
            log.error("Registration failed", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body("Registrierung fehlgeschlagen: " + e.getMessage());
        }
    }

    /**
     * POST /api/auth/logout
     * Löscht das Session-Cookie; auch ohne gültige Session erreichbar
     */
    @PostMapping("/logout")
    public ResponseEntity<Void> logout() {
        return ResponseEntity.noContent()
                .header(HttpHeaders.SET_COOKIE, authCookieService.clearingCookie().toString())
                .build();
    }

    /**
     * GET /api/auth/me
     * Gibt die Informationen des aktuell eingeloggten Benutzers zurück
     */
    @GetMapping("/me")
    public ResponseEntity<?> getCurrentUser(Authentication authentication) {
        try {
            if (authentication == null || !authentication.isAuthenticated()) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body("Nicht authentifiziert");
            }

            User user = userRepository.findByUsername(authentication.getName())
                    .orElseThrow(() -> new RuntimeException("User not found"));

            LoginResponseDto response = new LoginResponseDto(
                    null, // Token nicht erneut senden
                    user.getUsername(),
                    user.getEmail(),
                    user.getRole()
            );

            return ResponseEntity.ok(response);
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body("Nicht authentifiziert");
        }
    }

    public ResponseEntity<?> requestPasswordReset(PasswordResetRequestDto request) {
        return requestPasswordReset(request, null);
    }

    /**
     * POST /api/auth/request-password-reset
     * Fordert einen Password-Reset an (sendet E-Mail)
     */
    @PostMapping("/request-password-reset")
    public ResponseEntity<?> requestPasswordReset(@RequestBody PasswordResetRequestDto request,
                                                 HttpServletRequest servletRequest) {
        String ip = clientIpResolver.resolve(servletRequest);
        long retryAfter = rateLimiter.requestPasswordReset(request.getEmail(), ip);
        if (retryAfter > 0) {
            return rateLimited("Password reset", request.getEmail(), ip, retryAfter);
        }
        log.info("Password reset requested for email: {}", request.getEmail());

        // Service-Methode gibt immer erfolgreich zurück (Timing-Attack-Schutz)
        passwordResetService.requestPasswordReset(request.getEmail());

        return ResponseEntity.ok("Falls die E-Mail-Adresse in unserem System existiert, wurde eine E-Mail zum Zurücksetzen des Passworts gesendet.");
    }

    private ResponseEntity<String> rateLimited(String operation, String identity, String ip, long retryAfter) {
        log.warn("{} rate limited for username/email: {}, IP: {}", operation, identity, ip);
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .header(HttpHeaders.RETRY_AFTER, Long.toString(retryAfter))
                .body("Zu viele Versuche. Bitte später erneut versuchen.");
    }

    /**
     * POST /api/auth/reset-password
     * Setzt das Passwort mit einem Token zurück
     */
    @PostMapping("/reset-password")
    public ResponseEntity<?> resetPassword(@RequestBody PasswordResetDto request) {
        try {
            passwordResetService.resetPassword(request.getToken(), request.getNewPassword());
            log.info("Password reset successful for token");
            return ResponseEntity.ok("Passwort erfolgreich zurückgesetzt");
        } catch (IllegalArgumentException e) {
            log.warn("Password reset failed: {}", e.getMessage());
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(e.getMessage());
        } catch (Exception e) {
            log.error("Password reset failed", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body("Fehler beim Zurücksetzen des Passworts");
        }
    }

    /**
     * GET /api/auth/validate-reset-token?token=xxx
     * Validiert einen Password-Reset-Token
     */
    @GetMapping("/validate-reset-token")
    public ResponseEntity<?> validateResetToken(@RequestParam String token) {
        boolean isValid = passwordResetService.isTokenValid(token);
        if (isValid) {
            return ResponseEntity.ok().build();
        } else {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body("Token ist ungültig oder abgelaufen");
        }
    }
}
