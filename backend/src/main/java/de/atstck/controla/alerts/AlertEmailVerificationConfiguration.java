package de.atstck.controla.alerts;

import de.atstck.controla.service.EmailService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class AlertEmailVerificationConfiguration {

    @Bean
    @ConditionalOnMissingBean(AlertEmailVerificationSender.class)
    public AlertEmailVerificationSender alertEmailVerificationSender(EmailService emailService) {
        return (to, confirmUrl) ->
                emailService.sendAlertEmailVerificationEmail(to, confirmUrl, AlertEmailVerificationSender.VALIDITY_HOURS);
    }
}
