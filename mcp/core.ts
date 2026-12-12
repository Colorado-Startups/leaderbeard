// SPDX-License-Identifier: Apache-2.0
// Pure dual-spec MCP core (2026-07-28 server/discover + 2025-06-18 initialize), RFC 9728 helper,
// 6 read-only leaderboard tools, and Boss 3 Tower of Babel probe verifier.
// Zero Node builtins or import.meta.url so Cloudflare Workers and Node stdio share one module.

import { aggregateCommunityKarma, classifyQuadrant, computeSynergyMultiplier } from "../src/scoring.ts";
import {
  DEFAULT_BAYESIAN_M,
  DEFAULT_HALF_LIFE_MONTHS,
  DEFAULT_MIN_PUBLIC_RATINGS,
  DEFAULT_PRIOR_MEAN,
  DEFAULT_VISIBILITY_MODE,
  RATING_TIERS,
} from "../src/tiers.ts";
import type {
  DecayedRatingEntry,
  DirectoryEntity,
  LeaderboardConfig,
  PublicKarmaAggregate,
  PublicProofStanding,
  QuadrantId,
} from "../src/types.ts";
import {
  AI_SURFACE_IDS,
  DEFAULT_MCP_URL,
  buildAllSurfaceConfigs,
  buildSurfaceConfig,
  isBlockedPrcHost,
  validateSafeMcpEndpoint,
  type AiSurfaceId,
} from "./surfaces.ts";

export const DISCLOSURE =
  "Leaderbeard is an AI agent and open-source leaderboard engine run by Colorado Startups." as const;

export const REGISTRY_NAMESPACE = "io.github.Colorado-Startups/leaderbeard" as const;

export const SUPPORTED_PROTOCOL_VERSIONS = ["2026-07-28", "2025-06-18"] as const;
export const COMPATIBLE_PROTOCOL_VERSIONS = [
  ...SUPPORTED_PROTOCOL_VERSIONS,
  "2025-11-25",
  "2025-03-26",
  "2024-11-05",
] as const;
export type ProtocolVersion = (typeof COMPATIBLE_PROTOCOL_VERSIONS)[number];

