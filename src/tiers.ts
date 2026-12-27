// SPDX-License-Identifier: Apache-2.0
// Five-tier Community Karma rubric and visibility gating.

import type { RatingTier, VisibilityMode } from "./types.ts";

export const RATING_MIN = 1;
export const RATING_MAX = 5;
export const DEFAULT_PRIOR_MEAN = 3.0;
export const DEFAULT_BAYESIAN_M = 10;
export const DEFAULT_HALF_LIFE_MONTHS = 24;
export const DEFAULT_MIN_PUBLIC_RATINGS = 5;
export const DEFAULT_VISIBILITY_MODE: VisibilityMode = "full-public";

export const RATING_TIERS: readonly RatingTier[] = [
  {
    id: "peak-backer",
    label: "Titan",
    mascot: "titan",
    mascotLabel: "Titan",
    min: 4.3,
    max: 5.0,
    tone: "positive",
    publicDefault: true,
    summary: "Standout partner responsiveness, fair terms, and community follow-through.",
  },
  {
    id: "basecamp-ally",
    label: "Dwarf",
    mascot: "dwarf",
    mascotLabel: "Dwarf",
    min: 3.6,
    max: 4.29,
    tone: "positive",
    publicDefault: true,
    summary: "Reliable partner with strong communication and local ecosystem care.",
  },
  {
    id: "trail-partner",
    label: "Gnome",
    mascot: "gnome",
    mascotLabel: "Gnome",
    min: 2.8,
    max: 3.59,
    tone: "neutral",
    publicDefault: true,
    summary: "Solid standard experience with mixed responsiveness or support.",
  },
  {
    id: "rocky-path",
    label: "Gremlin",
    mascot: "gremlin",
    mascotLabel: "Gremlin",
    min: 2.0,
    max: 2.79,
    tone: "caution",
    publicDefault: true,
    summary: "Reported friction in responsiveness, terms, or alignment.",
  },
  {
    id: "greedy-goblin",
    label: "Goblin",
    mascot: "goblin",
    mascotLabel: "Goblin",
    min: 1.0,
    max: 1.99,
    tone: "caution",
    publicDefault: true,
    summary: "Persistent verified community red flags published publicly once quorum is reached.",
  },
];

/** Maps a verified score on the 1 to 5 scale to its Karma Tier. */
export function tierForScore(score: number): RatingTier {
  if (!Number.isFinite(score) || score < RATING_MIN || score > RATING_MAX) {
    throw new Error(`score must be between ${RATING_MIN} and ${RATING_MAX}`);
  }
  if (score >= 4.3) return RATING_TIERS[0]!;
  if (score >= 3.6) return RATING_TIERS[1]!;
  if (score >= 2.8) return RATING_TIERS[2]!;
  if (score >= 2.0) return RATING_TIERS[3]!;
  return RATING_TIERS[4]!;
}

/** Returns true when an entity satisfies the rating quorum and tier visibility policy. */
export function isTierPublic(
  tier: RatingTier,
  ratingsCount: number,
  minPublicRatings = DEFAULT_MIN_PUBLIC_RATINGS,
  mode: VisibilityMode = DEFAULT_VISIBILITY_MODE,
): boolean {
  if (!Number.isInteger(ratingsCount) || ratingsCount < minPublicRatings) return false;
  return mode === "full-public" || tier.tone !== "caution";
}
