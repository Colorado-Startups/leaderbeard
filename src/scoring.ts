// SPDX-License-Identifier: Apache-2.0
// Pure Bayesian shrinkage, 24-month recency decay, Balatro integrity synergy, and 2D Quadrant helpers.

import {
  DEFAULT_BAYESIAN_M,
  DEFAULT_HALF_LIFE_MONTHS,
  DEFAULT_MIN_PUBLIC_RATINGS,
  DEFAULT_PRIOR_MEAN,
  DEFAULT_VISIBILITY_MODE,
  RATING_MAX,
  RATING_MIN,
  isTierPublic,
  tierForScore,
} from "./tiers.ts";
import type {
  CriterionSpec,
  DecayedRatingEntry,
  KarmaAggregationResult,
  KarmaConfig,
  PublicKarmaAggregate,
  QuadrantId,
  SynergyShieldInput,
} from "./types.ts";

function clampRating(score: number): number {
  return Math.max(RATING_MIN, Math.min(RATING_MAX, score));
}

function roundRating(score: number): number {
  return clampRating(Math.round(score * 1000) / 1000);
}

/** Exponential recency weight with a 24-month default half-life. */
export function recencyDecayWeight(monthsAgo: number, halfLifeMonths = DEFAULT_HALF_LIFE_MONTHS): number {
  if (!Number.isFinite(monthsAgo) || monthsAgo < 0) {
    throw new Error("monthsAgo must be nonnegative");
  }
  if (!Number.isFinite(halfLifeMonths) || halfLifeMonths <= 0) {
    throw new Error("halfLifeMonths must be positive");
  }
  return Math.pow(0.5, monthsAgo / halfLifeMonths);
}

/** Computes a recency-decayed weighted mean across verified ratings, or null when empty. */
export function decayedWeightedMean(
  entries: readonly { score: number; monthsAgo: number }[],
  halfLifeMonths = DEFAULT_HALF_LIFE_MONTHS,
): number | null {
  if (entries.length === 0) return null;
  let weightedSum = 0;
  let totalWeight = 0;
  for (const entry of entries) {
    if (!Number.isFinite(entry.score) || entry.score < RATING_MIN || entry.score > RATING_MAX) {
      throw new Error(`score must be between ${RATING_MIN} and ${RATING_MAX}`);
    }
    const weight = recencyDecayWeight(entry.monthsAgo, halfLifeMonths);
    weightedSum += entry.score * weight;
    totalWeight += weight;
  }
  return totalWeight > 0 ? clampRating(weightedSum / totalWeight) : null;
}

/** Computes a weighted criterion score for one complete submission. */
export function weightedCriterionScore(
  criteria: readonly CriterionSpec[],
  ratings: Readonly<Record<string, number>>,
): number {
  let sum = 0;
  for (const criterion of criteria) {
    const val = ratings[criterion.id];
    if (typeof val !== "number" || !Number.isFinite(val) || val < RATING_MIN || val > RATING_MAX) {
      throw new Error(`invalid or missing criterion rating: ${criterion.id}`);
    }
    sum += val * criterion.weight;
  }
  return roundRating(sum);
}

/** Bayesian shrinkage pulled toward fixed prior C = 3.0 so hidden rows never shift public standings. */
export function bayesianScore(
  rawAvg: number,
  count: number,
  priorMean = DEFAULT_PRIOR_MEAN,
  m = DEFAULT_BAYESIAN_M,
): number {
  if (!Number.isFinite(rawAvg) || !Number.isFinite(priorMean)) {
    throw new Error("scores must be finite");
  }
  if (!Number.isInteger(count) || count < 0) {
    throw new Error("count must be a nonnegative integer");
  }
  if (!Number.isFinite(m) || m <= 0) {
    throw new Error("m must be positive");
  }
  return (count * rawAvg + m * priorMean) / (count + m);
}

