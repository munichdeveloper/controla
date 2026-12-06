package de.atstck.controla.security;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import static org.assertj.core.api.Assertions.*;

class TotpSecretCipherTest {
    private String key(String placeholder) {
        return Base64.getEncoder().encodeToString(placeholder.repeat(4).substring(0, 32)
                .getBytes(StandardCharsets.US_ASCII));
    }

    @Test
    void encryptsWithRandomIvAndBindsCiphertextToUser() {
        TotpSecretCipher cipher = new TotpSecretCipher(key("not-a-real-key"));
        String secret = new TotpService().generateSecret();
        String encrypted = cipher.encrypt(1L, secret);
        assertThat(encrypted).startsWith("v1:").doesNotContain(secret);
        assertThat(cipher.decrypt(1L, encrypted)).isEqualTo(secret);
        assertThat(cipher.encrypt(1L, secret)).isNotEqualTo(encrypted);
        assertThatThrownBy(() -> cipher.decrypt(2L, encrypted)).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new TotpSecretCipher(key("another-dummy-key")).decrypt(1L, encrypted))
                .isInstanceOf(IllegalStateException.class);
        byte[] bytes = Base64.getDecoder().decode(encrypted.substring(3));
        bytes[bytes.length - 1] ^= 1;
        assertThatThrownBy(() -> cipher.decrypt(1L, "v1:" + Base64.getEncoder().encodeToString(bytes)))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void requiresExplicitValidServerKey() {
        assertThatThrownBy(() -> new TotpSecretCipher("").encrypt(1L, "dummy-secret"))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode().value()).isEqualTo(503));
        assertThatThrownBy(() -> new TotpSecretCipher("not-a-real-key"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new TotpSecretCipher(Base64.getEncoder().encodeToString(new byte[16])))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
