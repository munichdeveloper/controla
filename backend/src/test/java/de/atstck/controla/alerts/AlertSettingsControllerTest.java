package de.atstck.controla.alerts;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AlertSettingsControllerTest {

    private final AlertSettingsService service = mock(AlertSettingsService.class);
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.standaloneSetup(new AlertSettingsController(service)).build();
    }

    @Test
    void confirmReturnsMaskedAddress() throws Exception {
        when(service.confirmEmail("test-token")).thenReturn("j***@example.com");

        mvc.perform(post("/api/alerts/email/confirm").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"test-token\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.address").value("j***@example.com"));
    }

    @Test
    void confirmWithInvalidTokenIs400WithGermanMessage() throws Exception {
        when(service.confirmEmail("bad")).thenThrow(new AlertSettingsService.InvalidVerificationTokenException());

        mvc.perform(post("/api/alerts/email/confirm").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"bad\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Der Bestätigungslink ist ungültig oder abgelaufen."));
    }

    @Test
    void resendMapsThrottleTo429AndVerifiedTo409() throws Exception {
        doThrow(new AlertSettingsService.ResendTooFrequentException()).when(service).resendVerification();
        mvc.perform(post("/api/alerts/email/resend")).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.message").exists());

        org.mockito.Mockito.reset(service);
        doThrow(new AlertSettingsService.VerificationNotPendingException("Die E-Mail-Adresse ist bereits bestätigt."))
                .when(service).resendVerification();
        mvc.perform(post("/api/alerts/email/resend")).andExpect(status().isConflict());

        org.mockito.Mockito.reset(service);
        mvc.perform(post("/api/alerts/email/resend")).andExpect(status().isNoContent());
    }

    @Test
    void errorMessagesFollowAcceptLanguage() throws Exception {
        doThrow(new AlertSettingsService.ResendTooFrequentException()).when(service).resendVerification();

        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .post("/api/alerts/email/resend").header("Accept-Language", "en"))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers
                        .status().isTooManyRequests())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers
                        .jsonPath("$.message").value(
                                "Please wait at least 60 seconds before requesting the confirmation email again."));
    }
}
