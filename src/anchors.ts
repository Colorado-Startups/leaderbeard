// SPDX-License-Identifier: Apache-2.0
// Canonical #rate-karma anchor and first-rating quest completion hook contract.

import type { KarmaQuestKey, MemberQuestId, TopicKind } from "./types.ts";

export const RATE_KARMA_ANCHOR_ID = "rate-karma" as const;
export const RATE_KARMA_ANCHOR = "#rate-karma" as const;

export const KARMA_QUEST_KEY_BY_TOPIC: Readonly<Partial<Record<TopicKind, KarmaQuestKey>>> = {
  startups: "karma-startups",
  investors: "karma-investors",
  "angel-investors": "karma-angel-investors",
  sponsors: "karma-sponsors",
  mentors: "karma-mentors",
  contributors: "karma-contributors",
  "economic-development": "karma-economic-development",
};

export const MEMBER_QUEST_ID_BY_KEY: Readonly<Record<KarmaQuestKey, MemberQuestId>> = {
  "karma-startups": "karma_startups",
  "karma-investors": "karma_investors",
  "karma-angel-investors": "karma_angel_investors",
  "karma-sponsors": "karma_sponsors",
  "karma-mentors": "karma_mentors",
  "karma-contributors": "karma_contributors",
  "karma-economic-development": "karma_economic_development",
};

const VALID_QUEST_KEYS: ReadonlySet<string> = new Set(Object.keys(MEMBER_QUEST_ID_BY_KEY));

export interface KarmaHookMeta {
  readonly rateAnchor: typeof RATE_KARMA_ANCHOR;
  readonly questKey: KarmaQuestKey | null;
  readonly memberQuestId: MemberQuestId | null;
  readonly verifiedSessionFastPath: boolean;
}

export function isKarmaQuestKey(value: unknown): value is KarmaQuestKey {
  return typeof value === "string" && VALID_QUEST_KEYS.has(value);
}

export function resolveKarmaQuestKey(topic: TopicKind): KarmaQuestKey | null {
  return KARMA_QUEST_KEY_BY_TOPIC[topic] ?? null;
}

export function toMemberQuestId(questKey: KarmaQuestKey): MemberQuestId {
  return MEMBER_QUEST_ID_BY_KEY[questKey];
}

export function buildKarmaHookMeta(
  topic: TopicKind,
  verifiedSessionFastPath = true,
): KarmaHookMeta {
  const questKey = resolveKarmaQuestKey(topic);
  return {
    rateAnchor: RATE_KARMA_ANCHOR,
    questKey,
    memberQuestId: questKey ? toMemberQuestId(questKey) : null,
    verifiedSessionFastPath,
  };
}
