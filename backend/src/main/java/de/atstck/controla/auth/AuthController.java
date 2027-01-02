package de.atstck.controla.auth;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.dto.*;
import de.atstck.controla.passwordreset.PasswordResetService;
import de.atstck.controla.security.AuthCookieService;
import de.atstck.controla.security.AuthRateLimiter;
import de.atstck.controla.security.AuthClientIpResolver;
import de.atstck.controla.security.CryptoService;
import de.atstck.controla.security.CustomUserDetailsService;
import de.atstck.controla.security.JwtUtil;
import de.atstck.controla.security.TokenRevocationService;
import de.atstck.controla.security.UserKeyCache;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import de.atstck.controla.license.CommunityFeatures;
import de.atstck.controla.license.RequiresFeature;
import jakarta.validation.Valid;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.AuthenticationServiceException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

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
    private final AuthCookieService authCookieService;
    private final TwoFactorService twoFactorService;
    private final AuthRateLimiter authRateLimiter;
    private final AuthClientIpResolver clientIpResolver;
    private final TokenRevocationService tokenRevocationService;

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
                cryptoService, userKeyCache, passwordResetService, authCookieService, null, new AuthRateLimiter());
    }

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
            TwoFactorService twoFactorService,
            AuthRateLimiter authRateLimiter) {
        this(authenticationManager, userDetailsService, jwtUtil, userRepository, passwordEncoder,
                cryptoService, userKeyCache, passwordResetService, authCookieService, twoFactorService,
                authRateLimiter, new AuthClientIpResolver(false, "none"));
    }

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
            TwoFactorService twoFactorService,
            AuthRateLimiter authRateLimiter,
            AuthClientIpResolver clientIpResolver) {
        this(authenticationManager, userDetailsService, jwtUtil, userRepository, passwordEncoder,
                cryptoService, userKeyCache, passwordResetService, authCookieService, twoFactorService,
                authRateLimiter, clientIpResolver, null);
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
            TwoFactorService twoFactorService,
            AuthRateLimiter authRateLimiter,
            AuthClientIpResolver clientIpResolver,
            TokenRevocationService tokenRevocationService) {
        this.authenticationManager = authenticationManager;
        this.userDetailsService = userDetailsService;
        this.jwtUtil = jwtUtil;
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.cryptoService = cryptoService;
        this.userKeyCache = userKeyCache;
        this.passwordResetService = passwordResetService;
        this.authCookieService = authCookieService;
        this.twoFactorService = twoFactorService;
        this.authRateLimiter = authRateLimiter;
        this.clientIpResolver = clientIpResolver;
        this.tokenRevocationService = tokenRevocationService;
    }

    /**
     * POST /api/auth/login
     * Login mit Username und Passwort
     */
    public ResponseEntity<?> login(LoginRequestDto request, String sessionCookieOptIn) {
        return login(request, sessionCookieOptIn, currentRequest());
    }

    @PostMapping("/login")
    public ResponseEntity<?> login(
            @RequestBody LoginRequestDto request,
            @RequestHeader(value = AuthCookieService.OPT_IN_HEADER, required = false) String sessionCookieOptIn,
            HttpServletRequest servletRequest) {
        String ip = clientIpResolver.resolve(servletRequest);
        authRateLimiter.checkAllowed(request.getUsername(), ip);
        log.info("Login attempt for user: {}", request.getUsername());

        if (request.getUsername() == null || request.getUsername().isBlank()
                || request.getUsername().length() > 255 || request.getPassword() == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(text("auth.invalidCredentials"));
        }

        try {
            // Authenticate user
            authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(request.getUsername(), request.getPassword())
            );

            log.info("Authentication successful for user: {}", request.getUsername());

            User user = userRepository.findByUsername(request.getUsername())
                    .orElseThrow(() -> new RuntimeException("User not found"));

            SecretKey key = user.getSalt() == null ? null
                    : cryptoService.deriveKey(request.getPassword(), user.getSalt());
            boolean cookieRequested = AuthCookieService.requested(sessionCookieOptIn);
            if (user.isTotpEnabled()) {
                // Keep only the derived key server-side until the second factor succeeds.
                String challenge = requireTwoFactorService().beginLogin(user, key, cookieRequested);
                return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                        .body(new MfaRequired(true, challenge));
            }
            ResponseEntity<?> response = successfulLogin(user, key, cookieRequested);
            authRateLimiter.succeeded(user.getUsername());
            return response;

        } catch (AuthenticationServiceException e) {
            log.error("Authentication service unavailable", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(text("auth.loginFailed"));
        } catch (AuthenticationException e) {
            authRateLimiter.failed(request.getUsername(), ip);
            log.warn("Bad credentials for user: {}", request.getUsername());
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(text("auth.invalidCredentials"));
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Login failed for user: {}", request.getUsername(), e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(text("auth.loginFailedWithReason", e.getMessage()));
        }
    }

    @PostMapping("/login/2fa")
    @RequiresFeature(CommunityFeatures.AUTH_TWO_FACTOR)
    public ResponseEntity<?> loginTwoFactor(@Valid @RequestBody MfaLogin request) {
        TwoFactorService.VerifiedLogin login = requireTwoFactorService().completeLogin(request.mfaToken(), request.code());
        return successfulLogin(login.user(), login.derivedKey(), login.cookieRequested());
    }

    private ResponseEntity<LoginResponseDto> successfulLogin(User user, SecretKey key, boolean cookieRequested) {
        UserDetails details = userDetailsService.loadUserByUsername(user.getUsername());
        String jwt = jwtUtil.generateToken(details);
        if (key != null) userKeyCache.putKey(user.getTenantId(), key);
        LoginResponseDto response = new LoginResponseDto(jwt, user.getUsername(), user.getEmail(), user.getRole());
        response.setTwoFactorEnabled(user.isTotpEnabled());
        ResponseEntity.BodyBuilder builder = ResponseEntity.ok().cacheControl(CacheControl.noStore());
        if (cookieRequested) builder.header(HttpHeaders.SET_COOKIE, authCookieService.sessionCookie(jwt).toString());
        return builder.body(response);
    }

    private TwoFactorService requireTwoFactorService() {
        // Legacy subclasses using the original constructor must fail closed for MFA accounts.
        if (twoFactorService == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        return twoFactorService;
    }

    public record MfaRequired(boolean mfaRequired, String mfaToken) {}
    public record MfaLogin(@NotBlank @Size(max = 128) String mfaToken, @NotBlank @Size(max = 64) String code) {}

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
     * POST /api/auth/logout
     * Sperrt die Session-Token des Requests (Bearer und Cookie) und löscht das Session-Cookie;
     * auch ohne gültige Session erreichbar
     */
    public ResponseEntity<Void> logout() {
        return logout(currentRequest());
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest servletRequest) {
        if (tokenRevocationService != null && servletRequest != null) {
            tokenRevocationService.revokeSessionTokens(servletRequest);
        }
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
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(text("auth.notAuthenticated"));
            }

            User user = userRepository.findByUsername(authentication.getName())
                    .orElseThrow(() -> new RuntimeException("User not found"));

            LoginResponseDto response = new LoginResponseDto(
                    null, // Token nicht erneut senden
                    user.getUsername(),
                    user.getEmail(),
                    user.getRole()
            );
            response.setTwoFactorEnabled(user.isTotpEnabled());

            return ResponseEntity.ok(response);
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(text("auth.notAuthenticated"));
        }
    }

    /**
     * GET /api/auth/me?optional=true
     * Sitzungsprüfung des Frontends: 204 statt 401 ohne gültige Session, damit der Browser
     * beim ersten Aufruf keinen Fehler in der Konsole protokolliert
     */
    @GetMapping(value = "/me", params = "optional=true")
    public ResponseEntity<?> getOptionalCurrentUser(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()) {
            return ResponseEntity.noContent().build();
        }
        return getCurrentUser(authentication);
    }

    /**
     * POST /api/auth/request-password-reset
     * Fordert einen Password-Reset an (sendet E-Mail)
     */
    public ResponseEntity<?> requestPasswordReset(@RequestBody PasswordResetRequestDto request) {
        return requestPasswordReset(request, currentRequest());
    }

    @PostMapping("/request-password-reset")
    public ResponseEntity<?> requestPasswordReset(@RequestBody PasswordResetRequestDto request,
                                                  HttpServletRequest servletRequest) {
        authRateLimiter.requestPasswordReset(request.getEmail(), clientIpResolver.resolve(servletRequest));
        log.info("Password reset requested for email: {}", request.getEmail());

        // Service-Methode gibt immer erfolgreich zurück (Timing-Attack-Schutz)
        passwordResetService.requestPasswordReset(request.getEmail());

        return ResponseEntity.ok(text("auth.resetRequested"));
    }

    /** Response text in the language of the request. */
    private static String text(String key, Object... args) {
        return ApiMessages.get(ApiMessages.requestLocale(), key, args);
    }

    private static HttpServletRequest currentRequest() {
        return RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes
                ? attributes.getRequest() : null;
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
