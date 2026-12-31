package de.atstck.controla.alerts;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.config.LocalizedIllegalStateException;
import de.atstck.controla.config.LocalizedMessage;
import de.atstck.controla.dto.AlertSettingsDto;
import de.atstck.controla.security.TenantContext;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.core.type.TypeReference;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;

@Service
public class AlertSettingsService {

    private static final Logger log = LoggerFactory.getLogger(AlertSettingsService.class);

    static final int TOKEN_BYTES = 32;
    static final Duration TOKEN_VALIDITY = Duration.ofHours(AlertEmailVerificationSender.VALIDITY_HOURS);
    static final Duration RESEND_INTERVAL = Duration.ofSeconds(60);

    private static final SecureRandom RANDOM = new SecureRandom();

    private final AlertSettingsRepository alertSettingsRepository;
    private final de.atstck.controla.license.LicenseService licenseService;
    private final AlertEmailVerificationSender verificationSender;
    private final String frontendUrl;
    private final Clock clock;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Autowired
    public AlertSettingsService(AlertSettingsRepository alertSettingsRepository,
                                de.atstck.controla.license.LicenseService licenseService,
                                AlertEmailVerificationSender verificationSender,
                                @Value("${app.frontend-url:http://localhost:3000}") String frontendUrl) {
        this(alertSettingsRepository, licenseService, verificationSender, frontendUrl, Clock.systemUTC());
    }

    AlertSettingsService(AlertSettingsRepository alertSettingsRepository,
                         de.atstck.controla.license.LicenseService licenseService,
                         AlertEmailVerificationSender verificationSender,
                         String frontendUrl,
                         Clock clock) {
        this.alertSettingsRepository = alertSettingsRepository;
        this.licenseService = licenseService;
        this.verificationSender = verificationSender;
        this.frontendUrl = frontendUrl;
        this.clock = clock;
    }

    /** Thrown when confirming with an unknown, expired or already used token. */
    public static class InvalidVerificationTokenException extends RuntimeException implements LocalizedMessage {
        public InvalidVerificationTokenException() {
            super(ApiMessages.get(Locale.GERMAN, "alerts.invalidToken"));
        }

        @Override
        public String localizedMessage(Locale locale) {
            return ApiMessages.get(locale, "alerts.invalidToken");
        }
    }

    /** Thrown when a new confirmation mail is requested too soon. */
    public static class ResendTooFrequentException extends RuntimeException implements LocalizedMessage {
        public ResendTooFrequentException() {
            super(ApiMessages.get(Locale.GERMAN, "alerts.resendTooFrequent"));
        }

        @Override
        public String localizedMessage(Locale locale) {
            return ApiMessages.get(locale, "alerts.resendTooFrequent");
        }
    }

    /** Thrown when no confirmation is pending (no address or already confirmed). */
    public static class VerificationNotPendingException extends RuntimeException implements LocalizedMessage {
        private final String key;

        public VerificationNotPendingException(String message) {
            super(message);
            this.key = null;
        }

        private VerificationNotPendingException(String message, String key) {
            super(message);
            this.key = key;
        }

        static VerificationNotPendingException localized(String key) {
            return new VerificationNotPendingException(ApiMessages.get(Locale.GERMAN, key), key);
        }

        @Override
        public String localizedMessage(Locale locale) {
            return key == null ? getMessage() : ApiMessages.get(locale, key);
        }
    }

    /** Thrown when the confirmation mail could not be sent. */
    public static class VerificationMailFailedException extends RuntimeException implements LocalizedMessage {
        public VerificationMailFailedException() {
            super(ApiMessages.get(Locale.GERMAN, "alerts.mailFailed"));
        }

        @Override
        public String localizedMessage(Locale locale) {
            return ApiMessages.get(locale, "alerts.mailFailed");
        }
    }

    private LocalDateTime now() {
        return LocalDateTime.now(clock);
    }

    @Transactional(readOnly = true)
    public AlertSettingsDto getAlertSettings() {
        String tenantId = getTenantId();
        AlertSettings settings = alertSettingsRepository.findByTenantId(tenantId)
                .orElse(new AlertSettings());

        return mapToDto(settings);
    }

