package de.atstck.controla.services;

import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class ServiceProbeConfiguration {

    @Bean
    @ConditionalOnMissingBean(ServiceProbeStatusProvider.class)
    ServiceProbeStatusProvider noopServiceProbeStatusProvider() {
        return new NoopServiceProbeStatusProvider();
    }
}
