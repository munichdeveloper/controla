# Kompatibilität der HTTP-API (CE-Backend)

Das Frontend wird unabhängig von den Backends ausgerollt und kann neuer oder älter sein als das
angeschlossene Backend. Feature-Keys ([ADR-002](04_decisions/ADR-002-feature-registry.md)) sagen nur, ob
es einen Endpunkt gibt, nicht in welcher Fassung. Deshalb gilt: **Die API wird nur additiv geändert.**

| Erlaubt | Nicht erlaubt (Bruch) |
|---|---|
| neue Endpunkte (Pfade, Methoden) | Pfade, Methoden, Parameter entfernen oder umbenennen |
| neue optionale Felder in Anfragen | Felder oder Enum-Werte entfernen oder umbenennen |
| neue Felder in Antworten, neue Enum-Werte in Antworten | Typ oder Format eines Felds ändern |
| | neue Pflichtfelder, Pflichtparameter oder einen Pflicht-Request-Body einführen |
| | Antwortfelder, die bisher immer vorhanden waren, optional machen |

## Der Test

`ApiSnapshotTest` (`backend/src/test/java/de/atstck/controla/api/`) erzeugt mit `springdoc-openapi` die
OpenAPI-Beschreibung aller Endpunkte unter `/api/**` aus den Controllern (ohne Datenbank) und vergleicht
sie mit der eingecheckten Datei [`docs/api/openapi-ce.json`](api/openapi-ce.json):

| Ergebnis | Test |
|---|---|
| unverändert | grün |
| nur Ergänzungen (neue Pfade, Methoden, optionale Felder, neue Antwortfelder) | rot, Hinweis auf das Neuschreiben der Datei |
| Brüche | rot, mit Liste der Brüche (`METHODE /pfad: Beschreibung`) |

Die Regeln stehen in `ApiCompatibility`, ihre Belege mit Beispiel-Beschreibungen in `ApiCompatibilityTest`.
Optionale Controller (hinter `@ConditionalOnProperty`, z. B. `DebugController`) gehören nicht zur
Beschreibung. Das Premium-Backend hat eine eigene Beschreibung (eigenes Repository).

## Datei neu schreiben

Nach einer additiven Änderung, vom Repository-Root:

```bash
mvn -B -pl backend test -Dtest=ApiSnapshotTest -Dapi.snapshot.update=true
```

Danach `docs/api/openapi-ce.json` mit der Änderung einchecken; der Diff zeigt genau, was die API
dazugewinnt. Bei Brüchen schreibt der Befehl **nichts**: erst den Bruch vermeiden oder eintragen (nächster Abschnitt).

## Bewusste Brüche

Ein unvermeidbarer Bruch wird in [`docs/api/breaking-changes.md`](api/breaking-changes.md) eingetragen
(Datum, Pfad, Grund, neuer Feature-Key); der Test liest diese Datei. Ein eingetragener Bruch lässt den Test
den Bruch hinnehmen, die Datei `openapi-ce.json` muss trotzdem neu geschrieben werden. Der Pfad gilt für alle
Methoden; mit vorangestellter Methode (`DELETE /api/instances/{id}`) nur für diese. Das Frontend nutzt die neue
Fassung nur hinter dem neuen Feature-Key (ADR-002); eine neue CE-Version und ein abgestimmtes Premium-Update
sind nötig (siehe AGENTS.md, „Erweiterungspunkte“).

## `/v3/api-docs` bleibt aus

`springdoc-openapi` ist nur eine Test-Abhängigkeit und ist nicht Teil des ausgelieferten Backends.
Zusätzlich setzt `application.properties` `springdoc.api-docs.enabled=false` und
`springdoc.swagger-ui.enabled=false`, damit auch ein Premium-Backend, das springdoc selbst einbindet, die
Beschreibung nicht versehentlich ausliefert; `ApiDocsDisabledTest` prüft das. Nur der Test schaltet die
Beschreibung ein.
