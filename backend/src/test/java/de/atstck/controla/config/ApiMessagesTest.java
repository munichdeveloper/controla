package de.atstck.controla.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.io.IOException;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.text.MessageFormat;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

class ApiMessagesTest {

    private static final Pattern PLACEHOLDER = Pattern.compile("\\{(\\d+)[^}]*}");

    private static Properties bundle(String language) throws IOException {
        Properties properties = new Properties();
        try (Reader reader = new InputStreamReader(Objects.requireNonNull(ApiMessagesTest.class.getResourceAsStream(
                "/i18n/controla-messages_" + language + ".properties")), StandardCharsets.UTF_8)) {
            properties.load(reader);
        }
        return properties;
    }

    private static Set<String> placeholders(String text) {
        return PLACEHOLDER.matcher(text).results().map(m -> m.group(1)).collect(Collectors.toSet());
    }

    @Test
    void bothBundlesHaveTheSameKeysAndPlaceholders() throws IOException {
        Properties german = bundle("de");
        Properties english = bundle("en");

        assertThat(english.stringPropertyNames()).containsExactlyInAnyOrderElementsOf(german.stringPropertyNames());
        for (String key : german.stringPropertyNames()) {
            assertThat(placeholders(english.getProperty(key))).as(key)
                    .isEqualTo(placeholders(german.getProperty(key)));
            for (Properties texts : new Properties[]{german, english}) {
                String text = texts.getProperty(key);
                assertThat(text).as(key).isNotBlank();
                if (!placeholders(text).isEmpty()) {
                    // A single apostrophe would silently swallow a placeholder.
                    Object[] args = IntStream.range(0, 10).mapToObj(i -> "#" + i).toArray();
                    assertThat(new MessageFormat(text).format(args)).as(key).doesNotContain("{");
                }
            }
        }
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', nullValues = "null", value = {
            "null                              | de",
            "''                                | de",
            "en                                | en",
            "EN-gb                             | en",
            "en-US,en;q=0.9,de;q=0.8           | en",
            "de;q=0.5, en                      | en",
            "de, en;q=0.5                      | de",
            "fr                                | de",
            "fr, en;q=0.9                      | de",
            "*                                 | de",
            "en;q=0                            | de",
            "not a language;;;                 | de"
    })
    void acceptLanguage(String header, String language) {
        assertThat(ApiMessages.fromAcceptLanguage(header).getLanguage()).isEqualTo(language);
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {"en,en", "en_US,en", "en-GB,en", "EN,en", "de_DE,de", "fr_FR,de",
            "english,de", "'',de", "null,de"})
    void emailLocaleSetting(String setting, String language) {
        assertThat(ApiMessages.fromSetting(setting).getLanguage()).isEqualTo(language);
    }
}
