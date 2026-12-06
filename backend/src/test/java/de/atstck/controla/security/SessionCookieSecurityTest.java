package de.atstck.controla.security;

import com.jayway.jsonpath.JsonPath;
import de.atstck.controla.auth.AuthController;
import de.atstck.controla.auth.AuthRateLimiter;
import de.atstck.controla.auth.AuthRateLimitProperties;
import de.atstck.controla.auth.ClientIpResolver;
import de.atstck.controla.passwordreset.PasswordResetService;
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
import org.springframework.http.MediaType;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.junit.jupiter.web.SpringJUnitWebConfig;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Cookie login, CSRF and header compatibility through the real security filter chain. */
@SpringJUnitWebConfig(SessionCookieSecurityTest.TestConfig.class)
@TestPropertySource(properties = {
        "cors.allowed-origins=http://localhost:3000",
        "controla.auth.cookie.secure=false",
        "jwt.secret=" + JwtUtilTest.SECRET,
        "jwt.expiration=3600000",
})
class SessionCookieSecurityTest {
    private static final String PASSWORD = "not-a-real-password";
    private static final String LOGIN = "{\"username\":\"alice\",\"password\":\"" + PASSWORD + "\"}";

    @Configuration
    @EnableWebMvc
    @Import({SecurityConfig.class, JwtAuthenticationFilter.class, JwtUtil.class, AuthCookieService.class,
            AuthRateLimitProperties.class, AuthRateLimiter.class, ClientIpResolver.class, Probe.class})
    static class TestConfig {
        @Bean
        CustomUserDetailsService userDetailsService() {
            // Own encoder: injecting SecurityConfig's bean here would be a circular dependency.
            String hash = new BCryptPasswordEncoder().encode(PASSWORD);
            return new CustomUserDetailsService(null) {
                @Override
                public UserDetails loadUserByUsername(String username) {
                    if (!"alice".equals(username)) throw new UsernameNotFoundException(username);
                    return new CustomUserDetails("alice", hash, true, true, true, true, List.of(), "tenant-123");
                }
            };
        }

        @Bean
        UserRepository userRepository() {
            User alice = new User();
            alice.setUsername("alice");
            alice.setEmail("alice@example.test");
            alice.setRole("USER");
            UserRepository repository = mock(UserRepository.class);
            when(repository.findByUsername("alice")).thenReturn(Optional.of(alice));
            return repository;
        }

        @Bean
        AuthController authController(org.springframework.security.authentication.AuthenticationManager manager,
                                      CustomUserDetailsService users, JwtUtil jwt, UserRepository repository,
                                      PasswordEncoder encoder, AuthCookieService cookies,
                                      AuthRateLimiter rateLimiter, ClientIpResolver clientIpResolver) {
            return new AuthController(manager, users, jwt, repository, encoder, mock(CryptoService.class),
                    new UserKeyCache(), mock(PasswordResetService.class), cookies, rateLimiter, clientIpResolver);
        }
    }

    @RestController
    static class Probe {
        @GetMapping("/api/probe")
        String read() {
            return "ok";
        }

        @PostMapping("/api/probe")
        String write() {
            return "ok";
        }
    }

