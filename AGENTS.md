# Leaderbeard Agent Map

```mermaid
flowchart LR
  R["Read rules"] --> B["Branch"] --> E["Edit TS"] --> C["Checks & Types"] --> T["Tests"] --> PR["Draft PR + Review"]
```

| Gate | Rule |
| --- | --- |
| Stack | Strict TypeScript (`100%` on Node 24+ and Cloudflare Workers) plus Thin Rust in `desktop-linux/` only |
| Ecosystems | GitHub, Cloudflare Free Edge (Workers, D1, R2, Turnstile, Email Routing), and AI Desktop MCP |
| Privacy | Zero personal email addresses, zero raw financial sheets, and zero secret values in tracked files or public `/mcp` |
| Writing | Visuals first (Mermaid and tables), one idea per sentence, zero em dashes, zero spaced en dashes |
| Vocabulary | Use `rate`, `rating`, `rater`, and `nominate` across all pages and forms |
| AI Disclosure | Leaderbeard is an AI agent and open-source leaderboard engine run by Colorado Startups |
| Checks | Run `node tools/checks.ts --self-test`, `node tools/checks.ts`, `npx tsc --noEmit`, and `node --test` |
| Tracking | Bugs and fixes go to Issues off the board; features live on Project Board `#38` (`Todo`, `In Progress`, `Done`) |
| Shipping | Branch from `origin/main`, sign off commits (`git commit -s`), open draft PR (`Closes #n` or `Card: PVTI_...`), never push `main` |
