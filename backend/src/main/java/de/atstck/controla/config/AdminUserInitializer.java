package de.atstck.controla.config;

import de.atstck.controla.security.CryptoService;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.SecureRandom;
import java.util.UUID;

/**
 * Creates the initial {@code admin} user. The start password comes from
 * {@code CONTROLA_ADMIN_PASSWORD}; without it a random one is written to a file readable only by the
 * owner. The password itself is never logged.
 */
@Configuration
@Slf4j
public class AdminUserInitializer {

    static final int MIN_PASSWORD_LENGTH = 12;
    static final int GENERATED_PASSWORD_LENGTH = 24;
    private static final String ALPHABET =
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    @Bean
    public CommandLineRunner initAdminUser(
            UserRepository userRepository, PasswordEncoder passwordEncoder, CryptoService cryptoService,
            @Value("${controla.bootstrap.admin-password:}") String configuredPassword,
            @Value("${controla.bootstrap.admin-password-file:}") String passwordFile) {
        return args -> {
            log.info("=== AdminUserInitializer: Starting admin user initialization ===");

            if (userRepository.findByUsername("admin").isPresent()) {
                log.info("=== AdminUserInitializer: Admin user already exists, skipping creation ===");
                return;
            }
            log.info("=== AdminUserInitializer: Admin user does not exist, creating... ===");

            boolean configured = configuredPassword != null && !configuredPassword.isBlank();
            String password;
            Path file = null;
            if (configured) {
                if (configuredPassword.length() < MIN_PASSWORD_LENGTH) {
                    throw new IllegalStateException("CONTROLA_ADMIN_PASSWORD must be at least "
                            + MIN_PASSWORD_LENGTH + " characters long; the admin user was not created.");
                }
                password = configuredPassword;
            } else {
                password = generatePassword();
                file = resolvePasswordFile(passwordFile);
                writeOwnerOnly(file, password);
            }

            User admin = new User();
            admin.setUsername("admin");
            admin.setPassword(passwordEncoder.encode(password));
            admin.setEmail("admin@controla.local");
            admin.setRole("ADMIN");
            admin.setEnabled(true);
            admin.setTenantId(UUID.randomUUID().toString());
            admin.setSalt(cryptoService.generateSalt());

            userRepository.save(admin);

            log.info("Admin user created successfully. Username: admin");
            if (configured) {
                log.info("The initial password is the value of CONTROLA_ADMIN_PASSWORD. Change it after the first login.");
            } else {
                log.info("A random initial password was written to {} (readable by the owner only). "
                        + "Change the password after the first login and delete the file.", file);
            }
        };
    }

    static String generatePassword() {
        StringBuilder builder = new StringBuilder(GENERATED_PASSWORD_LENGTH);
        for (int i = 0; i < GENERATED_PASSWORD_LENGTH; i++) {
            builder.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return builder.toString();
    }

    private static Path resolvePasswordFile(String configuredPath) {
        if (configuredPath != null && !configuredPath.isBlank()) {
            return Path.of(configuredPath);
        }
        return Path.of(System.getProperty("java.io.tmpdir"), "controla-initial-admin-password");
    }

    private static void writeOwnerOnly(Path file, String password) {
        try {
            Files.deleteIfExists(file);
            try {
                Files.createFile(file, PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
            } catch (UnsupportedOperationException notPosix) {
                Files.createFile(file);
                var f = file.toFile();
                f.setReadable(false, false);
                f.setWritable(false, false);
                f.setReadable(true, true);
                f.setWritable(true, true);
            }
            Files.writeString(file, password + System.lineSeparator(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException("Could not write the initial admin password to " + file
                    + "; set CONTROLA_ADMIN_PASSWORD or controla.bootstrap.admin-password-file.", e);
        }
    }
}
