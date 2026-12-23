package de.atstck.controla.services.models;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Provider model shutdown dates plus the knowledge needed to find the model of an n8n node
 * (see {@code model-shutdowns.json}). Immutable and validated: {@link #parse(String)} rejects malformed lists.
 */
public final class ModelShutdownList {

    public static final int SUPPORTED_SCHEMA_VERSION = 1;
    /** {@code effect}: calls to the model fail. */
    public static final String EFFECT_SHUTDOWN = "shutdown";
    /** {@code effect}: the provider answers with the replacement model, the workflow keeps running. */
    public static final String EFFECT_REROUTED = "rerouted";

    private static final ObjectMapper MAPPER = new ObjectMapper();

    public record Model(String provider, String id, List<String> aliases, LocalDate shutdownDate, String effect,
                        List<String> replacements, String source) {
    }

    public record DefaultModel(String sinceN8n, String model) {
    }

    /** Default models of a node type for the node versions {@code minTypeVersion..maxTypeVersion} ({@code null}: open end). */
    public record NodeDefault(String nodeType, BigDecimal minTypeVersion, BigDecimal maxTypeVersion,
                              List<DefaultModel> defaults) {
    }

    /** Model that is built into an operation of a node and cannot be changed. */
    public record FixedModel(String nodeType, String resource, String operation, String model) {
    }

    /**
     * Default models of one operation of a node, like {@link NodeDefault}. {@code defaultOperation}: the operation is
     * the default of its resource, so n8n may not store it.
     */
    public record OperationDefault(String nodeType, String resource, String operation, boolean defaultOperation,
                                   BigDecimal minTypeVersion, BigDecimal maxTypeVersion, List<DefaultModel> defaults) {
    }

    private final int schemaVersion;
    private final LocalDate updatedAt;
    private final List<Model> models;
    private final List<NodeDefault> nodeDefaults;
    private final List<FixedModel> fixedModels;
    private final List<OperationDefault> operationDefaults;
    private final Map<String, Model> byKey = new HashMap<>();
    private final Map<String, Model> byId = new HashMap<>();

    ModelShutdownList(int schemaVersion, LocalDate updatedAt, List<Model> models, List<NodeDefault> nodeDefaults,
                      List<FixedModel> fixedModels, List<OperationDefault> operationDefaults) {
        this.schemaVersion = schemaVersion;
        this.updatedAt = updatedAt;
        this.models = List.copyOf(models);
        this.nodeDefaults = List.copyOf(nodeDefaults);
        this.fixedModels = List.copyOf(fixedModels);
        this.operationDefaults = List.copyOf(operationDefaults);
        for (Model m : this.models) {
            byKey.putIfAbsent(key(m.provider(), m.id()), m);
            byId.putIfAbsent(m.id().toLowerCase(Locale.ROOT), m);
            for (String alias : m.aliases()) {
                byKey.putIfAbsent(key(m.provider(), alias), m);
                byId.putIfAbsent(alias.toLowerCase(Locale.ROOT), m);
            }
        }
    }

    public int schemaVersion() {
        return schemaVersion;
    }

    /** Date of the list ({@code updatedAt}). */
    public LocalDate updatedAt() {
        return updatedAt;
    }

    public List<Model> models() {
        return models;
    }

    public List<NodeDefault> nodeDefaults() {
        return nodeDefaults;
    }

    public List<FixedModel> fixedModels() {
        return fixedModels;
    }

    /** Optional section; empty if the list has none. */
    public List<OperationDefault> operationDefaults() {
        return operationDefaults;
    }

    /**
     * Entry for exactly this model id or one of its aliases (no partial matches: {@code gpt-4o} is not found in
     * {@code gpt-4o-mini}). A leading {@code models/} (Google) is ignored. {@code provider} may be {@code null}.
     */
    public Optional<Model> find(String provider, String modelId) {
        String id = normalize(modelId);
        if (id.isEmpty()) {
            return Optional.empty();
        }
        if (provider != null) {
            return Optional.ofNullable(byKey.get(key(provider, id)));
        }
        return Optional.ofNullable(byId.get(id));
    }

    /** Lower case, trimmed, without the Google prefix {@code models/}. */
    static String normalize(String modelId) {
        if (modelId == null) {
            return "";
        }
        String id = modelId.trim().toLowerCase(Locale.ROOT);
        return id.startsWith("models/") ? id.substring("models/".length()) : id;
    }

    private static String key(String provider, String id) {
        return provider.toLowerCase(Locale.ROOT) + "\u0000" + id.toLowerCase(Locale.ROOT);
    }

    /** @throws IllegalArgumentException the text is not a valid, supported list */
    public static ModelShutdownList parse(String json) {
        try {
            JsonNode root = MAPPER.readTree(json);
            if (root == null || !root.isObject()) {
                throw new IllegalArgumentException("not an object");
            }
            int schema = root.path("schemaVersion").asInt(-1);
            if (schema != SUPPORTED_SCHEMA_VERSION) {
                throw new IllegalArgumentException("unsupported schemaVersion");
            }
            LocalDate updatedAt = date(root.get("updatedAt"), "updatedAt");
            List<Model> models = new ArrayList<>();
            for (JsonNode n : array(root, "models")) {
                String effect = text(n, "effect");
                if (!Set.of(EFFECT_SHUTDOWN, EFFECT_REROUTED).contains(effect)) {
                    throw new IllegalArgumentException("unknown effect");
                }
                models.add(new Model(text(n, "provider").toLowerCase(Locale.ROOT), text(n, "id"),
                        strings(n, "aliases"), date(n.get("shutdownDate"), "shutdownDate"), effect,
                        strings(n, "replacements"), n.path("source").asText("")));
            }
            if (models.isEmpty()) {
                throw new IllegalArgumentException("no models");
            }
            List<NodeDefault> defaults = new ArrayList<>();
            for (JsonNode n : array(root, "nodeDefaults")) {
                defaults.add(new NodeDefault(text(n, "nodeType"), number(n, "minTypeVersion", true),
                        number(n, "maxTypeVersion", false), defaultModels(n)));
            }
            List<FixedModel> fixed = new ArrayList<>();
            for (JsonNode n : array(root, "fixedModels")) {
                fixed.add(new FixedModel(text(n, "nodeType"), text(n, "resource"), text(n, "operation"), text(n, "model")));
            }
            List<OperationDefault> operations = new ArrayList<>();
            if (root.has("operationDefaults")) {
                for (JsonNode n : array(root, "operationDefaults")) {
                    operations.add(new OperationDefault(text(n, "nodeType"), text(n, "resource"), text(n, "operation"),
                            n.path("defaultOperation").asBoolean(false), number(n, "minTypeVersion", true),
                            number(n, "maxTypeVersion", false), defaultModels(n)));
                }
            }
            return new ModelShutdownList(schema, updatedAt, models, defaults, fixed, operations);
        } catch (IOException e) {
            throw new IllegalArgumentException("invalid model shutdown list", e);
        }
    }

    private static List<DefaultModel> defaultModels(JsonNode parent) {
        List<DefaultModel> result = new ArrayList<>();
        for (JsonNode d : array(parent, "defaults")) {
            String since = text(d, "sinceN8n");
            if (N8nVersion.parse(since).isEmpty()) {
                throw new IllegalArgumentException("invalid sinceN8n");
            }
            result.add(new DefaultModel(since, text(d, "model")));
        }
        return result;
    }

    private static Iterable<JsonNode> array(JsonNode parent, String field) {
        JsonNode n = parent.get(field);
        if (n == null || !n.isArray()) {
            throw new IllegalArgumentException(field + " is not an array");
        }
        return n;
    }

    private static String text(JsonNode parent, String field) {
        JsonNode n = parent.get(field);
        if (n == null || !n.isTextual() || n.asText().isBlank()) {
            throw new IllegalArgumentException(field + " is missing");
        }
        return n.asText();
    }

    private static List<String> strings(JsonNode parent, String field) {
        List<String> result = new ArrayList<>();
        for (JsonNode n : array(parent, field)) {
            if (!n.isTextual() || n.asText().isBlank()) {
                throw new IllegalArgumentException(field + " contains an invalid value");
            }
            result.add(n.asText());
        }
        return result;
    }

    private static BigDecimal number(JsonNode parent, String field, boolean required) {
        JsonNode n = parent.get(field);
        if (n == null || n.isNull()) {
            if (required) {
                throw new IllegalArgumentException(field + " is missing");
            }
            return null;
        }
        if (!n.isNumber()) {
            throw new IllegalArgumentException(field + " is not a number");
        }
        return n.decimalValue();
    }

    private static LocalDate date(JsonNode n, String field) {
        if (n == null || !n.isTextual()) {
            throw new IllegalArgumentException(field + " is missing");
        }
        try {
            return LocalDate.parse(n.asText());
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException(field + " is not a date");
        }
    }
}
