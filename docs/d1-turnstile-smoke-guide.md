# Cloudflare D1 + Turnstile Fail-Closed Deployment Smoke Guide

Visual deployment and smoke-test checklist for cloning a Leaderbeard Worker (`$0` Cloudflare Free tier).

```mermaid
flowchart LR
  D1["1. wrangler d1 create + migrations apply"] --> SEC["2. Secrets: TURNSTILE_SECRET_KEY + SITE_KEY"]
  SEC --> PUB["3. wrangler deploy (--remote smoke)"]
  PUB --> FAIL["4. Fail-Closed Check (503/403 without valid Turnstile)"]
  FAIL --> CRON["5. Daily Cron: 90d Raw Proof Purge + R2 Snapshot"]
```

## 1. Single-Command D1 Provisioning & Migrations

| Step | Command | Purpose |
| --- | --- | --- |
| Create D1 DB | `npx wrangler d1 create leaderbeard-demo-db` | Creates `DB` binding database (`worker/wrangler.jsonc`) |
| Create R2 Bucket | `npx wrangler r2 bucket create leaderbeard-demo-assets` | Creates `ASSETS_BUCKET` public snapshot store |
| Apply Local Migrations | `npx wrangler d1 migrations apply leaderbeard-demo-db --local` | Applies `0001_init.sql`, `0002_seed_demo.sql`, `0003_proof_amount_hours.sql` |
| Apply Remote Migrations | `npx wrangler d1 migrations apply leaderbeard-demo-db --remote` | Migrates production D1 schema & demo entities |

> **Never commit `database_id` or secrets.** Set `TOPIC=mentors` in `vars` for hours-based (`#`) Proof boards.

## 2. Fail-Closed Turnstile & Email Verification Secrets

| Secret / Var | Required in Prod | Failure Mode When Missing |
| --- | --- | --- |
| `TURNSTILE_SITE_KEY` | Yes (`wrangler secret put` or public `vars`) | Renders interactive challenge widget on `/` |
| `TURNSTILE_SECRET_KEY` | Yes (`npx wrangler secret put TURNSTILE_SECRET_KEY`) | `POST /api/ratings` and `POST /api/proof-intake` fail closed with HTTP `503` |
| `EMAIL_WEBHOOK_URL` | Yes for email delivery | Keeps rater SHA-256 hashes private; never stores raw email in D1 or public JSON |
| `DEMO_ALLOW_TEST_TOKENS` | Leave unset (`"0"`) | Must never be `"1"` outside isolated local Miniflare demos |

## 3. Live Smoke & 90-Day Cron Verification

```bash
# 1. Deploy Worker
cd worker && npx wrangler deploy

# 2. Verify fail-closed Turnstile guard (must return 403 or 503, never 201/202)
curl -i -X POST https://<your-worker>.workers.dev/api/proof-intake \
  -H "Content-Type: application/json" \
  -d '{"targetId":"alpine-compute","cycleYear":2026,"amountUsd":100000,"turnstileToken":"invalid-token"}'

# 3. Verify public read-only endpoints + MCP discovery
curl -sf https://<your-worker>.workers.dev/healthz
curl -sf https://<your-worker>.workers.dev/directory.json | head -c 400
curl -sf https://<your-worker>.workers.dev/mcp

# 4. Test scheduled 90-day purge locally with Miniflare / Wrangler dev
npx wrangler dev --test-scheduled --local
curl "http://127.0.0.1:8787/__scheduled?cron=0+3+*+*+*"
```

## 4. Automated Test Parity (`worker/test/worker.test.ts`)

Run the full Worker D1 + Turnstile + email-token + 90-day proof purge suite offline on Node 24+:

```bash
node --test worker/test/worker.test.ts
```

Verified behaviors covered in `worker/test/worker.test.ts`:
- Fail-closed HTTP `503` when `TURNSTILE_SECRET_KEY` is missing (`DEMO_ALLOW_TEST_TOKENS` unset) and HTTP `403` on missing/rejected Turnstile tokens.
- One-click SHA-256 email token confirmation (`rating_tokens` -> `verified_ratings`) with zero raw email leakage on `/`, `/directory.json`, `/stats.json`, or `/mcp`.
- Raw `proof_submissions` (`amount_usd`, `amount_hours`, `private_notes`) deleted `90` days after `published_at` while materialized `entity_aggregates` stay intact.
