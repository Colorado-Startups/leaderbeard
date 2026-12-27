// SPDX-License-Identifier: Apache-2.0
// Worker integration tests using Node 24+ built-in sqlite: zero PII/raw-$ leaks, 90d purge, and quorum/caution gating.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { AI_SURFACE_IDS } from "../../mcp/surfaces.ts";
import { runBossPhantomLedger } from "../../src/proof.ts";
import type { RawProofSubmission } from "../../src/types.ts";
import { validateDirectoryEntities } from "../../src/validator.ts";
import {
  buildWorkerKarmaConfig,
  recomputeAggregates,
  resolveWorkerTopic,
  type D1Database,
  type D1PreparedStatement,
  type D1Result,
  type DirectoryPayload,
  type R2Bucket,
  type R2ObjectBody,
  type R2PutOptions,
  type StatsPayload,
  type WorkerEnv,
} from "../src/db.ts";
import { createWorkerHandler, type WorkerHandler } from "../src/index.ts";
import { sha256Hex } from "../src/ratings.ts";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const INIT_SQL = readFileSync(join(TEST_DIR, "../migrations/0001_init.sql"), "utf8");
const SEED_SQL = readFileSync(join(TEST_DIR, "../migrations/0002_seed_demo.sql"), "utf8");
const HOURS_MIGRATION_SQL = readFileSync(
  join(TEST_DIR, "../migrations/0003_proof_amount_hours.sql"),
  "utf8",
);
const RATER_INDEX_MIGRATION_SQL = readFileSync(
  join(TEST_DIR, "../migrations/0004_ratings_rater_hash_index.sql"),
  "utf8",
);

