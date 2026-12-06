package de.atstck.controla.auth;

import de.atstck.controla.security.*;
import de.atstck.controla.testing.MutableClock;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import jakarta.persistence.EntityManagerFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import javax.sql.DataSource;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.*;

import static org.assertj.core.api.Assertions.*;

/** PostgreSQL migrations, rollback and single use across independent backend application contexts. */
@Testcontainers
class TwoFactorPersistenceTest {
    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-06T12:00:00Z"));
    private final TotpService totp = new TotpService(clock);
    private final String serverKey = Base64.getEncoder().encodeToString(
            "not-a-real-key".repeat(4).substring(0, 32).getBytes(StandardCharsets.US_ASCII));
    private AnnotationConfigApplicationContext first;
    private AnnotationConfigApplicationContext second;
    private JdbcTemplate jdbc;
    private User user;

    @BeforeAll
    static void migrate() {
        Flyway.configure().dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .load().migrate();
    }

    @BeforeEach
    void setUp() {
        first = context();
        second = context();
        jdbc = new JdbcTemplate(first.getBean(DataSource.class));
        String username = "test-user-" + UUID.randomUUID();
        user = first.getBean(UserRepository.class).save(new User(username,
                new BCryptPasswordEncoder().encode("not-a-real-password"), username + "@example.test"));
    }

    @AfterEach
    void close() {
        if (second != null) second.close();
        if (first != null) first.close();
    }

    @Test
    void storesOnlyEncryptedSecretAndBcryptRecoveryHashesAndRollsBackInvalidEnrollment() {
        TwoFactorService service = first.getBean(TwoFactorService.class);
        String secret = service.setup(user.getUsername()).secret();
        assertThat(jdbc.queryForObject("SELECT totp_secret FROM users WHERE id = ?", String.class, user.getId()))
                .startsWith("v1:").doesNotContain(secret);
        assertThatThrownBy(() -> service.enable(user.getUsername(), "invalid-code"))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(reload().isTotpEnabled()).isFalse();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM user_recovery_codes WHERE user_id = ?", Long.class, user.getId()))
                .isZero();
        List<String> codes = service.enable(user.getUsername(), currentCode(secret));
        assertThat(reload().isTotpEnabled()).isTrue();
        assertThat(reload().getTotpEnabledAt()).isNotNull();
        List<String> hashes = jdbc.queryForList("SELECT code_hash FROM user_recovery_codes WHERE user_id = ?", String.class, user.getId());
        assertThat(hashes).hasSize(10).allSatisfy(hash -> assertThat(hash).startsWith("$2a$"));
        assertThat(hashes).doesNotContainAnyElementsOf(codes);
        assertThat(codes).allSatisfy(code -> assertThat(hashes.stream()
                .anyMatch(hash -> new BCryptPasswordEncoder().matches(code, hash))).isTrue());
        service.reset(user.getId());
        User reset = reload();
        assertThat(reset.isTotpEnabled()).isFalse();
        assertThat(reset.getTotpSecret()).isNull();
        assertThat(reset.getTotpEnabledAt()).isNull();
        assertThat(reset.getTotpLastUsedStep()).isNull();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM user_recovery_codes WHERE user_id = ?", Long.class, user.getId()))
                .isZero();
    }

    @Test
    void concurrentTotpLoginsAcrossContextsAcceptTheCounterExactlyOnce() throws Exception {
        TwoFactorService service = first.getBean(TwoFactorService.class);
        String secret = service.setup(user.getUsername()).secret();
        service.enable(user.getUsername(), currentCode(secret));
        clock.advance(Duration.ofSeconds(30));
        assertSingleAcceptance(currentCode(secret));
        assertThat(reload().getTotpLastUsedStep()).isEqualTo(clock.instant().getEpochSecond() / 30);
        // Persisted replay state survives a completely new application context.
        try (var restarted = context()) {
            String token = restarted.getBean(TwoFactorService.class).beginLogin(reload(), null, false);
            assertThatThrownBy(() -> restarted.getBean(TwoFactorService.class).completeLogin(token, currentCode(secret)))
                    .isInstanceOf(ResponseStatusException.class)
                    .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode().value()).isEqualTo(401));
        }
    }

    @Test
    void concurrentRecoveryLoginsAcrossContextsUseTheCodeExactlyOnce() throws Exception {
        TwoFactorService service = first.getBean(TwoFactorService.class);
        String secret = service.setup(user.getUsername()).secret();
        List<String> codes = service.enable(user.getUsername(), currentCode(secret));
        assertSingleAcceptance(codes.get(0));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM user_recovery_codes WHERE user_id = ? AND used_at IS NOT NULL",
                Long.class, user.getId())).isEqualTo(1L);
    }

    private void assertSingleAcceptance(String code) throws Exception {
        TwoFactorService left = first.getBean(TwoFactorService.class);
        TwoFactorService right = second.getBean(TwoFactorService.class);
        String leftToken = left.beginLogin(reload(), null, false);
        String rightToken = right.beginLogin(reload(), null, false);
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService workers = Executors.newFixedThreadPool(2);
        try {
            Future<Integer> a = workers.submit(() -> complete(start, left, leftToken, code));
            Future<Integer> b = workers.submit(() -> complete(start, right, rightToken, code));
            start.countDown();
            assertThat(List.of(a.get(15, TimeUnit.SECONDS), b.get(15, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 401);
        } finally {
            start.countDown();
            workers.shutdownNow();
            assertThat(workers.awaitTermination(15, TimeUnit.SECONDS)).isTrue();
        }
    }

    private int complete(CountDownLatch start, TwoFactorService service, String token, String code) throws InterruptedException {
        if (!start.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("Test timed out");
        try {
            service.completeLogin(token, code);
            return 200;
        } catch (ResponseStatusException e) {
            return e.getStatusCode().value();
        }
    }

    private String currentCode(String secret) { return totp.codeAtStep(secret, clock.instant().getEpochSecond() / 30); }
    private User reload() { return first.getBean(UserRepository.class).findById(user.getId()).orElseThrow(); }

    private AnnotationConfigApplicationContext context() {
        AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext();
        context.registerBean(DataSource.class, () -> new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword()));
        context.registerBean("entityManagerFactory", LocalContainerEntityManagerFactoryBean.class, () -> {
            LocalContainerEntityManagerFactoryBean factory = new LocalContainerEntityManagerFactoryBean();
            factory.setDataSource(context.getBean(DataSource.class));
            factory.setPackagesToScan(User.class.getPackageName());
            factory.setJpaVendorAdapter(new HibernateJpaVendorAdapter());
            factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto", "validate",
                    "hibernate.physical_naming_strategy", "org.hibernate.boot.model.naming.CamelCaseToUnderscoresNamingStrategy"));
            return factory;
        });
        context.registerBean("transactionManager", JpaTransactionManager.class,
                () -> new JpaTransactionManager(context.getBean(EntityManagerFactory.class)));
        context.registerBean(PasswordEncoder.class, () -> new BCryptPasswordEncoder());
        context.registerBean(TotpService.class, () -> totp);
        context.registerBean(TotpSecretCipher.class, () -> new TotpSecretCipher(serverKey));
        context.registerBean(AuthRateLimiter.class, () -> new AuthRateLimiter(clock));
        context.registerBean(MfaChallengeStore.class, () -> new MfaChallengeStore(clock));
        context.register(Persistence.class, TwoFactorService.class, SessionVersionService.class, CustomUserDetailsService.class);
        context.refresh();
        return context;
    }

    @Configuration
    @EnableTransactionManagement
    @EnableJpaRepositories(basePackageClasses = UserRepository.class)
    static class Persistence {}
}
