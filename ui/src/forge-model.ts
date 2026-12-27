// SPDX-License-Identifier: Apache-2.0
// Pure state model, 10 Topic Blueprints, Balatro Synergy Deck, 2D Quadrant simulator,
// 3 Audit Boss Battles, and Anvil Seal verification for Leaderbeard Forge of Standings.

import {
  createLeaderbeardCore,
  DISCLOSURE,
  INSTRUCTIONS,
  runBossTowerOfBabel,
  type BossTowerOfBabelResult,
  type LeaderbeardDataset,
} from "../../mcp/core.ts";
import {
  AI_SURFACE_IDS,
  buildAllSurfaceConfigs,
  DEFAULT_MCP_URL,
  validateSafeMcpEndpoint,
  type AiSurfaceId,
  type SurfacePackage,
} from "../../mcp/surfaces.ts";
import {
  buildPublicProofStandings,
  computePurgeTimestamp,
  runBossBrigaderSwarm,
  runBossPhantomLedger,
} from "../../src/proof.ts";
import {
  aggregateCommunityKarma,
  classifyQuadrant,
  computeSynergyMultiplier,
} from "../../src/scoring.ts";
import {
  DEFAULT_BAYESIAN_M,
  DEFAULT_HALF_LIFE_MONTHS,
  DEFAULT_MIN_PUBLIC_RATINGS,
  DEFAULT_PRIOR_MEAN,
  RATING_TIERS,
  tierForScore,
} from "../../src/tiers.ts";
import type {
  BossAuditResult,
  CriterionSpec,
  DecayedRatingEntry,
  DirectoryEntity,
  LeaderboardConfig,
  ProofConfig,
  PublicKarmaAggregate,
  PublicProofStanding,
  QuadrantId,
  RawProofSubmission,
  SynergyShieldInput,
  TopicKind,
  VisibilityMode,
} from "../../src/types.ts";

export { DISCLOSURE, INSTRUCTIONS, RATING_TIERS };

export type QuestId = "q0" | "q1" | "q2" | "q3" | "q4" | "q5" | "bosses";

export interface QuestMeta {
  readonly id: QuestId;
  readonly shortLabel: string;
  readonly title: string;
  readonly summary: string;
}

export const QUEST_ORDER: readonly QuestMeta[] = [
  {
    id: "q0",
    shortLabel: "Q0",
    title: "Q0: Forge Lit",
    summary: "20% endowed start ready with verified Colorado defaults.",
  },
  {
    id: "q1",
    shortLabel: "Q1",
    title: "Q1: Topic Blueprint",
    summary: "Choose a 1-click community blueprint or customize your own.",
  },
  {
    id: "q2",
    shortLabel: "Q2",
    title: "Q2: Balatro Synergy Deck",
    summary: "Snap Weight Cards and Shield Cards to tune 1.0x to 3.0x integrity.",
  },
  {
    id: "q3",
    shortLabel: "Q3",
    title: "Q3: GitHub Vault",
    summary: "Lock public A-Z directory hygiene and zero-PII Git exports.",
  },
  {
    id: "q4",
    shortLabel: "Q4",
    title: "Q4: Cloudflare Edge",
    summary: "Configure Worker, D1 90-day Proof purge, R2 snapshots, and Turnstile.",
  },
  {
    id: "q5",
    shortLabel: "Q5",
    title: `Q5: Pair ${AI_SURFACE_IDS.length} AI Desktops`,
    summary: "Generate dual-spec MCP configs while blocking .cn and PRC hosts.",
  },
  {
    id: "bosses",
    shortLabel: "Bosses",
    title: "Audit Bosses & Anvil Seal",
    summary: "Defeat 3 automated audit bosses, then stamp the Anvil Seal.",
  },
];

export interface BlueprintSampleEntity {
  readonly entity: DirectoryEntity;
  readonly proofAmountUsd: number | null;
  readonly proofGrowthPct: number | null;
  readonly baseRatingCount: number;
  readonly baseRatingScore: number;
  readonly role: "champion" | "emerging" | "proof-builder" | "collecting" | "caution";
}

export interface TopicBlueprint {
  readonly id: TopicKind;
  readonly label: string;
  readonly title: string;
  readonly subtitle: string;
  readonly keeperName: string;
  readonly coreRegisterOnly: boolean;
  readonly defaultSlug: string;
  readonly defaultCommunityName: string;
  readonly proofMetricName: string;
  readonly proofUnit: ProofConfig["unit"];
  readonly criteria: readonly CriterionSpec[];
  readonly samples: readonly BlueprintSampleEntity[];
}

function makeSamples(
  prefix: string,
  sectorA: string,
  sectorB: string,
): readonly BlueprintSampleEntity[] {
  return [
    {
      entity: {
        id: `${prefix}-alpenglow`,
        name: "Alpenglow Collective",
        website: `https://${prefix}-alpenglow.example`,
        region: "Front Range",
        sector: sectorA,
        description: "Operates verified community programs across Colorado.",
        sources: [`https://${prefix}-alpenglow.example/about`],
      },
      proofAmountUsd: 4_200_000,
      proofGrowthPct: 195,
      baseRatingCount: 8,
      baseRatingScore: 4.8,
      role: "champion",
    },
    {
      entity: {
        id: `${prefix}-aspen-commons`,
        name: "Aspen Peak Commons",
        website: `https://${prefix}-aspen.example`,
        region: "Boulder Valley",
        sector: sectorB,
        description: "Delivers open ecosystem support throughout Colorado.",
        sources: [`https://${prefix}-aspen.example/impact`],
      },
      proofAmountUsd: 145_000,
      proofGrowthPct: 35,
      baseRatingCount: 7,
      baseRatingScore: 4.7,
      role: "emerging",
    },
    {
      entity: {
        id: `${prefix}-canyon-works`,
        name: "Canyon Mesa Works",
        website: `https://${prefix}-canyon.example`,
        region: "Western Slope",
        sector: sectorA,
        description: "Builds resilient regional infrastructure in western Colorado.",
        sources: [`https://${prefix}-canyon.example/overview`],
      },
      proofAmountUsd: 1_650_000,
      proofGrowthPct: 140,
      baseRatingCount: 6,
      baseRatingScore: 3.4,
      role: "proof-builder",
    },
    {
      entity: {
        id: `${prefix}-clear-creek`,
        name: "Clear Creek Alliance",
        website: `https://${prefix}-clearcreek.example`,
        region: "Pikes Peak",
        sector: sectorB,
        description: "Runs early-stage collaborative cohorts in southern Colorado.",
        sources: [`https://${prefix}-clearcreek.example/programs`],
      },
      proofAmountUsd: null,
      proofGrowthPct: null,
      baseRatingCount: 3,
      baseRatingScore: 4.6,
      role: "collecting",
    },
    {
      entity: {
        id: `${prefix}-redstone-ledger`,
        name: "Redstone Trail Partners",
        website: `https://${prefix}-redstone.example`,
        region: "Northern Colorado",
        sector: sectorA,
        description: "Provides regional advisory services in northern Colorado.",
        sources: [`https://${prefix}-redstone.example/company`],
      },
      proofAmountUsd: 780_000,
      proofGrowthPct: 42,
      baseRatingCount: 9,
      baseRatingScore: 1.5,
      role: "caution",
    },
  ];
}

