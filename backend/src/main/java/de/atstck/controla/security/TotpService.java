package de.atstck.controla.security;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.Locale;

/** RFC 6238: SHA-1, six digits and a 30-second period (Authenticator app defaults). */
@Component
public class TotpService {
    private static final String BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    private final SecureRandom random = new SecureRandom();
    private final Clock clock;

    @Autowired
    public TotpService() { this(Clock.systemUTC()); }

    public TotpService(Clock clock) { this.clock = clock; }

    public String generateSecret() {
        byte[] bytes = new byte[20];
        random.nextBytes(bytes);
        StringBuilder secret = new StringBuilder(32);
        int buffer = 0;
        int bits = 0;
        for (byte value : bytes) {
            buffer = (buffer << 8) | (value & 0xff);
            bits += 8;
            while (bits >= 5) {
                bits -= 5;
                secret.append(BASE32.charAt((buffer >>> bits) & 31));
            }
        }
        return secret.toString();
    }

    /** Returns the matching, unused counter, or null. Callers serialize and persist acceptance. */
    public Long matchingStep(String secret, String code, Long lastUsedStep) {
        if (code == null || !code.matches("[0-9]{6}")) return null;
        long now = clock.instant().getEpochSecond() / 30;
        for (long step = now - 1; step <= now + 1; step++) {
            if (step >= 0 && (lastUsedStep == null || step > lastUsedStep)
                    && MessageDigest.isEqual(codeAtStep(secret, step).getBytes(StandardCharsets.US_ASCII),
                    code.getBytes(StandardCharsets.US_ASCII))) {
                return step;
            }
        }
        return null;
    }

    public String codeAtStep(String secret, long step) {
        try {
            byte[] key = new byte[secret.length() * 5 / 8];
            int buffer = 0;
            int bits = 0;
            int index = 0;
            for (char c : secret.toCharArray()) {
                int value = BASE32.indexOf(c);
                if (value < 0) throw new IllegalArgumentException("Invalid Base32 secret");
                buffer = (buffer << 5) | value;
                bits += 5;
                if (bits >= 8) {
                    bits -= 8;
                    key[index++] = (byte) (buffer >>> bits);
                }
            }
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec(key, "HmacSHA1"));
            byte[] hash = mac.doFinal(ByteBuffer.allocate(8).putLong(step).array());
            int offset = hash[hash.length - 1] & 15;
            int binary = ByteBuffer.wrap(hash, offset, 4).getInt() & 0x7fffffff;
            return String.format(Locale.ROOT, "%06d", binary % 1_000_000);
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException("TOTP unavailable", e);
        }
    }
}
