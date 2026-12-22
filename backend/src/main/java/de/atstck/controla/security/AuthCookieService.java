package de.atstck.controla.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * Builds the HttpOnly session cookie that carries the login JWT.
 */
@Component
public class AuthCookieService {

    /** Name of the session cookie; also read by {@link JwtAuthenticationFilter}. */
    public static final String COOKIE_NAME = "controla_session";

    /**
     * Login request header a client sends to receive the session cookie. Clients that keep the token
     * themselves (Authorization header) never send it, so they never hold a cookie they cannot clear
     * via logout or protect with a CSRF header.
     */
    public static final String OPT_IN_HEADER = "X-Controla-Session-Cookie";

    private final boolean secure;
    private final long expirationMillis;

    public AuthCookieService(
            @Value("${controla.auth.cookie.secure:true}") boolean secure,
            @Value("${jwt.expiration:86400000}") long expirationMillis) {
        this.secure = secure;
        this.expirationMillis = expirationMillis;
    }

    /** True if the login request asks for the session cookie ({@value #OPT_IN_HEADER}: true). */
    public static boolean requested(String optInHeaderValue) {
        return optInHeaderValue != null && "true".equalsIgnoreCase(optInHeaderValue.trim());
    }

    public ResponseCookie sessionCookie(String jwt) {
        return base(jwt).maxAge(Duration.ofMillis(expirationMillis)).build();
    }

    public ResponseCookie clearingCookie() {
        return base("").maxAge(Duration.ZERO).build();
    }

    private ResponseCookie.ResponseCookieBuilder base(String value) {
        return ResponseCookie.from(COOKIE_NAME, value)
                .httpOnly(true)
                .secure(secure)
                .path("/")
                .sameSite("Lax");
    }
}
