package de.atstck.controla.services.models;

import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class AiModelsConfiguration {

    @Bean
    @ConditionalOnMissingBean(ObservedModelProvider.class)
    ObservedModelProvider noopObservedModelProvider() {
        return new NoopObservedModelProvider();
    }
}
