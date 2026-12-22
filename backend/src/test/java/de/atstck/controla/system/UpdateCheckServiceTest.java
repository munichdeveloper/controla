package de.atstck.controla.system;

import de.atstck.controla.testing.MutableClock;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;

import org.mockito.ArgumentCaptor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class UpdateCheckServiceTest {

    private static final String REPO = "munichdeveloper/controla";

    private final RestTemplate restTemplate = mock(RestTemplate.class);
    private final MutableClock clock = new MutableClock(Instant.parse("2026-01-01T00:00:00Z"));

    private UpdateCheckService service(String current, boolean enabled) {
        return new UpdateCheckService(restTemplate, current, enabled, REPO, clock);
    }

    @SuppressWarnings("unchecked")
    private void github(Object bodyOrNull) {
        when(restTemplate.exchange(contains("api.github.com/repos/" + REPO + "/releases/latest"), eq(HttpMethod.GET),
                any(HttpEntity.class), eq(Map.class))).thenReturn(ResponseEntity.ok((Map) bodyOrNull));
    }

    private static Map<String, Object> release(String tag) {
        return Map.of("tag_name", tag, "name", "Release " + tag,
                "html_url", "https://github.com/munichdeveloper/controla/releases/tag/" + tag,
                "published_at", "2025-12-31T10:00:00Z");
    }

    @SuppressWarnings("unchecked")
    private void githubFails() {
        when(restTemplate.exchange(contains("api.github.com"), eq(HttpMethod.GET), any(HttpEntity.class), eq(Map.class)))
                .thenThrow(new ResourceAccessException("timeout"));
    }

    @SuppressWarnings("unchecked")
    private void verifyRequests(int n) {
        verify(restTemplate, times(n)).exchange(contains("api.github.com"), eq(HttpMethod.GET), any(HttpEntity.class), eq(Map.class));
    }

    @Test
    void reportsNewerRelease() {
        github(release("v9.9.9"));

        VersionInfo info = service("1.5.0", true).versionInfo();

        assertThat(info.currentVersion()).isEqualTo("1.5.0");
        assertThat(info.latestVersion()).isEqualTo("9.9.9");
        assertThat(info.updateAvailable()).isTrue();
        assertThat(info.releaseUrl()).isEqualTo("https://github.com/munichdeveloper/controla/releases/tag/v9.9.9");
        assertThat(info.publishedAt()).isEqualTo(Instant.parse("2025-12-31T10:00:00Z"));
        assertThat(info.checkedAt()).isEqualTo(clock.instant());
        assertThat(info.checkEnabled()).isTrue();
    }

    @Test
    void sendsGitHubHeaders() {
        github(release("v1.5.0"));
        service("1.5.0", true).versionInfo();

        @SuppressWarnings("unchecked")
        ArgumentCaptor<HttpEntity<Void>> entity = ArgumentCaptor.forClass(HttpEntity.class);
        verify(restTemplate).exchange(contains("api.github.com"), eq(HttpMethod.GET), entity.capture(), eq(Map.class));
        HttpHeaders headers = entity.getValue().getHeaders();
        assertThat(headers.getFirst(HttpHeaders.ACCEPT)).isEqualTo("application/vnd.github+json");
        assertThat(headers.getFirst(HttpHeaders.USER_AGENT)).isEqualTo("controla-update-check");
    }

    @Test
    void noUpdateForSameOrNewerCurrentVersion() {
        github(release("v1.5.0"));

        assertThat(service("1.5.0", true).versionInfo().updateAvailable()).isFalse();
        assertThat(service("1.6.0-SNAPSHOT", true).versionInfo().updateAvailable()).isFalse();
    }

    @Test
    void unknownCurrentVersionIsNeverAnUpdate() {
        github(release("v9.9.9"));

        VersionInfo info = service(null, true).versionInfo();

        assertThat(info.currentVersion()).isNull();
        assertThat(info.latestVersion()).isEqualTo("9.9.9");
        assertThat(info.updateAvailable()).isFalse();
    }

    @Test
    void unparsableTagGivesNoUpdate() {
        github(release("nightly"));

        VersionInfo info = service("1.5.0", true).versionInfo();

        assertThat(info.latestVersion()).isNull();
        assertThat(info.updateAvailable()).isFalse();
    }

    @Test
    void twoCallsWithinCacheWindowCauseOneRequest() {
        github(release("v9.9.9"));
        UpdateCheckService service = service("1.5.0", true);

        service.versionInfo();
        clock.advance(Duration.ofHours(11));
        assertThat(service.versionInfo().latestVersion()).isEqualTo("9.9.9");

        verifyRequests(1);
    }

    @Test
    void refreshesAfterCacheWindow() {
        github(release("v9.9.9"));
        UpdateCheckService service = service("1.5.0", true);

        service.versionInfo();
        clock.advance(Duration.ofHours(12));
        service.versionInfo();

        verifyRequests(2);
    }

    @Test
    void failureYieldsEmptyResultAndRetriesAtMostHourly() {
        githubFails();
        UpdateCheckService service = service("1.5.0", true);

        VersionInfo info = service.versionInfo();
        assertThat(info.latestVersion()).isNull();
        assertThat(info.updateAvailable()).isFalse();
        assertThat(info.checkedAt()).isNull();
        assertThat(info.checkEnabled()).isTrue();

        clock.advance(Duration.ofMinutes(59));
        service.versionInfo();
        verifyRequests(1);

        clock.advance(Duration.ofMinutes(2));
        service.versionInfo();
        verifyRequests(2);
    }

    @Test
    void keepsLastGoodResultWhenRefreshFails() {
        github(release("v9.9.9"));
        UpdateCheckService service = service("1.5.0", true);
        Instant firstCheck = service.versionInfo().checkedAt();

        githubFails();
        clock.advance(Duration.ofHours(13));
        VersionInfo info = service.versionInfo();

        assertThat(info.latestVersion()).isEqualTo("9.9.9");
        assertThat(info.updateAvailable()).isTrue();
        assertThat(info.checkedAt()).isEqualTo(firstCheck);
        verifyRequests(2);

        clock.advance(Duration.ofMinutes(30));
        service.versionInfo();
        verifyRequests(2);
    }

    @Test
    void emptyBodyIsTreatedAsFailure() {
        github(null);

        assertThat(service("1.5.0", true).versionInfo().latestVersion()).isNull();
    }

    @Test
    void disabledNeverCallsGitHub() {
        VersionInfo info = service("1.5.0", false).versionInfo();

        assertThat(info.checkEnabled()).isFalse();
        assertThat(info.currentVersion()).isEqualTo("1.5.0");
        assertThat(info.latestVersion()).isNull();
        assertThat(info.updateAvailable()).isFalse();
        verifyNoInteractions(restTemplate);
    }

    @Test
    void invalidRepositoryNeverCallsGitHub() {
        UpdateCheckService service = new UpdateCheckService(restTemplate, "1.5.0", true, "evil/../x?y", clock);

        assertThat(service.versionInfo().latestVersion()).isNull();
        verifyNoInteractions(restTemplate);
    }
}
