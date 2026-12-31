package de.atstck.controla.config;

import java.util.Locale;

/** {@link IllegalArgumentException} with a translatable user-facing message. */
public class LocalizedIllegalArgumentException extends IllegalArgumentException implements LocalizedMessage {

    private final String key;

    public LocalizedIllegalArgumentException(String key) {
        super(ApiMessages.get(Locale.GERMAN, key));
        this.key = key;
    }

    @Override
    public String localizedMessage(Locale locale) {
        return ApiMessages.get(locale, key);
    }
}
