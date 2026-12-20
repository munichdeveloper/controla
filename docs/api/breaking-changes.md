# Bewusste Brüche der CE-HTTP-API

Die HTTP-API des Community-Backends ändert sich nur additiv (siehe [API_COMPATIBILITY.md](../API_COMPATIBILITY.md)).
Ein Bruch, der nicht vermeidbar ist, wird hier eingetragen; erst dann lässt ihn `ApiSnapshotTest` zu
(die Datei `openapi-ce.json` muss danach trotzdem neu geschrieben werden).

Eine Zeile je Bruch, alle vier Spalten sind Pflicht:

- **Datum** im Format `yyyy-MM-dd`.
- **Pfad** wie in der API-Beschreibung, z. B. `/api/instances/{id}`; mit vorangestellter Methode
  (`DELETE /api/instances/{id}`) gilt der Eintrag nur für diese Methode, sonst für alle Methoden des Pfads.
- **Grund**: warum der Bruch nötig ist.
- **Neuer Feature-Key** (ADR-002), hinter dem das Frontend die neue Fassung nutzt; ältere Backends
  melden ihn nicht, das Frontend bleibt dort bei der alten Fassung.

| Datum | Pfad | Grund | Neuer Feature-Key |
|---|---|---|---|

Noch keine Einträge.
