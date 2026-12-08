package de.atstck.controla.auth;

import de.atstck.controla.dto.LoginRequestDto;
import de.atstck.controla.passwordreset.PasswordResetService;
import de.atstck.controla.security.*;
import de.atstck.controla.testing.MutableClock;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.InternalAuthenticationServiceException;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AuthThrottlingTest {
    private final MutableClock clock = new MutableClock(Instant.EPOCH);
    private final AuthenticationManager manager = mock(AuthenticationManager.class);
    private final UserRepository users = mock(UserRepository.class);
    private final PasswordResetService resets = mock(PasswordResetService.class);
    private AuthController controller;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        User alice = new User("alice", "not-a-real-password", "alice@example.test");
        when(users.findByUsername("alice")).thenReturn(Optional.of(alice));
        when(manager.authenticate(any())).thenAnswer(inv -> {
            var credentials = (org.springframework.security.core.Authentication) inv.getArgument(0);
            if (!"alice".equals(credentials.getName())) throw new UsernameNotFoundException("Unknown user");
            if (!"not-a-real-password".equals(credentials.getCredentials())) throw new BadCredentialsException("Invalid password");
            return credentials;
        });
        CustomUserDetailsService details = mock(CustomUserDetailsService.class);
        when(details.loadUserByUsername("alice")).thenReturn(
                org.springframework.security.core.userdetails.User.withUsername("alice")
                        .password("not-a-real-password").roles("USER").build());
        controller = new AuthController(manager, details, mock(JwtUtil.class), users,
                mock(PasswordEncoder.class), mock(CryptoService.class), mock(UserKeyCache.class), resets,
                mock(AuthCookieService.class), null, new AuthRateLimiter(clock));
        mvc = MockMvcBuilders.standaloneSetup(controller).build();
    }

    private MockHttpServletRequestBuilder login(String username, String password, String ip) {
        return post("/api/auth/login").with(request -> { request.setRemoteAddr(ip); return request; })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"" + username + "\",\"password\":\"" + password + "\"}");
    }

    private MockHttpServletRequestBuilder reset(String email, String ip) {
        return post("/api/auth/request-password-reset").with(request -> { request.setRemoteAddr(ip); return request; })
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + email + "\"}");
    }

    @ParameterizedTest
    @ValueSource(strings = {"alice", "unknown-user"})
    void fifthFailureLocksKnownAndUnknownUsersAndLockExpires(String username) throws Exception {
        for (int i = 0; i < 4; i++) mvc.perform(login(username, "wrong-test-password", "192.0.2.1"))
                .andExpect(status().isUnauthorized());
        mvc.perform(login(username, "wrong-test-password", "192.0.2.1"))
                .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "900"));
        mvc.perform(login(username, "not-a-real-password", "192.0.2.2"))
                .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "900"));
        verify(manager, times(5)).authenticate(any());
        clock.advance(Duration.ofMinutes(14).plusSeconds(59));
        mvc.perform(login(username, "not-a-real-password", "192.0.2.2"))
                .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "1"));
        clock.advance(Duration.ofSeconds(1));
        mvc.perform(login(username, "not-a-real-password", "192.0.2.2"))
                .andExpect(username.equals("alice") ? status().isOk() : status().isUnauthorized());
    }

    @Test
    void successfulLoginResetsUsernameFailures() throws Exception {
        for (int i = 0; i < 4; i++) mvc.perform(login("alice", "wrong-test-password", "192.0.2.1"))
                .andExpect(status().isUnauthorized());
        mvc.perform(login("alice", "not-a-real-password", "192.0.2.1")).andExpect(status().isOk());
        for (int i = 0; i < 4; i++) mvc.perform(login("alice", "wrong-test-password", "192.0.2.1"))
                .andExpect(status().isUnauthorized());
        mvc.perform(login("alice", "wrong-test-password", "192.0.2.1"))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void twentiethIpFailureLocksOtherNamesAndIgnoresUntrustedForwarding() throws Exception {
        for (int i = 0; i < 20; i++) mvc.perform(login("unknown-" + i, "wrong-test-password", "192.0.2.1")
                        .header("X-Forwarded-For", "198.51.100." + (i + 1)))
                .andExpect(i == 19 ? status().isTooManyRequests() : status().isUnauthorized());
        mvc.perform(login("alice", "not-a-real-password", "192.0.2.1"))
                .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "900"));
        mvc.perform(login("alice", "not-a-real-password", "192.0.2.2")).andExpect(status().isOk());
        clock.advance(Duration.ofMinutes(15));
        mvc.perform(login("alice", "not-a-real-password", "192.0.2.1")).andExpect(status().isOk());
    }

    @Test
    void authenticationInfrastructureErrorsDoNotConsumeFailureBudget() throws Exception {
        doThrow(new InternalAuthenticationServiceException("Test service unavailable"))
                .when(manager).authenticate(any());
        for (int i = 0; i < 6; i++) mvc.perform(login("alice", "not-a-real-password", "192.0.2.1"))
                .andExpect(status().isInternalServerError());
        verify(manager, times(6)).authenticate(any());
    }

    @Test
    void resetLimitsEmailAcrossIpsWithoutSendingMoreMailAndExpires() throws Exception {
        for (int i = 0; i < 3; i++) mvc.perform(reset("alice@example.test", "192.0.2." + (i + 1)))
                .andExpect(status().isOk());
        mvc.perform(reset("ALICE@example.test", "192.0.2.4"))
                .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "3600"));
        verify(resets, times(3)).requestPasswordReset(anyString());
        clock.advance(Duration.ofHours(1));
        mvc.perform(reset("alice@example.test", "192.0.2.1")).andExpect(status().isOk());
    }

    @Test
    void resetLimitsIpAcrossEmailAddressesSeparatelyFromLogin() throws Exception {
        for (int i = 0; i < 10; i++) mvc.perform(reset("unknown-" + i + "@example.test", "192.0.2.1"))
                .andExpect(status().isOk());
        mvc.perform(reset("alice@example.test", "192.0.2.1"))
                .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "3600"));
        verify(resets, times(10)).requestPasswordReset(anyString());
        mvc.perform(login("alice", "not-a-real-password", "192.0.2.1")).andExpect(status().isOk());
        mvc.perform(reset("alice@example.test", "192.0.2.2")).andExpect(status().isOk());
    }

    @Test
    void legacyControllerEntryPointUsesCurrentRequestIp() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("192.0.2.1");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        try {
            LoginRequestDto body = new LoginRequestDto();
            body.setPassword("wrong-test-password");
            for (int i = 0; i < 19; i++) {
                body.setUsername("unknown-" + i);
                assertThat(controller.login(body, null).getStatusCode().value()).isEqualTo(401);
            }
            body.setUsername("unknown-19");
            assertThatThrownBy(() -> controller.login(body, null))
                    .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
                            e -> assertThat(e.getStatusCode().value()).isEqualTo(429));
            body.setUsername("alice");
            body.setPassword("not-a-real-password");
            assertThatThrownBy(() -> controller.login(body, null))
                    .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
            request.setRemoteAddr("192.0.2.2");
            assertThat(controller.login(body, null).getStatusCode().value()).isEqualTo(200);
        } finally {
            RequestContextHolder.resetRequestAttributes();
        }
    }
}
