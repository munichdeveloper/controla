package de.atstck.controla.alerts;

import de.atstck.controla.dto.AlertSettingsDto;
import de.atstck.controla.license.LicenseService;
import de.atstck.controla.security.TenantContext;
import de.atstck.controla.testing.MutableClock;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AlertSettingsServiceTest {

    private static final String TENANT = "tenant-a";

    private final Map<String, AlertSettings> store = new HashMap<>();
    private final List<String[]> sent = new ArrayList<>();
    private final AtomicBoolean mailFails = new AtomicBoolean();
    private final MutableClock clock = new MutableClock(Instant.parse("2030-01-01T10:00:00Z"));
    private AlertSettingsService service;

    @BeforeEach
    void setUp() {
        TenantContext.setTenantId(TENANT);
        AlertSettingsRepository repository = mock(AlertSettingsRepository.class);
        when(repository.findByTenantId(anyString()))
                .thenAnswer(inv -> Optional.ofNullable(store.get((String) inv.getArgument(0))));
        when(repository.findByEmailVerificationTokenHash(anyString())).thenAnswer(inv -> store.values().stream()
                .filter(s -> inv.getArgument(0).equals(s.getEmailVerificationTokenHash())).findFirst());
        when(repository.save(any(AlertSettings.class))).thenAnswer(inv -> {
            AlertSettings s = inv.getArgument(0);
            store.put(s.getTenantId(), s);
            return s;
        });
        AlertEmailVerificationSender sender = (to, url) -> {
            if (mailFails.get()) {
                throw new IllegalStateException("smtp down");
            }
            sent.add(new String[]{to, url});
        };
        service = new AlertSettingsService(repository, mock(LicenseService.class), sender,
                "https://app.example.test", clock);
    }

    @AfterEach
    void tearDown() {
        TenantContext.clear();
    }

    private static AlertSettingsDto dto(String address) {
        AlertSettingsDto dto = new AlertSettingsDto();
        dto.setEvents(new HashMap<>(Map.of("instanceOffline", true)));
        Map<String, Object> email = new HashMap<>();
        email.put("address", address);
        // Must be ignored by PUT:
        email.put("verified", true);
        email.put("verificationSentAt", "2000-01-01T00:00:00Z");
        dto.setChannels(new HashMap<>(Map.of("email", email)));
        return dto;
    }

    private String lastToken() {
        String url = sent.get(sent.size() - 1)[1];
        assertThat(url).startsWith("https://app.example.test/settings/alerts/confirm?token=");
        return url.substring(url.indexOf("token=") + 6);
    }

    @Test
    void newAddressIsUnverifiedAndConfirmationMailIsSent() {
        AlertSettingsDto result = service.updateAlertSettings(dto("  Jane@Example.com "));

        assertThat(sent).hasSize(1);
        assertThat(sent.get(0)[0]).isEqualTo("Jane@Example.com");
        String token = lastToken();
        assertThat(token).matches("[A-Za-z0-9_-]{43,}");
        AlertSettings stored = store.get(TENANT);
        assertThat(stored.isEmailVerified()).isFalse();
        assertThat(stored.getEmailVerificationTokenHash()).isEqualTo(AlertSettingsService.hashToken(token))
                .isNotEqualTo(token).hasSize(64);
        assertThat(stored.getEmailVerificationExpiresAt())
                .isEqualTo(java.time.LocalDateTime.of(2030, 1, 3, 10, 0));
        Map<String, Object> email = result.getChannels().get("email");
        assertThat(email.get("verified")).isEqualTo(false);
        assertThat(email.get("verificationSentAt")).isEqualTo("2030-01-01T10:00:00Z");
    }

    @Test
    void sameAddressAgainDoesNotSendAgainOrChangeStatus() {
        service.updateAlertSettings(dto("jane@example.com"));
        service.confirmEmail(lastToken());

        AlertSettingsDto result = service.updateAlertSettings(dto("  JANE@example.com"));

        assertThat(sent).hasSize(1);
        assertThat(store.get(TENANT).isEmailVerified()).isTrue();
        assertThat(store.get(TENANT).getEmailVerificationTokenHash()).isNull();
        assertThat(result.getChannels().get("email").get("verified")).isEqualTo(true);
    }

    @Test
    void changedAddressResetsVerificationAndSendsToNewAddress() {
        service.updateAlertSettings(dto("jane@example.com"));
        service.confirmEmail(lastToken());

        service.updateAlertSettings(dto("john@example.com"));

        assertThat(sent).hasSize(2);
        assertThat(sent.get(1)[0]).isEqualTo("john@example.com");
        assertThat(store.get(TENANT).isEmailVerified()).isFalse();
    }

    @Test
    void mailFailureDoesNotFailSavingAndLeavesSentAtNull() {
        mailFails.set(true);

        AlertSettingsDto result = service.updateAlertSettings(dto("jane@example.com"));

        assertThat(store.get(TENANT).getEmail()).isEqualTo("jane@example.com");
        assertThat(result.getChannels().get("email").get("verificationSentAt")).isNull();
    }

    @Test
    void confirmWithValidTokenVerifiesAndConsumesToken() {
        service.updateAlertSettings(dto("jane@example.com"));
        String token = lastToken();

        assertThat(service.confirmEmail(token)).isEqualTo("j***@example.com");

        AlertSettings stored = store.get(TENANT);
        assertThat(stored.isEmailVerified()).isTrue();
        assertThat(stored.getEmailVerificationTokenHash()).isNull();
        assertThat(stored.getEmailVerificationExpiresAt()).isNull();
    }

    @Test
    void reusedTokenIsRejected() {
        service.updateAlertSettings(dto("jane@example.com"));
        String token = lastToken();
        service.confirmEmail(token);

        assertThatThrownBy(() -> service.confirmEmail(token))
                .isInstanceOf(AlertSettingsService.InvalidVerificationTokenException.class);
    }

    @Test
    void expiredTokenIsRejectedWithSameMessageAsUnknownToken() {
        service.updateAlertSettings(dto("jane@example.com"));
        String token = lastToken();
        clock.advance(Duration.ofHours(48).plusSeconds(1));

        assertThatThrownBy(() -> service.confirmEmail(token))
                .isInstanceOf(AlertSettingsService.InvalidVerificationTokenException.class)
                .hasMessage("Der Bestätigungslink ist ungültig oder abgelaufen.");
        assertThatThrownBy(() -> service.confirmEmail("unknown-test-token"))
                .hasMessage("Der Bestätigungslink ist ungültig oder abgelaufen.");
        assertThatThrownBy(() -> service.confirmEmail(null))
                .isInstanceOf(AlertSettingsService.InvalidVerificationTokenException.class);
        assertThat(store.get(TENANT).isEmailVerified()).isFalse();
    }

    @Test
    void resendIsThrottledToOncePerMinuteAndInvalidatesOldToken() {
        service.updateAlertSettings(dto("jane@example.com"));
        String first = lastToken();

        clock.advance(Duration.ofSeconds(59));
        assertThatThrownBy(service::resendVerification)
                .isInstanceOf(AlertSettingsService.ResendTooFrequentException.class);
        assertThat(sent).hasSize(1);

        clock.advance(Duration.ofSeconds(1));
        service.resendVerification();
        assertThat(sent).hasSize(2);
        String second = lastToken();
        assertThat(second).isNotEqualTo(first);
        assertThatThrownBy(() -> service.confirmEmail(first))
                .isInstanceOf(AlertSettingsService.InvalidVerificationTokenException.class);
        assertThat(service.confirmEmail(second)).isEqualTo("j***@example.com");
    }

    @Test
    void resendOnVerifiedAddressOrWithoutAddressIsConflict() {
        assertThatThrownBy(service::resendVerification)
                .isInstanceOf(AlertSettingsService.VerificationNotPendingException.class);
        service.updateAlertSettings(dto("jane@example.com"));
        service.confirmEmail(lastToken());
        clock.advance(Duration.ofMinutes(5));

        assertThatThrownBy(service::resendVerification)
                .isInstanceOf(AlertSettingsService.VerificationNotPendingException.class);
    }

    @Test
    void failedResendKeepsSentAtNullAndCanBeRetriedAfterAMinute() {
        service.updateAlertSettings(dto("jane@example.com"));
        clock.advance(Duration.ofMinutes(5));
        mailFails.set(true);

        assertThatThrownBy(service::resendVerification)
                .isInstanceOf(AlertSettingsService.VerificationMailFailedException.class);
        assertThat(store.get(TENANT).getEmailVerificationSentAt()).isNull();

        clock.advance(Duration.ofSeconds(59));
        assertThatThrownBy(service::resendVerification)
                .isInstanceOf(AlertSettingsService.ResendTooFrequentException.class);

        clock.advance(Duration.ofSeconds(1));
        mailFails.set(false);
        service.resendVerification();
        assertThat(sent).hasSize(2);
    }

    private static AlertSettingsDto disabledDto() {
        AlertSettingsDto dto = new AlertSettingsDto();
        dto.setEvents(new HashMap<>(Map.of("instanceOffline", true)));
        dto.setChannels(new HashMap<>());
        return dto;
    }

    @Test
    void disablingKeepsAddressAndVerificationForReactivation() {
        service.updateAlertSettings(dto("jane@example.com"));
        service.confirmEmail(lastToken());

        service.updateAlertSettings(disabledDto());
        AlertSettingsDto paused = service.getAlertSettings();

        assertThat(store.get(TENANT).isEnabled()).isFalse();
        assertThat(paused.getChannels()).isEmpty();
        assertThat(paused.getPausedEmail())
                .containsEntry("address", "jane@example.com")
                .containsEntry("verified", true);

        AlertSettingsDto active = service.updateAlertSettings(dto("jane@example.com"));

        assertThat(sent).hasSize(1);
        assertThat(active.getPausedEmail()).isNull();
        assertThat(active.getChannels().get("email")).containsEntry("verified", true);
    }

    @Test
    void disabledSettingsCanBeSavedWithoutAnyAddress() {
        AlertSettingsDto result = service.updateAlertSettings(disabledDto());

        // The email column is NOT NULL.
        assertThat(store.get(TENANT).getEmail()).isEmpty();
        assertThat(result.getChannels()).isEmpty();
        assertThat(result.getPausedEmail()).isNull();
        assertThat(sent).isEmpty();
    }
}
