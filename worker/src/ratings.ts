// SPDX-License-Identifier: Apache-2.0
// Community Karma intake: default account-required mode with immutable sub-keyed ratings and optional legacy email-token fallback.

import { buildKarmaHookMeta, type KarmaHookMeta } from "../../src/anchors.ts";
import { weightedCriterionScore } from "../../src/scoring.ts";
import type { KarmaConfig } from "../../src/types.ts";
import {
  entityExists,
  recomputeAggregates,
  resolveAuthMode,
  resolveWorkerProofUnit,
  resolveWorkerTopic,
  type WorkerEnv,
} from "./db.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_TURNSTILE_TOKEN_LENGTH = 2048;
const EXTERNAL_FETCH_TIMEOUT_MS = 10_000;

const PRIVATE_API_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Cache-Control": "private, no-store",
  Vary: "X-CS-Verified-Session, Origin",
};

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function constantTimeStringEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (a: ArrayBuffer, b: ArrayBuffer) => boolean;
  };
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(digestA, digestB);
  }
  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  if (bytesA.length !== bytesB.length) return false;
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

export function generateOpaqueToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface TurnstileResult {
  readonly ok: boolean;
  readonly status?: 403 | 503;
  readonly reason?: string;
}

export async function verifyTurnstileToken(
  token: unknown,
  env: Pick<WorkerEnv, "TURNSTILE_SECRET_KEY" | "DEMO_ALLOW_TEST_TOKENS">,
  remoteIp: string | null,
  fetchImpl: FetchLike = fetch,
): Promise<TurnstileResult> {
  if (typeof token !== "string") {
    return { ok: false, status: 403, reason: "Missing or malformed Turnstile verification token." };
  }
  const trimmedToken = token.trim();
  if (trimmedToken.length < 8 || trimmedToken.length > MAX_TURNSTILE_TOKEN_LENGTH) {
    return { ok: false, status: 403, reason: "Missing or malformed Turnstile verification token." };
  }

  const cleanSecret = env.TURNSTILE_SECRET_KEY?.trim() ?? "";
  if (cleanSecret.length === 0) {
    if (env.DEMO_ALLOW_TEST_TOKENS === "1") {
      return { ok: true };
    }
    return { ok: false, status: 503, reason: "Turnstile verification is not configured." };
  }

  const form = new URLSearchParams();
  form.set("secret", cleanSecret);
  form.set("response", trimmedToken);
  if (remoteIp) {
    form.set("remoteip", remoteIp);
  }

  try {
    const res = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 503,
        reason: `Turnstile verification failed with HTTP ${res.status}.`,
      };
    }
    const payload: unknown = await res.json();
    if (
      payload &&
      typeof payload === "object" &&
      "success" in payload &&
      (payload as { success?: unknown }).success === true
    ) {
      return { ok: true };
    }
    return { ok: false, status: 403, reason: "Turnstile challenge was rejected." };
  } catch {
    return { ok: false, status: 503, reason: "Turnstile verification service could not be reached." };
  }
}

function isValidEmailSyntax(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (trimmed.length < 5 || trimmed.length > 254 || /\s/.test(trimmed)) return false;
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0 || atIndex !== trimmed.lastIndexOf("@")) return false;
  const domain = trimmed.slice(atIndex + 1);
  return domain.includes(".") && !domain.startsWith(".") && !domain.endsWith(".");
}

function normalizeCriteriaInput(
  raw: unknown,
  karmaConfig: KarmaConfig,
): Record<string, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const criterion of karmaConfig.criteria) {
    const val = input[criterion.id];
    if (typeof val !== "number" || !Number.isFinite(val) || val < 1 || val > 5) {
      return null;
    }
    out[criterion.id] = val;
  }
  return out;
}

