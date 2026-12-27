// SPDX-License-Identifier: Apache-2.0
// Deterministic JSON/directory/config validator with --check and --self-test.

import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { isKarmaQuestKey, RATE_KARMA_ANCHOR, resolveKarmaQuestKey } from "./anchors.ts";
import type { DirectoryEntity, LeaderboardConfig } from "./types.ts";

const BANNED_AGGREGATOR_HOSTS = [
  "crunchbase.com",
  "pitchbook.com",
  "cbinsights.com",
  "tracxn.com",
  "zoominfo.com",
  "owler.com",
  "apollo.io",
  "rocketreach.co",
  "linkedin.com",
  "wikipedia.org",
];

function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/\.+$/, "");
}

function isBannedHost(host: string): boolean {
  const lower = normalizeHost(host);
  return BANNED_AGGREGATOR_HOSTS.some((banned) => lower === banned || lower.endsWith(`.${banned}`));
}

export function validateHttpsUrl(raw: string, fieldName: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${fieldName} is not a valid URL: ${raw}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`${fieldName} must use HTTPS: ${raw}`);
  }
  if (isBannedHost(parsed.hostname)) {
    throw new Error(`${fieldName} uses a banned third-party aggregator host: ${parsed.hostname}`);
  }
  return parsed;
}

export function validateConfig(config: LeaderboardConfig): void {
  if (config.schemaVersion !== 1) throw new Error("schemaVersion must be 1");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(config.slug)) throw new Error("slug must be kebab-case");
  validateHttpsUrl(config.siteUrl, "siteUrl");
  if (config.proof.rollingYears < 1 || config.proof.rollingYears > 10) {
    throw new Error("rollingYears must be between 1 and 10");
  }
  if (config.proof.rawPurgeDays < 1 || config.proof.rawPurgeDays > 365) {
    throw new Error("rawPurgeDays must be between 1 and 365");
  }
  if (config.karma.criteria.length < 5 || config.karma.criteria.length > 7) {
    throw new Error("karma.criteria must contain 5 to 7 entries");
  }
  for (const criterion of config.karma.criteria) {
    if (!Number.isFinite(criterion.weight) || criterion.weight <= 0 || criterion.weight > 1) {
      throw new Error(`karma.criteria weight must be finite in (0, 1]: ${criterion.id}`);
    }
  }
  const weightSum = config.karma.criteria.reduce((sum, c) => sum + c.weight, 0);
  if (Math.abs(weightSum - 1.0) > 1e-6) {
    throw new Error(`karma.criteria weights must sum to 1.00 (got ${weightSum.toFixed(4)})`);
  }
  if (config.karma.rateAnchor !== undefined && config.karma.rateAnchor !== RATE_KARMA_ANCHOR) {
    throw new Error(`karma.rateAnchor must be ${RATE_KARMA_ANCHOR}`);
  }
  if (config.karma.questKey !== undefined) {
    if (!isKarmaQuestKey(config.karma.questKey)) {
      throw new Error(`invalid karma.questKey: ${String(config.karma.questKey)}`);
    }
    const expectedKey = resolveKarmaQuestKey(config.topic);
    if (expectedKey !== null && config.karma.questKey !== expectedKey) {
      throw new Error(`karma.questKey for topic ${config.topic} must be ${expectedKey}`);
    }
  }
  if (config.karma.rateUrl !== undefined) {
    validateHttpsUrl(config.karma.rateUrl, "karma.rateUrl");
  }
  if (config.claiming !== undefined) {
    if (typeof config.claiming.enabled !== "boolean") {
      throw new Error("claiming.enabled must be a boolean");
    }
    if (config.claiming.claimUrl !== undefined) {
      validateHttpsUrl(config.claiming.claimUrl, "claiming.claimUrl");
    }
    if (
      config.claiming.certificationRequired !== undefined &&
      typeof config.claiming.certificationRequired !== "boolean"
    ) {
      throw new Error("claiming.certificationRequired must be a boolean");
    }
    if (
      config.claiming.allowIndividuals !== undefined &&
      typeof config.claiming.allowIndividuals !== "boolean"
    ) {
      throw new Error("claiming.allowIndividuals must be a boolean");
    }
  }
}

export interface DirectoryValidationOptions {
  readonly allowSharedHost?: boolean;
  readonly config?: Pick<LeaderboardConfig, "topic" | "claiming">;
}

export function shouldAllowSharedHost(
  config: Pick<LeaderboardConfig, "topic" | "claiming">,
): boolean {
  return config.topic === "angel-investors" || config.claiming?.allowIndividuals === true;
}

