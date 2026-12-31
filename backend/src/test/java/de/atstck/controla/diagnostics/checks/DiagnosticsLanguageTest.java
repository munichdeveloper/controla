package de.atstck.controla.diagnostics.checks;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import de.atstck.controla.diagnostics.DiagnosticCategory;
import de.atstck.controla.diagnostics.DiagnosticCheck;
import de.atstck.controla.diagnostics.DiagnosticConclusion;
import de.atstck.controla.diagnostics.DiagnosticConclusionProvider;
import de.atstck.controla.diagnostics.DiagnosticContext;
import de.atstck.controla.diagnostics.DiagnosticReportDto;
import de.atstck.controla.diagnostics.DiagnosticResult;
import de.atstck.controla.diagnostics.DiagnosticStatus;
import de.atstck.controla.diagnostics.HttpProbe;
import de.atstck.controla.diagnostics.InstanceDiagnosticsController;
import de.atstck.controla.diagnostics.InstanceDiagnosticsService;
import de.atstck.controla.dto.EventDto;
import de.atstck.controla.instance.Instance;
import de.atstck.controla.instance.InstanceCredentialService;
import de.atstck.controla.instance.InstanceRepository;
import de.atstck.controla.security.AllowAllTargetPolicy;
import de.atstck.controla.security.InstanceTargetPolicy;
import de.atstck.controla.security.TenantContext;
import de.atstck.controla.service.N8nApiClient;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/** The diagnostics report follows {@code Accept-Language}. */
class DiagnosticsLanguageTest {

    private static final Pattern GERMAN = Pattern.compile(
            "[äöüÄÖÜß]|\\b(der|die|das|und|nicht|ist|mit|kein|keine|antwortet|bzw|Unbekannt|Tagen|prüfen)\\b");

    private final InstanceRepository repository = mock(InstanceRepository.class);
    private final InstanceCredentialService credentials = mock(InstanceCredentialService.class);
    private final N8nApiClient n8n = mock(N8nApiClient.class);
    private final Instance instance = new Instance();
    private final InstanceTargetPolicy policy = new AllowAllTargetPolicy();
    private final List<InstanceDiagnosticsService> services = new ArrayList<>();
    /** Stubbed, so no sockets are involved. */
    private final HttpProbe probe = mock(HttpProbe.class);
    private Locale systemLocale;

    @BeforeEach
    void setUp() throws Exception {
        systemLocale = Locale.getDefault();
        Locale.setDefault(Locale.US); // must not influence the result
        instance.setExternalId("inst_1");
        instance.setTenantId("tenant-a");
        instance.setBaseUrl("http://127.0.0.1:5678");
        TenantContext.setTenantId("tenant-a");
        when(repository.findByExternalIdAndTenantId("inst_1", "tenant-a")).thenReturn(Optional.of(instance));
        when(credentials.getDecryptedApiKey(instance)).thenReturn("test-api-key");
        when(n8n.fetchExecutionErrorSummaries(anyString(), anyString(), anyInt(), any())).thenReturn(List.of());
    }

    @AfterEach
    void tearDown() {
        Locale.setDefault(systemLocale);
        services.forEach(s -> s.onArchived(instance));
        TenantContext.clear();
    }

    private List<DiagnosticCheck> communityChecks() {
        return List.of(new N8nReachabilityCheck(probe, policy, 60_000), new N8nTlsCheck(policy, 14),
                new N8nHealthCheck(probe), new N8nReadinessCheck(probe), new N8nApiAuthCheck(probe),
                new N8nExecutionErrorsCheck(n8n, 10));
    }

    private InstanceDiagnosticsService service(List<DiagnosticCheck> checks,
                                               List<DiagnosticConclusionProvider> providers, long cacheTtlMs) {
        InstanceDiagnosticsService service = new InstanceDiagnosticsService(repository, credentials, checks,
                providers, 10_000, 20_000, cacheTtlMs);
        services.add(service);
        return service;
    }

