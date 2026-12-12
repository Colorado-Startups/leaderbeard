// SPDX-License-Identifier: Apache-2.0
// 3-Year Proof ($) projections, 90-day raw-sheet purge, and Boss 1 & Boss 2 audit verifiers.

import { aggregateCommunityKarma } from "./scoring.ts";
import type {
  BossAuditResult,
  DecayedRatingEntry,
  KarmaConfig,
  PublicProofStanding,
  RawProofSubmission,
} from "./types.ts";

const MS_PER_DAY = 86_400_000;

/** Formats a verified dollar figure into a public band so exact private revenue never leaks. */
export function formatProofRangeUsd(amountUsd: number): string {
  if (!Number.isFinite(amountUsd) || amountUsd < 0) {
    throw new Error("amountUsd must be nonnegative");
  }
  if (amountUsd < 10_000) return "$0 to $10K";
  if (amountUsd < 200_000) return "$10K to $200K";
  if (amountUsd < 1_000_000) return "$200K to $1M";
  if (amountUsd < 10_000_000) return "$1M to $10M";
  if (amountUsd < 100_000_000) return "$10M to $100M";
  return "$100M+";
}

/** Projects verified raw Proof submissions into sorted public standings with zero raw notes or exact private USD. */
export function buildPublicProofStandings(submissions: readonly RawProofSubmission[]): PublicProofStanding[] {
  const verified = submissions.filter((s) => s.verified);
  if (verified.length === 0) return [];

  const useGrowth = verified.every((s) => typeof s.growthPct === "number" && Number.isFinite(s.growthPct));
  const metricOf = (s: RawProofSubmission): number => (useGrowth ? (s.growthPct as number) : s.amountUsd);

  const sorted = [...verified].sort((a, b) => {
    return metricOf(b) - metricOf(a) || a.targetId.localeCompare(b.targetId, "en");
  });

  const total = sorted.length;
  return sorted.map((item) => {
    const metric = metricOf(item);
    const firstTieIdx = sorted.findIndex((other) => metricOf(other) === metric);
    const percentile = total === 1 ? 100 : Math.round(((total - 1 - firstTieIdx) / (total - 1)) * 100);
    return {
      targetId: item.targetId,
      cycleYear: item.cycleYear,
      displayRange: formatProofRangeUsd(item.amountUsd),
      growthPct: item.growthPct,
      proofPercentile: percentile,
      verified: true,
    };
  });
}

/** Computes the 90-day purge timestamp after publication. */
export function computePurgeTimestamp(publishedAtIso: string, purgeDays = 90): string {
  const ms = Date.parse(publishedAtIso);
  if (!Number.isFinite(ms)) throw new Error("publishedAtIso must be a valid ISO timestamp");
  return new Date(ms + purgeDays * MS_PER_DAY).toISOString();
}

/** Returns IDs of raw Proof submissions whose 90-day purge deadline has passed. */
export function selectExpiredProofIds(
  submissions: readonly RawProofSubmission[],
  nowIso: string = new Date().toISOString(),
  defaultPurgeDays = 90,
): string[] {
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(nowMs)) throw new Error("nowIso must be valid ISO timestamp");
  return submissions
    .filter((s) => {
      const effectivePurge = s.purgeAfter ?? (s.publishedAt ? computePurgeTimestamp(s.publishedAt, defaultPurgeDays) : null);
      if (!effectivePurge) return false;
      const purgeMs = Date.parse(effectivePurge);
      return Number.isFinite(purgeMs) && purgeMs <= nowMs;
    })
    .map((s) => s.id);
}

/** Boss 1 ("Phantom Ledger"): proves public outputs contain zero private notes, emails, unverified rows, or unpurged raw submissions. */
export function runBossPhantomLedger(
  publicStandings: readonly PublicProofStanding[],
  submissions: readonly RawProofSubmission[],
  nowIso: string,
): BossAuditResult {
  const findings: string[] = [];
  const expired = selectExpiredProofIds(submissions, nowIso);
  if (expired.length > 0) {
    findings.push(`Found ${expired.length} expired raw Proof submissions past 90-day purge deadline.`);
  }
  const secretNotes = submissions.map((s) => s.privateNotes.trim()).filter((n) => n.length >= 4);
  for (const row of publicStandings) {
    if (!row.verified) {
      findings.push(`Unverified Proof standing exposed for ${row.targetId}.`);
    }
    const rawKeys = Object.keys(row);
    if (rawKeys.includes("privateNotes") || rawKeys.includes("amountUsd")) {
      findings.push(`Public standing for ${row.targetId} exposed restricted key.`);
    }
    const stringValues = Object.values(row).filter((v): v is string => typeof v === "string");
    if (
      stringValues.some((v) => v.includes("@") || secretNotes.some((note) => v === note || (v === row.displayRange && v.includes(note))))
    ) {
      findings.push(`Public standing for ${row.targetId} leaked restricted value.`);
    }
  }
  return {
    bossId: "phantom-ledger",
    defeated: findings.length === 0,
    findings,
  };
}

/** Boss 2 ("Brigader Swarm"): proves low-quorum and caution-tier entities remain hidden from public aggregates. */
export function runBossBrigaderSwarm(
  rows: readonly DecayedRatingEntry[],
  config: KarmaConfig,
): BossAuditResult {
  const findings: string[] = [];
  const res = aggregateCommunityKarma(rows, config);
  for (const pub of res.entries) {
    if (pub.ratingsCount < config.minPublicRatings) {
      findings.push(`Entity ${pub.targetId} published below quorum (${pub.ratingsCount} < ${config.minPublicRatings}).`);
    }
    if (config.visibilityMode === "top-public" && (pub.tier.id === "rocky-path" || pub.tier.id === "greedy-goblin")) {
      findings.push(`Caution tier ${pub.tier.id} leaked publicly for ${pub.targetId} in top-public mode.`);
    }
  }
  return {
    bossId: "brigader-swarm",
    defeated: findings.length === 0,
    findings,
  };
}
