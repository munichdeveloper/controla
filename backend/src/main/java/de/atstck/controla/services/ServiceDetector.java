package de.atstck.controla.services;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

/** Derives the external services used by n8n workflows (pure logic, no I/O). */
@Component
public class ServiceDetector {

    static final String PROBE_TAG = "controla-probe";
    static final String HTTP_NODE = "n8n-nodes-base.httpRequest";
    static final String DYNAMIC_LABEL = "HTTP-Aufrufe mit dynamischer Adresse";

    private static final class Acc {
        String key;
        ServiceCategory category;
        String label;
        String credentialType;
        String credentialId;
        String credentialName;
        String host;
        boolean dynamic;
        final Map<String, Object[]> usage = new LinkedHashMap<>();
    }

    public List<DetectedService> detect(List<Map<String, Object>> workflows) {
        Map<String, Acc> services = new LinkedHashMap<>();
        if (workflows == null) {
            return List.of();
        }
        for (Object wfObj : workflows) {
            if (!(wfObj instanceof Map<?, ?> wf) || isProbe(wf.get("tags"))) {
                continue;
            }
            if (!(wf.get("nodes") instanceof List<?> nodes)) {
                continue;
            }
            for (Object nodeObj : nodes) {
                if (nodeObj instanceof Map<?, ?> node) {
                    try {
                        handleNode(wf, node, services);
                    } catch (RuntimeException ignored) {
                        // malformed node: skip
                    }
                }
            }
        }
        List<DetectedService> result = new ArrayList<>();
        for (Acc a : services.values()) {
            List<DetectedService.Usage> usedBy = new ArrayList<>();
            for (Object[] u : a.usage.values()) {
                @SuppressWarnings("unchecked")
                Set<String> names = (Set<String>) u[3];
                usedBy.add(new DetectedService.Usage((String) u[0], (String) u[1], (Boolean) u[2],
                        List.copyOf(names)));
            }
            result.add(new DetectedService(a.key, a.category, a.label, a.credentialType, a.credentialId,
                    a.credentialName, a.host, a.dynamic, List.copyOf(usedBy)));
        }
        result.sort(Comparator.comparing(DetectedService::category)
                .thenComparing(DetectedService::label)
                .thenComparing(DetectedService::key));
        return result;
    }

    private static boolean isProbe(Object tags) {
        if (!(tags instanceof List<?> list)) {
            return false;
        }
        for (Object t : list) {
            if (t instanceof Map<?, ?> m && PROBE_TAG.equals(m.get("name"))) {
                return true;
            }
            if (t instanceof String s && PROBE_TAG.equals(s)) {
                return true;
            }
        }
        return false;
    }

    private void handleNode(Map<?, ?> wf, Map<?, ?> node, Map<String, Acc> services) {
        if (Boolean.TRUE.equals(node.get("disabled"))) {
            return;
        }
        String nodeName = str(node.get("name"));
        if (nodeName == null) {
            nodeName = "";
        }
        boolean http = HTTP_NODE.equals(node.get("type"));
        String host = null;
        boolean dynamic = false;
        if (http && node.get("parameters") instanceof Map<?, ?> params && params.get("url") instanceof String url) {
            if (url.startsWith("=") || url.contains("{{")) {
                dynamic = true;
            } else {
                host = extractHost(url);
                if (host != null && isInternal(host)) {
                    host = null;
                }
            }
        }

        boolean hadCredential = false;
        if (node.get("credentials") instanceof Map<?, ?> creds) {
            for (Map.Entry<?, ?> e : creds.entrySet()) {
                String type = str(e.getKey());
                if (type == null || !(e.getValue() instanceof Map<?, ?> ref)) {
                    continue;
                }
                String id = str(ref.get("id"));
                if (id == null) {
                    continue;
                }
                hadCredential = true;
                String name = str(ref.get("name"));
                Acc acc = services.computeIfAbsent("credential:" + type + ":" + id, k -> {
                    Acc a = new Acc();
                    a.key = k;
                    a.credentialType = type;
                    a.credentialId = id;
                    a.credentialName = name;
                    a.category = categoryFor(type);
                    String base = labelFor(type);
                    a.label = name == null ? base : base + " · " + name;
                    return a;
                });
                if (http) {
                    if (host != null && acc.host == null) {
                        acc.host = host;
                    }
                    if (dynamic) {
                        acc.dynamic = true;
                    }
                }
                addUsage(acc, wf, nodeName);
            }
        }
        if (http && !hadCredential) {
            if (dynamic) {
                Acc acc = services.computeIfAbsent("http:dynamic", k -> {
                    Acc a = new Acc();
                    a.key = k;
                    a.category = ServiceCategory.HTTP;
                    a.label = DYNAMIC_LABEL;
                    a.dynamic = true;
                    return a;
                });
                addUsage(acc, wf, nodeName);
            } else if (host != null) {
                final String h = host;
                Acc acc = services.computeIfAbsent("host:" + h, k -> {
                    Acc a = new Acc();
                    a.key = k;
                    a.category = ServiceCategory.HTTP;
                    a.label = h;
                    a.host = h;
                    return a;
                });
                addUsage(acc, wf, nodeName);
            }
        }
    }