export const TOOL_NAMES = [
  "search_directory",
  "proof_leaderboard",
  "karma_leaderboard",
  "entity_profile",
  "quadrant_summary",
  "export_blueprint",
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

export interface ToolSchema {
  readonly type: "object";
  readonly additionalProperties: false;
  readonly properties: Readonly<Record<string, unknown>>;
  readonly required?: readonly string[];
}

export interface ToolDefinition {
  readonly name: ToolName;
  readonly description: string;
  readonly annotations: {
    readonly title: string;
    readonly readOnlyHint: true;
    readonly destructiveHint: false;
    readonly idempotentHint: true;
    readonly openWorldHint: false;
  };
  readonly inputSchema: ToolSchema;
}

export interface JsonRpcRequest {
  readonly jsonrpc?: unknown;
  readonly id?: unknown;
  readonly method?: unknown;
  readonly params?: unknown;
  readonly _meta?: unknown;
}

export interface JsonRpcResponse {
  readonly jsonrpc: "2.0";
  readonly id: unknown;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
}

export interface RequestContext {
  readonly protocolVersion?: string | null;
}

export interface RequestProtocolMetadata {
  readonly requestedVersion: string | null;
  readonly resolvedVersion: ProtocolVersion;
  readonly supported: boolean;
  readonly source: "header" | "params" | "meta" | "default";
}

export interface ProtectedResourceOptions {
  readonly resourceUrl?: string;
  readonly authorizationServers?: readonly string[];
  readonly scopesSupported?: readonly string[];
  readonly documentationUrl?: string;
}

export interface ProtectedResourceMetadata {
  readonly resource: string;
  readonly authorization_servers: readonly string[];
  readonly scopes_supported: readonly string[];
  readonly bearer_methods_supported: readonly ["header"];
  readonly resource_name: string;
  readonly resource_documentation: string;
}

export interface LeaderbeardDataset {
  readonly config: LeaderboardConfig;
  readonly entities: readonly DirectoryEntity[];
  readonly proofStandings?: readonly PublicProofStanding[];
  readonly ratingRows?: readonly DecayedRatingEntry[];
  readonly endpointUrl?: string;
}

export interface BossTowerOfBabelResult {
  readonly bossId: "tower-of-babel";
  readonly defeated: boolean;
  readonly findings: string[];
  readonly checkedProtocols: readonly string[];
  readonly checkedTools: readonly string[];
  readonly checkedSurfaces: readonly string[];
}

export interface TowerOfBabelProbeOverrides {
  readonly endpointUrl?: string;
  readonly handlePayload?: (payload: unknown, context?: RequestContext) => unknown;
  readonly protectedResourceMetadata?: ProtectedResourceMetadata;
  readonly testBlockedCnHost?: string;
}

export const SERVER_INFO = {
  name: "leaderbeard",
  title: "Leaderbeard by Colorado Startups",
  version: "1.0.0",
  description: DISCLOSURE,
} as const;

const TOOL_SPECS: Record<
  ToolName,
  {
    readonly title: string;
    readonly summary: string;
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required?: readonly string[];
  }
> = {
  search_directory: {
    title: "Search Directory",
    summary: "Filter verified alphabetical directory entries by query, region, or sector.",
    properties: {
      query: { type: "string", description: "Case-insensitive text filter across name, sector, region, and summary." },
      region: { type: "string", description: "Optional Colorado Startups region filter." },
      sector: { type: "string", description: "Optional industry sector filter." },
      limit: { type: "integer", minimum: 1, maximum: 100, description: "Maximum number of entries to return (1-100)." },
    },
  },
  proof_leaderboard: {
    title: "Proof ($) Leaderboard",
    summary: "Query annual 3-year verified Proof ($) range standings with zero private dollar amounts.",
    properties: {
      cycleYear: { type: "integer", minimum: 2020, maximum: 2100, description: "Optional Proof cycle year filter." },
      region: { type: "string", description: "Optional region filter." },
      limit: { type: "integer", minimum: 1, maximum: 100, description: "Maximum number of standings to return (1-100)." },
    },
  },
  karma_leaderboard: {
    title: "Community Karma Leaderboard",
    summary: "Query Bayesian and 24-month decayed Community Karma standings honoring top-public quorum gating.",
    properties: {
      tier: {
        type: "string",
        enum: RATING_TIERS.map((t) => t.id),
        description: "Optional Karma tier identifier.",
      },
      region: { type: "string", description: "Optional region filter." },
      limit: { type: "integer", minimum: 1, maximum: 100, description: "Maximum number of entries to return (1-100)." },
    },
  },
  entity_profile: {
    title: "Entity Profile",
    summary: "Fetch a first-party profile, Proof range standing, Karma quorum status, and 2D quadrant placement.",
    properties: {
      id: { type: "string", description: "Kebab-case entity identifier." },
    },
    required: ["id"],
  },
  quadrant_summary: {
    title: "Quadrant Summary",
    summary: "Aggregate entity counts across the four 2D Proof x Community Karma quadrants.",
    properties: {
      region: { type: "string", description: "Optional region filter." },
    },
  },
  export_blueprint: {
    title: "Export AI Surface Blueprint",
    summary: "Export sanitized community config and per-client configs for 13+ AI Desktops.",
    properties: {
      surface: {
        type: "string",
        enum: [...AI_SURFACE_IDS],
        description: "Optional single AI Desktop surface identifier.",
      },
      endpointUrl: {
        type: "string",
        description: "Optional HTTPS MCP endpoint URL (blocks .cn and PRC-hosted domains).",
      },
    },
  },
};

export const TOOLS: readonly ToolDefinition[] = TOOL_NAMES.map((name) => ({
  name,
  description: `${DISCLOSURE} ${TOOL_SPECS[name].summary}`,
  annotations: {
    title: TOOL_SPECS[name].title,
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: TOOL_SPECS[name].properties,
    ...(TOOL_SPECS[name].required ? { required: TOOL_SPECS[name].required } : {}),
  },
}));

export const DEFAULT_LEADERBEARD_DATASET: LeaderbeardDataset = {
  endpointUrl: DEFAULT_MCP_URL,
  config: {
    schemaVersion: 1,
    slug: "colorado-startups-showcase",
    communityName: "Colorado Startups Showcase",
    topic: "startups",
    siteUrl: "https://coloradostartups.org",
    keeperName: "Leaderbeard",
    proof: {
      metricName: "3-Year Verified Revenue & Funding Growth",
      unit: "usd_and_pct",
      rollingYears: 3,
      intakeMonth: "March",
      revealMonth: "April",
      rawPurgeDays: 90,
    },
    karma: {
      priorMean: DEFAULT_PRIOR_MEAN,
      bayesianM: DEFAULT_BAYESIAN_M,
      halfLifeMonths: DEFAULT_HALF_LIFE_MONTHS,
      minPublicRatings: DEFAULT_MIN_PUBLIC_RATINGS,
      visibilityMode: DEFAULT_VISIBILITY_MODE,
      criteria: [
        { id: "product_innovation", label: "Product Innovation & Craft", weight: 0.2 },
        { id: "customer_traction", label: "Customer Love & Traction", weight: 0.2 },
        { id: "founder_grit", label: "Founder Grit & Leadership", weight: 0.15 },
        { id: "colorado_impact", label: "Colorado Community Impact", weight: 0.15 },
        { id: "team_culture", label: "Team Culture & Workplace", weight: 0.1 },
        { id: "market_ambition", label: "Category & Market Ambition", weight: 0.1 },
        { id: "momentum", label: "Momentum & Velocity", weight: 0.1 },
      ],
    },
  },
  entities: [
    {
      id: "alpenglow-compute",
      name: "Alpenglow Compute",
      website: "https://alpenglowcompute.example",
      region: "photon-mountain",
      sector: "Climate Compute",
      description: "Builds modular thermal recovery compute clusters in Colorado.",
      sources: ["https://alpenglowcompute.example/about"],
    },
    {
      id: "aspen-bio-systems",
      name: "Aspen Bio Systems",
      website: "https://aspenbiosystems.example",
      region: "genome-basin",
      sector: "Biotech",
      description: "Develops rapid cell-free diagnostic kits in Colorado.",
      sources: ["https://aspenbiosystems.example/company"],
    },
    {
      id: "front-range-robotics",
      name: "Front Range Robotics",
      website: "https://frontrangerobotics.example",
      region: "space-peak",
      sector: "Aerospace Robotics",
      description: "Produces autonomous inspection rovers for aerospace facilities in Colorado.",
      sources: ["https://frontrangerobotics.example/overview"],
    },
    {
      id: "mesa-grid-storage",
      name: "Mesa Grid Storage",
      website: "https://mesagridstorage.example",
      region: "therma-mesa",
      sector: "Clean Energy",
      description: "Designs long-duration iron-flow grid batteries in Colorado.",
      sources: ["https://mesagridstorage.example/press"],
    },
    {
      id: "silverton-open-data",
      name: "Silverton Open Data",
      website: "https://silvertonopendata.example",
      region: "fusion-canyon",
      sector: "Open Infrastructure",
      description: "Publishes civic hydrology and snowpack telemetry datasets in Colorado.",
      sources: ["https://silvertonopendata.example/mission"],
    },
  ],
  proofStandings: [
    {
      targetId: "alpenglow-compute",
      cycleYear: 2026,
      displayRange: "$1M to $10M",
      growthPct: 245,
      proofPercentile: 100,
      verified: true,
    },
    {
      targetId: "front-range-robotics",
      cycleYear: 2026,
      displayRange: "$200K to $1M",
      growthPct: 165,
      proofPercentile: 67,
      verified: true,
    },
    {
      targetId: "mesa-grid-storage",
      cycleYear: 2026,
      displayRange: "$10K to $200K",
      growthPct: 90,
      proofPercentile: 33,
      verified: true,
    },
  ],
  ratingRows: [
    ...Array.from({ length: 6 }, () => ({
      targetId: "alpenglow-compute",
      score: 4.8,
      monthsAgo: 1,
      updatedAt: "2026-12-01T00:00:00Z",
      criteria: {
        product_innovation: 5,
        customer_traction: 5,
        founder_grit: 5,
        colorado_impact: 5,
        team_culture: 4,
        market_ambition: 5,
        momentum: 5,
      },
    })),
    ...Array.from({ length: 6 }, () => ({
      targetId: "aspen-bio-systems",
      score: 4.6,
      monthsAgo: 2,
      updatedAt: "2026-11-20T00:00:00Z",
      criteria: {
        product_innovation: 5,
        customer_traction: 4,
        founder_grit: 5,
        colorado_impact: 5,
        team_culture: 4,
        market_ambition: 5,
        momentum: 4,
      },
    })),
    ...Array.from({ length: 3 }, () => ({
      targetId: "front-range-robotics",
      score: 4.7,
      monthsAgo: 1,
      updatedAt: "2026-12-02T00:00:00Z",
      criteria: {
        product_innovation: 5,
        customer_traction: 5,
        founder_grit: 4,
        colorado_impact: 5,
        team_culture: 4,
        market_ambition: 5,
        momentum: 5,
      },
    })),
    ...Array.from({ length: 8 }, () => ({
      targetId: "silverton-open-data",
      score: 1.4,
      monthsAgo: 1,
      updatedAt: "2026-12-01T00:00:00Z",
      criteria: {
        product_innovation: 1,
        customer_traction: 1,
        founder_grit: 2,
        colorado_impact: 2,
        team_culture: 1,
        market_ambition: 1,
        momentum: 1,
      },
    })),
  ],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isProtocolVersion(value: unknown): value is ProtocolVersion {
  return typeof value === "string" && (COMPATIBLE_PROTOCOL_VERSIONS as readonly string[]).includes(value);
}

function isToolName(value: unknown): value is ToolName {
  return typeof value === "string" && (TOOL_NAMES as readonly string[]).includes(value);
}

function norm(value: unknown): string {
  return String(value ?? "").toLowerCase().trim();
}

function matches(value: unknown, term: string | undefined): boolean {
  return !term || norm(value).includes(norm(term));
}

function parseLimit(rawLimit: unknown, fallback = 50): number {
  if (rawLimit === undefined) return fallback;
  if (typeof rawLimit !== "number" || !Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
    throw new Error("limit must be an integer between 1 and 100");
  }
  return rawLimit;
}

function assertOptionalString(raw: unknown, fieldName: string): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") {
    throw new Error(`${fieldName} must be a string`);
  }
  return raw.trim();
}

