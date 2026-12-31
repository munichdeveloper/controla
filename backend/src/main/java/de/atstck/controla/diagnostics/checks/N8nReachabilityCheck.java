package de.atstck.controla.diagnostics.checks;

import java.util.Locale;
import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.diagnostics.DiagnosticCategory;
import de.atstck.controla.diagnostics.DiagnosticCheck;
import de.atstck.controla.diagnostics.DiagnosticContext;
import de.atstck.controla.diagnostics.DiagnosticResult;
import de.atstck.controla.diagnostics.HttpProbe;
import de.atstck.controla.security.InstanceTargetPolicy;
import de.atstck.controla.security.TargetNotAllowedException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;

/** DNS resolution and an HTTP request to the base URL. */
@Component
public class N8nReachabilityCheck implements DiagnosticCheck {

    private final HttpProbe probe;
    private final InstanceTargetPolicy policy;
    private final long slowThresholdMs;

    public N8nReachabilityCheck(HttpProbe probe, InstanceTargetPolicy policy,
                                @Value("${controla.diagnostics.slow-response-ms:2000}") long slowThresholdMs) {
        this.probe = probe;
        this.policy = policy;
        this.slowThresholdMs = slowThresholdMs;
    }

    @Override
    public String id() {
        return "n8n.reachability";
    }

    @Override
    public DiagnosticCategory category() {
        return DiagnosticCategory.CONNECTIVITY;
    }

    @Override
    public String title() {
        return title(Locale.GERMAN);
    }

    @Override
    public String title(Locale locale) {
        return ApiMessages.get(locale, "diagnostics.reachability.title");
    }

    @Override
    public int order() {
        return 10;
    }

    @Override
    public DiagnosticResult run(DiagnosticContext context) {
        Locale locale = context.locale();
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("baseUrl", context.baseUrl());
        String host;
        try {
            URI uri = URI.create(context.baseUrl());
            host = uri.getHost();
            if (host == null || uri.getScheme() == null || !uri.getScheme().matches("(?i)https?")) {
                throw new IllegalArgumentException("missing scheme or host");
            }
        } catch (RuntimeException e) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.reachability.invalidUrl.hint"))
                    .fail(ApiMessages.get(locale, "diagnostics.reachability.invalidUrl"));
        }

        try {
            InetAddress[] addresses = policy.resolveAllowed(host);
            details.put("addresses", Arrays.stream(addresses).map(InetAddress::getHostAddress).toList());
        } catch (TargetNotAllowedException e) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.reachability.publicAddress.hint"))
                    .fail(HttpProbe.describe(HttpProbe.Failure.NOT_ALLOWED, locale));
        } catch (UnknownHostException e) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.reachability.dns.hint"))
                    .fail(ApiMessages.get(locale, "diagnostics.reachability.dns", host));
        }

        HttpProbe.Result result = probe.get(context.baseUrl(), Map.of());
        details.put("latencyMs", result.latencyMs());
        if (!result.responded()) {
            details.put("error", result.errorMessage());
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(hintFor(result.failure(), locale))
                    .fail(HttpProbe.describe(result.failure(), locale));
        }

        int status = result.httpStatus();
        details.put("httpStatus", status);
        if (status == 502 || status == 503 || status == 504) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.reachability.proxy.hint"))
                    .fail(ApiMessages.get(locale, "diagnostics.reachability.proxy", status));
        }
        if (status >= 500) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.logs.hint"))
                    .warn(ApiMessages.get(locale, "diagnostics.reachability.serverError", status));
        }
        if (result.latencyMs() > slowThresholdMs) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.reachability.slow.hint"))
                    .warn(ApiMessages.get(locale, "diagnostics.reachability.slow", result.latencyMs()));
        }
        return DiagnosticResult.of(this, locale).details(details)
                .ok(ApiMessages.get(locale, "diagnostics.reachability.ok", status, result.latencyMs()));
    }

    private static String hintFor(HttpProbe.Failure failure, Locale locale) {
        String key = switch (failure) {
            case REFUSED -> "refused";
            case TIMEOUT, UNREACHABLE -> "network";
            case TLS -> "tls";
            case NOT_ALLOWED -> "publicAddress";
            default -> "other";
        };
        return ApiMessages.get(locale, "diagnostics.reachability." + key + ".hint");
    }
}
