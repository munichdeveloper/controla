# Docker Deployment Guide

## Architecture

Controla uses a **single-container architecture** for the backend and frontend:

```
┌─────────────────────────────────────┐
│  Docker Container: controla         │
│                                     │
│  ┌──────────────────────────────┐  │
│  │  Backend (Spring Boot)       │  │
│  │  Port: 8081                  │  │
│  │  Process: java -jar ...      │  │
│  └──────────────────────────────┘  │
│                                     │
│  ┌──────────────────────────────┐  │
│  │  Frontend (Next.js)          │  │
│  │  Port: 3000                  │  │
│  │  Process: node server.js     │  │
│  └──────────────────────────────┘  │
│                                     │
│  Start Script: /app/start.sh       │
└─────────────────────────────────────┘
         ↓ Port Mapping ↓
    3000:3000    8081:8081
```

**See also:** [ADR-001: Single Container Deployment](04_decisions/ADR-001-single-container-deployment.md)

## Ports

| Port | Service | Description |
|------|---------|-------------|
| 3000 | Frontend | Next.js User Interface (bound to 127.0.0.1) |
| 8081 | Backend | Spring Boot REST API (bound to 127.0.0.1) |
| 5432 | PostgreSQL | Database (separate container, bound to 127.0.0.1) |

The Compose file publishes all ports on `127.0.0.1` only, so they are reachable from the host but not from the network. On a server, put a reverse proxy with TLS in front (Coolify/Traefik, Caddy, nginx) that reaches the `controla` container on port 3000 over the Docker network. Docker port publishing bypasses host firewalls such as ufw, so do not publish these ports on all interfaces.

## Node.js toolchain and image verification

The frontend build and application image use Node.js **24.22.0** and npm
**11.9.0**. The runtime copies Node and npm from the frontend builder, so the
same Node binary runs the standalone server. The frontend builder uses the
versioned `node:24.22.0-bookworm-slim` image; installing Node from a moving
NodeSource repository is no longer part of the runtime build.

Local Maven artifacts, `node_modules` and `.next` are excluded from the Docker
context to preserve the Linux dependencies installed by `npm ci`.

After building the image, run its integration smoke test:

```sh
docker build --tag controla:ci .
python3 .github/scripts/smoke-docker.py controla:ci
```

The test starts a disposable PostgreSQL 16 database and the complete application
image. It checks the Node/npm versions, login, authenticated API access through
the Next.js rewrite, unauthenticated rejection, the standalone login page and
its JavaScript/CSS assets. It uses the temporary database's generated admin
credentials without printing them, then removes its containers and network.
The PR CI runs this check after the Docker build; it does not publish an image
or release.

## Environment Variables

A complete template for Docker Compose is available in [`.env.example`](../.env.example).

### Backend (Spring Boot)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SERVER_PORT` | No | `8081` | Spring Boot backend port |
| `CORS_ALLOWED_ORIGINS` | No | `http://localhost:3000,http://localhost:3001` | Allowed browser origins |
| `SPRING_DATASOURCE_URL` | Yes | `jdbc:postgresql://postgres:5432/controla` in Compose | PostgreSQL JDBC URL |
| `SPRING_DATASOURCE_USERNAME` | Yes | `controla_user` | Database user |
| `SPRING_DATASOURCE_PASSWORD` | Yes | `controla_secure_password` | Database password |
| `CORE_BASE_URL` | Yes | `http://host.docker.internal:8081` | Agency Core API base URL |
| `CORE_API_TOKEN` | Yes | `dev-apikey-123` | Agency Core API token |
| `CORE_TENANT_ID` | Yes | `123e4567-e89b-12d3-a456-426614174000` | Agency Core tenant ID |
| `CONTROLA_SECURITY_MASTER_KEY` | Yes | none | Master key for encrypting API keys; at least 32 characters, generate with `openssl rand -hex 32` |
| `JWT_SECRET` | Yes | none | JWT signing secret; at least 32 characters, generate with `openssl rand -hex 32` |
| `JWT_EXPIRATION` | No | `86400000` | JWT lifetime in milliseconds |
| `CONTROLA_ADMIN_PASSWORD` | No | - | Start password for the initial `admin` user (at least 12 characters; shorter values abort startup). Ignored if `admin` already exists. If empty, a random password (24 characters, `SecureRandom`) is written to `/tmp/controla-initial-admin-password` in the container (owner-readable only; path configurable via `CONTROLA_ADMIN_PASSWORD_FILE`). The password is never logged. |
| `FRONTEND_URL` | No | `http://localhost:3000` | Public frontend URL used in password-reset links |