export const TOPIC_BLUEPRINTS: readonly TopicBlueprint[] = [
  {
    id: "startups",
    label: "Startups",
    title: "Startups Leaderboard",
    subtitle: "Past-year revenue, fundraising, and cost Proof ($) paired with 7-criterion founder Karma.",
    keeperName: "Ascendus",
    coreRegisterOnly: false,
    defaultSlug: "colorado-startups-showcase",
    defaultCommunityName: "Colorado Startups Showcase",
    proofMetricName: "Past-Year Verified Revenue, Funding & Costs",
    proofUnit: "usd_and_pct",
    criteria: [
      { id: "product_innovation", label: "Product Magic & Craft", weight: 0.2, lowAnchor: "Vaporware", highAnchor: "Users would riot if it vanished" },
      { id: "customer_traction", label: "Real Customer Love", weight: 0.2, lowAnchor: "Just LinkedIn hype", highAnchor: "Word-of-mouth wildfire" },
      { id: "founder_grit", label: "Founder Grit", weight: 0.15, lowAnchor: "Folds at first bump", highAnchor: "Ships through thin air" },
      { id: "colorado_impact", label: "World & Colorado Good", weight: 0.15, lowAnchor: "Net drain", highAnchor: "Lifts the whole state" },
      { id: "team_culture", label: "Dream Team Culture", weight: 0.1, lowAnchor: "Burnout factory", highAnchor: "Friends beg to work here" },
      { id: "market_ambition", label: "Bold Bet", weight: 0.1, lowAnchor: "Tiny copycat", highAnchor: "Category-defining swing" },
      { id: "momentum", label: "Shipping Velocity", weight: 0.1, lowAnchor: "Stuck in neutral", highAnchor: "Shipping every week" },
    ],
    samples: makeSamples("startup", "Clean Compute", "Applied AI"),
  },
  {
    id: "investors",
    label: "Investment Firms",
    title: "Investment Firms Leaderboard",
    subtitle: "Past-year Colorado-HQ capital invested Proof ($) and founder-experience Karma.",
    keeperName: "Venturus",
    coreRegisterOnly: false,
    defaultSlug: "colorado-investors-directory",
    defaultCommunityName: "Colorado Investors Directory",
    proofMetricName: "Past-Year Verified Colorado-HQ Capital Invested",
    proofUnit: "usd",
    criteria: [
      { id: "founder_friendliness", label: "Clean Terms & Fair Play", weight: 0.2, lowAnchor: "Predatory traps", highAnchor: "Textbook founder-friendly" },
      { id: "process_speed", label: "Fast No, Clear Yes", weight: 0.15, lowAnchor: "Ghosted for months", highAnchor: "Clear decision on schedule" },
      { id: "post_invest_support", label: "In-the-Trenches Backup", weight: 0.15, lowAnchor: "Vanishes post-wire", highAnchor: "First call when things break" },
      { id: "colorado_commitment", label: "Colorado Roots & Good", weight: 0.15, lowAnchor: "Flyover tourist", highAnchor: "Shows up for local founders" },
      { id: "domain_insight", label: "Smart Money", weight: 0.15, lowAnchor: "Generic MBA cliches", highAnchor: "Sharp sector edge" },
      { id: "follow_on_network", label: "Follow-On Firepower", weight: 0.1, lowAnchor: "Dead-end cap table", highAnchor: "Opens next-round doors" },
      { id: "communication_trust", label: "Straight Shooter", weight: 0.1, lowAnchor: "Boardroom politics", highAnchor: "Radical candor and trust" },
    ],
    samples: makeSamples("investor", "Seed Capital", "Climate Venture"),
  },
  {
    id: "angel-investors",
    label: "Angel Investors",
    title: "Angel Investors Leaderboard",
    subtitle: "Past-year verified personal capital invested Proof ($) and founder-experience Karma.",
    keeperName: "Leaderbeard",
    coreRegisterOnly: true,
    defaultSlug: "colorado-angel-investors-leaderboard",
    defaultCommunityName: "Colorado Angel Investors Leaderboard",
    proofMetricName: "Past-Year Verified Personal Capital Invested ($)",
    proofUnit: "usd",
    criteria: [
      { id: "founder_friendliness", label: "First-Check Conviction & Fair Terms", weight: 0.2, lowAnchor: "Heavy strings attached", highAnchor: "Simple SAFE, pure belief" },
      { id: "decision_speed", label: "Quick, Clean Check", weight: 0.15, lowAnchor: "Endless coffee chats", highAnchor: "Decides fast, wires on time" },
      { id: "hands_on_help", label: "Speed-Dial Intros", weight: 0.15, lowAnchor: "All talk, no intros", highAnchor: "Unlocks customers in one text" },
      { id: "world_impact", label: "Good-Karma Human", weight: 0.15, lowAnchor: "Extractive vibe", highAnchor: "Pays it forward everywhere" },
      { id: "domain_operator_insight", label: "Scar-Tissue Wisdom", weight: 0.15, lowAnchor: "Backseat driver", highAnchor: "Real operator playbook" },
      { id: "follow_on_network", label: "Co-Investor Pull", weight: 0.1, lowAnchor: "Solo dead end", highAnchor: "Rallies top angels and seeds" },
      { id: "communication_trust", label: "Zero-Ego Candor", weight: 0.1, lowAnchor: "High-maintenance ego", highAnchor: "Low drama, high trust" },
    ],
    samples: makeSamples("angel", "Pre-Seed Angel", "Operator Angel"),
  },
  {
    id: "sponsors",
    label: "Sponsors",
    title: "Sponsors Leaderboard",
    subtitle: "Core-register UI tracking past-year sponsor dollars and zero-spam Karma.",
    keeperName: "Sponsorus",
    coreRegisterOnly: true,
    defaultSlug: "colorado-sponsors-register",
    defaultCommunityName: "Colorado Sponsors Register",
    proofMetricName: "Past-Year Verified Community Sponsor Dollars",
    proofUnit: "usd",
    criteria: [
      { id: "founder_value", label: "Real Founder Perks", weight: 0.2, lowAnchor: "Swag nobody wants", highAnchor: "Meaningful credits, cash, or space" },
      { id: "program_backing", label: "Year-Round Backing", weight: 0.2, lowAnchor: "One banner drop", highAnchor: "Shows up all year long" },
      { id: "low_pitch_respect", label: "Zero-Spam Respect", weight: 0.15, lowAnchor: "Cold-pitch ambush", highAnchor: "Supports the room, never spams" },
      { id: "grassroots_commitment", label: "Grassroots Heart", weight: 0.15, lowAnchor: "Logo-only PR play", highAnchor: "Genuinely backs local builders" },
      { id: "mentor_access", label: "Beyond-the-Check Access", weight: 0.1, lowAnchor: "Check only", highAnchor: "Brings experts and warm intros" },
      { id: "regional_reach", label: "Statewide Love", weight: 0.1, lowAnchor: "One zip code only", highAnchor: "Reaches across Colorado regions" },
      { id: "reliability", label: "Keeps Promises", weight: 0.1, lowAnchor: "Chasing invoices", highAnchor: "Delivers on time, every time" },
    ],
    samples: makeSamples("sponsor", "Legal & Advisory", "Cloud Hosting"),
  },
  {
    id: "mentors",
    label: "Mentors",
    title: "Mentors Leaderboard",
    subtitle: "Past-year mentored hours Proof (#) paired with 7-criterion founder-impact Karma.",
    keeperName: "Mentorus",
    coreRegisterOnly: false,
    defaultSlug: "colorado-mentors-leaderboard",
    defaultCommunityName: "Colorado Mentors Leaderboard",
    proofMetricName: "Past-Year Verified Mentored Hours",
    proofUnit: "hours",
    criteria: [
      { id: "world_impact", label: "Good-Karma Energy", weight: 0.2, lowAnchor: "Self-promoting", highAnchor: "Builds founders for the long haul" },
      { id: "goodwill_generosity", label: "No-Strings Generosity", weight: 0.2, lowAnchor: "Hidden sales pitch", highAnchor: "Gives freely, asks nothing back" },
      { id: "founder_benefit", label: "Real Founder Wins", weight: 0.15, lowAnchor: "Nice chat, zero impact", highAnchor: "Changed the company trajectory" },
      { id: "actionable_guidance", label: "Unstuck Factor", weight: 0.15, lowAnchor: "Vague platitudes", highAnchor: "Tactics you can use Monday" },
      { id: "colorado_commitment", label: "Colorado Connector", weight: 0.1, lowAnchor: "Siloed", highAnchor: "Plugs you into the right locals" },
      { id: "responsiveness", label: "Shows Up", weight: 0.1, lowAnchor: "Flakes on office hours", highAnchor: "Replies fast, follows through" },
      { id: "inclusivity_trust", label: "Warm, Candid Room", weight: 0.1, lowAnchor: "Gatekeeps newcomers", highAnchor: "Safe, honest space for all" },
    ],
    samples: makeSamples("mentor", "Product & GTM", "Deep Tech Mentoring"),
  },
  {
    id: "contributors",
    label: "Contributors",
    title: "Contributors Leaderboard",
    subtitle: "Public-repo |additions| + |deletions| Proof paired with 7-criterion builder Karma.",
    keeperName: "Leaderbeard",
    coreRegisterOnly: true,
    defaultSlug: "colorado-contributors-leaderboard",
    defaultCommunityName: "Colorado Contributors Leaderboard",
    proofMetricName: "Public-Repo Absolute Lines Changed (|additions| + |deletions|)",
    proofUnit: "lines",
    criteria: [
      { id: "world_impact", label: "Open-State Impact", weight: 0.2, lowAnchor: "Drive-by noise", highAnchor: "Powers tools every founder uses" },
      { id: "code_craft", label: "Clean Craft & Debt Slayer", weight: 0.2, lowAnchor: "Fragile hacks", highAnchor: "Crisp code and bold deletions" },
      { id: "constructive_reviews", label: "Unblocker PR Reviews", weight: 0.15, lowAnchor: "Nitpick gatekeeper", highAnchor: "Kind reviews that get PRs shipped" },
      { id: "docs_clarity", label: "Crystal-Clear Docs & Tests", weight: 0.15, lowAnchor: "Zero context", highAnchor: "Leaves repos easier to grok" },
      { id: "colorado_ecosystem", label: "Colorado Builder Pride", weight: 0.1, lowAnchor: "Disconnected", highAnchor: "Champions local open source" },
      { id: "responsiveness", label: "Reliable Shipper", weight: 0.1, lowAnchor: "Drops and disappears", highAnchor: "Follows through to green CI" },
      { id: "inclusivity_trust", label: "Welcoming Teammate", weight: 0.1, lowAnchor: "Intimidating", highAnchor: "Helps newcomers land PR #1" },
    ],
    samples: makeSamples("contributor", "Open Data", "Developer Tools"),
  },
  {
    id: "economic-development",
    label: "Economic Dev",
    title: "Economic Development & SBDC Leaderboard",
    subtitle: "Past-year Capital & Grants Facilitated ($) paired with 7-criterion World Impact Karma.",
    keeperName: "Leaderbeard",
    coreRegisterOnly: true,
    defaultSlug: "colorado-economic-development-leaderboard",
    defaultCommunityName: "Colorado Economic Development & SBDC Leaderboard",
    proofMetricName: "Past-Year Verified Capital & Grants Facilitated ($)",
    proofUnit: "usd",
    criteria: [
      { id: "founder_access", label: "Red-Tape Buster", weight: 0.2, lowAnchor: "Endless forms and runaround", highAnchor: "Easy door, free practical help" },
      { id: "capital_navigation", label: "Grant & Capital GPS", weight: 0.2, lowAnchor: "Links to broken PDFs", highAnchor: "Hands-on grant and loan wins" },
      { id: "practical_outcomes", label: "Real Local Outcomes", weight: 0.15, lowAnchor: "Check-the-box workshop", highAnchor: "Measurable jobs and revenue" },
      { id: "world_impact", label: "Community Vitality", weight: 0.15, lowAnchor: "Status quo", highAnchor: "Visibly strengthens the region" },
      { id: "responsiveness", label: "Calls Back Fast", weight: 0.1, lowAnchor: "Voicemail abyss", highAnchor: "Prompt human follow-through" },
      { id: "rural_reach", label: "Rural & Statewide Reach", weight: 0.1, lowAnchor: "Metro-only focus", highAnchor: "Shows up in every county" },
      { id: "transparency_trust", label: "Public Good & Trust", weight: 0.1, lowAnchor: "Opaque favorites", highAnchor: "Fair, open, mission-first" },
    ],
    samples: makeSamples("econ-dev", "SBDC Advisory", "Regional Economic Council"),
  },
  {
    id: "nonprofits",
    label: "Nonprofits",
    title: "Nonprofits & Civic Hubs",
    subtitle: "Past-year program impact hours or grants paired with equitable access Karma.",
    keeperName: "Leaderbeard",
    coreRegisterOnly: false,
    defaultSlug: "colorado-nonprofits-hub",
    defaultCommunityName: "Colorado Civic & Nonprofit Hub",
    proofMetricName: "Past-Year Verified Program Impact Hours or Grants",
    proofUnit: "usd_or_hours",
    criteria: [
      { id: "program_outcomes", label: "Measurable Community Outcomes", weight: 0.25 },
      { id: "transparency", label: "Financial & Governance Transparency", weight: 0.2 },
      { id: "accessibility", label: "Equitable Access & Outreach", weight: 0.2 },
      { id: "responsiveness", label: "Partner & Volunteer Support", weight: 0.2 },
      { id: "momentum", label: "Year-Over-Year Reach Growth", weight: 0.15 },
    ],
    samples: makeSamples("nonprofit", "Civic Education", "Workforce Access"),
  },
  {
    id: "open-source",
    label: "Open Source",
    title: "Open-Source Projects",
    subtitle: "Past-year verified maintainer releases paired with welcoming review Karma.",
    keeperName: "Leaderbeard",
    coreRegisterOnly: false,
    defaultSlug: "colorado-open-source-index",
    defaultCommunityName: "Colorado Open-Source Index",
    proofMetricName: "Past-Year Verified Maintainer Releases & Contributor Lines",
    proofUnit: "count",
    criteria: [
      { id: "code_quality", label: "Reliability & Documentation Craft", weight: 0.25 },
      { id: "security_hygiene", label: "Security & Dependency Hygiene", weight: 0.2 },
      { id: "maintainer_kindness", label: "Welcoming Review & Triage", weight: 0.2 },
      { id: "real_adoption", label: "Production Utility", weight: 0.2 },
      { id: "release_cadence", label: "Steady Release Momentum", weight: 0.15 },
    ],
    samples: makeSamples("oss", "Developer Tools", "Civic Data"),
  },
  {
    id: "custom",
    label: "Custom",
    title: "Custom Community Leaderboard",
    subtitle: "Editable 5-criterion rubric and flexible past-year Proof metric.",
    keeperName: "Leaderbeard",
    coreRegisterOnly: false,
    defaultSlug: "custom-community-board",
    defaultCommunityName: "Custom Community Leaderboard",
    proofMetricName: "Past-Year Verified Proof Metric",
    proofUnit: "custom",
    criteria: [
      { id: "quality", label: "Craft & Quality", weight: 0.25 },
      { id: "impact", label: "Community Impact", weight: 0.25 },
      { id: "trust", label: "Trust & Reliability", weight: 0.2 },
      { id: "openness", label: "Access & Generosity", weight: 0.15 },
      { id: "momentum", label: "Momentum", weight: 0.15 },
    ],
    samples: makeSamples("custom", "Ecosystem Services", "Regional Hubs"),
  },
];

