# Dual-Pillar Scoring

```mermaid
flowchart LR
  P1["Layer 1: Verified Directory (A-Z)"] --> Q["2D Proof x Karma Quadrant"]
  P2["Layer 2: Past-Year Proof ($ or # hrs, March -> April, 90d purge)"] --> Q
  P3["Layer 3: World Impact Karma (m=10, 24m decay, N>=5 full-public)"] --> Q
```

| Parameter | Default Value | Purpose |
| --- | ---: | --- |
| Prior Mean (`C`) | `3.00` | Fixed scale midpoint so hidden rows never shift public rankings |
| Shrinkage Weight (`m`) | `10` | Prevents small rating counts from skewing standings |
| Recency Half-Life | `24` months | Exponential decay keeps community karma current |
| Public Quorum | `5` verified ratings | All 5 tiers publish publicly at `N >= 5` (`full-public`; optional `top-public` mode available) |
| Caution Tiers | `< 2.80` (`Gremlin`, `Goblin`) | Published publicly by default at quorum (`N >= 5`) in `full-public` mode |
| Raw Proof Purge | `90` days post-publish | Deletes private intake sheets while keeping verified aggregates |
| Anchor & Quest Hook | `#rate-karma` | Uniform deep-link anchor with `karma-<topic>` (`karma_<topic>` in D1) and verified-account session header |
| Rating Auth & Uniqueness | `AUTH_MODE=account-required` | Requires verified account session (`X-CS-Verified-Session`) with immutable `sub`; `SHA-256("leaderbeard:rater:sub:<sub>")` enforces one updatable rating per entity per account across email changes and editions, prefilled anytime via `GET /api/ratings/mine` (optional `AUTH_MODE=email-token` fallback) |
| Claiming Hooks (`claiming`) | Optional (`ClaimingConfig`) | `enabled`, `claimUrl`, `certificationRequired`, and `allowIndividuals` in `src/types.ts` and `schemas/leaderboard.config.schema.json` |
| Karma Tier Portraits | `Brand v5.12.0` (`#59`) | 5 sunlit Colympus mascots embedded as `96x96` WebP in `src/karma-tier-portraits.ts`; rendered in Character-register ladder/badges while Core-register stays text-only; all 5 tiers publish publicly at quorum |

## Seven Leaderboard Quest Keys

| Topic | `questKey` | `memberQuestId` |
| --- | --- | --- |
| `startups` | `karma-startups` | `karma_startups` |
| `investors` (Investment Firms) | `karma-investors` | `karma_investors` |
| `angel-investors` | `karma-angel-investors` | `karma_angel_investors` |
| `sponsors` | `karma-sponsors` | `karma_sponsors` |
| `mentors` | `karma-mentors` | `karma_mentors` |
| `contributors` | `karma-contributors` | `karma_contributors` |
| `economic-development` | `karma-economic-development` | `karma_economic_development` |
