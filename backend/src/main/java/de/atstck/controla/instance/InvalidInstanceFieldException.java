package de.atstck.controla.instance;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.config.LocalizedMessage;

import java.util.Locale;

/** A required field of an instance is missing or blank. */
public class InvalidInstanceFieldException extends IllegalArgumentException implements LocalizedMessage {
    private final String code;
    private final String key;

    private InvalidInstanceFieldException(String code, String key) {
        super(ApiMessages.get(Locale.GERMAN, key));
        this.code = code;
        this.key = key;
    }

    static InvalidInstanceFieldException name() {
        return new InvalidInstanceFieldException("invalid_name", "instance.invalidName");
    }

    static InvalidInstanceFieldException apiKey() {
        return new InvalidInstanceFieldException("invalid_api_key", "instance.invalidApiKey");
    }

    public String getCode() {
        return code;
    }

    @Override
    public String localizedMessage(Locale locale) {
        return ApiMessages.get(locale, key);
    }
}