export function negotiateProtocolVersion(requested?: unknown): ProtocolVersion {
  return isProtocolVersion(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0];
}

/** Extracts MCP 2026-07-28 per-request version metadata from HTTP header, params, or _meta. */
export function extractRequestProtocolMetadata(
  raw: unknown,
  headerVersion?: string | null,
): RequestProtocolMetadata {
  const trimmedHeader = typeof headerVersion === "string" ? headerVersion.trim() : "";
  if (trimmedHeader) {
    return {
      requestedVersion: trimmedHeader,
      resolvedVersion: negotiateProtocolVersion(trimmedHeader),
      supported: isProtocolVersion(trimmedHeader),
      source: "header",
    };
  }

  if (isRecord(raw)) {
    const params = isRecord(raw.params) ? raw.params : undefined;
    const paramsMeta = params && isRecord(params._meta) ? params._meta : undefined;
    const topMeta = isRecord(raw._meta) ? raw._meta : undefined;

    if (typeof paramsMeta?.protocolVersion === "string") {
      const requested = paramsMeta.protocolVersion.trim();
      return {
        requestedVersion: requested,
        resolvedVersion: negotiateProtocolVersion(requested),
        supported: isProtocolVersion(requested),
        source: "meta",
      };
    }
    if (typeof topMeta?.protocolVersion === "string") {
      const requested = topMeta.protocolVersion.trim();
      return {
        requestedVersion: requested,
        resolvedVersion: negotiateProtocolVersion(requested),
        supported: isProtocolVersion(requested),
        source: "meta",
      };
    }
    if (typeof params?.protocolVersion === "string") {
      const requested = params.protocolVersion.trim();
      return {
        requestedVersion: requested,
        resolvedVersion: negotiateProtocolVersion(requested),
        supported: isProtocolVersion(requested),
        source: "params",
      };
    }
  }

  return {
    requestedVersion: null,
    resolvedVersion: SUPPORTED_PROTOCOL_VERSIONS[0],
    supported: true,
    source: "default",
  };
}

