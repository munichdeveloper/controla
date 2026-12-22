package de.atstck.controla.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import de.atstck.controla.dto.EventDto;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/** Executions with status "crashed" are not returned by n8n's exact status=error filter. */
class N8nApiClientCrashedTest {
    private static final String BASE = "https://n8n.example/api/v1/executions?status=";
    private static final Instant CUTOFF = Instant.parse("2026-12-01T00:00:00Z");

    private final RestTemplate rest = new RestTemplate();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(rest).build();
    private final ObjectMapper mapper = new ObjectMapper();
    private final N8nApiClient client = client();

    private static Instant at(int minutes) {
        return CUTOFF.plusSeconds(minutes * 60L);
    }

    private static Map<String, Object> summary(String id, int minutes) {
        return Map.of("id", id, "workflowId", "wf1", "startedAt", at(minutes).toString());
    }

    private static Map<String, Object> full(String id, int minutes, Map<String, Object> error) {
        return Map.of("id", id, "workflowId", "wf1", "startedAt", at(minutes).toString(),
                "data", Map.of("resultData", Map.of("error", error)));
    }

    private void expect(String url, Object data) throws Exception {
        server.expect(requestTo(url)).andExpect(method(HttpMethod.GET)).andExpect(header("X-N8N-API-KEY", "key"))
                .andRespond(withSuccess(mapper.writeValueAsString(Map.of("data", data)), MediaType.APPLICATION_JSON));
    }

    // fetchExecutionErrors

    @Test
    void errorsOnlyError() throws Exception {
        expect(BASE + "error&includeData=true&limit=50", List.of(full("1", 5, Map.of("message", "boom"))));
        expect(BASE + "crashed&includeData=true&limit=50", List.of());
        List<EventDto> events = client.fetchExecutionErrors("https://n8n.example", "key", 50, CUTOFF);
        assertThat(events).extracting(EventDto::getId).containsExactly("1");
        server.verify();
    }

    @Test
    void errorsOnlyCrashedWithoutNodeYieldsEvent() throws Exception {
        expect(BASE + "error&includeData=true&limit=50", List.of());
        expect(BASE + "crashed&includeData=true&limit=50", List.of(full("2", 5,
                Map.of("name", "WorkflowCrashedError", "message", "Workflow did not finish, possible out-of-memory issue"))));
        List<EventDto> events = client.fetchExecutionErrors("https://n8n.example", "key", 50, CUTOFF);
        assertThat(events).hasSize(1);
        assertThat(events.get(0).getPayload()).containsEntry("errorMessage",
                "Workflow did not finish, possible out-of-memory issue");
        server.verify();
    }

    @Test
    void errorsMergedSortedDeduplicatedAndLimited() throws Exception {
        expect(BASE + "error&includeData=true&limit=3", List.of(full("1", 10, Map.of("message", "a")),
                full("3", 2, Map.of("message", "c")), full("5", 1, Map.of("message", "e"))));
        expect(BASE + "crashed&includeData=true&limit=3", List.of(full("2", 6, Map.of("message", "b")),
                full("1", 10, Map.of("message", "a")), full("4", 0, Map.of("message", "d"))));
        List<EventDto> events = client.fetchExecutionErrors("https://n8n.example", "key", 3, CUTOFF);
        assertThat(events).extracting(EventDto::getId).containsExactly("1", "2", "3");
        server.verify();
    }

    @Test
    void errorsPropagateCrashedFailure() throws Exception {
        expect(BASE + "error&includeData=true&limit=50", List.of());
        server.expect(requestTo(BASE + "crashed&includeData=true&limit=50")).andRespond(withServerError());
        assertThatThrownBy(() -> client.fetchExecutionErrors("https://n8n.example", "key", 50, CUTOFF))
                .isInstanceOf(RestClientException.class);
    }

    // fetchExecutionErrorSummaries