function decodeBase64Url(input: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  try {
    return atob(normalized + "=".repeat(padLen));
  } catch {
    return null;
  }
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface VerifiedSessionPayload {
  readonly sub?: string;
  readonly email?: string;
  readonly emailVerified: true;
  readonly exp: number;
}

function isValidSubjectKey(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= 128 && !/[\s\u0000-\u001f\u007f]/.test(trimmed);
}

export async function verifySessionToken(
  token: string,
  secret: string | undefined,
  nowIso: string,
  options: { readonly requireSub?: boolean } = {},
): Promise<VerifiedSessionPayload | null> {
  const cleanSecret = secret?.trim() ?? "";
  if (cleanSecret.length === 0) return null;
  const parts = token.trim().split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, signatureHex] = parts;
  if (!payloadB64 || !signatureHex || !/^[a-f0-9]{64}$/i.test(signatureHex)) return null;

  const expectedHex = await hmacSha256Hex(cleanSecret, payloadB64);
  if (!(await constantTimeStringEqual(expectedHex, signatureHex.toLowerCase()))) return null;

  const rawJson = decodeBase64Url(payloadB64);
  if (!rawJson) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;

  const rec = parsed as Record<string, unknown>;
  if (rec["emailVerified"] !== true) return null;
  const exp = rec["exp"];
  const nowSec = Date.parse(nowIso) / 1000;
  if (typeof exp !== "number" || !Number.isFinite(exp) || !Number.isFinite(nowSec) || exp <= nowSec) {
    return null;
  }

  let sub: string | undefined;
  if (rec["sub"] !== undefined) {
    if (!isValidSubjectKey(rec["sub"])) return null;
    sub = rec["sub"].trim();
  }

  let normalizedEmail: string | undefined;
  if (rec["email"] !== undefined) {
    if (!isValidEmailSyntax(rec["email"])) return null;
    normalizedEmail = rec["email"].trim().toLowerCase();
  }

  if (options.requireSub) {
    if (!sub) return null;
  } else if (!sub && !normalizedEmail) {
    return null;
  }

  return {
    ...(sub ? { sub } : {}),
    ...(normalizedEmail ? { email: normalizedEmail } : {}),
    emailVerified: true,
    exp,
  };
}

async function computeSessionRaterHash(session: VerifiedSessionPayload): Promise<string> {
  if (session.sub) {
    return sha256Hex(`leaderbeard:rater:sub:${session.sub}`);
  }
  return sha256Hex(`leaderbeard:rater:${session.email}`);
}

interface ExistingRatingRow {
  readonly target_id: string;
  readonly score: number;
  readonly criteria_json: string;
  readonly verified_at: string;
  readonly created_at: string;
}

function formatMyRatingRow(row: ExistingRatingRow, karmaConfig: KarmaConfig): Record<string, unknown> {
  let criteria: Record<string, number> = {};
  try {
    const parsed: unknown = JSON.parse(row.criteria_json);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const c of karmaConfig.criteria) {
        const val = (parsed as Record<string, unknown>)[c.id];
        if (typeof val === "number" && Number.isFinite(val) && val >= 1 && val <= 5) {
          criteria[c.id] = val;
        }
      }
    }
  } catch {
    criteria = {};
  }

  return {
    targetId: row.target_id,
    score: row.score,
    criteria,
    verifiedAt: row.verified_at,
    createdAt: row.created_at,
  };
}

export async function handleMyRatingRequest(
  request: Request,
  env: WorkerEnv,
  karmaConfig: KarmaConfig,
  nowIso: string = new Date().toISOString(),
): Promise<Response> {
  if (request.method !== "GET") {
    return Response.json(
      { ok: false, error: "Method not allowed." },
      { status: 405, headers: { ...PRIVATE_API_HEADERS, Allow: "GET" } },
    );
  }

  const url = new URL(request.url);
  const originHeader = request.headers.get("Origin");
  if (originHeader && originHeader !== url.origin) {
    return Response.json(
      { ok: false, error: "Cross-origin rating lookup rejected." },
      { status: 403, headers: PRIVATE_API_HEADERS },
    );
  }

  const authMode = resolveAuthMode(env.AUTH_MODE);
  const rawSession = request.headers.get("X-CS-Verified-Session")?.trim() ?? "";
  const verifiedSession = await verifySessionToken(rawSession, env.VERIFIED_SESSION_SECRET, nowIso, {
    requireSub: authMode === "account-required",
  });
  if (!verifiedSession) {
    return Response.json(
      { ok: false, error: "Verified account session is required." },
      { status: 401, headers: PRIVATE_API_HEADERS },
    );
  }

  const raterHash = await computeSessionRaterHash(verifiedSession);
  if (url.searchParams.has("targetId")) {
    const targetId = url.searchParams.get("targetId")?.trim() ?? "";
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(targetId)) {
      return Response.json(
        { ok: false, error: "Valid kebab-case targetId is required." },
        { status: 400, headers: PRIVATE_API_HEADERS },
      );
    }

    const row = await env.DB
      .prepare(
        "SELECT target_id, score, criteria_json, verified_at, created_at FROM verified_ratings WHERE target_id = ? AND rater_hash = ?",
      )
      .bind(targetId, raterHash)
      .first<ExistingRatingRow>();

    return Response.json(
      { ok: true, rating: row ? formatMyRatingRow(row, karmaConfig) : null },
      { status: 200, headers: PRIVATE_API_HEADERS },
    );
  }

  const rowsRes = await env.DB
    .prepare(
      "SELECT target_id, score, criteria_json, verified_at, created_at FROM verified_ratings WHERE rater_hash = ? ORDER BY verified_at DESC, target_id ASC",
    )
    .bind(raterHash)
    .all<ExistingRatingRow>();

  return Response.json(
    { ok: true, ratings: rowsRes.results.map((r) => formatMyRatingRow(r, karmaConfig)) },
    { status: 200, headers: PRIVATE_API_HEADERS },
  );
}

