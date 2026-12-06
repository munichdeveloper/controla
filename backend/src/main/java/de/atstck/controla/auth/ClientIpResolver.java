package de.atstck.controla.auth;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Collections;

@Component
public class ClientIpResolver {
    private final boolean trustForwardedFor;
    private final int trustedHops;

    public ClientIpResolver(boolean trustForwardedFor, String forwardHeadersStrategy) {
        this(trustForwardedFor, forwardHeadersStrategy, 1);
    }

    @Autowired
    public ClientIpResolver(
            @Value("${controla.auth.trust-forwarded-for:false}") boolean trustForwardedFor,
            @Value("${server.forward-headers-strategy:none}") String forwardHeadersStrategy,
            @Value("${controla.auth.forwarded-for-trusted-hops:1}") int trustedHops) {
        if (trustedHops < 1) throw new IllegalArgumentException("Trusted forwarded hops must be positive");
        this.trustForwardedFor = trustForwardedFor || "framework".equalsIgnoreCase(forwardHeadersStrategy)
                || "native".equalsIgnoreCase(forwardHeadersStrategy);
        this.trustedHops = trustedHops;
    }

    public String resolve(HttpServletRequest request) {
        if (request == null) return "unknown";
        // Framework/native forwarding may already have rewritten remoteAddr and removed this header.
        if (trustForwardedFor) {
            var headers = request.getHeaders("X-Forwarded-For");
            if (headers != null && headers.hasMoreElements()) {
                String forwardedFor = String.join(",", Collections.list(headers));
                String[] addresses = forwardedFor.split(",", -1);
                // Walk from the trusted proxy toward the client. The leftmost value
                // may have been supplied by the caller to an appending proxy.
                if (addresses.length >= trustedHops) {
                    String client = addresses[addresses.length - trustedHops].trim();
                    if (!client.isEmpty()) return client;
                }
            }
        }
        return request.getRemoteAddr();
    }
}
