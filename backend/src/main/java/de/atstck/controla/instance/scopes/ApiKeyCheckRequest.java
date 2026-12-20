package de.atstck.controla.instance.scopes;

/**
 * Request of {@code POST /api/instances/api-key-check}.
 * An empty {@code apiKey} together with an {@code instanceId} selects the stored key of that instance.
 */
public record ApiKeyCheckRequest(String baseUrl, String apiKey, String instanceId) {

    /** Never print the key, e.g. through logging of the request object. */
    @Override
    public String toString() {
        return "ApiKeyCheckRequest[baseUrl=" + baseUrl + ", apiKey=***, instanceId=" + instanceId + "]";
    }
}