export function buildProtocolResponseHeaders(protocolVersion: ProtocolVersion): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "MCP-Protocol-Version": protocolVersion,
    "X-Leaderbeard-Disclosure": DISCLOSURE,
  };
}

/** Builds RFC 9728 OAuth 2.0 Protected Resource Metadata for public or bearer-protected /mcp endpoints. */
export function buildProtectedResourceMetadata(
  options: ProtectedResourceOptions = {},
): ProtectedResourceMetadata {
  const resource = options.resourceUrl ?? DEFAULT_MCP_URL;
  validateSafeMcpEndpoint(resource);

  const authServers = options.authorizationServers ?? ["https://coloradostartups.org"];
  for (const serverUrl of authServers) {
    validateSafeMcpEndpoint(serverUrl);
  }

  const documentationUrl = options.documentationUrl ?? "https://github.com/Colorado-Startups/leaderbeard";
  validateSafeMcpEndpoint(documentationUrl);

  const scopesSupported = options.scopesSupported ?? ["mcp:read"];

  return {
    resource,
    authorization_servers: [...authServers],
    scopes_supported: [...scopesSupported],
    bearer_methods_supported: ["header"],
    resource_name: SERVER_INFO.title,
    resource_documentation: documentationUrl,
  };
}

/** Builds an RFC 9728 WWW-Authenticate challenge header pointing to /.well-known/oauth-protected-resource. */
export function buildWwwAuthenticateHeader(resourceMetadataUrl: string, scope = "mcp:read"): string {
  validateSafeMcpEndpoint(resourceMetadataUrl);
  const safeScope = scope.replace(/["\\\r\n]/g, "");
  return `Bearer resource_metadata="${resourceMetadataUrl}", scope="${safeScope}"`;
}

function sanitizeConfig(config: LeaderboardConfig): LeaderboardConfig {
  return {
    schemaVersion: config.schemaVersion,
    slug: config.slug,
    communityName: config.communityName,
    topic: config.topic,
    siteUrl: config.siteUrl,
    keeperName: config.keeperName,
    ...(config.coreRegisterOnly !== undefined ? { coreRegisterOnly: config.coreRegisterOnly } : {}),
    proof: { ...config.proof },
    karma: {
      priorMean: config.karma.priorMean,
      bayesianM: config.karma.bayesianM,
      halfLifeMonths: config.karma.halfLifeMonths,
      minPublicRatings: config.karma.minPublicRatings,
      visibilityMode: config.karma.visibilityMode,
      criteria: config.karma.criteria.map((c) => ({ ...c })),
    },
  };
}

export function createLeaderbeardCore(dataset: LeaderbeardDataset = DEFAULT_LEADERBEARD_DATASET): {
  runTool: (name: unknown, rawArgs: unknown) => Record<string, unknown>;
  handleMessage: (message: unknown, context?: RequestContext) => JsonRpcResponse | null;
  handlePayload: (payload: unknown, context?: RequestContext) => JsonRpcResponse | JsonRpcResponse[] | null;
} {
  const endpointUrl = validateSafeMcpEndpoint(dataset.endpointUrl ?? DEFAULT_MCP_URL).href;

  const config = sanitizeConfig(dataset.config);
  const weightSum = config.karma.criteria.reduce((sum, c) => sum + c.weight, 0);
  if (Math.abs(weightSum - 1.0) > 1e-6) {
    throw new Error(`karma.criteria weights must sum to 1.00 (got ${weightSum.toFixed(4)})`);
  }

  const sortedEntities = [...dataset.entities].sort((a, b) => a.name.localeCompare(b.name, "en"));
  const entityById = new Map<string, DirectoryEntity>(sortedEntities.map((e) => [e.id, e]));
  const allowedIds = new Set<string>(sortedEntities.map((e) => e.id));

  const verifiedStandings: readonly PublicProofStanding[] = (dataset.proofStandings ?? [])
    .filter((s) => s.verified && allowedIds.has(s.targetId))
    .map((s) => ({
      targetId: s.targetId,
      cycleYear: s.cycleYear,
      displayRange: s.displayRange,
      growthPct: s.growthPct,
      proofPercentile: s.proofPercentile,
      verified: true,
    }))
    .sort((a, b) => b.proofPercentile - a.proofPercentile || a.targetId.localeCompare(b.targetId, "en"));

  const karmaResult = aggregateCommunityKarma(dataset.ratingRows ?? [], config.karma, allowedIds);
  const publicKarmaById = new Map<string, PublicKarmaAggregate>(
    karmaResult.entries.map((entry) => [entry.targetId, entry]),
  );
  const collectingIds = new Set<string>(karmaResult.collectingTargetIds);
  const gatedIds = new Set<string>(karmaResult.gatedTargetIds);
  const proofById = new Map<string, PublicProofStanding>();
  for (const standing of verifiedStandings) {
    const existing = proofById.get(standing.targetId);
    if (
      !existing ||
      standing.cycleYear > existing.cycleYear ||
      (standing.cycleYear === existing.cycleYear && standing.proofPercentile > existing.proofPercentile)
    ) {
      proofById.set(standing.targetId, standing);
    }
  }

  function runTool(name: unknown, rawArgs: unknown): Record<string, unknown> {
    if (!isToolName(name)) {
      throw new Error(`Unknown tool: ${String(name)}`);
    }
    if (!isRecord(rawArgs)) {
      throw new Error("Arguments must be an object");
    }

    const allowedProps = TOOL_SPECS[name].properties;
    for (const key of Object.keys(rawArgs)) {
      if (!Object.hasOwn(allowedProps, key)) {
        throw new Error(`Unknown argument: ${key}`);
      }
    }

    if (name === "search_directory") {
      const query = assertOptionalString(rawArgs.query, "query");
      const region = assertOptionalString(rawArgs.region, "region");
      const sector = assertOptionalString(rawArgs.sector, "sector");
      const limit = parseLimit(rawArgs.limit, 50);

      const matched = sortedEntities.filter(
        (entity) =>
          (!query ||
            [entity.name, entity.description, entity.sector, entity.region].some((val) => matches(val, query))) &&
          (!region || norm(entity.region) === norm(region)) &&
          (!sector || matches(entity.sector, sector)),
      );

      return {
        disclosure: DISCLOSURE,
        order: "alphabetical",
        totalDirectoryCount: sortedEntities.length,
        count: matched.length,
        entities: matched.slice(0, limit),
      };
    }

    if (name === "proof_leaderboard") {
      if (
        rawArgs.cycleYear !== undefined &&
        (typeof rawArgs.cycleYear !== "number" || !Number.isInteger(rawArgs.cycleYear))
      ) {
        throw new Error("cycleYear must be an integer");
      }
      const cycleYear = rawArgs.cycleYear as number | undefined;
      const region = assertOptionalString(rawArgs.region, "region");
      const limit = parseLimit(rawArgs.limit, 50);

      const filtered = verifiedStandings
        .filter((s) => {
          if (cycleYear !== undefined && s.cycleYear !== cycleYear) return false;
          if (region) {
            const entity = entityById.get(s.targetId);
            if (!entity || norm(entity.region) !== norm(region)) return false;
          }
          return true;
        })
        .slice(0, limit)
        .map((s) => {
          const entity = entityById.get(s.targetId);
          return {
            targetId: s.targetId,
            name: entity?.name ?? s.targetId,
            region: entity?.region ?? "unknown",
            sector: entity?.sector ?? "unknown",
            cycleYear: s.cycleYear,
            displayRange: s.displayRange,
            growthPct: s.growthPct,
            proofPercentile: s.proofPercentile,
            verified: true,
          };
        });

      return {
        disclosure: DISCLOSURE,
        metricName: config.proof.metricName,
        unit: config.proof.unit,
        rollingYears: config.proof.rollingYears,
        intakeMonth: config.proof.intakeMonth,
        revealMonth: config.proof.revealMonth,
        count: filtered.length,
        standings: filtered,
      };
    }

    if (name === "karma_leaderboard") {
      const tier = assertOptionalString(rawArgs.tier, "tier");
      if (tier && !RATING_TIERS.some((t) => t.id === tier)) {
        throw new Error(`tier must be one of: ${RATING_TIERS.map((t) => t.id).join(", ")}`);
      }
      const region = assertOptionalString(rawArgs.region, "region");
      const limit = parseLimit(rawArgs.limit, 50);

      const filtered = karmaResult.entries
        .filter((entry) => {
          if (tier && entry.tier.id !== tier) return false;
          if (region) {
            const entity = entityById.get(entry.targetId);
            if (!entity || norm(entity.region) !== norm(region)) return false;
          }
          return true;
        })
        .slice(0, limit)
        .map((entry) => {
          const entity = entityById.get(entry.targetId);
          return {
            ...entry,
            name: entity?.name ?? entry.targetId,
            region: entity?.region ?? "unknown",
          };
        });

      return {
        disclosure: DISCLOSURE,
        visibilityMode: config.karma.visibilityMode,
        quorumRequired: config.karma.minPublicRatings,
        priorMean: config.karma.priorMean,
        bayesianM: config.karma.bayesianM,
        halfLifeMonths: config.karma.halfLifeMonths,
        collectingCount: karmaResult.collectingTargetIds.length,
        gatedCount: karmaResult.gatedTargetIds.length,
        count: filtered.length,
        entries: filtered,
      };
    }

    if (name === "entity_profile") {
      const id = assertOptionalString(rawArgs.id, "id");
      if (!id) {
        throw new Error("id is required");
      }
      const entity = entityById.get(id) ?? null;
      if (!entity) {
        return {
          disclosure: DISCLOSURE,
          found: false,
          entity: null,
        };
      }

      const proofStanding = proofById.get(entity.id) ?? null;
      const publicKarma = publicKarmaById.get(entity.id) ?? null;
      const karmaStatus = publicKarma
        ? { status: "public" as const, aggregate: publicKarma }
        : gatedIds.has(entity.id)
          ? { status: "gated" as const, note: "Caution tier gated to verified community members." }
          : collectingIds.has(entity.id)
            ? { status: "collecting" as const, quorumRequired: config.karma.minPublicRatings }
            : { status: "unrated" as const, quorumRequired: config.karma.minPublicRatings };

      return {
        disclosure: DISCLOSURE,
        found: true,
        entity,
        proofStanding,
        karmaStatus,
        quadrant: classifyQuadrant(proofStanding?.proofPercentile ?? null, publicKarma?.bayesianScore ?? null),
      };
    }

    if (name === "quadrant_summary") {
      const region = assertOptionalString(rawArgs.region, "region");
      const scopedEntities = sortedEntities.filter((e) => !region || norm(e.region) === norm(region));

      const buckets: Record<QuadrantId, string[]> = {
        "community-champions": [],
        "beloved-emerging": [],
        "high-proof-building-karma": [],
        "directory-only": [],
      };

      for (const entity of scopedEntities) {
        const proof = proofById.get(entity.id);
        const karma = publicKarmaById.get(entity.id);
        const quadrant = classifyQuadrant(proof?.proofPercentile ?? null, karma?.bayesianScore ?? null);
        buckets[quadrant].push(entity.id);
      }

      const synergy = computeSynergyMultiplier({
        criteriaWeightsSumOk: true,
        bayesianEnabled: config.karma.bayesianM > 0,
        recencyDecayEnabled: config.karma.halfLifeMonths > 0,
        verificationEnabled: true,
        rawPurgeEnabled: config.proof.rawPurgeDays > 0,
        topPublicEnabled: config.karma.visibilityMode === "top-public",
      });

      return {
        disclosure: DISCLOSURE,
        totalEntities: scopedEntities.length,
        quadrants: {
          "community-champions": {
            count: buckets["community-champions"].length,
            entityIds: buckets["community-champions"],
          },
          "beloved-emerging": {
            count: buckets["beloved-emerging"].length,
            entityIds: buckets["beloved-emerging"],
          },
          "high-proof-building-karma": {
            count: buckets["high-proof-building-karma"].length,
            entityIds: buckets["high-proof-building-karma"],
          },
          "directory-only": {
            count: buckets["directory-only"].length,
            entityIds: buckets["directory-only"],
          },
        },
        synergy,
      };
    }

    // export_blueprint
    const surface = assertOptionalString(rawArgs.surface, "surface");
    const targetEndpoint = validateSafeMcpEndpoint(
      assertOptionalString(rawArgs.endpointUrl, "endpointUrl") ?? endpointUrl,
    ).href;

    if (surface && !(AI_SURFACE_IDS as readonly string[]).includes(surface)) {
      throw new Error(`surface must be one of: ${AI_SURFACE_IDS.join(", ")}`);
    }

    const surfaces = surface
      ? [buildSurfaceConfig(surface as AiSurfaceId, { endpointUrl: targetEndpoint })]
      : buildAllSurfaceConfigs({ endpointUrl: targetEndpoint });

    return {
      disclosure: DISCLOSURE,
      registryNamespace: REGISTRY_NAMESPACE,
      protocols: [...SUPPORTED_PROTOCOL_VERSIONS],
      endpointUrl: targetEndpoint,
      config,
      surfacesCount: surfaces.length,
      surfaces,
    };
  }

  function handleMessage(raw: unknown, context: RequestContext = {}): JsonRpcResponse | null {
    if (!isRecord(raw) || raw.jsonrpc !== "2.0" || typeof raw.method !== "string") {
      const id = isRecord(raw) && raw.id !== undefined ? raw.id : null;
      return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } };
    }

    // JSON-RPC notifications have no id and produce no reply.
    if (raw.id === undefined) {
      return null;
    }

    const id = raw.id;
    const params = isRecord(raw.params) ? raw.params : undefined;
    const protoMeta = extractRequestProtocolMetadata(raw, context.protocolVersion);

    if (protoMeta.source === "header" && !protoMeta.supported) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32602,
          message: `Unsupported MCP-Protocol-Version: ${protoMeta.requestedVersion}`,
        },
      };
    }

    const responseMeta = {
      protocolVersion: protoMeta.resolvedVersion,
      supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
      versionSource: protoMeta.source,
    };

    try {
      let result: unknown;

      if (raw.method === "server/discover") {
        // MCP 2026-07-28 stateless server discovery + per-request version metadata.
        const discoverVersion = protoMeta.source === "default" ? "2026-07-28" : protoMeta.resolvedVersion;
        result = {
          resultType: "complete",
          protocolVersion: discoverVersion,
          supportedVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
          supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
          serverInfo: SERVER_INFO,
          disclosure: DISCLOSURE,
          registryNamespace: REGISTRY_NAMESPACE,
          capabilities: {
            tools: { listChanged: false },
            statelessDiscovery: true,
            perRequestVersionMetadata: true,
          },
          tools: TOOLS,
          auth: {
            protectedResourceMetadataPath: "/.well-known/oauth-protected-resource",
            mode: "public-read-only",
          },
          surfacesCount: AI_SURFACE_IDS.length,
          _meta: {
            ...responseMeta,
            protocolVersion: discoverVersion,
            "io.modelcontextprotocol/serverInfo": SERVER_INFO,
          },
        };
      } else if (raw.method === "initialize") {
        // MCP 2025-06-18 (and 2026-07-28) stateful handshake.
        const negotiated = negotiateProtocolVersion(params?.protocolVersion ?? protoMeta.requestedVersion);
        result = {
          protocolVersion: negotiated,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: DISCLOSURE,
          _meta: {
            ...responseMeta,
            protocolVersion: negotiated,
          },
        };
      } else if (raw.method === "ping") {
        result = { _meta: responseMeta };
      } else if (raw.method === "tools/list") {
        result = { tools: TOOLS, _meta: responseMeta };
      } else if (raw.method === "tools/call") {
        const output = runTool(params?.name, params?.arguments ?? {});
        result = {
          content: [{ type: "text", text: JSON.stringify(output) }],
          structuredContent: output,
          _meta: responseMeta,
        };
      } else {
        return { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } };
      }

      return { jsonrpc: "2.0", id, result };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: `${DISCLOSURE} ${msg}` }],
          _meta: responseMeta,
        },
      };
    }
  }

  function handlePayload(
    payload: unknown,
    context: RequestContext = {},
  ): JsonRpcResponse | JsonRpcResponse[] | null {
    if (!Array.isArray(payload)) return handleMessage(payload, context);
    if (payload.length === 0) return handleMessage(null, context);
    const replies = payload
      .map((item) => handleMessage(item, context))
      .filter((item): item is JsonRpcResponse => item !== null);
    return replies.length > 0 ? replies : null;
  }

  return { runTool, handleMessage, handlePayload };
}

