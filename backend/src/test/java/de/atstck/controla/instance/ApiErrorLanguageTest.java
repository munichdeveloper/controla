package de.atstck.controla.instance;

import de.atstck.controla.config.RequestErrorAdvice;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.charset.StandardCharsets;
import java.time.Instant;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Error messages follow {@code Accept-Language}; code and HTTP status stay. */
class ApiErrorLanguageTest {

    private final InstanceService service = mock(InstanceService.class);
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new InstanceController(service))
            .setControllerAdvice(new RequestErrorAdvice()).build();

    private void assertError(RuntimeException failure, int httpStatus, String code, String german, String english)
            throws Exception {
        when(service.createInstance(any())).thenThrow(failure);
        for (String language : new String[]{null, "fr", "en"}) {
            MockHttpServletRequestBuilder request = post("/api/instances")
                    .contentType(MediaType.APPLICATION_JSON).content("{}");
            if (language != null) request.header("Accept-Language", language);
            mvc.perform(request)
                    .andExpect(status().is(httpStatus))
                    .andExpect(jsonPath("$.code").value(code))
                    .andExpect(result -> result.getResponse().setCharacterEncoding(StandardCharsets.UTF_8.name()))
                    .andExpect(jsonPath("$.message").value("en".equals(language) ? english : german));
        }
    }

    @Test
    void instanceLimit() throws Exception {
        assertError(new InstanceLimitExceededException(1000, "Community Edition"), 409, "instance_limit_exceeded",
                "Maximale Anzahl an Instanzen (1000) für Community Edition erreicht.",
                "Maximum number of instances (1000) for Community Edition reached.");
    }

    @Test
    void invalidBaseUrl() throws Exception {
        assertError(new InvalidBaseUrlException(), 400, "invalid_base_url",
                "Ungültige Base URL. Erlaubt sind nur vollständige http- oder https-URLs mit Host, z. B. https://n8n.example.com.",
                "Invalid base URL. Only complete http or https URLs with a host are allowed, e.g. https://n8n.example.com.");
    }

    @Test
    void slotLock() throws Exception {
        assertError(new InstanceSlotLockedException(Instant.EPOCH), 409, "instance_slot_locked",
                "Der Instanzplatz für diese URL ist vorübergehend gesperrt.",
                "The instance slot for this URL is temporarily locked.");
    }

    @Test
    void requiredFields() throws Exception {
        assertError(InvalidInstanceFieldException.name(), 400, "invalid_name",
                "Bitte einen Namen eingeben.", "Please enter a name.");
    }

    @Test
    void invalidRequestBody() throws Exception {
        mvc.perform(post("/api/instances").header("Accept-Language", "en")
                        .contentType(MediaType.APPLICATION_JSON).content("{"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("bad_request"))
                .andExpect(jsonPath("$.message").value("Invalid request body."));
    }
}
