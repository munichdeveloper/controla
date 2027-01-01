# Security Policy

## Reporting a vulnerability

Please report security vulnerabilities privately by email to
**security@controla.dev**, or through GitHub's
[private vulnerability reporting](https://github.com/munichdeveloper/controla/security/advisories/new)
for this repository. Do not open a public issue.

Please include:

- the affected version or commit,
- a description of the issue and its impact,
- steps to reproduce or a proof of concept, if you have one.

German or English is fine.

## What to expect

- We acknowledge your report within 3 working days.
- We tell you within 10 working days whether we confirm the issue and how we
  plan to fix it.
- We fix confirmed issues in the supported version line and publish a release
  with a security advisory. We credit you in the advisory unless you prefer
  not to be named.
- Please give us reasonable time to release a fix before you disclose the issue
  publicly. We aim for 90 days at most and will agree on a date with you.

## Supported versions

Security fixes are provided for the latest minor release line.

| Version | Supported |
| ------- | --------- |
| 1.7.x   | yes       |
| < 1.7   | no        |

Please update to the latest release before reporting. The Docker images
`controla-backend` and `controla-frontend` follow the same versions.

## Scope

This policy covers the Controla Community Edition in this repository. For
Controla Managed Hosting, use the same address; see also
https://controla.dev/.well-known/security.txt.

Out of scope: vulnerabilities in n8n itself (report them to n8n) and issues
that require an attacker to already control the host or the Controla admin
account.
