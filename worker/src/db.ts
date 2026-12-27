// SPDX-License-Identifier: Apache-2.0
// Self-typed D1 + R2 bindings and public-safe aggregate projection queries.

import { buildKarmaHookMeta, type KarmaHookMeta } from "../../src/anchors.ts";
import { buildPublicProofStandings } from "../../src/proof.ts";
import {
  aggregateCommunityKarma,
  classifyQuadrant,
  computeSynergyMultiplier,
} from "../../src/scoring.ts";
import { isTierPublic, tierForScore } from "../../src/tiers.ts";
import type {
  DecayedRatingEntry,
  KarmaConfig,
  QuadrantId,
  RatingTier,
  RawProofSubmission,
  TopicKind,
  VisibilityMode,
} from "../../src/types.ts";

export interface D1Meta {
  readonly changes?: number;
  readonly duration?: number;
  readonly last_row_id?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  readonly results: T[];
  readonly success: boolean;
  readonly meta?: D1Meta;
}

export interface D1ExecResult {
  readonly count: number;
  readonly duration: number;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  raw<T = unknown[]>(options?: { readonly columnNames?: boolean }): Promise<T[]>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: readonly D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<D1ExecResult>;
}

export interface R2PutOptions {
  readonly httpMetadata?: {
    readonly contentType?: string;
    readonly cacheControl?: string;
  };
  readonly customMetadata?: Readonly<Record<string, string>>;
}

export interface R2ObjectBody {
  readonly key: string;
  readonly size: number;
  text(): Promise<string>;
  json<T = unknown>(): Promise<T>;
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView | ReadableStream | null,
    options?: R2PutOptions,
  ): Promise<unknown>;
  delete(keys: string | readonly string[]): Promise<void>;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface ScheduledController {
  readonly cron: string;
  readonly scheduledTime: number;
  noRetry(): void;
}

export interface WorkerEnv {
  readonly DB: D1Database;
  readonly ASSETS_BUCKET: R2Bucket;
  readonly COMMUNITY_NAME?: string;
  readonly SITE_URL?: string;
  readonly TOPIC?: string;
  readonly KEEPER_NAME?: string;
  readonly VISIBILITY_MODE?: string;
  readonly TURNSTILE_SITE_KEY?: string;
  readonly TURNSTILE_SECRET_KEY?: string;
  readonly EMAIL_WEBHOOK_URL?: string;
  readonly VERIFIED_SESSION_SECRET?: string;
  readonly ALLOW_DEMO_TOKEN_PREVIEW?: string;
  readonly DEMO_ALLOW_TEST_TOKENS?: string;
  readonly AUTH_MODE?: string;
}

export type AuthMode = "account-required" | "email-token";

/** Resolves the worker rating auth mode, defaulting to verified account-required mode. */
export function resolveAuthMode(raw: string | undefined): AuthMode {
  return raw?.trim() === "email-token" ? "email-token" : "account-required";
}

export type VisibilityStatus = "public" | "collecting" | "gated-caution";

export interface PublicKarmaView {
  readonly weightedScore: number;
  readonly bayesianScore: number;
  readonly tier: Pick<RatingTier, "id" | "label" | "tone">;
  readonly criteriaAverages: Readonly<Record<string, number>>;
}

export interface PublicProofView {
  readonly cycleYear: number;
  readonly displayRange: string;
  readonly growthPct: number | null;
  readonly proofPercentile: number;
  readonly verified: true;
}

export interface PublicEntityRecord {
  readonly id: string;
  readonly name: string;
  readonly website: string;
  readonly region: string;
  readonly cohort: string;
  readonly sector: string;
  readonly description: string;
  readonly sources: readonly string[];
  readonly ratingsCount: number;
  readonly quorumTarget: number;
  readonly quorumProgress: string;
  readonly quorumMet: boolean;
  readonly visibilityStatus: VisibilityStatus;
  readonly karma: PublicKarmaView | null;
  readonly proof: PublicProofView | null;
  readonly quadrantId: QuadrantId;
  readonly updatedAt: string;
}

export interface LeagueRow {
  readonly name: string;
  readonly entityCount: number;
  readonly quorumMetCount: number;
  readonly proofVerifiedCount: number;
  readonly avgPublicKarma: number | null;
}