function createSqliteD1Adapter(db: DatabaseSync): D1Database {
  function makeStatement(query: string, bound: unknown[] = []): D1PreparedStatement {
    return {
      bind(...values: unknown[]): D1PreparedStatement {
        return makeStatement(query, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const stmt = db.prepare(query);
        const row = stmt.get(...(bound as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName !== undefined) {
          return (row[colName] as T | undefined) ?? null;
        }
        return row as T;
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const stmt = db.prepare(query);
        const info = stmt.run(...(bound as never[]));
        return {
          results: [],
          success: true,
          meta: {
            changes: Number(info.changes),
            last_row_id: Number(info.lastInsertRowid),
          },
        };
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const stmt = db.prepare(query);
        const rows = stmt.all(...(bound as never[])) as T[];
        return {
          results: rows,
          success: true,
        };
      },
      async raw<T = unknown[]>(): Promise<T[]> {
        const stmt = db.prepare(query);
        const rows = stmt.all(...(bound as never[])) as Record<string, unknown>[];
        return rows.map((r) => Object.values(r)) as T[];
      },
    };
  }

  return {
    prepare(query: string): D1PreparedStatement {
      return makeStatement(query);
    },
    async batch<T = Record<string, unknown>>(statements: readonly D1PreparedStatement[]): Promise<D1Result<T>[]> {
      const results: D1Result<T>[] = [];
      db.exec("BEGIN");
      try {
        for (const stmt of statements) {
          results.push(await stmt.run<T>());
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return results;
    },
    async exec(query: string): Promise<{ count: number; duration: number }> {
      db.exec(query);
      return { count: 1, duration: 0 };
    },
  };
}

function createMemoryR2Bucket(): { bucket: R2Bucket; objects: Map<string, string> } {
  const objects = new Map<string, string>();
  const bucket: R2Bucket = {
    async get(key: string): Promise<R2ObjectBody | null> {
      const text = objects.get(key);
      if (text === undefined) return null;
      return {
        key,
        size: text.length,
        async text(): Promise<string> {
          return text;
        },
        async json<T = unknown>(): Promise<T> {
          return JSON.parse(text) as T;
        },
      };
    },
    async put(
      key: string,
      value: string | ArrayBuffer | ArrayBufferView | ReadableStream | null,
      _options?: R2PutOptions,
    ): Promise<unknown> {
      if (typeof value === "string") {
        objects.set(key, value);
      } else if (value === null) {
        objects.delete(key);
      } else if (value instanceof ArrayBuffer) {
        objects.set(key, new TextDecoder().decode(value));
      } else if (ArrayBuffer.isView(value)) {
        objects.set(key, new TextDecoder().decode(value));
      }
      return { key };
    },
    async delete(keys: string | readonly string[]): Promise<void> {
      const list = typeof keys === "string" ? [keys] : keys;
      for (const k of list) objects.delete(k);
    },
  };
  return { bucket, objects };
}

function setupTestHarness(options: {
  nowIso?: string;
  topic?: string;
  authMode?: "account-required" | "email-token";
  turnstileSecret?: string;
  emailWebhookUrl?: string;
  allowDemoPreview?: boolean;
  demoAllowTestTokens?: boolean;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
} = {}): {
  sqlite: DatabaseSync;
  env: WorkerEnv;
  r2Objects: Map<string, string>;
  handler: WorkerHandler;
  setNow: (iso: string) => void;
} {
  let currentNow = options.nowIso ?? "2026-12-11T12:00:00.000Z";
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(INIT_SQL);
  sqlite.exec(SEED_SQL);
  sqlite.exec(HOURS_MIGRATION_SQL);
  sqlite.exec(RATER_INDEX_MIGRATION_SQL);

  const db = createSqliteD1Adapter(sqlite);
  const { bucket, objects } = createMemoryR2Bucket();

  const env: WorkerEnv = {
    DB: db,
    ASSETS_BUCKET: bucket,
    COMMUNITY_NAME: "Colorado Ecosystem Demo",
    SITE_URL: "https://leaderbeard-demo.coloradostartups.workers.dev",
    TOPIC: options.topic ?? "startups",
    KEEPER_NAME: "Leaderbeard",
    VISIBILITY_MODE: "full-public",
    TURNSTILE_SECRET_KEY: options.turnstileSecret,
    EMAIL_WEBHOOK_URL: options.emailWebhookUrl,
    ALLOW_DEMO_TOKEN_PREVIEW: options.allowDemoPreview ? "true" : undefined,
    DEMO_ALLOW_TEST_TOKENS: options.demoAllowTestTokens ? "1" : undefined,
    AUTH_MODE: options.authMode,
  };

  const handler = createWorkerHandler({
    now: () => currentNow,
    fetchImpl: options.fetchImpl,
  });

  return {
    sqlite,
    env,
    r2Objects: objects,
    handler,
    setNow(iso: string) {
      currentNow = iso;
    },
  };
}

test("seeded directory is alphabetically sorted, validator-compliant, and publishes all five tiers at quorum", async () => {
  const { env, handler } = setupTestHarness();
  await recomputeAggregates(env.DB, buildWorkerKarmaConfig(env), "2026-12-11T12:00:00.000Z");

  const dirRes = await handler.fetch(new Request("https://leaderbeard.example/directory.json"), env);
  assert.equal(dirRes.status, 200);
  const dir = (await dirRes.json()) as DirectoryPayload;

  assert.equal(dir.entities.length, 8);
  assert.ok(dir.aiDisclosure.includes("AI-powered Hero Agent"));
  assert.ok(dir.aiDisclosure.includes("Read-only"));
  assert.equal(/ai[-_ ]agents?/i.test(dir.aiDisclosure), false);
  const names = dir.entities.map((e) => e.name);
  const sortedNames = [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), "en"));
  assert.deepEqual(names, sortedNames);

  // Seeded directory satisfies core first-party HTTPS & uniqueness validator rules.
  validateDirectoryEntities(
    dir.entities.map((e) => ({
      id: e.id,
      name: e.name,
      website: e.website,
      region: e.region,
      sector: e.sector,
      description: e.description,
      sources: e.sources,
    })),
  );

  // <5 quorum entities remain collecting and hide Karma scores/tiers.
  const clearCreek = dir.entities.find((e) => e.id === "clear-creek-bio");
  assert.ok(clearCreek);
  assert.equal(clearCreek.visibilityStatus, "collecting");
  assert.equal(clearCreek.quorumProgress, "3/5");
  assert.equal(clearCreek.quorumMet, false);
  assert.equal(clearCreek.karma, null);

  const pikesPeak = dir.entities.find((e) => e.id === "pikes-peak-cloud");
  assert.ok(pikesPeak);
  assert.equal(pikesPeak.visibilityStatus, "collecting");
  assert.equal(pikesPeak.quorumProgress, "2/5");
  assert.equal(pikesPeak.karma, null);

  // Caution-tier entity publishes publicly at quorum in default full-public mode.
  const frontRange = dir.entities.find((e) => e.id === "front-range-grid");
  assert.ok(frontRange);
  assert.equal(frontRange.visibilityStatus, "public");
  assert.equal(frontRange.quorumMet, true);
  assert.ok(frontRange.karma !== null);
  assert.equal(frontRange.karma.tier.label, "Gremlin");
  assert.equal(frontRange.quadrantId, "directory-only");

  // Public stats endpoint reports league breakdowns and 3.0x synergy.
  const statsRes = await handler.fetch(new Request("https://leaderbeard.example/stats.json"), env);
  assert.equal(statsRes.status, 200);
  const stats = (await statsRes.json()) as StatsPayload;
  assert.equal(stats.totals.entities, 8);
  assert.equal(stats.totals.publicKarmaEntities, 6);
  assert.equal(stats.totals.collectingEntities, 2);
  assert.equal(stats.totals.gatedCautionEntities, 0);
  assert.equal(stats.totals.verifiedProofEntities, 5);
  assert.equal(stats.integritySynergy.multiplier, 3.0);
  assert.ok(stats.regionLeagues.length >= 4);
  assert.ok(stats.cohortLeagues.length >= 3);

  // Light-only #001970 navy-floor HTML includes key surfaces and publishes all 5 tiers in full-public mode.
  const htmlRes = await handler.fetch(new Request("https://leaderbeard.example/"), env);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.ok(html.includes("#001970"));
  assert.ok(html.includes("light only"));
  assert.ok(html.includes("Directory A-Z"));
  assert.ok(html.includes("Region Leagues"));
  assert.ok(html.includes("Cohort Leagues"));
  assert.ok(html.includes("3/5 Collecting"));
  assert.ok(html.includes("2D Proof ($) x Community Karma Quadrant"));
  assert.ok(html.includes("AI-powered Hero Agent"));
  assert.ok(html.includes("data-karma-tier-ladder"));
  assert.equal((html.match(/class="tier-portrait"/g) ?? []).length, 5);
  const directoryTableMatch = html.match(/<h2>Directory A-Z, Proof[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/);
  assert.ok(directoryTableMatch, "expected Directory A-Z table body");
  const directoryTbody = directoryTableMatch[1] ?? "";
  assert.ok(directoryTbody.includes("Gremlin"));
});

test("read path enforces top-public caution gating when VISIBILITY_MODE is top-public", async () => {
  const { sqlite, env, handler } = setupTestHarness();
  const topPublicEnv = { ...env, VISIBILITY_MODE: "top-public" };
  sqlite
    .prepare(
      `UPDATE entity_aggregates
       SET visibility_status = 'public', bayesian_score = 2.4, weighted_score = 1.8, tier_id = 'rocky-path', tier_label = 'Gremlin', tier_tone = 'caution'
       WHERE target_id = 'front-range-grid'`,
    )
    .run();

  const dir = (await handler
    .fetch(new Request("https://leaderbeard.example/directory.json"), topPublicEnv)
    .then((r) => r.json())) as DirectoryPayload;
  const gated = dir.entities.find((e) => e.id === "front-range-grid");
  assert.ok(gated);
  assert.equal(gated.visibilityStatus, "gated-caution");
  assert.equal(gated.karma, null);
});

test("read path auto-recomputes legacy NULL-score gated-caution rows in full-public mode", async () => {
  const { env, handler } = setupTestHarness();
  // Do NOT call recomputeAggregates first; seeded 0002_seed_demo.sql has front-range-grid as gated-caution with NULL scores.
  const dir = (await handler
    .fetch(new Request("https://leaderbeard.example/directory.json"), env)
    .then((r) => r.json())) as DirectoryPayload;
  const published = dir.entities.find((e) => e.id === "front-range-grid");
  assert.ok(published);
  assert.equal(published.visibilityStatus, "public");
  assert.ok(published.karma !== null);
  assert.equal(published.karma.tier.label, "Gremlin");
});

test("zero PII or raw USD figures leak across public HTML and JSON endpoints", async () => {
  const { sqlite, env, handler } = setupTestHarness({
    authMode: "email-token",
    allowDemoPreview: true,
    demoAllowTestTokens: true,
  });

  // Submit a private Proof ($) sheet with a distinctive exact USD figure and private note.
  const proofRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/proof-intake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "pikes-peak-cloud",
        cycleYear: 2026,
        amountUsd: 7345123,
        growthPct: 312,
        privateNotes: "confidential-ledger-secret-9876",
        turnstileToken: "valid-demo-turnstile-token",
      }),
    }),
    env,
  );
  assert.equal(proofRes.status, 201);
  const proofJson = (await proofRes.json()) as Record<string, unknown>;
  assert.equal(proofJson["displayRange"], "$1M to $10M");
  assert.equal("amountUsd" in proofJson, false);
  assert.equal("privateNotes" in proofJson, false);

  // Verified Proof row with published_at = NULL must not publish in entity_aggregates.
  sqlite
    .prepare(
      `INSERT INTO proof_submissions (
        id, target_id, cycle_year, amount_usd, growth_pct, private_notes, submitted_at, published_at, purge_after, verified
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 1)`,
    )
    .run("ps-unpublished-null", "clear-creek-bio", 2026, 2500000, 150, "unpublished-vault-note", "2026-12-10T00:00:00.000Z");
  await recomputeAggregates(env.DB, buildWorkerKarmaConfig(env), "2026-12-11T12:00:00.000Z");
  const dirAfterUnpub = (await handler
    .fetch(new Request("https://leaderbeard.example/directory.json"), env)
    .then((r) => r.json())) as DirectoryPayload;
  assert.equal(dirAfterUnpub.entities.find((e) => e.id === "clear-creek-bio")?.proof, null);

  // Submit a rating with a distinctive email address.
  const rateRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        email: "unique-founder-email@example.org",
        turnstileToken: "valid-demo-turnstile-token",
        criteria: {
          product_innovation: 5,
          customer_traction: 5,
          founder_grit: 5,
          colorado_impact: 5,
          team_culture: 5,
          market_ambition: 5,
          momentum: 5,
        },
      }),
    }),
    env,
  );
  assert.equal(rateRes.status, 202);
  const rateJson = (await rateRes.json()) as { previewToken: string };
  assert.ok(rateJson.previewToken.length >= 32);

  // Confirm 1-click verification token via GET.
  const confirmRes = await handler.fetch(
    new Request(`https://leaderbeard.example/api/ratings?token=${encodeURIComponent(rateJson.previewToken)}`),
    env,
  );
  assert.equal(confirmRes.status, 200);

  // Re-using the same 1-click token must be rejected.
  const replayRes = await handler.fetch(
    new Request(`https://leaderbeard.example/api/ratings?token=${encodeURIComponent(rateJson.previewToken)}`),
    env,
  );
  assert.equal(replayRes.status, 409);

  // Inspect all public endpoints for zero leaks of PII, raw USD, or private notes.
  const [htmlText, dirText, statsText] = await Promise.all([
    handler.fetch(new Request("https://leaderbeard.example/"), env).then((r) => r.text()),
    handler.fetch(new Request("https://leaderbeard.example/directory.json"), env).then((r) => r.text()),
    handler.fetch(new Request("https://leaderbeard.example/stats.json"), env).then((r) => r.text()),
  ]);

  const forbiddenStrings = [
    "unique-founder-email@example.org",
    "7345123",
    "confidential-ledger-secret-9876",
    "Private demo intake ledger",
    "4200000",
    "18500000",
    "demo-hash-",
  ];
  for (const forbidden of forbiddenStrings) {
    assert.equal(htmlText.includes(forbidden), false, `HTML leaked ${forbidden}`);
    assert.equal(dirText.includes(forbidden), false, `directory.json leaked ${forbidden}`);
    assert.equal(statsText.includes(forbidden), false, `stats.json leaked ${forbidden}`);
  }

  // Raw email must not even exist in SQLite tables.
  const tokenRow = sqlite.prepare("SELECT rater_hash FROM rating_tokens LIMIT 1").get() as { rater_hash: string };
  assert.equal(tokenRow.rater_hash.includes("@"), false);
  assert.equal(tokenRow.rater_hash.length, 64);

  // Verify Boss 1 Phantom Ledger audit passes on public Proof standings.
  const dirPayload = JSON.parse(dirText) as DirectoryPayload;
  const publicStandings = dirPayload.entities.flatMap((e) =>
    e.proof ? [{ targetId: e.id, ...e.proof }] : [],
  );
  const rawProofs = sqlite
    .prepare(
      "SELECT id, target_id, cycle_year, amount_usd, growth_pct, private_notes, submitted_at, published_at, purge_after, verified FROM proof_submissions",
    )
    .all() as Array<{
    id: string;
    target_id: string;
    cycle_year: number;
    amount_usd: number;
    growth_pct: number | null;
    private_notes: string;
    submitted_at: string;
    published_at: string | null;
    purge_after: string | null;
    verified: number;
  }>;
  const mappedSubmissions: RawProofSubmission[] = rawProofs.map((r) => ({
    id: r.id,
    targetId: r.target_id,
    cycleYear: r.cycle_year,
    amountUsd: r.amount_usd,
    growthPct: r.growth_pct,
    privateNotes: r.private_notes,
    submittedAt: r.submitted_at,
    publishedAt: r.published_at,
    purgeAfter: r.purge_after,
    verified: r.verified === 1,
  }));
  const boss1 = runBossPhantomLedger(publicStandings, mappedSubmissions, "2026-12-11T12:00:00.000Z");
  assert.equal(boss1.defeated, true, boss1.findings.join("; "));
});

