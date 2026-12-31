package de.atstck.controla.services;

import de.atstck.controla.config.ApiMessages;
import de.atstck.controla.config.LocalizedMessage;

import java.util.Locale;

/** n8n could not be read for the service catalog. The message is safe to show to users. */
public class ServiceCatalogException extends RuntimeException implements LocalizedMessage {

    private final String key;

    public ServiceCatalogException(String message) {
        super(message);
        this.key = null;
    }

    private ServiceCatalogException(String message, String key) {
        super(message);
        this.key = key;
    }

    static ServiceCatalogException localized(String key) {
        return new ServiceCatalogException(ApiMessages.get(Locale.GERMAN, key), key);
    }

    @Override
    public String localizedMessage(Locale locale) {
        return key == null ? getMessage() : ApiMessages.get(locale, key);
    }
}
