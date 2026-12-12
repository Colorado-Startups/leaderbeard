// SPDX-License-Identifier: Apache-2.0
// Cloudflare Worker bridge for dual-spec MCP (2026-07-28 server/discover + 2025-06-18 initialize)
// and RFC 9728 OAuth Protected Resource Metadata over public D1 directory projections.

import {
  DEFAULT_LEADERBEARD_DATASET,
  DISCLOSURE,
  buildProtectedResourceMetadata,
  buildProtocolResponseHeaders,
  createLeaderbeardCore,
  extractRequestProtocolMetadata,
  type LeaderbeardDataset,
} from "../../mcp/core.ts";
import { DEFAULT_MCP_URL, validateSafeMcpEndpoint } from "../../mcp/surfaces.ts";
import type {
  DecayedRatingEntry,
  DirectoryEntity,
  KarmaConfig,
  LeaderboardConfig,
  PublicProofStanding,
  TopicKind,
} from "../../src/types.ts";
import { getPublicDirectory, type D1Database, type WorkerEnv } from "./db.ts";

const MCP_CORS_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Authorization",
  "Access-Control-Expose-Headers": "MCP-Protocol-Version, X-Leaderbeard-Disclosure, WWW-Authenticate",
};

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
};

interface VerifiedRatingRow {
  readonly target_id: string;
  readonly score: number;
  readonly criteria_json: string;
  readonly verified_at: string;
}

function monthsBetween(fromIso: string, toIso: string): number {
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return 0;
  return (toMs - fromMs) / (30.4375 * 86_400_000);
}

function parseCriteriaJson(raw: string | null): Record<string, number> {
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

function toSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "leaderbeard-demo";
}

function resolveSafeSiteUrl(requestUrl: string, env: WorkerEnv): string {
  const reqUrl = new URL(requestUrl);
  if (reqUrl.protocol === "https:") {
    try {
      return validateSafeMcpEndpoint(reqUrl.origin).origin;
    } catch {
      // fall through
    }
  }
  const configured = (env.SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (configured) {
    try {
      return validateSafeMcpEndpoint(configured).origin;
    } catch {
      // fall through
    }
  }
  return "https://coloradostartups.org";
}

export function resolveSafeMcpEndpointUrl(requestUrl: string, env: WorkerEnv): string {
  const reqUrl = new URL(requestUrl);
  if (reqUrl.protocol === "https:") {
    try {
      return validateSafeMcpEndpoint(`${reqUrl.origin}/mcp`).href;
    } catch {
      // fall through
    }
  }
  const configuredSite = (env.SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (configuredSite) {
    try {
      return validateSafeMcpEndpoint(`${configuredSite}/mcp`).href;
    } catch {
      // fall through
    }
  }
  return DEFAULT_MCP_URL;
}

async function loadPublicDatasetFromD1(
  db: D1Database,
  env: WorkerEnv,
  karmaConfig: KarmaConfig,
  nowIso: string,
  endpointUrl: string,
): Promise<LeaderbeardDataset> {
  const publicEntities = await getPublicDirectory(db, karmaConfig);
  const ratingsRes = await db
    .prepare("SELECT target_id, score, criteria_json, verified_at FROM verified_ratings")
    .all<VerifiedRatingRow>();

  const entities: DirectoryEntity[] = publicEntities.map((e) => ({
    id: e.id,
    name: e.name,
    website: e.website,
    region: e.region,
    sector: e.sector,
    description: e.description,
    sources: e.sources,
  }));

  const proofStandings: PublicProofStanding[] = publicEntities
    .filter((e) => e.proof !== null)
    .map((e) => ({
      targetId: e.id,
      cycleYear: e.proof!.cycleYear,
      displayRange: e.proof!.displayRange,
      growthPct: e.proof!.growthPct,
      proofPercentile: e.proof!.proofPercentile,
      verified: true,
    }));

  const ratingRows: DecayedRatingEntry[] = ratingsRes.results.map((r) => ({
    targetId: r.target_id,
    score: r.score,
    monthsAgo: monthsBetween(r.verified_at, nowIso),
    updatedAt: r.verified_at,
    criteria: parseCriteriaJson(r.criteria_json),
  }));

  const communityName = env.COMMUNITY_NAME ?? "Colorado Ecosystem Demo";
  const topicRaw = env.TOPIC;
  const validTopic: TopicKind =
    topicRaw === "investors" ||
    topicRaw === "sponsors" ||
    topicRaw === "nonprofits" ||
    topicRaw === "open-source" ||
    topicRaw === "custom"
      ? topicRaw
      : "startups";

  const config: LeaderboardConfig = {
    schemaVersion: 1,
    slug: toSlug(communityName),
    communityName,
    topic: validTopic,
    siteUrl: env.SITE_URL ?? "https://leaderbeard-demo.coloradostartups.workers.dev",
    keeperName: env.KEEPER_NAME ?? "Leaderbeard",
    proof: { ...DEFAULT_LEADERBEARD_DATASET.config.proof },
    karma: karmaConfig,
  };

  return {
    config,
    entities,
    proofStandings,
    ratingRows,
    endpointUrl,
  };
}

export function handleProtectedResourceMetadataRequest(request: Request, env: WorkerEnv): Response {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { ...SECURITY_HEADERS, ...MCP_CORS_HEADERS },
    });
  }
  if (request.method !== "GET") {
    return Response.json(
      { ok: false, error: "Method not allowed." },
      { status: 405, headers: { ...SECURITY_HEADERS, ...MCP_CORS_HEADERS, "Cache-Control": "no-store" } },
    );
  }

  const endpointUrl = resolveSafeMcpEndpointUrl(request.url, env);
  const authServer = resolveSafeSiteUrl(request.url, env);
  const metadata = buildProtectedResourceMetadata({
    resourceUrl: endpointUrl,
    authorizationServers: [authServer],
    documentationUrl: "https://github.com/Colorado-Startups/leaderbeard",
  });

  return Response.json(metadata, {
    status: 200,
    headers: {
      ...SECURITY_HEADERS,
      ...MCP_CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Leaderbeard-Disclosure": DISCLOSURE,
    },
  });
}