test("Turnstile fails closed when unconfigured and rejects oversized or failed tokens", async () => {
  const unconfigured = setupTestHarness({ authMode: "email-token" });
  const failClosedRatings = await unconfigured.handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "alpine-compute",
        email: "member@example.org",
        turnstileToken: "demo-turnstile-token",
        criteria: {
          product_innovation: 5,
          customer_traction: 5,
          founder_grit: 5,
          colorado_impact: 5,
          team_culture: 5,
          market_ambition: 5,
          momentum: 5,
        },
      }),
    }),
    unconfigured.env,
  );
  assert.equal(failClosedRatings.status, 503);

  const failClosedProof = await unconfigured.handler.fetch(
    new Request("https://leaderbeard.example/api/proof-intake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "alpine-compute",
        cycleYear: 2026,
        amountUsd: 100000,
        turnstileToken: "demo-turnstile-token",
      }),
    }),
    unconfigured.env,
  );
  assert.equal(failClosedProof.status, 503);

  const { env, handler } = setupTestHarness({
    authMode: "email-token",
    turnstileSecret: "test-secret-for-mock-fetch",
    fetchImpl: async () => Response.json({ success: false }),
  });

  const missingTokenRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "alpine-compute",
        email: "member@example.org",
        criteria: {
          product_innovation: 5,
          customer_traction: 5,
          founder_grit: 5,
          colorado_impact: 5,
          team_culture: 5,
          market_ambition: 5,
          momentum: 5,
        },
      }),
    }),
    env,
  );
  assert.equal(missingTokenRes.status, 403);

  const oversizedTokenRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "alpine-compute",
        email: "member@example.org",
        turnstileToken: "x".repeat(2049),
        criteria: {
          product_innovation: 5,
          customer_traction: 5,
          founder_grit: 5,
          colorado_impact: 5,
          team_culture: 5,
          market_ambition: 5,
          momentum: 5,
        },
      }),
    }),
    env,
  );
  assert.equal(oversizedTokenRes.status, 403);

  const rejectedChallengeRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "alpine-compute",
        email: "member@example.org",
        turnstileToken: "bot-challenge-response",
        criteria: {
          product_innovation: 5,
          customer_traction: 5,
          founder_grit: 5,
          colorado_impact: 5,
          team_culture: 5,
          market_ambition: 5,
          momentum: 5,
        },
      }),
    }),
    env,
  );
  assert.equal(rejectedChallengeRes.status, 403);
});

test("email webhook failure deletes issued token and invalid expiry is rejected", async () => {
  const noMailer = setupTestHarness({
    authMode: "email-token",
    turnstileSecret: "test-secret",
    fetchImpl: async () => Response.json({ success: true }),
  });
  const noMailerRes = await noMailer.handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "alpine-compute",
        email: "member@example.org",
        turnstileToken: "valid-challenge-token",
        criteria: {
          product_innovation: 5,
          customer_traction: 5,
          founder_grit: 5,
          colorado_impact: 5,
          team_culture: 5,
          market_ambition: 5,
          momentum: 5,
        },
      }),
    }),
    noMailer.env,
  );
  assert.equal(noMailerRes.status, 503);

  const failedWebhook = setupTestHarness({
    authMode: "email-token",
    turnstileSecret: "test-secret",
    emailWebhookUrl: "https://mailer.example/send",
    fetchImpl: async (input: string) => {
      if (input.includes("turnstile")) {
        return Response.json({ success: true });
      }
      return new Response("upstream failure", { status: 500 });
    },
  });
  const badMailerRes = await failedWebhook.handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "alpine-compute",
        email: "member@example.org",
        turnstileToken: "valid-challenge-token",
        criteria: {
          product_innovation: 5,
          customer_traction: 5,
          founder_grit: 5,
          colorado_impact: 5,
          team_culture: 5,
          market_ambition: 5,
          momentum: 5,
        },
      }),
    }),
    failedWebhook.env,
  );
  assert.equal(badMailerRes.status, 502);
  const remainingTokens = failedWebhook.sqlite
    .prepare("SELECT COUNT(*) AS cnt FROM rating_tokens")
    .get() as { cnt: number };
  assert.equal(remainingTokens.cnt, 0);

  // Malformed (NaN) expires_at must be rejected rather than accepted.
  const nanExpiry = setupTestHarness({ authMode: "email-token", demoAllowTestTokens: true });
  const rawToken = "abcdef0123456789abcdef0123456789";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawToken));
  const tokenHash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  nanExpiry.sqlite
    .prepare(
      `INSERT INTO rating_tokens (id, token_hash, target_id, rater_hash, score, criteria_json, expires_at, used_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    )
    .run("tok-nan", tokenHash, "alpine-compute", "rater-nan", 5.0, "{}", "not-a-valid-date", "2026-12-11T00:00:00.000Z");

  const nanConfirmRes = await nanExpiry.handler.fetch(
    new Request(`https://leaderbeard.example/api/ratings?token=${rawToken}`),
    nanExpiry.env,
  );
  assert.equal(nanConfirmRes.status, 410);
});

