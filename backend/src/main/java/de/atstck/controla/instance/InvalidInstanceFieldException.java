package de.atstck.controla.instance;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.config.LocalizedMessage;

import java.util.Locale;

/** A field of an instance is missing, too long or contains characters that cannot be stored. */
public class InvalidInstanceFieldException extends IllegalArgumentException implements LocalizedMessage {
    private final String code;
    private final String key;
    private final Object[] args;

    private InvalidInstanceFieldException(String code, String key, Object... args) {
        super(ApiMessages.get(Locale.GERMAN, key, args));
        this.code = code;
        this.key = key;
        this.args = args;
    }

    static InvalidInstanceFieldException name() {
        return new InvalidInstanceFieldException("invalid_name", "instance.invalidName");
    }

    static InvalidInstanceFieldException apiKey() {
        return new InvalidInstanceFieldException("invalid_api_key", "instance.invalidApiKey");
    }

    static InvalidInstanceFieldException nameCharacters() {
        return new InvalidInstanceFieldException("invalid_name", "instance.nameCharacters");
    }

    static InvalidInstanceFieldException nameTooLong(int max) {
        return new InvalidInstanceFieldException("invalid_name", "instance.nameTooLong", max);
    }

    static InvalidInstanceFieldException apiKeyCharacters() {
        return new InvalidInstanceFieldException("invalid_api_key", "instance.apiKeyCharacters");
    }

    static InvalidInstanceFieldException apiKeyTooLong(int max) {
        return new InvalidInstanceFieldException("invalid_api_key", "instance.apiKeyTooLong", max);
    }

    static InvalidInstanceFieldException baseUrlTooLong(int max) {
        return new InvalidInstanceFieldException("invalid_base_url", "instance.baseUrlTooLong", max);
    }

    public String getCode() {
        return code;
    }

    @Override
    public String localizedMessage(Locale locale) {
        return ApiMessages.get(locale, key, args);
    }
}