`CONTROLA_SECURITY_MASTER_KEY` and `JWT_SECRET` are mandatory and have no default:
Controla refuses to start (and `docker compose` refuses to run) if either is missing,
shorter than 32 characters, one of the former built-in defaults, or if both are equal.
Generate each with `openssl rand -hex 32`.

**Upgrade note:** installations that ran with the former default values must set their
own values before updating. Stored instance API keys are taken over automatically
(re-encrypted with the new master key at startup). Because the JWT secret changes,
all users have to sign in again.

### Update check

The backend knows its own version (from the build info) and tells signed-in users via
`GET /api/system/version` whether a newer Community release exists. To do so the **server**
(never the browser) asks `https://api.github.com/repos/munichdeveloper/controla/releases/latest`;
the result is cached for 12 hours, so the server contacts api.github.com about twice a day
(after a failed attempt it retries at most once per hour and keeps the last known result).
Only the request itself is sent (no instance data, no identifiers); GitHub sees the server's IP address.
A failing check never affects the application.

| Variable | Default | Description |
|----------|---------|-------------|
| `CONTROLA_UPDATE_CHECK_ENABLED` | `true` | Set to `false` for air-gapped or privacy-sensitive installs: no outbound call is made, the endpoint then only reports the current version (`checkEnabled: false`). |
| `CONTROLA_UPDATE_CHECK_REPOSITORY` | `munichdeveloper/controla` | GitHub repository (`owner/name`) whose latest release is compared with the running version. |

Equivalent properties: `controla.update-check.enabled` and `controla.update-check.repository`.

### AI model shutdowns

`GET /api/instances/{id}/ai-models` shows which workflows use AI models that a provider shuts down on a fixed date
(OpenAI, Anthropic, Google). The list of shutdown dates ships with the application
(`backend/src/main/resources/model-shutdowns.json`). Once a day the **server** (never the browser) fetches a newer
version of the list from the address below (3 second time limit; after a failure it retries at the earliest after one hour
and keeps the shipped list; invalid or older lists are discarded). Only a plain GET request is sent: no instance or
workflow data leaves the server. A failing refresh never affects the application.

| Variable | Default | Description |
|----------|---------|-------------|
| `CONTROLA_MODEL_SHUTDOWN_REFRESH_ENABLED` | `true` | Set to `false` for air-gapped or privacy-sensitive installs: no outbound call is made, the list shipped with the application is used. |
| `CONTROLA_MODEL_SHUTDOWN_REFRESH_URL` | `https://raw.githubusercontent.com/munichdeveloper/controla/main/backend/src/main/resources/model-shutdowns.json` | Address of the list (raw file of this repository on `main`). |

Equivalent properties: `controla.model-shutdowns.refresh.enabled` and `controla.model-shutdowns.refresh.url`.

### Frontend (Next.js)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NEXT_PUBLIC_BACKEND_BASE_URL` | No | `http://localhost:8081/api` | Client-side backend URL embedded into the browser bundle |
| `BACKEND_URL` | No | `http://localhost:8081/api` | Server-side backend URL used for rewrites and build-time configuration |

### Optional Mail / Password Reset

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `MAIL_HOST` | Optional | - | SMTP host for password reset emails |
| `MAIL_PORT` | Optional | `587` | SMTP port |
| `MAIL_USERNAME` | Optional | - | SMTP username |
| `MAIL_PASSWORD` | Optional | - | SMTP password |
| `MAIL_FROM` | No | `noreply@controla.local` | Sender email address |
| `MAIL_FROM_NAME` | No | `controla` | Sender display name |
| `PASSWORD_RESET_TOKEN_VALIDITY_HOURS` | No | `24` | Password reset token validity |
| `EMAIL_LOCALE` | No | `de_DE` | Language of all emails (alert confirmation, password reset, outage and recovery): `en`, `en_US`, `en-GB` etc. send English, everything else German |
| `EMAIL_BRANDING` | No | `controla` | Email template branding namespace |

⚠️ **Important:** `NEXT_PUBLIC_BACKEND_BASE_URL` is used during the frontend build. The Compose file therefore passes it both as a build argument and as a runtime environment variable.

## Docker Compose Example

