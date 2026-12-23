package de.atstck.controla.services.models;

import de.atstck.controla.testing.MutableClock;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.RestTemplate;

import java.net.URI;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AiModelDetectorTest {

    private static final String LIST = """
            {"schemaVersion": 1, "updatedAt": "2999-01-01",
             "models": [
               {"provider": "openai", "id": "gpt-4o", "aliases": [], "shutdownDate": "2027-01-14", "effect": "shutdown",
                "replacements": ["gpt-6-luna"], "source": "x"},
               {"provider": "openai", "id": "gpt-4o-mini", "aliases": [], "shutdownDate": "2027-06-01", "effect": "rerouted",
                "replacements": ["gpt-6-terra"], "source": "x"},
               {"provider": "openai", "id": "gpt-4.1-mini", "aliases": [], "shutdownDate": "2027-01-14", "effect": "shutdown",
                "replacements": [], "source": "x"},
               {"provider": "openai", "id": "whisper-1", "aliases": [], "shutdownDate": "2027-02-26", "effect": "shutdown",
                "replacements": ["gpt-transcribe"], "source": "x"},
               {"provider": "openai", "id": "o1", "aliases": [], "shutdownDate": "2027-03-01", "effect": "shutdown",
                "replacements": [], "source": "x"},
               {"provider": "anthropic", "id": "claude-sonnet-4-5-20250929", "aliases": ["claude-sonnet-4-5"],
                "shutdownDate": "2027-05-01", "effect": "shutdown", "replacements": ["claude-sonnet-5"], "source": "x"},
               {"provider": "google", "id": "gemini-2.5-flash", "aliases": [], "shutdownDate": "2027-07-01",
                "effect": "shutdown", "replacements": [], "source": "x"}],
             "nodeDefaults": [
               {"nodeType": "@n8n/n8n-nodes-langchain.lmChatOpenAi", "minTypeVersion": 1.2, "maxTypeVersion": null,
                "defaults": [{"sinceN8n": "1.76.0", "model": "gpt-4o-mini"}, {"sinceN8n": "1.98.0", "model": "gpt-4.1-mini"}]}],
             "fixedModels": [
               {"nodeType": "@n8n/n8n-nodes-langchain.openAi", "resource": "audio", "operation": "transcribe", "model": "whisper-1"}]}""";

    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-22T10:00:00Z"));
    private final List<ObservedModelProvider.ObservedModel> observed = new ArrayList<>();
    private final ObservedModelProvider observedProvider = new ObservedModelProvider() {
        @Override
        public Collection<ObservedModel> observedFor(String instanceId) {
            return "i1".equals(instanceId) ? observed : List.of();
        }
    };
    private final AiModelDetector detector;

    @SuppressWarnings("unchecked")
    AiModelDetectorTest() {
        RestTemplate rest = mock(RestTemplate.class);
        when(rest.exchange(any(URI.class), eq(HttpMethod.GET), any(HttpEntity.class), eq(String.class)))
                .thenReturn(ResponseEntity.ok(LIST));
        detector = new AiModelDetector(new ModelShutdownService(rest, true, "https://lists.example.com/x.json", clock),
                observedProvider, clock);
    }

    private static Map<String, Object> node(String name, String type, Object typeVersion, Map<String, Object> params) {
        return Map.of("name", name, "type", type, "typeVersion", typeVersion, "parameters", params);
    }

    private static Map<String, Object> workflow(Object... nodes) {
        return Map.of("id", "w1", "name", "Flow", "active", true, "nodes", List.of(nodes));
    }

    private List<AiModelFinding> detect(String n8nVersion, Map<String, Object>... workflows) {
        return detector.detect("i1", n8nVersion, List.of(workflows));
    }

    private AiModelFinding single(String n8nVersion, Object node) {
        List<AiModelFinding> findings = detect(n8nVersion, workflow(node));
        assertThat(findings).hasSize(1);
        return findings.get(0);
    }

    private static final String OPENAI_CHAT = "@n8n/n8n-nodes-langchain.lmChatOpenAi";

    @Test
    void certainModelInNode() {
        AiModelFinding f = single("1.100.0", node("Chat", OPENAI_CHAT, 1.2, Map.of("model", "gpt-4o")));

        assertThat(f.level()).isEqualTo(AiModelLevel.CERTAIN);
        assertThat(f.reason()).isEqualTo(AiModelReason.MODEL_IN_NODE);
        assertThat(f.workflowId()).isEqualTo("w1");
        assertThat(f.workflowName()).isEqualTo("Flow");
        assertThat(f.workflowActive()).isTrue();
        assertThat(f.nodeName()).isEqualTo("Chat");
        assertThat(f.nodeType()).isEqualTo(OPENAI_CHAT);
        assertThat(f.provider()).isEqualTo("openai");
        assertThat(f.model()).isEqualTo("gpt-4o");
        assertThat(f.shutdownDate()).hasToString("2027-01-14");
        assertThat(f.daysUntilShutdown()).isEqualTo(23);
        assertThat(f.effect()).isEqualTo("shutdown");
        assertThat(f.replacements()).containsExactly("gpt-6-luna");
    }

    @Test
    void partialModelNameDoesNotMatchLongerId() {
        AiModelFinding f = single("1.100.0", node("Chat", OPENAI_CHAT, 1.2, Map.of("model", "gpt-4o-mini")));

        assertThat(f.model()).isEqualTo("gpt-4o-mini");
        assertThat(f.shutdownDate()).hasToString("2027-06-01");
        assertThat(f.effect()).isEqualTo("rerouted");
        // a shorter id is not found in a longer name either
        AiModelFinding g = single("1.100.0", node("Chat", OPENAI_CHAT, 1.2, Map.of("model", "gpt-4o-mini-2024-07-18")));
        assertThat(g.shutdownDate()).isNull();
    }

    @Test
    void modelWithoutListEntryHasNoDateAndIsNotSafe() {
        AiModelFinding f = single("1.100.0", node("Chat", OPENAI_CHAT, 1.2, Map.of("model", "gpt-9-unknown")));

        assertThat(f.level()).isEqualTo(AiModelLevel.CERTAIN);
        assertThat(f.shutdownDate()).isNull();
        assertThat(f.daysUntilShutdown()).isNull();
        assertThat(f.effect()).isNull();
        assertThat(f.replacements()).isEmpty();
        assertThat(AiModelsDto.Summary.of(List.of(f)).noDeadlineKnown()).isEqualTo(1);
    }

    @Test
    void modelAsObjectWithValueAndAliasAndGooglePrefix() {
        AiModelFinding f = single("1.100.0", node("Claude", "@n8n/n8n-nodes-langchain.lmChatAnthropic", 1.3,
                Map.of("model", Map.of("__rl", true, "mode", "list", "value", "claude-sonnet-4-5"))));
        assertThat(f.provider()).isEqualTo("anthropic");
        assertThat(f.shutdownDate()).hasToString("2027-05-01");

        AiModelFinding g = single("1.100.0", node("Gemini", "@n8n/n8n-nodes-langchain.lmChatGoogleGemini", 1,
                Map.of("modelName", "models/gemini-2.5-flash")));
        assertThat(g.provider()).isEqualTo("google");
        assertThat(g.model()).isEqualTo("gemini-2.5-flash");
        assertThat(g.shutdownDate()).hasToString("2027-07-01");
    }

    @Test
    void expressionIsCheckWithHints() {
        AiModelFinding f = single("1.100.0", node("Chat", OPENAI_CHAT, 1.2,
                Map.of("model", "={{ $json.premium ? 'gpt-4o' : 'gpt-4o-mini' }}")));

        assertThat(f.level()).isEqualTo(AiModelLevel.CHECK);
        assertThat(f.reason()).isEqualTo(AiModelReason.EXPRESSION);
        assertThat(f.model()).isNull();
        assertThat(f.shutdownDate()).isNull();
        assertThat(f.hints()).extracting(AiModelFinding.Hint::model).containsExactly("gpt-4o", "gpt-4o-mini");
        assertThat(f.hints().get(0).shutdownDate()).hasToString("2027-01-14");
    }

    @Test
    void missingModelOnOldN8nUsesOldDefault() {
        AiModelFinding f = single("1.80.0", node("Chat", OPENAI_CHAT, 1.2, Map.of()));

        assertThat(f.level()).isEqualTo(AiModelLevel.LIKELY);
        assertThat(f.reason()).isEqualTo(AiModelReason.NODE_DEFAULT_MODEL);
        assertThat(f.model()).isEqualTo("gpt-4o-mini");
        assertThat(f.shutdownDate()).hasToString("2027-06-01");
    }

    @Test
    void missingModelOnNewN8nUsesNewDefault() {
        AiModelFinding f = single("2.1.0", node("Chat", OPENAI_CHAT, 1.2, Map.of()));

        assertThat(f.level()).isEqualTo(AiModelLevel.LIKELY);
        assertThat(f.model()).isEqualTo("gpt-4.1-mini");
        assertThat(f.shutdownDate()).hasToString("2027-01-14");
    }

    @Test
    void bundledListSwitchesOpenAiChatDefaultAt3_5_5() {
        // the shipped model-shutdowns.json, refresh disabled
        AiModelDetector bundled = new AiModelDetector(
                new ModelShutdownService(mock(RestTemplate.class), false, "https://lists.example.com/x.json", clock),
                observedProvider, clock);
        Map<String, Object> chat = node("Chat", OPENAI_CHAT, 1.2, Map.of());

        AiModelFinding before = bundled.detect("i1", "3.5.4", List.of(workflow(chat))).get(0);
        assertThat(before.level()).isEqualTo(AiModelLevel.LIKELY);
        assertThat(before.model()).isEqualTo("gpt-5-mini");

        AiModelFinding since = bundled.detect("i1", "3.5.5", List.of(workflow(chat))).get(0);
        assertThat(since.level()).isEqualTo(AiModelLevel.LIKELY);
        assertThat(since.model()).isEqualTo("gpt-6.1-terra");
    }

    private static final String OPENAI = "@n8n/n8n-nodes-langchain.openAi";

    /** Detector on the shipped model-shutdowns.json, refresh disabled. */
    private AiModelDetector bundledDetector() {
        return new AiModelDetector(
                new ModelShutdownService(mock(RestTemplate.class), false, "https://lists.example.com/x.json", clock),
                observedProvider, clock);
    }

    private AiModelFinding bundled(String n8nVersion, Object typeVersion, Map<String, Object> params) {
        List<AiModelFinding> findings = bundledDetector()
                .detect("i1", n8nVersion, List.of(workflow(node("Generate audio", OPENAI, typeVersion, params))));
        assertThat(findings).hasSize(1);
        return findings.get(0);
    }

    @Test
    void bundledListNamesDefaultModelOfGenerateAudio() {
        for (Map<String, Object> params : List.<Map<String, Object>>of(
                Map.of("resource", "audio", "options", Map.of()),
                Map.of("resource", "audio", "operation", "generate", "options", Map.of()))) {
            for (Object typeVersion : List.of(1, 1.8, 2, 2.3)) {
                AiModelFinding f = bundled("3.5.5", typeVersion, params);

                assertThat(f.level()).isEqualTo(AiModelLevel.LIKELY);
                assertThat(f.reason()).isEqualTo(AiModelReason.NODE_DEFAULT_MODEL);
                assertThat(f.model()).isEqualTo("tts-1");
                assertThat(f.shutdownDate()).hasToString("2027-01-06");
                assertThat(f.effect()).isEqualTo("shutdown");
                assertThat(f.daysUntilShutdown()).isEqualTo(15);
                assertThat(f.replacements()).isEmpty();
            }
        }
    }

    @Test
    void bundledListDoesNotOverrideExplicitModelOrExpression() {
        AiModelFinding explicit = bundled("3.5.5", 2.3, Map.of("resource", "audio", "model", "tts-1-hd"));
        assertThat(explicit.level()).isEqualTo(AiModelLevel.CERTAIN);
        assertThat(explicit.model()).isEqualTo("tts-1-hd");
        assertThat(explicit.shutdownDate()).hasToString("2027-01-06");

        AiModelFinding expression = bundled("3.5.5", 2.3, Map.of("resource", "audio", "model", "={{ $json.model }}"));
        assertThat(expression.level()).isEqualTo(AiModelLevel.CHECK);
        assertThat(expression.reason()).isEqualTo(AiModelReason.EXPRESSION);
        assertThat(expression.model()).isNull();
    }

    @Test
    void bundledListGivesNoDateForUnknownVersions() {
        Map<String, Object> params = Map.of("resource", "audio");
        AiModelFinding noN8n = bundled(null, 2.3, params);
        assertThat(noN8n.reason()).isEqualTo(AiModelReason.N8N_VERSION_UNKNOWN);
        AiModelFinding newNode = bundled("3.5.5", 9, params);
        assertThat(newNode.reason()).isEqualTo(AiModelReason.DEFAULT_MODEL_UNKNOWN);
        for (AiModelFinding f : List.of(noN8n, newNode)) {
            assertThat(f.level()).isEqualTo(AiModelLevel.CHECK);
            assertThat(f.model()).isNull();
            assertThat(f.shutdownDate()).isNull();
        }
    }

    @Test
    void bundledListKeepsOtherOperations() {
        for (Map<String, Object> params : List.<Map<String, Object>>of(
                Map.of(), Map.of("operation", "generate"), Map.of("resource", "image"),
                Map.of("resource", "image", "operation", "generate"),
                Map.of("resource", "audio", "operation", "other"))) {
            AiModelFinding f = bundled("3.5.5", 2.3, params);
            assertThat(f.model()).as(params.toString()).isNull();
            assertThat(f.reason()).isEqualTo(AiModelReason.DEFAULT_MODEL_UNKNOWN);
        }
        for (String operation : List.of("transcribe", "translate")) {
            AiModelFinding f = bundled("3.5.5", 2.3, Map.of("resource", "audio", "operation", operation));
            assertThat(f.level()).isEqualTo(AiModelLevel.CERTAIN);
            assertThat(f.model()).isEqualTo("whisper-1");
        }
    }

    @Test
    void bundledListPrefersObservedModel() {
        observed.add(new ObservedModelProvider.ObservedModel("w1", "Generate audio", "tts-1-hd", clock.instant()));

        AiModelFinding f = bundled("3.5.5", 2.3, Map.of("resource", "audio"));

        assertThat(f.level()).isEqualTo(AiModelLevel.OBSERVED);
        assertThat(f.model()).isEqualTo("tts-1-hd");
    }

    @Test
    void listWithoutOperationDefaultsBehavesAsBefore() {
        // LIST has no operationDefaults section
        AiModelFinding f = single("3.5.5", node("Generate audio", OPENAI, 2.3, Map.of("resource", "audio")));

        assertThat(f.level()).isEqualTo(AiModelLevel.CHECK);
        assertThat(f.reason()).isEqualTo(AiModelReason.DEFAULT_MODEL_UNKNOWN);
        assertThat(f.model()).isNull();
    }

    @Test
    void bundledTtsModelsHaveNoReplacement() {
        ModelShutdownList list = new ModelShutdownService(mock(RestTemplate.class), false,
                "https://lists.example.com/x.json", clock).current();
        for (String id : List.of("tts-1", "tts-1-hd")) {
            assertThat(list.find("openai", id).orElseThrow().replacements()).isEmpty();
        }
    }

    @Test
    void missingModelWithoutKnownDefaultOrVersionIsCheck() {
        assertThat(single(null, node("Chat", OPENAI_CHAT, 1.2, Map.of())).reason())
                .isEqualTo(AiModelReason.N8N_VERSION_UNKNOWN);
        assertThat(single("unknown", node("Chat", OPENAI_CHAT, 1.2, Map.of())).level()).isEqualTo(AiModelLevel.CHECK);
        // instance older than every default
        assertThat(single("1.50.0", node("Chat", OPENAI_CHAT, 1.2, Map.of())).reason())
                .isEqualTo(AiModelReason.DEFAULT_MODEL_UNKNOWN);
        // node version without entry
        assertThat(single("2.1.0", node("Chat", OPENAI_CHAT, 1, Map.of())).reason())
                .isEqualTo(AiModelReason.DEFAULT_MODEL_UNKNOWN);
        assertThat(single("2.1.0", node("Chat", OPENAI_CHAT, 1, Map.of())).level()).isEqualTo(AiModelLevel.CHECK);
    }

    @Test
    void builtInWhisperModelIsCertain() {
        AiModelFinding f = single(null, node("Transcribe", "@n8n/n8n-nodes-langchain.openAi", 1.8,
                Map.of("resource", "audio", "operation", "transcribe")));

        assertThat(f.level()).isEqualTo(AiModelLevel.CERTAIN);
        assertThat(f.reason()).isEqualTo(AiModelReason.MODEL_FIXED_BY_OPERATION);
        assertThat(f.model()).isEqualTo("whisper-1");
        assertThat(f.shutdownDate()).hasToString("2027-02-26");
        assertThat(f.replacements()).containsExactly("gpt-transcribe");
    }

    @Test
    void azureBedrockAndVertexAreCheckWithoutDate() {
        for (String type : List.of("@n8n/n8n-nodes-langchain.lmChatAzureOpenAi", "@n8n/n8n-nodes-langchain.lmChatAwsBedrock",
                "@n8n/n8n-nodes-langchain.lmChatGoogleVertex")) {
            AiModelFinding f = single("2.1.0", node("Chat", type, 1, Map.of("model", "gpt-4o")));
            assertThat(f.level()).as(type).isEqualTo(AiModelLevel.CHECK);
            assertThat(f.reason()).isEqualTo(AiModelReason.PROVIDER_OWN_DEADLINES);
            assertThat(f.shutdownDate()).isNull();
            assertThat(f.model()).isEqualTo("gpt-4o");
        }
    }

    @Test
    void disabledNodesAndProbeWorkflowsAreSkipped() {
        Map<String, Object> disabled = new java.util.HashMap<>(node("Off", OPENAI_CHAT, 1.2, Map.of("model", "gpt-4o")));
        disabled.put("disabled", true);
        Map<String, Object> probe = new java.util.HashMap<>(workflow(node("On", OPENAI_CHAT, 1.2, Map.of("model", "gpt-4o"))));
        probe.put("tags", List.of(Map.of("name", "controla-probe")));

        assertThat(detect("2.1.0", workflow(disabled))).isEmpty();
        assertThat(detect("2.1.0", probe)).isEmpty();
    }

    @Test
    void nonAiNodesAndUnrelatedModelParametersAreIgnored() {
        assertThat(detect("2.1.0", workflow(
                node("Car", "n8n-nodes-base.set", 3, Map.of("assignments", Map.of("assignments",
                        List.of(Map.of("name", "model", "value", "Golf"))))),
                node("Other", "n8n-nodes-base.somethingElse", 1, Map.of("model", "Golf")),
                node("Code", "n8n-nodes-base.code", 2, Map.of("jsCode", "return items; // gpt-4o-mini-ish gpt-4oo"))))).isEmpty();
    }

    @Test
    void httpRequestBodyToProviderHost() {
        AiModelFinding f = single("2.1.0", node("Call", "n8n-nodes-base.httpRequest", 4.2, Map.of(
                "url", "https://api.openai.com/v1/chat/completions",
                "jsonBody", "={ \"model\": \"gpt-4o\", \"messages\": [{\"content\": \"{{ $json.text }}\"}] }")));
        assertThat(f.level()).isEqualTo(AiModelLevel.CERTAIN);
        assertThat(f.reason()).isEqualTo(AiModelReason.MODEL_IN_REQUEST);
        assertThat(f.provider()).isEqualTo("openai");
        assertThat(f.shutdownDate()).hasToString("2027-01-14");

        AiModelFinding dynamic = single("2.1.0", node("Call", "n8n-nodes-base.httpRequest", 4.2, Map.of(
                "url", "https://api.anthropic.com/v1/messages",
                "jsonBody", "={ \"model\": \"{{ $json.model }}\" }")));
        assertThat(dynamic.level()).isEqualTo(AiModelLevel.CHECK);
        assertThat(dynamic.reason()).isEqualTo(AiModelReason.EXPRESSION);

        AiModelFinding google = single("2.1.0", node("Call", "n8n-nodes-base.httpRequest", 4.2, Map.of(
                "url", "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent")));
        assertThat(google.level()).isEqualTo(AiModelLevel.CERTAIN);
        assertThat(google.model()).isEqualTo("gemini-2.5-flash");

        assertThat(single("2.1.0", node("Call", "n8n-nodes-base.httpRequest", 4.2,
                Map.of("url", "https://api.openai.com/v1/models"))).reason()).isEqualTo(AiModelReason.MODEL_NOT_DETERMINABLE);
        assertThat(detect("2.1.0", workflow(node("Call", "n8n-nodes-base.httpRequest", 4.2,
                Map.of("url", "https://example.com/api", "jsonBody", "{\"model\": \"gpt-4o\"}"))))).isEmpty();
    }

    @Test
    void setNodeWithKnownModelAndCodeNodeText() {
        AiModelFinding set = single("2.1.0", node("Config", "n8n-nodes-base.set", 3, Map.of("assignments",
                Map.of("assignments", List.of(Map.of("name", "model", "value", "gpt-4o"))))));
        assertThat(set.level()).isEqualTo(AiModelLevel.CERTAIN);
        assertThat(set.reason()).isEqualTo(AiModelReason.MODEL_IN_SET_NODE);

        AiModelFinding code = single("2.1.0", node("Script", "n8n-nodes-base.code", 2,
                Map.of("jsCode", "const model = 'gpt-4o'; const small = \"o1\"; const x = 'gpt-4o-mini';")));
        assertThat(code.level()).isEqualTo(AiModelLevel.CHECK);
        assertThat(code.reason()).isEqualTo(AiModelReason.MODEL_IN_CODE);
        assertThat(code.model()).isNull();
        assertThat(code.hints()).extracting(AiModelFinding.Hint::model).containsExactly("gpt-4o", "o1", "gpt-4o-mini");
    }

    @Test
    void observedModelReplacesLikelyAndCheckButNotCertain() {
        Instant seen = Instant.parse("2026-12-20T08:00:00Z");
        observed.add(new ObservedModelProvider.ObservedModel("w1", "Likely", "gpt-4o", seen));
        observed.add(new ObservedModelProvider.ObservedModel("w1", "Expr", "gpt-4o-mini", seen));
        observed.add(new ObservedModelProvider.ObservedModel("w1", "Sure", "gpt-4o-mini", seen));

        List<AiModelFinding> findings = detect("2.1.0", workflow(
                node("Likely", OPENAI_CHAT, 1.2, Map.of()),
                node("Expr", OPENAI_CHAT, 1.2, Map.of("model", "={{ $json.m }}")),
                node("Sure", OPENAI_CHAT, 1.2, Map.of("model", "gpt-4o"))));

        Map<String, AiModelFinding> byNode = new java.util.HashMap<>();
        findings.forEach(f -> byNode.put(f.nodeName(), f));
        assertThat(byNode.get("Likely").level()).isEqualTo(AiModelLevel.OBSERVED);
        assertThat(byNode.get("Likely").reason()).isEqualTo(AiModelReason.OBSERVED_AT_RUNTIME);
        assertThat(byNode.get("Likely").model()).isEqualTo("gpt-4o");
        assertThat(byNode.get("Likely").observedAt()).isEqualTo(seen);
        assertThat(byNode.get("Likely").shutdownDate()).hasToString("2027-01-14");
        assertThat(byNode.get("Expr").level()).isEqualTo(AiModelLevel.OBSERVED);
        assertThat(byNode.get("Expr").model()).isEqualTo("gpt-4o-mini");
        assertThat(byNode.get("Sure").level()).isEqualTo(AiModelLevel.CERTAIN);
        assertThat(byNode.get("Sure").model()).isEqualTo("gpt-4o");
        assertThat(byNode.get("Sure").observedAt()).isNull();
    }

    @Test
    void observedForOtherInstanceIsIgnored() {
        observed.add(new ObservedModelProvider.ObservedModel("w1", "Likely", "gpt-4o", Instant.now()));

        List<AiModelFinding> findings = detector.detect("i2", "2.1.0", List.of(workflow(
                node("Likely", OPENAI_CHAT, 1.2, Map.of()))));

        assertThat(findings.get(0).level()).isEqualTo(AiModelLevel.LIKELY);
    }

    @Test
    void summaryCountsLevels() {
        List<AiModelFinding> findings = detect("2.1.0", workflow(
                node("A", OPENAI_CHAT, 1.2, Map.of("model", "gpt-4o")),
                node("B", OPENAI_CHAT, 1.2, Map.of()),
                node("C", OPENAI_CHAT, 1.2, Map.of("model", "={{ $json.m }}")),
                node("D", OPENAI_CHAT, 1.2, Map.of("model", "gpt-9-unknown"))));

        AiModelsDto.Summary s = AiModelsDto.Summary.of(findings);
        assertThat(s.total()).isEqualTo(4);
        assertThat(s.certain()).isEqualTo(2);
        assertThat(s.likely()).isEqualTo(1);
        assertThat(s.check()).isEqualTo(1);
        assertThat(s.observed()).isZero();
        assertThat(s.withShutdownDate()).isEqualTo(2);
        assertThat(s.noDeadlineKnown()).isEqualTo(2);
        assertThat(s.workflows()).isEqualTo(1);
        assertThat(s.nextShutdownDate()).hasToString("2027-01-14");
        // dated findings first
        assertThat(findings.get(findings.size() - 1).shutdownDate()).isNull();
    }
}