    @Autowired WebApplicationContext context;
    @Autowired JwtUtil jwt;
    @Autowired CustomUserDetailsService users;
    @Autowired AuthCookieService cookies;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        Filter chain = context.getBean("springSecurityFilterChain", Filter.class);
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(chain).build();
    }

    private String validToken() {
        return jwt.generateToken(users.loadUserByUsername("alice"));
    }

    private static Cookie session(String token) {
        return new Cookie(AuthCookieService.COOKIE_NAME, token);
    }

    /** Login as the cookie-capable client does it: it asks for the session cookie. */
    private MvcResult cookieLogin() throws Exception {
        return mvc.perform(post("/api/auth/login").header(AuthCookieService.OPT_IN_HEADER, "true")
                        .contentType(MediaType.APPLICATION_JSON).content(LOGIN))
                .andExpect(status().isOk())
                .andReturn();
    }

    /** The current CE frontend: keeps the body token in localStorage and sends it as Bearer header. */
    private String headerClientLogin(List<Cookie> browserJar) throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON).content(LOGIN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andReturn();
        browserJar.addAll(List.of(result.getResponse().getCookies()));
        String body = result.getResponse().getContentAsString();
        return JsonPath.read(body, "$.token");
    }

    /** Sends what the browser stored; MockMvc rejects an empty cookie list. */
    private static MockHttpServletRequestBuilder withJar(MockHttpServletRequestBuilder request, List<Cookie> jar) {
        return jar.isEmpty() ? request : request.cookie(jar.toArray(Cookie[]::new));
    }

    @Test
    void loginSetsHttpOnlySessionCookieAndKeepsTokenInBody() throws Exception {
        MvcResult result = cookieLogin();
        assertThat((String) JsonPath.read(result.getResponse().getContentAsString(), "$.token")).isNotEmpty();

        String setCookie = sessionSetCookie(result);
        assertThat(setCookie).contains("HttpOnly", "Path=/", "SameSite=Lax", "Max-Age=3600")
                .doesNotContain("Secure");
        String token = setCookie.substring(setCookie.indexOf('=') + 1, setCookie.indexOf(';'));
        assertThat(token).isNotEmpty();
    }

    @Test
    void loginWithoutOptInSetsNoSessionCookie() throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON).content(LOGIN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andReturn();
        assertThat(result.getResponse().getHeaders("Set-Cookie"))
                .noneMatch(h -> h.startsWith(AuthCookieService.COOKIE_NAME));
    }

    @Test
    void corsExposesRetryAfterToTheLoginClient() throws Exception {
        mvc.perform(post("/api/auth/login").header("Origin", "http://localhost:3000")
                        .contentType(MediaType.APPLICATION_JSON).content(LOGIN))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Expose-Headers", "Retry-After"));
    }

    @Test
    void headerClientWritesKeepWorkingWithEverythingTheBrowserStored() throws Exception {
        // Same-origin browser: it keeps every cookie the backend set and sends it back on each request,
        // while fetchApi adds the Bearer header but no X-XSRF-TOKEN.
        List<Cookie> jar = new ArrayList<>();
        String token = headerClientLogin(jar);
        MvcResult read = mvc.perform(withJar(get("/api/probe").header("Authorization", "Bearer " + token), jar))
                .andExpect(status().isOk()).andReturn();
        jar.addAll(List.of(read.getResponse().getCookies()));

        mvc.perform(withJar(post("/api/probe").header("Authorization", "Bearer " + token), jar))
                .andExpect(status().isOk());
    }

    @Test
    void bearerWriteNeedsNoCsrfTokenEvenWithSessionCookie() throws Exception {
        // The header authenticates the request, the filter ignores the cookie: nothing to forge.
        mvc.perform(post("/api/probe").header("Authorization", "Bearer " + validToken())
                        .cookie(session(validToken())))
                .andExpect(status().isOk());
        // Without a valid header the cookie is not used as a fallback either.
        mvc.perform(post("/api/probe").header("Authorization", "Bearer not-a-jwt")
                        .cookie(session(validToken())))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void headerClientLogoutLeavesBrowserUnauthenticated() throws Exception {
        // The current frontend logs out by dropping its localStorage token; no cookie may keep the session.
        List<Cookie> jar = new ArrayList<>();
        headerClientLogin(jar);
        mvc.perform(withJar(get("/api/auth/me"), jar))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void cookieClientLogoutLeavesBrowserUnauthenticated() throws Exception {
        Cookie session = cookieLogin().getResponse().getCookie(AuthCookieService.COOKIE_NAME);
        assertThat(session).isNotNull();
        mvc.perform(get("/api/auth/me").cookie(session)).andExpect(status().isOk());

        MvcResult logout = mvc.perform(post("/api/auth/logout").cookie(session))
                .andExpect(status().isNoContent()).andReturn();
        Cookie cleared = logout.getResponse().getCookie(AuthCookieService.COOKIE_NAME);
        assertThat(cleared).isNotNull();
        assertThat(cleared.getMaxAge()).isZero();

        // The browser drops a cookie answered with Max-Age=0, so the next request carries none.
        mvc.perform(get("/api/auth/me")).andExpect(status().isUnauthorized());
    }

    @Test
    void cookieOfDeletedUserIsTreatedAsNoSession() throws Exception {
        String hash = new BCryptPasswordEncoder().encode(PASSWORD);
        Cookie orphan = session(jwt.generateToken(
                new CustomUserDetails("bob", hash, true, true, true, true, List.of(), "tenant-123")));

        mvc.perform(get("/api/probe").cookie(orphan)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/me").cookie(orphan)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/probe").header("Authorization", "Bearer " + orphan.getValue()))
                .andExpect(status().isUnauthorized());

        MvcResult logout = mvc.perform(post("/api/auth/logout").cookie(orphan))
                .andExpect(status().isNoContent()).andReturn();
        assertThat(sessionSetCookie(logout)).contains("Max-Age=0");

        mvc.perform(post("/api/auth/login").cookie(orphan).contentType(MediaType.APPLICATION_JSON).content(LOGIN))
                .andExpect(status().isOk());
    }

    @Test
    void secureFlagFollowsProperty() {
        assertThat(new AuthCookieService(true, 1000).sessionCookie("t").toString()).contains("Secure");
        assertThat(new AuthCookieService(false, 1000).sessionCookie("t").toString()).doesNotContain("Secure");
    }

    @Test
    void failedLoginSetsNoCookie() throws Exception {
        mvc.perform(post("/api/auth/login").header(AuthCookieService.OPT_IN_HEADER, "true")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"alice\",\"password\":\"wrong\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(result -> assertThat(result.getResponse().getHeaders("Set-Cookie"))
                        .noneMatch(h -> h.startsWith(AuthCookieService.COOKIE_NAME)));
    }

    @Test
    void protectedEndpointAcceptsCookieAlone() throws Exception {
        mvc.perform(get("/api/probe").cookie(session(validToken()))).andExpect(status().isOk());
    }

    @Test
    void protectedEndpointWithoutCookieOrHeaderIsUnauthorized() throws Exception {
        mvc.perform(get("/api/probe")).andExpect(status().isUnauthorized());
    }

    @Test
    void protectedEndpointStillAcceptsHeaderAlone() throws Exception {
        mvc.perform(get("/api/probe").header("Authorization", "Bearer " + validToken()))
                .andExpect(status().isOk());
    }

    @Test
    void headerWinsOverCookie() throws Exception {
        mvc.perform(get("/api/probe").header("Authorization", "Bearer " + validToken())
                        .cookie(session("not-a-jwt")))
                .andExpect(status().isOk());
        mvc.perform(get("/api/probe").header("Authorization", "Bearer not-a-jwt")
                        .cookie(session(validToken())))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void meWorksWithCookieAlone() throws Exception {
        mvc.perform(get("/api/auth/me").cookie(session(validToken())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("alice"));
        mvc.perform(get("/api/auth/me")).andExpect(status().isUnauthorized());
    }

    @Test
    void expiredCookieIsUnauthorized() throws Exception {
        Object original = ReflectionTestUtils.getField(jwt, "expiration");
        ReflectionTestUtils.setField(jwt, "expiration", -60_000L);
        String expired = validToken();
        ReflectionTestUtils.setField(jwt, "expiration", original);

        mvc.perform(get("/api/probe").cookie(session(expired))).andExpect(status().isUnauthorized());
    }

    @Test
    void tamperedCookieIsUnauthorized() throws Exception {
        String token = validToken();
        String tampered = token.substring(0, token.length() - 4) + "AAAA";
        mvc.perform(get("/api/probe").cookie(session(tampered))).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/probe").cookie(session("not-a-jwt"))).andExpect(status().isUnauthorized());
    }

    @Test
    void postWithCookieNeedsCsrfHeader() throws Exception {
        Cookie session = session(validToken());
        mvc.perform(post("/api/probe").cookie(session)).andExpect(status().isForbidden());

        // A GET issues the readable XSRF-TOKEN cookie the SPA echoes back.
        MvcResult read = mvc.perform(get("/api/probe").cookie(session)).andExpect(status().isOk()).andReturn();
        Cookie xsrf = read.getResponse().getCookie("XSRF-TOKEN");
        assertThat(xsrf).isNotNull();
        assertThat(xsrf.isHttpOnly()).isFalse();

        mvc.perform(post("/api/probe").cookie(session, xsrf).header("X-XSRF-TOKEN", xsrf.getValue()))
                .andExpect(status().isOk());
        mvc.perform(post("/api/probe").cookie(session, xsrf).header("X-XSRF-TOKEN", "wrong"))
                .andExpect(status().isForbidden());
    }

    @Test
    void postWithHeaderOnlyNeedsNoCsrfToken() throws Exception {
        mvc.perform(post("/api/probe").header("Authorization", "Bearer " + validToken()))
                .andExpect(status().isOk());
    }

    @Test
    void loginResetAndLogoutWorkWithoutCsrfTokenEvenWithStaleSessionCookie() throws Exception {
        Cookie stale = session("expired-or-stale");
        mvc.perform(post("/api/auth/login").cookie(stale).contentType(MediaType.APPLICATION_JSON).content(LOGIN))
                .andExpect(status().isOk());
        mvc.perform(post("/api/auth/request-password-reset").cookie(stale)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"alice@example.test\"}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/auth/logout").cookie(stale)).andExpect(status().isNoContent());
    }

    @Test
    void logoutClearsCookieWithoutSession() throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/logout"))
                .andExpect(status().isNoContent())
                .andReturn();

        // The XSRF-TOKEN cookie may be issued in the same response, so pick the session cookie by name.
        String setCookie = sessionSetCookie(result);
        assertThat(setCookie).startsWith(AuthCookieService.COOKIE_NAME + "=;")
                .contains("Max-Age=0", "HttpOnly", "Path=/", "SameSite=Lax");
    }

    private static String sessionSetCookie(MvcResult result) {
        return result.getResponse().getHeaders("Set-Cookie").stream()
                .filter(h -> h.startsWith(AuthCookieService.COOKIE_NAME + "="))
                .findFirst()
                .orElseThrow(() -> new AssertionError("no " + AuthCookieService.COOKIE_NAME + " Set-Cookie header"));
    }

    @Test
    void corsKeepsExplicitOriginWithCredentials() throws Exception {
        mvc.perform(get("/api/probe").header("Origin", "http://localhost:3000").cookie(session(validToken())))
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:3000"))
                .andExpect(header().string("Access-Control-Allow-Credentials", "true"));
    }
}
