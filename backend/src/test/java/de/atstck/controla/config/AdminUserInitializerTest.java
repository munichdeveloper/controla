package de.atstck.controla.config;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import de.atstck.controla.security.CryptoService;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermission;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminUserInitializerTest {
    private final UserRepository users = mock(UserRepository.class);
    private final CryptoService crypto = mock(CryptoService.class);
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
    private final Logger logger = (Logger) LoggerFactory.getLogger(AdminUserInitializer.class);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();

    @TempDir
    Path tmp;

    @BeforeEach
    void setUp() {
        logs.start();
        logger.addAppender(logs);
        when(users.findByUsername("admin")).thenReturn(Optional.empty());
        when(crypto.generateSalt()).thenReturn("test-salt");
    }

    @AfterEach
    void tearDown() {
        logger.detachAppender(logs);
        logs.stop();
    }

    private void run(String configured, Path file) throws Exception {
        new AdminUserInitializer().initAdminUser(users, encoder, crypto, configured, file.toString()).run();
    }

    private User savedUser() {
        ArgumentCaptor<User> captor = ArgumentCaptor.forClass(User.class);
        verify(users).save(captor.capture());
        return captor.getValue();
    }

    private String allLogs() {
        return String.join("\n", logs.list.stream().map(ILoggingEvent::getFormattedMessage).toList());
    }

    @Test
    void configuredPasswordIsUsedAndNeverLogged() throws Exception {
        String password = "not-a-real-password-123";
        Path file = tmp.resolve("pw");

        run(password, file);

        User admin = savedUser();
        assertThat(admin.getUsername()).isEqualTo("admin");
        assertThat(encoder.matches(password, admin.getPassword())).isTrue();
        assertThat(allLogs()).contains("Admin user created").doesNotContain(password);
        assertThat(file).doesNotExist();
    }

    @Test
    void tooShortConfiguredPasswordPreventsCreation() {
        assertThatThrownBy(() -> run("short-pw-11", tmp.resolve("pw")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("CONTROLA_ADMIN_PASSWORD")
                .hasMessageContaining("12");
        verify(users, never()).save(any());
    }

    @Test
    void generatedPasswordIsWrittenToOwnerOnlyFileAndNeverLogged() throws Exception {
        Path file = tmp.resolve("pw");

        run("", file);

        String password = Files.readString(file).strip();
        assertThat(password).hasSizeGreaterThanOrEqualTo(20);
        assertThat(encoder.matches(password, savedUser().getPassword())).isTrue();
        assertThat(allLogs()).contains("Admin user created").contains(file.toString()).doesNotContain(password);
        if (Files.getFileStore(file).supportsFileAttributeView("posix")) {
            assertThat(Files.getPosixFilePermissions(file))
                    .isEqualTo(Set.of(PosixFilePermission.OWNER_READ, PosixFilePermission.OWNER_WRITE));
        }
    }

    @Test
    void generatedPasswordsDiffer() {
        assertThat(AdminUserInitializer.generatePassword()).isNotEqualTo(AdminUserInitializer.generatePassword());
    }

    @Test
    void existingAdminIsLeftUnchanged() throws Exception {
        when(users.findByUsername("admin")).thenReturn(Optional.of(new User()));
        Path file = tmp.resolve("pw");

        run("not-a-real-password-123", file);
        run("short", file);

        verify(users, never()).save(any());
        assertThat(file).doesNotExist();
    }
}
