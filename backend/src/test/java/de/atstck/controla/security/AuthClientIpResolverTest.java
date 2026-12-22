package de.atstck.controla.security;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.assertj.core.api.Assertions.assertThat;

class AuthClientIpResolverTest {
    private MockHttpServletRequest request(String forwarded) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("192.0.2.10");
        if (forwarded != null) request.addHeader("X-Forwarded-For", forwarded);
        return request;
    }

    @Test
    void ignoresForwardedHeadersByDefaultAndWhenStrategyIsNone() {
        assertThat(new AuthClientIpResolver(false, "none").resolve(request("198.51.100.1")))
                .isEqualTo("192.0.2.10");
        assertThat(new AuthClientIpResolver(false, "").resolve(request("198.51.100.1")))
                .isEqualTo("192.0.2.10");
    }

    @ParameterizedTest
    @ValueSource(strings = {"framework", "native", "FRAMEWORK"})
    void enabledSpringStrategyTrustsFirstForwardedIp(String strategy) {
        assertThat(new AuthClientIpResolver(false, strategy)
                .resolve(request(" 198.51.100.1, 192.0.2.5"))).isEqualTo("198.51.100.1");
    }

    @Test
    void explicitOptInTrustsForwardingAndCanonicalizesIpv6() {
        AuthClientIpResolver resolver = new AuthClientIpResolver(true, "none");
        assertThat(resolver.resolve(request("198.51.100.1"))).isEqualTo("198.51.100.1");
        assertThat(resolver.resolve(request("2001:db8::1")))
                .isEqualTo(resolver.resolve(request("2001:0db8:0:0:0:0:0:1")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", " ", "example.test", "abcdef", "999.1.1.1", "198.51.100.1:1234", ", 198.51.100.1"})
    void malformedForwardingFallsBackToPeerWithoutDns(String forwarded) {
        assertThat(new AuthClientIpResolver(true, "none").resolve(request(forwarded))).isEqualTo("192.0.2.10");
    }

    @Test
    void missingForwardingUsesPeer() {
        assertThat(new AuthClientIpResolver(true, "framework").resolve(request(null))).isEqualTo("192.0.2.10");
    }
}
