package de.atstck.controla.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.http.HttpMessageConvertersAutoConfiguration;
import org.springframework.boot.autoconfigure.jackson.JacksonAutoConfiguration;
import org.springframework.boot.autoconfigure.web.servlet.WebMvcAutoConfiguration;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.http.MediaType;
import org.springframework.objenesis.ObjenesisStd;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.util.ClassUtils;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.WebApplicationContext;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/**
 * Produces the OpenAPI description of all {@code /api/**} endpoints of the Community backend with
 * springdoc, without a database or the full application: the controllers are registered as instances
 * without a constructor call (the description needs their signatures, not their behavior).
 * Switched on only here and in the test of the production configuration; the application keeps
 * {@code /v3/api-docs} off.
 */
final class ApiDescriptionGenerator {

    static final String BASE_PACKAGE = "de.atstck.controla";

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final ObjenesisStd OBJENESIS = new ObjenesisStd();

    private ApiDescriptionGenerator() {
    }

    /** @return the description as a JSON tree, without server URLs so it is the same on every machine */
    static JsonNode generate() throws Exception {
        JsonNode[] result = new JsonNode[1];
        Throwable[] failure = new Throwable[1];
        runner(true).withPropertyValues("springdoc.paths-to-match=/api/**").run(context -> {
            try {
                String body = mvc(context.getSourceApplicationContext())
                        .perform(get("/v3/api-docs").accept(MediaType.APPLICATION_JSON))
                        .andReturn().getResponse().getContentAsString();
                result[0] = MAPPER.readTree(body);
            } catch (Throwable t) {
                failure[0] = t;
            }
        });
        if (failure[0] != null) {
            throw new IllegalStateException("The API description could not be generated", failure[0]);
        }
        if (result[0] == null || !result[0].isObject()) {
            throw new IllegalStateException("/v3/api-docs did not return a JSON object");
        }
        ((ObjectNode) result[0]).remove("servers");
        return result[0];
    }

    /**
     * Web context with springdoc and the Community controllers, configured by the {@code application.properties}
     * of the application (so its {@code springdoc.*} defaults count).
     *
     * @param apiDocsOn {@code true}: switch {@code /v3/api-docs} on, as only the generator does
     */
    static WebApplicationContextRunner runner(boolean apiDocsOn) {
        WebApplicationContextRunner runner = new WebApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(
                        JacksonAutoConfiguration.class,
                        HttpMessageConvertersAutoConfiguration.class,
                        WebMvcAutoConfiguration.class,
                        org.springdoc.core.configuration.SpringDocConfiguration.class,
                        org.springdoc.core.properties.SpringDocConfigProperties.class,
                        org.springdoc.webmvc.core.configuration.SpringDocWebMvcConfiguration.class,
                        org.springdoc.webmvc.core.configuration.MultipleOpenApiSupportConfiguration.class))
                .withInitializer(new ConfigDataApplicationContextInitializer())
                .withInitializer(context -> {
                    for (Class<?> type : webTypes()) {
                        ((GenericApplicationContext) context).registerBean(type, () -> instance(type));
                    }
                });
        return apiDocsOn ? runner.withPropertyValues("springdoc.api-docs.enabled=true") : runner;
    }

    static MockMvc mvc(WebApplicationContext context) {
        return MockMvcBuilders.webAppContextSetup(context).build();
    }

    /** The controller and advice classes of the application, in no test sources and without optional (property-gated) ones. */
    static List<Class<?>> webTypes() {
        ClassPathScanningCandidateComponentProvider scanner = new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(RestController.class));
        scanner.addIncludeFilter(new AnnotationTypeFilter(RestControllerAdvice.class));
        List<Class<?>> types = new ArrayList<>();
        for (BeanDefinition candidate : scanner.findCandidateComponents(BASE_PACKAGE)) {
            Class<?> type = ClassUtils.resolveClassName(candidate.getBeanClassName(), ApiDescriptionGenerator.class.getClassLoader());
            if (isFromTestSources(type) || AnnotatedElementUtils.hasAnnotation(type, ConditionalOnProperty.class)) {
                continue;
            }
            types.add(type);
        }
        types.sort((a, b) -> a.getName().compareTo(b.getName()));
        return types;
    }

    private static boolean isFromTestSources(Class<?> type) {
        return type.getProtectionDomain().getCodeSource().getLocation().getPath().contains("test-classes");
    }

    @SuppressWarnings("unchecked")
    private static <T> T instance(Class<?> type) {
        return (T) OBJENESIS.newInstance(type);
    }
}
