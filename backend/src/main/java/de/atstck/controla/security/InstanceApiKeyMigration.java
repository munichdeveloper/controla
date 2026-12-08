package de.atstck.controla.security;

import de.atstck.controla.instance.Instance;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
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

    private final EntityManager entityManager;
    private final CryptoService cryptoService;
    private final TransactionTemplate transaction;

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
        int failed = 0;
        // Include archived instances and every tenant; retain only IDs between transactions.
        var ids = entityManager.createQuery("select i.id from Instance i", Long.class).getResultList();
        for (Long id : ids) {
            try {
                boolean changed = Boolean.TRUE.equals(transaction.execute(status -> {
                    // Re-read under a lock so a concurrent credential edit cannot be overwritten.
                    Instance instance = entityManager.find(Instance.class, id, LockModeType.PESSIMISTIC_WRITE);
                    if (instance == null || instance.getApiKey().startsWith(CryptoService.FORMAT_PREFIX)) {
                        return false;
                    }
                    String plaintext = cryptoService.decrypt(instance.getApiKey(), cryptoService.getMasterKey());
                    if (!isPrintableAscii(plaintext)) {
                        // Wrong master key that happened to yield valid padding: keep the old value.
                        throw new IllegalStateException("Decrypted value is not a plausible API key");
                    }
                    instance.setApiKey(cryptoService.encrypt(plaintext, cryptoService.getMasterKey()));
                    return true;
                }));
                if (changed) {
                    migrated++;
                }
            } catch (Exception e) {
                failed++;
                // Do not log the exception: persistence errors may include credential values.
                logger.warn("API key migration failed: instanceId={}", id);
            }
        }
        logger.info("API key migration completed: migrated={}, failed={}", migrated, failed);
    }

    /** n8n API keys consist solely of printable ASCII characters (0x20-0x7E). */
    private static boolean isPrintableAscii(String value) {
        return !value.isEmpty() && value.chars().allMatch(c -> c >= 0x20 && c <= 0x7E);
    }
}