test("scheduled cron purges raw proof_submissions past 90d while preserving public aggregates and R2 snapshots", async () => {
  const { sqlite, env, r2Objects, handler, setNow } = setupTestHarness();

  // Insert an older verified Proof submission whose 90-day purge window passed in July 2026.
  sqlite
    .prepare(
      `INSERT INTO proof_submissions (
        id, target_id, cycle_year, amount_usd, growth_pct, private_notes, submitted_at, published_at, purge_after, verified
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      "ps-expired-2025",
      "poudre-valley-ai",
      2025,
      915000,
      195,
      "expired-raw-sheet-secret",
      "2026-03-10T00:00:00.000Z",
      "2026-04-01T00:00:00.000Z",
      "2026-06-30T00:00:00.000Z",
      1,
    );

  // Materialize aggregates before purge so public Proof range and percentiles are recorded.
  setNow("2026-05-01T00:00:00.000Z");
  await recomputeAggregates(env.DB, buildWorkerKarmaConfig(env), "2026-05-01T00:00:00.000Z");

  const dirBeforePurge = (await handler
    .fetch(new Request("https://leaderbeard.example/directory.json"), env)
    .then((r) => r.json())) as DirectoryPayload;
  const percentilesBefore = new Map(
    dirBeforePurge.entities.map((e) => [e.id, { pct: e.proof?.proofPercentile ?? null, quad: e.quadrantId }]),
  );

  // Advance clock past 90d purge deadline (2026-07-05) and run daily purge cron.
  setNow("2026-07-05T03:00:00.000Z");
  await handler.scheduled(
    {
      cron: "0 3 * * *",
      scheduledTime: Date.parse("2026-07-05T03:00:00.000Z"),
      noRetry() {},
    },
    env,
  );

  // Expired raw submission must be deleted; unexpired 2027 rows stay until their purge date.
  const expiredRow = sqlite.prepare("SELECT id FROM proof_submissions WHERE id = 'ps-expired-2025'").get();
  assert.equal(expiredRow, undefined);
  const unexpiredCount = sqlite
    .prepare("SELECT COUNT(*) AS cnt FROM proof_submissions WHERE purge_after = '2027-03-01T00:00:00.000Z'")
    .get() as { cnt: number };
  assert.equal(unexpiredCount.cnt, 5);

  // Public aggregate Proof standing and percentiles remain intact after staggered raw sheet deletion.
  const dirAfterPurge = (await handler
    .fetch(new Request("https://leaderbeard.example/directory.json"), env)
    .then((r) => r.json())) as DirectoryPayload;
  const poudre = dirAfterPurge.entities.find((e) => e.id === "poudre-valley-ai");
  assert.ok(poudre?.proof);
  assert.equal(poudre.proof.displayRange, "$200K to $1M");
  for (const entity of dirAfterPurge.entities) {
    assert.deepEqual(
      { pct: entity.proof?.proofPercentile ?? null, quad: entity.quadrantId },
      percentilesBefore.get(entity.id),
    );
  }

  // Clear R2 objects from the Sunday purge run so Monday snapshot assertions are isolated.
  r2Objects.clear();

  // Non-Monday with zero purges must not rewrite R2 snapshots.
  setNow("2026-07-07T03:00:00.000Z");
  await handler.scheduled(
    {
      cron: "0 3 * * *",
      scheduledTime: Date.parse("2026-07-07T03:00:00.000Z"),
      noRetry() {},
    },
    env,
  );
  assert.equal(r2Objects.size, 0);

  // Run daily cron on a Monday (UTC day 1) and verify weekly R2 snapshots are freshly generated.
  setNow("2026-07-06T03:00:00.000Z");
  await handler.scheduled(
    {
      cron: "0 3 * * *",
      scheduledTime: Date.parse("2026-07-06T03:00:00.000Z"),
      noRetry() {},
    },
    env,
  );
  const r2Dir = r2Objects.get("snapshots/latest-directory.json");
  const r2Stats = r2Objects.get("snapshots/latest-stats.json");
  assert.ok(r2Dir && r2Dir.includes("Colorado Ecosystem Demo"));
  assert.ok(r2Stats && r2Stats.includes("integritySynergy"));
  assert.ok(r2Stats.includes("2026-07-06T03:00:00.000Z"));
  assert.equal(r2Dir.includes("915000"), false);
  assert.equal(r2Dir.includes("expired-raw-sheet-secret"), false);

  // Legacy cron pattern ending in "1" still triggers a snapshot fallback.
  r2Objects.clear();
  await handler.scheduled(
    {
      cron: "0 13 * * 1",
      scheduledTime: Date.parse("2026-07-07T13:00:00.000Z"),
      noRetry() {},
    },
    env,
  );
  assert.ok(r2Objects.has("snapshots/latest-directory.json"));
});

test("/forge serves light-only Forge Setup UI and /mcp serves dual-spec live D1 data with zero leaks", async () => {
  const { env, handler } = setupTestHarness();
  await recomputeAggregates(env.DB, buildWorkerKarmaConfig(env), "2026-12-11T12:00:00.000Z");

  // 1. /forge interactive Forge Setup UI
  const forgeRes = await handler.fetch(new Request("https://leaderbeard.example/forge"), env);
  assert.equal(forgeRes.status, 200);
  assert.match(forgeRes.headers.get("Content-Type") ?? "", /text\/html/);
  const forgeHtml = await forgeRes.text();
  assert.ok(forgeHtml.includes("#001970"));
  assert.ok(forgeHtml.includes("#ffd100"));
  assert.ok(forgeHtml.includes("light only"));
  assert.ok(forgeHtml.includes("Q0: Forge Lit"));
  assert.ok(forgeHtml.includes("Anvil Seal"));
  assert.equal(forgeHtml.includes("Gremlin"), false);
  assert.equal(forgeHtml.includes("Goblin"), false);
  assert.equal(forgeHtml.includes("4200000"), false);

  const forgeJsRes = await handler.fetch(new Request("https://leaderbeard.example/forge/app.js"), env);
  assert.equal(forgeJsRes.status, 200);
  assert.match(forgeJsRes.headers.get("Content-Type") ?? "", /application\/javascript/);
  const forgeJs = await forgeJsRes.text();
  assert.ok(forgeJs.includes("mountForgeApp"));

  // 2. Bare OAuth protected resource metadata paths are not exposed on public read-only /mcp (404)
  const bareMetadataPath = ["/.well-known/", "oauth", "-protected-resource"].join("");
  for (const path of [bareMetadataPath, `${bareMetadataPath}/mcp`]) {
    const prmRes = await handler.fetch(new Request(`https://leaderbeard.example${path}`), env);
    assert.equal(prmRes.status, 404, `Expected 404 for ${path}`);
  }

  // 3. OPTIONS /mcp CORS preflight
  const optRes = await handler.fetch(new Request("https://leaderbeard.example/mcp", { method: "OPTIONS" }), env);
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers.get("Access-Control-Allow-Origin"), "*");

  // 4. GET /mcp discovery
  const getMcpRes = await handler.fetch(new Request("https://leaderbeard.example/mcp"), env);
  assert.equal(getMcpRes.status, 200);
  assert.equal(getMcpRes.headers.get("MCP-Protocol-Version"), "2026-07-28");
  const getMcpJson = (await getMcpRes.json()) as {
    protocolVersion: string;
    supportedVersions: string[];
    surfacesCount: number;
    tools: Array<{ name: string }>;
  };
  assert.equal(getMcpJson.protocolVersion, "2026-07-28");
  assert.deepEqual(getMcpJson.supportedVersions, ["2026-07-28", "2025-06-18"]);
  assert.equal(getMcpJson.surfacesCount, AI_SURFACE_IDS.length);
  assert.equal(getMcpJson.tools.length, 6);

  // 5. POST /mcp server/discover (2026-07-28)
  const discoverRes = await handler.fetch(
    new Request("https://leaderbeard.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "2026-07-28" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover" }),
    }),
    env,
  );
  assert.equal(discoverRes.status, 200);
  assert.equal(discoverRes.headers.get("MCP-Protocol-Version"), "2026-07-28");
  const discoverJson = (await discoverRes.json()) as { result: { protocolVersion: string } };
  assert.equal(discoverJson.result.protocolVersion, "2026-07-28");

  // 6. POST /mcp initialize (2025-06-18)
  const initRes = await handler.fetch(
    new Request("https://leaderbeard.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {} },
      }),
    }),
    env,
  );
  assert.equal(initRes.status, 200);
  assert.equal(initRes.headers.get("MCP-Protocol-Version"), "2025-06-18");
  const initJson = (await initRes.json()) as { result: { protocolVersion: string } };
  assert.equal(initJson.result.protocolVersion, "2025-06-18");

  // 7. POST /mcp tools/call karma_leaderboard publishes all five tiers in default full-public mode & zero private leaks
  const karmaCallRes = await handler.fetch(
    new Request("https://leaderbeard.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "karma_leaderboard", arguments: {} },
      }),
    }),
    env,
  );
  assert.equal(karmaCallRes.status, 200);
  const karmaText = await karmaCallRes.text();
  assert.ok(karmaText.includes("front-range-grid"));
  assert.ok(karmaText.includes("Gremlin"));
  assert.equal(karmaText.includes("demo-hash-"), false);

  const proofCallRes = await handler.fetch(
    new Request("https://leaderbeard.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "proof_leaderboard", arguments: {} },
      }),
    }),
    env,
  );
  assert.equal(proofCallRes.status, 200);
  const proofText = await proofCallRes.text();
  assert.ok(proofText.includes("$1M to $10M"));
  assert.equal(proofText.includes("4200000"), false);
  assert.equal(proofText.includes("Private demo intake ledger"), false);

  // 8. Notification returns 202 and invalid JSON returns 400
  const notifRes = await handler.fetch(
    new Request("https://leaderbeard.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    }),
    env,
  );
  assert.equal(notifRes.status, 202);

  const parseErrRes = await handler.fetch(
    new Request("https://leaderbeard.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    }),
    env,
  );
  assert.equal(parseErrRes.status, 400);

  // 9. GET /mcp honors RFC 9110 media-range Accept negotiation (405 for SSE-only, 200 when JSON accepted directly or via wildcard)
  for (const sseOnlyAccept of [
    "text/event-stream",
    "Text/Event-Stream",
    "text/event-stream, application/json;q=0",
    "text/event-stream, */*, application/json;q=0",
    "text/event-stream, application/json-seq",
  ]) {
    const sseRes = await handler.fetch(
      new Request("https://leaderbeard.example/mcp", {
        method: "GET",
        headers: { Accept: sseOnlyAccept },
      }),
      env,
    );
    assert.equal(sseRes.status, 405, `Expected 405 for Accept: ${sseOnlyAccept}`);
    assert.equal(sseRes.headers.get("Allow"), "GET, POST, OPTIONS");
  }

  for (const jsonAccept of [
    "application/json, text/event-stream",
    "Text/Event-Stream, application/*",
    "Text/Event-Stream, */*;q=0.5",
  ]) {
    const dualAcceptGetRes = await handler.fetch(
      new Request("https://leaderbeard.example/mcp", {
        method: "GET",
        headers: { Accept: jsonAccept },
      }),
      env,
    );
    assert.equal(dualAcceptGetRes.status, 200, `Expected 200 for Accept: ${jsonAccept}`);
  }

  const claudeInitRes = await handler.fetch(
    new Request("https://leaderbeard.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "2025-11-25" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 5,
        method: "initialize",
        params: { protocolVersion: "2025-11-25", capabilities: {} },
      }),
    }),
    env,
  );
  assert.equal(claudeInitRes.status, 200);
  assert.equal(claudeInitRes.headers.get("MCP-Protocol-Version"), "2025-11-25");

  const unsupportedHeaderRes = await handler.fetch(
    new Request("https://leaderbeard.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "1999-01-01" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 6, method: "tools/list" }),
    }),
    env,
  );
  assert.equal(unsupportedHeaderRes.status, 400);
});

