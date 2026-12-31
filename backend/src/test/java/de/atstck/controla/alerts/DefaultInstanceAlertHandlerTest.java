package de.atstck.controla.alerts;

import de.atstck.controla.instance.Instance;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

import java.time.LocalDateTime;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DefaultInstanceAlertHandlerTest {

    private final AlertSettingsRepository repository = mock(AlertSettingsRepository.class);
    private final JavaMailSender mailSender = mock(JavaMailSender.class);
    private final DefaultInstanceAlertHandler handler = new DefaultInstanceAlertHandler(repository, mailSender);
    private final Instance instance = new Instance();
    private final AlertSettings settings = new AlertSettings();

    @BeforeEach
    void setUp() {
        instance.setTenantId("tenant-a");
        instance.setExternalId("i1");
        instance.setName("n8n");
        instance.setBaseUrl("https://n8n.example.test");
        settings.setTenantId("tenant-a");
        settings.setEmail("jane@example.com");
        settings.setEnabled(true);
        settings.setNotifyOnInstanceOffline(true);
        when(repository.findByTenantId("tenant-a")).thenReturn(Optional.of(settings));
    }

    @Test
    void offlineAlertIsNotSentToUnverifiedAddress() {
        handler.handleInstanceOffline(instance);
        handler.handleInstanceOnline(instance);

        verify(mailSender, never()).send(any(SimpleMailMessage.class));
    }

    @Test
    void offlineAndOnlineAlertsAreSentToVerifiedAddress() {
        settings.setEmailVerifiedAt(LocalDateTime.now());

        handler.handleInstanceOffline(instance);
        handler.handleInstanceOnline(instance);

        verify(mailSender, org.mockito.Mockito.times(2)).send(any(SimpleMailMessage.class));
    }

    @Test
    void noAlertsAreSentWhileDisabledEvenToVerifiedAddress() {
        settings.setEmailVerifiedAt(LocalDateTime.now());
        settings.setEnabled(false);

        handler.handleInstanceOffline(instance);
        handler.handleInstanceOnline(instance);

        verify(mailSender, never()).send(any(SimpleMailMessage.class));
    }

    @Test
    void alertMailsFollowTheEmailLocaleAndDefaultToGerman() {
        settings.setEmailVerifiedAt(LocalDateTime.now());

        assertAlerts(null,
                "n8n Instanz Offline: n8n",
                "Die n8n Instanz 'n8n' (https://n8n.example.test) ist nicht mehr erreichbar.",
                "n8n Instanz wieder Online: n8n",
                "Die n8n Instanz 'n8n' (https://n8n.example.test) ist wieder erreichbar.");
        for (String locale : new String[]{"en", "en_US", "en-GB"}) {
            assertAlerts(locale,
                    "n8n instance offline: n8n",
                    "The n8n instance 'n8n' (https://n8n.example.test) is no longer reachable.",
                    "n8n instance back online: n8n",
                    "The n8n instance 'n8n' (https://n8n.example.test) is reachable again.");
        }
    }

    private void assertAlerts(String locale, String offlineSubject, String offlineText,
                              String onlineSubject, String onlineText) {
        org.mockito.Mockito.clearInvocations(mailSender);
        if (locale != null) {
            org.springframework.test.util.ReflectionTestUtils.setField(handler, "emailLocale", locale);
        }

        handler.handleInstanceOffline(instance);
        handler.handleInstanceOnline(instance);

        var messages = org.mockito.ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender, org.mockito.Mockito.times(2)).send(messages.capture());
        org.assertj.core.api.Assertions.assertThat(messages.getAllValues())
                .extracting(SimpleMailMessage::getSubject, SimpleMailMessage::getText)
                .containsExactly(org.assertj.core.api.Assertions.tuple(offlineSubject, offlineText),
                        org.assertj.core.api.Assertions.tuple(onlineSubject, onlineText));
    }
}
