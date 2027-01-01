# Controla - Community Edition

[![Periodic Quality Review](https://github.com/munichdeveloper/controla/actions/workflows/periodic-quality-review.yml/badge.svg?branch=main)](https://github.com/munichdeveloper/controla/actions/workflows/periodic-quality-review.yml)

Controla is a self-hosted operations dashboard that shows you when your n8n instances go down or their workflows fail, and helps you find out why.

![Instance overview with four n8n instances, one of them unreachable, and the latest workflow error](docs/images/overview.png)

## Features

* **All instances in one place:** connect any number of n8n instances and see their status, workflows and executions.
* **Errors at a glance:** failed executions grouped into error patterns, plus the latest workflow errors per instance.
* **Alerts for outage and recovery:** an email when an instance goes down and when it is back (requires SMTP settings).
* **Diagnostic report:** DNS and reachability, TLS certificate, n8n health and database readiness, API key and failed executions in one report.
* **Services overview:** the external services that the workflows of an instance use.
* **AI models with shutdown dates:** which workflows of an instance use AI models that are going to be switched off.
* **Instance management:** API key permission check, archive, restore, delete and manual workflow export (ZIP).
* **Two-factor login:** TOTP with recovery codes.

![Diagnostic report with a warning about an expiring TLS certificate](docs/images/diagnostics.png)

Controla works next to n8n. It does not replace it and is not a workflow builder. The user interface is available in German and English: it follows the language of your browser (German if the first preferred language is German, otherwise English), and you can switch it at any time.

## Quick start

You need [Git](https://git-scm.com/) and Docker with Docker Compose.

```bash
git clone https://github.com/munichdeveloper/controla.git
cd controla
sh scripts/quickstart-env.sh
docker compose -f docker-compose.quickstart.yml up -d
```

Then open http://localhost:3000. The first start takes a minute or two.

The script creates `.env` with random secrets and prints the username `admin` and the start password. It never changes an existing `.env`. Keep that file safe: without the keys in it, stored n8n API keys cannot be decrypted.

* **Windows:** run the commands in WSL or Git Bash.
* **ARM machines** (for example Apple Silicon): the image is built for amd64 and runs under emulation, which is slower. On ARM Linux, emulation has to be set up in Docker first.
* **n8n on the same machine:** `localhost` inside the container is not your machine. Use `http://host.docker.internal:5678` instead (adjust the port); n8n must be reachable from Docker.
* **Server access:** Controla listens on `127.0.0.1` only. To use it from the network, put a reverse proxy with TLS in front.
* **Login does not stick:** some browsers reject secure cookies on plain HTTP. Add `CONTROLA_AUTH_COOKIE_SECURE=false` to `.env` for local use only and run the `up -d` command again.
* **Earlier installation in the same folder:** an existing database volume keeps its old database and `admin` passwords. Reuse the `.env` that belongs to it.

## What happens next

1. Sign in as `admin` with the start password.
2. The setup wizard connects your first n8n instance (its address and an n8n API key) and offers to set up alerts.
3. Open the instance to see its status, workflows and errors.

Optional settings go into `.env`; then run the `up -d` command again.

* **Email alerts:** set `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` and `MAIL_FROM`.
* **Two-factor login:** set `CONTROLA_AUTH_TOTP_ENCRYPTION_KEY` to the output of `openssl rand -base64 32`, see [two-factor authentication](docs/TWO_FACTOR_AUTHENTICATION.md).

The user guide is at https://docs.controla.dev.

## Updating

1. Back up the database, and keep a copy of `.env` with it:

   ```bash
   docker compose -f docker-compose.quickstart.yml exec -T postgres pg_dump -U controla_user controla > controla-backup.sql
   ```

2. Pick the new version from the [releases](https://github.com/munichdeveloper/controla/releases) and set it in `.env`, for example `CONTROLA_IMAGE=ghcr.io/munichdeveloper/controla:<version>`.
3. Pull and restart:

   ```bash
   docker compose -f docker-compose.quickstart.yml pull
   docker compose -f docker-compose.quickstart.yml up -d
   ```

## Other ways to run Controla

### Hostinger VPS

[![Deploy on Hostinger](https://assets.hostinger.com/vps/deploy.svg)](https://www.hostinger.com/docker-hosting?compose_url=https%3A%2F%2Fraw.githubusercontent.com%2Fmunichdeveloper%2Fcontrola%2Frefs%2Fheads%2Fmain%2Fdocker-compose.hostinger.yml)

The button loads `docker-compose.hostinger.yml`. It needs a configured Traefik proxy, a DNS hostname and unique secrets, so follow the [Hostinger deployment guide](docs/HOSTINGER.md) first.

### Build from source

In a fresh clone, create `.env` and build the image with `docker-compose.yml`:

```bash
sh scripts/quickstart-env.sh
docker compose up -d --build
```

All settings are listed in `.env.example` and the [Docker deployment guide](docs/DOCKER_DEPLOYMENT.md).

## Community Edition and Managed Hosting

| | Community Edition | Managed Hosting |
| --- | --- | --- |
| Operation | You run and update it | Hosted for you |
| Price | Free, open source | Solo: EUR 29/month; Agency: EUR 79/month |
| Connected instances | No product-side limit | Solo: up to 10; Agency: up to 30 |
| Manual workflow export | Included | Included |
| Workflow import, scheduled Google Drive exports | Not included | Agency |

How many instances a self-hosted installation can handle depends on your infrastructure and workload; there is no throughput or support guarantee.

## Contributing

Contributions are welcome. Please open an issue to discuss your idea first, and read [CONTRIBUTING.md](CONTRIBUTING.md). Technical details and the API overview are in [docs/API.md](docs/API.md); more documentation is in [docs](docs/README.md).

## License

Controla Community Edition is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) and [licensing and distribution notes](docs/LICENSING.md); the decision and the CE/Premium boundary are recorded in [ADR-003](docs/04_decisions/ADR-003-open-core-apache-license.md). Earlier releases remain available under AGPLv3.