export function validateDirectoryEntities(
  entities: readonly DirectoryEntity[],
  options?: DirectoryValidationOptions,
): void {
  const allowSharedHost =
    options?.allowSharedHost ??
    (options?.config ? shouldAllowSharedHost(options.config) : false);
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();

  for (const entity of entities) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entity.id)) {
      throw new Error(`invalid entity id: ${entity.id}`);
    }
    if (seenIds.has(entity.id)) {
      throw new Error(`duplicate entity id: ${entity.id}`);
    }
    seenIds.add(entity.id);

    const url = validateHttpsUrl(entity.website, `${entity.id}.website`);
    const normalizedHost = normalizeHost(url.hostname).replace(/^www\./, "");
    const normalizedPath = url.pathname.toLowerCase().replace(/\/+$/, "") || "/";
    const dedupeKey = allowSharedHost ? `${normalizedHost}${normalizedPath}` : normalizedHost;
    if (seenKeys.has(dedupeKey)) {
      throw new Error(
        allowSharedHost
          ? `duplicate website URL across directory: ${dedupeKey}`
          : `duplicate website host across directory: ${normalizedHost}`,
      );
    }
    seenKeys.add(dedupeKey);

    if (!entity.description.trim().endsWith(".")) {
      throw new Error(`${entity.id}.description must end with a period`);
    }
    if (entity.description.includes("@") || entity.name.includes("@")) {
      throw new Error(`${entity.id} must never contain email addresses`);
    }
    if (entity.sources.length === 0) {
      throw new Error(`${entity.id}.sources must contain at least one HTTPS URL`);
    }
    for (const src of entity.sources) {
      validateHttpsUrl(src, `${entity.id}.sources`);
    }
  }
}