    @Test
    void summariesOnlyError() throws Exception {
        expect(BASE + "error&includeData=false&limit=100", List.of(summary("1", 5)));
        expect(BASE + "crashed&includeData=false&limit=100", List.of());
        expect(("https://n8n.example/api/v1/workflows?limit=250"), List.of());
        assertThat(client.fetchExecutionErrorSummaries("https://n8n.example", "key", 100, CUTOFF))
                .extracting(EventDto::getId).containsExactly("1");
        server.verify();
    }

    @Test
    void summariesOnlyCrashed() throws Exception {
        expect(BASE + "error&includeData=false&limit=100", List.of());
        expect(BASE + "crashed&includeData=false&limit=100", List.of(summary("2", 5)));
        expect(("https://n8n.example/api/v1/workflows?limit=250"), List.of());
        assertThat(client.fetchExecutionErrorSummaries("https://n8n.example", "key", 100, CUTOFF))
                .extracting(EventDto::getId).containsExactly("2");
        server.verify();
    }

    @Test
    void summariesMergedSortedDeduplicatedLimitedAndWindowedPerStatus() throws Exception {
        expect(BASE + "error&includeData=false&limit=3", List.of(summary("1", 10), summary("3", 2), summary("9", -5)));
        expect(BASE + "crashed&includeData=false&limit=3", List.of(summary("2", 6), summary("1", 10), summary("4", 1)));
        expect(("https://n8n.example/api/v1/workflows?limit=250"), List.of());
        assertThat(client.fetchExecutionErrorSummaries("https://n8n.example", "key", 3, CUTOFF))
                .extracting(EventDto::getId).containsExactly("1", "2", "3");
        server.verify();
    }

    @Test
    void summariesPropagateCrashedFailure() throws Exception {
        expect(BASE + "error&includeData=false&limit=100", List.of());
        server.expect(requestTo(BASE + "crashed&includeData=false&limit=100")).andRespond(withServerError());
        assertThatThrownBy(() -> client.fetchExecutionErrorSummaries("https://n8n.example", "key", 100, CUTOFF))
                .isInstanceOf(RestClientException.class);
    }

    // fetchExecutionFailureCounts

    @Test
    void countsOnlyError() throws Exception {
        expect(BASE + "error&includeData=false&limit=100", List.of(summary("1", 5)));
        expect(BASE + "crashed&includeData=false&limit=100", List.of());
        assertThat(client.fetchExecutionFailureCounts("https://n8n.example", "key", CUTOFF)).isEqualTo(Map.of("wf1", 1));
        server.verify();
    }

    @Test
    void countsOnlyCrashed() throws Exception {
        expect(BASE + "error&includeData=false&limit=100", List.of());
        expect(BASE + "crashed&includeData=false&limit=100", List.of(summary("2", 5), summary("3", 4)));
        assertThat(client.fetchExecutionFailureCounts("https://n8n.example", "key", CUTOFF)).isEqualTo(Map.of("wf1", 2));
        server.verify();
    }

    @Test
    void countsMixedDeduplicatedAndWindowedPerStatus() throws Exception {
        expect(BASE + "error&includeData=false&limit=100", List.of(summary("1", 5), summary("2", 4), summary("9", -1)));
        expect(BASE + "crashed&includeData=false&limit=100", List.of(summary("3", 3), summary("2", 4), summary("8", -2)));
        assertThat(client.fetchExecutionFailureCounts("https://n8n.example", "key", CUTOFF)).isEqualTo(Map.of("wf1", 3));
        server.verify();
    }

    @Test
    void countsPropagateCrashedFailure() throws Exception {
        expect(BASE + "error&includeData=false&limit=100", List.of());
        server.expect(requestTo(BASE + "crashed&includeData=false&limit=100")).andRespond(withServerError());
        assertThatThrownBy(() -> client.fetchExecutionFailureCounts("https://n8n.example", "key", CUTOFF))
                .isInstanceOf(RestClientException.class);
    }

    private N8nApiClient client() {
        InstanceHttpClient http = mock(InstanceHttpClient.class);
        when(http.restTemplate()).thenReturn(rest);
        return new N8nApiClient(http);
    }
}
