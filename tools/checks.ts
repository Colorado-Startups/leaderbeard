// SPDX-License-Identifier: Apache-2.0
// Deterministic content, brand, vocabulary, and public-boundary checker with --self-test.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export interface CheckRule {
  readonly id: string;
  readonly pattern: RegExp;
  readonly description: string;
  readonly excludePaths?: readonly RegExp[];
}

export interface Violation {
  readonly file: string;
  readonly rule: string;
  readonly line: number;
  readonly excerpt: string;
}

const SKIP_DIRS = new Set([".git", "node_modules", ".wrangler", "dist", "target"]);
const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".mts",
  ".js",
  ".mjs",
  ".json",
  ".jsonc",
  ".yaml",
  ".yml",
  ".md",
  ".html",
  ".css",
  ".sql",
  ".toml",
]);

export const RULES: readonly CheckRule[] = [
  {
    id: "em-dash",
    pattern: /\u2014/,
    description: "Use a comma, semicolon, colon, or parentheses instead of an em dash.",
  },
  {
    id: "spaced-en-dash",
    pattern: / \u2013 /,
    description: "Remove spaced en dashes; use a comma, colon, or unspaced range.",
  },
  {
    id: "rating-term-check",
    pattern: /\b(v[o]t(e|es|ed|ing|er|ers)|b[a]ll[o]ts?|p[o]ll(s|ed|ing)?|el[e]ct(ion|ions)?)\b/i,
    description: "Use rate, rating, rater, and nominate terminology.",
  },
  {
    id: "franchise-name",
    pattern:
      /\b(tr[e]ebeard|bl[a]ckbeard|wh[i]tebeard|w[a]rcraft|t[o]lkien|z[e]lda|ir[o]nforge|m[o]ria|er[e]bor|g[a]ndalf|l[e]golas|h[a]rry\s+p[o]tter|d[u]mbledore)\b/i,
    description: "Keep external franchise names out of public files.",
  },
  {
    id: "public-boundary-leak",
    pattern: /(\$9[9]\b|\bUSD\s+9[9]\b|l[e]aderbeard-p[r]o|st[a]rtup-leaderboard-p[r]o|org\.coloradostartups\.leaderbeardapp)/i,
    description: "Never place store pricing or private companion repo identifiers in public files.",
  },
  {
    id: "co-abbreviation-prose",
    pattern: /\bCO\b/,
    description: "Spell out Colorado in prose instead of using the two-letter state abbreviation.",
    excludePaths: [/\.json$/i, /\.ts$/i, /\.yaml$/i, /\.yml$/i],
  },
];

function isTextFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  for (const ext of TEXT_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

export function scanText(file: string, content: string): Violation[] {
  const normalized = file.replace(/\\/g, "/");
  const lines = content.split(/\r?\n/);
  const violations: Violation[] = [];

  for (const rule of RULES) {
    if (rule.excludePaths?.some((rx) => rx.test(normalized))) continue;
    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i] ?? "";
      if (rule.pattern.test(lineText)) {
        violations.push({
          file: normalized,
          rule: rule.id,
          line: i + 1,
          excerpt: lineText.trim().slice(0, 120),
        });
      }
    }
  }
  return violations;
}

export function scanDirectory(rootDir: string): Violation[] {
  const out: Violation[] = [];

  function walk(current: string): void {
    for (const entry of readdirSync(current)) {
      if (SKIP_DIRS.has(entry)) continue;
      const full = join(current, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (st.isFile() && isTextFile(entry)) {
        const rel = relative(rootDir, full);
        const text = readFileSync(full, "utf8");
        out.push(...scanText(rel, text));
      }
    }
  }

  walk(rootDir);
  return out;
}

export function runSelfTest(): void {
  const cleanSample = [
    "# Colorado Leaderboard",
    "Rate companies on seven criteria; keep figures 1-5 and Colorado spelled out.",
  ].join("\n");
  assert.equal(scanText("docs/sample.md", cleanSample).length, 0, "clean sample must pass");

  const badEmDash = `Alpha${"\u2014"}Beta`;
  assert.equal(scanText("docs/bad.md", badEmDash).some((v) => v.rule === "em-dash"), true);

  const badEnDash = `Alpha ${"\u2013"} Beta`;
  assert.equal(scanText("docs/bad.md", badEnDash).some((v) => v.rule === "spaced-en-dash"), true);

  const badBallot = `Open the ${"v" + "o" + "t" + "e"} box now.`;
  assert.equal(scanText("docs/bad.md", badBallot).some((v) => v.rule === "rating-term-check"), true);

  const badFranchise = `Inspired by ${"T" + "r" + "e" + "e" + "b" + "e" + "a" + "r" + "d"}.`;
  assert.equal(scanText("docs/bad.md", badFranchise).some((v) => v.rule === "franchise-name"), true);

  const badLeak = `Buy for ${"$" + "9" + "9"} via ${"leaderbeard" + "-" + "pro"}.`;
  assert.equal(
    scanText("docs/bad.md", badLeak).some((v) => v.rule === "public-boundary-leak"),
    true,
  );

  const badState = "Headquartered in Denver, CO today.";
  assert.equal(scanText("docs/bad.md", badState).some((v) => v.rule === "co-abbreviation-prose"), true);
  assert.equal(scanText("schemas/sample.json", badState).length, 0);

  console.log("checks.ts --self-test passed (8 assertions).");
}

function main(): void {
  const args = new Set(process.argv.slice(2));
  if (args.has("--self-test")) {
    runSelfTest();
    return;
  }

  const violations = scanDirectory(process.cwd());
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`${v.file}:${v.line} [${v.rule}] ${v.excerpt}`);
    }
    process.exit(1);
  }
  console.log("checks.ts passed with 0 violations.");
}

main();
