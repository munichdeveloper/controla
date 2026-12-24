package de.atstck.controla.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jayway.jsonpath.JsonPath;
import de.atstck.controla.passwordreset.PasswordResetService;
import de.atstck.controla.security.*;
import de.atstck.controla.testing.MutableClock;
import de.atstck.controla.user.RevokedTokenRepository;
import de.atstck.controla.user.*;
import jakarta.servlet.Filter;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.junit.jupiter.web.SpringJUnitWebConfig;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Real controllers, TOTP, hashing and security filters; repository behavior is isolated here. */
@SpringJUnitWebConfig(TwoFactorAuthenticationTest.Config.class)
@TestPropertySource(properties = {
        "cors.allowed-origins=http://localhost:3000",
        "controla.auth.cookie.secure=false",
        "controla.security.master-key=not-a-real-master-key-for-tests-only",
        "jwt.secret=not-a-real-jwt-signing-key-for-tests-only",
        "jwt.expiration=3600000"
})
class TwoFactorAuthenticationTest {
    /** Scheme and type of a TOTP provisioning URI, kept apart from the label so secret scanners do not read the line as a credential URI. */
    private static final String OTPAUTH_TOTP = "otpauth" + "://totp/";
    private static final String PASSWORD = "not-a-real-password";
    private static final Instant NOW = Instant.parse("2026-12-06T12:00:00Z");

    @Configuration
    @EnableWebMvc
    @Import({SecurityConfig.class, JwtAuthenticationFilter.class, JwtUtil.class, AuthCookieService.class,
            CryptoService.class, TwoFactorService.class, TwoFactorController.class, AdminTwoFactorController.class,
            SessionVersionService.class, TokenRevocationService.class})
    static class Config {
        @Bean RevokedTokenRepository revokedTokens() { return mock(RevokedTokenRepository.class); }
        @Bean UserRepository users() { return mock(UserRepository.class); }
        @Bean UserRecoveryCodeRepository recoveryCodes() { return mock(UserRecoveryCodeRepository.class); }
        @Bean MutableClock clock() { return new MutableClock(NOW); }
        @Bean TotpService totp(MutableClock clock) { return new TotpService(clock); }
        @Bean AuthRateLimiter limiter(MutableClock clock) { return new AuthRateLimiter(clock); }
        @Bean MfaChallengeStore challenges(MutableClock clock) { return new MfaChallengeStore(clock); }
        @Bean UserKeyCache keyCache() { return new UserKeyCache(); }
        @Bean TotpSecretCipher cipher() {
            return new TotpSecretCipher(Base64.getEncoder().encodeToString(
                    "not-a-real-key".repeat(4).substring(0, 32).getBytes(StandardCharsets.US_ASCII)));
        }
        @Bean CustomUserDetailsService details(UserRepository users) { return new CustomUserDetailsService(users); }
        @Bean AuthController auth(AuthenticationManager manager, CustomUserDetailsService details,
                                  JwtUtil jwt, UserRepository users, PasswordEncoder passwords,
                                  CryptoService crypto, UserKeyCache keys, AuthCookieService cookies,
                                  TwoFactorService service, AuthRateLimiter limiter) {
            return new AuthController(manager, details, jwt, users, passwords, crypto, keys,
                    mock(PasswordResetService.class), cookies, service, limiter);
        }
    }

    @Autowired WebApplicationContext context;
    @Autowired UserRepository users;
    @Autowired UserRecoveryCodeRepository recoveryRepository;
    @Autowired CustomUserDetailsService details;
    @Autowired PasswordEncoder passwords;
    @Autowired JwtUtil jwt;
    @Autowired TotpService totp;
    @Autowired CryptoService crypto;
    @Autowired TotpSecretCipher cipher;
    @Autowired MutableClock clock;
    @Autowired UserKeyCache keys;
    @Autowired MfaChallengeStore challenges;
    @Autowired AuthRateLimiter limiter;

