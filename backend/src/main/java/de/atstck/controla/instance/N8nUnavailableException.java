package de.atstck.controla.instance;

/** An interactive request to n8n failed, so the requested data is unknown (not empty). */
public class N8nUnavailableException extends RuntimeException {
    public N8nUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