    private static JsonNode report(MockMvc mvc, String acceptLanguage) throws Exception {
        MockHttpServletRequestBuilder request = get("/api/instances/inst_1/diagnostics");
        if (acceptLanguage != null) request.header("Accept-Language", acceptLanguage);
        return new ObjectMapper().readTree(
                mvc.perform(request).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    /** Title, summary and hint of every check. */
    private static List<String> texts(JsonNode report) {
        List<String> texts = new ArrayList<>();
        report.get("checks").forEach(check -> {
            for (String field : List.of("title", "summary", "hint")) {
                if (check.hasNonNull(field)) texts.add(check.get(field).asText());
            }
        });
        return texts;
    }

    private static List<String> idsAndStatus(JsonNode report) {
        List<String> values = new ArrayList<>(List.of(report.get("overallStatus").asText()));
        report.get("checks").forEach(c -> values.add(
                c.get("id").asText() + " " + c.get("category").asText() + " " + c.get("status").asText()));
        return values;
    }

    /** Fetches the report without header, with fr and with en and compares them. */
    private List<String> assertTranslated() throws Exception {
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new InstanceDiagnosticsController(
                service(communityChecks(), List.of(), 0))).build();
        JsonNode german = report(mvc, null);
        JsonNode french = report(mvc, "fr");
        JsonNode english = report(mvc, "en");

        assertThat(texts(french)).isEqualTo(texts(german));
        assertThat(idsAndStatus(french)).isEqualTo(idsAndStatus(german));
        assertThat(idsAndStatus(english)).isEqualTo(idsAndStatus(german));
        assertThat(texts(english)).hasSameSizeAs(texts(german))
                .allSatisfy(text -> assertThat(GERMAN.matcher(text).find()).as(text).isFalse());
        List<String> result = new ArrayList<>(texts(english));
        result.addAll(texts(german));
        return result;
    }

    private void routes(int base, int health, int readiness, int api) {
        when(probe.get(anyString(), anyMap())).thenAnswer(call -> {
            String url = call.getArgument(0);
            int status = url.endsWith("/healthz") ? health
                    : url.endsWith("/healthz/readiness") ? readiness
                    : url.endsWith("/api/v1/workflows?limit=1") ? api : base;
            return new HttpProbe.Result(status, null, "x", 5, null, null);
        });
    }

    @Test
    void healthyInstance() throws Exception {
        routes(200, 200, 200, 200);

        assertThat(assertTranslated()).contains(
                "Reachability of the base URL", "Reachable (HTTP 200, 5 ms).", "n8n health (/healthz)",
                "n8n reports that it is healthy.", "n8n readiness (database)", "Database connected, n8n is ready.",
                "API access (API key)", "The API key is valid.", "Failed executions (24 h)",
                "No failed executions in the last 24 hours.",
                "Erreichbarkeit der Basis-URL", "Der API-Key ist gültig.", "Datenbank verbunden, n8n ist bereit.");
    }

    @Test
    void brokenInstance() throws Exception {
        routes(502, 500, 503, 401);
        EventDto error = new EventDto();
        error.setPayload(Map.of());
        List<EventDto> errors = new ArrayList<>();
        for (int i = 0; i < 12; i++) errors.add(error);
        when(n8n.fetchExecutionErrorSummaries(anyString(), anyString(), anyInt(), any())).thenReturn(errors);

        assertThat(assertTranslated()).contains(
                "The proxy responds with HTTP 502, n8n behind it does not respond.", "Check the n8n logs.",
                "The API key is rejected (HTTP 401) – invalid or expired.",
                "12 failed execution(s) in the last 24 hours.",
                "12 fehlgeschlagene Ausführung(en) in den letzten 24 Stunden.",
                "Details im Tab „Fehler“ bzw. „Fehlermuster“.");

        MockMvc mvc = MockMvcBuilders.standaloneSetup(new InstanceDiagnosticsController(
                service(communityChecks(), List.of(), 0))).build();
        assertThat(report(mvc, "en").toString()).contains("\"workflow\":\"Unknown\"");
        assertThat(report(mvc, null).toString()).contains("\"workflow\":\"Unbekannt\"");
    }

    @Test
    void missingEndpointsAndRedirects() throws Exception {
        routes(500, 404, 404, 404);
        assertTranslated();
        routes(200, 302, 418, 302);
        assertTranslated();
    }

    @Test
    void failedProbesAndMissingKey() throws Exception {
        when(credentials.getDecryptedApiKey(instance)).thenReturn(null);
        for (HttpProbe.Failure failure : HttpProbe.Failure.values()) {
            when(probe.get(anyString(), anyMap()))
                    .thenReturn(new HttpProbe.Result(null, null, null, 5, failure, "raw"));

            assertThat(assertTranslated()).contains(HttpProbe.describe(failure, Locale.ENGLISH),
                    HttpProbe.describe(failure), "No readable API key is stored for this instance.",
                    "Cannot be checked without a valid API key.");
        }
    }

    @Test
    void invalidBaseUrlAndUnresolvableHost() throws Exception {
        routes(200, 200, 200, 200);
        instance.setBaseUrl("not a url");
        assertThat(assertTranslated()).contains("The base URL is invalid.", "Die Basis-URL ist ungültig.");
        instance.setBaseUrl("http://does-not-exist.invalid");
        assertThat(assertTranslated()).contains(
                "The host name 'does-not-exist.invalid' cannot be resolved (DNS).",
                "Der Hostname 'does-not-exist.invalid' lässt sich nicht auflösen (DNS).");
    }

    private static DiagnosticCheck unaware(String id, AtomicInteger runs, boolean fail) {
        return new DiagnosticCheck() {
            public String id() { return id; }
            public DiagnosticCategory category() { return DiagnosticCategory.N8N; }
            public String title() { return "Container-Status"; }
            public DiagnosticResult run(DiagnosticContext context) {
                runs.incrementAndGet();
                if (fail) throw new IllegalStateException("boom");
                return DiagnosticResult.of(this).hint("Nichts zu tun.").ok("Alle Container laufen.");
            }
        };
    }

    @Test
    void checkWithoutLanguageSupportRunsUnchanged() {
        DiagnosticConclusionProvider provider = (context, results) -> List.of(new DiagnosticConclusion(
                "premium", DiagnosticStatus.OK, context.locale().getLanguage(), "", List.of()));
        InstanceDiagnosticsService service = service(
                List.of(unaware("premium.ok", new AtomicInteger(), false),
                        unaware("premium.broken", new AtomicInteger(), true)), List.of(provider), 0);

        DiagnosticReportDto report = service.runForCurrentTenant("inst_1", Locale.ENGLISH);

        assertThat(report.checks()).extracting(DiagnosticResult::title).containsOnly("Container-Status");
        assertThat(report.checks()).extracting(DiagnosticResult::summary)
                .containsExactlyInAnyOrder("Alle Container laufen.", "Check failed: boom");
        assertThat(report.checks()).extracting(DiagnosticResult::hint).contains("Nichts zu tun.");
        assertThat(report.conclusions()).extracting(DiagnosticConclusion::title).containsExactly("en");
    }

    @Test
    void cacheKeepsLanguagesApartAndEvictsAllOfThem() throws Exception {
        routes(200, 200, 200, 200);
        AtomicInteger runs = new AtomicInteger();
        List<DiagnosticCheck> checks = new ArrayList<>(communityChecks());
        checks.add(unaware("count", runs, false));
        InstanceDiagnosticsService service = service(checks, List.of(), 60_000);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new InstanceDiagnosticsController(service)).build();

        for (int round = 0; round < 2; round++) {
            assertThat(texts(report(mvc, null))).contains("Der API-Key ist gültig.");
            assertThat(texts(report(mvc, "en"))).contains("The API key is valid.")
                    .doesNotContain("Der API-Key ist gültig.");
        }
        assertThat(runs).hasValue(2);

        service.onRestored(instance);
        report(mvc, null);
        report(mvc, "en");
        assertThat(runs).hasValue(4);
    }

