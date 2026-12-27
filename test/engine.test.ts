// SPDX-License-Identifier: Apache-2.0
// Unit tests for Leaderbeard dual-pillar scoring, 90-day purge, Boss audits, and validator.

import assert from "node:assert/strict";
import test from "node:test";
import {
  buildKarmaHookMeta,
  isKarmaQuestKey,
  RATE_KARMA_ANCHOR,
  resolveKarmaQuestKey,
  toMemberQuestId,
} from "../src/anchors.ts";
import {
  buildPublicProofStandings,
  computePurgeTimestamp,
  computeStartupActivityUsd,
  formatProofRangeHours,
  formatProofRangeUsd,
  runBossBrigaderSwarm,
  runBossPhantomLedger,
  selectExpiredProofIds,
} from "../src/proof.ts";
import {
  aggregateCommunityKarma,
  bayesianScore,
  classifyQuadrant,
  computeSynergyMultiplier,
  decayedWeightedMean,
  recencyDecayWeight,
  weightedCriterionScore,
} from "../src/scoring.ts";
import { isTierPublic, tierForScore } from "../src/tiers.ts";
import type { DecayedRatingEntry, KarmaConfig, RawProofSubmission } from "../src/types.ts";
import { runValidatorSelfTest } from "../src/validator.ts";

const SAMPLE_KARMA_CONFIG: KarmaConfig = {
  priorMean: 3.0,
  bayesianM: 10,
  halfLifeMonths: 24,
  minPublicRatings: 5,
  visibilityMode: "top-public",
  criteria: [
    { id: "value", label: "Value", weight: 0.25 },
    { id: "support", label: "Support", weight: 0.25 },
    { id: "respect", label: "Respect", weight: 0.2 },
    { id: "reach", label: "Reach", weight: 0.15 },
    { id: "trust", label: "Trust", weight: 0.15 },
  ],
};

test("tier mapping and top-public quorum gating", () => {
  assert.equal(tierForScore(4.7).id, "peak-backer");
  assert.equal(tierForScore(3.9).id, "basecamp-ally");
  assert.equal(tierForScore(3.1).id, "trail-partner");
  assert.equal(tierForScore(2.4).id, "rocky-path");
  assert.equal(tierForScore(1.5).id, "greedy-goblin");

  assert.equal(isTierPublic(tierForScore(4.5), 4, 5, "top-public"), false);
  assert.equal(isTierPublic(tierForScore(4.5), 5, 5, "top-public"), true);
  assert.equal(isTierPublic(tierForScore(1.5), 12, 5, "top-public"), false);
  assert.equal(isTierPublic(tierForScore(1.5), 12, 5, "full-public"), true);
});

test("24-month exponential decay and Bayesian shrinkage toward fixed C = 3.0", () => {
  assert.equal(recencyDecayWeight(0, 24), 1);
  assert.equal(recencyDecayWeight(24, 24), 0.5);

  const weighted = decayedWeightedMean(
    [
      { score: 5, monthsAgo: 0 },
      { score: 1, monthsAgo: 24 },
    ],
    24,
  );
  assert.ok(weighted !== null && Math.abs(weighted - (5 * 1 + 1 * 0.5) / 1.5) < 1e-6);

  const shrunk = bayesianScore(4.6, 5, 3.0, 10);
  assert.ok(Math.abs(shrunk - (5 * 4.6 + 10 * 3.0) / 15) < 1e-6);

  const rowScore = weightedCriterionScore(SAMPLE_KARMA_CONFIG.criteria, {
    value: 5,
    support: 4,
    respect: 4,
    reach: 5,
    trust: 4,
  });
  assert.equal(rowScore, 4.4);
});

test("aggregateCommunityKarma separates collecting, gated caution, and public standings", () => {
  const rows: DecayedRatingEntry[] = [];
  for (let i = 0; i < 6; i += 1) {
    rows.push({
      targetId: "peak-org",
      score: 4.8,
      monthsAgo: 1,
      updatedAt: "2026-12-01T00:00:00Z",
      criteria: { value: 5, support: 5, respect: 5, reach: 4, trust: 5 },
    });
  }
  for (let i = 0; i < 12; i += 1) {
    rows.push({
      targetId: "caution-org",
      score: 1.2,
      monthsAgo: 1,
      updatedAt: "2026-12-01T00:00:00Z",
      criteria: { value: 1, support: 1, respect: 1, reach: 2, trust: 1 },
    });
  }
  for (let i = 0; i < 3; i += 1) {
    rows.push({
      targetId: "early-org",
      score: 4.9,
      monthsAgo: 0,
      updatedAt: "2026-12-05T00:00:00Z",
      criteria: { value: 5, support: 5, respect: 5, reach: 5, trust: 5 },
    });
  }

  const res = aggregateCommunityKarma(rows, SAMPLE_KARMA_CONFIG);
  assert.deepEqual(res.entries.map((e) => e.targetId), ["peak-org"]);
  assert.deepEqual(res.gatedTargetIds, ["caution-org"]);
  assert.deepEqual(res.collectingTargetIds, ["early-org"]);

  const boss2 = runBossBrigaderSwarm(rows, SAMPLE_KARMA_CONFIG);
  assert.equal(boss2.defeated, true);
});

