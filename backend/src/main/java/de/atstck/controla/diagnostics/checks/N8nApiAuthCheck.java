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

/**
 * Authenticated request against the n8n public API. Redirects are not
 * followed, so the API key is only ever sent to the configured base URL.
 */
@Component
public class N8nApiAuthCheck implements DiagnosticCheck {

    private final HttpProbe probe;

    public N8nApiAuthCheck(HttpProbe probe) {
        this.probe = probe;
    }

    @Override
    public String id() {
        return "n8n.api-auth";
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
        return ApiMessages.get(locale, "diagnostics.apiAuth.title");
    }

    @Override
    public int order() {
        return 30;
    }

    @Override
    public DiagnosticResult run(DiagnosticContext context) {
        Locale locale = context.locale();
        String apiKey = context.apiKey();
        if (apiKey == null || apiKey.isBlank()) {
            return DiagnosticResult.of(this, locale)
                    .hint(ApiMessages.get(locale, "diagnostics.apiAuth.noKey.hint"))
                    .fail(ApiMessages.get(locale, "diagnostics.apiAuth.noKey"));
        }
        HttpProbe.Result result = probe.get(
                HttpProbeUrls.join(context.baseUrl(), "/api/v1/workflows?limit=1"),
                Map.of("X-N8N-API-KEY", apiKey, "Accept", "application/json"));
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("latencyMs", result.latencyMs());
        if (!result.responded()) {
            details.put("error", result.errorMessage());
            return DiagnosticResult.of(this, locale).details(details).fail(HttpProbe.describe(result.failure(), locale));
        }
        int status = result.httpStatus();
        details.put("httpStatus", status);
        if (status == 200) {
            return DiagnosticResult.of(this, locale).details(details).ok(ApiMessages.get(locale, "diagnostics.apiAuth.ok"));
        }
        if (status == 401 || status == 403) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.apiAuth.rejected.hint"))
                    .fail(ApiMessages.get(locale, "diagnostics.apiAuth.rejected", status));
        }
        if (status == 404) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.apiAuth.notFound.hint"))
                    .fail(ApiMessages.get(locale, "diagnostics.apiAuth.notFound"));
        }
        if (status >= 300 && status < 400) {
            details.put("location", result.location());
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.apiAuth.redirect.hint"))
                    .warn(ApiMessages.get(locale, "diagnostics.apiAuth.redirect", status));
        }
        return DiagnosticResult.of(this, locale).details(details)
                .warn(ApiMessages.get(locale, "diagnostics.apiAuth.status", status));
    }
}
