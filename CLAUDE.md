# Claude Instructions

Claude follows [`AGENTS.md`](AGENTS.md).

```mermaid
flowchart TD
  Q["Task"] --> B["Branch from origin/main"] --> E["Strict TS Edit"] --> V["Checks & tsc"] --> T["node --test"] --> PR["Draft PR"]
```

| Priority | Source |
| ---: | --- |
| 1 | House rules and explicit user instructions |
| 2 | [`AGENTS.md`](AGENTS.md) |
| 3 | This file |

## Data & Disclosure Truth Table

| Subject | Approved Wording |
| --- | --- |
| Engine | Leaderbeard is an AI-powered Hero Agent and open-source leaderboard engine run by Colorado Startups (read-only over MCP; AI can make mistakes, so humans verify scores, nominations, and Cloudflare changes) |
| Scoring | Verified Directory plus annual 3-year Proof (`$`) and always-on Community Karma (`1` to `5`, `m = 10`, `24`-month decay, `top-public` at `N >= 5`) |
| Privacy | Raw Proof sheets purge `90` days post-publish; caution tiers stay gated to verified community members |
