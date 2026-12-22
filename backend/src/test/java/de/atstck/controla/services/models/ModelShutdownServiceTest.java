package de.atstck.controla.services.models;

import de.atstck.controla.testing.MutableClock;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ModelShutdownServiceTest {

    private static final String URL = "https://lists.example.com/model-shutdowns.json";

    private final RestTemplate restTemplate = mock(RestTemplate.class);
    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-22T10:00:00Z"));

    private ModelShutdownService service(boolean enabled) {
        return new ModelShutdownService(restTemplate, enabled, URL, clock);
    }

    static String list(String updatedAt, String modelId, String shutdownDate) {
        return """
                {"schemaVersion": 1, "updatedAt": "%s",
                 "models": [{"provider": "openai", "id": "%s", "aliases": [], "shutdownDate": "%s", "effect": "shutdown",
                             "replacements": [], "source": "https://example.com"}],
                 "nodeDefaults": [], "fixedModels": []}""".formatted(updatedAt, modelId, shutdownDate);
    }

    private void remote(String body) {
        when(restTemplate.exchange(any(URI.class), eq(HttpMethod.GET), any(HttpEntity.class), eq(String.class)))
                .thenReturn(ResponseEntity.ok(body));
    }

    private void requests(int n) {
        verify(restTemplate, times(n)).exchange(any(URI.class), eq(HttpMethod.GET), any(HttpEntity.class), eq(String.class));
    }

    @Test
    void bundledListIsValid() {
        ModelShutdownList list = service(false).current();

        assertThat(list.updatedAt()).isNotNull();
        assertThat(list.find("openai", "gpt-4o")).get().extracting(ModelShutdownList.Model::shutdownDate)
                .isEqualTo(LocalDate.parse("2027-01-14"));
        assertThat(list.nodeDefaults()).isNotEmpty();
        assertThat(list.fixedModels()).isNotEmpty();
    }

    @Test
    void disabledRefreshNeverCallsOut() {
        ModelShutdownList list = service(false).current();

        verifyNoInteractions(restTemplate);
        assertThat(list.find("openai", "whisper-1")).isPresent();
    }

    @Test
    void fetchesNewerListAtMostOncePerDay() {
        remote(list("2999-01-01", "gpt-test", "2999-02-01"));
        ModelShutdownService service = service(true);

        assertThat(service.current().find("openai", "gpt-test")).isPresent();
        clock.advance(Duration.ofHours(23));
        service.current();
        requests(1);

        clock.advance(Duration.ofHours(2));
        service.current();
        requests(2);
    }

    @Test
    void failureKeepsBundledListAndRetriesAfterAnHour() {
        when(restTemplate.exchange(any(URI.class), eq(HttpMethod.GET), any(HttpEntity.class), eq(String.class)))
                .thenThrow(new ResourceAccessException("timeout"));
        ModelShutdownService service = service(true);

        assertThat(service.current().find("openai", "gpt-4o")).isPresent();
        clock.advance(Duration.ofMinutes(59));
        service.current();
        requests(1);

        clock.advance(Duration.ofMinutes(2));
        assertThat(service.current().find("openai", "gpt-4o")).isPresent();
        requests(2);
    }

    @Test
    void olderListIsDiscarded() {
        remote(list("2000-01-01", "gpt-old", "2000-02-01"));
        ModelShutdownService service = service(true);

        assertThat(service.current().find("openai", "gpt-old")).isEmpty();
        assertThat(service.current().find("openai", "gpt-4o")).isPresent();
    }

    @Test
    void invalidListsAreDiscarded() {
        ModelShutdownService service = service(true);
        for (String body : new String[] {"not json", "{}", "[]",
                list("2999-01-01", "gpt-test", "not-a-date"),
                list("2999-01-01", "gpt-test", "2999-02-01").replace("\"schemaVersion\": 1", "\"schemaVersion\": 2"),
                list("2999-01-01", "gpt-test", "2999-02-01").replace("\"shutdown\"", "\"explode\""),
                list("2999-01-01", "gpt-test", "2999-02-01").replace("\"models\": [{", "\"models\": [{\"x\": 1}, {")}) {
            remote(body);
            clock.advance(Duration.ofHours(2));
            assertThat(service.current().find("openai", "gpt-test")).as(body).isEmpty();
        }
        assertThat(service.current().find("openai", "gpt-4o")).isPresent();
    }

    @Test
    void invalidAddressIsNotCalled() {
        ModelShutdownService service = new ModelShutdownService(restTemplate, true, "file:///etc/passwd", clock);

        assertThat(service.current().find("openai", "gpt-4o")).isPresent();
        verifyNoInteractions(restTemplate);
    }
}