export interface ShieldCardMeta {
  readonly id: keyof ShieldDeckState | "criteriaWeightsSumOk";
  readonly title: string;
  readonly bonusLabel: string;
  readonly plainSummary: string;
  readonly autoDerived?: boolean;
}

export interface ShieldDeckState {
  readonly bayesianEnabled: boolean;
  readonly recencyDecayEnabled: boolean;
  readonly verificationEnabled: boolean;
  readonly rawPurgeEnabled: boolean;
  readonly topPublicEnabled: boolean;
}

export const SHIELD_CARDS: readonly ShieldCardMeta[] = [
  {
    id: "criteriaWeightsSumOk",
    title: "Balanced Criteria Deck",
    bonusLabel: "+0.4x",
    plainSummary: "Criteria Weight Cards sum cleanly to 100%.",
    autoDerived: true,
  },
  {
    id: "bayesianEnabled",
    title: "Bayesian Shrinkage Shield",
    bonusLabel: "+0.5x",
    plainSummary: "Pulls small sample counts toward neutral 3.0 so early spikes never game rank.",
  },
  {
    id: "recencyDecayEnabled",
    title: "24-Month Recency Decay",
    bonusLabel: "+0.3x",
    plainSummary: "Halves the weight of ratings every 24 months so current care matters most.",
  },
  {
    id: "verificationEnabled",
    title: "Turnstile + Email Verify",
    bonusLabel: "+0.5x",
    plainSummary: "Blocks bots and duplicate rater hashes while keeping raw emails off public pages.",
  },
  {
    id: "rawPurgeEnabled",
    title: "90-Day Raw Proof Purge",
    bonusLabel: "+0.3x",
    plainSummary: "Deletes private USD intake sheets 90 days after April reveal.",
  },
  {
    id: "topPublicEnabled",
    title: "Top-Public Caution Shield (Optional)",
    bonusLabel: "+0.0x",
    plainSummary: "Optional: hides below-2.80 caution tiers from public view (off by default; all 5 tiers publish publicly at N >= 5).",
  },
];

