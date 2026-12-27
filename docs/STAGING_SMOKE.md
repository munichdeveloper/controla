# Smoke-Test gegen Staging

`frontend/e2e-staging` enthält Playwright-Tests, die gegen eine laufende Controla-Instanz laufen, standardmäßig die CE-Staging-Instanz auf Coolify (`https://controla.test.digitalsmallbusiness.de`). Anders als `frontend/e2e` wird nichts gemockt: Frontend, Backend und Datenbank werden so geprüft, wie sie deployt sind.

Geprüft wird nur lesend:

- `/api/license` antwortet mit Edition und Features
- die Login-Seite lädt und ein falsches Passwort wird mit „Benutzername oder Passwort ist ungültig.“ abgelehnt
- mit dem Staging-Zugang: Anmelden, Instanzübersicht lädt (`GET /api/instances` = 200), Sitzung übersteht Reload, Abmelden
- keine API-Antwort mit 5xx während der Tests

## Wann es läuft

Workflow `.github/workflows/staging-smoke.yml`: jede Nacht um 03:17 UTC, per Hand (Actions → Staging smoke → Run workflow, optional mit anderer URL) und bei PRs, die die Smoke-Tests selbst ändern.

## Zugang

Repo-Secret `STAGING_PASSWORD`. Die Community Edition kennt nur den festen Nutzer `admin` (Benutzername-Feld gesperrt), also ist das dessen Passwort. `STAGING_USERNAME` ist optional und nur für Premium-Instanzen mit E-Mail-Login nötig. Fehlt das Passwort, läuft nur der öffentliche Teil, der Login-Test wird übersprungen und der Lauf zeigt eine Warnung.

## Lokal

```bash
cd frontend
STAGING_USERNAME=… STAGING_PASSWORD=… npm run test:staging
# andere Instanz:
STAGING_URL=https://… npm run test:staging
```
