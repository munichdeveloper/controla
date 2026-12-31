package de.atstck.controla.diagnostics.checks;

import java.util.Locale;
import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.diagnostics.DiagnosticCategory;
import de.atstck.controla.diagnostics.DiagnosticCheck;
import de.atstck.controla.diagnostics.DiagnosticContext;
import de.atstck.controla.diagnostics.DiagnosticResult;
import de.atstck.controla.dto.EventDto;
import de.atstck.controla.service.N8nApiClient;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Failed workflow executions within the last 24 hours. */
@Component
public class N8nExecutionErrorsCheck implements DiagnosticCheck {

    private final N8nApiClient n8nApiClient;
    private final int warnThreshold;
    private final Clock clock;

    @Autowired
    public N8nExecutionErrorsCheck(N8nApiClient n8nApiClient,
                                   @Value("${controla.diagnostics.execution-error-warn-threshold:10}") int warnThreshold) {
        this(n8nApiClient, warnThreshold, Clock.systemUTC());
    }

    N8nExecutionErrorsCheck(N8nApiClient n8nApiClient, int warnThreshold, Clock clock) {
        this.n8nApiClient = n8nApiClient;
        this.warnThreshold = warnThreshold;
        this.clock = clock;
    }

    @Override
    public String id() {
        return "n8n.execution-errors";
    }

    @Override
    public DiagnosticCategory category() {
        return DiagnosticCategory.WORKFLOWS;
    }

    @Override
    public String title() {
        return title(Locale.GERMAN);
    }

    @Override
    public String title(Locale locale) {
        return ApiMessages.get(locale, "diagnostics.executionErrors.title");
    }

    @Override
    public int order() {
        return 10;
    }

    @Override
    public DiagnosticResult run(DiagnosticContext context) {
        Locale locale = context.locale();
        String apiKey = context.apiKey();
        if (apiKey == null || apiKey.isBlank()) {
            return DiagnosticResult.of(this, locale).skipped(ApiMessages.get(locale, "diagnostics.executionErrors.noKey"));
        }
        List<EventDto> errors = n8nApiClient.fetchExecutionErrorSummaries(
                context.baseUrl(), apiKey, 250, clock.instant().minus(Duration.ofHours(24)));

        String unknown = ApiMessages.get(locale, "diagnostics.executionErrors.unknownWorkflow");
        Map<String, Long> byWorkflow = errors.stream()
                .map(e -> String.valueOf(e.getPayload() != null ? e.getPayload().getOrDefault("workflowName", unknown) : unknown))
                .collect(Collectors.groupingBy(Function.identity(), Collectors.counting()));
        List<Map<String, Object>> top = byWorkflow.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                .limit(5)
                .map(e -> Map.<String, Object>of("workflow", e.getKey(), "count", e.getValue()))
                .toList();

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("count", errors.size());
        details.put("topWorkflows", top);
        details.put("limitReached", errors.size() >= 250);

        if (errors.isEmpty()) {
            return DiagnosticResult.of(this, locale).details(details).ok(ApiMessages.get(locale, "diagnostics.executionErrors.none"));
        }
        String summary = ApiMessages.get(locale, "diagnostics.executionErrors.count",
                errors.size() + (errors.size() >= 250 ? "+" : ""));
        if (errors.size() >= warnThreshold) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.executionErrors.hint"))
                    .warn(summary);
        }
        return DiagnosticResult.of(this, locale).details(details).ok(summary);
    }
}
