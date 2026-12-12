# Security Policy

## Reporting a Vulnerability

| Channel | Scope |
| --- | --- |
| [GitHub Private Vulnerability Reporting](https://github.com/Colorado-Startups/leaderbeard/security/advisories/new) | Security vulnerabilities, secret leaks, or authentication bypasses in this repository |

Never open a public issue, pull request, or commit for a suspected vulnerability.

## Security Boundaries

| Control | Implementation |
| --- | --- |
| Private Proof Vault | Raw annual financial and sponsor contract intake stays in private D1 tables and purges `90` days post-publish |
| Community Karma Privacy | Public JSON, HTML, and `/mcp` expose only aggregate counts, Bayesian scores, and `top-public` tiers |
| Turnstile and Email Verification | Community ratings require Cloudflare Turnstile and 1-click email token verification with zero public PII |
| Secrets | Credentials live strictly in Wrangler secrets or OS Keychain, never in git |
