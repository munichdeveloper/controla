# Two-factor authentication (Community and Premium)

The backend advertises `auth.two_factor` through `GET /api/license`. All plans,
including CE, support the endpoints below. The shared frontend offers enrollment,
recovery-code management and disabling at `/settings/security` when this key is
advertised. The security navigation entry is available when either
`auth.two_factor` or `auth.session_revocation` is supported. CE 1.5.0 contains
V10 (#212) and provides the 2FA endpoints; Premium must implement the same contract
before advertising the key. The admin reset remains API-only.

The QR code is encoded locally (`frontend/src/lib/qr.ts`, no dependency) and rendered as an SVG; provisioning
data is never sent to a QR service. Secrets, pending MFA tokens and recovery codes
remain in component memory. Codes are shown only after activation or regeneration,
with clipboard and text-file export. Because activation and disabling revoke all
sessions, the UI asks the user to sign in again, after saving any new codes.

Configure `controla.auth.totp-encryption-key` (environment variable
`CONTROLA_AUTH_TOTP_ENCRYPTION_KEY`) with a stable Base64-encoded 32-byte random
key, for example generated with `openssl rand -base64 32`. Keep it in the deployment's
secret store and back it up separately from the database. There is no default key;
without it, setup and TOTP verification return 503. An invalid configured key fails
startup. Changing this key requires decrypting and re-encrypting existing secrets;
simply replacing it makes existing TOTP secrets unreadable. An administrator can reset
2FA if the key or an authenticator is lost. Recovery codes still work without the key.

Secrets in `users.totp_secret` use AES-256-GCM with a random IV and the user ID as
authenticated data. Recovery codes use BCrypt and are only returned at creation.
No license upgrade is required.

| Endpoint | Request | Success |
| --- | --- | --- |
| `POST /api/auth/2fa/setup` | Authenticated, no body required | `{secret, otpauthUri}`; pending secret, issuer `Controla`, username label |
| `POST /api/auth/2fa/enable` | `{code}` | `{recoveryCodes: [...]}` with ten codes; enables 2FA |
| `POST /api/auth/2fa/disable` | `{password, code}` | 204; accepts TOTP or an unused recovery code, deletes secret and recovery codes |
| `POST /api/auth/2fa/recovery-codes` | `{code}` | `{recoveryCodes: [...]}`; replaces all old codes after TOTP or recovery verification |
| `POST /api/auth/login` | Existing username/password request | Existing session response, or `{mfaRequired: true, mfaToken}` for an enrolled user |
| `POST /api/auth/login/2fa` | `{mfaToken, code}` | Existing session response, accepting TOTP or an unused recovery code |
| `POST /api/admin/users/{id}/2fa/reset` | ADMIN session | 204; clears that user's pending enrollment or enabled 2FA and recovery codes |
| `GET /api/auth/me` | Authenticated | Existing user fields plus `twoFactorEnabled` |

Enrollment cannot replace an already enabled secret. Invalid authentication codes
return 401, missing enrollment or already enabled/disabled operations return 409,
and invalid request bodies return 400. The public second login step also works when
the browser carries an expired session cookie. Authenticated cookie writes retain
the existing CSRF requirement.

TOTP uses SHA-1, six digits, a 30-second period, and a ±1 period tolerance. Every
successful TOTP verification, including enrollment, consumes that counter. A code
used for enrollment cannot immediately be reused for login; wait for the next code
or use a recovery code. Previously accepted and older counters are rejected. The
counter and recovery-code consumption are persisted under a user row lock, including
when multiple backend processes share a database.

MFA tokens are opaque, expire after five minutes, and cannot serve as Bearer or
session-cookie credentials. A fresh password login replaces the user's previous
pending challenge. Only the derived user encryption key is retained with the
challenge; the plaintext password is never retained. The key enters `UserKeyCache`
only after successful authentication. Changes to the password, account status,
salt, tenant, or TOTP secret invalidate the pending challenge. Reset/disable also remove
pending local challenges. If the first login requested `X-Controla-Session-Cookie:
true`, the second step issues the existing HttpOnly cookie; otherwise it returns
the existing body token without a session cookie.

The shared `AuthRateLimiter` allows five failed password/second-factor attempts per
username in fifteen minutes; subsequent attempts return 429 until the window expires. At most 10,000 usernames are tracked; when the table is full, expired entries and then the oldest entry make room, so failures on other names never lock out everyone.
Successful password verification for an MFA account does not reset that budget.
The same budget protects enrollment, disable and recovery-code verification.
Limiter state and pending challenges are process-local: multi-process deployments
need login requests routed to the same backend and a shared edge rate limit.
Restarting a backend drops pending challenges; users can restart password login.

Activation, disabling and admin reset revoke all sessions through `session_version`
(#211). Premium controllers replacing CE authentication
must implement the same second-step flow before advertising this feature to their
frontend.
