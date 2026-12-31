package de.atstck.controla.diagnostics.checks;

import java.util.Locale;
import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.diagnostics.DiagnosticCategory;
import de.atstck.controla.diagnostics.DiagnosticCheck;
import de.atstck.controla.diagnostics.DiagnosticContext;
import de.atstck.controla.diagnostics.DiagnosticResult;
import de.atstck.controla.security.InstanceTargetPolicy;
import de.atstck.controla.security.TargetNotAllowedException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLHandshakeException;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Certificate chain, host name and expiry of HTTPS base URLs. Only a TLS
 * handshake is performed; no HTTP request and no API key are sent.
 */
@Component
public class N8nTlsCheck implements DiagnosticCheck {

    private static final int TIMEOUT_MS = 5000;

    private final InstanceTargetPolicy policy;
    private final long warnDays;
    private final Clock clock;

    @Autowired
    public N8nTlsCheck(InstanceTargetPolicy policy,
                       @Value("${controla.diagnostics.tls-warn-days:14}") long warnDays) {
        this(policy, warnDays, Clock.systemUTC());
    }

    N8nTlsCheck(InstanceTargetPolicy policy, long warnDays, Clock clock) {
        this.policy = policy;
        this.warnDays = warnDays;
        this.clock = clock;
    }

    @Override
    public String id() {
        return "n8n.tls";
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
        return ApiMessages.get(locale, "diagnostics.tls.title");
    }

    @Override
    public int order() {
        return 20;
    }

    @Override
    public boolean appliesTo(DiagnosticContext context) {
        try {
            URI uri = URI.create(context.baseUrl());
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null;
        } catch (RuntimeException e) {
            return false;
        }
    }

    @Override
    public DiagnosticResult run(DiagnosticContext context) throws Exception {
        Locale locale = context.locale();
        URI uri = URI.create(context.baseUrl());
        String host = uri.getHost();
        int port = uri.getPort() > 0 ? uri.getPort() : 443;
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("host", host);
        details.put("port", port);

        InetAddress address;
        try {
            address = policy.resolveAllowed(host)[0];
        } catch (TargetNotAllowedException e) {
            return DiagnosticResult.of(this, locale).details(details).skipped(ApiMessages.get(locale, "diagnostics.tls.notAllowed"));
        } catch (java.net.UnknownHostException e) {
            return DiagnosticResult.of(this, locale).details(details).skipped(ApiMessages.get(locale, "diagnostics.tls.unresolvable"));
        }

        String validationError = null;
        try {
            handshake(address, host, port, (SSLSocketFactory) SSLSocketFactory.getDefault(), true);
        } catch (SSLHandshakeException e) {
            validationError = e.getMessage();
        } catch (java.io.IOException e) {
            return DiagnosticResult.of(this, locale).details(details)
                    .skipped(ApiMessages.get(locale, "diagnostics.tls.noConnection", e.getMessage()));
        }

        // Read the presented certificate even if it is invalid (handshake only, nothing is sent).
        X509Certificate leaf = null;
        try {
            Certificate[] chain = handshake(address, host, port, trustAllFactory(), false);
            if (chain.length > 0 && chain[0] instanceof X509Certificate x509) {
                leaf = x509;
            }
        } catch (Exception e) {
            details.put("certificateReadError", e.getMessage());
        }

        Long daysLeft = null;
        if (leaf != null) {
            details.put("subject", leaf.getSubjectX500Principal().getName());
            details.put("issuer", leaf.getIssuerX500Principal().getName());
            details.put("notAfter", leaf.getNotAfter().toInstant().toString());
            daysLeft = Duration.between(Instant.now(clock), leaf.getNotAfter().toInstant()).toDays();
            details.put("daysLeft", daysLeft);
        }

        if (validationError != null) {
            return invalidCertificate(locale, details, validationError);
        }
        if (daysLeft != null && daysLeft < warnDays) {
            return DiagnosticResult.of(this, locale).details(details)
                    .hint(ApiMessages.get(locale, "diagnostics.tls.expiring.hint"))
                    .warn(ApiMessages.get(locale, "diagnostics.tls.expiring", daysLeft));
        }
        return DiagnosticResult.of(this, locale).details(details)
                .ok(daysLeft != null
                        ? ApiMessages.get(locale, "diagnostics.tls.validDays", daysLeft)
                        : ApiMessages.get(locale, "diagnostics.tls.valid"));
    }

    private static Certificate[] handshake(InetAddress address, String host, int port, SSLSocketFactory factory,
                                           boolean verifyHostname) throws java.io.IOException {
        try (Socket plain = new Socket()) {
            plain.connect(new InetSocketAddress(address, port), TIMEOUT_MS);
            plain.setSoTimeout(TIMEOUT_MS);
            // URI hosts keep IPv6 literals in brackets; the TLS layer expects the bare address.
            String peerHost = host.startsWith("[") && host.endsWith("]") ? host.substring(1, host.length() - 1) : host;
            try (SSLSocket socket = (SSLSocket) factory.createSocket(plain, peerHost, port, false)) {
                SSLParameters parameters = socket.getSSLParameters();
                if (!isIpLiteral(peerHost)) {
                    // SNI must not carry IP addresses; endpoint identification still checks them.
                    parameters.setServerNames(List.of(new SNIHostName(host)));
                }
                if (verifyHostname) {
                    parameters.setEndpointIdentificationAlgorithm("HTTPS");
                }
                socket.setSSLParameters(parameters);
                socket.startHandshake();
                return socket.getSession().getPeerCertificates();
            }
        }
    }

    static boolean isIpLiteral(String host) {
        return host.indexOf(':') >= 0 || host.matches("\\d{1,3}(\\.\\d{1,3}){3}");
    }

    private static SSLSocketFactory trustAllFactory() throws Exception {
        TrustManager[] trustAll = {new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String authType) {
            }

            @Override
            public void checkServerTrusted(X509Certificate[] chain, String authType) {
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                return new X509Certificate[0];
            }
        }};
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, trustAll, null);
        return context.getSocketFactory();
    }

    DiagnosticResult invalidCertificate(Locale locale, Map<String, Object> details, String validationError) {
        CertificateProblem problem = CertificateProblem.of(validationError);
        String reason = problem == CertificateProblem.OTHER
                ? validationError
                : ApiMessages.get(locale, "diagnostics.tls.reason." + problem.name());
        details.put("validationError", validationError);
        return DiagnosticResult.of(this, locale).details(details)
                .hint(ApiMessages.get(locale, "diagnostics.tls.hint." + problem.name()))
                .fail(ApiMessages.get(locale, "diagnostics.tls.invalid", reason));
    }

    /** Why a certificate was rejected, derived from the message of the handshake failure. */
    enum CertificateProblem {
        EXPIRED,
        HOSTNAME_MISMATCH,
        UNTRUSTED,
        OTHER;

        static CertificateProblem of(String message) {
            String m = message == null ? "" : message.toLowerCase(Locale.ROOT);
            if (m.contains("expired") || m.contains("notafter")) return EXPIRED;
            if (m.contains("no subject alternative") || m.contains("no name matching")) return HOSTNAME_MISMATCH;
            if (m.contains("pkix") || m.contains("unable to find valid certification path")) return UNTRUSTED;
            return OTHER;
        }
    }
}
