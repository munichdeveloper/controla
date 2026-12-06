package de.atstck.controla.auth;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class ClientIpResolver {
    private final boolean trustForwardedFor;

    public ClientIpResolver(
            @Value("${controla.auth.trust-forwarded-for:false}") boolean trustForwardedFor,
            @Value("${server.forward-headers-strategy:none}") String forwardHeadersStrategy) {
        this.trustForwardedFor = trustForwardedFor || "framework".equalsIgnoreCase(forwardHeadersStrategy)
                || "native".equalsIgnoreCase(forwardHeadersStrategy);
    }

    public String resolve(HttpServletRequest request) {
        if (request == null) return "unknown";
        // Framework/native forwarding may already have rewritten remoteAddr and removed this header.
        if (trustForwardedFor) {
            String forwardedFor = request.getHeader("X-Forwarded-For");
            if (forwardedFor != null) {
                String first = forwardedFor.split(",", -1)[0].trim();
                if (!first.isEmpty()) return first;
            }
        }
        return request.getRemoteAddr();
    }
}
