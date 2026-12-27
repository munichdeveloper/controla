package de.atstck.controla.alerts;

import de.atstck.controla.license.LicenseService;
import de.atstck.controla.security.AuthCookieService;
import de.atstck.controla.security.CustomUserDetailsService;
import de.atstck.controla.security.JwtAuthenticationFilter;
import de.atstck.controla.security.JwtUtil;
import de.atstck.controla.security.SecurityConfig;
import de.atstck.controla.security.TokenRevocationService;
import de.atstck.controla.user.RevokedTokenRepository;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import jakarta.servlet.Filter;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.junit.jupiter.web.SpringJUnitWebConfig;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Resend of the alert confirmation mail through the real security filter chain, with a cookie jar that
 * behaves like the browser: it applies every Set-Cookie and echoes XSRF-TOKEN as a header.
 */
@SpringJUnitWebConfig(AlertResendSecurityTest.TestConfig.class)
class AlertResendSecurityTest {
    private static final String TENANT = "tenant-123";

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        String secret = UUID.randomUUID().toString() + UUID.randomUUID();
        registry.add("jwt.secret", () -> secret);
        registry.add("jwt.expiration", () -> "3600000");
        registry.add("cors.allowed-origins", () -> "http://localhost:3000");
    }

    @Configuration
    @EnableWebMvc
    @Import({SecurityConfig.class, JwtAuthenticationFilter.class, JwtUtil.class, TokenRevocationService.class,
            AlertSettingsController.class})
    static class TestConfig {
        @Bean
        UserRepository userRepository() {
            User alice = new User();
            alice.setId(1L);
            alice.setUsername("alice");
            alice.setPassword("not-a-real-password-hash");
            alice.setEmail("alice@example.test");
            alice.setRole("USER");
            alice.setTenantId(TENANT);
            UserRepository repository = mock(UserRepository.class);
            when(repository.findByUsername("alice")).thenReturn(Optional.of(alice));
            return repository;
        }

        @Bean
        CustomUserDetailsService userDetailsService(UserRepository repository) {
            return new CustomUserDetailsService(repository);
        }

        @Bean
        RevokedTokenRepository revokedTokens() {
            return mock(RevokedTokenRepository.class);
        }

        @Bean
        AlertSettingsRepository alertSettingsRepository() {
            return mock(AlertSettingsRepository.class);
        }

        @Bean
        AlertEmailVerificationSender verificationSender() {
            return mock(AlertEmailVerificationSender.class);
        }

        @Bean
        AlertSettingsService alertSettingsService(AlertSettingsRepository repository,
                                                  AlertEmailVerificationSender sender) {
            return new AlertSettingsService(repository, mock(LicenseService.class), sender,
                    "https://app.example.test");
        }
    }

    @Autowired WebApplicationContext context;
    @Autowired JwtUtil jwt;
    @Autowired CustomUserDetailsService users;
    @Autowired AlertSettingsRepository repository;
    @Autowired AlertEmailVerificationSender sender;

    private final Map<String, Cookie> jar = new LinkedHashMap<>();
    private final AlertSettings settings = new AlertSettings();
    private MockMvc mvc;

    @BeforeEach
    void setUp() throws Exception {
        reset(repository, sender);
        settings.setTenantId(TENANT);
        settings.setEnabled(true);
        settings.setEmail("jane@example.com");
        when(repository.findByTenantId(anyString())).thenReturn(Optional.of(settings));
        when(repository.save(any())).thenAnswer(call -> call.getArgument(0));
        mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        jar.put(AuthCookieService.COOKIE_NAME,
                new Cookie(AuthCookieService.COOKIE_NAME, jwt.generateToken(users.loadUserByUsername("alice"))));
        // Page load: the first read issues the XSRF-TOKEN cookie.
        send(get("/api/alerts/settings")).andExpect(status().isOk());
    }

    private ResultActions send(MockHttpServletRequestBuilder request) throws Exception {
        ResultActions result = mvc.perform(request.cookie(jar.values().toArray(Cookie[]::new)));
        for (Cookie cookie : result.andReturn().getResponse().getCookies()) {
            if (cookie.getMaxAge() == 0) {
                jar.remove(cookie.getName());
            } else {
                jar.put(cookie.getName(), cookie);
            }
        }
        return result;
    }

    private ResultActions resend() throws Exception {
        MockHttpServletRequestBuilder request = post("/api/alerts/email/resend");
        Cookie csrf = jar.get("XSRF-TOKEN");
        if (csrf != null) {
            request.header("X-XSRF-TOKEN", csrf.getValue());
        }
        return send(request);
    }

    @Test
    void secondResendWithinAMinuteIs429() throws Exception {
        resend().andExpect(status().isNoContent());
        resend().andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.message").value(new AlertSettingsService.ResendTooFrequentException().getMessage()));
        resend().andExpect(status().isTooManyRequests());
    }

    @Test
    void secondResendAfterFailedDeliveryIs429() throws Exception {
        doThrow(new IllegalStateException("smtp down")).when(sender).send(anyString(), anyString());

        resend().andExpect(status().isBadGateway());
        resend().andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.message").value(new AlertSettingsService.ResendTooFrequentException().getMessage()));
    }

    @Test
    void resendForConfirmedAddressIs409EveryTime() throws Exception {
        settings.setEmailVerifiedAt(java.time.LocalDateTime.now());

        resend().andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Die E-Mail-Adresse ist bereits bestätigt."));
        resend().andExpect(status().isConflict());
    }
}
