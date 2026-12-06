package de.atstck.controla.auth;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.assertj.core.api.Assertions.assertThat;

class ClientIpResolverTest {
    @Test
    void ignoresUntrustedForwardedHeadersByDefaultAndWithNoneStrategy() {
        assertThat(new ClientIpResolver(false, "none").resolve(request("198.51.100.1"))).isEqualTo("192.0.2.1");
    }

    @Test
    void explicitTrustUsesFirstForwardedIp() {
        assertThat(new ClientIpResolver(true, "none").resolve(request(" 198.51.100.1, 192.0.2.2")))
                .isEqualTo("198.51.100.1");
    }

    @ParameterizedTest
    @ValueSource(strings = {"framework", "native", "FRAMEWORK"})
    void configuredForwardingStrategyEnablesForwardedHeaders(String strategy) {
        assertThat(new ClientIpResolver(false, strategy).resolve(request("198.51.100.1, 192.0.2.2")))
                .isEqualTo("198.51.100.1");
    }

    @Test
    void fallsBackToRemoteAddressWhenHeaderIsMissingOrEmpty() {
        ClientIpResolver resolver = new ClientIpResolver(true, "none");
        assertThat(resolver.resolve(request(null))).isEqualTo("192.0.2.1");
        assertThat(resolver.resolve(request(" "))).isEqualTo("192.0.2.1");
    }

    private MockHttpServletRequest request(String forwardedFor) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("192.0.2.1");
        if (forwardedFor != null) request.addHeader("X-Forwarded-For", forwardedFor);
        return request;
    }
}
