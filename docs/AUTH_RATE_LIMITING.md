# Authentication rate limits

All editions limit password-login failures by both username and client IP, including
unknown usernames. The threshold failure returns HTTP 429 with `Retry-After` in
seconds. Correct credentials are also rejected during the lock. Rejected retries
do not extend the lock; after expiry, the failure budget starts fresh. Successful
login clears the username budget; the IP budget remains in place. For accounts
with 2FA, the username budget is cleared only after second-factor verification.

The following Spring properties can be overridden in deployment configuration:

| Property (`controla.auth.rate-limit.` prefix) | Default | Meaning |
| --- | --- | --- |
| `login-username-max-attempts` | `5` | Failures per username before locking |
| `login-ip-max-attempts` | `20` | Failures per IP before locking |
| `login-window` | `15m` | Sliding failure window |
| `login-lock-duration` | `15m` | Lock duration from the threshold failure |
| `reset-email-max-requests` | `3` | Allowed reset requests per email per window |
| `reset-ip-max-requests` | `10` | Allowed reset requests per IP per window |
| `reset-window` | `1h` | Sliding reset-request window |

Reset requests count before mail lookup, including unknown email addresses, and
are rejected with 429 once either budget is exhausted. The retry time is when
both budgets permit another request. Email budgets ignore surrounding whitespace
and letter case. Login username budgets use the same exact username as authentication.

By default, client IP is the servlet request's `remoteAddr`. `X-Forwarded-For` is
read only if `controla.auth.trust-forwarded-for=true` (environment variable
`CONTROLA_AUTH_TRUST_FORWARDED_FOR=true`) or `server.forward-headers-strategy` is
`framework` or `native`. When available, its first IP literal is used. Missing or
invalid headers fall back to `remoteAddr`; Spring/container forwarding may already
have resolved that address.

Enable forwarding trust only behind a trusted ingress that overwrites incoming
`X-Forwarded-For` and `Forwarded` headers and prevents direct access to the backend.
A proxy that preserves attacker-supplied values lets attackers choose the IP
budget. Without forwarding trust, users behind the same proxy share its IP budget.

State lives only in memory and is lost on restart. Each of the four tables is
bounded to 10,000 identifiers, reclaiming expired entries and then the oldest
entry if full. This is intended for the single-instance CE deployment. Blocked
attempts log the identifier and IP at WARN without credentials. The login page
shows the wait time rounded up to whole minutes.
