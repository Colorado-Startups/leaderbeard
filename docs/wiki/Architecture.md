# Architecture

```mermaid
flowchart TB
  DIR["Git Directory (YAML + First-Party HTTPS)"] --> VAL["Strict TypeScript Validator"]
  VAL --> DIST["Deterministic dist/*.json"]
  D1["Cloudflare D1 (Ratings + 90d Proof Vault)"] --> WORKER["Cloudflare Worker (HTML + JSON + /mcp)"]
  DIST --> WORKER
  R2["Cloudflare R2 (Media & Exports)"] --> WORKER
  WORKER --> AI["16 AI Desktops via /mcp"]
```

| Layer | Language & Runtime | Responsibility |
| --- | --- | --- |
| Core Engine (`src/` + `ui/`) | `100%` Strict TypeScript (`Node >= 24`) | Directory validation (including shared-host `host + pathname` mode for individual directories), `10` `TopicKind` values (`src/types.ts`) and `TOPIC_BLUEPRINTS` (`ui/src/forge-model.ts`, incl. `angel-investors` and `economic-development`, with `investors` labeled Investment Firms), optional `claiming` schema hooks (`src/types.ts` + `schemas/leaderboard.config.schema.json`), Proof projections, Bayesian + decay Karma, Boss audit checks |
| Edge Runtime (`worker/`) | Cloudflare Workers + D1 + R2 + Turnstile | Public HTML/JSON, `#rate-karma` anchor + `karma-<topic>` / `karma_<topic>` quest hooks, default `AUTH_MODE=account-required` ratings with immutable `sub`-keyed uniqueness across email changes and editions, update-anytime prefill via `GET /api/ratings/mine`, optional `AUTH_MODE=email-token` fallback, private Proof vault, 90-day auto-purge |
| MCP Bridge (`mcp/`) | Dual-spec Streamable HTTP + Stdio TS | `2026-07-28` (`server/discover`) + `2025-06-18` (`initialize`) via `@colorado-startups/character-kit/worker` and `/registry`; `6` template tools / `6` live production tools (`contributor_leaderboard` live) |
| Linux Desktop (`desktop-linux/`) | Tauri `2.13` (`TS ~85%` + Thin Rust `~450 LOC`) | Free open-source desktop installer and atomic `0600` AI CLI config merger |
