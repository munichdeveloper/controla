# Technical reference and API overview

Technical details of the Community Edition. For installation see the [README](../README.md); for the full
machine-readable API description see [API compatibility](API_COMPATIBILITY.md) and [openapi-ce.json](api/openapi-ce.json).

## Architecture

* Backend: Spring Boot (Java 17)
* Frontend: Next.js 16, React 19 (TypeScript, Tailwind, TanStack Query)
* Database: PostgreSQL 16 (H2 for development)
* Auth: JWT (Spring Security)
* Deployment: Docker Compose

## How it works

Controla connects to your n8n instances and collects:

* workflow executions
* error events
* instance health data

This data is normalized and stored for:

* monitoring
* alerting
* analytics

## Community Edition Scope

* Unlimited connected n8n instances on your own infrastructure
* Basic monitoring
* Basic metrics
* Email alerts

The Community license reports `maxInstances: -1` (no product-side cap). Practical
capacity depends on your infrastructure and workload; this is not a throughput or
support SLA. Self-hosters operate and update Controla themselves. Manual workflow
export remains included; workflow import, scheduled Google Drive exports and
Enterprise/Companion features are not added by removing the instance cap.

The hosted offer (Managed Hosting) replaces the license service: Solo is EUR 29/month for up to 10
instances; Agency is EUR 79/month for up to 30 and adds import and scheduled Drive
exports. Finite extension limits remain enforced per tenant using a PostgreSQL
transaction and tenant-scoped advisory lock, including across backend processes.
See [the confirmed CE decision](CE_LIMIT_RECOMMENDATION.md).

Run backend validation with `mvn -B -pl backend verify`. The concurrency tests use
Testcontainers with PostgreSQL 16 and require a running Docker daemon.

## Docker

### Build

```bash
docker build \
  --build-arg NEXT_PUBLIC_BACKEND_BASE_URL=/api \
  --build-arg BACKEND_URL=http://localhost:8081/api \
  -t controla .
```

### Run

```bash
docker run --env-file .env -p 3000:3000 -p 8081:8081 controla
```

## API Overview

### Auth

* POST /api/auth/login
* POST /api/auth/register
* GET /api/auth/me – current user; 401 without a session
  (`?optional=true` answers 204 instead, used by the frontend's session check)

Login and password-reset requests have configurable in-memory limits in every
edition. See [authentication rate limits](AUTH_RATE_LIMITING.md) for defaults,
retry behavior and client-IP configuration behind a proxy.

### Instances

* GET /api/instances
  (`?includeArchived=true` includes archived instances; responses expose `archivedAt` and `slotAvailableAt`)
* POST /api/instances
* POST /api/instances/{id}/archive – pause monitoring and move the instance to the archive
* POST /api/instances/{id}/restore – restore an archived instance subject to the instance limit
* DELETE /api/instances/{id} – permanently delete configuration and API key; optional JSON body: `{"deleteExternalData":false}`
* GET /api/instances/{id}
* GET /api/instances/{id}/workflows
* GET /api/instances/{id}/events
* GET /api/instances/{id}/error-patterns – failed executions grouped by error
* GET /api/instances/{id}/export – manual workflow export (ZIP)
* GET /api/instances/{id}/diagnostics – diagnostic report (reachability, TLS, n8n health and readiness, API key, failed executions)

Instance lifecycle support is provided by the CE backend in this source version (1.3.0,
migration V9). Archive/restore controls require `instances.archive`; permanent deletion
requires `instances.delete`. Both keys are reported through `/api/license`. A missing or
false key hides its controls, including when connecting a newer frontend to an older backend.

`controla.instances.archive-slot-lock` is a duration, default `PT6H`. Active instances,
archives still within that period, and temporary reservations for deleted instances count
towards `maxInstances`. Deletion starts a new reservation at the deletion time; expired
reservations do not count and are cleaned up hourly. Restore reuses its own unexpired
reservation. At capacity, creation/restore returns `409 instance_limit_exceeded`; creation
with the same URL as a still-reserved archive/deletion returns `409 instance_slot_locked`
and `availableAt`. URL identity ignores host case, default ports and trailing slashes.
Unlimited licenses do not reject creation on account of these reservations.

Editions may provide an `InstanceSlotPolicy` bean to choose the duration per tenant.
`InstanceLifecycleListener` contributions receive `onArchived`, `onRestored` and
`beforeDelete(instance, options)` in the same transaction; exceptions roll back the operation.
CE has no additional persisted instance-dependent tables. Contributions clean up their
own dependent data and interpret `options.deleteExternalData()` (default `false`);
CE itself does not delete the external n8n installation or its workflows. External side
effects should be coordinated by the contributing module, for example through an outbox.

### License & features

* GET /api/license – edition, instance limit and the feature keys of the running backend

### Alerts

* GET /api/alerts/settings
* PUT /api/alerts/settings
