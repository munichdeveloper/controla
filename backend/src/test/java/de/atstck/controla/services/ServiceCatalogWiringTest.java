package de.atstck.controla.services;

import de.atstck.controla.instance.InstanceCredentialService;
import de.atstck.controla.instance.InstanceRepository;
import de.atstck.controla.service.N8nApiClient;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/** The service catalog beans wire up in a Spring context (constructor selection, conditional default provider). */
class ServiceCatalogWiringTest {

    @Test
    void communityWiring() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.registerBean(InstanceRepository.class, () -> mock(InstanceRepository.class));
            context.registerBean(InstanceCredentialService.class, () -> mock(InstanceCredentialService.class));
            context.registerBean(N8nApiClient.class, () -> mock(N8nApiClient.class));
            context.register(ServiceProbeConfiguration.class, ServiceDetector.class,
                    ServiceCatalogService.class, ServiceCatalogController.class);
            context.refresh();

            assertThat(context.getBean(ServiceCatalogController.class)).isNotNull();
            assertThat(context.getBean(ServiceProbeStatusProvider.class))
                    .isInstanceOf(NoopServiceProbeStatusProvider.class);
        }
    }
}
