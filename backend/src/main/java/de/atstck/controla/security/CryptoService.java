package de.atstck.controla.security;

import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Value;
import jakarta.annotation.PostConstruct;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.spec.KeySpec;
import java.util.Base64;

@Service
public class CryptoService {

    @Value("${controla.security.master-key}")
    private String masterKeyString;

    private SecretKey masterKey;

    private static final String ALGORITHM = "AES";
    private static final int KEY_LENGTH = 256;
    private static final int ITERATIONS = 65536;
    static final String FORMAT_PREFIX = "v1:";
    private static final int IV_LENGTH = 12;
    private static final int TAG_LENGTH = 128;
    private static final SecureRandom RANDOM = new SecureRandom();

    @PostConstruct
    public void init() {
        this.masterKey = deriveMasterKey(masterKeyString);
    }

    /**
     * Derives a stable key from a master key string.
     * We use a fixed salt here because the master key itself is the secret.
     */
    public SecretKey deriveMasterKey(String masterKeyValue) {
        String salt = Base64.getEncoder().encodeToString("FixedSaltForMasterKey".getBytes());
        return deriveKey(masterKeyValue, salt);
    }

    public SecretKey getMasterKey() {
        return masterKey;
    }

    public String generateSalt() {
        SecureRandom random = new SecureRandom();
        byte[] salt = new byte[16];
        random.nextBytes(salt);
        return Base64.getEncoder().encodeToString(salt);
    }

    public SecretKey deriveKey(String password, String salt) {
        try {
            SecretKeyFactory factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
            KeySpec spec = new PBEKeySpec(password.toCharArray(), Base64.getDecoder().decode(salt), ITERATIONS, KEY_LENGTH);
            SecretKey tmp = factory.generateSecret(spec);
            return new SecretKeySpec(tmp.getEncoded(), ALGORITHM);
        } catch (Exception e) {
            throw new RuntimeException("Error deriving key", e);
        }
    }

    public String encrypt(String data, SecretKey key) {
        try {
            byte[] iv = new byte[IV_LENGTH];
            RANDOM.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_LENGTH, iv));
            cipher.updateAAD(FORMAT_PREFIX.getBytes(StandardCharsets.UTF_8));
            byte[] ciphertext = cipher.doFinal(data.getBytes(StandardCharsets.UTF_8));
            return FORMAT_PREFIX + Base64.getEncoder().encodeToString(ByteBuffer
                    .allocate(IV_LENGTH + ciphertext.length).put(iv).put(ciphertext).array());
        } catch (Exception e) {
            throw new RuntimeException("Error encrypting data", e);
        }
    }

    public String decrypt(String encryptedData, SecretKey key) {
        try {
            if (!encryptedData.startsWith(FORMAT_PREFIX)) {
                Cipher legacy = Cipher.getInstance("AES/ECB/PKCS5Padding");
                legacy.init(Cipher.DECRYPT_MODE, key);
                return decodeStrictUtf8(legacy.doFinal(Base64.getDecoder().decode(encryptedData)));
            }
            byte[] payload = Base64.getDecoder().decode(encryptedData.substring(FORMAT_PREFIX.length()));
            if (payload.length < IV_LENGTH + TAG_LENGTH / 8) {
                throw new IllegalArgumentException("Invalid encrypted record");
            }
            ByteBuffer buffer = ByteBuffer.wrap(payload);
            byte[] iv = new byte[IV_LENGTH];
            buffer.get(iv);
            byte[] ciphertext = new byte[buffer.remaining()];
            buffer.get(ciphertext);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_LENGTH, iv));
            cipher.updateAAD(FORMAT_PREFIX.getBytes(StandardCharsets.UTF_8));
            return new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new RuntimeException("Error decrypting data", e);
        }
    }

    /** Decodes UTF-8 and throws on malformed input instead of substituting replacement characters. */
    static String decodeStrictUtf8(byte[] bytes) throws CharacterCodingException {
        return StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes)).toString();
    }
}