export interface HudSettings {
  readonly expressMode: boolean;
  readonly hideGameHud: boolean;
  readonly pauseMotion: boolean;
}

export interface SimulatorControls {
  readonly extraRatingsPerEntity: number;
  readonly brigaderLowRatings: number;
  readonly ratingAgeMonths: number;
}

export interface BossFaultFlags {
  readonly phantomLedger: boolean;
  readonly brigaderSwarm: boolean;
  readonly towerOfBabel: boolean;
}

export interface BossSuiteState {
  readonly phantomLedger: BossAuditResult | null;
  readonly brigaderSwarm: BossAuditResult | null;
  readonly towerOfBabel: BossTowerOfBabelResult | null;
  readonly faults: BossFaultFlags;
}

export interface AnvilSealState {
  readonly modalOpen: boolean;
  readonly sealed: boolean;
  readonly sealedAtIso: string | null;
  readonly sealCode: string | null;
}

export interface ForgeState {
  readonly activeQuest: QuestId;
  readonly visitedQuests: readonly QuestId[];
  readonly hud: HudSettings;
  readonly selectedTopic: TopicKind;
  readonly communityName: string;
  readonly slug: string;
  readonly siteUrl: string;
  readonly keeperName: string;
  readonly coreRegisterOnly: boolean;
  readonly githubRepo: string;
  readonly workerName: string;
  readonly mcpEndpointUrl: string;
  readonly selectedSurfaceId: AiSurfaceId;
  readonly proofMetricName: string;
  readonly proofUnit: ProofConfig["unit"];
  readonly rollingYears: number;
  readonly intakeMonth: string;
  readonly revealMonth: string;
  readonly rawPurgeDays: number;
  readonly priorMean: number;
  readonly bayesianM: number;
  readonly halfLifeMonths: number;
  readonly minPublicRatings: number;
  readonly criteria: readonly CriterionSpec[];
  readonly shields: ShieldDeckState;
  readonly simulator: SimulatorControls;
  readonly advancedOpen: boolean;
  readonly bosses: BossSuiteState;
  readonly anvil: AnvilSealState;
}

