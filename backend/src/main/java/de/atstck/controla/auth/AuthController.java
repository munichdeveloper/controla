package de.atstck.controla.auth;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.dto.*;
import de.atstck.controla.passwordreset.PasswordResetService;
import de.atstck.controla.security.CryptoService;
import de.atstck.controla.security.CustomUserDetailsService;
import de.atstck.controla.security.JwtUtil;
import de.atstck.controla.security.UserKeyCache;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

@RestController
@RequestMapping("/api/auth")
@CrossOrigin(origins = "*")
@ConditionalOnMissingBean(name = "customAuthController")
@Slf4j
public class AuthController {

    private static final int MAX_FIELD_LENGTH = 255;
    private static final int MAX_PASSWORD_BYTES = 72;
    private static final Pattern EMAIL_PATTERN = Pattern.compile("[^\\s@]+@[^\\s@.]+(\\.[^\\s@.]+)*");

    private final AuthenticationManager authenticationManager;
    private final CustomUserDetailsService userDetailsService;
    private final JwtUtil jwtUtil;
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final CryptoService cryptoService;
    private final UserKeyCache userKeyCache;
    private final PasswordResetService passwordResetService;

    public AuthController(
            AuthenticationManager authenticationManager,
            CustomUserDetailsService userDetailsService,
            JwtUtil jwtUtil,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            CryptoService cryptoService,
            UserKeyCache userKeyCache,
            PasswordResetService passwordResetService) {
        this.authenticationManager = authenticationManager;
        this.userDetailsService = userDetailsService;
        this.jwtUtil = jwtUtil;
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.cryptoService = cryptoService;
        this.userKeyCache = userKeyCache;
        this.passwordResetService = passwordResetService;
    }

    /**
     * POST /api/auth/login
     * Login mit Username und Passwort
     */
    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody LoginRequestDto request) {
        log.info("Login attempt for user: {}", request.getUsername());

        try {
            // Authenticate user
            authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(request.getUsername(), request.getPassword())
            );

            log.info("Authentication successful for user: {}", request.getUsername());

            final UserDetails userDetails = userDetailsService.loadUserByUsername(request.getUsername());
            final String jwt = jwtUtil.generateToken(userDetails);

            User user = userRepository.findByUsername(request.getUsername())
                    .orElseThrow(() -> new RuntimeException("User not found"));

            // Derive key from password and salt, and cache it
            if (user.getSalt() != null) {
                SecretKey key = cryptoService.deriveKey(request.getPassword(), user.getSalt());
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
            return ResponseEntity.ok(response);

        } catch (BadCredentialsException e) {
            log.warn("Bad credentials for user: {}", request.getUsername());
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(text("auth.invalidCredentials"));
        } catch (Exception e) {
            log.error("Login failed for user: {}", request.getUsername(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(text("auth.loginFailedWithReason", e.getMessage()));
        }
    }

    /**
     * POST /api/auth/register
     * Registrierung eines neuen Benutzers
     */
    @PostMapping("/register")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> register(@RequestBody RegisterRequestDto request) {
        Optional<String> invalid = registrationError(request);
        if (invalid.isPresent()) {
            return ResponseEntity.badRequest().body(invalid.get());
        }
        try {
            // Prüfen ob Username bereits existiert
            if (userRepository.existsByUsername(request.getUsername())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(text("auth.usernameTaken"));
            }

            // Prüfen ob Email bereits existiert
            if (userRepository.existsByEmail(request.getEmail())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(text("auth.emailTaken"));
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

            return ResponseEntity.status(HttpStatus.CREATED).body(text("auth.registered"));
        } catch (Exception e) {
            log.error("Registration failed", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(text("auth.registrationFailed"));
        }
    }

    /** Prüft die Eingaben vor dem Speichern; liefert die Meldung zum ersten fehlerhaften Feld. */
    private Optional<String> registrationError(RegisterRequestDto request) {
        String[][] fields = {
                {"username", request.getUsername()},
                {"password", request.getPassword()},
                {"email", request.getEmail()}};
        for (String[] field : fields) {
            if (field[1] == null || field[1].isBlank()) {
                return Optional.of(text("auth.fieldRequired", field[0]));
            }
            if (field[1].length() > MAX_FIELD_LENGTH) {
                return Optional.of(text("auth.fieldTooLong", field[0], MAX_FIELD_LENGTH));
            }
        }
        // BCrypt verarbeitet höchstens 72 Bytes und lehnt längere Passwörter ab.
        if (request.getPassword().getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            return Optional.of(text("auth.passwordTooLong", MAX_PASSWORD_BYTES));
        }
        if (!EMAIL_PATTERN.matcher(request.getEmail()).matches()) {
            return Optional.of(text("auth.emailInvalid"));
        }
        return Optional.empty();
    }

    /**
     * GET /api/auth/me
     * Gibt die Informationen des aktuell eingeloggten Benutzers zurück
     */
    @GetMapping("/me")
    public ResponseEntity<?> getCurrentUser(@RequestHeader("Authorization") String authHeader) {
        try {
            String jwt = authHeader.substring(7);
            String username = jwtUtil.extractUsername(jwt);

            User user = userRepository.findByUsername(username)
                    .orElseThrow(() -> new RuntimeException("User not found"));

            LoginResponseDto response = new LoginResponseDto(
                    null, // Token nicht erneut senden
                    user.getUsername(),
                    user.getEmail(),
                    user.getRole()
            );

            return ResponseEntity.ok(response);
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(text("auth.notAuthenticated"));
        }
    }

    /**
     * POST /api/auth/request-password-reset
     * Fordert einen Password-Reset an (sendet E-Mail)
     */
    @PostMapping("/request-password-reset")
    public ResponseEntity<?> requestPasswordReset(@RequestBody PasswordResetRequestDto request) {
        log.info("Password reset requested for email: {}", request.getEmail());

        // Service-Methode gibt immer erfolgreich zurück (Timing-Attack-Schutz)
        passwordResetService.requestPasswordReset(request.getEmail());

        return ResponseEntity.ok(text("auth.resetRequested"));
    }

    /** Response text in the language of the request. */
    private static String text(String key, Object... args) {
        return ApiMessages.get(ApiMessages.requestLocale(), key, args);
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
            return ResponseEntity.ok(text("auth.passwordReset"));
        } catch (IllegalArgumentException e) {
            log.warn("Password reset failed: {}", e.getMessage());
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ApiMessages.describe(e, ApiMessages.requestLocale()));
        } catch (Exception e) {
            log.error("Password reset failed", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(text("auth.passwordResetFailed"));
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
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(text("auth.resetTokenInvalid"));
        }
    }
}