test("3-year Proof projections, 90-day purge, and Boss 1 Phantom Ledger", () => {
  assert.equal(formatProofRangeUsd(5000), "$0 to $10K");
  assert.equal(formatProofRangeUsd(250000), "$200K to $1M");

  const published = "2026-04-05T00:00:00.000Z";
  const purgeAt = computePurgeTimestamp(published, 90);
  const submissions: RawProofSubmission[] = [
    {
      id: "sub-1",
      targetId: "peak-org",
      cycleYear: 2026,
      amountUsd: 1_500_000,
      growthPct: 240,
      privateNotes: "founder-private-note",
      submittedAt: "2026-03-10T00:00:00.000Z",
      publishedAt: published,
      purgeAfter: purgeAt,
      verified: true,
    },
  ];

  const standings = buildPublicProofStandings(submissions);
  assert.equal(standings.length, 1);
  assert.equal(standings[0]?.displayRange, "$1M to $10M");
  assert.equal(selectExpiredProofIds(submissions, "2026-06-01T00:00:00.000Z").length, 0);
  assert.equal(selectExpiredProofIds(submissions, "2026-08-01T00:00:00.000Z").length, 1);

  // Fallback purgeAfter derived from publishedAt + 90d & tie percentile equality
  const noPurgeField: RawProofSubmission[] = [
    { ...submissions[0]!, id: "t1", targetId: "alpha", amountUsd: 500_000, growthPct: null, purgeAfter: null },
    { ...submissions[0]!, id: "t2", targetId: "beta", amountUsd: 500_000, growthPct: 120, purgeAfter: null },
  ];
  const tied = buildPublicProofStandings(noPurgeField);
  assert.equal(tied[0]?.proofPercentile, tied[1]?.proofPercentile);
  assert.equal(selectExpiredProofIds(noPurgeField, "2026-08-01T00:00:00.000Z").length, 2);

  // Private note matching a normal JSON key ("verified") must not trigger false positive
  const keyNamedNote: RawProofSubmission[] = [{ ...submissions[0]!, privateNotes: "verified" }];
  assert.equal(runBossPhantomLedger(standings, keyNamedNote, "2026-06-01T00:00:00.000Z").defeated, true);

  assert.equal(runBossPhantomLedger(standings, submissions, "2026-06-01T00:00:00.000Z").defeated, true);
  assert.equal(runBossPhantomLedger(standings, submissions, "2026-08-01T00:00:00.000Z").defeated, false);
  assert.equal(
    runBossPhantomLedger([{ ...standings[0]!, verified: false }], submissions, "2026-06-01T00:00:00.000Z").defeated,
    false,
  );
  assert.equal(
    runBossPhantomLedger(
      [{ ...standings[0]!, displayRange: "founder-private-note" }],
      submissions,
      "2026-06-01T00:00:00.000Z",
    ).defeated,
    false,
  );
});

test("2D quadrant, Balatro integrity multiplier, and validator self-test", () => {
  assert.equal(classifyQuadrant(80, 4.2), "community-champions");
  assert.equal(classifyQuadrant(20, 4.2), "beloved-emerging");
  assert.equal(classifyQuadrant(80, 3.1), "high-proof-building-karma");
  assert.equal(classifyQuadrant(null, null), "directory-only");

  const full = computeSynergyMultiplier({
    criteriaWeightsSumOk: true,
    bayesianEnabled: true,
    recencyDecayEnabled: true,
    verificationEnabled: true,
    rawPurgeEnabled: true,
    topPublicEnabled: false,
  });
  assert.equal(full.multiplier, 3.0);
  assert.equal(full.activeCount, 5);

  runValidatorSelfTest();
});