export interface SimulatedEntityPoint {
  readonly id: string;
  readonly name: string;
  readonly region: string;
  readonly sector: string;
  readonly ratingsCount: number;
  readonly quorumTarget: number;
  readonly visibilityStatus: "public" | "collecting" | "gated-caution";
  readonly proofStanding: PublicProofStanding | null;
  readonly karmaAggregate: PublicKarmaAggregate | null;
  readonly quadrant: QuadrantId;
  readonly role: BlueprintSampleEntity["role"];
}

export interface QuadrantSimulationResult {
  readonly points: readonly SimulatedEntityPoint[];
  readonly plottedCount: number;
  readonly collectingCount: number;
  readonly gatedCount: number;
  readonly quadrantCounts: Readonly<Record<QuadrantId, number>>;
  readonly synergy: {
    readonly multiplier: number;
    readonly activeCount: number;
    readonly label: string;
  };
}

export function getBlueprint(topic: TopicKind): TopicBlueprint {
  return TOPIC_BLUEPRINTS.find((b) => b.id === topic) ?? TOPIC_BLUEPRINTS[0]!;
}

export function createInitialForgeState(topic: TopicKind = "startups"): ForgeState {
  const bp = getBlueprint(topic);
  return {
    activeQuest: "q0",
    visitedQuests: ["q0"],
    hud: {
      expressMode: false,
      hideGameHud: false,
      pauseMotion: false,
    },
    selectedTopic: bp.id,
    communityName: bp.defaultCommunityName,
    slug: bp.defaultSlug,
    siteUrl: "https://leaderbeard-demo.coloradostartups.workers.dev",
    keeperName: bp.keeperName,
    coreRegisterOnly: bp.coreRegisterOnly,
    githubRepo: "Colorado-Startups/leaderbeard",
    workerName: "leaderbeard-demo",
    mcpEndpointUrl: DEFAULT_MCP_URL,
    selectedSurfaceId: AI_SURFACE_IDS[0],
    proofMetricName: bp.proofMetricName,
    proofUnit: bp.proofUnit,
    rollingYears: 1,
    intakeMonth: "March",
    revealMonth: "April",
    rawPurgeDays: 90,
    priorMean: DEFAULT_PRIOR_MEAN,
    bayesianM: DEFAULT_BAYESIAN_M,
    halfLifeMonths: DEFAULT_HALF_LIFE_MONTHS,
    minPublicRatings: DEFAULT_MIN_PUBLIC_RATINGS,
    criteria: bp.criteria.map((c) => ({ ...c })),
    shields: {
      bayesianEnabled: true,
      recencyDecayEnabled: true,
      verificationEnabled: true,
      rawPurgeEnabled: true,
      topPublicEnabled: false,
    },
    simulator: {
      extraRatingsPerEntity: 0,
      brigaderLowRatings: 0,
      ratingAgeMonths: 2,
    },
    advancedOpen: false,
    bosses: {
      phantomLedger: null,
      brigaderSwarm: null,
      towerOfBabel: null,
      faults: {
        phantomLedger: false,
        brigaderSwarm: false,
        towerOfBabel: false,
      },
    },
    anvil: {
      modalOpen: false,
      sealed: false,
      sealedAtIso: null,
      sealCode: null,
    },
  };
}

export function criteriaWeightSum(criteria: readonly CriterionSpec[]): number {
  return criteria.reduce((sum, c) => sum + c.weight, 0);
}

export function isCriteriaWeightSumOk(criteria: readonly CriterionSpec[]): boolean {
  if (criteria.length < 5 || criteria.length > 7) return false;
  if (criteria.some((c) => !Number.isFinite(c.weight) || c.weight <= 0 || c.weight > 1)) return false;
  return Math.abs(criteriaWeightSum(criteria) - 1.0) <= 1e-4;
}

export function getSynergyShieldInput(state: ForgeState): SynergyShieldInput {
  return {
    criteriaWeightsSumOk: isCriteriaWeightSumOk(state.criteria),
    bayesianEnabled: state.shields.bayesianEnabled,
    recencyDecayEnabled: state.shields.recencyDecayEnabled,
    verificationEnabled: state.shields.verificationEnabled,
    rawPurgeEnabled: state.shields.rawPurgeEnabled,
    topPublicEnabled: state.shields.topPublicEnabled,
  };
}

export function getForgeSynergy(state: ForgeState): {
  multiplier: number;
  activeCount: number;
  label: string;
} {
  return computeSynergyMultiplier(getSynergyShieldInput(state));
}

export function computeProgressPercent(state: ForgeState): number {
  const visited = new Set(state.visitedQuests);
  let pct = 20;
  if (visited.has("q1")) pct += 15;
  if (visited.has("q2") && isCriteriaWeightSumOk(state.criteria)) pct += 20;
  if (visited.has("q3")) pct += 10;
  if (visited.has("q4")) pct += 10;
  if (visited.has("q5") && validateEndpointCheck(state.mcpEndpointUrl).ok) pct += 10;
  if (
    state.bosses.phantomLedger?.defeated &&
    state.bosses.brigaderSwarm?.defeated &&
    state.bosses.towerOfBabel?.defeated
  ) {
    pct += 10;
  }
  if (state.anvil.sealed) pct += 5;
  return Math.min(100, pct);
}

function addVisited(visited: readonly QuestId[], quest: QuestId): readonly QuestId[] {
  return visited.includes(quest) ? visited : [...visited, quest];
}

function invalidateSeal(state: ForgeState): ForgeState {
  if (!state.anvil.sealed && !state.bosses.phantomLedger && !state.bosses.brigaderSwarm && !state.bosses.towerOfBabel) {
    return state;
  }
  return {
    ...state,
    bosses: {
      ...state.bosses,
      phantomLedger: null,
      brigaderSwarm: null,
      towerOfBabel: null,
    },
    anvil: {
      ...state.anvil,
      sealed: false,
      sealedAtIso: null,
      sealCode: null,
    },
  };
}

export function setActiveQuest(state: ForgeState, quest: QuestId): ForgeState {
  return {
    ...state,
    activeQuest: quest,
    visitedQuests: addVisited(state.visitedQuests, quest),
  };
}

export function toggleHudOption(state: ForgeState, key: keyof HudSettings): ForgeState {
  return {
    ...state,
    hud: {
      ...state.hud,
      [key]: !state.hud[key],
    },
  };
}

