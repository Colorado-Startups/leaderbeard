# MCP and AI Desktops

```mermaid
flowchart LR
  SPEC1["MCP 2026-07-28 (server/discover)"] --> CORE["Shared mcp/core.ts"]
  SPEC2["MCP 2025-06-18 (initialize)"] --> CORE
  CORE --> PROD["coloradostartups.org/mcp/leaderbeard (6 Unified Tools)"]
  CORE --> HTTP["Community Template Worker /mcp (6 Tools)"]
  CORE --> STDIO["Local Stdio Server"]
  CORE --> PACK["13-Surface Config Packager"]
```

## Live Production Endpoint (`1.0.1`)

Endpoint: `https://coloradostartups.org/mcp/leaderbeard` (OIDC Registry `io.github.Colorado-Startups/leaderbeard`).

| Tool | Purpose |
| --- | --- |
| `search_directory` | Filter Colorado Startup, Investor, Community Sponsor, Mentor, and Contributor directories by query, category, and region |
| `entity_profile` | Fetch first-party profile, Proof readiness, and Bayesian Community Karma standing |
| `proof_leaderboard_status` | Query March-to-April verified Proof (`$` / `#`) status, live Contributor volume status, and 90-day purge rules |
| `karma_leaderboard` | Query Bayesian + 24-month decayed Community Karma tiers across startups, investors, sponsors, mentors, and contributors |
| `contributor_leaderboard` | Rank public Colorado Startups GitHub contributors by `\|additions\| + \|deletions\|` and attach live World Impact Karma |
| `leaderboard_stats` | Summarize entity counts across all 5 leaderboards and regions |

## Standalone Community Template Tools (`mcp/`)

| Tool | Purpose |
| --- | --- |
| `search_directory` | Filter verified directory entries by name, sector, or region |
| `proof_leaderboard` | Query annual 3-year verified Proof (`$`) standings |
| `karma_leaderboard` | Query Bayesian + 24-month decayed Community Karma tiers |
| `entity_profile` | Fetch first-party profile, quorum progress, and quadrant placement |
| `quadrant_summary` | Aggregate counts across the four 2D Proof x Karma quadrants |
| `export_blueprint` | Export sanitized config and per-client MCP snippets |