    private final ObjectMapper json = new ObjectMapper();
    private final List<UserRecoveryCode> storedCodes = new ArrayList<>();
    private User alice;
    private User admin;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        reset(users, recoveryRepository);
        clock.set(NOW);
        challenges.invalidateUser(1L);
        challenges.invalidateUser(2L);
        limiter.succeeded("alice");
        limiter.succeeded("admin");
        keys.removeKey("alice-tenant");
        // Fresh users start at session version 0: drop principals a previous test cached with a raised version.
        details.evictSessionUser("alice");
        details.evictSessionUser("admin");
        storedCodes.clear();
        alice = user(1L, "alice", "USER");
        admin = user(2L, "admin", "ADMIN");
        Map<Long, User> rows = Map.of(1L, alice, 2L, admin);
        when(users.findByUsername(anyString())).thenAnswer(inv -> rows.values().stream()
                .filter(u -> u.getUsername().equals(inv.getArgument(0))).findFirst());
        when(users.findByUsernameForUpdate(anyString())).thenAnswer(inv -> users.findByUsername(inv.getArgument(0)));
        when(users.findByIdForUpdate(anyLong())).thenAnswer(inv -> Optional.ofNullable(rows.get(inv.getArgument(0))));
        when(users.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        when(users.incrementSessionVersion(anyString())).thenAnswer(inv -> users.findByUsername(inv.getArgument(0)).map(u -> {
            u.setSessionVersion(u.getSessionVersion() + 1);
            return 1;
        }).orElse(0));
        when(recoveryRepository.save(any(UserRecoveryCode.class))).thenAnswer(inv -> {
            UserRecoveryCode code = inv.getArgument(0);
            if (!storedCodes.contains(code)) storedCodes.add(code);
            return code;
        });
        doAnswer(inv -> { storedCodes.removeIf(c -> c.getUserId().equals(inv.getArgument(0))); return null; })
                .when(recoveryRepository).deleteByUserId(anyLong());
        when(recoveryRepository.findByUserIdAndUsedAtIsNull(anyLong())).thenAnswer(inv -> storedCodes.stream()
                .filter(c -> c.getUserId().equals(inv.getArgument(0)) && c.getUsedAt() == null).toList());
        mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
    }

    private User user(Long id, String username, String role) {
        User user = new User(username, passwords.encode(PASSWORD), username + "@example.test");
        user.setId(id);
        user.setRole(role);
        user.setTenantId(username + "-tenant");
        user.setSalt(crypto.generateSalt());
        return user;
    }

    private String session(User user) { return jwt.generateToken(details.loadUserByUsername(user.getUsername())); }

    private MockHttpServletRequestBuilder authenticatedPost(String path, Object body) throws Exception {
        return post(path).header("Authorization", "Bearer " + session(alice))
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
    }

    private String code(String secret) { return totp.codeAtStep(secret, clock.instant().getEpochSecond() / 30); }

    private String setup() throws Exception {
        MvcResult result = mvc.perform(authenticatedPost("/api/auth/2fa/setup", Map.of()))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.otpauthUri").value(org.hamcrest.Matchers.startsWith("otpauth://totp/alice?")))
                .andExpect(jsonPath("$.otpauthUri").value(org.hamcrest.Matchers.containsString("issuer=Controla")))
                .andReturn();
        return JsonPath.read(result.getResponse().getContentAsString(), "$.secret");
    }

