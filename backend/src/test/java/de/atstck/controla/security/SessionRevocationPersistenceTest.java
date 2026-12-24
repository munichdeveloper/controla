package de.atstck.controla.security;

import de.atstck.controla.passwordreset.PasswordResetService;
import de.atstck.controla.passwordreset.PasswordResetServiceImpl;
import de.atstck.controla.passwordreset.PasswordResetToken;
import de.atstck.controla.passwordreset.PasswordResetTokenRepository;
import de.atstck.controla.service.EmailService;
import de.atstck.controla.user.RevokedToken;
import de.atstck.controla.user.RevokedTokenRepository;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import jakarta.persistence.EntityManagerFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import javax.sql.DataSource;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

/** Real migrations, atomic version updates and transaction-bound cache eviction against PostgreSQL. */
@Testcontainers
class SessionRevocationPersistenceTest {
    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    private AnnotationConfigApplicationContext context;
    private UserRepository users;
    private PasswordResetTokenRepository tokens;
    private CustomUserDetailsService details;
    private SessionVersionService sessions;
    private User alice;

    @BeforeAll
    static void migrateExistingInstallation() {
        Flyway.configure().dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .target("10").load().migrate();
        JdbcTemplate jdbc = new JdbcTemplate(dataSource());
        jdbc.update("INSERT INTO users (username, password, email) VALUES (?, ?, ?)",
                "pre-upgrade-user", "encoded-not-a-real-password", "pre-upgrade@example.test");
        Flyway.configure().dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .load().migrate();
        assertThat(jdbc.queryForObject("SELECT session_version FROM users WHERE username = ?", Integer.class,
                "pre-upgrade-user")).isZero();
    }

    @BeforeEach
    void setUp() {
        context = new AnnotationConfigApplicationContext();
        context.registerBean(DataSource.class, SessionRevocationPersistenceTest::dataSource);
        context.registerBean("entityManagerFactory", LocalContainerEntityManagerFactoryBean.class, () -> {
            LocalContainerEntityManagerFactoryBean factory = new LocalContainerEntityManagerFactoryBean();
            factory.setDataSource(context.getBean(DataSource.class));
            factory.setPackagesToScan(User.class.getPackageName(), PasswordResetToken.class.getPackageName());
            factory.setJpaVendorAdapter(new HibernateJpaVendorAdapter());
            factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto", "validate"));
            return factory;
        });
        context.registerBean("transactionManager", JpaTransactionManager.class,
                () -> new JpaTransactionManager(context.getBean(EntityManagerFactory.class)));
        context.registerBean(PasswordResetService.class, () -> new PasswordResetServiceImpl(
                context.getBean(PasswordResetTokenRepository.class), context.getBean(UserRepository.class),
                mock(EmailService.class), new BCryptPasswordEncoder(), context.getBean(SessionVersionService.class)));
        context.register(Persistence.class, CustomUserDetailsService.class, SessionVersionService.class);
        context.refresh();
        users = context.getBean(UserRepository.class);
        tokens = context.getBean(PasswordResetTokenRepository.class);
        details = context.getBean(CustomUserDetailsService.class);
        sessions = context.getBean(SessionVersionService.class);
        String name = "session-test-user-" + UUID.randomUUID();
        alice = users.saveAndFlush(new User(name, "encoded-not-a-real-password", name + "@example.test"));
    }

    @AfterEach
    void tearDown() {
        if (context != null) context.close();
    }

    @Test
    void revocationsIncrementPersistedVersionAndEvictAfterCommit() {
        assertThat(cachedVersion()).isZero();
        sessions.revokeAll(alice.getUsername());
        sessions.revokeAll(alice.getUsername());
        assertThat(users.findById(alice.getId()).orElseThrow().getSessionVersion()).isEqualTo(2);
        assertThat(cachedVersion()).isEqualTo(2);
    }

    @Test
    void resetPersistsPasswordAndVersionTogetherAndConsumesResetToken() {
        tokens.saveAndFlush(new PasswordResetToken("test-reset-token", alice, LocalDateTime.now().plusHours(1)));
        assertThat(cachedVersion()).isZero();
        context.getBean(PasswordResetService.class).resetPassword("test-reset-token", "new-not-a-real-password");
        User updated = users.findById(alice.getId()).orElseThrow();
        assertThat(new BCryptPasswordEncoder().matches("new-not-a-real-password", updated.getPassword())).isTrue();
        assertThat(updated.getSessionVersion()).isEqualTo(1);
        assertThat(cachedVersion()).isEqualTo(1);
        assertThat(tokens.findByToken("test-reset-token").orElseThrow().isUsed()).isTrue();
    }

    @Test
    void failedEnclosingTransactionRollsBackPasswordVersionAndResetToken() {
        tokens.saveAndFlush(new PasswordResetToken("test-rollback-token", alice, LocalDateTime.now().plusHours(1)));
        assertThat(cachedVersion()).isZero();
        TransactionTemplate transaction = new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        assertThatThrownBy(() -> transaction.executeWithoutResult(status -> {
            context.getBean(PasswordResetService.class).resetPassword("test-rollback-token", "new-not-a-real-password");
            throw new IllegalStateException("test-rollback");
        })).isInstanceOf(IllegalStateException.class);
        User unchanged = users.findById(alice.getId()).orElseThrow();
        assertThat(unchanged.getPassword()).isEqualTo("encoded-not-a-real-password");
        assertThat(unchanged.getSessionVersion()).isZero();
        assertThat(cachedVersion()).isZero();
        assertThat(tokens.findByToken("test-rollback-token").orElseThrow().isUsed()).isFalse();
    }

    @Test
    void revokedTokensArePersistedUntilTheyExpire() {
        RevokedTokenRepository revoked = context.getBean(RevokedTokenRepository.class);
        JwtUtil jwt = new JwtUtil();
        ReflectionTestUtils.setField(jwt, "secret", JwtUtilTest.SECRET);
        ReflectionTestUtils.setField(jwt, "expiration", 60_000L);
        TokenRevocationService revocations = new TokenRevocationService(revoked, jwt);
        String token = jwt.generateToken(details.loadUserByUsername(alice.getUsername()));

        revocations.revoke(token);
        revocations.revoke(token);
        revoked.saveAndFlush(new RevokedToken("test-expired-hash", Instant.now().minusSeconds(60)));
        revocations.removeExpired();

        assertThat(revocations.isRevoked(token)).isTrue();
        assertThat(revoked.existsById("test-expired-hash")).isFalse();
    }

    private int cachedVersion() {
        return ((CustomUserDetails) details.loadUserForSession(alice.getUsername())).getSessionVersion();
    }

    private static DataSource dataSource() {
        return new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
    }

    @Configuration
    @EnableTransactionManagement
    @EnableJpaRepositories(basePackageClasses = {UserRepository.class, PasswordResetTokenRepository.class})
    static class Persistence {}
}
