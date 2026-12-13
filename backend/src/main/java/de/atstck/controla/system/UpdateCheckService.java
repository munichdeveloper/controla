package de.atstck.controla.system;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.info.BuildProperties;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Looks up the newest Community release on GitHub, server-side and cached (browsers never call GitHub).
 * A successful result is cached for 12 hours; after a failure the last good result is kept and the next
 * attempt happens at the earliest after one hour, which keeps the unauthenticated GitHub limit (60/h) out of reach.
 */
@Service
public class UpdateCheckService {

    private static final Logger log = LoggerFactory.getLogger(UpdateCheckService.class);

    static final Duration CACHE_TTL = Duration.ofHours(12);
    static final Duration RETRY_INTERVAL = Duration.ofHours(1);
    private static final int TIMEOUT_MILLIS = 3000;
    private static final Pattern REPOSITORY = Pattern.compile("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+");

    private final RestTemplate restTemplate;
    private final String currentVersion;
    private final boolean enabled;
    private final String repository;
    private final Clock clock;

    private Release latest;
    private Instant lastSuccess;
    private Instant lastAttempt;

    private record Release(SemanticVersion version, String url, Instant publishedAt) {
    }

    @Autowired
    public UpdateCheckService(RestTemplate restTemplate, ObjectProvider<BuildProperties> buildProperties,
                              @Value("${controla.update-check.enabled:true}") boolean enabled,
                              @Value("${controla.update-check.repository:munichdeveloper/controla}") String repository) {
        this(withShortTimeouts(restTemplate), Optional.ofNullable(buildProperties.getIfAvailable())
                .map(BuildProperties::getVersion).orElse(null), enabled, repository, Clock.systemUTC());
    }

    UpdateCheckService(RestTemplate restTemplate, String currentVersion, boolean enabled, String repository, Clock clock) {
        this.restTemplate = restTemplate;
        this.currentVersion = currentVersion;
        this.enabled = enabled;
        this.repository = repository;
        this.clock = clock;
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

    public VersionInfo versionInfo() {
        if (!enabled) {
            return new VersionInfo(currentVersion, null, false, null, null, null, false);
        }
        Release release;
        Instant checkedAt;
        synchronized (this) {
            refreshIfDue();
            release = latest;
            checkedAt = lastSuccess;
        }
        if (release == null) {
            return new VersionInfo(currentVersion, null, false, null, null, checkedAt, true);
        }
        boolean update = SemanticVersion.parse(currentVersion)
                .map(current -> release.version().compareTo(current) > 0).orElse(false);
        return new VersionInfo(currentVersion, release.version().normalized(), update, release.url(),
                release.publishedAt(), checkedAt, true);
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
            Release fetched = fetchLatest();
            if (fetched != null) {
                latest = fetched;
                lastSuccess = now;
            }
        } catch (RuntimeException e) {
            log.warn("Update check against GitHub failed: {}", e.toString());
        }
    }

    private Release fetchLatest() {
        if (!REPOSITORY.matcher(repository == null ? "" : repository).matches()) {
            log.warn("Update check skipped: controla.update-check.repository must look like 'owner/name'");
            return null;
        }
        HttpHeaders headers = new HttpHeaders();
        headers.set(HttpHeaders.USER_AGENT, "controla-update-check");
        headers.setAccept(java.util.List.of(MediaType.valueOf("application/vnd.github+json")));
        @SuppressWarnings("unchecked")
        Map<String, Object> body = restTemplate.exchange("https://api.github.com/repos/" + repository + "/releases/latest",
                HttpMethod.GET, new HttpEntity<>(headers), Map.class).getBody();
        if (body == null || !(body.get("tag_name") instanceof String tag)) {
            log.debug("Update check: GitHub response without tag_name");
            return null;
        }
        Optional<SemanticVersion> version = SemanticVersion.parse(tag);
        if (version.isEmpty()) {
            log.debug("Update check: unparsable release tag '{}'", tag);
            return null;
        }
        String url = body.get("html_url") instanceof String u && u.startsWith("https://") ? u
                : "https://github.com/" + repository + "/releases/tag/" + tag;
        Instant published = null;
        if (body.get("published_at") instanceof String p) {
            try {
                published = Instant.parse(p);
            } catch (DateTimeParseException e) {
                log.debug("Update check: unparsable published_at '{}'", p);
            }
        }
        return new Release(version.get(), url, published);
    }
}
