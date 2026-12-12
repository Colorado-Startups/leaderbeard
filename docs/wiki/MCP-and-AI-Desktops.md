# MCP and AI Desktops

```mermaid
flowchart LR
  SPEC1["MCP 2026-07-28 (server/discover)"] --> CORE["Shared mcp/core.ts"]
  SPEC2["MCP 2025-06-18 (initialize)"] --> CORE
  CORE --> HTTP["Cloudflare Worker /mcp + RFC 9728"]
  CORE --> STDIO["Local Stdio Server"]
  CORE --> PACK["13-Surface Config Packager"]
```

| Tool | Purpose |
| --- | --- |
| `search_directory` | Filter verified directory entries by name, sector, or region |
| `proof_leaderboard` | Query annual 3-year verified Proof (`$`) standings |
| `karma_leaderboard` | Query Bayesian + 24-month decayed Community Karma tiers |
| `entity_profile` | Fetch first-party profile, quorum progress, and quadrant placement |
| `quadrant_summary` | Aggregate counts across the four 2D Proof x Karma quadrants |
| `export_blueprint` | Export sanitized config and per-client MCP snippets |
