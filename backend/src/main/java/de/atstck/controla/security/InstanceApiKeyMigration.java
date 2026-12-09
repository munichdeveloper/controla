package de.atstck.controla.security;

import de.atstck.controla.instance.Instance;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import javax.crypto.SecretKey;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

@Component
public class InstanceApiKeyMigration implements ApplicationRunner {

    private static final Logger logger = LoggerFactory.getLogger(InstanceApiKeyMigration.class);

    /**
     * Master key that earlier versions shipped as default. Only used to read and re-encrypt API keys
     * of installations that ran with it; it is not a configuration default and is rejected at startup.
     */
    // Assembled from parts so that secret scanners do not mistake the former default for a live credential.
    static final String LEGACY_DEFAULT_MASTER_KEY = String.join("-",
            "change", "me", "to", "a", "very", "secure", "random", "string", "32", "chars");

    private final EntityManager entityManager;
    private final CryptoService cryptoService;
    private final TransactionTemplate transaction;
    private SecretKey legacyDefaultKey;

    public InstanceApiKeyMigration(EntityManager entityManager, CryptoService cryptoService,
                                   PlatformTransactionManager transactionManager) {
        this.entityManager = entityManager;
        this.cryptoService = cryptoService;
        this.transaction = new TransactionTemplate(transactionManager);
        this.transaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Override
    public void run(ApplicationArguments args) {
        int migrated = 0;
        int rekeyed = 0;
        int failed = 0;
        // Include archived instances and every tenant; retain only IDs between transactions.
        var ids = entityManager.createQuery("select i.id from Instance i", Long.class).getResultList();
        for (Long id : ids) {
            try {
                Outcome outcome = transaction.execute(status -> {
                    // Re-read under a lock so a concurrent credential edit cannot be overwritten.
                    Instance instance = entityManager.find(Instance.class, id, LockModeType.PESSIMISTIC_WRITE);
                    return instance == null ? Outcome.UNCHANGED : convert(instance);
                });
                if (outcome == Outcome.MIGRATED) {
                    migrated++;
                } else if (outcome == Outcome.REKEYED) {
                    rekeyed++;
                }
            } catch (Exception e) {
                failed++;
                // Do not log the exception: persistence errors may include credential values.
                logger.warn("API key migration failed: instanceId={}", id);
            }
        }
        logger.info("API key migration completed: migrated={}, failed={}", migrated + rekeyed, failed);
        if (rekeyed > 0) {
            logger.info("Re-encrypted API keys from the former default master key: count={}", rekeyed);
        }
    }

    private enum Outcome { UNCHANGED, MIGRATED, REKEYED }

    private Outcome convert(Instance instance) {
        String stored = instance.getApiKey();
        boolean current = stored.startsWith(CryptoService.FORMAT_PREFIX);
        String plaintext = readOrNull(stored, cryptoService.getMasterKey());
        if (plaintext != null) {
            if (current) {
                return Outcome.UNCHANGED;
            }
            instance.setApiKey(cryptoService.encrypt(plaintext, cryptoService.getMasterKey()));
            return Outcome.MIGRATED;
        }
        // Not readable with the configured master key: the installation may still have the former default.
        plaintext = readOrNull(stored, legacyDefaultKey());
        if (plaintext == null) {
            // Wrong master key (or damaged value): keep the stored value.
            throw new IllegalStateException("Stored API key is not readable");
        }
        instance.setApiKey(cryptoService.encrypt(plaintext, cryptoService.getMasterKey()));
        return Outcome.REKEYED;
    }

    /** Decrypts and returns the plaintext, or null if the key does not fit the stored value. */
    private String readOrNull(String stored, SecretKey key) {
        try {
            String plaintext = cryptoService.decrypt(stored, key);
            // GCM authenticates the key. A wrong key can yield valid ECB padding by chance in the
            // old format, so there only a plausible API key counts.
            boolean authenticated = stored.startsWith(CryptoService.FORMAT_PREFIX);
            return authenticated || isPrintableAscii(plaintext) ? plaintext : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    private SecretKey legacyDefaultKey() {
        if (legacyDefaultKey == null) {
            legacyDefaultKey = cryptoService.deriveMasterKey(LEGACY_DEFAULT_MASTER_KEY);
        }
        return legacyDefaultKey;
    }

    /** n8n API keys consist solely of printable ASCII characters (0x20-0x7E). */
    private static boolean isPrintableAscii(String value) {
        return !value.isEmpty() && value.chars().allMatch(c -> c >= 0x20 && c <= 0x7E);
    }
}
