# Frontend - Quick Setup

## 🚀 Schnellstart

```powershell
# 1. Dependencies installieren
npm ci

# 2. Dev-Server starten
npm run dev
```

Frontend läuft auf: **http://localhost:3000**

## Build und Prüfungen

Voraussetzungen: Node.js **24.22.0** und npm **11.9.0**. `.nvmrc` und
`packageManager` legen diese Versionen für lokale Entwicklung und CI fest.
Der Maven-Build installiert dieselben Versionen selbst (Frontend Maven Plugin
2.0.2, Java 17; Maven 3.9 empfohlen).

```sh
nvm install
nvm use
npm install --global npm@11.9.0
npm ci
npm run lint
npm test
npm run build
npm run typecheck
```

Der Build läuft vor dem expliziten Typecheck, damit Next.js 16 auch bei einem
frischen Checkout die in `tsconfig.json` referenzierten Routentypen erzeugt.
`npm ci` wird auch im Maven- und Docker-Build verwendet und ändert das Lockfile
nicht. Für den vollständigen Build vom Repository-Root `mvn -B clean verify`
mit Java 17 ausführen. Die PostgreSQL-Tests benötigen einen laufenden Docker-Daemon;
JaCoCo erzeugt den Coverage-Bericht unter `backend/target/site/jacoco`.
Die PR-CI baut außerdem das vollständige Docker-Image aus einem frischen Checkout.

Für die Browser-Regressionstests nach dem Build
`npx playwright install --with-deps chromium` und `npm run test:e2e` ausführen.
Die Tests starten den Produktions-Standalone-Server selbst. Abdeckung,
simulierte CE-/Premium-Verträge, Browser-Mindestversionen und Rollout/Rollback
sind in [DEPENDENCY_UPGRADE.md](../docs/DEPENDENCY_UPGRADE.md) dokumentiert.

## ⚙️ Lokale Konfiguration

### Backend läuft auf Port 8081?

Die `.env.local` Datei ist bereits konfiguriert für Port **8081**:

```env
NEXT_PUBLIC_BACKEND_URL=http://localhost:8081
BACKEND_URL=http://localhost:8081/api
```

✅ **Kein weiterer Schritt nötig!**

### Backend läuft auf Port 8080?

Bearbeite `.env.local` und ändere auf Port 8080:

```env
NEXT_PUBLIC_BACKEND_URL=http://localhost:8080
BACKEND_URL=http://localhost:8080/api
```

**Oder lösche `.env.local`** (dann wird `.env` mit Port 8080 verwendet)

## 🔄 Nach Änderungen

Nach dem Ändern der `.env.local`:

```powershell
# Stoppe Dev-Server (Strg+C)
# Starte neu
npm run dev
```

## 📚 Mehr Infos

Siehe [ENV_CONFIG.md](ENV_CONFIG.md) für:
- Detaillierte Konfiguration
- Troubleshooting
- Verschiedene Umgebungen
- API-Testing

## ✅ Checklist

- [x] `.env.local` vorhanden (Port 8081)
- [x] `.env` als Template
- [x] `.gitignore` aktualisiert
- [ ] `npm ci` ausgeführt
- [ ] Backend läuft auf Port 8081
- [ ] Frontend startet mit `npm run dev`

## 🔗 Links

- **Frontend:** http://localhost:3000
- **Backend:** http://localhost:8081
- **Backend Health:** http://localhost:8081/actuator/health


## 🐳 Eigenständiges Frontend-Image

`frontend/Dockerfile` baut ein Image nur mit dem Frontend (ohne Backend). Das Backend wird über die Next-Rewrite `/api/:path*` → `BACKEND_URL` unter derselben Herkunft erreicht, sodass Sitzungs- und `XSRF-TOKEN`-Cookie First-Party sind. Beide Werte werden beim Build festgelegt:

| Build-Argument | Standard | Bedeutung |
| --- | --- | --- |
| `NEXT_PUBLIC_BACKEND_BASE_URL` | `/api` | Basis-URL der API im Browser |
| `BACKEND_URL` | `http://localhost:8081/api` | Ziel der Rewrite `/api/:path*` |

```bash
docker build frontend --build-arg BACKEND_URL=https://backend.example.test/api -t controla-frontend
docker run -p 3000:3000 controla-frontend
```

Das Root-`Dockerfile` (Frontend + Backend in einem Image) bleibt davon unberührt.
