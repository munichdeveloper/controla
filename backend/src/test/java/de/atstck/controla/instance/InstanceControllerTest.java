package de.atstck.controla.instance;

import de.atstck.controla.alerts.InstanceAlertHandler;
import de.atstck.controla.license.LicenseService;
import de.atstck.controla.license.CommunityLicenseService;
import de.atstck.controla.security.CryptoService;
import de.atstck.controla.security.TenantContext;
import de.atstck.controla.service.CoreApiClient;
import de.atstck.controla.service.N8nApiClient;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;

import javax.crypto.SecretKey;
import java.util.Collections;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class InstanceControllerTest {

    private static final String TENANT = "hosted-tenant";
    private static final String REQUEST = """
            {"name":"Fourth instance","baseUrl":"https://n8n.example.com","apiKey":"test-key"}
            """;

    private final InstanceRepository repository = mock(InstanceRepository.class);
    private final LicenseService license = mock(LicenseService.class);
    private final CryptoService crypto = mock(CryptoService.class);
    private final N8nApiClient n8n = mock(N8nApiClient.class);
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        TenantContext.setTenantId(TENANT);
        mvc = controller(license);
    }

    private MockMvc controller(LicenseService activeLicense) {
        InstanceService service = new InstanceService(mock(CoreApiClient.class), repository, n8n,
                crypto, activeLicense, mock(InstanceAlertHandler.class), new InstanceCredentialService(crypto));
        return MockMvcBuilders.standaloneSetup(new InstanceController(service)).build();
    }

    @AfterEach
    void clearTenant() {
        TenantContext.clear();
    }

    @ParameterizedTest
    @CsvSource({
            "unreachable, events, nicht erreichbar", "unreachable, error-patterns, nicht erreichbar",
            "unauthorized, events, API-Key abgelehnt", "unauthorized, error-patterns, API-Key abgelehnt",
            "forbidden, events, API-Key abgelehnt", "server-error, error-patterns, konnten nicht von n8n abgerufen"})
    void reportsFailedExecutionQueriesInsteadOfAnEmptyList(String failure, String endpoint, String message)
            throws Exception {
        existingInstanceWithApiKey();
        RuntimeException cause = switch (failure) {
            case "unreachable" -> new ResourceAccessException("I/O error on GET request");
            case "unauthorized" -> HttpClientErrorException.create(HttpStatus.UNAUTHORIZED, "", null, null, null);
            case "forbidden" -> HttpClientErrorException.create(HttpStatus.FORBIDDEN, "", null, null, null);
            default -> HttpServerErrorException.create(HttpStatus.INTERNAL_SERVER_ERROR, "", null, null, null);
        };
        when(n8n.fetchExecutionErrors(any(), any(), anyInt(), any())).thenThrow(cause);

        mvc.perform(get("/api/instances/inst_1/" + endpoint))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("code").value("n8n_unavailable"))
                .andExpect(jsonPath("message").value(containsString(message)));
    }

    @ParameterizedTest
    @ValueSource(strings = {"events", "error-patterns"})
    void returnsAnEmptyListAfterASuccessfulQueryWithoutFailures(String endpoint) throws Exception {
        existingInstanceWithApiKey();
        when(n8n.fetchExecutionErrors(any(), any(), anyInt(), any())).thenReturn(Collections.emptyList());

        mvc.perform(get("/api/instances/inst_1/" + endpoint))
                .andExpect(status().isOk())
                .andExpect(content().json("[]"));
    }

    private void existingInstanceWithApiKey() {
        Instance existing = new Instance();
        existing.setBaseUrl("https://n8n.example.com");
        existing.setApiKey("encrypted-placeholder");
        when(repository.findByExternalIdAndTenantId("inst_1", TENANT)).thenReturn(java.util.Optional.of(existing));
        when(crypto.decrypt(any(), any())).thenReturn("test-key");
    }

    @ParameterizedTest
    @ValueSource(strings = {"javascript:alert(document.domain)//", "data:text/html,x", "file:///etc/passwd",
            "n8n.example.com", "//n8n.example.com", "ftp://n8n.example.com", "http:n8n.example.com",
            "https:///path", "http://:5678", "http://exa mple.com", ""})
    void rejectsBaseUrlsThatAreNotHttpOnCreateAndUpdate(String baseUrl) throws Exception {
        Instance existing = new Instance();
        existing.setName("Existing");
        existing.setBaseUrl("https://n8n.example.com");
        when(repository.findByExternalIdAndTenantId("inst_1", TENANT)).thenReturn(java.util.Optional.of(existing));
        String body = "{\"name\":\"Changed\",\"baseUrl\":\"" + baseUrl + "\",\"apiKey\":\"test-key\"}";

        for (var request : java.util.List.of(post("/api/instances"), put("/api/instances/inst_1"))) {
            mvc.perform(request.contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("code").value("invalid_base_url"))
                    .andExpect(jsonPath("message").isNotEmpty());
        }

        verify(repository, never()).save(any());
        org.junit.jupiter.api.Assertions.assertEquals("Existing", existing.getName());
        org.junit.jupiter.api.Assertions.assertEquals("https://n8n.example.com", existing.getBaseUrl());
    }

    @ParameterizedTest
    @CsvSource(value = {
            "'{\"name\":\"\",\"apiKey\":\"test-key\"}', invalid_name",
            "'{\"name\":\"   \",\"apiKey\":\"test-key\"}', invalid_name",
            "'{\"name\":\"Changed\",\"apiKey\":\"\"}', invalid_api_key",
            "'{\"name\":\"Changed\",\"apiKey\":\"   \"}', invalid_api_key"
    })
    void rejectsBlankNameAndApiKeyOnCreateAndUpdate(String fields, String code) throws Exception {
        Instance existing = new Instance();
        existing.setName("Existing");
        existing.setApiKey("stored-key");
        when(repository.findByExternalIdAndTenantId("inst_1", TENANT)).thenReturn(java.util.Optional.of(existing));
        String body = fields.replaceFirst("\\{", "{\"baseUrl\":\"https://n8n.example.com\",");

        for (var request : java.util.List.of(post("/api/instances"), put("/api/instances/inst_1"))) {
            mvc.perform(request.contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("code").value(code))
                    .andExpect(jsonPath("message").isNotEmpty());
        }

        verify(repository, never()).save(any());
        org.junit.jupiter.api.Assertions.assertEquals("Existing", existing.getName());
        org.junit.jupiter.api.Assertions.assertEquals("stored-key", existing.getApiKey());
    }

    @ParameterizedTest
    @ValueSource(strings = {"{\"baseUrl\":\"https://n8n.example.com\",\"apiKey\":\"test-key\"}",
            "{\"name\":\"New\",\"baseUrl\":\"https://n8n.example.com\"}"})
    void rejectsMissingNameOrApiKeyOnCreate(String body) throws Exception {
        mvc.perform(post("/api/instances").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("message").isNotEmpty());

        verify(repository, never()).save(any());
    }

    @org.junit.jupiter.api.Test
    void trimsNameOnCreateAndUpdateAndKeepsOmittedApiKey() throws Exception {
        configureLicense("Hosted Ops", -1, 0);
        Instance existing = new Instance();
        existing.setName("Existing");
        existing.setBaseUrl("https://n8n.example.com");
        existing.setApiKey("stored-key");
        when(repository.findByExternalIdAndTenantId("inst_1", TENANT)).thenReturn(java.util.Optional.of(existing));
        when(repository.save(any(Instance.class))).thenAnswer(invocation -> invocation.getArgument(0));

        mvc.perform(post("/api/instances").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"  New  \",\"baseUrl\":\"https://n8n.example.com\",\"apiKey\":\"test-key\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("name").value("New"));
        mvc.perform(put("/api/instances/inst_1").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"  Renamed \"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("name").value("Renamed"));

        org.junit.jupiter.api.Assertions.assertEquals("stored-key", existing.getApiKey());
    }

    @ParameterizedTest
    @ValueSource(strings = {"http://localhost:5678", "HTTPS://n8n.example.com/path/", "http://my_n8n:5678",
            "https://müller.example", "http://[::1]:5678"})
    void acceptsHttpBaseUrls(String baseUrl) throws Exception {
        configureLicense("Hosted Ops", -1, 0);
        when(repository.save(any(Instance.class))).thenAnswer(invocation -> invocation.getArgument(0));

        mvc.perform(post("/api/instances").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"n8n\",\"baseUrl\":\"" + baseUrl + "\",\"apiKey\":\"test-key\"}"))
                .andExpect(status().isCreated());
    }

    @ParameterizedTest(name = "{0}: limit={1}, existing={2}")
    @CsvSource({
            "Hosted Ops, -1, 3",
            "Hosted Ops, -1, 12",
            "Premium Edition, -1, 3",
            "Community Edition, 3, 2",
            "Hosted Ops, 5, 4",
            "Premium Edition, 10, 9",
            "Premium Edition, 30, 29"
    })
    void createsInstancesWithinTheLicensedLimit(String edition, int limit, int existing) throws Exception {
        configureLicense(edition, limit, existing);
        SecretKey key = mock(SecretKey.class);
        when(crypto.getMasterKey()).thenReturn(key);
        when(crypto.encrypt("test-key", key)).thenReturn("encrypted-key");
        when(repository.save(any(Instance.class))).thenAnswer(invocation -> invocation.getArgument(0));

        mvc.perform(post("/api/instances").contentType(MediaType.APPLICATION_JSON).content(REQUEST))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("name").value("Fourth instance"))
                .andExpect(jsonPath("baseUrl").value("https://n8n.example.com"));

        verify(repository).save(argThat(instance -> TENANT.equals(instance.getTenantId())
                && "encrypted-key".equals(instance.getApiKey())));
        if (limit == -1) {
            verify(repository, never()).lockInstanceCreation(anyString());
            verify(repository, never()).countByTenantId(anyString());
        } else {
            verify(repository).countByTenantId(TENANT);
        }
        verifyNoStatusRefresh();
    }

    @ParameterizedTest
    @ValueSource(ints = {3, 30, 120})
    void actualCommunityLicenseAllowsCreationBeyondOldAndHostedLimits(int existing) throws Exception {
        when(repository.countByTenantId(TENANT)).thenReturn((long) existing);
        SecretKey key = mock(SecretKey.class);
        when(crypto.getMasterKey()).thenReturn(key);
        when(crypto.encrypt("test-key", key)).thenReturn("encrypted-key");
        when(repository.save(any(Instance.class))).thenAnswer(invocation -> invocation.getArgument(0));

        controller(new CommunityLicenseService())
                .perform(post("/api/instances").contentType(MediaType.APPLICATION_JSON).content(REQUEST))
                .andExpect(status().isCreated());

        verify(repository).save(argThat(instance -> TENANT.equals(instance.getTenantId())));
        verify(repository, never()).lockInstanceCreation(anyString());
        verify(repository, never()).countByTenantId(anyString());
        verifyNoStatusRefresh();
    }

    @ParameterizedTest(name = "{0}: limit={1}, existing={2}")
    @CsvSource({
            "Community Edition, 3, 3",
            "Community Edition, 3, 4",
            "Hosted Ops, 5, 5",
            "Hosted Ops, 5, 6",
            "Hosted Ops, 0, 0",
            "Premium Edition, 10, 10",
            "Premium Edition, 10, 30",
            "Premium Edition, 30, 30"
    })
    void rejectsInstancesAtOrAboveTheLicensedLimit(String edition, int limit, int existing) throws Exception {
        configureLicense(edition, limit, existing);

        mvc.perform(post("/api/instances").contentType(MediaType.APPLICATION_JSON).content(REQUEST))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("code").value("instance_limit_exceeded"))
                .andExpect(jsonPath("message").value("Maximale Anzahl an Instanzen (" + limit + ") für "
                        + edition + " erreicht."));

        verify(repository).countByTenantId(TENANT);
        verify(repository, never()).save(any(Instance.class));
        verifyNoInteractions(crypto);
        verifyNoStatusRefresh();
    }

    @ParameterizedTest
    @CsvSource({
            "name, 256, x, invalid_name, höchstens 255 Zeichen",
            "name, 300, x, invalid_name, höchstens 255 Zeichen",
            "name, 3, '\\u0000', invalid_name, Name enthält ungültige Zeichen",
            "apiKey, 354, k, invalid_api_key, höchstens 353 Zeichen",
            "apiKey, 3, '\\u0000', invalid_api_key, API-Key enthält ungültige Zeichen",
            "baseUrl, 500, p, invalid_base_url, höchstens 512 Zeichen"
    })
    void rejectsValuesThatCannotBeStoredOnCreateAndUpdate(String field, int count, String unit, String code,
            String message) throws Exception {
        Instance existing = new Instance();
        existing.setName("Existing");
        when(repository.findByExternalIdAndTenantId("inst_1", TENANT)).thenReturn(java.util.Optional.of(existing));
        var values = new java.util.LinkedHashMap<>(java.util.Map.of(
                "name", "Changed", "baseUrl", "https://n8n.example.com", "apiKey", "test-key"));
        String prefix = field.equals("baseUrl") ? "https://n8n.example.com/" : "a";
        // The unit is inserted as JSON source, so an escaped null byte reaches the server as one.
        String body = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(values)
                .replace("\"" + values.get(field) + "\"", "\"" + prefix + unit.repeat(count) + "\"");

        for (var request : java.util.List.of(post("/api/instances"), put("/api/instances/inst_1"))) {
            mvc.perform(request.contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("code").value(code))
                    .andExpect(result -> result.getResponse().setCharacterEncoding("UTF-8"))
                    .andExpect(jsonPath("message").value(containsString(message)));
        }

        verify(repository, never()).save(any());
        org.junit.jupiter.api.Assertions.assertEquals("Existing", existing.getName());
    }

    @Test
    void acceptsValuesAtTheStorageLimits() throws Exception {
        configureLicense("Hosted Ops", -1, 0);
        // The real encryption, so the key limit is checked against the column size.
        CryptoService real = new CryptoService();
        SecretKey key = javax.crypto.KeyGenerator.getInstance("AES").generateKey();
        when(crypto.getMasterKey()).thenReturn(key);
        when(crypto.encrypt(anyString(), any())).thenAnswer(i -> real.encrypt(i.getArgument(0), key));
        when(repository.save(any(Instance.class))).thenAnswer(invocation -> invocation.getArgument(0));
        String body = "{\"name\":\"" + "😀".repeat(255) + "\",\"baseUrl\":\"https://n8n.example.com\",\"apiKey\":\""
                + "k".repeat(353) + "\"}";

        mvc.perform(post("/api/instances").contentType(MediaType.APPLICATION_JSON)
                        .characterEncoding("UTF-8").content(body))
                .andExpect(status().isCreated());

        verify(repository).save(argThat(instance -> instance.getApiKey().length() <= 512));
    }

    @Test
    void unexpectedUpdateFailuresDoNotExposeTheExceptionText() throws Exception {
        Instance existing = new Instance();
        when(repository.findByExternalIdAndTenantId("inst_1", TENANT)).thenReturn(java.util.Optional.of(existing));
        when(repository.save(any(Instance.class))).thenThrow(new IllegalStateException("update instances set secret"));

        mvc.perform(put("/api/instances/inst_1").header("Accept-Language", "en")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Changed\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("message").value("The instance could not be saved."))
                .andExpect(content().string(not(containsString("update instances"))));
    }

    @Test
    void archivedInstancesKeepTheirExplanationAndUnknownOnesAreNotFound() throws Exception {
        Instance archived = new Instance();
        archived.setArchivedAt(java.time.Instant.EPOCH);
        when(repository.findByExternalIdAndTenantId("inst_1", TENANT)).thenReturn(java.util.Optional.of(archived));

        mvc.perform(put("/api/instances/inst_1").header("Accept-Language", "en")
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("message").value("Archived instances cannot be edited."));
        mvc.perform(put("/api/instances/missing").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void otherCreationFailuresRemainBadRequests() throws Exception {
        configureLicense("Hosted Ops", -1, 0);
        when(crypto.getMasterKey()).thenThrow(new IllegalStateException("Master key unavailable"));

        mvc.perform(post("/api/instances").contentType(MediaType.APPLICATION_JSON).content(REQUEST))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("code").value("instance_save_failed"))
                .andExpect(jsonPath("message").value("Die Instanz konnte nicht gespeichert werden."))
                .andExpect(content().string(not(containsString("Master key"))));

        verify(repository, never()).save(any(Instance.class));
    }

    @Test
    void requestCannotOverrideTheServerLicenseOrTenant() throws Exception {
        configureLicense("Community Edition", 3, 3);
        String forged = REQUEST.stripTrailing().replace("}", """
                ,"maxInstances":-1,"edition":"Hosted Ops","tenantId":"other-tenant"}
                """);

        mvc.perform(post("/api/instances").param("maxInstances", "-1").param("edition", "Hosted Ops")
                        .header("X-Tenant-Id", "other-tenant")
                        .contentType(MediaType.APPLICATION_JSON).content(forged))
                .andExpect(status().isConflict());

        verify(repository).lockInstanceCreation(TENANT);
        verify(repository).countByTenantId(TENANT);
        verify(repository, never()).countByTenantId("other-tenant");
        verify(repository, never()).save(any(Instance.class));
    }

    @ParameterizedTest
    @CsvSource({
            "unreachable, workflows, Adresse der Instanz prüfen", "unreachable, export, Adresse der Instanz prüfen",
            "unauthorized, workflows, API-Key abgelehnt", "unauthorized, export, API-Key abgelehnt",
            "forbidden, workflows, API-Key abgelehnt", "forbidden, export, API-Key abgelehnt",
            "server-error, workflows, Workflows konnten nicht von n8n", "server-error, export, Workflows konnten nicht von n8n"})
    void reportsFailedWorkflowRequestsWithTheirCause(String failure, String endpoint, String message)
            throws Exception {
        existingInstanceWithApiKey();
        RuntimeException cause = switch (failure) {
            case "unreachable" -> new ResourceAccessException("connection refused");
            case "unauthorized" -> HttpClientErrorException.create(HttpStatus.UNAUTHORIZED, "", null, null, null);
            case "forbidden" -> HttpClientErrorException.create(HttpStatus.FORBIDDEN, "", null, null, null);
            default -> new HttpServerErrorException(HttpStatus.INTERNAL_SERVER_ERROR);
        };
        // N8nApiClient wraps the request failure of both workflow calls in a RuntimeException
        when(n8n.getWorkflows(anyString(), anyString())).thenThrow(new RuntimeException("wrapped", cause));
        when(n8n.getRawWorkflows(anyString(), anyString())).thenThrow(new RuntimeException("wrapped", cause));

        mvc.perform(get("/api/instances/inst_1/" + endpoint))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("code").value("n8n_unavailable"))
                .andExpect(jsonPath("message").value(containsString(message)));
    }

    @ParameterizedTest
    @ValueSource(strings = {"workflows", "export", "events", "error-patterns"})
    void unknownInstanceIsNotFound(String endpoint) throws Exception {
        mvc.perform(get("/api/instances/missing/" + endpoint))
                .andExpect(status().isNotFound());

        verifyNoInteractions(n8n);
    }

    private void configureLicense(String edition, int limit, int existing) {
        when(license.getEditionName()).thenReturn(edition);
        when(license.getMaxInstances()).thenReturn(limit);
        when(repository.countByTenantId(TENANT)).thenReturn((long) existing);
        when(repository.findByTenantId(TENANT)).thenReturn(Collections.nCopies(existing, new Instance()));
    }

    private void verifyNoStatusRefresh() {
        verify(repository, never()).findByTenantId(anyString());
        verify(repository, never()).saveAll(any());
        verify(n8n, never()).getSystemInfo(any(), any());
    }
}
