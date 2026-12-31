package de.atstck.controla.security;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import de.atstck.controla.instance.Instance;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.TypedQuery;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.slf4j.LoggerFactory;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.SimpleTransactionStatus;

import javax.crypto.Cipher;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.*;

@ExtendWith(OutputCaptureExtension.class)
class InstanceApiKeyMigrationTest {

    private EntityManager entityManager;
    private PlatformTransactionManager transactions;
    private CryptoService cryptoService;
    private InstanceApiKeyMigration migration;

    // The log assertions apply to the production level. Another test in the same JVM can reset logback
    // to DEBUG, where Spring logs the values set by ReflectionTestUtils and rollback exceptions.
    private final Logger rootLogger = (Logger) LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
    private Level previousLevel;

    @AfterEach
    void restoreLogLevel() {
        rootLogger.setLevel(previousLevel);
    }

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        previousLevel = rootLogger.getLevel();
        rootLogger.setLevel(Level.INFO);
        entityManager = mock(EntityManager.class);
        TypedQuery<Long> query = mock(TypedQuery.class);
        when(entityManager.createQuery("select i.id from Instance i", Long.class)).thenReturn(query);
        when(query.getResultList()).thenReturn(List.of(1L, 2L, 3L));
        transactions = mock(PlatformTransactionManager.class);
        when(transactions.getTransaction(any())).thenAnswer(invocation -> new SimpleTransactionStatus());
        cryptoService = new CryptoService();
        ReflectionTestUtils.setField(cryptoService, "masterKeyString", "test-master-key");
        cryptoService.init();
        migration = new InstanceApiKeyMigration(entityManager, cryptoService, transactions);
    }

    @Test
    void migratesLegacyValuesLeavesUnreadableValuesAndIsIdempotent(CapturedOutput output) throws Exception {
        // Put the failed record first: it must not prevent later records from committing.
        Instance unreadable = instance(1L, "not-a-decryptable-test-value");
        Cipher legacy = Cipher.getInstance("AES/ECB/PKCS5Padding");
        legacy.init(Cipher.ENCRYPT_MODE, cryptoService.getMasterKey());
        String old = Base64.getEncoder().encodeToString(legacy.doFinal(
                "dummy-api-key".getBytes(StandardCharsets.UTF_8)));
        Instance convertible = instance(2L, old);
        String current = cryptoService.encrypt("dummy-current-api-key", cryptoService.getMasterKey());
        Instance alreadyMigrated = instance(3L, current);

        migration.run(null);

        String rewritten = convertible.getApiKey();
        assertThat(rewritten).startsWith("v1:").isNotEqualTo(old);
        assertThat(cryptoService.decrypt(rewritten, cryptoService.getMasterKey())).isEqualTo("dummy-api-key");
        assertThat(unreadable.getApiKey()).isEqualTo("not-a-decryptable-test-value");
        assertThat(alreadyMigrated.getApiKey()).isEqualTo(current);
        verify(transactions, times(2)).commit(any());
        verify(transactions).rollback(any());
        assertThat(output.getAll()).contains("WARN", "API key migration failed: instanceId=1",
                "API key migration completed: migrated=1, failed=1");

        migration.run(null);

        assertThat(convertible.getApiKey()).isEqualTo(rewritten);
        assertThat(alreadyMigrated.getApiKey()).isEqualTo(current);
        assertThat(unreadable.getApiKey()).isEqualTo("not-a-decryptable-test-value");
        assertThat(output.getAll()).contains("API key migration completed: migrated=0, failed=1")
                .doesNotContain(old, rewritten, current, "dummy-api-key", "not-a-decryptable-test-value");
        verify(transactions, times(6)).getTransaction(argThat(definition ->
                definition.getPropagationBehavior() == TransactionDefinition.PROPAGATION_REQUIRES_NEW));
        verify(transactions, times(4)).commit(any());
        verify(transactions, times(2)).rollback(any());
    }

    @Test
    void doesNotRewriteValuesDecryptedWithWrongKeyOrNotPrintableAscii(CapturedOutput output) throws Exception {
        // A foreign-key ciphertext that still yields valid PKCS5 padding under the master key.
        java.security.SecureRandom random = new java.security.SecureRandom();
        String wrongKeyCipher = null;
        for (int attempt = 0; attempt < 1_000_000 && wrongKeyCipher == null; attempt++) {
            byte[] otherKey = new byte[32];
            byte[] plain = new byte[1 + random.nextInt(15)];
            random.nextBytes(otherKey);
            random.nextBytes(plain);
            Cipher other = Cipher.getInstance("AES/ECB/PKCS5Padding");
            other.init(Cipher.ENCRYPT_MODE, new javax.crypto.spec.SecretKeySpec(otherKey, "AES"));
            byte[] encrypted = other.doFinal(plain);
            Cipher mine = Cipher.getInstance("AES/ECB/PKCS5Padding");
            mine.init(Cipher.DECRYPT_MODE, cryptoService.getMasterKey());
            try {
                byte[] garbage = mine.doFinal(encrypted);
                if (!isPrintableAscii(garbage)) {
                    wrongKeyCipher = Base64.getEncoder().encodeToString(encrypted);
                }
            } catch (javax.crypto.BadPaddingException e) {
                // Expected for most attempts.
            }
        }
        assertThat(wrongKeyCipher).isNotNull();
        Instance wrongKey = instance(1L, wrongKeyCipher);
        Cipher legacy = Cipher.getInstance("AES/ECB/PKCS5Padding");
        legacy.init(Cipher.ENCRYPT_MODE, cryptoService.getMasterKey());
        String nonAscii = Base64.getEncoder().encodeToString(legacy.doFinal(
                "dummy-api-key äöü".getBytes(StandardCharsets.UTF_8)));
        Instance valid = instance(2L, nonAscii);
        String ascii = Base64.getEncoder().encodeToString(legacy.doFinal(
                "dummy-api-key".getBytes(StandardCharsets.UTF_8)));
        Instance plainAscii = instance(3L, ascii);

        migration.run(null);

        assertThat(wrongKey.getApiKey()).isEqualTo(wrongKeyCipher);
        assertThat(valid.getApiKey()).isEqualTo(nonAscii);
        assertThat(plainAscii.getApiKey()).startsWith("v1:");
        assertThat(cryptoService.decrypt(plainAscii.getApiKey(), cryptoService.getMasterKey()))
                .isEqualTo("dummy-api-key");
        assertThat(output.getAll()).contains("API key migration failed: instanceId=1",
                "API key migration failed: instanceId=2", "migrated=1, failed=2")
                .doesNotContain(wrongKeyCipher, nonAscii, "dummy-api-key");
    }

    @Test
    void reEncryptsKeysEncryptedWithFormerDefaultMasterKey(CapturedOutput output) throws Exception {
        CryptoService formerDefault = new CryptoService();
        ReflectionTestUtils.setField(formerDefault, "masterKeyString", InstanceApiKeyMigration.LEGACY_DEFAULT_MASTER_KEY);
        formerDefault.init();
        // Old ECB format and the newer v1 format, both under the former default master key.
        Cipher legacy = Cipher.getInstance("AES/ECB/PKCS5Padding");
        legacy.init(Cipher.ENCRYPT_MODE, formerDefault.getMasterKey());
        String oldEcb = Base64.getEncoder().encodeToString(legacy.doFinal(
                "dummy-ecb-api-key".getBytes(StandardCharsets.UTF_8)));
        String oldV1 = formerDefault.encrypt("dummy-v1-api-key", formerDefault.getMasterKey());
        Instance ecb = instance(1L, oldEcb);
        Instance v1 = instance(2L, oldV1);
        String current = cryptoService.encrypt("dummy-current-api-key", cryptoService.getMasterKey());
        Instance alreadyCurrent = instance(3L, current);

        migration.run(null);

        assertThat(ecb.getApiKey()).startsWith("v1:").isNotEqualTo(oldEcb);
        assertThat(cryptoService.decrypt(ecb.getApiKey(), cryptoService.getMasterKey())).isEqualTo("dummy-ecb-api-key");
        assertThat(v1.getApiKey()).isNotEqualTo(oldV1);
        assertThat(cryptoService.decrypt(v1.getApiKey(), cryptoService.getMasterKey())).isEqualTo("dummy-v1-api-key");
        assertThat(alreadyCurrent.getApiKey()).isEqualTo(current);
        String logged = output.getAll();
        assertThat(logged).contains("former default master key: count=2");
        assertThat(logged).contains("failed=0");
        assertThat(logged).doesNotContain(oldEcb);
        assertThat(logged).doesNotContain(oldV1);
        assertThat(logged).doesNotContain("dummy-ecb-api-key");
        assertThat(logged).doesNotContain("dummy-v1-api-key");
        assertThat(logged).doesNotContain(InstanceApiKeyMigration.LEGACY_DEFAULT_MASTER_KEY);
    }

    private static boolean isPrintableAscii(byte[] bytes) {
        if (bytes.length == 0) {
            return false;
        }
        for (byte b : bytes) {
            if (b < 0x20 || b > 0x7E) {
                return false;
            }
        }
        return true;
    }

    @Test
    void persistenceFailureIsRolledBackAndDoesNotExposeExceptionDetails(CapturedOutput output) throws Exception {
        when(entityManager.find(Instance.class, 1L, LockModeType.PESSIMISTIC_WRITE))
                .thenThrow(new IllegalStateException("dummy-secret-from-database-error"));
        Cipher legacy = Cipher.getInstance("AES/ECB/PKCS5Padding");
        legacy.init(Cipher.ENCRYPT_MODE, cryptoService.getMasterKey());
        Instance convertible = instance(2L, Base64.getEncoder().encodeToString(
                legacy.doFinal("dummy-api-key".getBytes(StandardCharsets.UTF_8))));
        // ID 3 disappeared after the ID query and should be skipped.

        migration.run(null);

        assertThat(convertible.getApiKey()).startsWith("v1:");
        verify(transactions).rollback(any());
        verify(transactions, times(2)).commit(any());
        assertThat(output.getAll()).contains("instanceId=1", "migrated=1, failed=1")
                .doesNotContain("dummy-secret-from-database-error");
    }

    private Instance instance(long id, String apiKey) {
        Instance instance = new Instance();
        instance.setId(id);
        instance.setApiKey(apiKey);
        when(entityManager.find(Instance.class, id, LockModeType.PESSIMISTIC_WRITE)).thenReturn(instance);
        return instance;
    }
}