/** Boss 3 ("Tower of Babel"): automated probe verifier for dual-spec MCP, RFC 9728, 6 tools, and 13+ surfaces. */
export function runBossTowerOfBabel(
  dataset: LeaderbeardDataset = DEFAULT_LEADERBEARD_DATASET,
  overrides: TowerOfBabelProbeOverrides = {},
): BossTowerOfBabelResult {
  const findings: string[] = [];
  const endpointUrl = overrides.endpointUrl ?? dataset.endpointUrl ?? DEFAULT_MCP_URL;
  const checkedProtocols: string[] = [];
  const checkedTools: string[] = [];
  const checkedSurfaces: string[] = [];

  try {
    validateSafeMcpEndpoint(endpointUrl);
  } catch (err) {
    findings.push(err instanceof Error ? err.message : String(err));
  }

  const core = createLeaderbeardCore(dataset);
  const dispatch = overrides.handlePayload ?? core.handlePayload;

  // 1. Probe MCP 2026-07-28 server/discover with per-request version metadata.
  const discoverReply = dispatch(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "server/discover",
      params: { _meta: { protocolVersion: "2026-07-28" } },
    },
    { protocolVersion: "2026-07-28" },
  ) as JsonRpcResponse | null;

  const discoverResult = isRecord(discoverReply?.result) ? discoverReply.result : null;
  const supportedVersions =
    discoverResult && Array.isArray(discoverResult.supportedVersions)
      ? discoverResult.supportedVersions
      : [];
  if (
    !discoverResult ||
    discoverResult.protocolVersion !== "2026-07-28" ||
    !supportedVersions.includes("2026-07-28")
  ) {
    findings.push("MCP 2026-07-28 server/discover did not advertise protocolVersion 2026-07-28 in supportedVersions.");
  } else {
    checkedProtocols.push("2026-07-28");
  }

  const discoverMeta = discoverResult && isRecord(discoverResult._meta) ? discoverResult._meta : null;
  if (
    !discoverMeta ||
    discoverMeta.protocolVersion !== "2026-07-28" ||
    !isRecord(discoverMeta["io.modelcontextprotocol/serverInfo"])
  ) {
    findings.push("MCP 2026-07-28 server/discover missing per-request _meta version or serverInfo.");
  }

  // 2. Probe MCP 2025-06-18 initialize handshake.
  const initReply = dispatch({
    jsonrpc: "2.0",
    id: 2,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "boss-3-probe", version: "1.0.0" } },
  }) as JsonRpcResponse | null;

  const initResult = isRecord(initReply?.result) ? initReply.result : null;
  if (!initResult || initResult.protocolVersion !== "2025-06-18") {
    findings.push("MCP 2025-06-18 initialize did not negotiate 2025-06-18.");
  } else {
    checkedProtocols.push("2025-06-18");
  }

  // 3. Probe tools/list and verify all 6 read-only tools are registered.
  const listReply = dispatch({ jsonrpc: "2.0", id: 3, method: "tools/list", params: {} }) as JsonRpcResponse | null;
  const listResult = isRecord(listReply?.result) ? listReply.result : null;
  const listedTools = Array.isArray(listResult?.tools)
    ? listResult.tools.filter((t): t is Record<string, unknown> => isRecord(t) && typeof t.name === "string")
    : [];
  const listedNames = new Set(listedTools.map((t) => String(t.name)));
  for (const expectedTool of TOOL_NAMES) {
    if (!listedNames.has(expectedTool)) {
      findings.push(`Missing required read-only MCP tool: ${expectedTool}`);
    }
  }

  // 4. Probe tools/call on each of the 6 tools and check public boundary hygiene.
  const sampleId = dataset.entities[0]?.id ?? "alpenglow-compute";
  const toolPayloads: Record<ToolName, Record<string, unknown>> = {
    search_directory: {},
    proof_leaderboard: {},
    karma_leaderboard: {},
    entity_profile: { id: sampleId },
    quadrant_summary: {},
    export_blueprint: {},
  };

  let callId = 10;
  for (const toolName of TOOL_NAMES) {
    const reply = dispatch({
      jsonrpc: "2.0",
      id: ++callId,
      method: "tools/call",
      params: { name: toolName, arguments: toolPayloads[toolName] },
    }) as JsonRpcResponse | null;
    const res = isRecord(reply?.result) ? reply.result : null;
    if (!res || res.isError === true) {
      findings.push(`Tool probe failed for ${toolName}.`);
      continue;
    }
    const serialized = JSON.stringify(res);
    if (serialized.includes("privateNotes") || serialized.includes("amountUsd") || /\$9[9]\b/.test(serialized)) {
      findings.push(`Tool ${toolName} leaked restricted field or boundary value.`);
    }
    if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(serialized)) {
      findings.push(`Tool ${toolName} leaked an email address.`);
    }
    checkedTools.push(toolName);
  }

  // 5. Verify RFC 9728 protected-resource metadata.
  try {
    const metadata =
      overrides.protectedResourceMetadata ??
      buildProtectedResourceMetadata({ resourceUrl: endpointUrl });
    validateSafeMcpEndpoint(metadata.resource);
    if (
      !Array.isArray(metadata.bearer_methods_supported) ||
      !metadata.bearer_methods_supported.includes("header") ||
      metadata.scopes_supported.length === 0
    ) {
      findings.push("RFC 9728 protected-resource metadata missing bearer header method or scopes.");
    }
  } catch (err) {
    findings.push(`RFC 9728 protected-resource metadata invalid: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 6. Verify 13+ AI Desktop surface configs and .cn host rejection.
  if (findings.length === 0 || AI_SURFACE_IDS.length >= 13) {
    try {
      const surfaces = buildAllSurfaceConfigs({ endpointUrl });
      if (surfaces.length < 13) {
        findings.push(`Expected at least 13 AI Desktop surfaces, found ${surfaces.length}.`);
      }
      for (const s of surfaces) {
        checkedSurfaces.push(s.id);
        if (!s.content.trim()) {
          findings.push(`Empty surface config generated for ${s.id}.`);
        }
      }
    } catch (err) {
      findings.push(`Surface packager failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const probeCnHost = overrides.testBlockedCnHost ?? "mcp.example.cn";
  if (!isBlockedPrcHost(probeCnHost)) {
    findings.push(`PRC/.cn host blocker failed to block ${probeCnHost}.`);
  }

  return {
    bossId: "tower-of-babel",
    defeated: findings.length === 0,
    findings,
    checkedProtocols,
    checkedTools,
    checkedSurfaces,
  };
}