/** Aggregates Community Karma rows using 24m decay, fixed prior C=3.0, and top-public gating. */
export function aggregateCommunityKarma(
  rows: readonly DecayedRatingEntry[],
  config: Pick<
    KarmaConfig,
    "priorMean" | "bayesianM" | "halfLifeMonths" | "minPublicRatings" | "visibilityMode" | "criteria"
  >,
  allowedTargetIds?: ReadonlySet<string>,
): KarmaAggregationResult {
  const priorMean = config.priorMean ?? DEFAULT_PRIOR_MEAN;
  const bayesianM = config.bayesianM ?? DEFAULT_BAYESIAN_M;
  const halfLifeMonths = config.halfLifeMonths ?? DEFAULT_HALF_LIFE_MONTHS;
  const minPublicRatings = config.minPublicRatings ?? DEFAULT_MIN_PUBLIC_RATINGS;
  const visibilityMode = config.visibilityMode ?? DEFAULT_VISIBILITY_MODE;

  const grouped = new Map<string, DecayedRatingEntry[]>();
  for (const row of rows) {
    if (allowedTargetIds && !allowedTargetIds.has(row.targetId)) continue;
    if (!Number.isFinite(row.score) || row.score < RATING_MIN || row.score > RATING_MAX) continue;
    const list = grouped.get(row.targetId);
    if (list) list.push(row);
    else grouped.set(row.targetId, [row]);
  }

  const entries: PublicKarmaAggregate[] = [];
  const gatedTargetIds: string[] = [];
  const collectingTargetIds: string[] = [];

  for (const [targetId, targetRows] of [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b, "en"))) {
    const count = targetRows.length;
    if (count < minPublicRatings) {
      collectingTargetIds.push(targetId);
      continue;
    }

    const rawMean = decayedWeightedMean(targetRows, halfLifeMonths);
    if (rawMean === null) continue;
    const bayesian = roundRating(bayesianScore(rawMean, count, priorMean, bayesianM));
    const tier = tierForScore(bayesian);

    if (!isTierPublic(tier, count, minPublicRatings, visibilityMode)) {
      gatedTargetIds.push(targetId);
      continue;
    }

    const criteriaAverages: Record<string, number> = {};
    for (const criterion of config.criteria) {
      const cEntries = targetRows
        .filter((r) => {
          if (!Object.hasOwn(r.criteria, criterion.id)) return false;
          const val = r.criteria[criterion.id];
          return typeof val === "number" && Number.isFinite(val) && val >= RATING_MIN && val <= RATING_MAX;
        })
        .map((r) => ({ score: r.criteria[criterion.id]!, monthsAgo: r.monthsAgo }));
      const cAvg = decayedWeightedMean(cEntries, halfLifeMonths);
      if (cAvg !== null) criteriaAverages[criterion.id] = roundRating(cAvg);
    }

    const latest = targetRows.reduce((best, cur) => (cur.updatedAt > best.updatedAt ? cur : best), targetRows[0]!);
    entries.push({
      targetId,
      ratingsCount: count,
      weightedScore: roundRating(rawMean),
      bayesianScore: bayesian,
      criteriaAverages,
      tier: { id: tier.id, label: tier.label, tone: tier.tone },
      updatedAt: latest.updatedAt,
    });
  }

  entries.sort((a, b) => b.bayesianScore - a.bayesianScore || a.targetId.localeCompare(b.targetId, "en"));
  return { entries, gatedTargetIds, collectingTargetIds };
}

/** Classifies an entity on the 2D Proof ($) x Community Karma Quadrant. */
export function classifyQuadrant(proofPercentile: number | null, karmaScore: number | null): QuadrantId {
  const highProof = proofPercentile !== null && proofPercentile >= 50;
  const highKarma = karmaScore !== null && karmaScore >= 3.6;
  if (highProof && highKarma) return "community-champions";
  if (!highProof && highKarma) return "beloved-emerging";
  if (highProof && !highKarma) return "high-proof-building-karma";
  return "directory-only";
}

/** Balatro-inspired Integrity Synergy Multiplier (1.0x to 3.0x) for Forge Quest 2. */
export function computeSynergyMultiplier(shields: SynergyShieldInput): {
  multiplier: number;
  activeCount: number;
  label: string;
} {
  let bonus = 0;
  let activeCount = 0;
  if (shields.criteriaWeightsSumOk) {
    bonus += 0.4;
    activeCount += 1;
  }
  if (shields.bayesianEnabled) {
    bonus += 0.4;
    activeCount += 1;
  }
  if (shields.recencyDecayEnabled) {
    bonus += 0.3;
    activeCount += 1;
  }
  if (shields.verificationEnabled) {
    bonus += 0.4;
    activeCount += 1;
  }
  if (shields.rawPurgeEnabled) {
    bonus += 0.3;
    activeCount += 1;
  }
  if (shields.topPublicEnabled) {
    bonus += 0.2;
    activeCount += 1;
  }
  const multiplier = Math.round((1.0 + bonus) * 10) / 10;
  const label =
    multiplier >= 2.8 ? "Grand Herald Integrity" : multiplier >= 2.0 ? "Shielded Standing" : "Starter Ledger";
  return { multiplier, activeCount, label };
}
