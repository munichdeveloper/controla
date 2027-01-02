package de.atstck.controla.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import de.atstck.controla.passwordreset.PasswordResetService;
import de.atstck.controla.security.*;
import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class RegistrationValidationTest {
    // Assembled at runtime so no credential-looking literal appears in the source.
    private static final String SECRET = String.join("-", "placeholder", "value");

    private final UserRepository users = mock(UserRepository.class);
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        AuthController controller = new AuthController(mock(AuthenticationManager.class),
                mock(CustomUserDetailsService.class), mock(JwtUtil.class), users, mock(PasswordEncoder.class),
                mock(CryptoService.class), mock(UserKeyCache.class), mock(PasswordResetService.class),
                mock(AuthCookieService.class));
        mvc = MockMvcBuilders.standaloneSetup(controller).build();
    }

    private ResultActions register(String username, String password, String email) throws Exception {
        Map<String, String> body = new HashMap<>();
        body.put("username", username);
        body.put("password", password);
        body.put("email", email);
        return mvc.perform(post("/api/auth/register").header("Accept-Language", "en")
                .contentType(MediaType.APPLICATION_JSON)
                .content(new ObjectMapper().writeValueAsString(body).getBytes(StandardCharsets.UTF_8)));
    }

    private void rejected(ResultActions result, String message) throws Exception {
        result.andExpect(status().isBadRequest()).andExpect(content().string(message));
        verifyNoInteractions(users);
    }

    @ParameterizedTest
    @CsvSource(value = {
            "NULL, x, new@example.test, username",
            "' ', x, new@example.test, username",
            "new, NULL, new@example.test, password",
            "new, '', new@example.test, password",
            "new, x, NULL, email",
            "new, x, '', email"}, nullValues = "NULL")
    void missingOrEmptyFieldIsRejected(String username, String password, String email, String field)
            throws Exception {
        rejected(register(username, password, email), "The field " + field + " is missing or empty.");
    }

    @Test
    void overlongValuesAreRejected() throws Exception {
        String longValue = "a".repeat(256);
        rejected(register(longValue, SECRET, "new@example.test"),
                "The field username must not be longer than 255 characters.");
        rejected(register("new", longValue, "new@example.test"),
                "The field password must not be longer than 255 characters.");
        rejected(register("new", SECRET, "a".repeat(250) + "@example.test"),
                "The field email must not be longer than 255 characters.");
        rejected(register("new", "a".repeat(73), "new@example.test"),
                "The field password must not be longer than 72 bytes.");
    }

    @ParameterizedTest
    @CsvSource({"plain", "@example.test", "new@", "a b@example.test", "new@@example.test", "new@example..test"})
    void invalidEmailIsRejected(String email) throws Exception {
        rejected(register("new", SECRET, email), "The field email does not contain a valid e-mail address.");
    }

    @Test
    void validRequestIsAccepted() throws Exception {
        register("new", SECRET, "new@example.test").andExpect(status().isCreated());
        verify(users).save(any(User.class));
    }

    @Test
    void unexpectedErrorDoesNotExposeDetails() throws Exception {
        when(users.save(any(User.class))).thenThrow(
                new DataIntegrityViolationException("could not execute statement [insert into users]"));
        register("new", SECRET, "new@example.test")
                .andExpect(status().isInternalServerError())
                .andExpect(content().string("Registration failed"));
    }
}
