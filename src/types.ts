// SPDX-License-Identifier: Apache-2.0
// Core types for Leaderbeard: Directory, Past-Year Proof ($ or # hours), Community Karma, and 2D Quadrants.

export type TopicKind =
  | "startups"
  | "investors"
  | "angel-investors"
  | "sponsors"
  | "mentors"
  | "contributors"
  | "economic-development"
  | "nonprofits"
  | "open-source"
  | "custom";

export type KarmaQuestKey =
  | "karma-startups"
  | "karma-investors"
  | "karma-angel-investors"
  | "karma-mentors"
  | "karma-sponsors"
  | "karma-contributors"
  | "karma-economic-development";

export type MemberQuestId =
  | "karma_startups"
  | "karma_investors"
  | "karma_angel_investors"
  | "karma_mentors"
  | "karma_sponsors"
  | "karma_contributors"
  | "karma_economic_development";
export type VisibilityMode = "top-public" | "full-public";
export type RatingTierId =
  | "peak-backer"
  | "basecamp-ally"
  | "trail-partner"
  | "rocky-path"
  | "greedy-goblin";

export type QuadrantId =
  | "community-champions"
  | "beloved-emerging"
  | "high-proof-building-karma"
  | "directory-only";

export interface CriterionSpec {
  readonly id: string;
  readonly label: string;
  readonly weight: number;
  readonly lowAnchor?: string;
  readonly highAnchor?: string;
}

export interface ProofConfig {
  readonly metricName: string;
  readonly unit: "usd" | "usd_and_pct" | "hours" | "usd_or_hours" | "lines" | "count" | "pct" | "custom";
  readonly rollingYears: number;
  readonly intakeMonth: string;
  readonly revealMonth: string;
  readonly rawPurgeDays: number;
}

export interface KarmaConfig {
  readonly priorMean: number;
  readonly bayesianM: number;
  readonly halfLifeMonths: number;
  readonly minPublicRatings: number;
  readonly visibilityMode: VisibilityMode;
  readonly rateAnchor?: "#rate-karma";
  readonly questKey?: KarmaQuestKey;
  readonly rateUrl?: string;
  readonly verifiedSessionFastPath?: boolean;
  readonly criteria: readonly CriterionSpec[];
}

export interface ClaimingConfig {
  readonly enabled: boolean;
  readonly claimUrl?: string;
  readonly certificationRequired?: boolean;
  readonly allowIndividuals?: boolean;
}

export interface LeaderboardConfig {
  readonly schemaVersion: 1;
  readonly slug: string;
  readonly communityName: string;
  readonly topic: TopicKind;
  readonly siteUrl: string;
  readonly keeperName: string;
  readonly coreRegisterOnly?: boolean;
  readonly claiming?: ClaimingConfig;
  readonly proof: ProofConfig;
  readonly karma: KarmaConfig;
}

export interface DirectoryEntity {
  readonly id: string;
  readonly name: string;
  readonly website: string;
  readonly region: string;
  readonly sector: string;
  readonly description: string;
  readonly sources: readonly string[];
}

export type KarmaTierMascotId = "titan" | "dwarf" | "gnome" | "gremlin" | "goblin";

export interface RatingTier {
  readonly id: RatingTierId;
  readonly label: string;
  readonly mascot?: KarmaTierMascotId;
  readonly mascotLabel?: string;
  readonly min: number;
  readonly max: number;
  readonly tone: "positive" | "neutral" | "caution";
  readonly publicDefault: boolean;
  readonly summary: string;
}

export interface DecayedRatingEntry {
  readonly targetId: string;
  readonly score: number;
  readonly monthsAgo: number;
  readonly updatedAt: string;
  readonly criteria: Readonly<Record<string, number>>;
}

export interface PublicKarmaAggregate {
  readonly targetId: string;
  readonly ratingsCount: number;
  readonly weightedScore: number;
  readonly bayesianScore: number;
  readonly criteriaAverages: Readonly<Record<string, number>>;
  readonly tier: Pick<RatingTier, "id" | "label" | "tone">;
  readonly updatedAt: string;
}

export interface KarmaAggregationResult {
  readonly entries: PublicKarmaAggregate[];
  readonly gatedTargetIds: string[];
  readonly collectingTargetIds: string[];
}

export interface StartupActivityBreakdown {
  readonly revenueUsd: number;
  readonly fundraisedUsd: number;
  readonly costsUsd: number;
}

export interface RawProofSubmission {
  readonly id: string;
  readonly targetId: string;
  readonly cycleYear: number;
  readonly amountUsd: number;
  readonly amountHours?: number;
  readonly proofBreakdown?: StartupActivityBreakdown;
  readonly growthPct: number | null;
  readonly privateNotes: string;
  readonly submittedAt: string;
  readonly publishedAt: string | null;
  readonly purgeAfter: string | null;
  readonly verified: boolean;
}

export interface PublicProofStanding {
  readonly targetId: string;
  readonly cycleYear: number;
  readonly unit?: "usd" | "hours";
  readonly displayRange: string;
  readonly growthPct: number | null;
  readonly proofPercentile: number;
  readonly verified: boolean;
}

export interface SynergyShieldInput {
  readonly criteriaWeightsSumOk: boolean;
  readonly bayesianEnabled: boolean;
  readonly recencyDecayEnabled: boolean;
  readonly verificationEnabled: boolean;
  readonly rawPurgeEnabled: boolean;
  readonly topPublicEnabled: boolean;
}

export interface BossAuditResult {
  readonly bossId: "phantom-ledger" | "brigader-swarm";
  readonly defeated: boolean;
  readonly findings: string[];
}