test("mentors topic persists amountHours in D1, serves hours bands via MCP & /directory.json, and renders mentors Forge", async () => {
  const { sqlite, env, handler } = setupTestHarness({
    topic: "mentors",
    demoAllowTestTokens: true,
  });

  // Fresh mentors deployment must never serve seeded USD bands on /directory.json or /mcp before recomputeAggregates runs
  const coldMentorsDir = (await handler
    .fetch(new Request("https://leaderbeard.example/directory.json"), env)
    .then((r) => r.json())) as DirectoryPayload;
  assert.equal(coldMentorsDir.entities.every((e) => e.proof === null), true);
  const coldMcpText = await handler
    .fetch(
      new Request("https://leaderbeard.example/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: { name: "proof_leaderboard", arguments: {} },
        }),
      }),
      env,
    )
    .then((r) => r.text());
  assert.equal(coldMcpText.includes("$1M to $10M"), false);

  // Missing amountHours returns 400 on mentors topic
  const missingHoursRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/proof-intake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "pikes-peak-cloud",
        cycleYear: 2026,
        turnstileToken: "valid-demo-turnstile-token",
      }),
    }),
    env,
  );
  assert.equal(missingHoursRes.status, 400);

  // Valid mentors amountHours stores row in D1 and returns hours band without leaking exact hours
  const hoursIntakeRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/proof-intake", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "pikes-peak-cloud",
        cycleYear: 2026,
        amountHours: 147,
        privateNotes: "mentors-private-session-log-77",
        turnstileToken: "valid-demo-turnstile-token",
      }),
    }),
    env,
  );
  assert.equal(hoursIntakeRes.status, 201);
  const intakeBody = (await hoursIntakeRes.json()) as Record<string, unknown>;
  assert.equal(intakeBody["displayRange"], "100 to 250 hrs");
  assert.equal("amountHours" in intakeBody, false);

  // Publish verified mentor proof rows and recompute with unit=hours
  sqlite
    .prepare("UPDATE proof_submissions SET verified = 1, published_at = ?, purge_after = ? WHERE id = ?")
    .run("2026-12-11T12:00:00.000Z", "2027-03-11T12:00:00.000Z", String(intakeBody["id"]));
  sqlite
    .prepare(
      `INSERT INTO proof_submissions (
        id, target_id, cycle_year, amount_usd, amount_hours, proof_unit, growth_pct, private_notes, submitted_at, published_at, purge_after, verified
      ) VALUES (?, ?, ?, ?, ?, 'hours', NULL, ?, ?, ?, ?, 1)`,
    )
    .run(
      "ps-mentor-secondary",
      "clear-creek-bio",
      2026,
      0,
      42,
      "mentor-private-secondary-log",
      "2026-12-10T00:00:00.000Z",
      "2026-12-11T12:00:00.000Z",
      "2027-03-11T12:00:00.000Z",
    );
  // Recompute against seeded USD entity_aggregates without deleting rows: USD rows must clear under hours unit
  await recomputeAggregates(env.DB, buildWorkerKarmaConfig(env), "2026-12-11T12:00:00.000Z", {
    proofUnit: "hours",
  });

  const dirRes = (await handler
    .fetch(new Request("https://leaderbeard.example/directory.json"), env)
    .then((r) => r.json())) as DirectoryPayload;
  const pikes = dirRes.entities.find((e) => e.id === "pikes-peak-cloud");
  assert.equal(pikes?.proof?.displayRange, "100 to 250 hrs");
  assert.equal(pikes?.proof?.proofPercentile, 100);
  const clearCreek = dirRes.entities.find((e) => e.id === "clear-creek-bio");
  assert.equal(clearCreek?.proof?.displayRange, "25 to 50 hrs");
  const mesa = dirRes.entities.find((e) => e.id === "mesa-water-tech");
  assert.equal(mesa?.proof, null);

  const homeHtml = await handler.fetch(new Request("https://leaderbeard.example/"), env).then((r) => r.text());
  assert.ok(homeHtml.includes('name="amountHours"'));
  assert.ok(homeHtml.includes('data-proof-unit="hours"'));

  const mcpRes = await handler.fetch(
    new Request("https://leaderbeard.example/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "proof_leaderboard", arguments: {} },
      }),
    }),
    env,
  );
  assert.equal(mcpRes.status, 200);
  const mcpText = await mcpRes.text();
  assert.ok(mcpText.includes("100 to 250 hrs"));
  assert.ok(mcpText.includes('"unit":"hours"'));
  assert.equal(mcpText.includes("147"), false);
  assert.equal(mcpText.includes("mentors-private-session-log-77"), false);

  const forgeHtml = await handler.fetch(new Request("https://leaderbeard.example/forge"), env).then((r) => r.text());
  assert.ok(forgeHtml.includes('<div class="value">Mentors</div>'));
  assert.ok(forgeHtml.includes('data-topic="mentors"'));

  // Purge expired raw hours submissions, then switch to usd and back: neither leaks hours as $0-$10K nor loses purged USD standings
  sqlite
    .prepare("UPDATE proof_submissions SET purge_after = '2026-12-11T10:00:00.000Z'")
    .run();
  await recomputeAggregates(env.DB, buildWorkerKarmaConfig(env), "2026-12-11T12:00:00.000Z", {
    proofUnit: "usd",
  });
  const usdDirWhileHoursLive = (await handler
    .fetch(new Request("https://leaderbeard.example/directory.json"), { ...env, TOPIC: "startups" })
    .then((r) => r.json())) as DirectoryPayload;
  // Seeded mesa-water-tech USD standing ($10K to $200K) stays intact, while hours-only clear-creek-bio never becomes $0 to $10K
  assert.equal(
    usdDirWhileHoursLive.entities.find((e) => e.id === "mesa-water-tech")?.proof?.displayRange,
    "$10K to $200K",
  );
  assert.equal(usdDirWhileHoursLive.entities.find((e) => e.id === "clear-creek-bio")?.proof, null);

  // Switch back to hours and purge raw submissions: previously materialized hours standings stay intact (keeping null growthPct instead of falling back to USD growthPct), and switching back to usd preserves seeded USD standings
  await handler.scheduled({ cron: "0 3 * * *", scheduledTime: Date.parse("2026-12-11T12:00:00.000Z"), noRetry() {} }, env);
  const hoursAfterPurge = (await handler
    .fetch(new Request("https://leaderbeard.example/directory.json"), env)
    .then((r) => r.json())) as DirectoryPayload;
  const pikesHours = hoursAfterPurge.entities.find((e) => e.id === "pikes-peak-cloud");
  assert.equal(pikesHours?.proof?.displayRange, "100 to 250 hrs");
  assert.equal(pikesHours?.proof?.growthPct, null);
  const usdAfterHoursPurge = (await handler
    .fetch(new Request("https://leaderbeard.example/directory.json"), { ...env, TOPIC: "startups" })
    .then((r) => r.json())) as DirectoryPayload;
  assert.equal(
    usdAfterHoursPurge.entities.find((e) => e.id === "mesa-water-tech")?.proof?.displayRange,
    "$10K to $200K",
  );
});

