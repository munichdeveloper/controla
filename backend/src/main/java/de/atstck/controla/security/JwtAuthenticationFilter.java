package de.atstck.controla.security;

import io.jsonwebtoken.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtUtil jwtUtil;
    private final CustomUserDetailsService userDetailsService;

    private final TokenRevocationService revocations;

    public JwtAuthenticationFilter(JwtUtil jwtUtil, CustomUserDetailsService userDetailsService,
                                   TokenRevocationService revocations) {
        this.jwtUtil = jwtUtil;
        this.userDetailsService = userDetailsService;
        this.revocations = revocations;
    }

    /** Token from an {@code Authorization: Bearer} header, or null. The header always wins over the cookie. */
    static String bearerToken(HttpServletRequest request) {
        String authorizationHeader = request.getHeader("Authorization");
        if (authorizationHeader != null && authorizationHeader.startsWith("Bearer ")) {
            return authorizationHeader.substring(7);
        }
        return null;
    }

    static String cookieToken(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) return null;
        for (Cookie cookie : cookies) {
            if (AuthCookieService.COOKIE_NAME.equals(cookie.getName())
                    && cookie.getValue() != null && !cookie.getValue().isBlank()) {
                return cookie.getValue();
            }
        }
        return null;
    }

    /**
     * A still validly signed token can name a user that has been deleted since. Such a request continues
     * unauthenticated, so protected endpoints answer 401 and login/logout stay reachable.
     */
    private UserDetails loadUser(String username) {
        try {
            return userDetailsService.loadUserForSession(username);
        } catch (UsernameNotFoundException e) {
            logger.debug("JWT names unknown user; continuing unauthenticated");
            return null;
        }
    }

    private boolean validSession(String jwt, UserDetails userDetails) {
        try {
            return userDetails.isEnabled() && userDetails.isAccountNonLocked()
                    && userDetails.isAccountNonExpired() && userDetails.isCredentialsNonExpired()
                    && jwtUtil.validateToken(jwt, userDetails)
                    && !revocations.isRevoked(jwt);
        } catch (JwtException | IllegalArgumentException e) {
            return false;
        }
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {

        try {
            String username = null;
            // The header wins; the session cookie is only the fallback.
            String jwt = bearerToken(request);
            if (jwt == null) {
                jwt = cookieToken(request);
            }

            if (jwt != null) {
                try {
                    username = jwtUtil.extractUsername(jwt);
                } catch (Exception e) {
                    logger.error("Error extracting username from JWT", e);
                }
            }

            if (username != null && SecurityContextHolder.getContext().getAuthentication() == null) {
                UserDetails userDetails = loadUser(username);

                if (userDetails != null && validSession(jwt, userDetails)) {
                    UsernamePasswordAuthenticationToken authenticationToken =
                            new UsernamePasswordAuthenticationToken(
                                    userDetails, null, userDetails.getAuthorities());
                    authenticationToken.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
                    SecurityContextHolder.getContext().setAuthentication(authenticationToken);

                    String tenantId = jwtUtil.extractTenantId(jwt);
                    if (tenantId != null) {
                        TenantContext.setTenantId(tenantId);
                    }
                }
            }

            chain.doFilter(request, response);
        } finally {
            TenantContext.clear();
        }
    }
}
