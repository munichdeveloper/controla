package de.atstck.controla.config;

import java.util.Locale;

/** {@link IllegalStateException} with a translatable user-facing message. */
public class LocalizedIllegalStateException extends IllegalStateException implements LocalizedMessage {

    private final String key;

    public LocalizedIllegalStateException(String key) {
        super(ApiMessages.get(Locale.GERMAN, key));
        this.key = key;
    }

    @Override
    public String localizedMessage(Locale locale) {
        return ApiMessages.get(locale, key);
    }
}
