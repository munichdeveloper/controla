package de.atstck.controla.service;

import de.atstck.controla.dto.WorkflowDto;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.RestTemplate;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class N8nApiClientArchivedTest {

    @Test
    void takesArchivedFromIsArchivedAndDefaultsToFalse() {
        RestTemplate restTemplate = mock(RestTemplate.class);
        InstanceHttpClient http = mock(InstanceHttpClient.class);
        when(http.restTemplate()).thenReturn(restTemplate);
        N8nApiClient client = new N8nApiClient(http);
        when(restTemplate.exchange(contains("/api/v1/workflows"), eq(HttpMethod.GET), any(HttpEntity.class),
                eq(Map.class), anyMap()))
                .thenReturn(ResponseEntity.ok(Map.of("data", List.of(
                        Map.of("id", "a", "name", "A", "isArchived", true),
                        Map.of("id", "b", "name", "B", "isArchived", false),
                        Map.of("id", "c", "name", "C")))));

        List<WorkflowDto> workflows = client.getWorkflows("https://n8n.example.com", "test-key");

        assertThat(workflows).extracting(WorkflowDto::getId, WorkflowDto::isArchived)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("a", true),
                        org.assertj.core.groups.Tuple.tuple("b", false),
                        org.assertj.core.groups.Tuple.tuple("c", false));
    }
}