    @Transactional
    public AlertSettingsDto updateAlertSettings(AlertSettingsDto dto) {
        String tenantId = getTenantId();
        var settings = alertSettingsRepository.findByTenantId(tenantId).orElse(new AlertSettings());

        if (settings.getTenantId() == null) {
            settings.setTenantId(tenantId);
        }

        // Map Events
        Map<String, Boolean> events = dto.getEvents();
        if (events != null) {
            settings.setNotifyOnInstanceOffline(events.getOrDefault("instanceOffline", false));

            // Check License for Premium Features
            if (Boolean.TRUE.equals(events.get("workflowError"))) {
                if (licenseService.isFeatureEnabled("alert.workflow_error")) {
                    settings.setNotifyOnWorkflowError(true);
                } else {
                    throw new LocalizedIllegalStateException("alerts.workflowErrorUnavailable");
                }
            } else {
                settings.setNotifyOnWorkflowError(false);
            }

            if (Boolean.TRUE.equals(events.get("invalidApiKey"))) {
                if (licenseService.isFeatureEnabled("alert.invalid_api_key")) {
                    settings.setNotifyOnInvalidApiKey(true);
                } else {
                    throw new LocalizedIllegalStateException("alerts.invalidApiKeyUnavailable");
                }
            } else {
                settings.setNotifyOnInvalidApiKey(false);
            }
        }

        // Map Channels
        Map<String, Map<String, Object>> channels = dto.getChannels();
        boolean newAddress = false;
        if (channels != null) {
            // Email Channel (Legacy/CE support)
            if (channels.containsKey("email")) {
                Map<String, Object> emailConfig = channels.get("email");
                Object rawAddress = emailConfig != null ? emailConfig.get("address") : null;
                String address = rawAddress instanceof String str ? str.trim() : null;
                if (address == null || address.isEmpty()) {
                    throw new LocalizedIllegalStateException("alerts.addressRequired");
                }
                settings.setEnabled(true);
                if (!sameAddress(settings.getEmail(), address)) {
                    settings.setEmail(address);
                    settings.setEmailVerifiedAt(null);
                    newAddress = true;
                }
            } else {
                settings.setEnabled(false);
            }

            // Other Channels -> Extended Settings
            Map<String, Map<String, Object>> otherChannels = new HashMap<>(channels);
            otherChannels.remove("email"); // Remove email as it is stored in columns

            try {
                if (!otherChannels.isEmpty()) {
                    String json = objectMapper.writeValueAsString(otherChannels);
                    settings.setExtendedSettings(json);
                } else {
                    settings.setExtendedSettings(null);
                }
            } catch (Exception e) {
                throw new RuntimeException("Fehler beim Speichern der erweiterten Einstellungen", e);
            }
        }

        if (settings.getEmail() == null) {
            // The column is mandatory; disabled settings may be saved before any address is known.
            settings.setEmail("");
        }

        String token = null;
        if (newAddress) {
            // Must happen before save so token hash and expiry are persisted with the new address.
            token = issueToken(settings);
        }
        AlertSettings saved = alertSettingsRepository.save(settings);
        if (newAddress) {
            // A mail failure must not fail saving the settings; sentAt stays null then.
            sendVerification(saved, token);
            saved = alertSettingsRepository.save(saved);
        }
        return mapToDto(saved);
    }

    /**
     * Creates a new confirmation token for the current address (old ones become invalid) and sends it again.
     */
    @Transactional(noRollbackFor = VerificationMailFailedException.class)
    public void resendVerification() {
        AlertSettings settings = alertSettingsRepository.findByTenantId(getTenantId())
                .orElseThrow(() -> VerificationNotPendingException.localized("alerts.noAddress"));
        if (settings.getEmail() == null || settings.getEmail().isBlank() || !settings.isEnabled()) {
            throw VerificationNotPendingException.localized("alerts.noAddress");
        }
        if (settings.isEmailVerified()) {
            throw VerificationNotPendingException.localized("alerts.alreadyVerified");
        }
        // Failed deliveries count too: every attempt issues a token, so its expiry tells when it was made.
        LocalDateTime expiresAt = settings.getEmailVerificationExpiresAt();
        if (expiresAt != null && expiresAt.minus(TOKEN_VALIDITY).plus(RESEND_INTERVAL).isAfter(now())) {
            throw new ResendTooFrequentException();
        }
        String token = issueToken(settings);
        boolean sent = sendVerification(settings, token);
        alertSettingsRepository.save(settings);
        if (!sent) {
            throw new VerificationMailFailedException();
        }
    }

