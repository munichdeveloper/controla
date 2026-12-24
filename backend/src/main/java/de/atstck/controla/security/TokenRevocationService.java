package de.atstck.controla.security;

import de.atstck.controla.user.RevokedToken;
import de.atstck.controla.user.RevokedTokenRepository;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;

/** Ends single sessions on logout; {@link SessionVersionService} ends all sessions of an account. */
@Service
public class TokenRevocationService {
    private final RevokedTokenRepository revokedTokens;
    private final JwtUtil jwtUtil;

    public TokenRevocationService(RevokedTokenRepository revokedTokens, JwtUtil jwtUtil) {
        this.revokedTokens = revokedTokens;
        this.jwtUtil = jwtUtil;
    }

    /** Revokes the Bearer token and the session cookie token: logout drops both from the client. */
    public void revokeSessionTokens(HttpServletRequest request) {
        String bearer = JwtAuthenticationFilter.bearerToken(request);
        if (bearer != null) revoke(bearer);
        String cookie = JwtAuthenticationFilter.cookieToken(request);
        if (cookie != null) revoke(cookie);
    }

    /** Ignores tokens that are not validly signed or already expired: they are rejected anyway. */
    public void revoke(String token) {
        Instant expiresAt;
        try {
            expiresAt = jwtUtil.extractExpiration(token).toInstant();
        } catch (JwtException | IllegalArgumentException e) {
            return;
        }
        try {
            revokedTokens.save(new RevokedToken(hash(token), expiresAt));
        } catch (DataIntegrityViolationException e) {
            // A concurrent logout of the same token stored it first.
            if (!isRevoked(token)) throw e;
        }
    }

    public boolean isRevoked(String token) {
        return revokedTokens.existsById(hash(token));
    }

    @Scheduled(fixedDelay = 3_600_000)
    public void removeExpired() {
        revokedTokens.deleteExpired(Instant.now());
    }

    /**
     * Hashes only the signed part (header and payload) without whitespace: the signature can be re-encoded
     * and whitespace inserted without invalidating the token, which must not evade the revocation.
     */
    private static String hash(String token) {
        String compact = token.replaceAll("\\s", "");
        String signedPart = compact.substring(0, compact.lastIndexOf('.') + 1);
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(signedPart.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
