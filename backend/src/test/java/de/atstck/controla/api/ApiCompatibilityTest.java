package de.atstck.controla.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;

/** The compatibility rule on small example descriptions. */
class ApiCompatibilityTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** GET/POST /api/things; request CreateThing (name required), response Thing (id, kind, note). */
    private static final String BASE = """
            {
              "openapi": "3.1.0",
              "paths": {
                "/api/things": {
                  "get": {
                    "parameters": [{"name": "kind", "in": "query", "required": false, "schema": {"type": "string"}}],
                    "responses": {"200": {"description": "OK", "content": {"*/*": {"schema": {"type": "array", "items": {"$ref": "#/components/schemas/Thing"}}}}}}
                  },
                  "post": {
                    "requestBody": {"required": true, "content": {"application/json": {"schema": {"$ref": "#/components/schemas/CreateThing"}}}},
                    "responses": {"200": {"description": "OK", "content": {"*/*": {"schema": {"$ref": "#/components/schemas/Thing"}}}}}
                  }
                },
                "/api/things/{id}": {
                  "delete": {"parameters": [{"name": "id", "in": "path", "required": true, "schema": {"type": "string"}}],
                             "responses": {"200": {"description": "OK"}}}
                }
              },
              "components": {"schemas": {
                "CreateThing": {"type": "object", "required": ["name"], "properties": {
                  "name": {"type": "string"},
                  "kind": {"type": "string", "enum": ["A", "B"]}}},
                "Thing": {"type": "object", "required": ["id"], "properties": {
                  "id": {"type": "string"},
                  "kind": {"type": "string", "enum": ["A", "B"]},
                  "note": {"type": "string"},
                  "parent": {"$ref": "#/components/schemas/Thing"}}}
              }}
            }
            """;

    private static JsonNode base() throws Exception {
        return MAPPER.readTree(BASE);
    }

    private static JsonNode changed(Consumer<ObjectNode> change) throws Exception {
        ObjectNode copy = (ObjectNode) base();
        change.accept(copy);
        return copy;
    }

    private static ObjectNode schema(ObjectNode doc, String name) {
        return (ObjectNode) doc.at("/components/schemas/" + name);
    }

    private static ApiCompatibility.Verdict verdict(JsonNode current, BreakingChange... allowed) throws Exception {
        return ApiCompatibility.verdict(base(), current, List.of(allowed));
    }

    @Test
    void unchangedApiIsGreen() throws Exception {
        assertThat(verdict(base()).outcome()).isEqualTo(ApiCompatibility.Outcome.UNCHANGED);
    }

    @Test
    void orderOfKeysAndRequiredDoesNotMatter() throws Exception {
        JsonNode reordered = changed(doc -> ((ObjectNode) schema(doc, "CreateThing")).putArray("required").add("name"));

        assertThat(verdict(reordered).outcome()).isEqualTo(ApiCompatibility.Outcome.UNCHANGED);
    }

    @Test
    void additionalOptionalFieldNeedsRewrite() throws Exception {
        JsonNode current = changed(doc -> {
            ((ObjectNode) schema(doc, "CreateThing").get("properties")).putObject("color").put("type", "string");
            ((ObjectNode) schema(doc, "Thing").get("properties")).putObject("createdAt").put("type", "string");
        });

        ApiCompatibility.Verdict verdict = verdict(current);

        assertThat(verdict.outcome()).isEqualTo(ApiCompatibility.Outcome.REWRITE_NEEDED);
        assertThat(verdict.breaks()).isEmpty();
    }

    @Test
    void newPathMethodAndEnumValueNeedRewrite() throws Exception {
        JsonNode current = changed(doc -> {
            ((ObjectNode) doc.get("paths")).putObject("/api/other").putObject("get").putObject("responses");
        });
        // a new method on an existing path and a new enum value
        ((ObjectNode) current.at("/paths").get("/api/things/{id}")).putObject("put").putObject("responses");
        ((com.fasterxml.jackson.databind.node.ArrayNode) schema((ObjectNode) current, "Thing").at("/properties/kind/enum")).add("C");

        ApiCompatibility.Verdict verdict = verdict(current);

        assertThat(verdict.outcome()).isEqualTo(ApiCompatibility.Outcome.REWRITE_NEEDED);
    }

    @Test
    void removedFieldInResponseAndRequestIsABreak() throws Exception {
        JsonNode current = changed(doc -> {
            ((ObjectNode) schema(doc, "Thing").get("properties")).remove("note");
            ((ObjectNode) schema(doc, "CreateThing").get("properties")).remove("kind");
        });

        ApiCompatibility.Verdict verdict = verdict(current);

        assertThat(verdict.outcome()).isEqualTo(ApiCompatibility.Outcome.BROKEN);
        assertThat(verdict.breaks().stream().map(ApiCompatibility.Break::toString)).contains(
                "GET /api/things: response 200[]: field 'note' removed",
                "POST /api/things: request body: field 'kind' removed");
    }

    @Test
    void removedEnumValueIsABreak() throws Exception {
        JsonNode current = changed(doc -> {
            ((com.fasterxml.jackson.databind.node.ArrayNode) schema(doc, "Thing").at("/properties/kind/enum")).remove(1);
        });

        ApiCompatibility.Verdict verdict = verdict(current);

        assertThat(verdict.outcome()).isEqualTo(ApiCompatibility.Outcome.BROKEN);
        assertThat(verdict.breaks()).extracting(ApiCompatibility.Break::message).anyMatch(m -> m.contains("enum value \"B\" removed"));
    }

    @Test
    void newRequiredFieldInRequestIsABreak() throws Exception {
        JsonNode current = changed(doc -> {
            ((ObjectNode) schema(doc, "CreateThing").get("properties")).putObject("color").put("type", "string");
            ((com.fasterxml.jackson.databind.node.ArrayNode) schema(doc, "CreateThing").get("required")).add("color");
        });

        ApiCompatibility.Verdict verdict = verdict(current);

        assertThat(verdict.outcome()).isEqualTo(ApiCompatibility.Outcome.BROKEN);
        assertThat(verdict.breaks()).extracting(ApiCompatibility.Break::message).anyMatch(m -> m.contains("new required field 'color'"));
    }

    @Test
    void newRequiredFieldInResponseIsNotABreak() throws Exception {
        JsonNode current = changed(doc -> {
            ((ObjectNode) schema(doc, "Thing").get("properties")).putObject("createdAt").put("type", "string");
            ((com.fasterxml.jackson.databind.node.ArrayNode) schema(doc, "Thing").get("required")).add("createdAt");
        });

        assertThat(verdict(current).outcome()).isEqualTo(ApiCompatibility.Outcome.REWRITE_NEEDED);
    }

    @Test
    void removedPathMethodAndParameterAreBreaks() throws Exception {
        JsonNode current = changed(doc -> {
            ((ObjectNode) doc.get("paths")).remove("/api/things/{id}");
            ((ObjectNode) doc.at("/paths").get("/api/things")).remove("post");
            ((ObjectNode) doc.at("/paths").get("/api/things").at("/get")).remove("parameters");
        });

        assertThat(verdict(current).breaks()).extracting(ApiCompatibility.Break::toString).contains(
                "/api/things/{id}: path removed",
                "POST /api/things: method removed",
                "GET /api/things: parameter 'kind' (query) removed");
    }

    @Test
    void changedTypeAndNewRequiredParameterAreBreaks() throws Exception {
        JsonNode current = changed(doc -> {
            ((ObjectNode) schema(doc, "Thing").at("/properties/id")).put("type", "integer");
            ((com.fasterxml.jackson.databind.node.ArrayNode) doc.at("/paths").get("/api/things").at("/get/parameters"))
                    .addObject().put("name", "page").put("in", "query").put("required", true).putObject("schema").put("type", "integer");
        });

        assertThat(verdict(current).breaks()).extracting(ApiCompatibility.Break::message).anyMatch(m -> m.contains("type changed from 'string' to 'integer'"))
                .anyMatch(m -> m.contains("new required parameter 'page'"));
    }

    @Test
    void breakListedInBreakingChangesIsAllowed() throws Exception {
        JsonNode current = changed(doc -> ((ObjectNode) schema(doc, "Thing").get("properties")).remove("note"));
        BreakingChange entry = new BreakingChange(LocalDate.of(2027, 1, 15), null, "/api/things", "note entfällt", "things.v2");

        ApiCompatibility.Verdict verdict = verdict(current, entry);

        assertThat(verdict.breaks()).isEmpty();
        assertThat(verdict.allowedBreaks()).hasSize(2); // Thing is returned by GET and POST
        // Still a changed API: the checked-in file has to be rewritten.
        assertThat(verdict.outcome()).isEqualTo(ApiCompatibility.Outcome.REWRITE_NEEDED);
    }

    @Test
    void entryForAnotherPathOrMethodDoesNotAllow() throws Exception {
        JsonNode current = changed(doc -> ((ObjectNode) schema(doc, "Thing").get("properties")).remove("note"));

        assertThat(verdict(current, new BreakingChange(LocalDate.of(2027, 1, 15), null, "/api/other", "r", "k")).outcome())
                .isEqualTo(ApiCompatibility.Outcome.BROKEN);
        assertThat(verdict(current, new BreakingChange(LocalDate.of(2027, 1, 15), "POST", "/api/things", "r", "k")).outcome())
                .isEqualTo(ApiCompatibility.Outcome.BROKEN);
    }
}
