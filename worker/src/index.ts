// SPDX-License-Identifier: Apache-2.0
// Cloudflare Worker entrypoint: HTML dashboard, public JSON endpoints, rating & proof intake, and scheduled 90d purge.

import { DEFAULT_MIN_PUBLIC_RATINGS } from "../../src/tiers.ts";
import { createInitialForgeState } from "../../ui/src/forge-model.ts";
import { renderForgeDocument } from "../../ui/src/forge-ui.ts";
import {
  buildDirectoryPayload,
  buildStatsPayload,
  buildWorkerKarmaConfig,
  getPublicDirectory,
  recomputeAggregates,
  resolveAuthMode,
  resolveWorkerProofUnit,
  resolveWorkerTopic,
  writePublicSnapshotToR2,
  type ExecutionContext,
  type ScheduledController,
  type WorkerEnv,
} from "./db.ts";
import { FORGE_CLIENT_JS, FORGE_CSS } from "./forge-assets.ts";
import { renderLeaderboardHtml } from "./html.ts";
import {
  handleMcpRequest,
  resolveSafeMcpEndpointUrl,
} from "./mcp.ts";
import { handleProofIntake, purgeExpiredProofSubmissions } from "./proof-intake.ts";
import { handleMyRatingRequest, handleRatingsRequest, type FetchLike } from "./ratings.ts";

export interface WorkerDeps {
  readonly now?: () => string;
  readonly fetchImpl?: FetchLike;
}

export interface WorkerHandler {
  fetch(request: Request, env: WorkerEnv, ctx?: ExecutionContext): Promise<Response>;
  scheduled(controller: ScheduledController, env: WorkerEnv, ctx?: ExecutionContext): Promise<void>;
}

const FORGE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'";

const FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#001970"/><path d="M9 22L16 8l7 14H9z" fill="#FFD100"/></svg>';

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
};

function jsonWithHeaders(data: unknown, status = 200, cacheControl = "public, max-age=60"): Response {
  return Response.json(data, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      "Cache-Control": cacheControl,
    },
  });
}

export function createWorkerHandler(deps: WorkerDeps = {}): WorkerHandler {
  const now = deps.now ?? (() => new Date().toISOString());
  const fetchImpl = deps.fetchImpl ?? fetch;

  return {
    async fetch(request: Request, env: WorkerEnv): Promise<Response> {
      const url = new URL(request.url);
      const karmaConfig = buildWorkerKarmaConfig(env);
      const nowIso = now();

      try {
        if (request.method === "GET" && url.pathname === "/healthz") {
          return jsonWithHeaders({
            ok: true,
            service: "leaderbeard-demo",
            minPublicRatings: DEFAULT_MIN_PUBLIC_RATINGS,
          });
        }

        if (request.method === "GET" && url.pathname === "/") {
          const proofUnit = resolveWorkerProofUnit(env.TOPIC);
          const entities = await getPublicDirectory(env.DB, karmaConfig, proofUnit);
          const stats = buildStatsPayload(env, entities, karmaConfig, nowIso);
          const html = renderLeaderboardHtml(
            entities,
            stats,
            karmaConfig,
            env.TURNSTILE_SITE_KEY,
            proofUnit,
            resolveAuthMode(env.AUTH_MODE),
          );
          return new Response(html, {
            status: 200,
            headers: {
              ...SECURITY_HEADERS,
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "public, max-age=60",
            },
          });
        }

        if (request.method === "GET" && url.pathname === "/favicon.ico") {
          return new Response(FAVICON_SVG, {
            status: 200,
            headers: {
              ...SECURITY_HEADERS,
              "Content-Type": "image/svg+xml; charset=utf-8",
              "Cache-Control": "public, max-age=86400",
            },
          });
        }

        if (request.method === "GET" && url.pathname === "/forge") {
          const baseState = createInitialForgeState(resolveWorkerTopic(env.TOPIC));
          const siteUrl = env.SITE_URL ?? baseState.siteUrl;
          const mcpEndpointUrl = resolveSafeMcpEndpointUrl(request.url, env);
          const forgeHtml = renderForgeDocument(
            {
              ...baseState,
              communityName: env.COMMUNITY_NAME ?? baseState.communityName,
              siteUrl,
              mcpEndpointUrl,
            },
            FORGE_CSS,
            { scriptSrc: "/forge/app.js" },
          );
          return new Response(forgeHtml, {
            status: 200,
            headers: {
              ...SECURITY_HEADERS,
              "Content-Security-Policy": FORGE_CSP,
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "public, max-age=60",
            },
          });
        }

        if (request.method === "GET" && url.pathname === "/forge/app.js") {
          return new Response(FORGE_CLIENT_JS, {
            status: 200,
            headers: {
              ...SECURITY_HEADERS,
              "Content-Type": "application/javascript; charset=utf-8",
              "Cache-Control": "public, max-age=300",
            },
          });
        }

        if (url.pathname === "/mcp") {
          return await handleMcpRequest(request, env, karmaConfig, nowIso);
        }

        if (request.method === "GET" && url.pathname === "/directory.json") {
          const entities = await getPublicDirectory(
            env.DB,
            karmaConfig,
            resolveWorkerProofUnit(env.TOPIC),
          );
          return jsonWithHeaders(buildDirectoryPayload(env, entities, nowIso));
        }

        if (request.method === "GET" && url.pathname === "/stats.json") {
          const entities = await getPublicDirectory(
            env.DB,
            karmaConfig,
            resolveWorkerProofUnit(env.TOPIC),
          );
          return jsonWithHeaders(buildStatsPayload(env, entities, karmaConfig, nowIso));
        }

        if (url.pathname === "/api/ratings/mine") {
          return await handleMyRatingRequest(request, env, karmaConfig, nowIso);
        }

        if (url.pathname === "/api/ratings") {
          const response = await handleRatingsRequest(request, env, karmaConfig, nowIso, fetchImpl);
          return response;
        }

        if (url.pathname === "/api/proof-intake") {
          return await handleProofIntake(request, env, nowIso, fetchImpl);
        }

        return jsonWithHeaders({ ok: false, error: "Not found." }, 404, "no-store");
      } catch (error) {
        console.error(
          JSON.stringify({
            message: "worker fetch failed",
            path: url.pathname,
            method: request.method,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
        return jsonWithHeaders({ ok: false, error: "Internal server error." }, 500, "no-store");
      }
    },

    async scheduled(controller: ScheduledController, env: WorkerEnv): Promise<void> {
      const nowIso = now();
      const karmaConfig = buildWorkerKarmaConfig(env);

      const purge = await purgeExpiredProofSubmissions(env.DB, nowIso);
      await recomputeAggregates(env.DB, karmaConfig, nowIso, {
        proofUnit: resolveWorkerProofUnit(env.TOPIC),
      });

      const isWeeklyMonday =
        new Date(controller.scheduledTime).getUTCDay() === 1 ||
        controller.cron.trim().endsWith("1");
      if (isWeeklyMonday || purge.purgedProofCount > 0) {
        await writePublicSnapshotToR2(env, karmaConfig, nowIso);
      }

      console.log(
        JSON.stringify({
          message: "scheduled maintenance complete",
          cron: controller.cron,
          nowIso,
          purgedProofCount: purge.purgedProofCount,
          purgedTokensCount: purge.purgedTokensCount,
          wroteR2Snapshot: isWeeklyMonday || purge.purgedProofCount > 0,
        }),
      );
    },
  };
}

const defaultWorker = createWorkerHandler();
export default defaultWorker;
