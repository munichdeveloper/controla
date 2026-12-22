package de.atstck.controla.services;

import static org.junit.jupiter.api.Assertions.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ServiceDetectorTest {

    private final ServiceDetector detector = new ServiceDetector();

    private static Map<String, Object> node(String name, String type, Map<String, Object> params, Map<String, Object> creds,
            Boolean disabled) {
        Map<String, Object> n = new java.util.HashMap<>();
        n.put("name", name);
        n.put("type", type);
        if (params != null) n.put("parameters", params);
        if (creds != null) n.put("credentials", creds);
        if (disabled != null) n.put("disabled", disabled);
        return n;
    }

    private static Map<String, Object> cred(String type, Object id, String name) {
        return Map.of(type, Map.of("id", id, "name", name));
    }

    private static Map<String, Object> wf(String id, String name, boolean active, List<String> tags,
            Map<String, Object>... nodes) {
        List<Object> t = new ArrayList<>();
        for (String s : tags) t.add(Map.of("name", s));
        return Map.of("id", id, "name", name, "active", active, "tags", t, "nodes", List.of(nodes));
    }

    private static Map<String, Object> smtp(String id, String name) {
        return node("Mail", "n8n-nodes-base.emailSend", null, cred("smtp", id, name), null);
    }

    private static Map<String, Object> http(String url, Map<String, Object> creds) {
        return node("HTTP", "n8n-nodes-base.httpRequest", Map.of("url", url), creds, null);
    }

    @Test
    @SuppressWarnings("unchecked")
    void sameSmtpCredentialInThreeWorkflows() {
        List<DetectedService> r = detector.detect(List.of(
                wf("1", "A", true, List.of(), smtp("12", "Mailserver")),
                wf("2", "B", false, List.of(), smtp("12", "Mailserver")),
                wf("3", "C", true, List.of(), smtp("12", "Mailserver"))));
        assertEquals(1, r.size());
        DetectedService s = r.get(0);
        assertEquals("credential:smtp:12", s.key());
        assertEquals(ServiceCategory.EMAIL, s.category());
        assertEquals("E-Mail-Versand (SMTP) · Mailserver", s.label());
        assertEquals(3, s.usedBy().size());
        assertFalse(s.usedBy().get(1).workflowActive());
        assertEquals(List.of("Mail"), s.usedBy().get(0).nodeNames());
    }

    @Test
    @SuppressWarnings("unchecked")
    void twoSmtpCredentials() {
        List<DetectedService> r = detector.detect(List.of(
                wf("1", "A", true, List.of(), smtp("1", "X"), smtp("2", "Y"))));
        assertEquals(2, r.size());
    }

    @Test
    @SuppressWarnings("unchecked")
    void httpFixedUrlWithoutCredential() {
        List<DetectedService> r = detector.detect(List.of(
                wf("1", "A", true, List.of(), http("https://API.Example.com:8443/v1?x=1", null))));
        assertEquals(1, r.size());
        assertEquals("host:api.example.com", r.get(0).key());
        assertEquals(ServiceCategory.HTTP, r.get(0).category());
        assertEquals("api.example.com", r.get(0).host());
    }

    @Test
    @SuppressWarnings("unchecked")
    void httpExpressionWithoutCredential() {
        List<DetectedService> r = detector.detect(List.of(
                wf("1", "A", true, List.of(), http("={{ $json.url }}", null), http("https://a.com/{{ $json.x }}", null))));
        assertEquals(1, r.size());
        assertEquals("http:dynamic", r.get(0).key());
        assertEquals("HTTP-Aufrufe mit dynamischer Adresse", r.get(0).label());
        assertTrue(r.get(0).dynamicTargets());
    }

    @Test
    @SuppressWarnings("unchecked")
    void httpWithCredentialFixedAndDynamic() {
        List<DetectedService> r = detector.detect(List.of(
                wf("1", "A", true, List.of(), http("https://api.example.com/x", cred("notionApi", 5, "N"))),
                wf("2", "B", true, List.of(), http("=https://{{ $json.h }}", cred("notionApi", 5, "N")))));
        assertEquals(1, r.size());
        assertEquals("credential:notionApi:5", r.get(0).key());
        assertEquals("api.example.com", r.get(0).host());
        assertTrue(r.get(0).dynamicTargets());
        assertEquals(ServiceCategory.SAAS, r.get(0).category());
    }

    @Test
    @SuppressWarnings("unchecked")
    void disabledNodeIgnored() {
        assertTrue(detector.detect(List.of(wf("1", "A", true, List.of(),
                node("Mail", "n8n-nodes-base.emailSend", null, cred("smtp", "1", "X"), true)))).isEmpty());
    }

    @Test
    @SuppressWarnings("unchecked")
    void probeWorkflowIgnored() {
        assertTrue(detector.detect(List.of(wf("1", "P", true, List.of("controla-probe"), smtp("1", "X")))).isEmpty());
    }

    @Test
    @SuppressWarnings("unchecked")
    void unknownCredentialType() {
        List<DetectedService> r = detector.detect(List.of(wf("1", "A", true, List.of(),
                node("N", "x.y", null, cred("fooApi", "9", "Foo"), null))));
        assertEquals(ServiceCategory.OTHER, r.get(0).category());
        assertEquals("fooApi · Foo", r.get(0).label());
    }

    @Test
    @SuppressWarnings("unchecked")
    void httpNodeWithoutParametersAndGarbage() {
        List<Map<String, Object>> in = new ArrayList<>();
        in.add(wf("1", "A", true, List.of(), node("H", "n8n-nodes-base.httpRequest", null, null, null)));
        in.add(Map.of("id", "2", "nodes", "kaputt"));
        in.add(null);
        assertTrue(detector.detect(in).isEmpty());
    }

    @Test
    @SuppressWarnings("unchecked")
    void internalAddressesIgnored() {
        assertTrue(detector.detect(List.of(wf("1", "A", true, List.of(),
                http("http://localhost:5678/x", null), http("http://127.0.0.1/x", null),
                http("http://[::1]:80/x", null), http("http://redis/x", null)))).isEmpty());
    }

    @Test
    @SuppressWarnings("unchecked")
    void sortedByCategoryThenLabel() {
        List<DetectedService> r = detector.detect(List.of(wf("1", "A", true, List.of(),
                http("https://z.com", null), smtp("1", "B"),
                node("G", "x", null, cred("googleApi", "3", "G"), null))));
        assertEquals(List.of(ServiceCategory.EMAIL, ServiceCategory.GOOGLE, ServiceCategory.HTTP),
                r.stream().map(DetectedService::category).toList());
    }
}
