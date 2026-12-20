# Prüfung des n8n-API-Schlüssels (Scopes)

Ein API-Schlüssel einer n8n-Instanz kann eingeschränkte Scopes haben. Fehlt ein Scope, scheitern einzelne
Controla-Funktionen später still oder mit unklaren Fehlern. Die Schlüsselprüfung meldet vorab, welche Funktionen
mit dem Schlüssel nicht oder nur eingeschränkt funktionieren. Feature-Key: `instances.apiKeyCheck` (COMMUNITY).

n8n 3.7 und neuer liefert die aktiven Scopes des aufrufenden Schlüssels über `GET {baseUrl}/api/v1/discover`
(braucht selbst keinen Scope). Ältere Versionen antworten mit 404.

## Endpunkt

`POST /api/instances/api-key-check`

```json
{ "baseUrl": "https://n8n.example.com", "apiKey": "…", "instanceId": "inst_…" }
```

- `apiKey` gesetzt: Dieser Schlüssel wird geprüft (z. B. vor dem Anlegen oder Ändern einer Instanz).
- `apiKey` leer und `instanceId` gesetzt: Es wird der gespeicherte Schlüssel dieser Instanz verwendet. Nur
  Instanzen des eigenen Mandanten; eine fremde oder unbekannte `instanceId` ergibt `404`. Der gespeicherte
  Schlüssel wird nur an die gespeicherte Basis-URL der Instanz gesendet; eine abweichende `baseUrl` ergibt `400`
  (bei leerer `baseUrl` gilt die gespeicherte).
- Weder `apiKey` noch `instanceId`, oder keine Basis-URL: `400`.

Der Aufruf läuft über `service/InstanceHttpClient` (Zielrichtlinie, nur Redirects auf denselben Host) mit dem
Header `X-N8N-API-KEY`. Der Schlüssel wird nie zurückgegeben oder geloggt.

### Antwort

```json
{
  "keyValid": true,
  "scopesKnown": true,
  "scopes": ["workflow:list"],
  "missing": [
    { "key": "monitoring.executions", "label": "Monitoring der Ausführungen und Fehler",
      "impact": "REQUIRED", "missingScopes": ["execution:list"] }
  ]
}
```

| Fall | `keyValid` | `scopesKnown` | `missing` |
|---|---|---|---|
| `discover` liefert Scopes | `true` | `true` | Funktionen mit fehlenden Scopes |
| `discover` → 401 | `false` | `false` | leer |
| `discover` → 404 (n8n < 3.7) | `true`, wenn `GET /api/v1/workflows?limit=1` mit 200 antwortet, sonst `false` | `false` | leer |
| Instanz nicht erreichbar oder unerwartete Antwort | `false` | `false` | leer, Feld `error` mit kurzem Text (HTTP 200) |

`impact`: `REQUIRED` = die Funktion geht nicht, `OPTIONAL` = die Funktion ist eingeschränkt.

## Erweiterungspunkt

Schnittstelle `de.atstck.controla.instance.scopes.ApiKeyScopeRequirementProvider` mit
`Collection<ApiKeyScopeRequirement> requirements()`. Alle Beans werden gesammelt, Premium ergänzt eigene
Funktionen mit einer weiteren Bean. `ApiKeyScopeRequirement` enthält:

- `key`: eindeutiger Schlüssel der Funktion, z. B. `workflows.overview` (bei doppeltem Schlüssel gilt die zuerst gemeldete Anforderung)
- `label`: deutscher Anzeigetext
- `scopes`: Liste der benötigten n8n-Scopes (alle müssen vorhanden sein)
- `impact`: `REQUIRED` oder `OPTIONAL`

Das Paket `de.atstck.controla.instance.scopes` muss in Premium in die Paketlisten aufgenommen werden.

## Funktionen der Community Edition

Bereitgestellt von `CommunityScopeRequirements`, abgeleitet aus den Aufrufen in `service/N8nApiClient`.

| Key | Funktion | Scopes | Impact |
|---|---|---|---|
| `workflows.overview` | Workflow-Übersicht und Export | `workflow:list`, `workflow:read` | `REQUIRED` |
| `monitoring.executions` | Monitoring der Ausführungen und Fehler | `execution:list` | `REQUIRED` |
| `monitoring.workflowNames` | Workflow-Namen im Monitoring | `workflow:list` | `OPTIONAL` |
| `instances.status` | Erreichbarkeit und Versionsanzeige | `user:list` | `OPTIONAL` |