export function selectTopicBlueprint(state: ForgeState, topic: TopicKind): ForgeState {
  const bp = getBlueprint(topic);
  const next: ForgeState = {
    ...state,
    selectedTopic: bp.id,
    communityName: bp.defaultCommunityName,
    slug: bp.defaultSlug,
    keeperName: bp.keeperName,
    coreRegisterOnly: bp.coreRegisterOnly,
    proofMetricName: bp.proofMetricName,
    proofUnit: bp.proofUnit,
    criteria: bp.criteria.map((c) => ({ ...c })),
    visitedQuests: addVisited(state.visitedQuests, "q1"),
  };
  return invalidateSeal(next);
}

export function updateCriterionWeightPct(
  state: ForgeState,
  criterionId: string,
  percentInt: number,
): ForgeState {
  const clamped = Math.max(5, Math.min(60, Math.round(percentInt)));
  const weight = Math.round(clamped) / 100;
  const next: ForgeState = {
    ...state,
    criteria: state.criteria.map((c) => (c.id === criterionId ? { ...c, weight } : c)),
  };
  return invalidateSeal(next);
}

export function rebalanceCriteriaWeights(state: ForgeState): ForgeState {
  const total = criteriaWeightSum(state.criteria);
  if (state.criteria.length === 0 || total <= 0) return state;

  const rawPoints = state.criteria.map((c) => Math.max(1, Math.round((c.weight / total) * 100)));
  const currentPts = rawPoints.reduce((a, b) => a + b, 0);
  const diff = 100 - currentPts;
  if (diff !== 0 && rawPoints.length > 0) {
    rawPoints[0] = Math.max(1, (rawPoints[0] ?? 1) + diff);
  }

  const next: ForgeState = {
    ...state,
    criteria: state.criteria.map((c, idx) => ({
      ...c,
      weight: (rawPoints[idx] ?? 20) / 100,
    })),
  };
  return invalidateSeal(next);
}

export function toggleShieldCard(state: ForgeState, shieldKey: keyof ShieldDeckState): ForgeState {
  const nextValue = !state.shields[shieldKey];
  const next: ForgeState = {
    ...state,
    shields: {
      ...state.shields,
      [shieldKey]: nextValue,
    },
  };
  return invalidateSeal(next);
}

export function updateNumericField(
  state: ForgeState,
  field: "minPublicRatings" | "bayesianM" | "halfLifeMonths" | "rawPurgeDays" | "rollingYears",
  value: number,
): ForgeState {
  if (!Number.isFinite(value)) return state;
  const bounds: Record<typeof field, readonly [number, number]> = {
    minPublicRatings: [1, 20],
    bayesianM: [1, 50],
    halfLifeMonths: [3, 60],
    rawPurgeDays: [14, 180],
    rollingYears: [1, 10],
  };
  const [min, max] = bounds[field];
  const clamped = Math.max(min, Math.min(max, Math.round(value)));
  return invalidateSeal({
    ...state,
    [field]: clamped,
  });
}

export function updateTextField(
  state: ForgeState,
  field: "communityName" | "slug" | "siteUrl" | "keeperName" | "githubRepo" | "workerName" | "mcpEndpointUrl" | "proofMetricName",
  value: string,
): ForgeState {
  const clean = value.replace(/[\r\n]/g, "");
  return invalidateSeal({
    ...state,
    [field]: clean,
  });
}

export function updateSimulatorControl(
  state: ForgeState,
  field: keyof SimulatorControls,
  value: number,
): ForgeState {
  if (!Number.isFinite(value)) return state;
  const bounds: Record<keyof SimulatorControls, readonly [number, number]> = {
    extraRatingsPerEntity: [0, 10],
    brigaderLowRatings: [0, 15],
    ratingAgeMonths: [0, 48],
  };
  const [min, max] = bounds[field];
  return {
    ...state,
    simulator: {
      ...state.simulator,
      [field]: Math.max(min, Math.min(max, Math.round(value))),
    },
  };
}

export function buildLeaderboardConfigFromState(state: ForgeState): LeaderboardConfig {
  const visibilityMode: VisibilityMode = state.shields.topPublicEnabled ? "top-public" : "full-public";
  return {
    schemaVersion: 1,
    slug: state.slug.trim() || "colorado-leaderboard",
    communityName: state.communityName.trim() || "Colorado Leaderboard",
    topic: state.selectedTopic,
    siteUrl: state.siteUrl.trim() || "https://leaderbeard-demo.coloradostartups.workers.dev",
    keeperName: state.keeperName.trim() || "Leaderbeard",
    ...(state.coreRegisterOnly ? { coreRegisterOnly: true } : {}),
    proof: {
      metricName: state.proofMetricName.trim() || "Past-Year Verified Proof",
      unit: state.proofUnit,
      rollingYears: state.rollingYears,
      intakeMonth: state.intakeMonth,
      revealMonth: state.revealMonth,
      rawPurgeDays: state.rawPurgeDays,
    },
    karma: {
      priorMean: state.priorMean,
      bayesianM: state.bayesianM,
      halfLifeMonths: state.halfLifeMonths,
      minPublicRatings: state.minPublicRatings,
      visibilityMode,
      criteria: state.criteria.map((c) => ({ ...c })),
    },
  };
}