export interface StatsPayload {
  readonly schemaVersion: 1;
  readonly communityName: string;
  readonly siteUrl: string;
  readonly keeperName: string;
  readonly aiDisclosure: string;
  readonly generatedAt: string;
  readonly totals: {
    readonly entities: number;
    readonly verifiedRatings: number;
    readonly publicKarmaEntities: number;
    readonly collectingEntities: number;
    readonly gatedCautionEntities: number;
    readonly verifiedProofEntities: number;
  };
  readonly quorum: {
    readonly minPublicRatings: number;
    readonly visibilityMode: VisibilityMode;
    readonly priorMean: number;
    readonly bayesianM: number;
    readonly halfLifeMonths: number;
    readonly rawPurgeDays: number;
  };
  readonly authMode: AuthMode;
  readonly quadrants: Readonly<Record<QuadrantId, number>>;
  readonly regionLeagues: readonly LeagueRow[];
  readonly cohortLeagues: readonly LeagueRow[];
  readonly integritySynergy: {
    readonly multiplier: number;
    readonly activeCount: number;
    readonly label: string;
  };
  readonly karmaHook: KarmaHookMeta;
}

export interface DirectoryPayload {
  readonly schemaVersion: 1;
  readonly communityName: string;
  readonly siteUrl: string;
  readonly keeperName: string;
  readonly aiDisclosure: string;
  readonly generatedAt: string;
  readonly entities: readonly PublicEntityRecord[];
}

export const AI_DISCLOSURE =
  "Leaderbeard is an AI-powered Hero Agent and open-source leaderboard engine run by Colorado Startups. Read-only over MCP; AI can make mistakes, so humans verify scores, nominations, and Cloudflare changes before publishing.";

const VALID_TOPICS: ReadonlySet<TopicKind> = new Set([
  "startups",
  "investors",
  "angel-investors",
  "sponsors",
  "mentors",
  "contributors",
  "economic-development",
  "nonprofits",
  "open-source",
  "custom",
]);

/** Resolves a validated TopicKind from Worker environment configuration. */
export function resolveWorkerTopic(topicRaw: string | undefined): TopicKind {
  return topicRaw && VALID_TOPICS.has(topicRaw as TopicKind) ? (topicRaw as TopicKind) : "startups";
}

/** Resolves whether a Worker topic tracks hours (#) or USD ($) for Proof standings. */
export function resolveWorkerProofUnit(topicRaw: string | undefined): "usd" | "hours" {
  return resolveWorkerTopic(topicRaw) === "mentors" ? "hours" : "usd";
}

export function buildWorkerKarmaConfig(env: Pick<WorkerEnv, "VISIBILITY_MODE">): KarmaConfig {
  const mode: VisibilityMode = env.VISIBILITY_MODE === "top-public" ? "top-public" : "full-public";
  return {
    priorMean: 3.0,
    bayesianM: 10,
    halfLifeMonths: 24,
    minPublicRatings: 5,
    visibilityMode: mode,
    criteria: [
      { id: "product_innovation", label: "Product Innovation & Craft", weight: 0.2 },
      { id: "customer_traction", label: "Customer Love & Traction", weight: 0.2 },
      { id: "founder_grit", label: "Founder Grit & Leadership", weight: 0.15 },
      { id: "colorado_impact", label: "Colorado Community Impact", weight: 0.15 },
      { id: "team_culture", label: "Team Culture & Workplace", weight: 0.1 },
      { id: "market_ambition", label: "Category & Market Ambition", weight: 0.1 },
      { id: "momentum", label: "Momentum & Velocity", weight: 0.1 },
    ],
  };
}

function monthsBetween(fromIso: string, toIso: string): number {
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return 0;
  return (toMs - fromMs) / (30.4375 * 86_400_000);
}

function safeParseJsonObject(raw: string | null): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function safeParseStringArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

export async function entityExists(db: D1Database, targetId: string): Promise<boolean> {
  const row = await db.prepare("SELECT id FROM entities WHERE id = ?").bind(targetId).first<{ id: string }>();
  return row !== null;
}

interface RatingDbRow {
  readonly target_id: string;
  readonly score: number;
  readonly criteria_json: string;
  readonly verified_at: string;
}

interface ProofDbRow {
  readonly id: string;
  readonly target_id: string;
  readonly cycle_year: number;
  readonly amount_usd: number;
  readonly amount_hours: number | null;
  readonly proof_unit: "usd" | "hours" | null;
  readonly growth_pct: number | null;
  readonly private_notes: string;
  readonly submitted_at: string;
  readonly published_at: string | null;
  readonly purge_after: string | null;
  readonly verified: number;
}

