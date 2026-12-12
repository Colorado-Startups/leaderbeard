# Contributing to Leaderbeard

Thank you for contributing to `Colorado-Startups/leaderbeard` under our [Code of Conduct](CODE_OF_CONDUCT.md) and Apache-2.0 license.

```mermaid
flowchart LR
  Issue["Issue or Board Card"] --> Branch["Feature Branch"]
  Branch --> Checks["node tools/checks.ts && npx tsc --noEmit"]
  Checks --> Sign["git commit -s (DCO)"]
  Sign --> PR["Draft PR (disclose AI assistance)"]
  PR --> CI["Bastion CI"]
  CI --> Merge["Independent Review and Squash Merge"]
```

| Rule | Detail |
| --- | --- |
| DCO sign-off | Sign off every commit with `git commit -s` under the [Developer Certificate of Origin](https://developercertificate.org/) |
| AI disclosure | Note in your PR body if an AI agent helped draft code, tests, or docs |
| Three-ecosystem stack | Keep runtime architecture inside GitHub, Cloudflare Free Edge, and AI Desktop MCP |
| Language rule | Write strict TypeScript (`Node >= 24`, zero Python, zero runtime bloat) |
| Prose hygiene | Use visual tables and Mermaid diagrams with zero em dashes and zero spaced en dashes |

## Security Reports

Never open a public issue for a vulnerability. Follow [`SECURITY.md`](SECURITY.md).
