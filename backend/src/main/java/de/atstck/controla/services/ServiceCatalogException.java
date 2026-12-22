package de.atstck.controla.services;

/** n8n could not be read for the service catalog. The message is safe to show to users. */
public class ServiceCatalogException extends RuntimeException {
    public ServiceCatalogException(String message) {
        super(message);
    }
}
