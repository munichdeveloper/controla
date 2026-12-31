package de.atstck.controla.service;

import jakarta.mail.Multipart;
import jakarta.mail.Part;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Properties;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Confirmation and password reset mail follow {@code EMAIL_LOCALE}; German is the default. */
class EmailServiceLanguageTest {

    private static final String URL = "https://controla.example.test/x?token=test-token";

    private final JavaMailSender sender = mock(JavaMailSender.class);

    private EmailService service(String locale, String branding) {
        when(sender.createMimeMessage()).thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        EmailService service = new EmailService(sender);
        ReflectionTestUtils.setField(service, "mailFrom", "noreply@controla.local");
        ReflectionTestUtils.setField(service, "mailFromName", "controla");
        ReflectionTestUtils.setField(service, "emailBranding", branding);
        if (locale != null) ReflectionTestUtils.setField(service, "emailLocale", locale);
        return service;
    }

    private MimeMessage sent() {
        ArgumentCaptor<MimeMessage> message = ArgumentCaptor.forClass(MimeMessage.class);
        verify(sender).send(message.capture());
        return message.getValue();
    }

    private static String body(Part part) throws Exception {
        Object content = part.getContent();
        if (content instanceof Multipart multipart) {
            return body(multipart.getBodyPart(0));
        }
        return (String) content;
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"de_DE", "fr_FR"})
    void germanVerification(String locale) throws Exception {
        service(locale, "controla").sendAlertEmailVerificationEmail("jane@example.com", URL, 48);

        MimeMessage message = sent();
        assertThat(message.getSubject()).isEqualTo("Controla: Alarm-E-Mail-Adresse bestätigen");
        assertThat(body(message)).isEqualTo("<!DOCTYPE html>"
                + "<html lang=\"de\"><head><meta charset=\"UTF-8\"></head><body>"
                + "<h2>Alarm-E-Mail-Adresse bestätigen</h2>"
                + "<p>Hallo,</p>"
                + "<p>diese Adresse wurde in Controla als Empfänger für Alarm-Benachrichtigungen eingetragen. "
                + "Bitte bestätigen Sie die Adresse, damit Controla Alarme an sie senden darf.</p>"
                + "<p><a href=\"" + URL + "\">Adresse bestätigen</a></p>"
                + "<p>Oder kopieren Sie diesen Link in Ihren Browser:<br>" + URL + "</p>"
                + "<p>Dieser Link ist 48 Stunden gültig.</p>"
                + "<p>Falls Sie diese Adresse nicht eingetragen haben, können Sie diese E-Mail ignorieren. "
                + "Es werden dann keine Alarme an Sie gesendet.</p>"
                + "<p>Mit freundlichen Grüßen,<br>Ihr Controla Team</p>"
                + "</body></html>");
    }

    @ParameterizedTest
    @ValueSource(strings = {"en", "en_US", "en-GB"})
    void englishVerification(String locale) throws Exception {
        service(locale, "controla").sendAlertEmailVerificationEmail("jane@example.com", URL, 48);

        MimeMessage message = sent();
        assertThat(message.getSubject()).isEqualTo("Controla: Confirm alert email address");
        assertThat(body(message)).contains("<html lang=\"en\">", "Confirm address", "valid for 48 hours", URL)
                .doesNotContain("Adresse", "Hallo");
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"de_DE"})
    void germanPasswordReset(String locale) throws Exception {
        service(locale, "controla").sendPasswordResetEmail("jane@example.com", "jane", URL);

        MimeMessage message = sent();
        assertThat(message.getSubject()).isEqualTo("Passwort zurücksetzen");
        assertThat(body(message)).contains("<html lang=\"de\">", "Hallo <strong>jane</strong>", URL);
    }

    @ParameterizedTest
    @ValueSource(strings = {"en", "en_US", "en-GB"})
    void englishPasswordReset(String locale) throws Exception {
        service(locale, "controla").sendPasswordResetEmail("jane@example.com", "jane", URL);

        MimeMessage message = sent();
        assertThat(message.getSubject()).isEqualTo("Password Reset Request");
        assertThat(body(message)).contains("<html lang=\"en\">", "Hello <strong>jane</strong>", URL);
    }

    @Test
    void germanPasswordResetWithoutTemplate() throws Exception {
        service("de_DE", "unknown").sendPasswordResetEmail("jane@example.com", "jane", URL);

        assertThat(body(sent())).contains("<h2>Passwort zurücksetzen</h2><p>Hallo jane,</p>",
                "<p>Dieser Link ist 24 Stunden gültig.</p>",
                "<p>Mit freundlichen Grüßen,<br>Ihr controla Team</p>");
    }

    @Test
    void englishPasswordResetWithoutTemplate() throws Exception {
        service("en-GB", "unknown").sendPasswordResetEmail("jane@example.com", "jane", URL);

        assertThat(body(sent())).contains("<h2>Reset Your Password</h2><p>Hello jane,</p>")
                .doesNotContain("Passwort");
    }
}