interface ExistingAggregateProofRow {
  readonly target_id: string;
  readonly proof_cycle_year: number | null;
  readonly proof_display_range: string | null;
  readonly proof_growth_pct: number | null;
  readonly proof_percentile: number | null;
  readonly proof_verified: number;
}

/** Recomputes materialized entity_aggregates from D1 rows using strict src/scoring.ts + src/proof.ts. */
export async function recomputeAggregates(
  db: D1Database,
  karmaConfig: KarmaConfig,
  nowIso: string = new Date().toISOString(),
  options: { readonly proofUnit?: "usd" | "hours" } = {},
): Promise<void> {
  const entitiesRes = await db.prepare("SELECT id FROM entities ORDER BY id ASC").all<{ id: string }>();
  const entityIds = entitiesRes.results.map((r) => r.id);
  const allowedIds = new Set(entityIds);

  const ratingsRes = await db
    .prepare("SELECT target_id, score, criteria_json, verified_at FROM verified_ratings")
    .all<RatingDbRow>();

  const countsByTarget = new Map<string, number>();
  const latestByTarget = new Map<string, string>();
  const decayedRows: DecayedRatingEntry[] = [];

  for (const row of ratingsRes.results) {
    if (!allowedIds.has(row.target_id)) continue;
    countsByTarget.set(row.target_id, (countsByTarget.get(row.target_id) ?? 0) + 1);
    const prevLatest = latestByTarget.get(row.target_id);
    if (!prevLatest || row.verified_at > prevLatest) {
      latestByTarget.set(row.target_id, row.verified_at);
    }
    decayedRows.push({
      targetId: row.target_id,
      score: row.score,
      monthsAgo: monthsBetween(row.verified_at, nowIso),
      updatedAt: row.verified_at,
      criteria: safeParseJsonObject(row.criteria_json),
    });
  }

  const karmaResult = aggregateCommunityKarma(decayedRows, karmaConfig, allowedIds);
  const publicKarmaByTarget = new Map(karmaResult.entries.map((e) => [e.targetId, e]));
  const gatedSet = new Set(karmaResult.gatedTargetIds);

  const proofUnit = options.proofUnit ?? "usd";
  const proofRes = await db
    .prepare(
      "SELECT id, target_id, cycle_year, amount_usd, amount_hours, proof_unit, growth_pct, private_notes, submitted_at, published_at, purge_after, verified FROM proof_submissions WHERE verified = 1 AND published_at IS NOT NULL ORDER BY cycle_year DESC, submitted_at DESC",
    )
    .all<ProofDbRow>();

  const latestProofByTarget = new Map<string, RawProofSubmission>();
  for (const row of proofRes.results) {
    if (!allowedIds.has(row.target_id) || latestProofByTarget.has(row.target_id)) continue;
    const rowUnit = row.proof_unit ?? "usd";
    if (rowUnit !== proofUnit) continue;
    if (
      proofUnit === "hours" &&
      (row.amount_hours === null ||
        row.amount_hours === undefined ||
        !Number.isFinite(row.amount_hours) ||
        row.amount_hours < 0)
    ) {
      continue;
    }
    latestProofByTarget.set(row.target_id, {
      id: row.id,
      targetId: row.target_id,
      cycleYear: row.cycle_year,
      amountUsd: row.amount_usd,
      ...(row.amount_hours !== null && row.amount_hours !== undefined ? { amountHours: row.amount_hours } : {}),
      growthPct: row.growth_pct,
      privateNotes: row.private_notes,
      submittedAt: row.submitted_at,
      publishedAt: row.published_at,
      purgeAfter: row.purge_after,
      verified: row.verified === 1,
    });
  }

  const unitStandingsRes = await db
    .prepare(
      "SELECT target_id, cycle_year AS proof_cycle_year, display_range AS proof_display_range, growth_pct AS proof_growth_pct, percentile AS proof_percentile FROM proof_unit_standings WHERE proof_unit = ?",
    )
    .bind(proofUnit)
    .all<Omit<ExistingAggregateProofRow, "proof_verified">>();
  const existingProofByTarget = new Map<string, ExistingAggregateProofRow>();
  for (const row of unitStandingsRes.results) {
    existingProofByTarget.set(row.target_id, { ...row, proof_verified: 1 });
  }

  const existingAggRes = await db
    .prepare(
      "SELECT target_id, proof_cycle_year, proof_display_range, proof_growth_pct, proof_percentile, proof_verified FROM entity_aggregates",
    )
    .all<ExistingAggregateProofRow>();
  const isHoursRange = (range: string | null | undefined): boolean =>
    Boolean(range && range.endsWith(" hrs"));
  for (const row of existingAggRes.results) {
    if (
      !existingProofByTarget.has(row.target_id) &&
      row.proof_verified === 1 &&
      (proofUnit === "hours" ? isHoursRange(row.proof_display_range) : !isHoursRange(row.proof_display_range))
    ) {
      existingProofByTarget.set(row.target_id, row);
    }
  }

  // Only re-rank Proof percentiles when a newly published submission is not yet materialized
  // for this unit; staggered 90-day raw purges never alter matching standings.
  const hasUnmaterializedProof = [...latestProofByTarget.entries()].some(([targetId, sub]) => {
    const existing = existingProofByTarget.get(targetId);
    return existing?.proof_verified !== 1 || existing.proof_cycle_year !== sub.cycleYear;
  });
  const proofStandings = hasUnmaterializedProof
    ? buildPublicProofStandings(
        [...latestProofByTarget.values()],
        options.proofUnit ? { unit: options.proofUnit } : undefined,
      )
    : [];
  const proofByTarget = new Map(proofStandings.map((p) => [p.targetId, p]));

  const statements: D1PreparedStatement[] = [];
  for (const targetId of entityIds) {
    const ratingsCount = countsByTarget.get(targetId) ?? 0;
    const publicKarma = publicKarmaByTarget.get(targetId) ?? null;
    const visibilityStatus: VisibilityStatus = publicKarma
      ? "public"
      : gatedSet.has(targetId)
        ? "gated-caution"
        : "collecting";

    const liveProof = proofByTarget.get(targetId) ?? null;
    const preservedProof = existingProofByTarget.get(targetId);
    const preservedMatches = preservedProof?.proof_verified === 1;

    const proofCycleYear =
      liveProof?.cycleYear ?? (preservedMatches ? preservedProof!.proof_cycle_year : null);
    const proofDisplayRange =
      liveProof?.displayRange ?? (preservedMatches ? preservedProof!.proof_display_range : null);
    const proofGrowthPct =
      liveProof?.growthPct ?? (preservedMatches ? preservedProof!.proof_growth_pct : null);
    const proofPercentile =
      liveProof?.proofPercentile ?? (preservedMatches ? preservedProof!.proof_percentile : null);
    const proofVerified = liveProof || preservedMatches ? 1 : 0;

    const quadrantId = classifyQuadrant(proofPercentile, publicKarma?.bayesianScore ?? null);
    const updatedAt = latestByTarget.get(targetId) ?? nowIso;

    if (liveProof) {
      statements.push(
        db
          .prepare(
            `INSERT INTO proof_unit_standings (
              target_id, proof_unit, cycle_year, display_range, growth_pct, percentile, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(target_id, proof_unit) DO UPDATE SET
              cycle_year = excluded.cycle_year,
              display_range = excluded.display_range,
              growth_pct = excluded.growth_pct,
              percentile = excluded.percentile,
              updated_at = excluded.updated_at`,
          )
          .bind(
            targetId,
            proofUnit,
            liveProof.cycleYear,
            liveProof.displayRange,
            liveProof.growthPct,
            liveProof.proofPercentile,
            updatedAt,
          ),
      );
    } else if (
      preservedMatches &&
      preservedProof &&
      preservedProof.proof_cycle_year !== null &&
      preservedProof.proof_display_range !== null &&
      preservedProof.proof_percentile !== null
    ) {
      statements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO proof_unit_standings (
              target_id, proof_unit, cycle_year, display_range, growth_pct, percentile, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            targetId,
            proofUnit,
            preservedProof.proof_cycle_year,
            preservedProof.proof_display_range,
            preservedProof.proof_growth_pct,
            preservedProof.proof_percentile,
            updatedAt,
          ),
      );
    }

    statements.push(
      db
        .prepare(
          `INSERT INTO entity_aggregates (
            target_id, ratings_count, weighted_score, bayesian_score, tier_id, tier_label, tier_tone,
            criteria_averages_json, proof_cycle_year, proof_display_range, proof_growth_pct, proof_percentile,
            proof_verified, quadrant_id, visibility_status, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(target_id) DO UPDATE SET
            ratings_count = excluded.ratings_count,
            weighted_score = excluded.weighted_score,
            bayesian_score = excluded.bayesian_score,
            tier_id = excluded.tier_id,
            tier_label = excluded.tier_label,
            tier_tone = excluded.tier_tone,
            criteria_averages_json = excluded.criteria_averages_json,
            proof_cycle_year = excluded.proof_cycle_year,
            proof_display_range = excluded.proof_display_range,
            proof_growth_pct = excluded.proof_growth_pct,
            proof_percentile = excluded.proof_percentile,
            proof_verified = excluded.proof_verified,
            quadrant_id = excluded.quadrant_id,
            visibility_status = excluded.visibility_status,
            updated_at = excluded.updated_at`,
        )
        .bind(
          targetId,
          ratingsCount,
          publicKarma ? publicKarma.weightedScore : null,
          publicKarma ? publicKarma.bayesianScore : null,
          publicKarma ? publicKarma.tier.id : null,
          publicKarma ? publicKarma.tier.label : null,
          publicKarma ? publicKarma.tier.tone : null,
          publicKarma ? JSON.stringify(publicKarma.criteriaAverages) : null,
          proofCycleYear,
          proofDisplayRange,
          proofGrowthPct,
          proofPercentile,
          proofVerified,
          quadrantId,
          visibilityStatus,
          updatedAt,
        ),
    );
  }

  if (statements.length > 0) {
    await db.batch(statements);
  }
}

