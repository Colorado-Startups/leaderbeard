# Leaderbeard

[![Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-005DE0.svg)](LICENSE)
[![Stack](https://img.shields.io/badge/Stack-GitHub%20%2B%20Cloudflare%20%2B%20MCP-001970.svg)](blueprints/leaderbeard.yaml)

Leaderbeard is an AI-powered Hero Agent and open-source leaderboard engine run by Colorado Startups. Its MCP endpoint is read-only and AI can make mistakes, so humans verify leaderboard scores, nominations, and Cloudflare changes before publishing. Communities launch a verified A-to-Z Directory, an annual past-year Proof (`$` or `#` hours) ranking, and an always-on Community Karma rating board on GitHub, `$0` Cloudflare Edge, and `16` AI Desktops in under `10` minutes.

## Architecture

```mermaid
flowchart LR
  OSS["1. Leaderbeard Engine (100% TypeScript)"] --> GH["2. GitHub Repo + YAML Directory + CI"]
  OSS --> CF["3. $0 Cloudflare Worker + D1 + R2 + Turnstile"]
  CF --> MCP["4. Dual-Spec /mcp (@colorado-startups/character-kit)"]
  MCP --> AI["5. 16 AI Desktops + Linux Desktop App ($0)"]
```

## Dual-Pillar Scoring System

| Layer | Cadence | Rule |
| --- | --- | --- |
| Verified Directory | Always on | Alphabetical A-to-Z records backed by first-party HTTPS sources with zero private financials in git |
| Proof Pillar (`$` / `#`) | Annual (`March` intake, `April` reveal) | Past-year verified activity (`$`) or mentored hours (`#`); raw verification files purge `90` days post-publish |
| Community Karma (`1` to `5`) | Always on | `5` to `7` weighted criteria (`sum = 1.00`) scoring impact, goodwill, and benefit to the world, Bayesian `m = 10` (`C = 3.0`), `24`-month half-life decay, `full-public` across all 5 tiers at `N >= 5` |
| 2D Quadrant | Always on | Plots verified Proof (`$`) against Community Karma (`Community Champions`, `Beloved Emerging`, `High Proof`, `Directory Only`) |

## Customer Blueprints Built on Leaderbeard

| Customer Instance | Past-Year Proof (`$` / `#`) Metric | Community Karma Pillar |
| --- | --- | --- |
| [Startup Leaderboard](https://github.com/Colorado-Startups/startup-leaderboard) (`Ascendus`) | `Revenue + Fundraised Amount + Costs` (`$`, past year) | World impact, goodwill & benefit (`7` weighted criteria) |
| [Investment Firms Leaderboard](https://github.com/Colorado-Startups/investor-leaderboard) (`Venturus`) | `Amount Invested` (`$`, past year) | World impact, goodwill & benefit (`7` weighted criteria) |
| Angel Investors Leaderboard (`Leaderbeard`) | `Past-Year Verified Personal Capital Invested ($)` | World impact, goodwill & benefit (`7` weighted criteria) |
| [Sponsor Leaderboard](https://github.com/Colorado-Startups/sponsor-leaderboard) (`Sponsorus`) | `Amount Sponsored` (`$`, past year) | World impact, goodwill & benefit (`7` weighted criteria) |
| [Mentor Leaderboard](https://github.com/Colorado-Startups/mentor-leaderboard) (`Mentorus`) | `Amount of Time Mentored` (`#` hours, past year) | World impact, goodwill & benefit (`7` weighted criteria) |
| [Contributor Leaderboard](https://coloradostartups.org/contributors/) (`Leaderbeard`) | `\|additions\| + \|deletions\|` across public Colorado Startups repos (`#` lines, past year) | World impact, goodwill & benefit (`7` weighted criteria) |
| Economic Development & SBDC Leaderboard (`Leaderbeard`) | `Past-Year Verified Capital & Grants Facilitated ($)` | World impact, goodwill & benefit (`7` weighted criteria) |

## Uniform `#rate-karma` Anchor & First-Rating Quest Contract

Every leaderboard hub and rating form exposes a unique `#rate-karma` deep-link anchor above or on the World Impact Karma form, with `data-quest-key`, `data-member-quest-id`, and `data-auth-mode="account-required"`. Default `AUTH_MODE=account-required` requires a verified account session (`X-CS-Verified-Session` with immutable `sub`), stores one updatable rating per entity per account across email changes and editions (`SHA-256("leaderbeard:rater:sub:<sub>")`), and prefills existing scores anytime via `GET /api/ratings/mine`. Set `AUTH_MODE=email-token` only when you need the legacy Turnstile plus one-click email token fallback.

| Board | `questKey` | `memberQuestId` (D1) | Canonical Rate Anchor |
| --- | --- | --- | --- |
| Startups (`Ascendus`) | `karma-startups` | `karma_startups` | `https://coloradostartups.org/leaderboard/rate/#rate-karma` |
| Investment Firms (`Venturus`) | `karma-investors` | `karma_investors` | `https://coloradostartups.org/investors/rate/#rate-karma` |
| Angel Investors (`Leaderbeard`) | `karma-angel-investors` | `karma_angel_investors` | `https://coloradostartups.org/angel-investors/rate/#rate-karma` |
| Sponsors (`Sponsorus`) | `karma-sponsors` | `karma_sponsors` | `https://coloradostartups.org/sponsor-leaderboard/rate/#rate-karma` |
| Mentors (`Mentorus`) | `karma-mentors` | `karma_mentors` | `https://coloradostartups.org/mentors/rate/#rate-karma` |
| Contributors (`Leaderbeard`) | `karma-contributors` | `karma_contributors` | `https://coloradostartups.org/contributors/rate/#rate-karma` |
| Economic Development (`Leaderbeard`) | `karma-economic-development` | `karma_economic_development` | `https://coloradostartups.org/economic-development/rate/#rate-karma` |

Worker `/api/ratings` responses include `{ rateAnchor: "#rate-karma", questKey, memberQuestId }`, and the template HTML dispatches a `leaderbeard:karma-rated` `CustomEvent` on `window` on success.

## Quickstart

Requirements: Node.js `>= 24`.

```bash
npm ci
node tools/checks.ts --self-test
node tools/checks.ts
npx tsc --noEmit
```

## Project Board & Visual Wiki

- [Public Project Board #38](https://github.com/orgs/Colorado-Startups/projects/38)
- [Visual Wiki](docs/wiki/Home.md)
- [Cloudflare D1 + Turnstile Smoke Guide](docs/d1-turnstile-smoke-guide.md)

## Contributing & AI Disclosure

Contributions require DCO sign-off (`git commit -s`). AI coding agents assisted in authoring this repository, and Leaderbeard is explicitly labeled as an AI-powered Hero Agent run by Colorado Startups wherever it appears.
