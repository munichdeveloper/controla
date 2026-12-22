package de.atstck.controla.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;

/** Separate server key, random IV and authenticated encryption bound to the user ID. */
@Component
public class TotpSecretCipher {
    private final SecretKey key;
    private final SecureRandom random = new SecureRandom();

    public TotpSecretCipher(@Value("${controla.auth.totp-encryption-key:}") String configuredKey) {
        if (configuredKey.isBlank()) {
            key = null;
        } else {
            byte[] bytes;
            try {
                bytes = Base64.getDecoder().decode(configuredKey);
            } catch (IllegalArgumentException e) {
                throw new IllegalArgumentException("controla.auth.totp-encryption-key must be Base64-encoded 32 bytes");
            }
            if (bytes.length != 32) {
                throw new IllegalArgumentException("controla.auth.totp-encryption-key must be Base64-encoded 32 bytes");
            }
            key = new SecretKeySpec(bytes, "AES");
        }
    }

    public String encrypt(Long userId, String secret) {
        requireKey();
        byte[] iv = new byte[12];
        random.nextBytes(iv);
        try {
            Cipher cipher = cipher(Cipher.ENCRYPT_MODE, userId, iv);
            byte[] encrypted = cipher.doFinal(secret.getBytes(StandardCharsets.US_ASCII));
            return "v1:" + Base64.getEncoder().encodeToString(
                    ByteBuffer.allocate(iv.length + encrypted.length).put(iv).put(encrypted).array());
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Cannot encrypt TOTP secret", e);
        }
    }

    public String decrypt(Long userId, String encrypted) {
        requireKey();
        try {
            if (encrypted == null || !encrypted.startsWith("v1:")) throw new IllegalArgumentException();
            byte[] bytes = Base64.getDecoder().decode(encrypted.substring(3));
            if (bytes.length < 29) throw new IllegalArgumentException();
            byte[] iv = new byte[12];
            System.arraycopy(bytes, 0, iv, 0, iv.length);
            return new String(cipher(Cipher.DECRYPT_MODE, userId, iv)
                    .doFinal(bytes, iv.length, bytes.length - iv.length), StandardCharsets.US_ASCII);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalStateException("Cannot decrypt TOTP secret", e);
        }
    }

    private Cipher cipher(int mode, Long userId, byte[] iv) throws GeneralSecurityException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(mode, key, new GCMParameterSpec(128, iv));
        cipher.updateAAD(("controla:totp:" + userId).getBytes(StandardCharsets.UTF_8));
        return cipher;
    }

    private void requireKey() {
        if (key == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "Two-factor authentication encryption key is not configured");
    }
}