    /** Stores a fresh token's hash (invalidating older ones) and returns the plain token. */
    private String issueToken(AlertSettings settings) {
        byte[] bytes = new byte[TOKEN_BYTES];
        RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        settings.setEmailVerificationTokenHash(hashToken(token));
        settings.setEmailVerificationExpiresAt(now().plus(TOKEN_VALIDITY));
        settings.setEmailVerificationSentAt(null);
        return token;
    }

    private boolean sendVerification(AlertSettings settings, String token) {
        String base = frontendUrl.endsWith("/") ? frontendUrl.substring(0, frontendUrl.length() - 1) : frontendUrl;
        String confirmUrl = base + "/settings/alerts/confirm?token=" + token;
        try {
            verificationSender.send(settings.getEmail(), confirmUrl);
            settings.setEmailVerificationSentAt(now());
            return true;
        } catch (Exception e) {
            log.error("Failed to send alert email verification: tenantId={}, address={}",
                    settings.getTenantId(), maskEmail(settings.getEmail()), e);
            settings.setEmailVerificationSentAt(null);
            return false;
        }
    }

    /**
     * Confirms the address belonging to the token. Does not reveal why a token is rejected.
     *
     * @return the confirmed address, masked
     */
    @Transactional
    public String confirmEmail(String token) {
        if (token == null || token.isBlank()) {
            throw new InvalidVerificationTokenException();
        }
        AlertSettings settings = alertSettingsRepository
                .findByEmailVerificationTokenHash(hashToken(token.trim()))
                .orElseThrow(InvalidVerificationTokenException::new);
        LocalDateTime expiresAt = settings.getEmailVerificationExpiresAt();
        if (expiresAt == null || !expiresAt.isAfter(now()) || settings.isEmailVerified()) {
            throw new InvalidVerificationTokenException();
        }
        settings.setEmailVerifiedAt(now());
        settings.setEmailVerificationTokenHash(null);
        settings.setEmailVerificationExpiresAt(null);
        alertSettingsRepository.save(settings);
        return maskEmail(settings.getEmail());
    }

    static String maskEmail(String email) {
        if (email == null) {
            return "";
        }
        int at = email.indexOf('@');
        if (at <= 0) {
            return "***";
        }
        return email.charAt(0) + "***" + email.substring(at);
    }

    static boolean sameAddress(String current, String candidate) {
        return current != null && candidate != null
                && current.trim().equalsIgnoreCase(candidate.trim());
    }

    static String hashToken(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private String getTenantId() {
        String tenantId = TenantContext.getTenantId();
        return tenantId != null ? tenantId : "default";
    }

    private AlertSettingsDto mapToDto(AlertSettings entity) {
        AlertSettingsDto dto = new AlertSettingsDto();

        // Map Events
        Map<String, Boolean> events = new HashMap<>();
        events.put("instanceOffline", entity.isNotifyOnInstanceOffline());
        events.put("workflowError", entity.isNotifyOnWorkflowError());
        events.put("invalidApiKey", entity.isNotifyOnInvalidApiKey());
        dto.setEvents(events);

        // Map Channels
        Map<String, Map<String, Object>> channels = new HashMap<>();

        // Email (from columns)
        if (entity.getEmail() != null && !entity.getEmail().isBlank()) {
            Map<String, Object> emailConfig = new HashMap<>();
            emailConfig.put("address", entity.getEmail());
            emailConfig.put("verified", entity.isEmailVerified());
            LocalDateTime sentAt = entity.getEmailVerificationSentAt();
            emailConfig.put("verificationSentAt", sentAt != null ? sentAt.toInstant(ZoneOffset.UTC).toString() : null);
            if (entity.isEnabled()) {
                channels.put("email", emailConfig);
            } else {
                dto.setPausedEmail(emailConfig);
            }
        }

        // Extended Settings (other channels)
        try {
            if (entity.getExtendedSettings() != null) {
                Map<String, Map<String, Object>> extended = objectMapper.readValue(entity.getExtendedSettings(), new TypeReference<Map<String, Map<String, Object>>>() {});
                channels.putAll(extended);
            }
        } catch (Exception e) {
            // Ignore parsing errors
        }
        dto.setChannels(channels);

        return dto;
    }
}
