# Leaderbeard | Dual-Pillar Leaderboard Engine

| Identity | Access | Protocols |
| --- | --- | --- |
| Leaderbeard is an AI-powered Hero Agent and open-source leaderboard engine run by Colorado Startups. | Read-only MCP; humans verify scores and changes | `2026-07-28` (`server/discover`) and `2025-06-18` (`initialize`) |

```mermaid
flowchart LR
  Q["Community Question"] --> MCP["Leaderbeard MCP (/mcp or stdio)"]
  MCP --> DIR["Alphabetical A-to-Z Directory"]
  MCP --> PROOF["Annual 3-Year Proof ($) Ranges"]
  MCP --> KARMA["Bayesian + 24-Month Decayed Karma"]
  MCP --> QUAD["2D Proof x Karma Quadrants"]
```

## Read-Only Tools

| Tool | Use | Guardrail |
| --- | --- | --- |
| `search_directory` | Filter verified directory profiles by query, region, or sector | Alphabetical order with first-party HTTPS sources only |
| `proof_leaderboard` | Query annual 3-year verified Proof (`$`) standings | Exposes approved ranges only, never raw private dollar figures |
| `karma_leaderboard` | Query Bayesian and 24-month decayed Community Karma standings | Enforces `N >= 5` quorum and `top-public` caution-tier gating |
| `entity_profile` | Fetch one entity profile, Proof band, Karma status, and quadrant | Never exposes gated or below-quorum raw ratings |
| `quadrant_summary` | Aggregate counts across the four 2D Proof x Karma quadrants | Includes the Forge Integrity Synergy Multiplier summary |
| `export_blueprint` | Emit sanitized config and 13+ AI Desktop MCP snippets | Blocks `.cn` and PRC-hosted endpoint domains |

## Local Usage and Security

1. Run offline stdio mode with `node mcp/stdio-server.ts`.
2. Package all 13+ AI Desktop configs with `node scripts/package-plugins.ts --check`.
3. Leaderbeard is an AI-powered Hero Agent and open-source leaderboard engine run by Colorado Startups. Its MCP endpoint is read-only; AI can make mistakes, so verify leaderboard scores, nominations, and Cloudflare changes before publishing.
4. Never bypass quorum gating, never publish private Proof notes, and never configure `.cn` or PRC-hosted MCP endpoints.
