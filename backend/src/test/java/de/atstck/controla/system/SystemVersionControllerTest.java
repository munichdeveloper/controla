package de.atstck.controla.system;

import de.atstck.controla.license.CommunityFeatures;
import de.atstck.controla.license.CommunityLicenseService;
import de.atstck.controla.license.FeatureRegistry;
import de.atstck.controla.license.LicenseController;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;

import java.time.Clock;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class SystemVersionControllerTest {

    private final RestTemplate restTemplate = mock(RestTemplate.class);

    private MockMvc mvc(String current, boolean enabled) {
        UpdateCheckService service = new UpdateCheckService(restTemplate, current, enabled, "munichdeveloper/controla", Clock.systemUTC());
        return MockMvcBuilders.standaloneSetup(new SystemVersionController(service)).build();
    }

    @Test
    @SuppressWarnings("unchecked")
    void reportsAvailableUpdate() throws Exception {
        when(restTemplate.exchange(contains("api.github.com"), eq(HttpMethod.GET), any(HttpEntity.class), eq(Map.class)))
                .thenReturn(ResponseEntity.ok((Map) Map.of("tag_name", "v9.9.9",
                        "html_url", "https://github.com/munichdeveloper/controla/releases/tag/v9.9.9",
                        "published_at", "2025-12-31T10:00:00Z")));

        mvc("1.5.0", true).perform(get("/api/system/version"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentVersion").value("1.5.0"))
                .andExpect(jsonPath("$.latestVersion").value("9.9.9"))
                .andExpect(jsonPath("$.updateAvailable").value(true))
                .andExpect(jsonPath("$.releaseUrl").value("https://github.com/munichdeveloper/controla/releases/tag/v9.9.9"))
                .andExpect(jsonPath("$.publishedAt").exists())
                .andExpect(jsonPath("$.checkedAt").exists())
                .andExpect(jsonPath("$.checkEnabled").value(true));
    }

    @Test
    @SuppressWarnings("unchecked")
    void githubErrorStillAnswers200() throws Exception {
        when(restTemplate.exchange(contains("api.github.com"), eq(HttpMethod.GET), any(HttpEntity.class), eq(Map.class)))
                .thenThrow(new ResourceAccessException("timeout"));

        mvc("1.5.0", true).perform(get("/api/system/version"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentVersion").value("1.5.0"))
                .andExpect(jsonPath("$.latestVersion").value((Object) null))
                .andExpect(jsonPath("$.updateAvailable").value(false))
                .andExpect(jsonPath("$.releaseUrl").value((Object) null))
                .andExpect(jsonPath("$.checkedAt").value((Object) null));
    }

    @Test
    void disabledCheckReportsOnlyCurrentVersion() throws Exception {
        mvc(null, false).perform(get("/api/system/version"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentVersion").value((Object) null))
                .andExpect(jsonPath("$.latestVersion").value((Object) null))
                .andExpect(jsonPath("$.updateAvailable").value(false))
                .andExpect(jsonPath("$.checkEnabled").value(false));
        org.mockito.Mockito.verifyNoInteractions(restTemplate);
    }

    @Test
    void featureKeyIsReportedAsCommunityFeatureAlsoWhenDisabled() {
        CommunityLicenseService license = new CommunityLicenseService();
        LicenseController controller = new LicenseController(license,
                new FeatureRegistry(List.of(new CommunityFeatures(), new SystemFeatures()), license));

        Map<?, ?> features = (Map<?, ?>) controller.getLicenseInfo().get("features");
        assertThat(features.get("system.update_check")).isEqualTo(true);
    }
}