```yaml
services:
  postgres:
    image: postgres:16-alpine
    ports:
      - "127.0.0.1:${POSTGRES_PORT:-5432}:5432"
    environment:
      POSTGRES_DB: ${POSTGRES_DB:-controla}
      POSTGRES_USER: ${POSTGRES_USER:-controla_user}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-controla_secure_password}
    volumes:
      - postgres_data:/var/lib/postgresql/data

  controla:
    build:
      context: .
      dockerfile: Dockerfile
      args:
        NEXT_PUBLIC_BACKEND_BASE_URL: ${NEXT_PUBLIC_BACKEND_BASE_URL:-http://localhost:8081/api}
        BACKEND_URL: ${BACKEND_URL:-http://localhost:8081/api}
    ports:
      - "127.0.0.1:3000:3000"
      - "127.0.0.1:8081:8081"
    environment:
      SERVER_PORT: ${SERVER_PORT:-8081}
      CORS_ALLOWED_ORIGINS: ${CORS_ALLOWED_ORIGINS:-http://localhost:3000,http://localhost:3001}
      CORE_BASE_URL: ${CORE_BASE_URL:-http://host.docker.internal:8081}
      CORE_API_TOKEN: ${CORE_API_TOKEN:-dev-apikey-123}
      CORE_TENANT_ID: ${CORE_TENANT_ID:-123e4567-e89b-12d3-a456-426614174000}
      SPRING_DATASOURCE_URL: ${SPRING_DATASOURCE_URL:-jdbc:postgresql://postgres:5432/controla}
      SPRING_DATASOURCE_USERNAME: ${SPRING_DATASOURCE_USERNAME:-controla_user}
      SPRING_DATASOURCE_PASSWORD: ${SPRING_DATASOURCE_PASSWORD:-controla_secure_password}
      CONTROLA_SECURITY_MASTER_KEY: ${CONTROLA_SECURITY_MASTER_KEY:?required}
      JWT_SECRET: ${JWT_SECRET:?required}
      JWT_EXPIRATION: ${JWT_EXPIRATION:-86400000}
      FRONTEND_URL: ${FRONTEND_URL:-http://localhost:3000}
      BACKEND_URL: ${BACKEND_URL:-http://localhost:8081/api}
      NEXT_PUBLIC_BACKEND_BASE_URL: ${NEXT_PUBLIC_BACKEND_BASE_URL:-http://localhost:8081/api}
    depends_on:
      - postgres

volumes:
  postgres_data:
```

## Container Startup Process

The container uses a shell script (`/app/start.sh`) to start both services:

```bash
#!/bin/sh
echo "Starting Backend..."
java -jar /app/backend.jar &
BACKEND_PID=$!
echo "Backend started with PID: $BACKEND_PID"

echo "Starting Frontend..."
cd /app/frontend && node server.js &
FRONTEND_PID=$!
echo "Frontend started with PID: $FRONTEND_PID"

wait $BACKEND_PID $FRONTEND_PID
```

This ensures that:
- Both processes run in parallel
- The container runs as long as at least one service is active
- Logs from both services appear in the container output

## Network Communication

### Server-side (Next.js SSR)

Next.js server → backend: `http://localhost:8081/api`

- Both services run in the same container
- `localhost` works directly
- No DNS or service discovery is needed

### Client-side (Browser)

Browser → backend: `http://<server-ip-or-domain>:8081/api`

- Port `8081` must be exposed
- `NEXT_PUBLIC_BACKEND_BASE_URL` defines the URL
- CORS is configured in the backend

### Why rewrites do not work in production

Next.js rewrites work in development mode. In the `standalone` production build, rewrites are evaluated at build time but do not act as a runtime reverse proxy.

**Alternatives:**
- ✅ Direct communication (current approach)
- ❌ Nginx reverse proxy (more complexity)
- ❌ Traefik/Caddy (additional operational overhead for the Community Edition)

## Commands

### Build and start

```bash
# Build everything from scratch
docker compose build --no-cache

# Start
docker compose up -d

# Follow logs
docker compose logs -f
```

### Debugging

```bash
# Open a shell in the container
docker exec -it controla-controla-1 sh

# Filter backend logs
docker logs controla-controla-1 2>&1 | grep "Spring"

# Filter frontend logs
docker logs controla-controla-1 2>&1 | grep "Frontend"

# Check processes in the container
docker exec controla-controla-1 ps aux

# Check ports
docker exec controla-controla-1 netstat -tlnp
```

### Health checks

```bash
# Backend health
curl http://localhost:8081/actuator/health

# Frontend health (HTML response)
curl http://localhost:3000

# Login test (backend API)
curl -X POST http://localhost:8081/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"<CONTROLA_ADMIN_PASSWORD>"}'
```

## Troubleshooting

### Frontend cannot reach the backend

**Symptom:** 404 or connection refused on an API call

**Solution:**
1. Check if `NEXT_PUBLIC_BACKEND_BASE_URL` is set:
   ```bash
   docker exec controla-controla-1 env | grep NEXT_PUBLIC
   ```

2. Check if the backend is running:
   ```bash
   curl http://localhost:8081/actuator/health
   ```

3. Check CORS logs in the backend:
   ```bash
   docker logs controla-controla-1 | grep CORS
   ```

### Only the backend starts, no frontend

**Symptom:** Port `3000` does not respond

**Solution:**
1. Check if frontend files were copied:
   ```bash
   docker exec controla-controla-1 ls -la /app/frontend
   ```

