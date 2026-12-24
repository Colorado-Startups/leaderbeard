# MCP and AI Desktops

Leaderbeard is an AI-powered Hero Agent and open-source leaderboard engine run by Colorado Startups. Its MCP endpoint is read-only and AI can make mistakes, so verify leaderboard scores, nominations, and Cloudflare changes before publishing.

```mermaid
flowchart LR
  SPEC1["MCP 2026-07-28 (server/discover)"] --> CORE["Shared mcp/core.ts"]
  SPEC2["MCP 2025-06-18 (initialize)"] --> CORE
  CORE --> PROD["coloradostartups.org/mcp/leaderbeard (6 Unified Tools)"]
  CORE --> HTTP["Community Template Worker /mcp (6 Tools)"]
  CORE --> STDIO["Local Stdio Server"]
  CORE --> PACK["16-Surface Config Packager (@colorado-startups/character-kit/registry)"]
```

## Live Production Endpoint (`1.0.2`)

Endpoint: `https://coloradostartups.org/mcp/leaderbeard` (OIDC Registry `io.github.Colorado-Startups/leaderbeard`).

| Tool | Purpose |
| --- | --- |
| `search_directory` | Filter Colorado Startup, Investor, Community Sponsor, Mentor, and Contributor directories by query, category, and region (`economic-development` exposure tracked in `website#509`) |
| `entity_profile` | Fetch first-party profile, Proof readiness, and Bayesian Community Karma standing (`economic-development` exposure tracked in `website#509`) |
| `proof_leaderboard_status` | Query March-to-April verified Proof (`$` / `#`) status, live Contributor volume status, and 90-day purge rules (`economic-development` exposure tracked in `website#509`) |
| `karma_leaderboard` | Query Bayesian + 24-month decayed Community Karma tiers across startups, investors, sponsors, mentors, and contributors (`economic-development` tool enum tracked in `website#509`) |
| `contributor_leaderboard` | Rank public Colorado Startups GitHub contributors by `\|additions\| + \|deletions\|` and attach live World Impact Karma |
| `leaderboard_stats` | Summarize entity counts across all 6 leaderboards and regions (`economic-development` exposure tracked in `website#509`) |

## Standalone Community Template Tools (`mcp/`)

| Tool | Purpose |
| --- | --- |
| `search_directory` | Filter verified directory entries by name, sector, or region |
| `proof_leaderboard` | Query annual 3-year verified Proof (`$`) standings |
| `karma_leaderboard` | Query Bayesian + 24-month decayed Community Karma tiers |
| `entity_profile` | Fetch first-party profile, quorum progress, and quadrant placement |
| `quadrant_summary` | Aggregate counts across the four 2D Proof x Karma quadrants |
| `export_blueprint` | Export sanitized config and per-client MCP snippets |

## Shared `@colorado-startups/character-kit` Integration

| Module | Source | Role |
| --- | --- | --- |
| Protocol Constants | `@colorado-startups/character-kit/worker` | Exports `DUAL_SPEC_PROTOCOL_VERSIONS`, `LATEST_PROTOCOL_VERSION`, `SUPPORTED_PROTOCOL_VERSIONS`, and `LEGACY_PROTOCOL_VERSION` for `mcp/core.ts` |
| Client Registry | `@colorado-startups/character-kit/registry` | Exports `AI_CLIENTS` (`14` clients), `PRC_BLOCKED_DOMAINS`, and `renderClientRecipe`, extended with standalone `gemini`, `anythingllm`, and `m365-copilot` (`v2.4`) targets (`16` total) |