function karmaHookFields(karmaHook: KarmaHookMeta): Record<string, unknown> {
  return {
    rateAnchor: karmaHook.rateAnchor,
    questKey: karmaHook.questKey,
    memberQuestId: karmaHook.memberQuestId,
  };
}

interface PendingTokenRow {
  readonly id: string;
  readonly token_hash: string;
  readonly target_id: string;
  readonly rater_hash: string;
  readonly score: number;
  readonly criteria_json: string;
  readonly expires_at: string;
  readonly used_at: string | null;
}

async function confirmOneClickToken(
  rawToken: string,
  env: WorkerEnv,
  karmaConfig: KarmaConfig,
  nowIso: string,
): Promise<Response> {
  const cleanToken = rawToken.trim();
  if (cleanToken.length < 16 || cleanToken.length > 512) {
    return Response.json({ ok: false, error: "Invalid verification token." }, { status: 400 });
  }

  const tokenHash = await sha256Hex(cleanToken);
  const row = await env.DB
    .prepare(
      "SELECT id, token_hash, target_id, rater_hash, score, criteria_json, expires_at, used_at FROM rating_tokens WHERE token_hash = ?",
    )
    .bind(tokenHash)
    .first<PendingTokenRow>();

  if (!row || !(await constantTimeStringEqual(row.token_hash, tokenHash))) {
    return Response.json({ ok: false, error: "Verification token was not found." }, { status: 404 });
  }
  if (row.used_at !== null) {
    return Response.json({ ok: false, error: "Verification token has already been used." }, { status: 409 });
  }

  const expiresMs = Date.parse(row.expires_at);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(expiresMs) || !Number.isFinite(nowMs) || expiresMs <= nowMs) {
    return Response.json({ ok: false, error: "Verification token has expired." }, { status: 410 });
  }

  const ratingId = crypto.randomUUID();
  const batchResults = await env.DB.batch([
    env.DB
      .prepare(
        `INSERT INTO verified_ratings (id, target_id, rater_hash, score, criteria_json, verified_at, created_at)
         SELECT ?, target_id, rater_hash, score, criteria_json, ?, ?
         FROM rating_tokens
         WHERE id = ? AND used_at IS NULL
         ON CONFLICT(target_id, rater_hash) DO UPDATE SET
           score = excluded.score,
           criteria_json = excluded.criteria_json,
           verified_at = excluded.verified_at`,
      )
      .bind(ratingId, nowIso, nowIso, row.id),
    env.DB
      .prepare("UPDATE rating_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL")
      .bind(nowIso, row.id),
  ]);

  if ((batchResults[1]?.meta?.changes ?? 0) === 0) {
    return Response.json({ ok: false, error: "Verification token has already been used." }, { status: 409 });
  }

  await recomputeAggregates(env.DB, karmaConfig, nowIso, {
    proofUnit: resolveWorkerProofUnit(env.TOPIC),
  });

  const karmaHook = buildKarmaHookMeta(resolveWorkerTopic(env.TOPIC), true);
  return Response.json({
    ok: true,
    status: "verified",
    targetId: row.target_id,
    verifiedAt: nowIso,
    ...karmaHookFields(karmaHook),
  });
}