test("past-year Startup USD sum, Mentors hours standings, and Boss 1 leak checks", () => {
  const activity = computeStartupActivityUsd({
    revenueUsd: 400_000,
    fundraisedUsd: 750_000,
    costsUsd: 520_000,
  });
  assert.equal(activity, 1_670_000);
  assert.equal(formatProofRangeUsd(activity), "$1M to $10M");

  assert.equal(formatProofRangeHours(6), "0 to 10 hrs");
  assert.equal(formatProofRangeHours(35), "25 to 50 hrs");
  assert.equal(formatProofRangeHours(140), "100 to 250 hrs");
  assert.equal(formatProofRangeHours(300), "250+ hrs");

  const mentorSubs: RawProofSubmission[] = [
    {
      id: "m1",
      targetId: "mentor-alpha",
      cycleYear: 2026,
      amountUsd: 0,
      amountHours: 140,
      growthPct: null,
      privateNotes: "calendar-note",
      submittedAt: "2026-03-10T00:00:00.000Z",
      publishedAt: "2026-04-05T00:00:00.000Z",
      purgeAfter: "2026-07-04T00:00:00.000Z",
      verified: true,
    },
    {
      id: "m2",
      targetId: "mentor-beta",
      cycleYear: 2026,
      amountUsd: 0,
      amountHours: 35,
      growthPct: null,
      privateNotes: "session-note",
      submittedAt: "2026-03-10T00:00:00.000Z",
      publishedAt: "2026-04-05T00:00:00.000Z",
      purgeAfter: "2026-07-04T00:00:00.000Z",
      verified: true,
    },
  ];
  const standings = buildPublicProofStandings(mentorSubs, { unit: "hours" });
  assert.equal(standings.length, 2);
  assert.equal(standings[0]?.targetId, "mentor-alpha");
  assert.equal(standings[0]?.unit, "hours");
  assert.equal(standings[0]?.displayRange, "100 to 250 hrs");
  assert.equal(standings[0]?.proofPercentile, 100);
  assert.equal(standings[1]?.displayRange, "25 to 50 hrs");
  assert.equal(standings[1]?.proofPercentile, 0);

  assert.equal(runBossPhantomLedger(standings, mentorSubs, "2026-05-01T00:00:00.000Z").defeated, true);
  assert.equal(
    runBossPhantomLedger(
      [{ ...standings[0]!, amountHours: 140 } as unknown as (typeof standings)[0]],
      mentorSubs,
      "2026-05-01T00:00:00.000Z",
    ).defeated,
    false,
  );
  assert.equal(
    runBossPhantomLedger(
      [{ ...standings[0]!, proofBreakdown: { revenueUsd: 1, fundraisedUsd: 2, costsUsd: 3 } } as unknown as (typeof standings)[0]],
      mentorSubs,
      "2026-05-01T00:00:00.000Z",
    ).defeated,
    false,
  );
});

test("uniform #rate-karma anchor and quest completion hook contract", () => {
  assert.equal(RATE_KARMA_ANCHOR, "#rate-karma");
  const expected: Array<[string, string, string]> = [
    ["startups", "karma-startups", "karma_startups"],
    ["investors", "karma-investors", "karma_investors"],
    ["angel-investors", "karma-angel-investors", "karma_angel_investors"],
    ["sponsors", "karma-sponsors", "karma_sponsors"],
    ["mentors", "karma-mentors", "karma_mentors"],
    ["contributors", "karma-contributors", "karma_contributors"],
    ["economic-development", "karma-economic-development", "karma_economic_development"],
  ];
  for (const [topic, questKey, memberQuestId] of expected) {
    assert.equal(isKarmaQuestKey(questKey), true);
    const resolved = resolveKarmaQuestKey(topic as Parameters<typeof resolveKarmaQuestKey>[0]);
    assert.equal(resolved, questKey);
    assert.equal(toMemberQuestId(resolved!), memberQuestId);
    assert.deepEqual(buildKarmaHookMeta(topic as Parameters<typeof buildKarmaHookMeta>[0]), {
      rateAnchor: "#rate-karma",
      questKey,
      memberQuestId,
      verifiedSessionFastPath: true,
    });
  }
  assert.equal(isKarmaQuestKey("karma_startups"), false);
  assert.equal(resolveKarmaQuestKey("custom"), null);
  assert.deepEqual(buildKarmaHookMeta("custom"), {
    rateAnchor: "#rate-karma",
    questKey: null,
    memberQuestId: null,
    verifiedSessionFastPath: true,
  });
});
