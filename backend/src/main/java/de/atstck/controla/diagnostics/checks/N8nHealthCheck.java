package de.atstck.controla.diagnostics.checks;

import java.util.Locale;
import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.diagnostics.DiagnosticCategory;
import de.atstck.controla.diagnostics.DiagnosticCheck;
import de.atstck.controla.diagnostics.DiagnosticContext;
import de.atstck.controla.diagnostics.DiagnosticResult;
import de.atstck.controla.diagnostics.HttpProbe;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;

/** {@code GET /healthz}: n8n process responds. */
@Component
public class N8nHealthCheck implements DiagnosticCheck {

    private final HttpProbe probe;

    public N8nHealthCheck(HttpProbe probe) {
        this.probe = probe;
    }

    @Override
    public String id() {
        return "n8n.health";
    }

    @Override
    public DiagnosticCategory category() {
        return DiagnosticCategory.N8N;
    }

    @Override
    public String title() {
        return title(Locale.GERMAN);
    }

    @Override
    public String title(Locale locale) {
        return ApiMessages.get(locale, "diagnostics.health.title");
    }

    @Override
    public int order() {
        return 10;
    }

    @Override
    public DiagnosticResult run(DiagnosticContext context) {
        Locale locale = context.locale();
        HttpProbe.Result result = probe.get(HttpProbeUrls.join(context.baseUrl(), "/healthz"), Map.of());
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("latencyMs", result.latencyMs());
        if (!result.responded()) {
            details.put("error", result.errorMessage());
            return DiagnosticResult.of(this, locale).details(details).fail(HttpProbe.describe(result.failure(), locale));
        }
        details.put("httpStatus", result.httpStatus());
        int status = result.httpStatus();
        if (status == 200) {
            return DiagnosticResult.of(this, locale).details(details).ok(ApiMessages.get(locale, "diagnostics.health.ok"));
        }
        if (status == 404) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.health.notFound.hint"))
                    .skipped(ApiMessages.get(locale, "diagnostics.health.notFound"));
        }
        if (status >= 300 && status < 400) {
            details.put("location", result.location());
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.health.redirect.hint"))
                    .warn(ApiMessages.get(locale, "diagnostics.health.redirect", status));
        }
        return DiagnosticResult.of(this, locale).details(details)
                .hint(ApiMessages.get(locale, "diagnostics.logs.hint"))
                .fail(ApiMessages.get(locale, "diagnostics.health.status", status));
    }
}
