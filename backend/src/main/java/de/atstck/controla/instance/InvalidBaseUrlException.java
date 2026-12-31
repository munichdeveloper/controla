package de.atstck.controla.instance;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.config.LocalizedMessage;

import java.util.Locale;

/** The base URL of an instance is not an absolute http(s) URL with a host. */
public class InvalidBaseUrlException extends IllegalArgumentException implements LocalizedMessage {
    public InvalidBaseUrlException() {
        super(ApiMessages.get(Locale.GERMAN, "instance.invalidBaseUrl"));
    }

    @Override
    public String localizedMessage(Locale locale) {
        return ApiMessages.get(locale, "instance.invalidBaseUrl");
    }
}