interface JoinedEntityRow {
  readonly id: string;
  readonly name: string;
  readonly website: string;
  readonly region: string;
  readonly cohort: string;
  readonly sector: string;
  readonly description: string;
  readonly sources_json: string;
  readonly created_at: string;
  readonly ratings_count: number | null;
  readonly weighted_score: number | null;
  readonly bayesian_score: number | null;
  readonly tier_id: RatingTier["id"] | null;
  readonly tier_label: string | null;
  readonly tier_tone: RatingTier["tone"] | null;
  readonly criteria_averages_json: string | null;
  readonly proof_cycle_year: number | null;
  readonly proof_display_range: string | null;
  readonly proof_growth_pct: number | null;
  readonly proof_percentile: number | null;
  readonly proof_verified: number | null;
  readonly quadrant_id: QuadrantId | null;
  readonly visibility_status: VisibilityStatus | null;
  readonly updated_at: string | null;
}

/** Reads strictly public, alphabetically ordered directory rows with gating and active proofUnit scoping enforced. */
export async function getPublicDirectory(
  db: D1Database,
  karmaConfig: KarmaConfig,
  proofUnit: "usd" | "hours" = "usd",
  hasRecomputed = false,
): Promise<PublicEntityRecord[]> {
  const res = await db
    .prepare(
      `SELECT
        e.id, e.name, e.website, e.region, e.cohort, e.sector, e.description, e.sources_json, e.created_at,
        a.ratings_count, a.weighted_score, a.bayesian_score, a.tier_id, a.tier_label, a.tier_tone,
        a.criteria_averages_json,
        COALESCE(u.cycle_year, a.proof_cycle_year) AS proof_cycle_year,
        COALESCE(u.display_range, a.proof_display_range) AS proof_display_range,
        CASE WHEN u.target_id IS NOT NULL THEN u.growth_pct ELSE a.proof_growth_pct END AS proof_growth_pct,
        COALESCE(u.percentile, a.proof_percentile) AS proof_percentile,
        CASE WHEN u.target_id IS NOT NULL THEN 1 ELSE a.proof_verified END AS proof_verified,
        a.quadrant_id, a.visibility_status, a.updated_at
      FROM entities e
      LEFT JOIN entity_aggregates a ON a.target_id = e.id
      LEFT JOIN proof_unit_standings u ON u.target_id = e.id AND u.proof_unit = ?
      ORDER BY LOWER(e.name) ASC, e.id ASC`,
    )
    .bind(proofUnit)
    .all<JoinedEntityRow>();

  // If switching an existing DB from top-public to full-public, materialized gated-caution rows
  // have NULL scores/tiers until recomputed once. Recompute cleanly on read before returning.
  if (
    !hasRecomputed &&
    karmaConfig.visibilityMode === "full-public" &&
    res.results.some((r) => r.visibility_status === "gated-caution" && r.bayesian_score === null)
  ) {
    await recomputeAggregates(db, karmaConfig, new Date().toISOString(), { proofUnit });
    return getPublicDirectory(db, karmaConfig, proofUnit, true);
  }

  const minPublic = karmaConfig.minPublicRatings;
  const isHoursRange = (range: string | null | undefined): boolean =>
    Boolean(range && range.endsWith(" hrs"));

  return res.results.map((row) => {
    const ratingsCount = row.ratings_count ?? 0;
    const storedStatus: VisibilityStatus = row.visibility_status ?? "collecting";
    const scoreTier =
      row.bayesian_score !== null && Number.isFinite(row.bayesian_score) && row.bayesian_score >= 1 && row.bayesian_score <= 5
        ? tierForScore(row.bayesian_score)
        : null;
    const isCautionRow =
      row.tier_id === "rocky-path" ||
      row.tier_id === "greedy-goblin" ||
      (scoreTier !== null && (scoreTier.id === "rocky-path" || scoreTier.id === "greedy-goblin"));
    const passesVisibility =
      scoreTier !== null &&
      isTierPublic(scoreTier, ratingsCount, minPublic, karmaConfig.visibilityMode) &&
      !(karmaConfig.visibilityMode === "top-public" && isCautionRow);

    const isPublic =
      (storedStatus === "public" || (karmaConfig.visibilityMode === "full-public" && storedStatus === "gated-caution")) &&
      ratingsCount >= minPublic &&
      row.bayesian_score !== null &&
      row.weighted_score !== null &&
      row.tier_id !== null &&
      row.tier_label !== null &&
      row.tier_tone !== null &&
      passesVisibility;

    const effectiveVisibilityStatus: VisibilityStatus = isPublic
      ? "public"
      : karmaConfig.visibilityMode === "top-public" &&
          (storedStatus === "gated-caution" || (ratingsCount >= minPublic && isCautionRow))
        ? "gated-caution"
        : "collecting";

    const karma: PublicKarmaView | null = isPublic
      ? {
          weightedScore: row.weighted_score!,
          bayesianScore: row.bayesian_score!,
          tier: {
            id: row.tier_id!,
            label: row.tier_label!,
            tone: row.tier_tone!,
          },
          criteriaAverages: safeParseJsonObject(row.criteria_averages_json),
        }
      : null;

    const unitMatches =
      proofUnit === "hours"
        ? isHoursRange(row.proof_display_range)
        : !isHoursRange(row.proof_display_range);
    const proof: PublicProofView | null =
      unitMatches &&
      row.proof_verified === 1 &&
      row.proof_cycle_year !== null &&
      row.proof_display_range !== null &&
      row.proof_percentile !== null
        ? {
            cycleYear: row.proof_cycle_year,
            displayRange: row.proof_display_range,
            growthPct: row.proof_growth_pct,
            proofPercentile: row.proof_percentile,
            verified: true,
          }
        : null;

    const quadrantId = classifyQuadrant(proof?.proofPercentile ?? null, karma?.bayesianScore ?? null);
    const capped = Math.min(ratingsCount, minPublic);

    return {
      id: row.id,
      name: row.name,
      website: row.website,
      region: row.region,
      cohort: row.cohort,
      sector: row.sector,
      description: row.description,
      sources: safeParseStringArray(row.sources_json),
      ratingsCount,
      quorumTarget: minPublic,
      quorumProgress: `${capped}/${minPublic}`,
      quorumMet: ratingsCount >= minPublic,
      visibilityStatus: effectiveVisibilityStatus,
      karma,
      proof,
      quadrantId,
      updatedAt: row.updated_at ?? row.created_at,
    };
  });
}

