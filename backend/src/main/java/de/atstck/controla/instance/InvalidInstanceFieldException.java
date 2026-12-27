package de.atstck.controla.instance;

/** A required field of an instance is missing or blank. */
public class InvalidInstanceFieldException extends IllegalArgumentException {
    private final String code;

    private InvalidInstanceFieldException(String code, String message) {
        super(message);
        this.code = code;
    }

    static InvalidInstanceFieldException name() {
        return new InvalidInstanceFieldException("invalid_name", "Bitte einen Namen eingeben.");
    }

    static InvalidInstanceFieldException apiKey() {
        return new InvalidInstanceFieldException("invalid_api_key", "Bitte einen API-Key eingeben.");
    }

    public String getCode() {
        return code;
    }
}
