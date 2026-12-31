package de.atstck.controla.instance.scopes;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import de.atstck.controla.instance.Instance;
import de.atstck.controla.instance.InstanceCredentialService;
import de.atstck.controla.instance.InstanceRepository;
import de.atstck.controla.instance.scopes.ApiKeyScopeRequirement.Impact;
import de.atstck.controla.security.CryptoService;
import de.atstck.controla.security.TenantContext;
import de.atstck.controla.service.InstanceHttpClient;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ApiKeyCheckTest {

    private static final String TENANT = "tenant-a";
    private static final String KEY = "dummy-api-key-for-request";
    private static final String STORED_KEY = "dummy-api-key-stored";
    private static final String ALL_SCOPES = """
            {"data":{"scopes":["workflow:list","workflow:read","execution:list","user:list"],"resources":{},"filters":{},"specUrl":"x"}}
            """;

    private final InstanceRepository repository = mock(InstanceRepository.class);
    private final CryptoService crypto = mock(CryptoService.class);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();
    private final Logger rootLogger = (Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME);
    private static final String BASE = "https://n8n.example.com";
    private Level previousLevel;
    private final RestTemplate restTemplate = new RestTemplate();
    private MockRestServiceServer server;

    @BeforeEach
    void setUp() throws Exception {
        TenantContext.setTenantId(TENANT);
        server = MockRestServiceServer.bindTo(restTemplate).ignoreExpectOrder(true).build();
        logs.start();
        previousLevel = rootLogger.getLevel();
        rootLogger.setLevel(Level.DEBUG);
        rootLogger.addAppender(logs);
        when(crypto.decrypt(anyString(), any())).thenReturn(STORED_KEY);
    }

    @AfterEach
    void tearDown() {
        rootLogger.detachAppender(logs);
        rootLogger.setLevel(previousLevel); // later tests in the same JVM must not log at DEBUG
        logs.stop();
        TenantContext.clear();
    }

    private MockMvc mvc(ApiKeyScopeRequirementProvider... extra) {
        List<ApiKeyScopeRequirementProvider> providers = new ArrayList<>();
        providers.add(new CommunityScopeRequirements());
        providers.addAll(List.of(extra));
        InstanceHttpClient httpClient = mock(InstanceHttpClient.class);
        when(httpClient.restTemplate()).thenReturn(restTemplate);
        ApiKeyScopeCheckService service = new ApiKeyScopeCheckService(httpClient, providers, repository,
                new InstanceCredentialService(crypto));
        return MockMvcBuilders.standaloneSetup(new ApiKeyCheckController(service)).build();
    }

    private String body(String baseUrl, String apiKey, String instanceId) {
        return "{\"baseUrl\":" + (baseUrl == null ? "null" : "\"" + baseUrl + "\"")
                + ",\"apiKey\":" + (apiKey == null ? "null" : "\"" + apiKey + "\"")
                + ",\"instanceId\":" + (instanceId == null ? "null" : "\"" + instanceId + "\"") + "}";
    }

    private org.springframework.test.web.servlet.ResultActions check(MockMvc mvc, String baseUrl, String apiKey,
                                                                     String instanceId) throws Exception {
        return mvc.perform(post("/api/instances/api-key-check").contentType(MediaType.APPLICATION_JSON)
                .content(body(baseUrl, apiKey, instanceId)));
    }

    private Instance storedInstance(String id, String baseUrl) {
        Instance instance = new Instance();
        instance.setExternalId(id);
        instance.setBaseUrl(baseUrl);
        instance.setApiKey("encrypted");
        instance.setTenantId(TENANT);
        return instance;
    }

    /** The instance answers {@code path} with the given status and JSON body, expecting the given key. */
    private void respond(String path, String key, HttpStatus status, String body) {
        server.expect(requestTo(BASE + path)).andExpect(method(HttpMethod.GET))
                .andExpect(header("X-N8N-API-KEY", key))
                .andRespond(withStatus(status).contentType(MediaType.APPLICATION_JSON).body(body));
    }

    @Test
    void allScopesPresentReportsNothingMissing() throws Exception {
        respond("/api/v1/discover", KEY, HttpStatus.OK, ALL_SCOPES);

        check(mvc(), BASE, KEY, null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.keyValid").value(true))
                .andExpect(jsonPath("$.scopesKnown").value(true))
                .andExpect(jsonPath("$.scopes.length()").value(4))
                .andExpect(jsonPath("$.missing.length()").value(0))
                .andExpect(jsonPath("$.error").doesNotExist());
        server.verify();
    }

    @Test
    void missingScopesAreReportedPerFunctionWithImpact() throws Exception {
        respond("/api/v1/discover", KEY, HttpStatus.OK, "{\"data\":{\"scopes\":[\"workflow:list\"]}}");

        check(mvc(), BASE + "/", KEY, null)
                .andExpect(jsonPath("$.keyValid").value(true))
                .andExpect(jsonPath("$.scopes[0]").value("workflow:list"))
                .andExpect(jsonPath("$.missing.length()").value(3))
                .andExpect(jsonPath("$.missing[?(@.key=='workflows.overview')].impact").value("REQUIRED"))
                .andExpect(jsonPath("$.missing[?(@.key=='workflows.overview')].missingScopes[0]")
                        .value(org.hamcrest.Matchers.contains("workflow:read")))
                .andExpect(jsonPath("$.missing[?(@.key=='monitoring.executions')].label")
                        .value("Monitoring der Ausführungen und Fehler"))
                .andExpect(jsonPath("$.missing[?(@.key=='monitoring.executions')].impact").value("REQUIRED"))
                .andExpect(jsonPath("$.missing[?(@.key=='monitoring.executions')].missingScopes[0]")
                        .value(org.hamcrest.Matchers.contains("execution:list")))
                .andExpect(jsonPath("$.missing[?(@.key=='instances.status')].impact").value("OPTIONAL"))
                .andExpect(jsonPath("$.missing[?(@.key=='instances.status')].missingScopes[0]")
                        .value(org.hamcrest.Matchers.contains("user:list")));
    }

    @Test
    void unauthorizedKeyIsInvalidWithoutMissingList() throws Exception {
        respond("/api/v1/discover", KEY, HttpStatus.UNAUTHORIZED, "{\"message\":\"unauthorized\"}");

        check(mvc(), BASE, KEY, null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.keyValid").value(false))
                .andExpect(jsonPath("$.scopesKnown").value(false))
                .andExpect(jsonPath("$.missing.length()").value(0));
    }

    @Test
    void oldN8nWithValidKeyHasUnknownScopes() throws Exception {
        respond("/api/v1/discover", KEY, HttpStatus.NOT_FOUND, "{}");
        respond("/api/v1/workflows?limit=1", KEY, HttpStatus.OK, "{\"data\":[]}");

        check(mvc(), BASE, KEY, null)
                .andExpect(jsonPath("$.keyValid").value(true))
                .andExpect(jsonPath("$.scopesKnown").value(false))
                .andExpect(jsonPath("$.missing.length()").value(0));
    }

    @Test
    void oldN8nWithInvalidKeyIsInvalid() throws Exception {
        respond("/api/v1/discover", KEY, HttpStatus.NOT_FOUND, "{}");
        respond("/api/v1/workflows?limit=1", KEY, HttpStatus.UNAUTHORIZED, "{}");

        check(mvc(), BASE, KEY, null)
                .andExpect(jsonPath("$.keyValid").value(false))
                .andExpect(jsonPath("$.scopesKnown").value(false))
                .andExpect(jsonPath("$.missing.length()").value(0));
    }

    @Test
    void unreachableInstanceYieldsErrorWithStatus200() throws Exception {
        server.expect(requestTo(BASE + "/api/v1/discover")).andRespond(withException(new IOException("refused")));
        check(mvc(), BASE, KEY, null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.keyValid").value(false))
                .andExpect(jsonPath("$.scopesKnown").value(false))
                .andExpect(jsonPath("$.error").isNotEmpty())
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString(KEY))));
    }

    @Test
    void storedKeyOfOwnInstanceIsUsedWhenApiKeyIsEmpty() throws Exception {
        respond("/api/v1/discover", STORED_KEY, HttpStatus.OK, ALL_SCOPES);
        when(repository.findByExternalIdAndTenantId("inst_1", TENANT))
                .thenReturn(Optional.of(storedInstance("inst_1", BASE)));

        check(mvc(), BASE, "", "inst_1")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.keyValid").value(true))
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString(STORED_KEY))));
        server.verify();
    }

    @Test
    void storedKeyIsNeverSentToAnotherUrl() throws Exception {
        when(repository.findByExternalIdAndTenantId("inst_1", TENANT))
                .thenReturn(Optional.of(storedInstance("inst_1", "https://n8n.example.com")));

        check(mvc(), "https://other.example.com", null, "inst_1").andExpect(status().isBadRequest());

        server.verify(); // no request was made, so the stored key never left Controla
    }

    @Test
    void foreignInstanceIsNotFound() throws Exception {
        when(repository.findByExternalIdAndTenantId("inst_other", TENANT)).thenReturn(Optional.empty());

        check(mvc(), BASE, "", "inst_other").andExpect(status().isNotFound());

        verify(repository).findByExternalIdAndTenantId("inst_other", TENANT);
        verify(crypto, never()).decrypt(anyString(), any());
    }

    @Test
    void missingKeyAndInstanceIsBadRequest() throws Exception {
        check(mvc(), BASE, "", null).andExpect(status().isBadRequest());
    }

    @Test
    void additionalProviderBeanContributesItsFunctions() throws Exception {
        respond("/api/v1/discover", KEY, HttpStatus.OK, ALL_SCOPES);
        ApiKeyScopeRequirementProvider extra = () -> List.of(new ApiKeyScopeRequirement(
                "backups.restore", "Wiederherstellung", List.of("workflow:create", "workflow:read"), Impact.REQUIRED));

        check(mvc(extra), BASE, KEY, null)
                .andExpect(jsonPath("$.missing.length()").value(1))
                .andExpect(jsonPath("$.missing[0].key").value("backups.restore"))
                .andExpect(jsonPath("$.missing[0].label").value("Wiederherstellung"))
                .andExpect(jsonPath("$.missing[0].impact").value("REQUIRED"))
                .andExpect(jsonPath("$.missing[0].missingScopes[0]").value("workflow:create"));
    }

    @Test
    void noLogContainsTheApiKey() throws Exception {
        server = MockRestServiceServer.bindTo(restTemplate).ignoreExpectOrder(true).build();
        server.expect(ExpectedCount.manyTimes(), requestTo(BASE + "/api/v1/discover"))
                .andRespond(withStatus(HttpStatus.UNAUTHORIZED));
        when(repository.findByExternalIdAndTenantId("inst_1", TENANT))
                .thenReturn(Optional.of(storedInstance("inst_1", BASE)));
        MockMvc mvc = mvc();

        check(mvc, BASE, KEY, null);
        check(mvc, BASE, null, "inst_1");
        server = MockRestServiceServer.bindTo(restTemplate).build();
        server.expect(requestTo(BASE + "/api/v1/discover")).andRespond(withException(new IOException("refused " + BASE)));
        check(mvc, BASE, KEY, null);

        assertThat(logs.list).noneMatch(event -> event.getFormattedMessage().contains(KEY)
                || event.getFormattedMessage().contains(STORED_KEY)
                || String.valueOf(event.getThrowableProxy()).contains(KEY));
        assertThat(new ApiKeyCheckRequest("https://n8n.example.com", KEY, null).toString()).doesNotContain(KEY);
    }

    @Test
    void communityRequirementsListTheCommunityFunctions() {
        assertThat(new CommunityScopeRequirements().requirements())
                .extracting(ApiKeyScopeRequirement::key)
                .contains("workflows.overview", "monitoring.executions", "instances.status");
    }

    @Test
    void scopeLabelsFollowTheLanguage() {
        assertThat(new CommunityScopeRequirements().requirements(java.util.Locale.ENGLISH))
                .extracting(ApiKeyScopeRequirement::label)
                .contains("Workflow overview and export");

        ApiKeyScopeRequirementProvider unaware = () -> List.of(new ApiKeyScopeRequirement(
                "premium.x", "Sicherung", List.of("x:y"), ApiKeyScopeRequirement.Impact.OPTIONAL));
        assertThat(unaware.requirements(java.util.Locale.ENGLISH))
                .extracting(ApiKeyScopeRequirement::label).containsExactly("Sicherung");
    }
}
