package de.atstck.controla.auth;

import de.atstck.controla.security.SessionVersionService;

import de.atstck.controla.security.AuthRateLimiter;
import de.atstck.controla.security.TotpSecretCipher;
import de.atstck.controla.security.TotpService;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRecoveryCode;
import de.atstck.controla.user.UserRecoveryCodeRepository;
import de.atstck.controla.user.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.SecretKey;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

@Service
public class TwoFactorService {
    private final UserRepository users;
    private final UserRecoveryCodeRepository recoveryCodes;
    private final TotpService totp;
    private final TotpSecretCipher cipher;
    private final PasswordEncoder passwords;
    private final BCryptPasswordEncoder recoveryHasher = new BCryptPasswordEncoder();
    private final AuthRateLimiter limiter;
    private final MfaChallengeStore challenges;
    private final SessionVersionService sessions;
    private final SecureRandom random = new SecureRandom();

    public TwoFactorService(UserRepository users, UserRecoveryCodeRepository recoveryCodes,
                           TotpService totp, TotpSecretCipher cipher, PasswordEncoder passwords,
                           AuthRateLimiter limiter, MfaChallengeStore challenges, SessionVersionService sessions) {
        this.users = users;
        this.recoveryCodes = recoveryCodes;
        this.totp = totp;
        this.cipher = cipher;
        this.passwords = passwords;
        this.limiter = limiter;
        this.challenges = challenges;
        this.sessions = sessions;
    }

    public String beginLogin(User user, SecretKey derivedKey, boolean cookieRequested) {
        limiter.checkAllowed(user.getUsername());
        return challenges.issue(user, derivedKey, cookieRequested);
    }

    @Transactional
    public Setup setup(String username) {
        User user = lockUser(username);
        if (user.isTotpEnabled()) throw conflict("Two-factor authentication is already enabled");
        String secret = totp.generateSecret();
        user.setTotpSecret(cipher.encrypt(user.getId(), secret));
        user.setTotpEnabledAt(null);
        user.setTotpLastUsedStep(null);
        users.save(user);
        recoveryCodes.deleteByUserId(user.getId());
        challenges.invalidateUser(user.getId());
        String label = URLEncoder.encode(username, StandardCharsets.UTF_8).replace("+", "%20");
        return new Setup(secret, "otpauth://totp/" + label + "?secret=" + secret
                + "&issuer=Controla&algorithm=SHA1&digits=6&period=30");
    }

    @Transactional
    public List<String> enable(String username, String code) {
        User user = lockUser(username);
        if (user.isTotpEnabled()) throw conflict("Two-factor authentication is already enabled");
        if (user.getTotpSecret() == null) throw conflict("Set up two-factor authentication first");
        verify(user, code, false);
        user.setTotpEnabled(true);
        user.setTotpEnabledAt(now());
        users.save(user);
        challenges.invalidateUser(user.getId());
        List<String> codes = replaceRecoveryCodes(user);
        // Last: the session version update clears the persistence context (#211).
        sessions.revokeAll(user.getUsername());
        return codes;
    }

    @Transactional
    public void disable(String username, String password, String code) {
        User user = lockUser(username);
        requireEnabled(user);
        limiter.checkAllowed(username);
        if (password == null || !passwords.matches(password, user.getPassword())) {
            reject(username);
        }
        verify(user, code, true);
        clear(user);
    }

    @Transactional
    public List<String> regenerateRecoveryCodes(String username, String code) {
        User user = lockUser(username);
        requireEnabled(user);
        verify(user, code, true);
        return replaceRecoveryCodes(user);
    }

    @Transactional
    public void reset(Long userId) {
        User user = users.findByIdForUpdate(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        clear(user);
    }

    @Transactional
    public VerifiedLogin completeLogin(String token, String code) {
        MfaChallengeStore.Challenge challenge = challenges.get(token);
        User user = users.findByIdForUpdate(challenge.userId).orElseThrow(MfaChallengeStore::invalid);
        // Check again after acquiring the DB lock: a concurrent request might have consumed/reset it.
        if (challenges.get(token) != challenge || !challenge.matches(user)) {
            challenges.invalidateUser(user.getId());
            throw MfaChallengeStore.invalid();
        }
        verify(user, code, true);
        challenges.consume(token, challenge);
        return new VerifiedLogin(user, challenge.derivedKey, challenge.cookieRequested);
    }

    private void verify(User user, String code, boolean allowRecovery) {
        String username = user.getUsername();
        limiter.checkAllowed(username);
        if (code != null && code.matches("[0-9]{6}")) {
            Long step = totp.matchingStep(cipher.decrypt(user.getId(), user.getTotpSecret()),
                    code, user.getTotpLastUsedStep());
            if (step != null) {
                user.setTotpLastUsedStep(step);
                users.save(user);
                limiter.succeeded(username);
                return;
            }
        } else if (allowRecovery && code != null && code.matches("[0-9a-f]{32}")) {
            for (UserRecoveryCode recovery : recoveryCodes.findByUserIdAndUsedAtIsNull(user.getId())) {
                if (recoveryHasher.matches(code, recovery.getCodeHash())) {
                    recovery.setUsedAt(now());
                    recoveryCodes.save(recovery);
                    limiter.succeeded(username);
                    return;
                }
            }
        }
        reject(username);
    }

    private List<String> replaceRecoveryCodes(User user) {
        recoveryCodes.deleteByUserId(user.getId());
        List<String> plaintext = new ArrayList<>(10);
        for (int i = 0; i < 10; i++) {
            byte[] bytes = new byte[16];
            random.nextBytes(bytes);
            String code = HexFormat.of().formatHex(bytes);
            recoveryCodes.save(new UserRecoveryCode(user.getId(), recoveryHasher.encode(code)));
            plaintext.add(code);
        }
        return plaintext;
    }

    private User lockUser(String username) {
        User user = users.findByUsernameForUpdate(username).orElseThrow(MfaChallengeStore::invalid);
        if (!user.isEnabled()) throw MfaChallengeStore.invalid();
        return user;
    }

    private void clear(User user) {
        user.setTotpEnabled(false);
        user.setTotpEnabledAt(null);
        user.setTotpSecret(null);
        user.setTotpLastUsedStep(null);
        users.save(user);
        recoveryCodes.deleteByUserId(user.getId());
        challenges.invalidateUser(user.getId());
        // Disabling (by the user or an admin reset) ends every session (#211); last, it clears the persistence context.
        sessions.revokeAll(user.getUsername());
    }

    private void requireEnabled(User user) {
        if (!user.isTotpEnabled()) throw conflict("Two-factor authentication is not enabled");
    }

    private void reject(String username) {
        limiter.failed(username);
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid authentication code or credentials");
    }

    private ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    private LocalDateTime now() { return LocalDateTime.now(ZoneOffset.UTC); }

    public record Setup(String secret, String otpauthUri) {}
    public record VerifiedLogin(User user, SecretKey derivedKey, boolean cookieRequested) {}
}