function summarizeLeagues(
  entities: readonly PublicEntityRecord[],
  keyFn: (entity: PublicEntityRecord) => string,
): LeagueRow[] {
  const groups = new Map<string, PublicEntityRecord[]>();
  for (const entity of entities) {
    const key = keyFn(entity);
    const list = groups.get(key);
    if (list) list.push(entity);
    else groups.set(key, [entity]);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "en"))
    .map(([name, members]) => {
      const publicScores = members
        .map((m) => m.karma?.bayesianScore ?? null)
        .filter((s): s is number => s !== null);
      const avgPublicKarma =
        publicScores.length > 0
          ? Math.round((publicScores.reduce((acc, s) => acc + s, 0) / publicScores.length) * 1000) / 1000
          : null;
      return {
        name,
        entityCount: members.length,
        quorumMetCount: members.filter((m) => m.quorumMet).length,
        proofVerifiedCount: members.filter((m) => m.proof !== null).length,
        avgPublicKarma,
      };
    });
}

export function buildDirectoryPayload(
  env: WorkerEnv,
  entities: readonly PublicEntityRecord[],
  nowIso: string,
): DirectoryPayload {
  return {
    schemaVersion: 1,
    communityName: env.COMMUNITY_NAME ?? "Colorado Ecosystem Demo",
    siteUrl: env.SITE_URL ?? "https://leaderbeard-demo.coloradostartups.workers.dev",
    keeperName: env.KEEPER_NAME ?? "Leaderbeard",
    aiDisclosure: AI_DISCLOSURE,
    generatedAt: nowIso,
    entities,
  };
}