2. Check the start script:
   ```bash
   docker exec controla-controla-1 cat /app/start.sh
   ```

3. Start the frontend manually for debugging:
   ```bash
   docker exec -it controla-controla-1 sh
   cd /app/frontend
   node server.js
   ```

### Port conflict

**Symptom:** `bind: address already in use`

**Solution:**
```bash
# Check which process is using the port
netstat -ano | findstr :8081
netstat -ano | findstr :3000

# Windows: Kill process
taskkill /PID <PID> /F

# Or use different ports in docker-compose.yml:
ports:
  - "3001:3000"
  - "8082:8081"
```

## Performance

### Resource limits

```yaml
controla:
  build: .
  deploy:
    resources:
      limits:
        cpus: '2'
        memory: 2G
      reservations:
        cpus: '1'
        memory: 1G
```

### Log rotation

```yaml
controla:
  logging:
    driver: "json-file"
    options:
      max-size: "10m"
      max-file: "3"
```

## Production

For production deployment:

1. **Manage secrets:**
   ```bash
   # .env file (DO NOT commit!)
   POSTGRES_PASSWORD=<strong-password>
   CORE_API_TOKEN=<secret-token>
   CONTROLA_SECURITY_MASTER_KEY=<output of: openssl rand -hex 32>
   JWT_SECRET=<a different value from: openssl rand -hex 32>
   CONTROLA_ADMIN_PASSWORD=<at-least-12-chars>
   ```

   The initial `admin` password comes from `CONTROLA_ADMIN_PASSWORD`, or, if unset, from the
   file `/tmp/controla-initial-admin-password` in the container (`docker compose exec controla cat ...`).
   It is not written to the logs. Change it after the first login and remove the file.

   New encrypted values use `v1:` followed by Base64 of a random 12-byte IV and
   AES-GCM ciphertext with a 128-bit authentication tag; the prefix is authenticated
   as additional data and plaintext uses UTF-8. At startup, instance API keys in the
   legacy AES-ECB format are automatically re-encrypted, one transaction per instance.
   Already migrated values are skipped; unreadable values remain unchanged and produce
   a warning with the instance ID, followed by totals for migrated and failed values.
   Keep the existing master key and back up the database before upgrading; older
   versions that cannot read `v1:` cannot read migrated values. Values stored only by
   the Premium Edition are not automatically migrated; legacy reads remain supported.

2. **Set up HTTPS:**
   - Reverse proxy (Nginx/Traefik) in front of the container
   - SSL certificate (Let's Encrypt)

3. **Add health checks:**
   ```yaml
   controla:
     healthcheck:
       test: ["CMD", "curl", "-f", "http://localhost:8081/actuator/health"]
       interval: 30s
       timeout: 10s
       retries: 3
   ```

4. **Backups:**
   ```bash
   # Automate PostgreSQL backup
   docker exec controla-postgres pg_dump -U controla_user controla > backup-$(date +%Y%m%d).sql
   ```

## CE test instance (Coolify)

https://controla.test.digitalsmallbusiness.de does not build on the server. It uses
[`docker-compose.coolify-test.yml`](../docker-compose.coolify-test.yml), which pulls
`ghcr.io/munichdeveloper/controla:${CONTROLA_IMAGE_TAG:-main}`.

For every push to `main`, the `Publish Docker image` workflow builds, tests and publishes the image.
Its `deploy-test` job then runs [`deploy/coolify_test_deploy.py`](../deploy/coolify_test_deploy.py),
which triggers Coolify, waits up to 10 minutes per attempt and retries up to three times (after 2, 5
and 10 minutes; not on HTTP 401, 403 or 404). The result is recorded as a GitHub deployment in the
environment `controla:main-dj8r8uho4zxptmbtcwgfkxtz`.

| Actions secret | Value |
|----------------|-------|
| `COOLIFY_TEST_DEPLOY_WEBHOOK` | Deploy webhook URL of the **test** application. Never use `COOLIFY_DEPLOY_WEBHOOK`, which belongs to production. |
| `COOLIFY_TOKEN` | Coolify API token that may trigger and read deployments |

If either secret is missing, the job succeeds with a notice and records no deployment.

In the Coolify application, select `docker-compose.coolify-test.yml`, turn off auto deploy and make
sure Coolify creates no GitHub deployments of its own. `NEXT_PUBLIC_BACKEND_BASE_URL` and
`BACKEND_URL` are built into the image, so keep the application's values equal to the image defaults
(`/api` and `http://localhost:8081/api`).

## See Also

- [ADR-001: Single Container Deployment](04_decisions/ADR-001-single-container-deployment.md)
- [Glossary](../doc-meta/glossary.yaml)
- [System Architecture](../doc-meta/system.yaml)
