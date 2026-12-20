package de.atstck.controla.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

/**
 * Compares two OpenAPI descriptions under the rule "change the API only additively" (the frontend is
 * rolled out independently of the backend and can be newer or older than it):
 * <ul>
 *   <li>allowed: new paths, methods, optional request fields, response fields, enum values;</li>
 *   <li>a break: removed paths, methods, parameters, fields or enum values, changed types, response
 *       fields that are no longer guaranteed, and new required parameters, request bodies or request fields.</li>
 * </ul>
 */
final class ApiCompatibility {

    private static final List<String> METHODS = List.of("get", "put", "post", "delete", "options", "head", "patch", "trace");
    private static final List<String> COMBINATORS = List.of("allOf", "anyOf", "oneOf");

    private ApiCompatibility() {
    }

    /** A break of the old API; {@code method} is {@code null} when the whole path is affected. */
    record Break(String method, String path, String message) {
        @Override
        public String toString() {
            return (method == null ? "" : method + " ") + path + ": " + message;
        }
    }

    enum Outcome {
        /** Same description. */
        UNCHANGED,
        /** Only additions (or breaks allowed in breaking-changes.md): the checked-in file must be rewritten. */
        REWRITE_NEEDED,
        /** Breaks that are not allowed. */
        BROKEN
    }

    record Verdict(Outcome outcome, List<Break> breaks, List<Break> allowedBreaks) {
    }

    static Verdict verdict(JsonNode snapshot, JsonNode current, List<BreakingChange> allowed) {
        List<Break> all = new Comparison(snapshot, current).run();
        List<Break> unallowed = new ArrayList<>();
        List<Break> permitted = new ArrayList<>();
        for (Break b : all) {
            if (allowed.stream().anyMatch(a -> a.allows(b.method(), b.path()))) {
                permitted.add(b);
            } else {
                unallowed.add(b);
            }
        }
        Outcome outcome = !unallowed.isEmpty() ? Outcome.BROKEN
                : canonical(snapshot).equals(canonical(current)) ? Outcome.UNCHANGED : Outcome.REWRITE_NEEDED;
        return new Verdict(outcome, List.copyOf(unallowed), List.copyOf(permitted));
    }

    /**
     * The form that is written to and compared with the checked-in file: object keys sorted, and the
     * arrays whose order carries no meaning ({@code required}, {@code tags}) sorted as well, so the file
     * does not depend on reflection order or the JVM.
     */
    static JsonNode canonical(JsonNode node) {
        if (node.isObject()) {
            TreeMap<String, JsonNode> sorted = new TreeMap<>();
            node.fields().forEachRemaining(e -> sorted.put(e.getKey(), canonical(e.getValue())));
            ObjectNode result = JsonNodeFactory.instance.objectNode();
            sorted.forEach((key, value) -> result.set(key, sortedIfUnordered(key, value)));
            return result;
        }
        if (node.isArray()) {
            ArrayNode result = JsonNodeFactory.instance.arrayNode();
            node.forEach(child -> result.add(canonical(child)));
            return result;
        }
        return node;
    }

    private static JsonNode sortedIfUnordered(String key, JsonNode value) {
        if (!value.isArray() || !(key.equals("required") || key.equals("tags"))) {
            return value;
        }
        TreeSet<String> sorted = new TreeSet<>();
        for (JsonNode child : value) {
            if (!child.isTextual()) {
                return value;
            }
            sorted.add(child.asText());
        }
        ArrayNode result = JsonNodeFactory.instance.arrayNode();
        sorted.forEach(result::add);
        return result;
    }

    private enum Direction { REQUEST, RESPONSE }

    /** A pair of schemas already compared for an operation; the schemas count by identity, so a recursive type ends the walk. */
    private record Visit(String operation, JsonNode oldSchema, JsonNode newSchema, Direction direction) {
        @Override
        public boolean equals(Object other) {
            return other instanceof Visit v && operation.equals(v.operation) && oldSchema == v.oldSchema
                    && newSchema == v.newSchema && direction == v.direction;
        }

        @Override
        public int hashCode() {
            return java.util.Objects.hash(operation, System.identityHashCode(oldSchema), System.identityHashCode(newSchema), direction);
        }
    }

    private static final class Comparison {
        private final JsonNode oldDoc;
        private final JsonNode newDoc;
        private final List<Break> breaks = new ArrayList<>();
        private final Set<Visit> visited = new HashSet<>();

        Comparison(JsonNode oldDoc, JsonNode newDoc) {
            this.oldDoc = oldDoc;
            this.newDoc = newDoc;
        }

