package de.atstck.controla.service;

import de.atstck.controla.config.ApiMessages;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;

@Service
public class EmailService {

    private static final Logger log = LoggerFactory.getLogger(EmailService.class);

    private final JavaMailSender mailSender;

    @Value("${mail.from:noreply@controla.local}")
    private String mailFrom;

    @Value("${mail.from-name:controla}")
    private String mailFromName;

    @Value("${app.email.locale:de_DE}")
    private String emailLocale = "de_DE";

    @Value("${app.email.branding:controla}")
    private String emailBranding;

    public EmailService(JavaMailSender mailSender) {
        this.mailSender = mailSender;
    }

    /**
     * Sendet eine Passwort-Reset-E-Mail
     */
    public void sendPasswordResetEmail(String toEmail, String username, String resetUrl) {
        try {
            String subject = ApiMessages.get(mailLocale(), "mail.passwordReset.subject");
            String htmlContent = loadEmailTemplate(username, resetUrl);

            sendHtmlEmail(toEmail, subject, htmlContent);
            log.info("Password reset email sent to: {}", toEmail);
        } catch (Exception e) {
            log.error("Failed to send password reset email to: {}", toEmail, e);
            throw new RuntimeException("Fehler beim Senden der E-Mail", e);
        }
    }

    /**
     * Sendet die Bestätigungsmail für die Alarm-E-Mail-Adresse (Double-Opt-in).
     */
    public void sendAlertEmailVerificationEmail(String toEmail, String confirmUrl, int validityHours) {
        try {
            Locale locale = mailLocale();
            String html = "<!DOCTYPE html>" +
                    "<html lang=\"" + locale.getLanguage() + "\"><head><meta charset=\"UTF-8\"></head><body>" +
                    "<h2>" + ApiMessages.get(locale, "mail.verification.heading") + "</h2>" +
                    "<p>" + ApiMessages.get(locale, "mail.verification.greeting") + "</p>" +
                    "<p>" + ApiMessages.get(locale, "mail.verification.intro") + "</p>" +
                    "<p><a href=\"" + confirmUrl + "\">" + ApiMessages.get(locale, "mail.verification.action") + "</a></p>" +
                    "<p>" + ApiMessages.get(locale, "mail.verification.copyLink") + "<br>" + confirmUrl + "</p>" +
                    "<p>" + ApiMessages.get(locale, "mail.verification.validity", validityHours) + "</p>" +
                    "<p>" + ApiMessages.get(locale, "mail.verification.ignore") + "</p>" +
                    "<p>" + ApiMessages.get(locale, "mail.verification.signature") + "</p>" +
                    "</body></html>";
            sendHtmlEmail(toEmail, ApiMessages.get(locale, "mail.verification.subject"), html);
            log.info("Alert email verification sent");
        } catch (Exception e) {
            log.error("Failed to send alert email verification", e);
            throw new RuntimeException("Fehler beim Senden der E-Mail", e);
        }
    }

    private Locale mailLocale() {
        return ApiMessages.fromSetting(emailLocale);
    }

    /**
     * Lädt das E-Mail-Template und ersetzt Platzhalter
     */
    private String loadEmailTemplate(String username, String resetUrl) {
        // Settings like "en" or "en-GB" have no template directory of their own.
        List<String> directories = Locale.ENGLISH.equals(mailLocale())
                ? List.of(emailLocale, "en_US")
                : List.of(emailLocale);

        for (String directory : directories) {
            String templatePath = String.format("email-templates/%s/%s/password-reset/email.html",
                    directory, emailBranding);
            try {
                ClassPathResource resource = new ClassPathResource(templatePath);
                String template = new String(resource.getInputStream().readAllBytes(), StandardCharsets.UTF_8);

                // Platzhalter ersetzen
                template = template.replace("{{username}}", username);
                template = template.replace("{{resetUrl}}", resetUrl);

                return template;
            } catch (IOException e) {
                log.warn("Template not found: {}", templatePath);
            }
        }
        return getFallbackTemplate(username, resetUrl);
    }

    /**
     * Fallback-Template, falls keine spezifische Vorlage gefunden wird
     */
    private String getFallbackTemplate(String username, String resetUrl) {
        Locale locale = mailLocale();
        return "<!DOCTYPE html>" +
                "<html><head><meta charset=\"UTF-8\"></head><body>" +
                "<h2>" + ApiMessages.get(locale, "mail.passwordReset.heading") + "</h2>" +
                "<p>" + ApiMessages.get(locale, "mail.passwordReset.greeting", username) + "</p>" +
                "<p>" + ApiMessages.get(locale, "mail.passwordReset.intro") + "</p>" +
                "<p>" + ApiMessages.get(locale, "mail.passwordReset.action") + "</p>" +
                "<p><a href=\"" + resetUrl + "\">" + resetUrl + "</a></p>" +
                "<p>" + ApiMessages.get(locale, "mail.passwordReset.validity") + "</p>" +
                "<p>" + ApiMessages.get(locale, "mail.passwordReset.ignore") + "</p>" +
                "<p>" + ApiMessages.get(locale, "mail.passwordReset.signature") + "</p>" +
                "</body></html>";
    }

    /**
     * Sendet eine HTML-E-Mail
     */
    private void sendHtmlEmail(String to, String subject, String htmlContent) throws MessagingException {
        MimeMessage message = mailSender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");

        helper.setFrom(mailFromName + " <" + mailFrom + ">");
        helper.setTo(to);
        helper.setSubject(subject);
        helper.setText(htmlContent, true);

        mailSender.send(message);
    }
}

