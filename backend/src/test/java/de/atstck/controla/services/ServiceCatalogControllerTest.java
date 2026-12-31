package de.atstck.controla.services;

import de.atstck.controla.instance.Instance;
import de.atstck.controla.instance.InstanceCredentialService;
import de.atstck.controla.instance.InstanceRepository;
import de.atstck.controla.security.TenantContext;
import de.atstck.controla.service.N8nApiClient;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ServiceCatalogControllerTest {

    private static final String TENANT = "tenant-a";

    private final InstanceRepository repository = mock(InstanceRepository.class);
    private final InstanceCredentialService credentials = mock(InstanceCredentialService.class);
    private final N8nApiClient n8n = mock(N8nApiClient.class);
    private MockMvc mvc;
    private Instance instance;

    private static Map<String, Object> workflow() {
        return Map.of("id", "w1", "name", "Mail", "active", true, "nodes", List.of(Map.of(
                "name", "Send", "type", "n8n-nodes-base.emailSend",
                "credentials", Map.of("smtp", Map.of("id", "c1", "name", "Mailserver")))));
    }

    @BeforeEach
    void setUp() {
        TenantContext.setTenantId(TENANT);
        instance = new Instance();
        instance.setExternalId("i1");
        instance.setTenantId(TENANT);
        instance.setBaseUrl("https://n8n.example.com");
        when(repository.findByExternalIdAndTenantId("i1", TENANT)).thenReturn(Optional.of(instance));
        when(credentials.getDecryptedApiKey(any())).thenReturn("dummy-api-key");
        when(n8n.getRawWorkflows(anyString(), anyString())).thenReturn(List.of(workflow()));
        ServiceCatalogService service = new ServiceCatalogService(repository, credentials, n8n,
                new ServiceDetector(), new NoopServiceProbeStatusProvider());
        mvc = MockMvcBuilders.standaloneSetup(new ServiceCatalogController(service)).build();
    }

    @AfterEach
    void clear() {
        TenantContext.clear();
    }

    @Test
    void returnsCatalog() throws Exception {
        mvc.perform(get("/api/instances/i1/services"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.instanceId").value("i1"))
                .andExpect(jsonPath("$.workflowCount").value(1))
                .andExpect(jsonPath("$.scannedAt").exists())
                .andExpect(jsonPath("$.services[0].usedBy[0].workflowId").value("w1"))
                .andExpect(jsonPath("$.services[0].probe").value((Object) null));
    }

    @Test
    void foreignTenantOrUnknownInstanceIs404() throws Exception {
        TenantContext.setTenantId("tenant-b");
        mvc.perform(get("/api/instances/i1/services")).andExpect(status().isNotFound());
        mvc.perform(get("/api/instances/nope/services")).andExpect(status().isNotFound());
    }

    @Test
    void archivedInstanceIs409() throws Exception {
        instance.setArchivedAt(Instant.now());
        mvc.perform(get("/api/instances/i1/services"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("pausiert")));
        verify(n8n, never()).getRawWorkflows(anyString(), anyString());
    }

    @Test
    void n8nFailureIs502WithoutLeakingApiKey() throws Exception {
        when(n8n.getRawWorkflows(anyString(), anyString())).thenThrow(new RuntimeException("boom dummy-api-key"));
        String body = mvc.perform(get("/api/instances/i1/services"))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.error").exists())
                .andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("dummy-api-key").doesNotContain("boom");
    }

    @Test
    void resultIsCachedAndRefreshBypassesCache() throws Exception {
        mvc.perform(get("/api/instances/i1/services")).andExpect(status().isOk());
        mvc.perform(get("/api/instances/i1/services")).andExpect(status().isOk());
        verify(n8n, times(1)).getRawWorkflows(anyString(), anyString());
        mvc.perform(get("/api/instances/i1/services").param("refresh", "true")).andExpect(status().isOk());
        verify(n8n, times(2)).getRawWorkflows(anyString(), anyString());
    }

    @Test
    void defaultProviderIsActiveWithoutOwnBean() {
        new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(ServiceProbeConfiguration.class))
                .run(context -> assertThat(context.getBean(ServiceProbeStatusProvider.class))
                        .isInstanceOf(NoopServiceProbeStatusProvider.class));
    }

    @Test
    void ownProviderReplacesDefault() {
        ServiceProbeStatusProvider own = (id, keys) -> Map.of();
        new ApplicationContextRunner()
                .withBean(ServiceProbeStatusProvider.class, () -> own)
                .withConfiguration(AutoConfigurations.of(ServiceProbeConfiguration.class))
                .run(context -> assertThat(context.getBean(ServiceProbeStatusProvider.class)).isSameAs(own));
    }

    @Test
    void errorsFollowAcceptLanguage() throws Exception {
        when(n8n.getRawWorkflows(anyString(), anyString())).thenThrow(new RuntimeException("down"));
        mvc.perform(get("/api/instances/i1/services").header("Accept-Language", "en"))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.startsWith("n8n is not reachable")));

        instance.setArchivedAt(java.time.Instant.now());
        mvc.perform(get("/api/instances/i1/services").header("Accept-Language", "en"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.startsWith("Monitoring of this instance")));
    }
}
