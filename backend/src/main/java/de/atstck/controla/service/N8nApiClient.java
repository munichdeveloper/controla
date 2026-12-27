package de.atstck.controla.service;

import de.atstck.controla.alerts.triage.FailureSignalExtractor;
import de.atstck.controla.dto.EventDto;
import de.atstck.controla.dto.WorkflowDto;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class N8nApiClient {
    private static final Logger logger = LoggerFactory.getLogger(N8nApiClient.class);
    private static final int MAX_LIMIT_WITH_DATA = 100;
    /** n8n filters executions by exact status; "crashed" (e.g. OOM) is not part of "error". */
    private static final List<String> FAILURE_STATUSES = List.of("error", "crashed");
    private static final Comparator<EventDto> NEWEST_FIRST =
            Comparator.comparing(EventDto::getOccurredAt, Comparator.nullsLast(Comparator.reverseOrder()));
    private static final int SUMMARY_PAGE_SIZE = 100;
    private static final int MAX_SUMMARY_PAGES = 10;
    private static final int WORKFLOW_PAGE_SIZE = 250;
    private static final int MAX_WORKFLOW_PAGES = 10;
    private static final int EXECUTION_PAGE_SIZE = 250;
    /** Upper bound of execution requests when looking for each workflow's last run / last error. */
    static final int MAX_EXECUTION_PAGES = 10;
    private static final Duration WORKFLOW_NAME_TTL = Duration.ofMinutes(5);

    private record NameKey(String baseUrl, String apiKey) {
    }

    private record CachedNames(Map<String, String> names, Instant expiresAt) {
    }

    private final Map<NameKey, CachedNames> workflowNameCache = new java.util.concurrent.ConcurrentHashMap<>();
    private final RestTemplate restTemplate;
    @Value("${controla.triage.enabled:false}")
    private boolean failureTriageEnabled;
    private String cachedLatestVersion;
    private long lastVersionCheck = 0;
    private static final long VERSION_CHECK_INTERVAL = 3600000; // 1 hour

    public N8nApiClient(InstanceHttpClient instanceHttpClient) {
        // Customer-provided URLs: target policy applies (see InstanceHttpClient).
        this.restTemplate = instanceHttpClient.restTemplate();
    }

    public String getLatestN8nVersion() {
        if (System.currentTimeMillis() - lastVersionCheck < VERSION_CHECK_INTERVAL && cachedLatestVersion != null) {
            return cachedLatestVersion;
        }
        String latest = fetchLatestFromDockerHub();
        if (latest == null) {
            latest = fetchLatestFromNpm();
        }
        if (latest != null) {
            cachedLatestVersion = latest;
            lastVersionCheck = System.currentTimeMillis();
            return latest;
        }
        return cachedLatestVersion != null ? cachedLatestVersion : "unknown";
    }

    private static final String DOCKER_TAGS_URL = "https://hub.docker.com/v2/repositories/n8nio/n8n/tags?page_size=100";
    private static final int MAX_TAG_PAGES = 3;
    private static final java.util.regex.Pattern STABLE_TAG = java.util.regex.Pattern.compile("^(\\d+)\\.(\\d+)\\.(\\d+)$");

    /** Highest plain {@code X.Y.Z} tag on Docker Hub (n8n 3.x is no longer published to npm); null if unavailable. */
    @SuppressWarnings("unchecked")
    private String fetchLatestFromDockerHub() {
        try {
            String best = null;
            String url = DOCKER_TAGS_URL;
            for (int page = 0; page < MAX_TAG_PAGES && url != null; page++) {
                Map<String, Object> response = restTemplate.getForObject(url, Map.class);
                if (response == null) {
                    break;
                }
                Object results = response.get("results");
                if (results instanceof List<?> list) {
                    for (Object entry : list) {
                        if (entry instanceof Map<?, ?> m && m.get("name") instanceof String name
                                && STABLE_TAG.matcher(name).matches()
                                && (best == null || compareStable(name, best) > 0)) {
                            best = name;
                        }
                    }
                }
                url = response.get("next") instanceof String next && !next.isBlank() ? next : null;
            }
            return best;
        } catch (Exception e) {
            logger.debug("Docker Hub version lookup failed: {}", e.getMessage());
            return null;
        }
    }

    private static int compareStable(String a, String b) {
        java.util.regex.Matcher ma = STABLE_TAG.matcher(a);
        java.util.regex.Matcher mb = STABLE_TAG.matcher(b);
        ma.matches();
        mb.matches();
        for (int i = 1; i <= 3; i++) {
            int c = Integer.compare(Integer.parseInt(ma.group(i)), Integer.parseInt(mb.group(i)));
            if (c != 0) {
                return c;
            }
        }
        return 0;
    }

    /** Fallback only: npm stops at 2.x. */
    private String fetchLatestFromNpm() {
        try {
            Map<?, ?> response = restTemplate.getForObject("https://registry.npmjs.org/n8n/latest", Map.class);
            if (response != null && response.get("version") instanceof String v) {
                return v;
            }
        } catch (Exception e) {
            // ignore
        }
        return null;
    }

    public SystemInfo getSystemInfo(String baseUrl, String apiKey) {
        if (baseUrl == null) {
            return new SystemInfo("offline", "unknown");
        }
        String url = baseUrl.replaceAll("/$", "") + "/api/v1/users";
        HttpHeaders headers = new HttpHeaders();
        if (apiKey != null) {
            headers.set("X-N8N-API-KEY", apiKey);
        }
        HttpEntity<Void> entity = new HttpEntity<>(headers);

        try {
            restTemplate.exchange(url, HttpMethod.GET, entity, Map.class);
            // If successful, we are online.
            String version = fetchVersion(baseUrl);
            return new SystemInfo("online", version);
        } catch (HttpClientErrorException.Unauthorized e) {
            return new SystemInfo("auth_error", "unknown");
        } catch (ResourceAccessException e) {
            return new SystemInfo("offline", "unknown");
        } catch (Exception e) {
            return new SystemInfo("error", "unknown");
        }
    }

    private String fetchVersion(String baseUrl) {
        try {
            String url = baseUrl.replaceAll("/$", "") + "/";
            String html = restTemplate.getForObject(url, String.class);
            if (html != null) {
                // Strategy 1: window.n8nVersion
                java.util.regex.Pattern pattern = java.util.regex.Pattern.compile("window\\.n8nVersion\\s*=\s*[\"']([^\"']+)[\"']");
                java.util.regex.Matcher matcher = pattern.matcher(html);
                if (matcher.find()) {
                    return matcher.group(1);
                }

                // Strategy 2: meta n8n:config:sentry
                java.util.regex.Pattern metaPattern = java.util.regex.Pattern.compile("name=\"n8n:config:sentry\"\\s+content=\"([^\"]+)\"");
                java.util.regex.Matcher metaMatcher = metaPattern.matcher(html);
                if (metaMatcher.find()) {
                    String content = metaMatcher.group(1);
                    try {
                        byte[] decodedBytes = java.util.Base64.getDecoder().decode(content);
                        String decodedString = new String(decodedBytes);
                        // Look for "release":"n8n@..."
                        java.util.regex.Pattern releasePattern = java.util.regex.Pattern.compile("\"release\"\\s*:\\s*\"n8n@([^\"]+)\"");
                        java.util.regex.Matcher releaseMatcher = releasePattern.matcher(decodedString);
                        if (releaseMatcher.find()) {
                            return releaseMatcher.group(1);
                        }
                    } catch (IllegalArgumentException e) {
                        // ignore invalid base64
                    }
                }
            }
        } catch (Exception e) {
            // ignore
        }
        return "unknown";
    }

    public List<Map<String, Object>> getRawWorkflows(String baseUrl, String apiKey) {
        if (baseUrl == null || apiKey == null) {
            return Collections.emptyList();
        }
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-N8N-API-KEY", apiKey);
        HttpEntity<Void> entity = new HttpEntity<>(headers);
        try {
            return fetchAllWorkflows(baseUrl.replaceAll("/$", ""), entity);
        } catch (Exception e) {
            throw new RuntimeException("Failed to fetch raw workflows: " + e.getMessage(), e);
        }
    }

    /**
     * All workflows of an instance. n8n pages {@code /api/v1/workflows} (100 per page by default), so a single
     * request would silently drop everything after the first page.
     */
    private List<Map<String, Object>> fetchAllWorkflows(String base, HttpEntity<Void> entity) {
        List<Map<String, Object>> all = new ArrayList<>();
        String cursor = null;
        for (int page = 0; page < MAX_WORKFLOW_PAGES; page++) {
            String url = base + "/api/v1/workflows?limit=" + WORKFLOW_PAGE_SIZE + (cursor != null ? "&cursor={cursor}" : "");
            Map<String, Object> uriVariables = cursor != null ? Map.of("cursor", cursor) : Map.of();
            ResponseEntity<Map> response = restTemplate.exchange(url, HttpMethod.GET, entity, Map.class, uriVariables);
            Map<String, Object> body = response.getBody();
            if (body == null) {
                break;
            }
            if (body.get("data") instanceof List<?> data) {
                for (Object item : data) {
                    if (item instanceof Map<?, ?> wf) {
                        all.add((Map<String, Object>) wf);
                    }
                }
            }
            Object next = body.get("nextCursor");
            cursor = next instanceof String s && !s.isBlank() ? s : null;
            if (cursor == null) {
                return all;
            }
        }
        logger.warn("Stopped reading workflows after {} pages; the export may be incomplete", MAX_WORKFLOW_PAGES);
        return all;
    }

    public List<WorkflowDto> getWorkflows(String baseUrl, String apiKey) {
        if (baseUrl == null || apiKey == null) {
            return Collections.emptyList();
        }

        HttpHeaders headers = new HttpHeaders();
        headers.set("X-N8N-API-KEY", apiKey);

        HttpEntity<Void> entity = new HttpEntity<>(headers);

        List<WorkflowDto> workflows;
        try {
            workflows = fetchAllWorkflows(baseUrl.replaceAll("/$", ""), entity).stream()
                    .map(this::mapToWorkflowDto).collect(Collectors.toList());
        } catch (Exception e) {
            throw new RuntimeException("Failed to fetch workflows from n8n: " + e.getMessage(), e);
        }

        applyRunStats(baseUrl.replaceAll("/$", ""), entity, workflows);

        // Sort by name
        workflows.sort(Comparator.comparing(WorkflowDto::getName, String.CASE_INSENSITIVE_ORDER));

        return workflows;
    }

    /**
     * Fills lastRunAt / lastErrorAt from the executions. n8n returns them newest first and pages them by
     * {@code nextCursor}; paging continues until every workflow has a run or {@link #MAX_EXECUTION_PAGES}
     * is reached, so a frequently running workflow cannot hide the others. If the executions cannot be
     * read, no workflow gets stats and each is flagged {@code runStatsAvailable = false}.
     */
    private void applyRunStats(String base, HttpEntity<Void> entity, List<WorkflowDto> workflows) {
        Map<String, Instant> lastRuns = new HashMap<>();
        Map<String, Instant> lastErrors = new HashMap<>();
        Set<String> missing = workflows.stream().map(WorkflowDto::getId).filter(Objects::nonNull)
                .collect(Collectors.toCollection(HashSet::new));
        try {
            String cursor = null;
            for (int page = 0; page < MAX_EXECUTION_PAGES && !missing.isEmpty(); page++) {
                String url = base + "/api/v1/executions?limit=" + EXECUTION_PAGE_SIZE
                        + (cursor != null ? "&cursor={cursor}" : "");
                Map<String, Object> uriVariables = cursor != null ? Map.of("cursor", cursor) : Map.of();
                ResponseEntity<Map> response = restTemplate.exchange(url, HttpMethod.GET, entity, Map.class, uriVariables);
                Map<String, Object> body = response.getBody();
                if (body == null) {
                    throw new IllegalStateException("empty executions response");
                }
                if (body.get("data") instanceof List<?> data) {
                    for (Object item : data) {
                        if (item instanceof Map<?, ?> exec) {
                            recordExecution(exec, lastRuns, lastErrors);
                            Object wfId = exec.get("workflowId");
                            if (wfId != null) {
                                missing.remove(String.valueOf(wfId));
                            }
                        }
                    }
                }
                Object next = body.get("nextCursor");
                cursor = next instanceof String s && !s.isBlank() ? s : null;
                if (cursor == null) {
                    break;
                }
            }
        } catch (Exception e) {
            logger.warn("Failed to fetch executions for stats: {}", e.getMessage());
            workflows.forEach(wf -> wf.setRunStatsAvailable(false));
            return;
        }
        for (WorkflowDto wf : workflows) {
            wf.setLastRunAt(lastRuns.get(wf.getId()));
            wf.setLastErrorAt(lastErrors.get(wf.getId()));
        }
    }

    private void recordExecution(Map<?, ?> exec, Map<String, Instant> lastRuns, Map<String, Instant> lastErrors) {
        Object wfId = exec.get("workflowId");
        Instant startedAt = parseInstant(exec.get("startedAt"));
        if (wfId == null || startedAt == null) {
            return;
        }
        String id = String.valueOf(wfId);
        lastRuns.merge(id, startedAt, (a, b) -> b.isAfter(a) ? b : a);
        // 'status' exists in recent n8n versions: "success", "error", "waiting", "crashed", "canceled"
        String status = exec.get("status") instanceof String st ? st : null;
        if ("error".equalsIgnoreCase(status) || "crashed".equalsIgnoreCase(status)) {
            lastErrors.merge(id, startedAt, (a, b) -> b.isAfter(a) ? b : a);
        }
    }

    private WorkflowDto mapToWorkflowDto(Map<String, Object> data) {
        WorkflowDto dto = new WorkflowDto();
        dto.setId((String) data.get("id"));
        dto.setName((String) data.get("name"));
        dto.setActive(Boolean.TRUE.equals(data.get("active")));
        dto.setArchived(Boolean.TRUE.equals(data.get("isArchived")));
        // Note: lastRunAt and lastErrorAt are not available in the standard /workflows endpoint
        // They would require fetching execution history which is heavier.
        return dto;
    }

    public List<EventDto> getExecutionErrors(String baseUrl, String apiKey, int limit) {
        return getExecutionErrors(baseUrl, apiKey, limit, null);
    }

    public List<EventDto> getExecutionErrors(String baseUrl, String apiKey, int limit, Instant startedAfter) {
        try {
            return fetchExecutionErrors(baseUrl, apiKey, limit, startedAfter);
        } catch (Exception e) {
            // Log error but return empty list to avoid breaking UI
            logger.warn("Failed to fetch executions from n8n: {}", e.getMessage());
            return new ArrayList<>();
        }
    }

    /** Like {@link #getExecutionErrors(String, String, int, Instant)}, but propagates request failures. */
    public List<EventDto> fetchExecutionErrors(String baseUrl, String apiKey, int limit, Instant startedAfter) {
        if (baseUrl == null || apiKey == null) {
            return Collections.emptyList();
        }

        // includeData=true makes n8n load full execution data, so keep the page small.
        int effectiveLimit = Math.min(limit, MAX_LIMIT_WITH_DATA);

        // n8n's status filter is exact, so crashed executions need their own query.
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-N8N-API-KEY", apiKey);
        HttpEntity<Void> entity = new HttpEntity<>(headers);

        Map<String, EventDto> merged = new LinkedHashMap<>();
        for (String status : FAILURE_STATUSES) {
            // Include data to get error details
            StringBuilder urlBuilder = new StringBuilder(baseUrl.replaceAll("/$", "")
                    + "/api/v1/executions?status=" + status + "&includeData=true");
            if (effectiveLimit > 0) {
                urlBuilder.append("&limit=").append(effectiveLimit);
            }
            // Note: startedAfter query param is not reliably supported across n8n versions, so we filter in memory.
            ResponseEntity<Map> response = restTemplate.exchange(urlBuilder.toString(), HttpMethod.GET, entity, Map.class);
            Map<String, Object> body = response.getBody();
            if (body == null || !(body.get("data") instanceof List<?> data)) {
                continue;
            }
            for (Object item : data) {
                if (!(item instanceof Map<?, ?>)) {
                    continue;
                }
                EventDto event = mapToEventDto((Map<String, Object>) item);
                if (startedAfter != null
                        && (event.getOccurredAt() == null || !event.getOccurredAt().isAfter(startedAfter))) {
                    continue;
                }
                merged.putIfAbsent(event.getId(), event);
            }
        }
        List<EventDto> events = new ArrayList<>(merged.values());
        events.sort(NEWEST_FIRST);
        return effectiveLimit > 0 && events.size() > effectiveLimit
                ? new ArrayList<>(events.subList(0, effectiveLimit)) : events;
    }

    /**
     * Lightweight variant for diagnostics: requests {@code includeData=false} and pages through the
     * executions (newest first, cursor based) only until an execution older than {@code startedAfter}
     * shows up or {@code limit} matches are collected. Workflow names come from
     * {@code /api/v1/workflows} (cached briefly) instead of the execution data. The events carry no
     * {@code errorMessage}. Request failures are propagated.
     */
    public List<EventDto> fetchExecutionErrorSummaries(String baseUrl, String apiKey, int limit, Instant startedAfter) {
        if (baseUrl == null || apiKey == null || limit <= 0) {
            return Collections.emptyList();
        }
        String base = baseUrl.replaceAll("/$", "");
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-N8N-API-KEY", apiKey);
        HttpEntity<Void> entity = new HttpEntity<>(headers);
        int pageSize = Math.min(SUMMARY_PAGE_SIZE, limit);

        Map<String, Map<String, Object>> byId = new LinkedHashMap<>();
        for (String status : FAILURE_STATUSES) {
            for (Map<String, Object> execution : collectSummaryMatches(base, status, pageSize, limit, startedAfter, entity)) {
                byId.putIfAbsent(String.valueOf(execution.get("id")), execution);
            }
        }
        List<Map<String, Object>> matches = new ArrayList<>(byId.values());
        matches.sort(Comparator.comparing((Map<String, Object> e) -> parseInstant(e.get("startedAt"))).reversed());

        if (matches.isEmpty()) {
            return new ArrayList<>();
        }
        Map<String, String> names = workflowNames(base, apiKey, entity);
        List<EventDto> events = new ArrayList<>();
        for (Map<String, Object> execution : matches.subList(0, Math.min(limit, matches.size()))) {
            EventDto dto = new EventDto();
            dto.setId(String.valueOf(execution.get("id")));
            dto.setEventType("WORKFLOW_ERROR");
            dto.setSeverity("ERROR");
            dto.setOccurredAt(parseInstant(execution.get("startedAt")));
            String workflowId = execution.get("workflowId") != null ? String.valueOf(execution.get("workflowId")) : null;
            String workflowName = workflowId == null ? "Unknown Workflow"
                    : names.getOrDefault(workflowId, "Workflow " + workflowId);
            dto.setPayload(Map.of(
                    "workflowId", workflowId != null ? workflowId : "unknown",
                    "workflowName", workflowName,
                    "executionId", dto.getId()));
            events.add(dto);
        }
        return events;
    }

    private List<Map<String, Object>> collectSummaryMatches(String base, String status, int pageSize, int limit,
                                                            Instant startedAfter, HttpEntity<Void> entity) {
        List<Map<String, Object>> matches = new ArrayList<>();
        String cursor = null;
        for (int page = 0; page < MAX_SUMMARY_PAGES && matches.size() < limit; page++) {
            String url = base + "/api/v1/executions?status=" + status + "&includeData=false&limit=" + pageSize
                    + (cursor != null ? "&cursor={cursor}" : "");
            Map<String, Object> uriVariables = cursor != null ? Map.of("cursor", cursor) : Map.of();
            ResponseEntity<Map> response = restTemplate.exchange(url, HttpMethod.GET, entity, Map.class, uriVariables);
            Map<String, Object> body = response.getBody();
            if (body == null || !(body.get("data") instanceof List<?> data) || data.isEmpty()) {
                break;
            }
            boolean reachedOlder = false;
            for (Object item : data) {
                if (!(item instanceof Map<?, ?> raw)) {
                    continue;
                }
                @SuppressWarnings("unchecked")
                Map<String, Object> execution = (Map<String, Object>) raw;
                Instant started = parseInstant(execution.get("startedAt"));
                if (started == null) {
                    continue;
                }
                if (startedAfter != null && !started.isAfter(startedAfter)) {
                    reachedOlder = true;
                    continue;
                }
                matches.add(execution);
            }
            Object next = body.get("nextCursor");
            cursor = next instanceof String s && !s.isBlank() ? s : null;
            if (reachedOlder || cursor == null) {
                break;
            }
        }
        return matches;
    }

    /** Metadata-only counts for shadow triage; pages until the time window ends, without loading names or execution data. */
    public Map<String, Integer> fetchExecutionFailureCounts(String baseUrl, String apiKey, Instant startedAfter) {
        String base = baseUrl.replaceAll("/$", "");
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-N8N-API-KEY", apiKey);
        HttpEntity<Void> entity = new HttpEntity<>(headers);
        Map<String, Integer> counts = new HashMap<>();
        Set<String> executions = new HashSet<>();
        for (String status : FAILURE_STATUSES) {
            countFailures(base, status, startedAfter, entity, counts, executions);
        }
        return counts;
    }

    private void countFailures(String base, String status, Instant startedAfter, HttpEntity<Void> entity,
                               Map<String, Integer> counts, Set<String> executions) {
        Set<String> cursors = new HashSet<>();
        String cursor = null;
        do {
            String url = base + "/api/v1/executions?status=" + status + "&includeData=false&limit=" + SUMMARY_PAGE_SIZE
                    + (cursor == null ? "" : "&cursor={cursor}");
            Map<String, Object> variables = cursor == null ? Map.of() : Map.of("cursor", cursor);
            Map<?, ?> body = restTemplate.exchange(url, HttpMethod.GET, entity, Map.class, variables).getBody();
            if (body == null || !(body.get("data") instanceof List<?> data)) {
                throw new IllegalStateException("Invalid execution count response");
            }
            boolean reachedOlder = false;
            for (Object item : data) {
                if (!(item instanceof Map<?, ?> execution)) continue;
                Instant started = parseInstant(execution.get("startedAt"));
                if (started == null) continue;
                if (!started.isAfter(startedAfter)) {
                    reachedOlder = true;
                    continue;
                }
                if (execution.get("id") != null && execution.get("workflowId") != null
                        && executions.add(String.valueOf(execution.get("id")))) {
                    counts.merge(String.valueOf(execution.get("workflowId")), 1, Integer::sum);
                }
            }
            Object next = body.get("nextCursor");
            cursor = next instanceof String text && !text.isBlank() ? text : null;
            if (reachedOlder || cursor == null) break;
            if (!cursors.add(cursor)) {
                throw new IllegalStateException("Repeated execution count cursor");
            }
        } while (true);
    }

    private static Instant parseInstant(Object value) {
        if (!(value instanceof String text)) {
            return null;
        }
        try {
            return Instant.parse(text);
        } catch (Exception e) {
            return null;
        }
    }

    /** Workflow id to name; cached per instance for a few minutes. Failures yield an empty map (names fall back to ids). */
    private Map<String, String> workflowNames(String base, String apiKey, HttpEntity<Void> entity) {
        NameKey key = new NameKey(base, apiKey);
        Instant now = Instant.now();
        CachedNames cached = workflowNameCache.get(key);
        if (cached != null && cached.expiresAt().isAfter(now)) {
            return cached.names();
        }
        Map<String, String> names = new HashMap<>();
        try {
            String cursor = null;
            for (int page = 0; page < MAX_WORKFLOW_PAGES; page++) {
                String url = base + "/api/v1/workflows?limit=" + WORKFLOW_PAGE_SIZE
                        + (cursor != null ? "&cursor={cursor}" : "");
                Map<String, Object> uriVariables = cursor != null ? Map.of("cursor", cursor) : Map.of();
                ResponseEntity<Map> response = restTemplate.exchange(url, HttpMethod.GET, entity, Map.class, uriVariables);
                Map<String, Object> body = response.getBody();
                if (body == null) {
                    break;
                }
                if (body.get("data") instanceof List<?> data) {
                    for (Object item : data) {
                        if (item instanceof Map<?, ?> wf && wf.get("id") != null && wf.get("name") != null) {
                            names.put(String.valueOf(wf.get("id")), String.valueOf(wf.get("name")));
                        }
                    }
                }
                Object next = body.get("nextCursor");
                cursor = next instanceof String s && !s.isBlank() ? s : null;
                if (cursor == null) {
                    break;
                }
            }
        } catch (Exception e) {
            logger.warn("Could not resolve workflow names: {}", e.getMessage());
            return names;
        }
        workflowNameCache.values().removeIf(entry -> !entry.expiresAt().isAfter(now));
        workflowNameCache.put(key, new CachedNames(names, now.plus(WORKFLOW_NAME_TTL)));
        return names;
    }

    private EventDto mapToEventDto(Map<String, Object> data) {
        EventDto dto = new EventDto();
        if (failureTriageEnabled) {
            dto.setFailureSignal(FailureSignalExtractor.fromExecution(data));
        }
        dto.setId((String) data.get("id"));
        dto.setEventType("WORKFLOW_ERROR");
        dto.setSeverity("ERROR");

        String startedAt = (String) data.get("startedAt");
        if (startedAt != null) {
            try {
                dto.setOccurredAt(Instant.parse(startedAt));
            } catch (Exception e) {
                dto.setOccurredAt(Instant.now());
            }
        } else {
            dto.setOccurredAt(Instant.now());
        }

        Map<String, Object> workflowData = (Map<String, Object>) data.get("workflowData");
        String workflowId = (String) data.get("workflowId");
        String workflowName = "Unknown Workflow";

        if (workflowData != null && workflowData.get("name") != null) {
            workflowName = (String) workflowData.get("name");
        } else if (data.get("workflowName") != null) {
            workflowName = (String) data.get("workflowName");
        } else if (workflowId != null) {
            workflowName = "Workflow " + workflowId;
        }

        String errorMessage = "Execution failed";

        // Strategy 1: Check top-level resultData
        if (data.get("resultData") instanceof Map) {
            String extracted = extractErrorFromResultData((Map<String, Object>) data.get("resultData"));
            if (extracted != null) errorMessage = extracted;
        }

        // Strategy 2: Check data.resultData (nested)
        if ("Execution failed".equals(errorMessage) && data.get("data") instanceof Map) {
            Map<String, Object> innerData = (Map<String, Object>) data.get("data");
            if (innerData.get("resultData") instanceof Map) {
                String extracted = extractErrorFromResultData((Map<String, Object>) innerData.get("resultData"));
                if (extracted != null) errorMessage = extracted;
            }
        }

        // Debug log to help identify structure if still failing
        if ("Execution failed".equals(errorMessage)) {
            logger.debug("Could not extract error message for execution {}; data keys: {}, inner data keys: {}",
                    dto.getId(), data.keySet(),
                    data.get("data") instanceof Map ? ((Map<?, ?>) data.get("data")).keySet() : "n/a");
        }

        dto.setPayload(Map.of(
                "workflowId", workflowId != null ? workflowId : "unknown",
                "workflowName", workflowName,
                "errorMessage", errorMessage,
                "executionId", dto.getId()
        ));

        return dto;
    }

    private String extractErrorFromResultData(Map<String, Object> resultData) {
        if (resultData.containsKey("error")) {
            Object errorObj = resultData.get("error");
            if (errorObj instanceof Map) {
                Map<String, Object> error = (Map<String, Object>) errorObj;
                if (error.get("message") != null) {
                    return (String) error.get("message");
                }
            } else if (errorObj instanceof String) {
                return (String) errorObj;
            }
        }
        if (resultData.containsKey("message")) {
            return (String) resultData.get("message");
        }
        return null;
    }

    public record SystemInfo(String status, String version) {
    }
}
