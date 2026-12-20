package de.atstck.controla.api;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/** In the normal configuration neither the API description nor a Swagger UI is reachable. */
class ApiDocsDisabledTest {

    @Test
    void apiDocsAreOffWithTheApplicationConfiguration() {
        // application.properties only, without the switch that ApiDescriptionGenerator adds.
        ApiDescriptionGenerator.runner(false).run(context -> {
                    assertThat(context).hasNotFailed();
                    var mvc = ApiDescriptionGenerator.mvc(context.getSourceApplicationContext());
                    assertThat(mvc.perform(get("/v3/api-docs")).andReturn().getResponse().getStatus()).isEqualTo(404);
                    assertThat(mvc.perform(get("/v3/api-docs.yaml")).andReturn().getResponse().getStatus()).isEqualTo(404);
                    assertThat(mvc.perform(get("/swagger-ui/index.html")).andReturn().getResponse().getStatus()).isEqualTo(404);
                    assertThat(context).doesNotHaveBean(org.springdoc.webmvc.api.OpenApiWebMvcResource.class);
                });
    }

    @Test
    void theSwitchOfTheGeneratorTurnsThemOn() {
        // Guards the test above: with the switch the same setup serves the description.
        ApiDescriptionGenerator.runner(true).run(context -> {
            var mvc = ApiDescriptionGenerator.mvc(context.getSourceApplicationContext());
            assertThat(mvc.perform(get("/v3/api-docs")).andReturn().getResponse().getStatus()).isEqualTo(200);
        });
    }
}