export async function handleRatingsRequest(
  request: Request,
  env: WorkerEnv,
  karmaConfig: KarmaConfig,
  nowIso: string = new Date().toISOString(),
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const authMode = resolveAuthMode(env.AUTH_MODE);

  if (request.method === "GET") {
    if (authMode === "account-required") {
      return Response.json(
        {
          ok: false,
          error:
            "One-click email token confirmation is disabled in account-required mode. Sign in and use POST /api/ratings or GET /api/ratings/mine.",
        },
        { status: 403, headers: PRIVATE_API_HEADERS },
      );
    }
    const token = url.searchParams.get("token");
    if (!token) {
      return Response.json(
        { ok: false, error: "Provide a one-click ?token=... query parameter to confirm a rating." },
        { status: 400 },
      );
    }
    return confirmOneClickToken(token, env, karmaConfig, nowIso);
  }

  if (request.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed." }, { status: 405 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ ok: false, error: "Request body must be a JSON object." }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  if (typeof record["token"] === "string") {
    if (authMode === "account-required") {
      return Response.json(
        { ok: false, error: "One-click email token confirmation is disabled in account-required mode." },
        { status: 403, headers: PRIVATE_API_HEADERS },
      );
    }
    return confirmOneClickToken(record["token"], env, karmaConfig, nowIso);
  }

  const targetId = typeof record["targetId"] === "string" ? record["targetId"].trim() : "";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(targetId)) {
    return Response.json({ ok: false, error: "Valid kebab-case targetId is required." }, { status: 400 });
  }

  const headerSession = request.headers.get("X-CS-Verified-Session");
  const bodySession = typeof record["verifiedSession"] === "string" ? record["verifiedSession"] : null;
  const rawSessionToken = (headerSession ?? bodySession)?.trim() ?? "";
  const usingSession =
    authMode === "account-required" || headerSession !== null || record["verifiedSession"] !== undefined;
  const karmaHook = buildKarmaHookMeta(resolveWorkerTopic(env.TOPIC), true);

  let verifiedSession: VerifiedSessionPayload | null = null;
  if (usingSession) {
    const originHeader = request.headers.get("Origin");
    if (originHeader && originHeader !== url.origin) {
      return Response.json(
        { ok: false, error: "Cross-origin session rating rejected." },
        { status: 403, headers: PRIVATE_API_HEADERS },
      );
    }
    verifiedSession = await verifySessionToken(rawSessionToken, env.VERIFIED_SESSION_SECRET, nowIso, {
      requireSub: authMode === "account-required",
    });
    if (!verifiedSession) {
      return Response.json(
        {
          ok: false,
          error:
            authMode === "account-required"
              ? "Verified account session with immutable subject ID is required to rate."
              : "Verified member session is invalid, expired, or not configured.",
        },
        { status: 401, headers: PRIVATE_API_HEADERS },
      );
    }
  } else if (!isValidEmailSyntax(record["email"])) {
    return Response.json({ ok: false, error: "A valid email address is required for verification." }, { status: 400 });
  }

  const criteria = normalizeCriteriaInput(record["criteria"], karmaConfig);
  if (!criteria) {
    return Response.json(
      { ok: false, error: "All seven criteria ratings between 1 and 5 are required." },
      { status: 400 },
    );
  }

  const turnstile = await verifyTurnstileToken(
    record["turnstileToken"],
    env,
    request.headers.get("CF-Connecting-IP"),
    fetchImpl,
  );
  if (!turnstile.ok) {
    return Response.json(
      { ok: false, error: turnstile.reason ?? "Turnstile check failed." },
      { status: turnstile.status ?? 403 },
    );
  }

  if (verifiedSession) {
    const exists = await entityExists(env.DB, targetId);
    if (!exists) {
      return Response.json({ ok: false, error: `Unknown directory entity: ${targetId}` }, { status: 404 });
    }
    const score = weightedCriterionScore(karmaConfig.criteria, criteria);
    const raterHash = await computeSessionRaterHash(verifiedSession);
    const existingRow = await env.DB
      .prepare("SELECT id FROM verified_ratings WHERE target_id = ? AND rater_hash = ?")
      .bind(targetId, raterHash)
      .first<{ id: string }>();
    const updated = existingRow !== null;
    const ratingId = crypto.randomUUID();
    await env.DB
      .prepare(
        `INSERT INTO verified_ratings (id, target_id, rater_hash, score, criteria_json, verified_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(target_id, rater_hash) DO UPDATE SET
           score = excluded.score,
           criteria_json = excluded.criteria_json,
           verified_at = excluded.verified_at`,
      )
      .bind(ratingId, targetId, raterHash, score, JSON.stringify(criteria), nowIso, nowIso)
      .run();

    await recomputeAggregates(env.DB, karmaConfig, nowIso, {
      proofUnit: resolveWorkerProofUnit(env.TOPIC),
    });

    return Response.json(
      {
        ok: true,
        status: "verified",
        fastPath: true,
        updated,
        message: updated ? "Rating updated." : "Rating saved.",
        targetId,
        verifiedAt: nowIso,
        ...karmaHookFields(karmaHook),
      },
      { status: 200, headers: PRIVATE_API_HEADERS },
    );
  }

  const mailerUrl = env.EMAIL_WEBHOOK_URL?.trim() ?? "";
  const demoAllowed = env.DEMO_ALLOW_TEST_TOKENS === "1";
  if (mailerUrl.length === 0 && !demoAllowed) {
    return Response.json(
      { ok: false, error: "Email verification delivery is not configured." },
      { status: 503 },
    );
  }

  const exists = await entityExists(env.DB, targetId);
  if (!exists) {
    return Response.json({ ok: false, error: `Unknown directory entity: ${targetId}` }, { status: 404 });
  }

  const score = weightedCriterionScore(karmaConfig.criteria, criteria);
  const normalizedEmail = (record["email"] as string).trim().toLowerCase();
  const raterHash = await sha256Hex(`leaderbeard:rater:${normalizedEmail}`);
  const rawToken = generateOpaqueToken();
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.parse(nowIso) + TOKEN_TTL_MS).toISOString();
  const tokenId = crypto.randomUUID();

  await env.DB
    .prepare(
      `INSERT INTO rating_tokens (id, token_hash, target_id, rater_hash, score, criteria_json, expires_at, used_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    )
    .bind(tokenId, tokenHash, targetId, raterHash, score, JSON.stringify(criteria), expiresAt, nowIso)
    .run();

  const siteBase = (env.SITE_URL ?? url.origin).replace(/\/+$/, "");
  const verifyPath = `/api/ratings?token=${encodeURIComponent(rawToken)}`;

  if (mailerUrl.length > 0) {
    try {
      const emailRes = await fetchImpl(mailerUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: normalizedEmail,
          subject: "Confirm your Leaderbeard rating",
          verifyUrl: `${siteBase}${verifyPath}`,
          targetId,
        }),
        signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
      });
      if (!emailRes.ok) {
        await env.DB.prepare("DELETE FROM rating_tokens WHERE id = ?").bind(tokenId).run();
        return Response.json(
          { ok: false, error: `Verification email delivery failed with HTTP ${emailRes.status}.` },
          { status: 502 },
        );
      }
    } catch {
      await env.DB.prepare("DELETE FROM rating_tokens WHERE id = ?").bind(tokenId).run();
      return Response.json(
        { ok: false, error: "Verification email delivery service could not be reached." },
        { status: 503 },
      );
    }
  }

  const responsePayload: Record<string, unknown> = {
    ok: true,
    status: "pending_verification",
    targetId,
    expiresAt,
    ...karmaHookFields(karmaHook),
    message:
      mailerUrl.length > 0
        ? "One-click email verification link dispatched; rating counts once confirmed."
        : "Demo mode: verification token issued without external email dispatch.",
  };

  if (demoAllowed && (env.ALLOW_DEMO_TOKEN_PREVIEW === "true" || mailerUrl.length === 0)) {
    responsePayload["previewVerifyPath"] = verifyPath;
    responsePayload["previewToken"] = rawToken;
  }

  return Response.json(responsePayload, { status: 202 });
}