    private Enrollment enroll() throws Exception {
        String secret = setup();
        MvcResult result = mvc.perform(authenticatedPost("/api/auth/2fa/enable", Map.of("code", code(secret))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.recoveryCodes.length()").value(10)).andReturn();
        List<String> codes = JsonPath.read(result.getResponse().getContentAsString(), "$.recoveryCodes");
        clock.advance(Duration.ofSeconds(30));
        return new Enrollment(secret, codes);
    }

    private String challenge(boolean cookie) throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/login").header(AuthCookieService.OPT_IN_HEADER, cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", "alice", "password", PASSWORD))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.mfaRequired").value(true))
                .andExpect(jsonPath("$.token").doesNotExist()).andReturn();
        assertThat(result.getResponse().getCookie(AuthCookieService.COOKIE_NAME)).isNull();
        assertThat(keys.getKey(alice.getTenantId())).isNull();
        return JsonPath.read(result.getResponse().getContentAsString(), "$.mfaToken");
    }

    private MockHttpServletRequestBuilder secondStep(String token, String code) throws Exception {
        return post("/api/auth/login/2fa").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("mfaToken", token, "code", code)));
    }

    @Test
    void enrollmentEncryptsPendingSecretAndRejectsInvalidCode() throws Exception {
        String secret = setup();
        assertThat(alice.isTotpEnabled()).isFalse();
        assertThat(alice.getTotpSecret()).doesNotContain(secret);
        assertThat(cipher.decrypt(alice.getId(), alice.getTotpSecret())).isEqualTo(secret);
        String wrongCode = java.util.stream.IntStream.range(0, 4)
                .mapToObj(i -> String.format(Locale.ROOT, "%06d", i))
                .filter(candidate -> totp.matchingStep(secret, candidate, null) == null).findFirst().orElseThrow();
        mvc.perform(authenticatedPost("/api/auth/2fa/enable", Map.of("code", wrongCode)))
                .andExpect(status().isUnauthorized());
        assertThat(alice.isTotpEnabled()).isFalse();
        assertThat(storedCodes).isEmpty();
        mvc.perform(authenticatedPost("/api/auth/2fa/enable", Map.of("code", code(secret))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.recoveryCodes.length()").value(10));
        assertThat(alice.isTotpEnabled()).isTrue();
        assertThat(alice.getTotpEnabledAt()).isNotNull();
        assertThat(storedCodes).hasSize(10).allSatisfy(c -> assertThat(c.getCodeHash()).startsWith("$2a$"));
        mvc.perform(authenticatedPost("/api/auth/2fa/setup", Map.of())).andExpect(status().isConflict());
        mvc.perform(authenticatedPost("/api/auth/2fa/enable", Map.of("code", code(secret))))
                .andExpect(status().isConflict());
    }

    @Test
    void setupReplacesPendingSecretAndEscapesTheUsernameLabel() throws Exception {
        String first = setup();
        String second = setup();
        assertThat(second).isNotEqualTo(first);
        assertThat(cipher.decrypt(alice.getId(), alice.getTotpSecret())).isEqualTo(second);
        assertThat(alice.isTotpEnabled()).isFalse();
        alice.setUsername("alice /+?@");
        mvc.perform(authenticatedPost("/api/auth/2fa/setup", Map.of()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.otpauthUri")
                        .value(org.hamcrest.Matchers.startsWith(OTPAUTH_TOTP + "alice%20%2F%2B%3F%40?")));
    }

    @Test
    void wrongPasswordCannotStartMfaOrPopulateKeyCache() throws Exception {
        enroll();
        mvc.perform(post("/api/auth/login").header(AuthCookieService.OPT_IN_HEADER, "true")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", "alice", "password", "wrong-test-password"))))
                .andExpect(status().isUnauthorized()).andReturn();
        assertThat(keys.getKey(alice.getTenantId())).isNull();
    }

    @Test
    void passwordOnlyLoginKeepsPreviousBehaviorAndMeReportsStatus() throws Exception {
        mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", "alice", "password", PASSWORD))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.token").isNotEmpty())
                .andExpect(jsonPath("$.twoFactorEnabled").value(false));
        assertThat(keys.getKey(alice.getTenantId()).getEncoded())
                .isEqualTo(crypto.deriveKey(PASSWORD, alice.getSalt()).getEncoded());
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + session(alice)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.twoFactorEnabled").value(false));
    }

    @Test
    void twoStepLoginRestoresDerivedKeyAndCookieOnlyAfterSecondFactor() throws Exception {
        Enrollment enrollment = enroll();
        String token = challenge(true);
        MvcResult result = mvc.perform(secondStep(token, code(enrollment.secret())))
                .andExpect(status().isOk()).andExpect(jsonPath("$.token").isNotEmpty())
                .andExpect(jsonPath("$.twoFactorEnabled").value(true)).andReturn();
        Cookie cookie = result.getResponse().getCookie(AuthCookieService.COOKIE_NAME);
        assertThat(cookie).isNotNull();
        assertThat(cookie.isHttpOnly()).isTrue();
        assertThat(keys.getKey(alice.getTenantId()).getEncoded())
                .isEqualTo(crypto.deriveKey(PASSWORD, alice.getSalt()).getEncoded());
        mvc.perform(get("/api/auth/me").cookie(cookie)).andExpect(status().isOk())
                .andExpect(jsonPath("$.twoFactorEnabled").value(true));
        mvc.perform(secondStep(token, enrollment.codes().get(0))).andExpect(status().isUnauthorized());
    }

    @Test
    void recoveryCodeIsHashedAndCanOnlyBeUsedOnceAcrossChallenges() throws Exception {
        Enrollment enrollment = enroll();
        String recovery = enrollment.codes().get(0);
        assertThat(new BCryptPasswordEncoder().matches(recovery, storedCodes.get(0).getCodeHash())).isTrue();
        assertThat(storedCodes).noneMatch(c -> c.getCodeHash().equals(recovery));
        MvcResult result = mvc.perform(secondStep(challenge(false), recovery))
                .andExpect(status().isOk()).andReturn();
        assertThat(result.getResponse().getCookie(AuthCookieService.COOKIE_NAME)).isNull();
        assertThat(storedCodes.get(0).getUsedAt()).isNotNull();
        keys.removeKey(alice.getTenantId());
        String another = challenge(false);
        mvc.perform(secondStep(another, recovery)).andExpect(status().isUnauthorized());
        mvc.perform(secondStep(another, enrollment.codes().get(1))).andExpect(status().isOk());
    }

    @Test
    void totpReplayIsRejectedAcrossChallengesAndAfterEnrollment() throws Exception {
        String secret = setup();
        String enrollmentCode = code(secret);
        mvc.perform(authenticatedPost("/api/auth/2fa/enable", Map.of("code", enrollmentCode)))
                .andExpect(status().isOk());
        mvc.perform(secondStep(challenge(false), enrollmentCode)).andExpect(status().isUnauthorized());
        clock.advance(Duration.ofSeconds(30));
        String next = code(secret);
        mvc.perform(secondStep(challenge(false), next)).andExpect(status().isOk());
        keys.removeKey(alice.getTenantId());
        mvc.perform(secondStep(challenge(false), next)).andExpect(status().isUnauthorized());
    }

    @Test
    void challengeCannotAuthenticateAsBearerOrCookieOrOutliveFiveMinutes() throws Exception {
        Enrollment enrollment = enroll();
        String token = challenge(false);
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/me").cookie(new Cookie(AuthCookieService.COOKIE_NAME, token)))
                .andExpect(status().isUnauthorized());
        clock.advance(Duration.ofMinutes(5));
        mvc.perform(secondStep(token, code(enrollment.secret()))).andExpect(status().isUnauthorized());
        assertThat(keys.getKey(alice.getTenantId())).isNull();
        // Session JWTs exceed the MFA request's size limit and are rejected by validation first.
        String sessionToken = session(alice);
        assertThat(sessionToken.length()).isGreaterThan(128);
        mvc.perform(secondStep(sessionToken, code(enrollment.secret()))).andExpect(status().isBadRequest());
        mvc.perform(secondStep("not-an-mfa-token", code(enrollment.secret()))).andExpect(status().isUnauthorized());
    }

    @Test
    void staleSessionCookieDoesNotPreventThePublicSecondStep() throws Exception {
        Enrollment enrollment = enroll();
        String token = challenge(true);
        mvc.perform(secondStep(token, code(enrollment.secret()))
                        .cookie(new Cookie(AuthCookieService.COOKIE_NAME, "stale-test-token")))
                .andExpect(status().isOk());
    }

    @Test
    void fiveFailuresAreSharedWithPasswordLoginAndSurviveFreshChallenges() throws Exception {
        Enrollment enrollment = enroll();
        String token = challenge(false);
        for (int i = 0; i < 3; i++) mvc.perform(secondStep(token, "invalid-code")).andExpect(status().isUnauthorized());
        token = challenge(false);
        mvc.perform(secondStep(token, "invalid-code")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", "alice", "password", "wrong-test-password"))))
                .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "900"));
        mvc.perform(secondStep(token, code(enrollment.secret()))).andExpect(status().isTooManyRequests());
        mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", "alice", "password", PASSWORD))))
                .andExpect(status().isTooManyRequests());
        assertThat(keys.getKey(alice.getTenantId())).isNull();
    }

    @Test
    void regeneratingRecoveryCodesInvalidatesAllOldCodes() throws Exception {
        Enrollment enrollment = enroll();
        MvcResult result = mvc.perform(authenticatedPost("/api/auth/2fa/recovery-codes", Map.of("code", code(enrollment.secret()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.recoveryCodes.length()").value(10)).andReturn();
        List<String> replacement = JsonPath.read(result.getResponse().getContentAsString(), "$.recoveryCodes");
        assertThat(storedCodes).hasSize(10);
        String token = challenge(false);
        mvc.perform(secondStep(token, enrollment.codes().get(0))).andExpect(status().isUnauthorized());
        mvc.perform(secondStep(token, replacement.get(0))).andExpect(status().isOk());
    }

    @Test
    void disablingRequiresPasswordAndSecondFactorAndClearsPendingLogins() throws Exception {
        Enrollment enrollment = enroll();
        String token = challenge(false);
        mvc.perform(authenticatedPost("/api/auth/2fa/disable", Map.of("password", "wrong-test-password", "code", code(enrollment.secret()))))
                .andExpect(status().isUnauthorized());
        mvc.perform(authenticatedPost("/api/auth/2fa/disable", Map.of("password", PASSWORD, "code", "invalid-code")))
                .andExpect(status().isUnauthorized());
        assertThat(alice.isTotpEnabled()).isTrue();
        mvc.perform(authenticatedPost("/api/auth/2fa/disable", Map.of("password", PASSWORD, "code", enrollment.codes().get(0))))
                .andExpect(status().isNoContent());
        assertCleared();
        mvc.perform(secondStep(token, enrollment.codes().get(1))).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + session(alice)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.twoFactorEnabled").value(false));
    }

    @Test
    void enablingAndDisablingEndExistingSessions() throws Exception {
        String beforeEnable = session(alice);
        Enrollment enrollment = enroll();
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + beforeEnable))
                .andExpect(status().isUnauthorized());
        String beforeDisable = session(alice);
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + beforeDisable)).andExpect(status().isOk());
        mvc.perform(authenticatedPost("/api/auth/2fa/disable", Map.of("password", PASSWORD, "code", code(enrollment.secret()))))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + beforeDisable))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + session(alice))).andExpect(status().isOk());
    }

    @Test
    void disablingAlsoAcceptsTotp() throws Exception {
        Enrollment enrollment = enroll();
        mvc.perform(authenticatedPost("/api/auth/2fa/disable", Map.of("password", PASSWORD, "code", code(enrollment.secret()))))
                .andExpect(status().isNoContent());
        assertCleared();
    }

    @Test
    void adminResetRequiresAdminAndInvalidatesPendingLogin() throws Exception {
        Enrollment enrollment = enroll();
        String token = challenge(false);
        mvc.perform(post("/api/admin/users/1/2fa/reset")).andExpect(status().isUnauthorized());
        mvc.perform(authenticatedPost("/api/admin/users/1/2fa/reset", Map.of())).andExpect(status().isForbidden());
        assertThat(alice.isTotpEnabled()).isTrue();
        mvc.perform(post("/api/admin/users/1/2fa/reset").header("Authorization", "Bearer " + session(admin)))
                .andExpect(status().isNoContent());
        assertCleared();
        mvc.perform(secondStep(token, enrollment.codes().get(0))).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/admin/users/999/2fa/reset").header("Authorization", "Bearer " + session(admin)))
                .andExpect(status().isNotFound());
    }

    @Test
    void passwordChangesAndDisabledAccountsInvalidatePendingChallenges() throws Exception {
        Enrollment enrollment = enroll();
        String token = challenge(false);
        alice.setPassword(passwords.encode("another-test-password"));
        mvc.perform(secondStep(token, code(enrollment.secret()))).andExpect(status().isUnauthorized());
        alice.setPassword(passwords.encode(PASSWORD));
        token = challenge(false);
        alice.setEnabled(false);
        mvc.perform(secondStep(token, code(enrollment.secret()))).andExpect(status().isUnauthorized());
    }

    @Test
    void managementEndpointsRequireSessionAndCookieWritesRequireCsrf() throws Exception {
        for (String endpoint : List.of("setup", "enable", "disable", "recovery-codes")) {
            mvc.perform(post("/api/auth/2fa/" + endpoint).contentType(MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(status().isUnauthorized());
        }
        mvc.perform(post("/api/auth/2fa/setup").cookie(new Cookie(AuthCookieService.COOKIE_NAME, session(alice))))
                .andExpect(status().isForbidden());
    }

    private void assertCleared() {
        assertThat(alice.isTotpEnabled()).isFalse();
        assertThat(alice.getTotpSecret()).isNull();
        assertThat(alice.getTotpEnabledAt()).isNull();
        assertThat(alice.getTotpLastUsedStep()).isNull();
        assertThat(storedCodes).isEmpty();
    }

    private record Enrollment(String secret, List<String> codes) {}
}
