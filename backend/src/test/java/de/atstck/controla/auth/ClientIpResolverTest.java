package de.atstck.controla.auth;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ClientIpResolverTest {
    @AfterEach
    void clearRequestContext() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void ignoresUntrustedForwardedHeadersByDefaultAndWithNoneStrategy() {
        assertThat(new ClientIpResolver(false, "none").resolve(request("198.51.100.1"))).isEqualTo("192.0.2.1");
    }

    @Test
    void explicitTrustUsesLastForwardedIpByDefault() {
        assertThat(new ClientIpResolver(true, "none").resolve(request(" 198.51.100.1, 192.0.2.2")))
                .isEqualTo("192.0.2.2");
    }

    @ParameterizedTest
    @ValueSource(strings = {"framework", "native", "FRAMEWORK", "NATIVE"})
    void configuredForwardingStrategyOwnsTheProxyTrustDecision(String strategy) {
        for (boolean explicitTrust : new boolean[]{false, true}) {
            ClientIpResolver resolver = new ClientIpResolver(explicitTrust, strategy);
            // An untrusted peer: the strategy leaves both remoteAddr and the header unchanged.
            assertThat(resolver.resolve(request("198.51.100.1, 192.0.2.2"))).isEqualTo("192.0.2.1");

            // A trusted proxy chain: native processing can leave an untrusted prefix in the header.
            MockHttpServletRequest partiallyProcessed = request("198.51.100.9");
            partiallyProcessed.setRemoteAddr("198.51.100.1");
            assertThat(resolver.resolve(partiallyProcessed)).isEqualTo("198.51.100.1");

            MockHttpServletRequest fullyProcessed = request(null);
            fullyProcessed.setRemoteAddr("198.51.100.1");
            assertThat(resolver.resolve(fullyProcessed)).isEqualTo("198.51.100.1");
        }
    }

    @Test
    void missingRequestUsesTheCurrentServletRequestBeforeFallingBack() {
        ClientIpResolver resolver = new ClientIpResolver(false, "none");
        assertThat(resolver.resolve(null)).isEqualTo("unknown");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request("198.51.100.9")));
        assertThat(resolver.resolve(null)).isEqualTo("192.0.2.1");
        // An explicitly supplied request takes precedence over the thread-bound context.
        MockHttpServletRequest explicitRequest = request(null);
        explicitRequest.setRemoteAddr("192.0.2.2");
        assertThat(resolver.resolve(explicitRequest)).isEqualTo("192.0.2.2");
    }

    @Test
    void appendingProxyDoesNotLetClientChooseItsIp() {
        ClientIpResolver resolver = new ClientIpResolver(true, "none");
        assertThat(resolver.resolve(request("198.51.100.1, 192.0.2.2"))).isEqualTo("192.0.2.2");
        assertThat(resolver.resolve(request("198.51.100.9, 198.51.100.8, 192.0.2.2"))).isEqualTo("192.0.2.2");
        MockHttpServletRequest repeatedHeaders = request("198.51.100.9");
        repeatedHeaders.addHeader("X-Forwarded-For", "192.0.2.2");
        assertThat(resolver.resolve(repeatedHeaders)).isEqualTo("192.0.2.2");
    }

    @Test
    void supportsAnExplicitNumberOfTrustedForwardingHops() {
        ClientIpResolver resolver = new ClientIpResolver(true, "none", 2);
        assertThat(resolver.resolve(request("198.51.100.9, 198.51.100.1, 192.0.2.2")))
                .isEqualTo("198.51.100.1");
        assertThat(resolver.resolve(request("198.51.100.1"))).isEqualTo("192.0.2.1");
        assertThatThrownBy(() -> new ClientIpResolver(true, "none", 0))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void bindsTrustAndHopCountFromProperties() {
        new ApplicationContextRunner().withUserConfiguration(ClientIpResolver.class)
                .withPropertyValues("controla.auth.trust-forwarded-for=true",
                        "controla.auth.forwarded-for-trusted-hops=2")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context.getBean(ClientIpResolver.class)
                            .resolve(request("198.51.100.9, 198.51.100.1, 192.0.2.2")))
                            .isEqualTo("198.51.100.1");
                });
    }

    @Test
    void fallsBackToRemoteAddressWhenHeaderIsMissingOrEmpty() {
        ClientIpResolver resolver = new ClientIpResolver(true, "none");
        assertThat(resolver.resolve(request(null))).isEqualTo("192.0.2.1");
        assertThat(resolver.resolve(request(" "))).isEqualTo("192.0.2.1");
        assertThat(resolver.resolve(request("198.51.100.1, "))).isEqualTo("192.0.2.1");
    }

    private MockHttpServletRequest request(String forwardedFor) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("192.0.2.1");
        if (forwardedFor != null) request.addHeader("X-Forwarded-For", forwardedFor);
        return request;
    }
}