    @SuppressWarnings("unchecked")
    private static void addUsage(Acc acc, Map<?, ?> wf, String nodeName) {
        String wfId = str(wf.get("id"));
        String wfName = str(wf.get("name"));
        boolean active = Boolean.TRUE.equals(wf.get("active"));
        Object[] u = acc.usage.computeIfAbsent(wfId + "\u0000" + wfName,
                k -> new Object[] {wfId, wfName, active, new LinkedHashSet<String>()});
        ((Set<String>) u[3]).add(nodeName);
    }

    private static String str(Object o) {
        if (o instanceof String s) {
            return s.isBlank() ? null : s;
        }
        if (o instanceof Number || o instanceof Boolean) {
            return String.valueOf(o);
        }
        return null;
    }

    static String extractHost(String url) {
        String s = url.trim();
        int scheme = s.indexOf("://");
        if (scheme >= 0) {
            s = s.substring(scheme + 3);
        } else if (s.startsWith("//")) {
            s = s.substring(2);
        }
        int end = s.length();
        for (char c : new char[] {'/', '?', '#'}) {
            int i = s.indexOf(c);
            if (i >= 0 && i < end) {
                end = i;
            }
        }
        s = s.substring(0, end);
        int at = s.lastIndexOf('@');
        if (at >= 0) {
            s = s.substring(at + 1);
        }
        if (s.startsWith("[")) {
            int close = s.indexOf(']');
            s = close > 0 ? s.substring(1, close) : s.substring(1);
        } else {
            int colon = s.indexOf(':');
            if (colon >= 0) {
                s = s.substring(0, colon);
            }
        }
        s = s.trim().toLowerCase(Locale.ROOT);
        return s.isEmpty() ? null : s;
    }

    static boolean isInternal(String host) {
        return host.equals("localhost") || host.equals("127.0.0.1") || host.equals("::1") || !host.contains(".");
    }

    private static ServiceCategory categoryFor(String type) {
        switch (type) {
            case "smtp":
            case "imap":
                return ServiceCategory.EMAIL;
            case "postgres":
            case "mySql":
            case "mongoDb":
            case "redis":
                return ServiceCategory.DATABASE;
            case "slackApi":
            case "slackOAuth2Api":
            case "telegramApi":
            case "discordWebhookApi":
                return ServiceCategory.MESSAGING;
            case "openAiApi":
            case "anthropicApi":
                return ServiceCategory.AI;
            case "stripeApi":
                return ServiceCategory.PAYMENT;
            case "airtableTokenApi":
            case "notionApi":
            case "supabaseApi":
                return ServiceCategory.SAAS;
            default:
                return type.startsWith("google") || type.equals("gmailOAuth2")
                        ? ServiceCategory.GOOGLE : ServiceCategory.OTHER;
        }
    }

    private static String labelFor(String type) {
        switch (type) {
            case "smtp": return "E-Mail-Versand (SMTP)";
            case "imap": return "E-Mail-Empfang (IMAP)";
            case "postgres": return "PostgreSQL";
            case "mySql": return "MySQL";
            case "mongoDb": return "MongoDB";
            case "redis": return "Redis";
            case "slackApi":
            case "slackOAuth2Api": return "Slack";
            case "telegramApi": return "Telegram";
            case "discordWebhookApi": return "Discord";
            case "openAiApi": return "OpenAI";
            case "anthropicApi": return "Anthropic";
            case "stripeApi": return "Stripe";
            case "airtableTokenApi": return "Airtable";
            case "notionApi": return "Notion";
            case "supabaseApi": return "Supabase";
            default:
                return categoryFor(type) == ServiceCategory.GOOGLE ? "Google (" + type + ")" : type;
        }
    }
}
