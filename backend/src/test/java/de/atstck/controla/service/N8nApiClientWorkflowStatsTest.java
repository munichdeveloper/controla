package de.atstck.controla.service;

import de.atstck.controla.dto.WorkflowDto;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class N8nApiClientWorkflowStatsTest {

    private static final String BASE = "https://n8n.example.com";

    private final RestTemplate restTemplate = mock(RestTemplate.class);
    private final N8nApiClient client = new N8nApiClient(clientFor(restTemplate));

    private static InstanceHttpClient clientFor(RestTemplate restTemplate) {
        InstanceHttpClient http = mock(InstanceHttpClient.class);
        when(http.restTemplate()).thenReturn(restTemplate);
        return http;
    }

    private static Map<String, Object> execution(String workflowId, String startedAt, String status) {
        return Map.of("id", workflowId + startedAt, "workflowId", workflowId, "startedAt", startedAt, "status", status);
    }

    private void stubWorkflows(String... ids) {
        List<Object> data = new java.util.ArrayList<>();
        for (String id : ids) {
            data.add(Map.of("id", id, "name", "Workflow " + id, "active", true));
        }
        when(restTemplate.exchange(contains("/api/v1/workflows"), eq(HttpMethod.GET), any(HttpEntity.class),
                eq(Map.class), anyMap())).thenReturn(ResponseEntity.ok(Map.of("data", data)));
    }

    @Test
    void findsTheOnlyRunOfAWorkflowOnSecondExecutionPage() {
        stubWorkflows("busy", "rare");
        when(restTemplate.exchange(eq(BASE + "/api/v1/executions?limit=250"), eq(HttpMethod.GET),
                any(HttpEntity.class), eq(Map.class), anyMap()))
                .thenReturn(ResponseEntity.ok(Map.of(
                        "data", List.of(execution("busy", "2026-10-14T12:00:00Z", "success")),
                        "nextCursor", "page2")));
        when(restTemplate.exchange(eq(BASE + "/api/v1/executions?limit=250&cursor={cursor}"), eq(HttpMethod.GET),
                any(HttpEntity.class), eq(Map.class), eq(Map.of("cursor", "page2"))))
                .thenReturn(ResponseEntity.ok(Map.of(
                        "data", List.of(execution("rare", "2026-09-01T08:00:00Z", "error")))));

        List<WorkflowDto> workflows = client.getWorkflows(BASE + "/", "key");

        WorkflowDto busy = workflows.stream().filter(w -> w.getId().equals("busy")).findFirst().orElseThrow();
        WorkflowDto rare = workflows.stream().filter(w -> w.getId().equals("rare")).findFirst().orElseThrow();
        assertThat(busy.getLastRunAt()).isEqualTo(Instant.parse("2026-10-14T12:00:00Z"));
        assertThat(busy.getLastErrorAt()).isNull();
        assertThat(rare.getLastRunAt()).isEqualTo(Instant.parse("2026-09-01T08:00:00Z"));
        assertThat(rare.getLastErrorAt()).isEqualTo(Instant.parse("2026-09-01T08:00:00Z"));
        assertThat(workflows).allMatch(WorkflowDto::isRunStatsAvailable);
    }

    @Test
    void stopsPagingAtTheMaximumNumberOfPages() {
        stubWorkflows("never");
        when(restTemplate.exchange(contains("/api/v1/executions"), eq(HttpMethod.GET), any(HttpEntity.class),
                eq(Map.class), anyMap()))
                .thenReturn(ResponseEntity.ok(Map.of(
                        "data", List.of(execution("other", "2026-10-14T12:00:00Z", "success")),
                        "nextCursor", "more")));

        List<WorkflowDto> workflows = client.getWorkflows(BASE, "key");

        verify(restTemplate, times(N8nApiClient.MAX_EXECUTION_PAGES))
                .exchange(contains("/api/v1/executions"), eq(HttpMethod.GET), any(HttpEntity.class), eq(Map.class), anyMap());
        assertThat(workflows).singleElement().satisfies(w -> {
            assertThat(w.getLastRunAt()).isNull();
            assertThat(w.isRunStatsAvailable()).isTrue();
        });
    }

    @Test
    void stopsPagingOnceEveryWorkflowHasARun() {
        stubWorkflows("a");
        when(restTemplate.exchange(contains("/api/v1/executions"), eq(HttpMethod.GET), any(HttpEntity.class),
                eq(Map.class), anyMap()))
                .thenReturn(ResponseEntity.ok(Map.of(
                        "data", List.of(execution("a", "2026-10-14T12:00:00Z", "success")),
                        "nextCursor", "more")));

        client.getWorkflows(BASE, "key");

        verify(restTemplate, times(1))
                .exchange(contains("/api/v1/executions"), eq(HttpMethod.GET), any(HttpEntity.class), eq(Map.class), anyMap());
    }

    @Test
    void marksRunStatsUnavailableWhenExecutionsCannotBeLoaded() {
        stubWorkflows("a", "b");
        when(restTemplate.exchange(contains("/api/v1/executions"), eq(HttpMethod.GET), any(HttpEntity.class),
                eq(Map.class), anyMap())).thenThrow(new ResourceAccessException("timeout"));

        List<WorkflowDto> workflows = client.getWorkflows(BASE, "key");

        assertThat(workflows).hasSize(2).allSatisfy(w -> {
            assertThat(w.isRunStatsAvailable()).isFalse();
            assertThat(w.getLastRunAt()).isNull();
            assertThat(w.getLastErrorAt()).isNull();
        });
    }

    @Test
    void marksRunStatsUnavailableWhenALaterPageFails() {
        stubWorkflows("a", "b");
        when(restTemplate.exchange(eq(BASE + "/api/v1/executions?limit=250"), eq(HttpMethod.GET),
                any(HttpEntity.class), eq(Map.class), anyMap()))
                .thenReturn(ResponseEntity.ok(Map.of(
                        "data", List.of(execution("a", "2026-10-14T12:00:00Z", "success")),
                        "nextCursor", "page2")));
        when(restTemplate.exchange(contains("cursor"), eq(HttpMethod.GET), any(HttpEntity.class), eq(Map.class), anyMap()))
                .thenThrow(new ResourceAccessException("timeout"));

        List<WorkflowDto> workflows = client.getWorkflows(BASE, "key");

        assertThat(workflows).allMatch(w -> !w.isRunStatsAvailable());
        verify(restTemplate, atLeast(1)).exchange(contains("cursor"), eq(HttpMethod.GET), any(HttpEntity.class),
                eq(Map.class), anyMap());
    }
}