async function signTestSession(
  secret: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const json = JSON.stringify(payload);
  const b64 = btoa(json).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(b64));
  const hex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${b64}.${hex}`;
}

test("#rate-karma anchor, stats karmaHook, quest key output, and verified-session fast-path", async () => {
  const { sqlite, env, handler } = setupTestHarness({
    authMode: "email-token",
    demoAllowTestTokens: true,
    allowDemoPreview: true,
  });
  const sessionSecret = "unit-test-hmac-secret-not-real";
  const fastEnv: WorkerEnv = {
    ...env,
    TOPIC: "mentors",
    VERIFIED_SESSION_SECRET: sessionSecret,
  };

  // HTML exposes unique #rate-karma anchor and quest hook attributes
  const html = await handler.fetch(new Request("https://leaderbeard.example/"), fastEnv).then((r) => r.text());
  assert.equal((html.match(/id="rate-karma"/g) ?? []).length, 1);
  assert.ok(html.includes('data-quest-key="karma-mentors"'));
  assert.ok(html.includes('data-member-quest-id="karma_mentors"'));
  assert.ok(html.includes('data-fast-path="verified-member"'));
  assert.ok(html.includes("leaderbeard:karma-rated"));

  // /stats.json includes karmaHook contract
  const stats = (await handler
    .fetch(new Request("https://leaderbeard.example/stats.json"), fastEnv)
    .then((r) => r.json())) as StatsPayload;
  assert.deepEqual(stats.karmaHook, {
    rateAnchor: "#rate-karma",
    questKey: "karma-mentors",
    memberQuestId: "karma_mentors",
    verifiedSessionFastPath: true,
  });

  const criteria = {
    product_innovation: 5,
    customer_traction: 4,
    founder_grit: 5,
    colorado_impact: 5,
    team_culture: 4,
    market_ambition: 5,
    momentum: 5,
  };

  // Email-link flow emits rateAnchor + questKey + memberQuestId on both POST (202) and GET confirm (200)
  const pendingRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        email: "anon-rater@example.org",
        turnstileToken: "valid-demo-turnstile-token",
        criteria,
      }),
    }),
    fastEnv,
  );
  assert.equal(pendingRes.status, 202);
  const pendingJson = (await pendingRes.json()) as {
    rateAnchor: string;
    questKey: string;
    memberQuestId: string;
    previewToken: string;
  };
  assert.equal(pendingJson.rateAnchor, "#rate-karma");
  assert.equal(pendingJson.questKey, "karma-mentors");
  assert.equal(pendingJson.memberQuestId, "karma_mentors");

  const confirmRes = await handler.fetch(
    new Request(`https://leaderbeard.example/api/ratings?token=${encodeURIComponent(pendingJson.previewToken)}`),
    fastEnv,
  );
  assert.equal(confirmRes.status, 200);
  const confirmJson = (await confirmRes.json()) as {
    rateAnchor: string;
    questKey: string;
    memberQuestId: string;
  };
  assert.equal(confirmJson.rateAnchor, "#rate-karma");
  assert.equal(confirmJson.questKey, "karma-mentors");
  assert.equal(confirmJson.memberQuestId, "karma_mentors");

  // Unconfigured secret fails closed with 401
  const validToken = await signTestSession(sessionSecret, {
    email: "member@example.org",
    emailVerified: true,
    exp: Math.floor(Date.parse("2026-12-12T12:00:00.000Z") / 1000),
  });
  const unconfiguredRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CS-Verified-Session": validToken,
      },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        turnstileToken: "valid-demo-turnstile-token",
        criteria,
      }),
    }),
    { ...env, TOPIC: "mentors" },
  );
  assert.equal(unconfiguredRes.status, 401);

  // Forged token fails closed with 401
  const forgedRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CS-Verified-Session": `${validToken.slice(0, -4)}dead`,
      },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        turnstileToken: "valid-demo-turnstile-token",
        criteria,
      }),
    }),
    fastEnv,
  );
  assert.equal(forgedRes.status, 401);

  // Expired token fails closed with 401
  const expiredToken = await signTestSession(sessionSecret, {
    email: "member@example.org",
    emailVerified: true,
    exp: Math.floor(Date.parse("2026-12-10T12:00:00.000Z") / 1000),
  });
  const expiredRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CS-Verified-Session": expiredToken,
      },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        turnstileToken: "valid-demo-turnstile-token",
        criteria,
      }),
    }),
    fastEnv,
  );
  assert.equal(expiredRes.status, 401);

  // Cross-origin session submission rejected with 403
  const crossOriginRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
        "X-CS-Verified-Session": validToken,
      },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        turnstileToken: "valid-demo-turnstile-token",
        criteria,
      }),
    }),
    fastEnv,
  );
  assert.equal(crossOriginRes.status, 403);

  // Valid verified session fast-path upserts directly (200), ignores spoofed body email, and returns quest keys
  const fastRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://leaderbeard.example",
        "X-CS-Verified-Session": validToken,
      },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        email: "spoofed@example.org",
        turnstileToken: "valid-demo-turnstile-token",
        criteria,
      }),
    }),
    fastEnv,
  );
  assert.equal(fastRes.status, 200);
  const fastJson = (await fastRes.json()) as {
    ok: boolean;
    status: string;
    fastPath: boolean;
    rateAnchor: string;
    questKey: string;
    memberQuestId: string;
  };
  assert.equal(fastJson.ok, true);
  assert.equal(fastJson.status, "verified");
  assert.equal(fastJson.fastPath, true);
  assert.equal(fastJson.rateAnchor, "#rate-karma");
  assert.equal(fastJson.questKey, "karma-mentors");
  assert.equal(fastJson.memberQuestId, "karma_mentors");

  const expectedHash = await sha256Hex("leaderbeard:rater:member@example.org");
  const spoofedHash = await sha256Hex("leaderbeard:rater:spoofed@example.org");
  const hashes = (sqlite.prepare("SELECT rater_hash FROM verified_ratings").all() as Array<{ rater_hash: string }>).map(
    (r) => r.rater_hash,
  );
  assert.ok(hashes.includes(expectedHash));
  assert.equal(hashes.includes(spoofedHash), false);
  assert.equal(resolveWorkerTopic("economic-development"), "economic-development");
  assert.equal(resolveWorkerTopic("angel-investors"), "angel-investors");
});

