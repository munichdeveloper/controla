package de.atstck.controla.instance;

/** The base URL of an instance is not an absolute http(s) URL with a host. */
public class InvalidBaseUrlException extends IllegalArgumentException {
    public InvalidBaseUrlException() {
        super("Ungültige Base URL. Erlaubt sind nur vollständige http- oder https-URLs mit Host, "
                + "z. B. https://n8n.example.com.");
    }
}
