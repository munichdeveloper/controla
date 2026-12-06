package de.atstck.controla.auth;

import de.atstck.controla.dto.LoginRequestDto;
import de.atstck.controla.dto.PasswordResetRequestDto;
import de.atstck.controla.passwordreset.PasswordResetService;
import de.atstck.controla.security.AuthCookieService;
import de.atstck.controla.security.CryptoService;
import de.atstck.controla.security.CustomUserDetailsService;
import de.atstck.controla.security.JwtUtil;
import de.atstck.controla.security.UserKeyCache;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.InternalAuthenticationServiceException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AuthControllerRateLimitTest {
    private static final String IP = "192.0.2.1";
    private static final String OTHER_IP = "192.0.2.2";
    private static final String PASSWORD = "not-a-real-password";
    private AuthenticationManager authenticationManager;
    private PasswordResetService passwordResetService;
    private JwtUtil jwt;
    private CryptoService cryptoService;
    private UserKeyCache userKeyCache;
    private AuthController controller;
    private MockMvc mvc;
    private MutableClock clock;

    @BeforeEach
    void setUp() {
        setUp("none");
    }

    private void setUp(String forwardingStrategy) {
        setUp(new ClientIpResolver(false, forwardingStrategy));
    }

    private void setUp(ClientIpResolver clientIpResolver) {
        clock = new MutableClock();
        authenticationManager = mock(AuthenticationManager.class);
        passwordResetService = mock(PasswordResetService.class);
        CustomUserDetailsService users = mock(CustomUserDetailsService.class);
        UserDetails details = mock(UserDetails.class);
        when(users.loadUserByUsername("alice")).thenReturn(details);
        jwt = mock(JwtUtil.class);
        when(jwt.generateToken(details)).thenReturn("test-token");
        UserRepository repository = mock(UserRepository.class);
        User alice = new User();
        alice.setUsername("alice");
        alice.setEmail("alice@example.test");
        alice.setRole("USER");
        when(repository.findByUsername("alice")).thenReturn(Optional.of(alice));
        cryptoService = mock(CryptoService.class);
        userKeyCache = mock(UserKeyCache.class);
        controller = new AuthController(authenticationManager, users, jwt, repository,
                mock(PasswordEncoder.class), cryptoService, userKeyCache, passwordResetService,
                new AuthCookieService(false, 3600000), new AuthRateLimiter(new AuthRateLimitProperties(), clock),
                clientIpResolver);
        mvc = MockMvcBuilders.standaloneSetup(controller).build();
        failAuthentication();
    }

    @AfterEach
    void clearRequestContext() {
        RequestContextHolder.resetRequestAttributes();
    }

    @ParameterizedTest
    @ValueSource(strings = {"alice", "missing-user"})
    void simultaneousLoginsReserveCapacityBeforeCheckingPasswords(String username) throws Exception {
        CountDownLatch authenticating = new CountDownLatch(5);
        CountDownLatch finishAuthentication = new CountDownLatch(1);
        doAnswer(invocation -> {
            UsernamePasswordAuthenticationToken authentication = invocation.getArgument(0);
            if (PASSWORD.equals(authentication.getCredentials())) {
                return new UsernamePasswordAuthenticationToken(username, PASSWORD);
            }
            authenticating.countDown();
            if (!finishAuthentication.await(10, TimeUnit.SECONDS)) {
                throw new IllegalStateException("Test authentication was not released");
            }
            if (username.equals("missing-user")) throw new UsernameNotFoundException("Unknown user");
            throw new BadCredentialsException("Invalid credentials");
        }).when(authenticationManager).authenticate(any());
        var executor = Executors.newFixedThreadPool(5);
        try {
            List<Future<Integer>> responses = new ArrayList<>();
            for (int i = 0; i < 5; i++) {
                responses.add(executor.submit(() -> login(username, IP, "wrong-password")
                        .andReturn().getResponse().getStatus()));
            }
            assertThat(authenticating.await(10, TimeUnit.SECONDS)).isTrue();
            // Even a correct password on another IP cannot bypass pending username attempts.
            login(username, OTHER_IP).andExpect(status().isTooManyRequests())
                    .andExpect(header().string("Retry-After", "1"))
                    .andExpect(header().doesNotExist("Set-Cookie"));
            verify(authenticationManager, times(5)).authenticate(any());
            verifyNoInteractions(jwt, cryptoService, userKeyCache);
            finishAuthentication.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> response : responses) statuses.add(response.get(10, TimeUnit.SECONDS));
            assertThat(statuses).containsExactlyInAnyOrder(401, 401, 401, 401, 429);
            login(username, OTHER_IP).andExpect(status().isTooManyRequests())
                    .andExpect(header().string("Retry-After", "900"));
            verifyNoInteractions(jwt, cryptoService, userKeyCache);
        } finally {
            finishAuthentication.countDown();
            executor.shutdownNow();
        }
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void infrastructureErrorsReleaseReservationsWithoutLockingTheUserOrIp(boolean wrappedByProvider) throws Exception {
        RuntimeException failure = new IllegalStateException("Test authentication unavailable");
        if (wrappedByProvider) {
            failure = new InternalAuthenticationServiceException("Test user store unavailable", failure);
        }
        doThrow(failure)
                .when(authenticationManager).authenticate(any());
        for (int i = 0; i < 25; i++) login("alice", IP).andExpect(status().isInternalServerError());
        allowAuthentication();
        login("alice", IP).andExpect(status().isOk());
    }

    @ParameterizedTest
    @ValueSource(strings = {"alice", "missing-user"})
    void fifthFailureLocksKnownAndUnknownUsersIdenticallyEvenForCorrectPasswords(String username) throws Exception {
        if (username.equals("missing-user")) {
            doThrow(new UsernameNotFoundException("Unknown user")).when(authenticationManager).authenticate(any());
        }
        for (int i = 0; i < 4; i++) {
            login(username, IP).andExpect(status().isUnauthorized())
                    .andExpect(content().string("Ungültige Anmeldedaten"));
        }
        login(username, IP).andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "900"))
                .andExpect(header().doesNotExist("Set-Cookie"))
                .andExpect(content().string("Zu viele Versuche. Bitte später erneut versuchen."));

        allowAuthentication();
        login(username, OTHER_IP).andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "900"))
                .andExpect(content().string("Zu viele Versuche. Bitte später erneut versuchen."));
        verify(authenticationManager, times(5)).authenticate(any());
    }

    @Test
    void lockExpiresFifteenMinutesAfterThresholdAndBlockedAttemptsDoNotExtendIt() throws Exception {
        for (int i = 0; i < 4; i++) login("alice", IP).andExpect(status().isUnauthorized());
        clock.advance(Duration.ofMinutes(10));
        login("alice", IP).andExpect(status().isTooManyRequests());
        allowAuthentication();

        clock.advance(Duration.ofMinutes(15).minusMillis(500));
        login("alice", IP).andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "1"));
        clock.advance(Duration.ofMillis(500));
        login("alice", IP).andExpect(status().isOk()).andExpect(jsonPath("$.username").value("alice"));
    }

    @Test
    void successfulLoginResetsUsernameFailuresAcrossIps() throws Exception {
        for (int i = 0; i < 4; i++) login("alice", IP).andExpect(status().isUnauthorized());
        allowAuthentication();
        login("alice", OTHER_IP).andExpect(status().isOk());
        failAuthentication();
        for (int i = 0; i < 4; i++) login("alice", IP).andExpect(status().isUnauthorized());
        login("alice", IP).andExpect(status().isTooManyRequests());
    }

    @Test
    void twentiethIpFailureLocksOtherUsernamesAndSuccessDoesNotResetIpFailures() throws Exception {
        for (int i = 0; i < 19; i++) login("user-" + i, IP).andExpect(status().isUnauthorized());
        allowAuthentication();
        login("alice", IP).andExpect(status().isOk());
        failAuthentication();
        login("last-user", IP).andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "900"));
        allowAuthentication();
        login("alice", IP).andExpect(status().isTooManyRequests());
        login("alice", OTHER_IP).andExpect(status().isOk());
        clock.advance(Duration.ofMinutes(15));
        login("alice", IP).andExpect(status().isOk());
    }

    @ParameterizedTest
    @ValueSource(strings = {"alice@example.test", "missing@example.test"})
    void resetAllowsOnlyThreeRequestsPerEmailAcrossIpsAndThenRecovers(String email) throws Exception {
        for (int i = 0; i < 3; i++) reset(email, IP).andExpect(status().isOk());
        reset(email, OTHER_IP).andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "3600"));
        verify(passwordResetService, times(3)).requestPasswordReset(email);

        clock.advance(Duration.ofMinutes(59));
        reset(email, OTHER_IP).andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "60"));
        clock.advance(Duration.ofMinutes(1));
        reset(email, OTHER_IP).andExpect(status().isOk());
        verify(passwordResetService, times(4)).requestPasswordReset(email);
    }

    @Test
    void resetAllowsOnlyTenRequestsPerIpAcrossEmails() throws Exception {
        for (int i = 0; i < 10; i++) reset("user-" + i + "@example.test", IP).andExpect(status().isOk());
        reset("new@example.test", IP).andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "3600"));
        verify(passwordResetService, times(10)).requestPasswordReset(any());
        reset("new@example.test", OTHER_IP).andExpect(status().isOk());
        clock.advance(Duration.ofHours(1));
        reset("new@example.test", IP).andExpect(status().isOk());
    }

    @ParameterizedTest
    @ValueSource(strings = {"none", "native", "framework"})
    void spoofedForwardedHeaderCannotBypassIpLimit(String forwardingStrategy) throws Exception {
        setUp(forwardingStrategy);
        for (int i = 0; i < 20; i++) {
            mvc.perform(post("/api/auth/login").with(request -> { request.setRemoteAddr(IP); return request; })
                            .header("X-Forwarded-For", "198.51.100." + i)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"username\":\"user-" + i + "\",\"password\":\"" + PASSWORD + "\"}"))
                    .andExpect(status().is(i == 19 ? 429 : 401));
        }
        allowAuthentication();
        login("alice", IP).andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "900"));
        login("alice", OTHER_IP).andExpect(status().isOk());
    }

    @Test
    void verifiedProxyAddressesHaveIndependentLoginAndResetQuotas() throws Exception {
        setUp(new ClientIpResolver(true, "none", 1));
        for (int i = 0; i < 20; i++) {
            proxiedPost("login", "{\"username\":\"user-" + i + "\",\"password\":\"" + PASSWORD + "\"}", IP)
                    .andExpect(status().is(i == 19 ? 429 : 401));
        }
        allowAuthentication();
        String login = "{\"username\":\"alice\",\"password\":\"" + PASSWORD + "\"}";
        // An arbitrary prefix never changes the verified rightmost client IP.
        proxiedPost("login", login, "203.0.113.9, " + IP).andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "900"));
        proxiedPost("login", login, OTHER_IP).andExpect(status().isOk());

        for (int i = 0; i < 10; i++) {
            proxiedPost("request-password-reset", "{\"email\":\"user-" + i + "@example.test\"}", IP)
                    .andExpect(status().isOk());
        }
        String reset = "{\"email\":\"another@example.test\"}";
        proxiedPost("request-password-reset", reset, "203.0.113.8, " + IP)
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "3600"));
        proxiedPost("request-password-reset", reset, OTHER_IP).andExpect(status().isOk());
    }

    private ResultActions proxiedPost(String endpoint, String json, String forwardedFor) throws Exception {
        return mvc.perform(post("/api/auth/" + endpoint)
                .with(request -> { request.setRemoteAddr("127.0.0.1"); return request; })
                .header("X-Forwarded-For", forwardedFor)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    @Test
    void legacyLoginOverloadUsesCurrentRequestForIpQuota() {
        useRequestIp(IP);
        for (int i = 0; i < 20; i++) {
            assertThat(controller.login(new LoginRequestDto("user-" + i, PASSWORD), null)
                    .getStatusCode().value()).isEqualTo(i == 19 ? 429 : 401);
        }
        allowAuthentication();
        assertThat(controller.login(new LoginRequestDto("alice", PASSWORD), null)
                .getStatusCode().value()).isEqualTo(429);
        useRequestIp(OTHER_IP);
        assertThat(controller.login(new LoginRequestDto("alice", PASSWORD), null)
                .getStatusCode().value()).isEqualTo(200);
    }

    @Test
    void legacyResetOverloadUsesCurrentRequestForIpQuota() {
        useRequestIp(IP);
        for (int i = 0; i < 10; i++) {
            assertThat(controller.requestPasswordReset(new PasswordResetRequestDto("user-" + i + "@example.test"))
                    .getStatusCode().value()).isEqualTo(200);
        }
        PasswordResetRequestDto request = new PasswordResetRequestDto("new@example.test");
        assertThat(controller.requestPasswordReset(request).getStatusCode().value()).isEqualTo(429);
        useRequestIp(OTHER_IP);
        assertThat(controller.requestPasswordReset(request).getStatusCode().value()).isEqualTo(200);
    }

    private void useRequestIp(String ip) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr(ip);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
    }

    private void failAuthentication() {
        doThrow(new BadCredentialsException("Invalid credentials")).when(authenticationManager).authenticate(any());
    }

    private void allowAuthentication() {
        doReturn(new UsernamePasswordAuthenticationToken("alice", PASSWORD)).when(authenticationManager).authenticate(any());
    }

    private ResultActions login(String username, String ip) throws Exception {
        return login(username, ip, PASSWORD);
    }

    private ResultActions login(String username, String ip, String password) throws Exception {
        return mvc.perform(post("/api/auth/login").with(request -> { request.setRemoteAddr(ip); return request; })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"" + username + "\",\"password\":\"" + password + "\"}"));
    }

    private ResultActions reset(String email, String ip) throws Exception {
        return mvc.perform(post("/api/auth/request-password-reset").with(request -> { request.setRemoteAddr(ip); return request; })
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + email + "\"}"));
    }
}
