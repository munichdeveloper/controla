package de.atstck.controla.security;

import de.atstck.controla.instance.Instance;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.SharedEntityManagerCreator;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import javax.crypto.Cipher;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

@Testcontainers
class InstanceApiKeyMigrationPersistenceTest {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @Test
    void commitsEachInstanceIndependentlyAndSkipsMigratedValuesOnRestart() throws Exception {
        var dataSource = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        Flyway.configure().dataSource(dataSource).load().migrate();
        var jdbc = new JdbcTemplate(dataSource);
        var crypto = new CryptoService();
        ReflectionTestUtils.setField(crypto, "masterKeyString", "test-master-key");
        crypto.init();
        Cipher legacy = Cipher.getInstance("AES/ECB/PKCS5Padding");
        legacy.init(Cipher.ENCRYPT_MODE, crypto.getMasterKey());
        String old = Base64.getEncoder().encodeToString(
                legacy.doFinal("dummy-api-key äöü".getBytes(StandardCharsets.UTF_8)));
        Long unreadableId = insert(jdbc, "unreadable", "tenant-one", "not-a-decryptable-test-value");
        Long legacyId = insert(jdbc, "legacy", "tenant-two", old);
        // Archived instances and other tenants must also be migrated.
        jdbc.update("UPDATE instances SET archived_at = CURRENT_TIMESTAMP WHERE id = ?", legacyId);
        String current = crypto.encrypt("dummy-current-api-key", crypto.getMasterKey());
        Long currentId = insert(jdbc, "current", "tenant-three", current);

        var factory = new LocalContainerEntityManagerFactoryBean();
        factory.setDataSource(dataSource);
        factory.setPackagesToScan(Instance.class.getPackageName());
        factory.setJpaVendorAdapter(new HibernateJpaVendorAdapter());
        factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto", "validate",
                "hibernate.physical_naming_strategy", "org.hibernate.boot.model.naming.CamelCaseToUnderscoresNamingStrategy"));
        factory.afterPropertiesSet();
        try {
            var entityManagerFactory = factory.getObject();
            var transactions = new JpaTransactionManager(entityManagerFactory);
            var migration = new InstanceApiKeyMigration(
                    SharedEntityManagerCreator.createSharedEntityManager(entityManagerFactory), crypto, transactions);

            // A surrounding rollback must not roll back the per-instance migrations.
            new TransactionTemplate(transactions).executeWithoutResult(status -> {
                migration.run(null);
                status.setRollbackOnly();
            });

            String rewritten = storedKey(jdbc, legacyId);
            assertThat(rewritten).startsWith("v1:").isNotEqualTo(old);
            assertThat(crypto.decrypt(rewritten, crypto.getMasterKey())).isEqualTo("dummy-api-key äöü");
            assertThat(storedKey(jdbc, unreadableId)).isEqualTo("not-a-decryptable-test-value");
            assertThat(storedKey(jdbc, currentId)).isEqualTo(current);
            Instant updatedAt = jdbc.queryForObject(
                    "SELECT updated_at FROM instances WHERE id = ?", java.sql.Timestamp.class, legacyId).toInstant();

            migration.run(null);

            assertThat(storedKey(jdbc, legacyId)).isEqualTo(rewritten);
            assertThat(storedKey(jdbc, unreadableId)).isEqualTo("not-a-decryptable-test-value");
            assertThat(storedKey(jdbc, currentId)).isEqualTo(current);
            assertThat(jdbc.queryForObject("SELECT updated_at FROM instances WHERE id = ?",
                    java.sql.Timestamp.class, legacyId).toInstant()).isEqualTo(updatedAt);
        } finally {
            factory.destroy();
        }
    }

    private Long insert(JdbcTemplate jdbc, String externalId, String tenantId, String apiKey) {
        return jdbc.queryForObject("""
                INSERT INTO instances (external_id, name, base_url, tenant_id, api_key)
                VALUES (?, ?, ?, ?, ?) RETURNING id
                """, Long.class, externalId, "Test instance", "https://example.test", tenantId, apiKey);
    }

    private String storedKey(JdbcTemplate jdbc, Long id) {
        return jdbc.queryForObject("SELECT api_key FROM instances WHERE id = ?", String.class, id);
    }
}
