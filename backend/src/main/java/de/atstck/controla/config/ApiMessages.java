package de.atstck.controla.config;

import org.springframework.context.support.ResourceBundleMessageSource;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * German and English texts of API responses and e-mails; every other language is German.
 *
 * <p>Deliberately static with a private {@code MessageSource} and no bean: an application embedding this
 * backend keeps its own {@code MessageSource}, and these texts stay available either way. The server's
 * system locale is never consulted.
 */
public final class ApiMessages {

    private static final ResourceBundleMessageSource SOURCE = source();

    private ApiMessages() {
    }

    private static ResourceBundleMessageSource source() {
        ResourceBundleMessageSource source = new ResourceBundleMessageSource();
        source.setBasename("i18n/controla-messages");
        source.setDefaultEncoding("UTF-8");
        source.setFallbackToSystemLocale(false);
        return source;
    }

    /** {@link Locale#ENGLISH} for an English locale, otherwise (also for {@code null}) {@link Locale#GERMAN}. */
    public static Locale supported(Locale locale) {
        return locale != null && "en".equals(locale.getLanguage()) ? Locale.ENGLISH : Locale.GERMAN;
    }

    /** Language of an {@code Accept-Language} header: English if it is the most preferred one. */
    public static Locale fromAcceptLanguage(String header) {
        if (header == null || header.isBlank()) {
            return Locale.GERMAN;
        }
        try {
            // Sorted by weight; languages with q=0 are not acceptable.
            List<Locale.LanguageRange> ranges = Locale.LanguageRange.parse(header);
            if (ranges.isEmpty() || ranges.get(0).getWeight() <= 0) {
                return Locale.GERMAN;
            }
            return supported(Locale.forLanguageTag(ranges.get(0).getRange()));
        } catch (IllegalArgumentException e) {
            return Locale.GERMAN;
        }
    }

    /**
     * Language of the current HTTP request; German outside of a request. Only valid on the request thread,
     * so pass the result on explicitly to other threads.
     */
    public static Locale requestLocale() {
        return RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes
                ? fromAcceptLanguage(attributes.getRequest().getHeader("Accept-Language"))
                : Locale.GERMAN;
    }

    /** Language of a setting such as {@code EMAIL_LOCALE}, e.g. {@code en}, {@code en_US} or {@code en-GB}. */
    public static Locale fromSetting(String setting) {
        String language = setting == null ? "" : setting.trim().split("[_-]", 2)[0];
        return "en".equalsIgnoreCase(language) ? Locale.ENGLISH : Locale.GERMAN;
    }

    /** Text for the key; arguments are inserted as they are (numbers without grouping separators). */
    public static String get(Locale locale, String key, Object... args) {
        Object[] strings = args.length == 0 ? null : Arrays.stream(args).map(String::valueOf).toArray();
        return SOURCE.getMessage(key, strings, supported(locale));
    }

    /** Message of an exception in the given language if it supports that, otherwise its own message. */
    public static String describe(Throwable error, Locale locale) {
        return error instanceof LocalizedMessage localized ? localized.localizedMessage(locale) : error.getMessage();
    }
}