export function buildStatsPayload(
  env: WorkerEnv,
  entities: readonly PublicEntityRecord[],
  karmaConfig: KarmaConfig,
  nowIso: string,
): StatsPayload {
  const quadrants: Record<QuadrantId, number> = {
    "community-champions": 0,
    "beloved-emerging": 0,
    "high-proof-building-karma": 0,
    "directory-only": 0,
  };

  let verifiedRatings = 0;
  let publicKarmaEntities = 0;
  let collectingEntities = 0;
  let gatedCautionEntities = 0;
  let verifiedProofEntities = 0;

  for (const entity of entities) {
    verifiedRatings += entity.ratingsCount;
    quadrants[entity.quadrantId] += 1;
    if (entity.visibilityStatus === "public") publicKarmaEntities += 1;
    else if (entity.visibilityStatus === "gated-caution") gatedCautionEntities += 1;
    else collectingEntities += 1;
    if (entity.proof !== null) verifiedProofEntities += 1;
  }

  const integritySynergy = computeSynergyMultiplier({
    criteriaWeightsSumOk: true,
    bayesianEnabled: true,
    recencyDecayEnabled: true,
    verificationEnabled: true,
    rawPurgeEnabled: true,
    topPublicEnabled: karmaConfig.visibilityMode === "top-public",
  });

  return {
    schemaVersion: 1,
    communityName: env.COMMUNITY_NAME ?? "Colorado Ecosystem Demo",
    siteUrl: env.SITE_URL ?? "https://leaderbeard-demo.coloradostartups.workers.dev",
    keeperName: env.KEEPER_NAME ?? "Leaderbeard",
    aiDisclosure: AI_DISCLOSURE,
    generatedAt: nowIso,
    totals: {
      entities: entities.length,
      verifiedRatings,
      publicKarmaEntities,
      collectingEntities,
      gatedCautionEntities,
      verifiedProofEntities,
    },
    quorum: {
      minPublicRatings: karmaConfig.minPublicRatings,
      visibilityMode: karmaConfig.visibilityMode,
      priorMean: karmaConfig.priorMean,
      bayesianM: karmaConfig.bayesianM,
      halfLifeMonths: karmaConfig.halfLifeMonths,
      rawPurgeDays: 90,
    },
    quadrants,
    regionLeagues: summarizeLeagues(entities, (e) => e.region),
    cohortLeagues: summarizeLeagues(entities, (e) => e.cohort),
    integritySynergy,
    authMode: resolveAuthMode(env.AUTH_MODE),
    karmaHook: buildKarmaHookMeta(resolveWorkerTopic(env.TOPIC), true),
  };
}

/** Archives strictly public directory.json and stats.json snapshots to R2. */
export async function writePublicSnapshotToR2(
  env: WorkerEnv,
  karmaConfig: KarmaConfig,
  nowIso: string,
): Promise<void> {
  const entities = await getPublicDirectory(env.DB, karmaConfig, resolveWorkerProofUnit(env.TOPIC));
  const directoryPayload = buildDirectoryPayload(env, entities, nowIso);
  const statsPayload = buildStatsPayload(env, entities, karmaConfig, nowIso);

  const opts: R2PutOptions = {
    httpMetadata: {
      contentType: "application/json; charset=utf-8",
      cacheControl: "public, max-age=300",
    },
  };

  await Promise.all([
    env.ASSETS_BUCKET.put("snapshots/latest-directory.json", JSON.stringify(directoryPayload, null, 2), opts),
    env.ASSETS_BUCKET.put("snapshots/latest-stats.json", JSON.stringify(statsPayload, null, 2), opts),
  ]);
}