function bestAcceptQuality(acceptHeader: string, targetType: string): number {
  const [targetMain, targetSub] = targetType.toLowerCase().split("/");
  let bestSpecificity = -1;
  let bestQ = 0;

  for (const rawRange of acceptHeader.split(",")) {
    const parts = rawRange.split(";").map((part) => part.trim().toLowerCase());
    const mediaType = parts[0];
    if (!mediaType) continue;
    const [rangeMain, rangeSub] = mediaType.split("/");
    let specificity = -1;
    if (rangeMain === targetMain && rangeSub === targetSub) {
      specificity = 3;
    } else if (rangeMain === targetMain && rangeSub === "*") {
      specificity = 2;
    } else if (mediaType === "*/*") {
      specificity = 1;
    }
    if (specificity < 0) continue;

    let q = 1;
    for (const param of parts.slice(1)) {
      const match = /^q\s*=\s*(.+)$/.exec(param);
      if (match) {
        const parsed = Number.parseFloat(match[1] ?? "");
        q = Number.isFinite(parsed) && parsed > 0 ? Math.min(1, parsed) : 0;
      }
    }
    if (specificity > bestSpecificity || (specificity === bestSpecificity && q > bestQ)) {
      bestSpecificity = specificity;
      bestQ = q;
    }
  }

  return bestQ;
}

export async function handleMcpRequest(
  request: Request,
  env: WorkerEnv,
  karmaConfig: KarmaConfig,
  nowIso: string,
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { ...SECURITY_HEADERS, ...MCP_CORS_HEADERS },
    });
  }

  const headerVersion = request.headers.get("MCP-Protocol-Version");
  const endpointUrl = resolveSafeMcpEndpointUrl(request.url, env);

  if (request.method === "GET") {
    const accept = request.headers.get("Accept") ?? "";
    const wantsSse = bestAcceptQuality(accept, "text/event-stream") > 0;
    const acceptsJson = bestAcceptQuality(accept, "application/json") > 0;
    if (wantsSse && !acceptsJson) {
      return Response.json(
        { ok: false, error: "SSE stream is not offered on this stateless endpoint; use HTTP POST /mcp." },
        {
          status: 405,
          headers: {
            ...SECURITY_HEADERS,
            ...MCP_CORS_HEADERS,
            Allow: "GET, POST, OPTIONS",
            "Cache-Control": "no-store",
          },
        },
      );
    }

    const dataset = await loadPublicDatasetFromD1(env.DB, env, karmaConfig, nowIso, endpointUrl);
    const core = createLeaderbeardCore(dataset);
    const protoMeta = extractRequestProtocolMetadata(null, headerVersion);
    const reply = core.handleMessage(
      { jsonrpc: "2.0", id: "discover", method: "server/discover" },
      { protocolVersion: headerVersion },
    );
    const headers = {
      ...SECURITY_HEADERS,
      ...MCP_CORS_HEADERS,
      ...buildProtocolResponseHeaders(protoMeta.resolvedVersion),
      "Cache-Control": "public, max-age=60",
    };

    if (reply?.error) {
      return new Response(JSON.stringify(reply), { status: 400, headers });
    }

    const discoveryBody = {
      endpointUrl,
      ...(reply && typeof reply.result === "object" && reply.result !== null ? reply.result : {}),
    };
    return new Response(JSON.stringify(discoveryBody), { status: 200, headers });
  }

  if (request.method !== "POST") {
    return Response.json(
      { ok: false, error: "Method not allowed." },
      {
        status: 405,
        headers: {
          ...SECURITY_HEADERS,
          ...MCP_CORS_HEADERS,
          "Cache-Control": "no-store",
        },
      },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      }),
      {
        status: 400,
        headers: {
          ...SECURITY_HEADERS,
          ...MCP_CORS_HEADERS,
          ...buildProtocolResponseHeaders("2026-07-28"),
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const sampleMessage = Array.isArray(payload) ? payload[0] : payload;
  const protoMeta = extractRequestProtocolMetadata(sampleMessage, headerVersion);
  const dataset = await loadPublicDatasetFromD1(env.DB, env, karmaConfig, nowIso, endpointUrl);
  const core = createLeaderbeardCore(dataset);
  const reply = core.handlePayload(payload, { protocolVersion: headerVersion });

  const headers = {
    ...SECURITY_HEADERS,
    ...MCP_CORS_HEADERS,
    ...buildProtocolResponseHeaders(protoMeta.resolvedVersion),
    "Cache-Control": "no-store",
  };

  if (reply === null) {
    return new Response(null, { status: 202, headers });
  }

  const isHeaderUnsupported = protoMeta.source === "header" && !protoMeta.supported;
  return new Response(JSON.stringify(reply), {
    status: isHeaderUnsupported ? 400 : 200,
    headers,
  });
}
