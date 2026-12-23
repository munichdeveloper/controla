package de.atstck.controla.services.models;

import de.atstck.controla.services.models.ModelShutdownList.DefaultModel;
import de.atstck.controla.services.models.ModelShutdownList.Model;
import de.atstck.controla.services.models.ModelShutdownList.NodeDefault;
import de.atstck.controla.services.models.ModelShutdownList.OperationDefault;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Finds the AI models used by n8n workflows (pure logic on workflow JSON, no I/O). Rules: see
 * {@link AiModelLevel} and {@link AiModelReason}. Disabled nodes and workflows tagged {@code controla-probe} are skipped.
 */
@Component
public class AiModelDetector {

    static final String PROBE_TAG = "controla-probe";
    static final String HTTP_NODE = "n8n-nodes-base.httpRequest";
    static final String SET_NODE = "n8n-nodes-base.set";
    static final Set<String> CODE_NODES = Set.of("n8n-nodes-base.code", "n8n-nodes-base.function",
            "n8n-nodes-base.functionItem");
    static final List<String> MODEL_PARAMETERS = List.of("model", "modelId", "modelName");
    private static final Map<String, String> HTTP_HOSTS = Map.of(
            "api.openai.com", "openai",
            "api.anthropic.com", "anthropic",
            "generativelanguage.googleapis.com", "google");
    private static final Set<String> OWN_DEADLINE_PROVIDERS = Set.of("azure", "bedrock", "vertex");
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]*");
    private static final Pattern JSON_MODEL = Pattern.compile("\"model\"\\s*:\\s*\"([^\"]*)\"");
    private static final Pattern GOOGLE_PATH_MODEL = Pattern.compile("/models/([^:/?#\\s]+)");

    /** Result of analysing one node. */
    private record Hit(String provider, String model, AiModelLevel level, AiModelReason reason, List<Model> hints) {
    }

    private record Context(ModelShutdownList list, Optional<N8nVersion> n8nVersion, LocalDate today,
                           Map<String, ObservedModelProvider.ObservedModel> observed) {
    }

    private final ModelShutdownService shutdownService;
    private final ObservedModelProvider observedProvider;
    private final Clock clock;

    @Autowired
    public AiModelDetector(ModelShutdownService shutdownService, ObservedModelProvider observedProvider) {
        this(shutdownService, observedProvider, Clock.systemUTC());
    }

    AiModelDetector(ModelShutdownService shutdownService, ObservedModelProvider observedProvider, Clock clock) {
        this.shutdownService = shutdownService;
        this.observedProvider = observedProvider;
        this.clock = clock;
    }

    /**
     * @param n8nVersion version of the n8n instance, may be {@code null} or unparsable (then missing models give {@code CHECK})
     * @param workflows  raw workflows as returned by the n8n API
     */
    public List<AiModelFinding> detect(String instanceId, String n8nVersion, List<Map<String, Object>> workflows) {
        if (workflows == null || workflows.isEmpty()) {
            return List.of();
        }
        ModelShutdownList list = shutdownService.current();
        Map<String, ObservedModelProvider.ObservedModel> observed = new HashMap<>();
        var observedModels = observedProvider.observedFor(instanceId);
        if (observedModels != null) {
            for (var o : observedModels) {
                if (o != null && o.workflowId() != null && o.nodeName() != null && o.model() != null) {
                    observed.merge(observedKey(o.workflowId(), o.nodeName()), o, (a, b) ->
                            b.observedAt() != null && (a.observedAt() == null || b.observedAt().isAfter(a.observedAt())) ? b : a);
                }
            }
        }
        Context ctx = new Context(list, N8nVersion.parse(n8nVersion), LocalDate.now(clock.withZone(ZoneOffset.UTC)),
                observed);
        List<AiModelFinding> findings = new ArrayList<>();
        for (Object wfObj : workflows) {
            if (!(wfObj instanceof Map<?, ?> wf) || isProbe(wf.get("tags")) || !(wf.get("nodes") instanceof List<?> nodes)) {
                continue;
            }
            for (Object nodeObj : nodes) {
                if (nodeObj instanceof Map<?, ?> node && !Boolean.TRUE.equals(node.get("disabled"))) {
                    try {
                        AiModelFinding finding = handleNode(ctx, wf, node);
                        if (finding != null) {
                            findings.add(finding);
                        }
                    } catch (RuntimeException ignored) {
                        // malformed node: skip
                    }
                }
            }
        }
        findings.sort(Comparator
                .comparing(AiModelFinding::shutdownDate, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(f -> f.workflowName() == null ? "" : f.workflowName())
                .thenComparing(f -> f.nodeName() == null ? "" : f.nodeName()));
        return List.copyOf(findings);
    }

    private static String observedKey(String workflowId, String nodeName) {
        return workflowId + "\u0000" + nodeName;
    }

    private static boolean isProbe(Object tags) {
        if (!(tags instanceof List<?> list)) {
            return false;
        }
        for (Object t : list) {
            if ((t instanceof Map<?, ?> m && PROBE_TAG.equals(m.get("name"))) || PROBE_TAG.equals(t)) {
                return true;
            }
        }
        return false;
    }

    private AiModelFinding handleNode(Context ctx, Map<?, ?> wf, Map<?, ?> node) {
        String type = str(node.get("type"));
        if (type == null) {
            return null;
        }
        Map<?, ?> params = node.get("parameters") instanceof Map<?, ?> p ? p : Map.of();
        Hit hit;
        if (HTTP_NODE.equals(type)) {
            hit = http(ctx, params);
        } else if (SET_NODE.equals(type)) {
            hit = set(ctx, params);
        } else if (CODE_NODES.contains(type)) {
            hit = code(ctx, params);
        } else {
            hit = aiNode(ctx, type, node.get("typeVersion"), params);
        }
        if (hit == null) {
            return null;
        }
        String workflowId = str(wf.get("id"));
        String nodeName = str(node.get("name"));
        ObservedModelProvider.ObservedModel observed = workflowId == null || nodeName == null ? null
                : ctx.observed().get(observedKey(workflowId, nodeName));
        if (observed != null && (hit.level() == AiModelLevel.LIKELY || hit.level() == AiModelLevel.CHECK)) {
            String provider = hit.provider() != null ? hit.provider()
                    : ctx.list().find(null, observed.model()).map(Model::provider).orElse(null);
            return finding(ctx, workflowId, wf, nodeName, type, new Hit(provider, observed.model(),
                    AiModelLevel.OBSERVED, AiModelReason.OBSERVED_AT_RUNTIME, List.of()), observed);
        }
        return finding(ctx, workflowId, wf, nodeName, type, hit, null);
    }

    private AiModelFinding finding(Context ctx, String workflowId, Map<?, ?> wf, String nodeName, String type,
                                   Hit hit, ObservedModelProvider.ObservedModel observed) {
        String model = hit.model() == null ? null : ModelShutdownList.normalize(hit.model());
        if (model != null && model.isEmpty()) {
            model = null;
        }
        Optional<Model> entry = model == null || OWN_DEADLINE_PROVIDERS.contains(hit.provider()) ? Optional.empty()
                : ctx.list().find(hit.provider(), model);
        String provider = hit.provider() != null ? hit.provider() : entry.map(Model::provider).orElse(null);
        List<AiModelFinding.Hint> hints = hit.hints().stream()
                .map(m -> new AiModelFinding.Hint(m.provider(), m.id(), m.shutdownDate(),
                        days(ctx, m.shutdownDate()), m.effect()))
                .toList();
        return new AiModelFinding(workflowId, str(wf.get("name")), Boolean.TRUE.equals(wf.get("active")), nodeName,
                type, provider, model, hit.level(), hit.reason(),
                entry.map(Model::shutdownDate).orElse(null),
                entry.map(m -> days(ctx, m.shutdownDate())).orElse(null),
                entry.map(Model::effect).orElse(null),
                entry.map(Model::replacements).orElse(List.of()), hints,
                observed == null ? null : observed.observedAt());
    }

    private static Long days(Context ctx, LocalDate date) {
        return ChronoUnit.DAYS.between(ctx.today(), date);
    }

    // ---- AI nodes (parameter model / modelId / modelName) ----

    private Hit aiNode(Context ctx, String type, Object typeVersion, Map<?, ?> params) {
        String provider = providerOfType(type);
        if (provider != null && OWN_DEADLINE_PROVIDERS.contains(provider)) {
            return new Hit(provider, literalModel(params), AiModelLevel.CHECK, AiModelReason.PROVIDER_OWN_DEADLINES, List.of());
        }
        if (provider != null) {
            Optional<ModelShutdownList.FixedModel> fixed = ctx.list().fixedModels().stream()
                    .filter(f -> f.nodeType().equals(type) && f.resource().equals(str(params.get("resource")))
                            && f.operation().equals(str(params.get("operation"))))
                    .findFirst();
            if (fixed.isPresent()) {
                return new Hit(provider, fixed.get().model(), AiModelLevel.CERTAIN,
                        AiModelReason.MODEL_FIXED_BY_OPERATION, List.of());
            }
        }
        String raw = null;
        for (String name : MODEL_PARAMETERS) {
            raw = modelValue(params.get(name));
            if (raw != null) {
                break;
            }
        }
        if (raw != null && raw.startsWith("=")) {
            List<Model> hints = knownModelsIn(ctx.list(), raw);
            return provider == null && hints.isEmpty() ? null
                    : new Hit(provider, null, AiModelLevel.CHECK, AiModelReason.EXPRESSION, hints);
        }
        if (raw != null) {
            if (provider == null && ctx.list().find(null, raw).isEmpty()) {
                return null; // not an AI node and not a known model: some other "model" parameter
            }
            return new Hit(provider, raw, AiModelLevel.CERTAIN, AiModelReason.MODEL_IN_NODE, List.of());
        }
        return provider == null ? null : defaultModel(ctx, provider, type, typeVersion, params);
    }

    /** n8n does not store the model while the default is unchanged. */
    private Hit defaultModel(Context ctx, String provider, String type, Object typeVersion, Map<?, ?> params) {
        BigDecimal version = decimal(typeVersion);
        Optional<List<DefaultModel>> defaults = version == null ? Optional.empty() : ctx.list().operationDefaults().stream()
                .filter(d -> d.nodeType().equals(type) && d.resource().equals(str(params.get("resource")))
                        && (d.operation().equals(str(params.get("operation")))
                        || d.defaultOperation() && params.get("operation") == null)
                        && inRange(version, d.minTypeVersion(), d.maxTypeVersion()))
                .map(OperationDefault::defaults)
                .findFirst()
                .or(() -> ctx.list().nodeDefaults().stream()
                        .filter(d -> d.nodeType().equals(type)
                                && inRange(version, d.minTypeVersion(), d.maxTypeVersion()))
                        .map(NodeDefault::defaults)
                        .findFirst());
        if (defaults.isEmpty()) {
            return new Hit(provider, null, AiModelLevel.CHECK, AiModelReason.DEFAULT_MODEL_UNKNOWN, List.of());
        }
        if (ctx.n8nVersion().isEmpty()) {
            return new Hit(provider, null, AiModelLevel.CHECK, AiModelReason.N8N_VERSION_UNKNOWN, List.of());
        }
        N8nVersion instance = ctx.n8nVersion().get();
        Optional<DefaultModel> best = defaults.get().stream()
                .filter(d -> N8nVersion.parse(d.sinceN8n()).map(since -> since.compareTo(instance) <= 0).orElse(false))
                .max(Comparator.comparing(d -> N8nVersion.parse(d.sinceN8n()).orElseThrow()));
        return best.map(d -> new Hit(provider, d.model(), AiModelLevel.LIKELY, AiModelReason.NODE_DEFAULT_MODEL, List.of()))
                .orElseGet(() -> new Hit(provider, null, AiModelLevel.CHECK, AiModelReason.DEFAULT_MODEL_UNKNOWN, List.of()));
    }

    private static boolean inRange(BigDecimal version, BigDecimal min, BigDecimal max) {
        return min.compareTo(version) <= 0 && (max == null || max.compareTo(version) >= 0);
    }

    private static String literalModel(Map<?, ?> params) {
        for (String name : MODEL_PARAMETERS) {
            String v = modelValue(params.get(name));
            if (v != null) {
                return v.startsWith("=") ? null : v;
            }
        }
        return null;
    }

    /** Model parameter as text or as object with {@code value}; {@code null} if empty. */
    private static String modelValue(Object value) {
        Object v = value instanceof Map<?, ?> m ? m.get("value") : value;
        if (v instanceof String s && !s.isBlank()) {
            return s.trim();
        }
        return null;
    }

    private static String providerOfType(String type) {
        String t = type.toLowerCase(Locale.ROOT);
        if (t.contains("azure")) {
            return "azure";
        }
        if (t.contains("bedrock")) {
            return "bedrock";
        }
        if (t.contains("vertex")) {
            return "vertex";
        }
        if (t.contains("openai")) {
            return "openai";
        }
        if (t.contains("anthropic")) {
            return "anthropic";
        }
        if (t.contains("gemini")) {
            return "google";
        }
        return null;
    }

    private static BigDecimal decimal(Object v) {
        try {
            if (v instanceof Number n) {
                return new BigDecimal(n.toString());
            }
            if (v instanceof String s && !s.isBlank()) {
                return new BigDecimal(s.trim());
            }
        } catch (NumberFormatException ignored) {
            // falls through
        }
        return null;
    }

    // ---- HTTP Request nodes ----

    private Hit http(Context ctx, Map<?, ?> params) {
        String url = str(params.get("url"));
        if (url == null) {
            return null;
        }
        String lowerUrl = url.toLowerCase(Locale.ROOT);
        String provider = null;
        for (Map.Entry<String, String> host : HTTP_HOSTS.entrySet()) {
            if (lowerUrl.contains(host.getKey())) {
                provider = host.getValue();
            }
        }
        if (provider == null) {
            return null;
        }
        String model = null;
        boolean dynamic = false;
        if ("google".equals(provider)) {
            Matcher m = GOOGLE_PATH_MODEL.matcher(url);
            if (m.find()) {
                model = m.group(1);
            }
        }
        List<String> texts = new ArrayList<>();
        collectStrings(params, texts::add);
        Map<String, String> pairs = new LinkedHashMap<>();
        collectNamedModel(params, pairs);
        if (model == null) {
            for (String text : texts) {
                Matcher m = JSON_MODEL.matcher(text);
                if (m.find()) {
                    model = m.group(1);
                    break;
                }
            }
        }
        if (model == null && pairs.containsKey("model")) {
            model = pairs.get("model");
        }
        if (model != null && (model.startsWith("=") || model.contains("{{"))) {
            dynamic = true;
        }
        if (model != null && !dynamic && !model.isBlank()) {
            return new Hit(provider, model, AiModelLevel.CERTAIN, AiModelReason.MODEL_IN_REQUEST, List.of());
        }
        List<Model> hints = new ArrayList<>();
        for (String text : texts) {
            for (Model m : knownModelsIn(ctx.list(), text)) {
                if (!hints.contains(m)) {
                    hints.add(m);
                }
            }
        }
        return new Hit(provider, null, AiModelLevel.CHECK,
                dynamic ? AiModelReason.EXPRESSION : AiModelReason.MODEL_NOT_DETERMINABLE, hints);
    }

    /** Body fields given as name/value pairs ({@code bodyParameters}). */
    private static void collectNamedModel(Object value, Map<String, String> pairs) {
        if (value instanceof Map<?, ?> m) {
            if (m.get("name") instanceof String name && m.get("value") instanceof String v && "model".equalsIgnoreCase(name)) {
                pairs.putIfAbsent("model", v);
            }
            m.values().forEach(x -> collectNamedModel(x, pairs));
        } else if (value instanceof List<?> l) {
            l.forEach(x -> collectNamedModel(x, pairs));
        }
    }

    // ---- Set nodes ----

    private Hit set(Context ctx, Map<?, ?> params) {
        List<String> values = new ArrayList<>();
        collectAssignments(params, values);
        List<Model> hints = new ArrayList<>();
        for (String v : values) {
            if (v.startsWith("=")) {
                knownModelsIn(ctx.list(), v).stream().filter(m -> !hints.contains(m)).forEach(hints::add);
                continue;
            }
            Optional<Model> exact = ctx.list().find(null, v);
            if (exact.isPresent()) {
                return new Hit(exact.get().provider(), v, AiModelLevel.CERTAIN, AiModelReason.MODEL_IN_SET_NODE, List.of());
            }
        }
        return hints.isEmpty() ? null
                : new Hit(hints.get(0).provider(), null, AiModelLevel.CHECK, AiModelReason.EXPRESSION, hints);
    }

    /** Values of assignments named model/modelId/modelName (Set node v3 {@code assignments}, v1/v2 {@code values}). */
    private static void collectAssignments(Object node, List<String> out) {
        if (node instanceof Map<?, ?> m) {
            if (m.get("name") instanceof String name && m.get("value") instanceof String v
                    && MODEL_PARAMETERS.stream().anyMatch(name::equalsIgnoreCase)) {
                out.add(v.trim());
            }
            m.values().forEach(x -> collectAssignments(x, out));
        } else if (node instanceof List<?> l) {
            l.forEach(x -> collectAssignments(x, out));
        }
    }

    // ---- Code nodes ----

    private Hit code(Context ctx, Map<?, ?> params) {
        List<String> texts = new ArrayList<>();
        collectStrings(params, texts::add);
        List<Model> hints = new ArrayList<>();
        for (String text : texts) {
            knownModelsIn(ctx.list(), text).stream().filter(m -> !hints.contains(m)).forEach(hints::add);
        }
        return hints.isEmpty() ? null
                : new Hit(hints.get(0).provider(), null, AiModelLevel.CHECK, AiModelReason.MODEL_IN_CODE, hints);
    }

    // ---- helpers ----

    private static void collectStrings(Object value, Consumer<String> sink) {
        if (value instanceof String s) {
            sink.accept(s);
        } else if (value instanceof Map<?, ?> m) {
            m.values().forEach(x -> collectStrings(x, sink));
        } else if (value instanceof List<?> l) {
            l.forEach(x -> collectStrings(x, sink));
        }
    }

    /**
     * Known models whose complete id or alias occurs in the text as a whole word: {@code gpt-4o} is not found in
     * {@code gpt-4o-mini}. Ids without {@code -} or {@code .} (e.g. {@code o1}) only count when quoted.
     */
    static List<Model> knownModelsIn(ModelShutdownList list, String text) {
        List<Model> result = new ArrayList<>();
        Matcher m = TOKEN.matcher(text);
        while (m.find()) {
            String token = m.group();
            int end = m.end();
            while (!token.isEmpty() && ".-_".indexOf(token.charAt(token.length() - 1)) >= 0) {
                token = token.substring(0, token.length() - 1);
                end--;
            }
            Optional<Model> hit = list.find(null, token);
            if (hit.isEmpty()) {
                continue;
            }
            if (token.indexOf('-') < 0 && token.indexOf('.') < 0 && !quoted(text, m.start(), end)) {
                continue;
            }
            if (!result.contains(hit.get())) {
                result.add(hit.get());
            }
        }
        return result;
    }

    private static boolean quoted(String text, int start, int end) {
        return start > 0 && end < text.length() && "\"'`".indexOf(text.charAt(start - 1)) >= 0
                && text.charAt(start - 1) == text.charAt(end);
    }

    private static String str(Object o) {
        return o instanceof String s ? s : null;
    }
}
