package de.atstck.controla.services.models;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/**
 * Access to the list of AI model shutdowns. The list shipped with the application ({@code model-shutdowns.json})
 * is the fallback; unless disabled, a newer version is fetched from a configurable address at most once a day
 * (server side, cached, 3 s time limit, retry at the earliest after one hour). Only a plain GET request is sent:
 * no instance or workflow data leaves the server. Invalid or older lists are discarded.
 */
@Service
public class ModelShutdownService {

    private static final Logger log = LoggerFactory.getLogger(ModelShutdownService.class);

    static final String DEFAULT_URL =
            "https://raw.githubusercontent.com/munichdeveloper/controla/main/backend/src/main/resources/model-shutdowns.json";
    static final String BUNDLED_RESOURCE = "model-shutdowns.json";
    static final Duration CACHE_TTL = Duration.ofDays(1);
    static final Duration RETRY_INTERVAL = Duration.ofHours(1);
    private static final int TIMEOUT_MILLIS = 3000;
    private static final int MAX_BODY_CHARS = 2_000_000;

    private final RestTemplate restTemplate;
    private final boolean enabled;
    private final String url;
    private final Clock clock;

    private ModelShutdownList list;
    private Instant lastSuccess;
    private Instant lastAttempt;

    @Autowired
    public ModelShutdownService(RestTemplate restTemplate,
                                @Value("${controla.model-shutdowns.refresh.enabled:true}") boolean enabled,
                                @Value("${controla.model-shutdowns.refresh.url:" + DEFAULT_URL + "}") String url) {
        this(withShortTimeouts(restTemplate), enabled, url, Clock.systemUTC());
    }

    ModelShutdownService(RestTemplate restTemplate, boolean enabled, String url, Clock clock) {
        this.restTemplate = restTemplate;
        this.enabled = enabled;
        this.url = url;
        this.clock = clock;
        this.list = loadBundled();
    }

    /** Same converters and interceptors as the shared bean, but with short timeouts for this fixed external call. */
    private static RestTemplate withShortTimeouts(RestTemplate shared) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(TIMEOUT_MILLIS);
        factory.setReadTimeout(TIMEOUT_MILLIS);
        RestTemplate bounded = new RestTemplate(shared.getMessageConverters());
        bounded.setRequestFactory(factory);
        bounded.setInterceptors(shared.getInterceptors());
        return bounded;
    }

    private static ModelShutdownList loadBundled() {
        try (InputStream in = new ClassPathResource(BUNDLED_RESOURCE).getInputStream()) {
            return ModelShutdownList.parse(new String(in.readAllBytes(), StandardCharsets.UTF_8));
        } catch (IOException | IllegalArgumentException e) {
            throw new IllegalStateException("The bundled " + BUNDLED_RESOURCE + " cannot be read", e);
        }
    }

    /** The current list: the newest valid fetched one, otherwise the bundled file. Never {@code null}. */
    public synchronized ModelShutdownList current() {
        if (enabled) {
            refreshIfDue();
        }
        return list;
    }

    private void refreshIfDue() {
        Instant now = clock.instant();
        if (lastAttempt != null && now.isBefore(lastAttempt.plus(RETRY_INTERVAL))) {
            return;
        }
        if (lastSuccess != null && now.isBefore(lastSuccess.plus(CACHE_TTL))) {
            return;
        }
        lastAttempt = now;
        try {
            ModelShutdownList fetched = fetch();
            if (fetched == null) {
                return;
            }
            if (fetched.updatedAt().isBefore(list.updatedAt())) {
                log.warn("Model shutdown list from the refresh address is older ({}) than the current one ({}) and was ignored",
                        fetched.updatedAt(), list.updatedAt());
                return;
            }
            list = fetched;
            lastSuccess = now;
        } catch (RuntimeException e) {
            log.warn("Refreshing the model shutdown list failed: {}", e.toString());
        }
    }

    private ModelShutdownList fetch() {
        URI uri;
        try {
            uri = URI.create(url == null ? "" : url.trim());
        } catch (IllegalArgumentException e) {
            uri = null;
        }
        if (uri == null || uri.getHost() == null || !("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))) {
            log.warn("Model shutdown list refresh skipped: controla.model-shutdowns.refresh.url is not an http(s) address");
            return null;
        }
        HttpHeaders headers = new HttpHeaders();
        headers.set(HttpHeaders.USER_AGENT, "controla-model-shutdowns");
        String body = restTemplate.exchange(uri, HttpMethod.GET, new HttpEntity<>(headers), String.class).getBody();
        if (body == null || body.length() > MAX_BODY_CHARS) {
            log.warn("Model shutdown list refresh: empty or oversized response");
            return null;
        }
        try {
            return ModelShutdownList.parse(body);
        } catch (IllegalArgumentException e) {
            log.warn("Model shutdown list refresh: invalid list discarded ({})", e.getMessage());
            return null;
        }
    }
}
