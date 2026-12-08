package de.atstck.controla.security;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CryptoServiceTest {

    private CryptoService service;

    @BeforeEach
    void setUp() {
        service = new CryptoService();
        ReflectionTestUtils.setField(service, "masterKeyString", "test-master-key");
        service.init();
    }

    @Test
    void roundtripUsesVersionedGcmWithUtf8AndFreshIv() throws Exception {
        SecretKey key = service.getMasterKey();
        String plain = "dummy-api-key äöü 🔐";
        String encrypted = service.encrypt(plain, key);

        assertThat(encrypted).startsWith("v1:");
        assertThat(service.decrypt(encrypted, key)).isEqualTo(plain);
        String second = service.encrypt(plain, key);
        assertThat(second).isNotEqualTo(encrypted);
        byte[] payload = Base64.getDecoder().decode(encrypted.substring(3));
        byte[] secondPayload = Base64.getDecoder().decode(second.substring(3));
        assertThat(Arrays.copyOf(payload, 12)).isNotEqualTo(Arrays.copyOf(secondPayload, 12));
        assertThat(payload).hasSize(12 + plain.getBytes(StandardCharsets.UTF_8).length + 16);

        // Decode independently to verify the wire format and authenticated prefix.
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Arrays.copyOf(payload, 12)));
        cipher.updateAAD("v1:".getBytes(StandardCharsets.UTF_8));
        assertThat(new String(cipher.doFinal(Arrays.copyOfRange(payload, 12, payload.length)),
                StandardCharsets.UTF_8)).isEqualTo(plain);
        assertThat(service.decrypt(service.encrypt("", key), key)).isEmpty();
    }

    @Test
    void legacyRecordsRemainReadableWithUnchangedMasterKeyDerivation() throws Exception {
        SecretKey legacyKey = new SecretKeySpec(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
                .generateSecret(new PBEKeySpec("test-master-key".toCharArray(),
                        "FixedSaltForMasterKey".getBytes(StandardCharsets.UTF_8), 65536, 256))
                .getEncoded(), "AES");
        Cipher legacy = Cipher.getInstance("AES/ECB/PKCS5Padding");
        legacy.init(Cipher.ENCRYPT_MODE, legacyKey);
        String plain = "dummy-legacy-api-key äöü 🔐";
        String old = Base64.getEncoder().encodeToString(legacy.doFinal(plain.getBytes(StandardCharsets.UTF_8)));

        assertThat(service.decrypt(old, service.getMasterKey())).isEqualTo(plain);
    }

    @Test
    void legacyDecodingIsStrictAboutInvalidUtf8() throws Exception {
        Cipher legacy = Cipher.getInstance("AES/ECB/PKCS5Padding");
        legacy.init(Cipher.ENCRYPT_MODE, service.getMasterKey());
        String invalid = Base64.getEncoder().encodeToString(legacy.doFinal(new byte[]{(byte) 0xC3, 0x28, (byte) 0xFF}));

        assertThatThrownBy(() -> service.decrypt(invalid, service.getMasterKey()))
                .isInstanceOf(RuntimeException.class)
                .hasCauseInstanceOf(java.nio.charset.CharacterCodingException.class);
    }

    @Test
    void rejectsTamperedIvCiphertextAndTag() {
        SecretKey key = service.getMasterKey();
        String encrypted = service.encrypt("dummy-api-key", key);
        byte[] original = Base64.getDecoder().decode(encrypted.substring(3));
        for (int offset : new int[]{0, 12, original.length - 1}) {
            byte[] changed = original.clone();
            changed[offset] ^= 1;
            String tampered = "v1:" + Base64.getEncoder().encodeToString(changed);
            assertThatThrownBy(() -> service.decrypt(tampered, key))
                    .isInstanceOf(RuntimeException.class).hasCauseInstanceOf(AEADBadTagException.class);
        }
    }

    @Test
    void rejectsMalformedRecordsAndWrongKeys() {
        SecretKey key = service.getMasterKey();
        for (String invalid : List.of("v1:", "v1:invalid", "v1:!", "v2:invalid")) {
            assertThatThrownBy(() -> service.decrypt(invalid, key)).isInstanceOf(RuntimeException.class);
        }
        SecretKey otherKey = service.deriveKey("not-a-real-password", service.generateSalt());
        assertThatThrownBy(() -> service.decrypt(service.encrypt("dummy-api-key", key), otherKey))
                .hasCauseInstanceOf(AEADBadTagException.class);
        assertThat(service.decrypt(service.encrypt("dummy-user-key-value", otherKey), otherKey))
                .isEqualTo("dummy-user-key-value");
    }
}