export function runValidatorSelfTest(): void {
  const validConfig: LeaderboardConfig = {
    schemaVersion: 1,
    slug: "sample-board",
    communityName: "Colorado Sample",
    topic: "sponsors",
    siteUrl: "https://example.org",
    keeperName: "Leaderbeard",
    proof: {
      metricName: "Past-Year Community Support",
      unit: "usd",
      rollingYears: 1,
      intakeMonth: "March",
      revealMonth: "April",
      rawPurgeDays: 90,
    },
    karma: {
      priorMean: 3.0,
      bayesianM: 10,
      halfLifeMonths: 24,
      minPublicRatings: 5,
      visibilityMode: "full-public",
      criteria: [
        { id: "c1", label: "One", weight: 0.2 },
        { id: "c2", label: "Two", weight: 0.2 },
        { id: "c3", label: "Three", weight: 0.2 },
        { id: "c4", label: "Four", weight: 0.2 },
        { id: "c5", label: "Five", weight: 0.2 },
      ],
    },
  };
  validateConfig(validConfig);

  const mentorConfig: LeaderboardConfig = {
    ...validConfig,
    slug: "mentors",
    communityName: "Colorado Mentor Leaderboard",
    topic: "mentors",
    keeperName: "Mentorus",
    proof: {
      metricName: "Past-Year Verified Time Mentored (Hours)",
      unit: "hours",
      rollingYears: 1,
      intakeMonth: "March",
      revealMonth: "April",
      rawPurgeDays: 90,
    },
  };
  validateConfig(mentorConfig);

  const badWeightConfig: LeaderboardConfig = {
    ...validConfig,
    karma: {
      ...validConfig.karma,
      criteria: [
        { id: "c1", label: "One", weight: 0.2 },
        { id: "c2", label: "Two", weight: 0.2 },
        { id: "c3", label: "Three", weight: 0.2 },
        { id: "c4", label: "Four", weight: 0.2 },
        { id: "c5", label: "Five", weight: 0.1 },
      ],
    },
  };
  assert.throws(() => validateConfig(badWeightConfig), /sum to 1\.00/);

  const validEntity: DirectoryEntity = {
    id: "front-range-labs",
    name: "Front Range Labs",
    website: "https://frontrangelabs.example",
    region: "Photon Mountain",
    sector: "Compute",
    description: "Builds clean thermal hardware in Colorado.",
    sources: ["https://frontrangelabs.example/about"],
  };
  validateDirectoryEntities([validEntity]);

  assert.throws(
    () =>
      validateDirectoryEntities([
        {
          ...validEntity,
          id: "bad-source",
          website: "https://bad.example",
          sources: ["https://www.crunchbase.com/organization/bad"],
        },
      ]),
    /banned third-party aggregator/,
  );

  assert.throws(
    () =>
      validateDirectoryEntities([
        {
          ...validEntity,
          id: "bad-trailing-dot",
          website: "https://bad2.example",
          sources: ["https://crunchbase.com./organization/bad"],
        },
      ]),
    /banned third-party aggregator/,
  );

  assert.throws(
    () =>
      validateDirectoryEntities([
        validEntity,
        {
          ...validEntity,
          id: "dup-host",
          website: "https://www.frontrangelabs.example.",
        },
      ]),
    /duplicate website host/,
  );

  // Shared host + different pathname passes when allowSharedHost is enabled.
  const angelA: DirectoryEntity = {
    ...validEntity,
    id: "angel-alice",
    name: "Alice Example",
    website: "https://angels.example/profiles/alice",
    sources: ["https://angels.example/profiles/alice"],
  };
  const angelB: DirectoryEntity = {
    ...validEntity,
    id: "angel-bob",
    name: "Bob Example",
    website: "https://www.angels.example/profiles/bob",
    sources: ["https://angels.example/profiles/bob"],
  };
  validateDirectoryEntities([angelA, angelB], { allowSharedHost: true });
  assert.throws(
    () => validateDirectoryEntities([angelA, angelB]),
    /duplicate website host/,
  );
  assert.throws(
    () =>
      validateDirectoryEntities(
        [
          angelA,
          {
            ...angelB,
            id: "angel-alice-dup",
            website: "https://www.angels.example/profiles/alice/",
          },
        ],
        { allowSharedHost: true },
      ),
    /duplicate website URL/,
  );
  assert.throws(
    () =>
      validateDirectoryEntities(
        [
          {
            ...angelA,
            id: "angel-banned",
            website: "https://www.linkedin.com/in/alice-example",
            sources: ["https://www.linkedin.com/in/alice-example"],
          },
        ],
        { allowSharedHost: true },
      ),
    /banned third-party aggregator/,
  );

  const angelConfig: LeaderboardConfig = {
    ...validConfig,
    slug: "angel-investors",
    communityName: "Colorado Angel Investors Leaderboard",
    topic: "angel-investors",
    keeperName: "Leaderbeard",
    coreRegisterOnly: true,
    claiming: {
      enabled: true,
      claimUrl: "https://coloradostartups.org/account/#claims",
      certificationRequired: true,
      allowIndividuals: true,
    },
    karma: {
      ...validConfig.karma,
      rateAnchor: "#rate-karma",
      questKey: "karma-angel-investors",
      rateUrl: "https://coloradostartups.org/angel-investors/rate/#rate-karma",
      verifiedSessionFastPath: true,
    },
  };
  validateConfig(angelConfig);
  assert.equal(shouldAllowSharedHost(angelConfig), true);
  assert.equal(shouldAllowSharedHost(validConfig), false);
  assert.equal(
    shouldAllowSharedHost({
      topic: "custom",
      claiming: { enabled: true, allowIndividuals: true },
    }),
    true,
  );
  validateDirectoryEntities([angelA, angelB], { config: angelConfig });

  validateConfig({
    ...mentorConfig,
    karma: {
      ...mentorConfig.karma,
      rateAnchor: "#rate-karma",
      questKey: "karma-mentors",
      rateUrl: "https://coloradostartups.org/mentors/rate/#rate-karma",
      verifiedSessionFastPath: true,
    },
  });
  assert.throws(
    () =>
      validateConfig({
        ...mentorConfig,
        karma: { ...mentorConfig.karma, rateAnchor: "#wrong" as "#rate-karma" },
      }),
    /karma\.rateAnchor must be #rate-karma/,
  );
  assert.throws(
    () =>
      validateConfig({
        ...mentorConfig,
        karma: { ...mentorConfig.karma, questKey: "karma-startups" },
      }),
    /must be karma-mentors/,
  );

  validateConfig({
    ...validConfig,
    slug: "economic-development",
    communityName: "Colorado Economic Development & SBDC Leaderboard",
    topic: "economic-development",
    keeperName: "Leaderbeard",
    coreRegisterOnly: true,
    claiming: {
      enabled: true,
      claimUrl: "https://coloradostartups.org/account/#claims",
      certificationRequired: true,
      allowIndividuals: false,
    },
    karma: {
      ...validConfig.karma,
      rateAnchor: "#rate-karma",
      questKey: "karma-economic-development",
      rateUrl: "https://coloradostartups.org/economic-development/rate/#rate-karma",
      verifiedSessionFastPath: true,
    },
  });
  assert.throws(
    () =>
      validateConfig({
        ...validConfig,
        claiming: { enabled: true, claimUrl: "http://insecure.example/claim" },
      }),
    /must use HTTPS/,
  );

  console.log("validator.ts --self-test passed (17 assertions).");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = new Set(process.argv.slice(2));
  if (args.has("--self-test")) {
    runValidatorSelfTest();
  }
}
