# Controla - Community Edition

[![Periodic Quality Review](https://github.com/munichdeveloper/controla/actions/workflows/periodic-quality-review.yml/badge.svg?branch=main)](https://github.com/munichdeveloper/controla/actions/workflows/periodic-quality-review.yml)

Controla helps you run n8n reliably in production.

---

## Why Controla exists

If you are using n8n beyond simple automations, you will run into problems:

* workflows fail silently
* debugging becomes manual and slow
* multiple instances are hard to track
* scaling introduces instability

Controla gives you an operational layer on top of n8n.

---

## What you get

### 🔍 Centralized visibility

Monitor multiple n8n instances in one place.

### 🚨 Error awareness

See workflow errors across all instances without digging through logs.

### 📡 Status monitoring

Know immediately when an instance goes down.

### 🩺 Diagnostics

Find out why an instance has problems: DNS and reachability, TLS certificate, n8n health and database readiness, API key and failed executions in one report.

### 📊 Basic metrics

Understand execution behavior at a glance: failed executions grouped into error patterns, plus the latest workflow errors per instance.

### ✉️ Alerts

Get notified when something breaks.

---

## Who this is for

Controla is built for:

* developers running n8n in production
* builders of AI agents using n8n as orchestration layer
* freelancers and agencies managing multiple client instances

---

## What Controla is not

* not a replacement for n8n
* not a workflow builder
* not a low-code platform

Controla focuses on **operations, monitoring and reliability**.

---

## 🏗️ Architecture

* Backend: Spring Boot (Java 17)
* Frontend: Next.js 16, React 19 (TypeScript, Tailwind, TanStack Query)
* Database: PostgreSQL 16 (H2 for development)
* Auth: JWT (Spring Security)
* Deployment: Docker Compose

---

## How it works

Controla connects to your n8n instances and collects:

* workflow executions
* error events
* instance health data

This data is normalized and stored for:

* monitoring
* alerting
* analytics

---

## 🚀 Quick Start

### Hostinger VPS

[![Deploy on Hostinger](https://assets.hostinger.com/vps/deploy.svg)](https://www.hostinger.com/docker-hosting?compose_url=https%3A%2F%2Fraw.githubusercontent.com%2Fmunichdeveloper%2Fcontrola%2Frefs%2Fheads%2Fmain%2Fdocker-compose.hostinger.yml)

The button loads the production Compose file. A configured Traefik proxy, DNS
hostname and unique installation secrets are required. Follow the
[Hostinger deployment guide](docs/HOSTINGER.md) before deploying; maintainers must
publish the public container image once before the button is ready for use.

### Local prerequisites

* Docker & Docker Compose

### Start everything

```bash
cp .env.example .env
docker compose up -d
```

Open:
http://localhost:3000

---

### What you should see

After startup:

1. Register a user
2. Add your first n8n instance
3. Open the instance dashboard
4. See status + workflows + events

---

## 📋 Community Edition Scope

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
See [the confirmed CE decision](docs/CE_LIMIT_RECOMMENDATION.md).

Run backend validation with `mvn -B -pl backend verify`. The concurrency tests use
Testcontainers with PostgreSQL 16 and require a running Docker daemon.

---

## 🐳 Docker

### Build

```bash
docker build \
  --build-arg NEXT_PUBLIC_BACKEND_BASE_URL=/api \
  --build-arg BACKEND_URL=http://localhost:8081/api \
  -t controla .
```

### Run

```bash
docker run --env-file .env -p 3000:3000 controla
```

---

## 🔌 API Overview

### Auth

* POST /api/auth/login
* POST /api/auth/register
* GET /api/auth/me

Login failures are limited in memory for all editions: five failures for a username
or twenty from an IP within a rolling 15 minutes start a 15-minute lock. The fifth
or twentieth failure returns `429`, as do subsequent attempts, even with a correct
password. `Retry-After` gives the remaining seconds; rejected attempts do not extend
the lock. A successful login clears the username's failures, while IP failures remain.
In-flight authentications reserve quota atomically; excess concurrent requests get
`429` with a short retry until those attempts finish. Only confirmed failures start
the full lock, and infrastructure errors release their reservations.
Password-reset requests allow three per email and ten per IP in a rolling hour,
including requests for unknown accounts. Counters expire and reset on process restart;
these limits are intended for the single-instance CE deployment.

Configure `controla.auth.rate-limit.login-username-max-attempts`,
`login-ip-max-attempts`, `login-window`, `login-lock-duration`,
`password-reset-email-max-requests`, `password-reset-ip-max-requests` and
`password-reset-window` (all under the same prefix). Durations accept values such as
`15m` or `1h`. By default the client IP is `remoteAddr`. Only enable
`controla.auth.trust-forwarded-for=true` or `server.forward-headers-strategy=framework`
or `native` behind trusted forwarding infrastructure. With the explicit trust
property, `controla.auth.forwarded-for-trusted-hops` selects the address from the
right of `X-Forwarded-For` (default `1`), falling back to `remoteAddr` for a missing
or too-short header. Match this value to the actual chain of proxies adding
addresses; arbitrary client-supplied prefixes must never determine the IP.
With Spring's `framework` or `native` forwarding strategy, the resolver always uses
that strategy's `remoteAddr`, even if the explicit trust property is also enabled.
It never reinterprets leftover headers; configure trusted proxies in the strategy itself.
The combined Docker image runs a header-sanitizing ingress on port 3000, with
Next.js and Spring on container loopback. It enables auth header trust for that
private backend. Local Compose uses socket client IPs; Hostinger Compose trusts
one Traefik hop at the ingress. Both forward exactly one verified IP to Spring.
See the [deployment notes](docs/HOSTINGER.md#client-ips-and-authentication-limits)
before exposing a proxied installation.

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

---

## 🔐 Configuration

See `.env.example` for all configuration options.

---

## 📦 License

Controla Community Edition is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) and [licensing and distribution notes](docs/LICENSING.md); the decision and the CE/Premium boundary are recorded in [ADR-003](docs/04_decisions/ADR-003-open-core-apache-license.md). Previous releases remain under their originally published license (including AGPLv3).

---

## 🚧 Roadmap (excerpt)

* advanced alerting rules
* circuit breaker for workflows
* multi-user / teams
* integrations (Slack, Telegram)
* advanced analytics

---

## 🤝 Contributing

Contributions are welcome.

Before contributing, please open an issue to discuss your idea.

---

## 📚 Documentation

See `/docs` for:

* deployment
* architecture decisions
* technical details