        List<Break> run() {
            JsonNode oldPaths = oldDoc.path("paths");
            JsonNode newPaths = newDoc.path("paths");
            for (var path : iterable(oldPaths.fieldNames())) {
                JsonNode newPath = newPaths.get(path);
                if (newPath == null) {
                    breaks.add(new Break(null, path, "path removed"));
                    continue;
                }
                for (String method : METHODS) {
                    JsonNode oldOperation = oldPaths.get(path).get(method);
                    if (oldOperation == null) {
                        continue;
                    }
                    JsonNode newOperation = newPath.get(method);
                    String upper = method.toUpperCase(Locale.ROOT);
                    if (newOperation == null) {
                        breaks.add(new Break(upper, path, "method removed"));
                    } else {
                        compareOperation(upper, path, oldOperation, newOperation);
                    }
                }
            }
            return breaks;
        }

        private void compareOperation(String method, String path, JsonNode oldOp, JsonNode newOp) {
            compareParameters(method, path, oldOp, newOp);
            compareRequestBody(method, path, oldOp.get("requestBody"), newOp.get("requestBody"));
            JsonNode newResponses = newOp.path("responses");
            for (var status : iterable(oldOp.path("responses").fieldNames())) {
                JsonNode newResponse = newResponses.get(status);
                if (newResponse == null) {
                    breaks.add(new Break(method, path, "response " + status + " removed"));
                    continue;
                }
                compareContent(method, path, "response " + status, oldOp.path("responses").get(status).path("content"),
                        newResponse.path("content"), Direction.RESPONSE);
            }
        }

        private void compareParameters(String method, String path, JsonNode oldOp, JsonNode newOp) {
            for (JsonNode oldParam : oldOp.path("parameters")) {
                String where = "parameter '" + oldParam.path("name").asText() + "' (" + oldParam.path("in").asText() + ")";
                JsonNode newParam = findParameter(newOp.path("parameters"), oldParam);
                if (newParam == null) {
                    breaks.add(new Break(method, path, where + " removed"));
                } else {
                    if (newParam.path("required").asBoolean(false) && !oldParam.path("required").asBoolean(false)) {
                        breaks.add(new Break(method, path, where + " is now required"));
                    }
                    compareSchema(method, path, where, oldParam.get("schema"), newParam.get("schema"), Direction.REQUEST);
                }
            }
            for (JsonNode newParam : newOp.path("parameters")) {
                if (newParam.path("required").asBoolean(false) && findParameter(oldOp.path("parameters"), newParam) == null) {
                    breaks.add(new Break(method, path, "new required parameter '" + newParam.path("name").asText()
                            + "' (" + newParam.path("in").asText() + ")"));
                }
            }
        }

        private JsonNode findParameter(JsonNode parameters, JsonNode wanted) {
            for (JsonNode candidate : parameters) {
                if (candidate.path("name").asText().equals(wanted.path("name").asText())
                        && candidate.path("in").asText().equals(wanted.path("in").asText())) {
                    return candidate;
                }
            }
            return null;
        }

        private void compareRequestBody(String method, String path, JsonNode oldBody, JsonNode newBody) {
            if (oldBody == null) {
                if (newBody != null && newBody.path("required").asBoolean(false)) {
                    breaks.add(new Break(method, path, "new required request body"));
                }
                return;
            }
            if (newBody == null) {
                breaks.add(new Break(method, path, "request body removed"));
                return;
            }
            if (newBody.path("required").asBoolean(false) && !oldBody.path("required").asBoolean(false)) {
                breaks.add(new Break(method, path, "request body is now required"));
            }
            compareContent(method, path, "request body", oldBody.path("content"), newBody.path("content"), Direction.REQUEST);
        }

        private void compareContent(String method, String path, String where, JsonNode oldContent, JsonNode newContent, Direction direction) {
            for (var mediaType : iterable(oldContent.fieldNames())) {
                JsonNode newMedia = newContent.get(mediaType);
                if (newMedia == null && mediaType.equals("*/*") && newContent.size() > 0) {
                    newMedia = newContent.elements().next(); // unspecific type became specific
                }
                if (newMedia == null && newContent.has("*/*")) {
                    newMedia = newContent.get("*/*"); // specific type became unspecific
                }
                if (newMedia == null) {
                    breaks.add(new Break(method, path, where + ": media type " + mediaType + " removed"));
                    continue;
                }
                compareSchema(method, path, where, oldContent.get(mediaType).get("schema"), newMedia.get("schema"), direction);
            }
        }

