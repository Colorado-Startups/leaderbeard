# Leaderbeard Visual Wiki

Leaderbeard is an AI-powered Hero Agent and open-source leaderboard engine run by Colorado Startups (`v1.0.2`). Its MCP endpoint is read-only and AI can make mistakes, so verify leaderboard scores, nominations, and Cloudflare changes before publishing.

```mermaid
flowchart LR
  OSS["Colorado-Startups/leaderbeard (Apache-2.0)"] --> C1["startup-leaderboard (Ascendus)"]
  OSS --> C2["investor-leaderboard: Investment Firms (Venturus)"]
  OSS --> C3["sponsor-leaderboard (Sponsorus)"]
  OSS --> C4["mentor-leaderboard (Mentorus)"]
  OSS --> C5["economic-development-leaderboard (Leaderbeard)"]
  OSS --> C6["Contributor Leaderboard (/contributors/)"]
  OSS --> C7["Angel Investors Leaderboard (Leaderbeard, planned)"]
  OSS --> AI["16 Verified AI Desktops (/mcp/leaderbeard)"]
  OSS --> LIN["Free Linux Desktop App (.deb / AppImage)"]
```

## Wiki Navigation

| Page | Covers |
| --- | --- |
| [Architecture](Architecture.md) | GitHub, Cloudflare Free Edge (Workers + D1 + R2 + Turnstile), and strict TypeScript layout |
| [Dual-Pillar Scoring](Dual-Pillar-Scoring.md) | Verified Directory, Past-Year Proof (`$` / `#` hrs), World Impact Karma math, and `claiming` schema hooks |
| [Forge of Standings Game](Forge-of-Standings-Game.md) | 5-Quest Setup, Balatro Synergy Deck, and 3 Real Audit Boss Battles |
| [MCP and AI Desktops](MCP-and-AI-Desktops.md) | Live `/mcp/leaderbeard` (`6` tools), template `mcp/` (`6` tools), stdio, and OIDC `server.json` |

## Autonomous Operations

| Workspace | Target |
| --- | --- |
| Features & Roadmap | [Project Board #38](https://github.com/orgs/Colorado-Startups/projects/38) |
| Bugs, Fixes & Blockers | [Repository Issues](https://github.com/Colorado-Startups/leaderbeard/issues) |
| Live MCP Endpoint | `https://coloradostartups.org/mcp/leaderbeard` |
| Official MCP Registry | `io.github.Colorado-Startups/leaderbeard` |