    @Test
    void everyCertificateProblemHasItsHintInBothLanguages() {
        record Case(String message, N8nTlsCheck.CertificateProblem problem, String german, String english) {
        }
        String renew = "Zertifikat erneuern.";
        String host = "Zertifikat für den in der Basis-URL verwendeten Hostnamen ausstellen.";
        String ca = "Zertifikat einer öffentlichen CA verwenden (z. B. Let's Encrypt) oder die Zwischenzertifikate mit ausliefern.";
        String hostEn = "Issue the certificate for the host name used in the base URL.";
        String caEn = "Use a certificate from a public CA (e.g. Let's Encrypt) or serve the intermediate certificates as well.";
        List<Case> cases = List.of(
                new Case("NotAfter: Mon Jan 01", N8nTlsCheck.CertificateProblem.EXPIRED, renew, "Renew the certificate."),
                new Case("certificate expired", N8nTlsCheck.CertificateProblem.EXPIRED, renew, "Renew the certificate."),
                new Case("No subject alternative names present", N8nTlsCheck.CertificateProblem.HOSTNAME_MISMATCH, host, hostEn),
                new Case("No name matching n8n found", N8nTlsCheck.CertificateProblem.HOSTNAME_MISMATCH, host, hostEn),
                new Case("PKIX path building failed", N8nTlsCheck.CertificateProblem.UNTRUSTED, ca, caEn),
                new Case("unable to find valid certification path", N8nTlsCheck.CertificateProblem.UNTRUSTED, ca, caEn),
                new Case("handshake_failure", N8nTlsCheck.CertificateProblem.OTHER,
                        "Zertifikat und TLS-Konfiguration des Reverse-Proxys prüfen.",
                        "Check the certificate and the TLS configuration of the reverse proxy."));
        N8nTlsCheck check = new N8nTlsCheck(policy, 14);
        EnumSet<N8nTlsCheck.CertificateProblem> covered = EnumSet.noneOf(N8nTlsCheck.CertificateProblem.class);

        for (Case c : cases) {
            covered.add(c.problem());
            assertThat(N8nTlsCheck.CertificateProblem.of(c.message())).isEqualTo(c.problem());
            DiagnosticResult german = check.invalidCertificate(Locale.GERMAN, new LinkedHashMap<>(), c.message());
            DiagnosticResult english = check.invalidCertificate(Locale.ENGLISH, new LinkedHashMap<>(), c.message());
            assertThat(german.hint()).isEqualTo(c.german());
            assertThat(english.hint()).isEqualTo(c.english());
            assertThat(german.summary()).startsWith("Das Zertifikat ist ungültig: ");
            assertThat(english.summary()).startsWith("The certificate is invalid: ");
        }
        assertThat(covered).isEqualTo(EnumSet.allOf(N8nTlsCheck.CertificateProblem.class));
        assertThat(check.invalidCertificate(Locale.GERMAN, new LinkedHashMap<>(), "certificate expired").summary())
                .isEqualTo("Das Zertifikat ist ungültig: abgelaufen");
    }
}