export function validateEndpointCheck(rawUrl: string): { ok: boolean; error?: string; normalized?: string } {
  try {
    const url = validateSafeMcpEndpoint(rawUrl.trim());
    return { ok: true, normalized: url.href };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function validateForgeConfigLocally(config: LeaderboardConfig): string[] {
  const errors: string[] = [];
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(config.slug)) {
    errors.push("Community slug must be kebab-case lowercase letters, numbers, and hyphens.");
  }
  const siteCheck = validateEndpointCheck(config.siteUrl);
  if (!siteCheck.ok) {
    errors.push(`Site URL error: ${siteCheck.error}`);
  }
  if (!isCriteriaWeightSumOk(config.karma.criteria)) {
    errors.push(
      `Weight Cards must sum to 100% (currently ${Math.round(criteriaWeightSum(config.karma.criteria) * 100)}%).`,
    );
  }
  return errors;
}

function buildSimulatedData(state: ForgeState): {
  entities: DirectoryEntity[];
  submissions: RawProofSubmission[];
  ratingRows: DecayedRatingEntry[];
} {
  const bp = getBlueprint(state.selectedTopic);
  const nowIso = "2026-06-01T00:00:00.000Z";
  const publishedAt = "2026-04-05T00:00:00.000Z";
  const purgeAfter = computePurgeTimestamp(publishedAt, state.rawPurgeDays);
  const entities: DirectoryEntity[] = [];
  const submissions: RawProofSubmission[] = [];
  const ratingRows: DecayedRatingEntry[] = [];

  const criteriaIds = state.criteria.map((c) => c.id);

  for (const sample of bp.samples) {
    entities.push(sample.entity);
    if (sample.proofAmountUsd !== null) {
      submissions.push({
        id: `sim-proof-${sample.entity.id}`,
        targetId: sample.entity.id,
        cycleYear: 2026,
        amountUsd: sample.proofAmountUsd,
        ...(state.proofUnit === "hours" ? { amountHours: Math.max(10, Math.round(sample.proofAmountUsd / 10_000)) } : {}),
        growthPct: sample.proofGrowthPct,
        privateNotes: `private-vault-note-${sample.entity.id}`,
        submittedAt: "2026-03-10T00:00:00.000Z",
        publishedAt,
        purgeAfter,
        verified: true,
      });
    }

    const totalRatings = sample.baseRatingCount + state.simulator.extraRatingsPerEntity;
    for (let i = 0; i < totalRatings; i += 1) {
      const critMap: Record<string, number> = {};
      for (const cid of criteriaIds) {
        critMap[cid] = Math.max(1, Math.min(5, Math.round(sample.baseRatingScore)));
      }
      const ageMonths =
        i === 0 ? 0 : state.shields.recencyDecayEnabled ? state.simulator.ratingAgeMonths : 0;
      ratingRows.push({
        targetId: sample.entity.id,
        score: sample.baseRatingScore,
        monthsAgo: ageMonths,
        updatedAt: nowIso,
        criteria: critMap,
      });
    }

    // Inject optional simulated brigading wave onto the emerging sample entity to demo Bayesian shrinkage.
    if (sample.role === "emerging" && state.simulator.brigaderLowRatings > 0) {
      for (let j = 0; j < state.simulator.brigaderLowRatings; j += 1) {
        const critMap: Record<string, number> = {};
        for (const cid of criteriaIds) critMap[cid] = 1;
        ratingRows.push({
          targetId: sample.entity.id,
          score: 1.0,
          monthsAgo: 0,
          updatedAt: nowIso,
          criteria: critMap,
        });
      }
    }
  }

  return { entities, submissions, ratingRows };
}

export function simulateQuadrant(state: ForgeState): QuadrantSimulationResult {
  const { entities, submissions, ratingRows } = buildSimulatedData(state);
  const config = buildLeaderboardConfigFromState(state);
  const effectiveKarmaConfig = {
    ...config.karma,
    bayesianM: state.shields.bayesianEnabled ? config.karma.bayesianM : 0.0001,
    halfLifeMonths: state.shields.recencyDecayEnabled ? config.karma.halfLifeMonths : 1200,
  };

  const proofStandings = buildPublicProofStandings(
    submissions,
    state.proofUnit === "hours" ? { unit: "hours" } : undefined,
  );
  const proofById = new Map(proofStandings.map((p) => [p.targetId, p]));

  const allowedIds = new Set(entities.map((e) => e.id));
  const karmaResult = aggregateCommunityKarma(ratingRows, effectiveKarmaConfig, allowedIds);
  const publicKarmaById = new Map(karmaResult.entries.map((e) => [e.targetId, e]));
  const gatedSet = new Set(karmaResult.gatedTargetIds);

  const countsById = new Map<string, number>();
  for (const row of ratingRows) {
    countsById.set(row.targetId, (countsById.get(row.targetId) ?? 0) + 1);
  }

  const bp = getBlueprint(state.selectedTopic);
  const roleById = new Map(bp.samples.map((s) => [s.entity.id, s.role]));

  const quadrantCounts: Record<QuadrantId, number> = {
    "community-champions": 0,
    "beloved-emerging": 0,
    "high-proof-building-karma": 0,
    "directory-only": 0,
  };

  let plottedCount = 0;
  const points: SimulatedEntityPoint[] = entities.map((entity) => {
    const proofStanding = proofById.get(entity.id) ?? null;
    const karmaAggregate = publicKarmaById.get(entity.id) ?? null;
    const visibilityStatus = karmaAggregate
      ? "public"
      : gatedSet.has(entity.id)
        ? "gated-caution"
        : "collecting";
    const quadrant = classifyQuadrant(
      proofStanding?.proofPercentile ?? null,
      karmaAggregate?.bayesianScore ?? null,
    );
    quadrantCounts[quadrant] += 1;
    if (proofStanding && karmaAggregate) plottedCount += 1;

    return {
      id: entity.id,
      name: entity.name,
      region: entity.region,
      sector: entity.sector,
      ratingsCount: countsById.get(entity.id) ?? 0,
      quorumTarget: effectiveKarmaConfig.minPublicRatings,
      visibilityStatus,
      proofStanding,
      karmaAggregate,
      quadrant,
      role: roleById.get(entity.id) ?? "champion",
    };
  });

  return {
    points,
    plottedCount,
    collectingCount: karmaResult.collectingTargetIds.length,
    gatedCount: karmaResult.gatedTargetIds.length,
    quadrantCounts,
    synergy: getForgeSynergy(state),
  };
}

export function runBossBattle(
  state: ForgeState,
  bossId: "phantom-ledger" | "brigader-swarm" | "tower-of-babel",
): ForgeState {
  const { entities, submissions, ratingRows } = buildSimulatedData(state);
  const config = buildLeaderboardConfigFromState(state);
  const nowIso = "2026-06-01T00:00:00.000Z";

  if (bossId === "phantom-ledger") {
    const standings = buildPublicProofStandings(
      submissions,
      state.proofUnit === "hours" ? { unit: "hours" } : undefined,
    );
    const tamperedStandings = state.bosses.faults.phantomLedger && standings[0]
      ? [{ ...standings[0], displayRange: `private-vault-note-${standings[0].targetId}` }]
      : standings;
    const baseResult = runBossPhantomLedger(tamperedStandings, submissions, nowIso);
    const findings = [...baseResult.findings];
    if (!state.shields.rawPurgeEnabled) {
      findings.push("90-Day Raw Proof Purge shield is disabled.");
    }
    const result: BossAuditResult = {
      bossId: "phantom-ledger",
      defeated: findings.length === 0,
      findings,
    };
    return invalidateAfterBossUpdate(state, { phantomLedger: result });
  }

  if (bossId === "brigader-swarm") {
    const faultRows: DecayedRatingEntry[] = state.bosses.faults.brigaderSwarm
      ? ratingRows
      : ratingRows;
    const faultConfig = state.bosses.faults.brigaderSwarm
      ? { ...config.karma, minPublicRatings: 1 }
      : config.karma;

    const baseResult = runBossBrigaderSwarm(faultRows, faultConfig);
    const findings = [...baseResult.findings];
    if (state.bosses.faults.brigaderSwarm) {
      const leakedCheck = aggregateCommunityKarma(faultRows, faultConfig);
      if (leakedCheck.entries.some((e) => e.ratingsCount < config.karma.minPublicRatings)) {
        findings.push(`Fault probe exposed low-quorum ratings publicly before reaching N >= ${config.karma.minPublicRatings}.`);
      }
    }
    if (!state.shields.verificationEnabled) {
      findings.push("Turnstile + One-Click Email Verification shield is disabled.");
    }
    if (!state.shields.bayesianEnabled) {
      findings.push("Bayesian Shrinkage Shield is disabled.");
    }
    const result: BossAuditResult = {
      bossId: "brigader-swarm",
      defeated: findings.length === 0,
      findings,
    };
    return invalidateAfterBossUpdate(state, { brigaderSwarm: result });
  }

  // Boss 3: Tower of Babel
  const proofStandings = buildPublicProofStandings(
    submissions,
    state.proofUnit === "hours" ? { unit: "hours" } : undefined,
  );
  const endpointToProbe = state.bosses.faults.towerOfBabel
    ? "https://relay.example.cn/mcp"
    : state.mcpEndpointUrl;

  const dataset: LeaderbeardDataset = {
    config,
    entities,
    proofStandings,
    ratingRows,
    endpointUrl: endpointToProbe,
  };

  let babelResult: BossTowerOfBabelResult;
  try {
    babelResult = runBossTowerOfBabel(dataset, { endpointUrl: endpointToProbe });
  } catch (err) {
    babelResult = {
      bossId: "tower-of-babel",
      defeated: false,
      findings: [err instanceof Error ? err.message : String(err)],
      checkedProtocols: [],
      checkedTools: [],
      checkedSurfaces: [],
    };
  }

  return invalidateAfterBossUpdate(state, { towerOfBabel: babelResult });
}

function invalidateAfterBossUpdate(
  state: ForgeState,
  patch: Partial<Pick<BossSuiteState, "phantomLedger" | "brigaderSwarm" | "towerOfBabel">>,
): ForgeState {
  const nextBosses: BossSuiteState = {
    ...state.bosses,
    ...patch,
  };
  const allDefeated = Boolean(
    nextBosses.phantomLedger?.defeated &&
      nextBosses.brigaderSwarm?.defeated &&
      nextBosses.towerOfBabel?.defeated,
  );
  return {
    ...state,
    visitedQuests: addVisited(state.visitedQuests, "bosses"),
    bosses: nextBosses,
    anvil: allDefeated
      ? state.anvil
      : { ...state.anvil, sealed: false, sealedAtIso: null, sealCode: null },
  };
}

export function runAllBossBattles(state: ForgeState): ForgeState {
  let next = runBossBattle(state, "phantom-ledger");
  next = runBossBattle(next, "brigader-swarm");
  next = runBossBattle(next, "tower-of-babel");
  return next;
}

export function toggleBossFault(
  state: ForgeState,
  bossKey: keyof BossFaultFlags,
): ForgeState {
  return {
    ...state,
    bosses: {
      ...state.bosses,
      faults: {
        ...state.bosses.faults,
        [bossKey]: !state.bosses.faults[bossKey],
      },
    },
  };
}

export function allBossesDefeated(state: ForgeState): boolean {
  return Boolean(
    state.bosses.phantomLedger?.defeated &&
      state.bosses.brigaderSwarm?.defeated &&
      state.bosses.towerOfBabel?.defeated,
  );
}

function computeSealCode(payload: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `SEAL-${(hash >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}

export function openAnvilSealModal(state: ForgeState): ForgeState {
  return {
    ...state,
    anvil: {
      ...state.anvil,
      modalOpen: true,
    },
  };
}

export function closeAnvilSealModal(state: ForgeState): ForgeState {
  return {
    ...state,
    anvil: {
      ...state.anvil,
      modalOpen: false,
    },
  };
}

export function approveAnvilSeal(
  state: ForgeState,
  nowIso: string = new Date().toISOString(),
): { state: ForgeState; ok: boolean; errors: string[] } {
  const audited = allBossesDefeated(state) ? state : runAllBossBattles(state);
  const config = buildLeaderboardConfigFromState(audited);
  const errors = validateForgeConfigLocally(config);
  const endpointCheck = validateEndpointCheck(audited.mcpEndpointUrl);
  if (!endpointCheck.ok) {
    errors.push(`MCP Endpoint error: ${endpointCheck.error}`);
  }
  if (!audited.bosses.phantomLedger?.defeated) {
    errors.push("Boss 1 (Phantom Ledger) must be defeated before sealing.");
  }
  if (!audited.bosses.brigaderSwarm?.defeated) {
    errors.push("Boss 2 (Brigader Swarm) must be defeated before sealing.");
  }
  if (!audited.bosses.towerOfBabel?.defeated) {
    errors.push("Boss 3 (Tower of Babel) must be defeated before sealing.");
  }

  if (errors.length > 0) {
    return { state: audited, ok: false, errors };
  }

  const sealCode = computeSealCode(JSON.stringify({ config, mcp: audited.mcpEndpointUrl }));
  return {
    ok: true,
    errors: [],
    state: {
      ...audited,
      visitedQuests: addVisited(audited.visitedQuests, "bosses"),
      anvil: {
        modalOpen: false,
        sealed: true,
        sealedAtIso: nowIso,
        sealCode,
      },
    },
  };
}

export interface ForgeExportBundle {
  readonly disclosure: string;
  readonly config: LeaderboardConfig;
  readonly mcpEndpointUrl: string;
  readonly surfaces: readonly SurfacePackage[];
  readonly synergy: { readonly multiplier: number; readonly activeCount: number; readonly label: string };
}

export function exportForgeBundle(state: ForgeState): ForgeExportBundle {
  const config = buildLeaderboardConfigFromState(state);
  const endpointCheck = validateEndpointCheck(state.mcpEndpointUrl);
  const safeEndpoint = endpointCheck.normalized ?? DEFAULT_MCP_URL;
  const surfaces = buildAllSurfaceConfigs({
    endpointUrl: safeEndpoint,
    serverName: config.slug,
    title: `${config.communityName} (${config.keeperName})`,
  });

  // Also ensure core initializes cleanly with the exported config.
  createLeaderbeardCore({
    config,
    entities: getBlueprint(state.selectedTopic).samples.map((s) => s.entity),
    endpointUrl: safeEndpoint,
  });

  return {
    disclosure: DISCLOSURE,
    config,
    mcpEndpointUrl: safeEndpoint,
    surfaces,
    synergy: getForgeSynergy(state),
  };
}

export function formatTierLabelForScore(score: number): string {
  return tierForScore(score).label;
}
