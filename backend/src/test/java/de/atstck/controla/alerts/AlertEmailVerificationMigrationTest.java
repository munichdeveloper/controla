package de.atstck.controla.alerts;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** V12 against a real PostgreSQL (on premium/backend the migration before V12 is V9): existing addresses count as confirmed and the entity matches the schema. */
@Testcontainers
class AlertEmailVerificationMigrationTest {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @Test
    void migrationMarksExistingAddressesAsConfirmed() {
        var dataSource = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        Flyway.configure().dataSource(dataSource).target("9").load().migrate();
        var jdbc = new JdbcTemplate(dataSource);
        jdbc.update("INSERT INTO alert_settings (email, enabled, tenant_id) VALUES (?, TRUE, ?)",
                "existing@example.test", "tenant-existing");

        Flyway.configure().dataSource(dataSource).load().migrate();

        assertThat(jdbc.queryForObject(
                "SELECT email_verified_at IS NOT NULL FROM alert_settings WHERE tenant_id = ?",
                Boolean.class, "tenant-existing")).isTrue();
        assertThat(jdbc.queryForObject(
                "SELECT email_verification_token_hash IS NULL AND email_verification_expires_at IS NULL "
                        + "AND email_verification_sent_at IS NULL FROM alert_settings WHERE tenant_id = ?",
                Boolean.class, "tenant-existing")).isTrue();

        var factory = new LocalContainerEntityManagerFactoryBean();
        factory.setDataSource(dataSource);
        factory.setPackagesToScan(AlertSettings.class.getPackageName());
        factory.setJpaVendorAdapter(new HibernateJpaVendorAdapter());
        factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto", "validate",
                "hibernate.physical_naming_strategy", "org.hibernate.boot.model.naming.CamelCaseToUnderscoresNamingStrategy"));
        factory.afterPropertiesSet();
        try {
            assertThat(factory.getObject()).isNotNull();
        } finally {
            factory.destroy();
        }
    }
}