        /** @param where human-readable location, extended with the field names on the way down */
        private void compareSchema(String method, String path, String where, JsonNode oldRaw, JsonNode newRaw, Direction direction) {
            if (oldRaw == null) {
                return;
            }
            if (newRaw == null) {
                breaks.add(new Break(method, path, where + ": schema removed"));
                return;
            }
            JsonNode oldSchema = resolve(oldDoc, oldRaw);
            JsonNode newSchema = resolve(newDoc, newRaw);
            if (!visited.add(new Visit(method + " " + path, oldSchema, newSchema, direction))) {
                return; // recursive type
            }

            Set<String> oldTypes = types(oldSchema);
            Set<String> newTypes = types(newSchema);
            if (!oldTypes.isEmpty() && !oldTypes.equals(newTypes)) {
                breaks.add(new Break(method, path, where + ": type changed from " + describe(oldTypes) + " to " + describe(newTypes)));
                return;
            }
            String oldFormat = oldSchema.path("format").asText("");
            String newFormat = newSchema.path("format").asText("");
            if (!oldFormat.equals(newFormat) && !oldTypes.isEmpty()) {
                breaks.add(new Break(method, path, where + ": format changed from '" + oldFormat + "' to '" + newFormat + "'"));
            }

            compareEnum(method, path, where, oldSchema, newSchema, direction);

            JsonNode oldProps = oldSchema.path("properties");
            JsonNode newProps = newSchema.path("properties");
            for (var name : iterable(oldProps.fieldNames())) {
                if (!newProps.has(name)) {
                    breaks.add(new Break(method, path, where + ": field '" + name + "' removed"));
                } else {
                    compareSchema(method, path, where + "." + name, oldProps.get(name), newProps.get(name), direction);
                }
            }
            compareRequired(method, path, where, oldSchema, newSchema, oldProps, newProps, direction);

            compareSchema(method, path, where + "[]", oldSchema.get("items"), newSchema.get("items"), direction);
            if (oldSchema.path("additionalProperties").isObject()) {
                compareSchema(method, path, where + ".*", oldSchema.get("additionalProperties"), newSchema.get("additionalProperties"), direction);
            }
            for (String combinator : COMBINATORS) {
                JsonNode oldParts = oldSchema.path(combinator);
                JsonNode newParts = newSchema.path(combinator);
                if (oldParts.isArray() && oldParts.size() > newParts.size()) {
                    breaks.add(new Break(method, path, where + ": " + combinator + " lost alternatives"));
                    continue;
                }
                for (int i = 0; i < oldParts.size(); i++) {
                    compareSchema(method, path, where + "(" + combinator + " " + i + ")", oldParts.get(i), newParts.get(i), direction);
                }
            }
        }

        private void compareEnum(String method, String path, String where, JsonNode oldSchema, JsonNode newSchema, Direction direction) {
            JsonNode oldEnum = oldSchema.get("enum");
            JsonNode newEnum = newSchema.get("enum");
            if (oldEnum == null) {
                if (newEnum != null && direction == Direction.REQUEST) {
                    breaks.add(new Break(method, path, where + ": values are now restricted to an enum"));
                }
                return;
            }
            if (newEnum == null) {
                return; // every value is allowed now
            }
            Set<JsonNode> remaining = new HashSet<>();
            newEnum.forEach(remaining::add);
            for (JsonNode value : oldEnum) {
                if (!remaining.contains(value)) {
                    breaks.add(new Break(method, path, where + ": enum value " + value + " removed"));
                }
            }
        }

        private void compareRequired(String method, String path, String where, JsonNode oldSchema, JsonNode newSchema,
                                     JsonNode oldProps, JsonNode newProps, Direction direction) {
            Set<String> oldRequired = names(oldSchema.path("required"));
            Set<String> newRequired = names(newSchema.path("required"));
            if (direction == Direction.REQUEST) {
                for (String name : newRequired) {
                    if (!oldRequired.contains(name)) {
                        boolean isNew = !oldProps.has(name);
                        breaks.add(new Break(method, path, where + ": " + (isNew ? "new required field '" : "field now required '") + name + "'"));
                    }
                }
            } else {
                for (String name : oldRequired) {
                    if (!newRequired.contains(name) && newProps.has(name)) {
                        breaks.add(new Break(method, path, where + ": field '" + name + "' is no longer always present"));
                    }
                }
            }
        }

        private static JsonNode resolve(JsonNode doc, JsonNode schema) {
            JsonNode current = schema;
            for (int depth = 0; depth < 32 && current.has("$ref"); depth++) {
                String ref = current.get("$ref").asText();
                JsonNode target = ref.startsWith("#") ? doc.at(ref.substring(1)) : null;
                if (target == null || target.isMissingNode()) {
                    return current;
                }
                current = target;
            }
            return current;
        }

        private static Set<String> types(JsonNode schema) {
            Set<String> result = new TreeSet<>();
            JsonNode type = schema.get("type");
            if (type == null) {
                return result;
            }
            if (type.isArray()) {
                type.forEach(t -> result.add(t.asText()));
            } else {
                result.add(type.asText());
            }
            return result;
        }

        private static Set<String> names(JsonNode array) {
            Set<String> result = new TreeSet<>();
            array.forEach(n -> result.add(n.asText()));
            return result;
        }

        private static String describe(Set<String> types) {
            return types.isEmpty() ? "'untyped'" : "'" + String.join("|", types) + "'";
        }

        private static Iterable<String> iterable(java.util.Iterator<String> iterator) {
            List<String> list = new ArrayList<>();
            iterator.forEachRemaining(list::add);
            return list;
        }
    }
}
