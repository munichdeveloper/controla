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
}
