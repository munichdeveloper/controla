package de.atstck.controla.instance.scopes;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.instance.Instance;
import de.atstck.controla.instance.InstanceCredentialService;
import de.atstck.controla.instance.InstanceRepository;
import de.atstck.controla.security.TenantContext;
import de.atstck.controla.service.InstanceHttpClient;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatusCode;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClientException;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Set;

/**
 * Compares the scopes of an n8n API key ({@code GET /api/v1/discover}, n8n 3.7+) with the scopes
 * the Controla functions need. The API key is only sent to the instance and never logged or returned.
 */
@Service
public class ApiKeyScopeCheckService {

    static final String API_KEY_HEADER = "X-N8N-API-KEY";

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final InstanceHttpClient httpClient;
    private final List<ApiKeyScopeRequirementProvider> providers;
    private final InstanceRepository instanceRepository;
    private final InstanceCredentialService credentialService;

    public ApiKeyScopeCheckService(InstanceHttpClient httpClient, List<ApiKeyScopeRequirementProvider> providers,
                                   InstanceRepository instanceRepository, InstanceCredentialService credentialService) {
        this.httpClient = httpClient;
        this.providers = providers;
        this.instanceRepository = instanceRepository;
        this.credentialService = credentialService;
    }

    /**
     * @throws IllegalArgumentException if no base URL or no key can be determined
     * @throws NoSuchElementException   if the instance does not exist for the current tenant
     */
    public ApiKeyCheckResult check(ApiKeyCheckRequest request) {
        Locale locale = ApiMessages.requestLocale();
        String baseUrl = blankToNull(request.baseUrl());
        String apiKey = blankToNull(request.apiKey());
        String instanceId = blankToNull(request.instanceId());

        if (apiKey == null) {
            if (instanceId == null) {
                throw new IllegalArgumentException("apiKey or instanceId is required");
            }
            Instance instance = instanceRepository.findByExternalIdAndTenantId(instanceId, TenantContext.getTenantId())
                    .orElseThrow(() -> new NoSuchElementException("Instance not found: " + instanceId));
            // The stored key is only sent to the stored URL of its instance, never to a URL chosen in the request.
            if (baseUrl != null && !normalize(baseUrl).equalsIgnoreCase(normalize(instance.getBaseUrl()))) {
                throw new IllegalArgumentException("baseUrl does not match the instance of the stored key");
            }
            baseUrl = instance.getBaseUrl();
            apiKey = credentialService.getDecryptedApiKey(instance);
        }
        if (blankToNull(baseUrl) == null || apiKey == null) {
            throw new IllegalArgumentException("baseUrl is required");
        }
        return check(normalize(baseUrl), apiKey, locale);
    }

    private ApiKeyCheckResult check(String base, String apiKey, Locale locale) {
        HttpEntity<Void> entity = new HttpEntity<>(headers(apiKey));
        try {
            String body = httpClient.restTemplate()
                    .exchange(base + "/api/v1/discover", HttpMethod.GET, entity, String.class).getBody();
            return evaluate(parse(body), locale);
        } catch (HttpStatusCodeException e) {
            int status = e.getStatusCode().value();
            if (status == 401) {
                return ApiKeyCheckResult.unknown(false);
            }
            if (status == 404) {
                return fallback(base, entity);
            }
            return unexpected(e.getStatusCode());
        } catch (ResourceAccessException e) {
            return ApiKeyCheckResult.failed("Instanz nicht erreichbar");
        } catch (RestClientException e) {
            return ApiKeyCheckResult.failed("Unerwartete Antwort der Instanz");
        }
    }

    /** Older n8n versions have no discover endpoint: only the validity of the key can be told. */
    private ApiKeyCheckResult fallback(String base, HttpEntity<Void> entity) {
        try {
            HttpStatusCode status = httpClient.restTemplate()
                    .exchange(base + "/api/v1/workflows?limit=1", HttpMethod.GET, entity, String.class).getStatusCode();
            return ApiKeyCheckResult.unknown(status.value() == 200);
        } catch (HttpStatusCodeException e) {
            return e.getStatusCode().value() == 401 ? ApiKeyCheckResult.unknown(false) : unexpected(e.getStatusCode());
        } catch (ResourceAccessException e) {
            return ApiKeyCheckResult.failed("Instanz nicht erreichbar");
        } catch (RestClientException e) {
            return ApiKeyCheckResult.failed("Unerwartete Antwort der Instanz");
        }
    }

    private Map<?, ?> parse(String body) {
        try {
            return body == null ? null : objectMapper.readValue(body, Map.class);
        } catch (JsonProcessingException e) {
            return null;
        }
    }

    private ApiKeyCheckResult evaluate(Map<?, ?> body, Locale locale) {
        List<String> scopes = null;
        if (body != null && body.get("data") instanceof Map<?, ?> data && data.get("scopes") instanceof List<?> list) {
            scopes = list.stream().filter(String.class::isInstance).map(String.class::cast).toList();
        }
        if (scopes == null) {
            return ApiKeyCheckResult.failed("Unerwartete Antwort der Instanz");
        }
        Set<String> granted = Set.copyOf(scopes);
        List<ApiKeyCheckResult.MissingRequirement> missing = new ArrayList<>();
        for (ApiKeyScopeRequirement requirement : requirements(locale)) {
            List<String> missingScopes = requirement.scopes().stream().filter(s -> !granted.contains(s)).toList();
            if (!missingScopes.isEmpty()) {
                missing.add(new ApiKeyCheckResult.MissingRequirement(requirement.key(), requirement.label(),
                        requirement.impact(), missingScopes));
            }
        }
        return new ApiKeyCheckResult(true, true, scopes, missing, null);
    }

    private Iterable<ApiKeyScopeRequirement> requirements(Locale locale) {
        Map<String, ApiKeyScopeRequirement> byKey = new LinkedHashMap<>();
        for (ApiKeyScopeRequirementProvider provider : providers) {
            for (ApiKeyScopeRequirement requirement : provider.requirements(locale)) {
                byKey.putIfAbsent(requirement.key(), requirement);
            }
        }
        return byKey.values();
    }

    private static ApiKeyCheckResult unexpected(HttpStatusCode status) {
        return ApiKeyCheckResult.failed("Unerwartete Antwort der Instanz (HTTP " + status.value() + ")");
    }

    private static HttpHeaders headers(String apiKey) {
        HttpHeaders headers = new HttpHeaders();
        headers.set(API_KEY_HEADER, apiKey);
        return headers;
    }

    private static String normalize(String url) {
        return url.trim().replaceAll("/+$", "");
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }
}
