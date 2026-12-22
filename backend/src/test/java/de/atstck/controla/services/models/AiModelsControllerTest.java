package de.atstck.controla.services.models;

import de.atstck.controla.instance.Instance;
import de.atstck.controla.instance.InstanceCredentialService;
import de.atstck.controla.instance.InstanceRepository;
import de.atstck.controla.security.TenantContext;
import de.atstck.controla.service.N8nApiClient;
import de.atstck.controla.services.ServiceProbeStatusProvider;
import de.atstck.controla.services.ServiceCatalogService;
import de.atstck.controla.services.ServiceDetector;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.boot.test.util.TestPropertyValues;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.client.RestTemplate;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AiModelsControllerTest {

    private static final String TENANT = "tenant-a";

    private final InstanceRepository repository = mock(InstanceRepository.class);
    private final InstanceCredentialService credentials = mock(InstanceCredentialService.class);
    private final N8nApiClient n8n = mock(N8nApiClient.class);
    private MockMvc mvc;
    private Instance instance;

    @BeforeEach
    void setUp() {
        TenantContext.setTenantId(TENANT);
        instance = new Instance();
        instance.setExternalId("i1");
        instance.setTenantId(TENANT);
        instance.setBaseUrl("https://n8n.example.com");
        instance.setVersion("2.1.0");
        when(repository.findByExternalIdAndTenantId("i1", TENANT)).thenReturn(Optional.of(instance));
        when(credentials.getDecryptedApiKey(any())).thenReturn("dummy-api-key");
        when(n8n.getRawWorkflows(anyString(), anyString())).thenReturn(List.of(Map.of(
                "id", "w1", "name", "Chat", "active", false, "nodes", List.of(Map.of(
                        "name", "Model", "type", "@n8n/n8n-nodes-langchain.lmChatOpenAi", "typeVersion", 1.2,
                        "parameters", Map.of("model", "gpt-4o"))))));
        ServiceCatalogService catalog = new ServiceCatalogService(repository, credentials, n8n,
                new ServiceDetector(), mock(ServiceProbeStatusProvider.class));
        ModelShutdownService shutdowns = new ModelShutdownService(new RestTemplate(), false, "", java.time.Clock.systemUTC());
        AiModelsService service = new AiModelsService(catalog, new AiModelDetector(shutdowns, new NoopObservedModelProvider()),
                shutdowns);
        mvc = MockMvcBuilders.standaloneSetup(new AiModelsController(service))
                .setMessageConverters(new MappingJackson2HttpMessageConverter(Jackson2ObjectMapperBuilder.json()
                        .featuresToDisable(com.fasterxml.jackson.databind.SerializationFeature.WRITE_DATES_AS_TIMESTAMPS).build()))
                .build();
    }

    @AfterEach
    void clear() {
        TenantContext.clear();
    }

    @Test
    void returnsFindings() throws Exception {
        mvc.perform(get("/api/instances/i1/ai-models"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.instanceId").value("i1"))
                .andExpect(jsonPath("$.scannedAt").exists())
                .andExpect(jsonPath("$.listUpdatedAt").exists())
                .andExpect(jsonPath("$.summary.total").value(1))
                .andExpect(jsonPath("$.summary.certain").value(1))
                .andExpect(jsonPath("$.findings[0].workflowId").value("w1"))
                .andExpect(jsonPath("$.findings[0].workflowName").value("Chat"))
                .andExpect(jsonPath("$.findings[0].workflowActive").value(false))
                .andExpect(jsonPath("$.findings[0].nodeName").value("Model"))
                .andExpect(jsonPath("$.findings[0].provider").value("openai"))
                .andExpect(jsonPath("$.findings[0].model").value("gpt-4o"))
                .andExpect(jsonPath("$.findings[0].level").value("CERTAIN"))
                .andExpect(jsonPath("$.findings[0].reason").value("MODEL_IN_NODE"))
                .andExpect(jsonPath("$.findings[0].shutdownDate").value("2027-01-14"))
                .andExpect(jsonPath("$.findings[0].daysUntilShutdown").exists())
                .andExpect(jsonPath("$.findings[0].effect").value("shutdown"));
    }

    @Test
    void usesTheServiceCatalogCacheAndRefreshBypassesIt() throws Exception {
        mvc.perform(get("/api/instances/i1/ai-models")).andExpect(status().isOk());
        mvc.perform(get("/api/instances/i1/ai-models")).andExpect(status().isOk());
        verify(n8n, times(1)).getRawWorkflows(anyString(), anyString());

        mvc.perform(get("/api/instances/i1/ai-models?refresh=true")).andExpect(status().isOk());
        verify(n8n, times(2)).getRawWorkflows(anyString(), anyString());
    }

    @Test
    void unknownInstanceIs404() throws Exception {
        mvc.perform(get("/api/instances/nope/ai-models")).andExpect(status().isNotFound());
    }

    @Test
    void unreachableN8nIs502() throws Exception {
        when(n8n.getRawWorkflows(anyString(), anyString())).thenThrow(new RuntimeException("boom"));
        mvc.perform(get("/api/instances/i1/ai-models?refresh=true")).andExpect(status().isBadGateway());
    }

    @Test
    void archivedInstanceIs409() throws Exception {
        instance.setArchivedAt(Instant.now());
        mvc.perform(get("/api/instances/i1/ai-models")).andExpect(status().isConflict());
    }

    @Test
    void beansWireUpWithoutHttp() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            TestPropertyValues.of("controla.model-shutdowns.refresh.enabled=false").applyTo(context);
            context.registerBean(InstanceRepository.class, () -> mock(InstanceRepository.class));
            context.registerBean(InstanceCredentialService.class, () -> mock(InstanceCredentialService.class));
            context.registerBean(N8nApiClient.class, () -> mock(N8nApiClient.class));
            context.registerBean(RestTemplate.class, () -> new RestTemplate());
            context.register(de.atstck.controla.services.ServiceProbeConfiguration.class, ServiceDetector.class,
                    ServiceCatalogService.class, AiModelsConfiguration.class, ModelShutdownService.class,
                    AiModelDetector.class, AiModelsService.class, AiModelsController.class);
            context.refresh();

            assertThat(context.getBean(ObservedModelProvider.class)).isInstanceOf(NoopObservedModelProvider.class);
            assertThat(context.getBean(ModelShutdownService.class).current().models()).isNotEmpty();
            assertThat(context.getBean(AiModelDetector.class)).isNotNull();
        }
    }
}
