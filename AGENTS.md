# Leaderbeard Agent Map

Devin is the Autonomous Agentic Adaptive Developer executing this map.

```mermaid
flowchart LR
  R["Read rules"] --> B["Branch"] --> E["Edit TS"] --> C["Checks & Types"] --> T["Tests"] --> PR["Draft PR + Review"]
```

| Gate | Rule |
| --- | --- |
| Stack | Strict TypeScript (`100%` on Node 24+ and Cloudflare Workers) plus Thin Rust in `desktop-linux/` only |
| Ecosystems | GitHub, Cloudflare Free Edge (Workers, D1, R2, Turnstile, Email Routing), and AI Desktop MCP |
| Privacy | Zero personal email addresses, zero raw financial sheets, and zero secret values in tracked files or public `/mcp` |
| Writing | Visuals first (Mermaid and tables), plain, direct English (non-blocking) |
| Vocabulary | Use `rate`, `rating`, `rater`, and `nominate` across all pages and forms |
| AI Disclosure | Leaderbeard is an AI-powered Hero Agent and open-source leaderboard engine run by Colorado Startups (read-only over MCP; AI can make mistakes, so humans verify scores, nominations, and Cloudflare changes) |
| Checks | Run `node tools/checks.ts --self-test`, `node tools/checks.ts`, `npx tsc --noEmit`, and `node --test` |
| Tracking | Board `#38` cards are session-sized mini-plans for features, improvements, and substantial refactors; Issues are bounded bugs, errors, and quick fixes kept off the board (`Todo`, `In Progress`, `Done`) |
| Backlog Hygiene | Each card carries outcome, scope, non-goals, dependencies, and testable completion criteria; read full bodies, comments, and linked work before consolidating; move still-needed requirements to one canonical card or Issue; confirm exact targets before permanent deletion; report reviewed, rewritten, moved, consolidated, and deleted counts separately |
| Shipping | Branch from `origin/main`, sign off commits (`git commit -s`), open draft PR (`Closes #n` or `Card: PVTI_...`), never push `main` |
