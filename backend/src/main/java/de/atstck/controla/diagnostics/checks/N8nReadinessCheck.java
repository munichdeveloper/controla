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

/** {@code GET /healthz/readiness}: database connected and migrated. */
@Component
public class N8nReadinessCheck implements DiagnosticCheck {

    private final HttpProbe probe;

    public N8nReadinessCheck(HttpProbe probe) {
        this.probe = probe;
    }

    @Override
    public String id() {
        return "n8n.readiness";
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
        return ApiMessages.get(locale, "diagnostics.readiness.title");
    }

    @Override
    public int order() {
        return 20;
    }

    @Override
    public DiagnosticResult run(DiagnosticContext context) {
        Locale locale = context.locale();
        HttpProbe.Result result = probe.get(HttpProbeUrls.join(context.baseUrl(), "/healthz/readiness"), Map.of());
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("latencyMs", result.latencyMs());
        if (!result.responded()) {
            details.put("error", result.errorMessage());
            return DiagnosticResult.of(this, locale).details(details).fail(HttpProbe.describe(result.failure(), locale));
        }
        int status = result.httpStatus();
        details.put("httpStatus", status);
        if (status == 200) {
            return DiagnosticResult.of(this, locale).details(details).ok(ApiMessages.get(locale, "diagnostics.readiness.ok"));
        }
        if (status == 503) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.readiness.notReady.hint"))
                    .fail(ApiMessages.get(locale, "diagnostics.readiness.notReady"));
        }
        if (status == 404) {
            return DiagnosticResult.of(this, locale).details(details)
                    .skipped(ApiMessages.get(locale, "diagnostics.readiness.notFound"));
        }
        return DiagnosticResult.of(this, locale).details(details)
                .warn(ApiMessages.get(locale, "diagnostics.readiness.status", status));
    }
}