test("account-required default rejects anonymous POST and token confirm, enforces immutable sub across email changes and editions, and serves GET /api/ratings/mine", async () => {
  const { sqlite, env, handler, setNow } = setupTestHarness({
    demoAllowTestTokens: true,
    allowDemoPreview: true,
  });
  const sessionSecret = "unit-test-account-required-secret";
  const reqEnv: WorkerEnv = {
    ...env,
    TOPIC: "startups",
    VERIFIED_SESSION_SECRET: sessionSecret,
  };

  // Default HTML exposes data-auth-mode="account-required" on #rate-karma and #rating-form, omits email input, and shows account-required banner and submit button.
  const html = await handler.fetch(new Request("https://leaderbeard.example/"), reqEnv).then((r) => r.text());
  assert.ok(html.includes('id="rate-karma" class="card" data-auth-mode="account-required"'));
  assert.ok(html.includes('id="rating-form" method="post" action="/api/ratings" data-auth-mode="account-required"'));
  assert.ok(html.includes("let lookupSeq = 0;"));
  assert.ok(html.includes('id="rating-auth-banner"'));
  assert.ok(html.includes('id="rating-submit-btn"'));
  assert.equal(html.includes('name="email"'), false);

  // /stats.json exposes authMode: "account-required".
  const stats = (await handler
    .fetch(new Request("https://leaderbeard.example/stats.json"), reqEnv)
    .then((r) => r.json())) as StatsPayload;
  assert.equal(stats.authMode, "account-required");

  const criteria = {
    product_innovation: 4,
    customer_traction: 4,
    founder_grit: 4,
    colorado_impact: 4,
    team_culture: 4,
    market_ambition: 4,
    momentum: 4,
  };

  // Anonymous email submission is rejected with 401 in default account-required mode.
  const anonRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        email: "anon@example.org",
        turnstileToken: "valid-demo-turnstile-token",
        criteria,
      }),
    }),
    reqEnv,
  );
  assert.equal(anonRes.status, 401);

  // One-click token confirmation is disabled (403) in account-required mode.
  const getTokenRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings?token=abcdef0123456789abcdef0123456789"),
    reqEnv,
  );
  assert.equal(getTokenRes.status, 403);
  const postTokenRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "abcdef0123456789abcdef0123456789" }),
    }),
    reqEnv,
  );
  assert.equal(postTokenRes.status, 403);

  // Email-only and invalid/empty sub sessions are rejected with 401 on POST and GET /api/ratings/mine.
  const emailOnlyToken = await signTestSession(sessionSecret, {
    email: "legacy@example.org",
    emailVerified: true,
    exp: Math.floor(Date.parse("2026-12-12T12:00:00.000Z") / 1000),
  });
  const badSubToken = await signTestSession(sessionSecret, {
    sub: "bad sub with spaces",
    email: "legacy@example.org",
    emailVerified: true,
    exp: Math.floor(Date.parse("2026-12-12T12:00:00.000Z") / 1000),
  });
  const emptySubToken = await signTestSession(sessionSecret, {
    sub: "   ",
    email: "legacy@example.org",
    emailVerified: true,
    exp: Math.floor(Date.parse("2026-12-12T12:00:00.000Z") / 1000),
  });
  for (const invalidTok of [emailOnlyToken, badSubToken, emptySubToken]) {
    const postBad = await handler.fetch(
      new Request("https://leaderbeard.example/api/ratings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://leaderbeard.example",
          "X-CS-Verified-Session": invalidTok,
        },
        body: JSON.stringify({
          targetId: "clear-creek-bio",
          turnstileToken: "valid-demo-turnstile-token",
          criteria,
        }),
      }),
      reqEnv,
    );
    assert.equal(postBad.status, 401);
    const mineBad = await handler.fetch(
      new Request("https://leaderbeard.example/api/ratings/mine?targetId=clear-creek-bio", {
        headers: { "X-CS-Verified-Session": invalidTok },
      }),
      reqEnv,
    );
    assert.equal(mineBad.status, 401);
  }

  // GET /api/ratings/mine enforces auth (401), method (405), Origin (403), targetId validation (400), and private no-store.
  const mineGuest = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings/mine?targetId=clear-creek-bio"),
    reqEnv,
  );
  assert.equal(mineGuest.status, 401);
  assert.equal(mineGuest.headers.get("Cache-Control"), "private, no-store");

  const minePost = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings/mine", { method: "POST" }),
    reqEnv,
  );
  assert.equal(minePost.status, 405);
  assert.equal(minePost.headers.get("Allow"), "GET");

  const subToken1 = await signTestSession(sessionSecret, {
    sub: "usr_immutable_001",
    email: "first@example.org",
    emailVerified: true,
    exp: Math.floor(Date.parse("2026-12-12T12:00:00.000Z") / 1000),
  });

  const mineCrossOrigin = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings/mine?targetId=clear-creek-bio", {
      headers: {
        Origin: "https://evil.example",
        "X-CS-Verified-Session": subToken1,
      },
    }),
    reqEnv,
  );
  assert.equal(mineCrossOrigin.status, 403);

  const mineBadTarget = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings/mine?targetId=BAD_ID!", {
      headers: { "X-CS-Verified-Session": subToken1 },
    }),
    reqEnv,
  );
  assert.equal(mineBadTarget.status, 400);

  // Before rating, /api/ratings/mine returns { ok: true, rating: null } with private, no-store header.
  const mineEmptyRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings/mine?targetId=clear-creek-bio", {
      headers: { "X-CS-Verified-Session": subToken1 },
    }),
    reqEnv,
  );
  assert.equal(mineEmptyRes.status, 200);
  assert.equal(mineEmptyRes.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await mineEmptyRes.json(), { ok: true, rating: null });

  // Turnstile fails closed in account-required mode (503 unconfigured, 403 missing/rejected).
  const turnstileUnconfigured = setupTestHarness();
  const tsUnconfRes = await turnstileUnconfigured.handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://leaderbeard.example",
        "X-CS-Verified-Session": subToken1,
      },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        turnstileToken: "valid-demo-turnstile-token",
        criteria,
      }),
    }),
    { ...turnstileUnconfigured.env, VERIFIED_SESSION_SECRET: sessionSecret },
  );
  assert.equal(tsUnconfRes.status, 503);

  const turnstileRejected = setupTestHarness({
    turnstileSecret: "test-secret",
    fetchImpl: async () => Response.json({ success: false }),
  });
  const tsMissingRes = await turnstileRejected.handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://leaderbeard.example",
        "X-CS-Verified-Session": subToken1,
      },
      body: JSON.stringify({ targetId: "clear-creek-bio", criteria }),
    }),
    { ...turnstileRejected.env, VERIFIED_SESSION_SECRET: sessionSecret },
  );
  assert.equal(tsMissingRes.status, 403);
  const tsRejectedRes = await turnstileRejected.handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://leaderbeard.example",
        "X-CS-Verified-Session": subToken1,
      },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        turnstileToken: "bot-challenge-response",
        criteria,
      }),
    }),
    { ...turnstileRejected.env, VERIFIED_SESSION_SECRET: sessionSecret },
  );
  assert.equal(tsRejectedRes.status, 403);

  // First rating with first@example.org returns 200, updated: false, and stores sub-keyed SHA-256 hash.
  const firstRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://leaderbeard.example",
        "X-CS-Verified-Session": subToken1,
      },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        turnstileToken: "valid-demo-turnstile-token",
        criteria,
      }),
    }),
    reqEnv,
  );
  assert.equal(firstRes.status, 200);
  const firstJson = (await firstRes.json()) as {
    ok: boolean;
    updated: boolean;
    message: string;
    verifiedAt: string;
  };
  assert.equal(firstJson.ok, true);
  assert.equal(firstJson.updated, false);
  assert.equal(firstJson.message, "Rating saved.");
  const originalCreatedAt = firstJson.verifiedAt;

  // Second rating after email change AND in a new edition/year (2027) with the same immutable sub updates in place.
  setNow("2027-05-15T12:00:00.000Z");
  const subToken2027 = await signTestSession(sessionSecret, {
    sub: "usr_immutable_001",
    email: "changed@example.org",
    emailVerified: true,
    exp: Math.floor(Date.parse("2027-05-16T12:00:00.000Z") / 1000),
  });
  const updatedCriteria = { ...criteria, momentum: 5, product_innovation: 5 };
  const secondRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://leaderbeard.example",
        "X-CS-Verified-Session": subToken2027,
      },
      body: JSON.stringify({
        targetId: "clear-creek-bio",
        turnstileToken: "valid-demo-turnstile-token",
        criteria: updatedCriteria,
      }),
    }),
    reqEnv,
  );
  assert.equal(secondRes.status, 200);
  const secondJson = (await secondRes.json()) as { ok: boolean; updated: boolean; message: string };
  assert.equal(secondJson.ok, true);
  assert.equal(secondJson.updated, true);
  assert.equal(secondJson.message, "Rating updated.");

  const expectedSubHash = await sha256Hex("leaderbeard:rater:sub:usr_immutable_001");
  const subRows = sqlite
    .prepare(
      "SELECT rater_hash, criteria_json, created_at, verified_at FROM verified_ratings WHERE target_id = 'clear-creek-bio' AND rater_hash = ?",
    )
    .all(expectedSubHash) as Array<{
    rater_hash: string;
    criteria_json: string;
    created_at: string;
    verified_at: string;
  }>;
  assert.equal(subRows.length, 1);
  assert.equal(JSON.parse(subRows[0]!.criteria_json).momentum, 5);
  assert.equal(subRows[0]!.created_at, originalCreatedAt);
  assert.equal(subRows[0]!.verified_at, "2027-05-15T12:00:00.000Z");

  // Single-target lookup returns updated rating preserving original createdAt with zero PII/hash leaks.
  const mineAfterRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings/mine?targetId=clear-creek-bio", {
      headers: { "X-CS-Verified-Session": subToken2027 },
    }),
    reqEnv,
  );
  assert.equal(mineAfterRes.status, 200);
  const mineText = await mineAfterRes.text();
  assert.equal(mineText.includes("rater_hash"), false);
  assert.equal(mineText.includes("usr_immutable_001"), false);
  assert.equal(mineText.includes("changed@example.org"), false);
  assert.equal(mineText.includes("first@example.org"), false);
  const mineAfter = JSON.parse(mineText) as {
    ok: boolean;
    rating: { targetId: string; criteria: Record<string, number>; createdAt: string; verifiedAt: string };
  };
  assert.equal(mineAfter.ok, true);
  assert.equal(mineAfter.rating.targetId, "clear-creek-bio");
  assert.equal(mineAfter.rating.criteria.momentum, 5);
  assert.equal(mineAfter.rating.createdAt, originalCreatedAt);
  assert.equal(mineAfter.rating.verifiedAt, "2027-05-15T12:00:00.000Z");

  // List lookup without targetId returns { ok: true, ratings: [...] }.
  const mineListRes = await handler.fetch(
    new Request("https://leaderbeard.example/api/ratings/mine", {
      headers: { "X-CS-Verified-Session": subToken2027 },
    }),
    reqEnv,
  );
  assert.equal(mineListRes.status, 200);
  assert.equal(mineListRes.headers.get("Cache-Control"), "private, no-store");
  const mineList = (await mineListRes.json()) as {
    ok: boolean;
    ratings: Array<{ targetId: string; criteria: Record<string, number> }>;
  };
  assert.equal(mineList.ok, true);
  assert.equal(mineList.ratings.length, 1);
  assert.equal(mineList.ratings[0]!.targetId, "clear-creek-bio");
  assert.equal(mineList.ratings[0]!.criteria.product_innovation, 5);
});
