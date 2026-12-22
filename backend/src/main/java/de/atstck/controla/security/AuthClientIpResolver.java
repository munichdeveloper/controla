package de.atstck.controla.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Forwarded headers are only meaningful behind an ingress that overwrites client-supplied headers. */
@Component
public class AuthClientIpResolver {
    private final boolean trustForwardedFor;

    public AuthClientIpResolver(
            @Value("${controla.auth.trust-forwarded-for:false}") boolean trustForwardedFor,
            @Value("${server.forward-headers-strategy:none}") String strategy) {
        this.trustForwardedFor = trustForwardedFor
                || "framework".equalsIgnoreCase(strategy) || "native".equalsIgnoreCase(strategy);
    }

    public String resolve(HttpServletRequest request) {
        if (request == null) return "unknown";
        if (trustForwardedFor) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank()) {
                String first = forwarded.split(",", 2)[0].trim();
                // Accept only IP literals, never arbitrary names or values that would trigger DNS.
                if (first.length() <= 45 && first.matches("[0-9a-fA-F:.]+")
                        && (first.contains(":") || first.matches("[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+"))) {
                    try {
                        return java.net.InetAddress.getByName(first).getHostAddress();
                    } catch (java.net.UnknownHostException ignored) {
                        // Malformed header: use the actual peer.
                    }
                }
            }
        }
        return request.getRemoteAddr();
    }
}
