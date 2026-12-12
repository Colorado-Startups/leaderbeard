// SPDX-License-Identifier: Apache-2.0
// Community Karma intake with Cloudflare Turnstile check and one-click email token verification.

import { weightedCriterionScore } from "../../src/scoring.ts";
import type { KarmaConfig } from "../../src/types.ts";
import { entityExists, recomputeAggregates, type WorkerEnv } from "./db.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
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
  readonly reason?: string;
}

export async function verifyTurnstileToken(
  token: unknown,
  secretKey: string | undefined,
  remoteIp: string | null,
  fetchImpl: FetchLike = fetch,
): Promise<TurnstileResult> {
  if (typeof token !== "string" || token.trim().length < 8) {
    return { ok: false, reason: "Missing or malformed Turnstile verification token." };
  }
  const cleanSecret = secretKey?.trim() ?? "";
  if (cleanSecret.length === 0) {
    // Demo mode without a configured Turnstile secret still requires a non-empty challenge token.
    return { ok: true };
  }

  const form = new URLSearchParams();
  form.set("secret", cleanSecret);
  form.set("response", token.trim());
  if (remoteIp) {
    form.set("remoteip", remoteIp);
  }

  try {
    const res = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    if (!res.ok) {
      return { ok: false, reason: `Turnstile verification failed with HTTP ${res.status}.` };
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
    return { ok: false, reason: "Turnstile challenge was rejected." };
  } catch {
    return { ok: false, reason: "Turnstile verification service could not be reached." };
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

interface PendingTokenRow {
  readonly id: string;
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
  if (cleanToken.length < 16) {
    return Response.json({ ok: false, error: "Invalid verification token." }, { status: 400 });
  }

  const tokenHash = await sha256Hex(cleanToken);
  const row = await env.DB
    .prepare(
      "SELECT id, target_id, rater_hash, score, criteria_json, expires_at, used_at FROM rating_tokens WHERE token_hash = ?",
    )
    .bind(tokenHash)
    .first<PendingTokenRow>();

  if (!row) {
    return Response.json({ ok: false, error: "Verification token was not found." }, { status: 404 });
  }
  if (row.used_at !== null) {
    return Response.json({ ok: false, error: "Verification token has already been used." }, { status: 409 });
  }
  if (Date.parse(row.expires_at) <= Date.parse(nowIso)) {
    return Response.json({ ok: false, error: "Verification token has expired." }, { status: 410 });
  }

  const markUsed = await env.DB
    .prepare("UPDATE rating_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL")
    .bind(nowIso, row.id)
    .run();
  if ((markUsed.meta?.changes ?? 0) === 0) {
    return Response.json({ ok: false, error: "Verification token has already been used." }, { status: 409 });
  }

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
    .bind(ratingId, row.target_id, row.rater_hash, row.score, row.criteria_json, nowIso, nowIso)
    .run();

  await recomputeAggregates(env.DB, karmaConfig, nowIso);

  return Response.json({
    ok: true,
    status: "verified",
    targetId: row.target_id,
    verifiedAt: nowIso,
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

  if (request.method === "GET") {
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
    return confirmOneClickToken(record["token"], env, karmaConfig, nowIso);
  }

  const targetId = typeof record["targetId"] === "string" ? record["targetId"].trim() : "";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(targetId)) {
    return Response.json({ ok: false, error: "Valid kebab-case targetId is required." }, { status: 400 });
  }

  if (!isValidEmailSyntax(record["email"])) {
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
    env.TURNSTILE_SECRET_KEY,
    request.headers.get("CF-Connecting-IP"),
    fetchImpl,
  );
  if (!turnstile.ok) {
    return Response.json({ ok: false, error: turnstile.reason ?? "Turnstile check failed." }, { status: 403 });
  }

  const exists = await entityExists(env.DB, targetId);
  if (!exists) {
    return Response.json({ ok: false, error: `Unknown directory entity: ${targetId}` }, { status: 404 });
  }

  const score = weightedCriterionScore(karmaConfig.criteria, criteria);
  const normalizedEmail = record["email"].trim().toLowerCase();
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

  if (env.EMAIL_WEBHOOK_URL) {
    await fetchImpl(env.EMAIL_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: normalizedEmail,
        subject: "Confirm your Leaderbeard rating",
        verifyUrl: `${siteBase}${verifyPath}`,
        targetId,
      }),
    });
  }

  const responsePayload: Record<string, unknown> = {
    ok: true,
    status: "pending_verification",
    targetId,
    expiresAt,
    message: "One-click email verification link dispatched; rating counts once confirmed.",
  };

  if (env.ALLOW_DEMO_TOKEN_PREVIEW === "true") {
    responsePayload["previewVerifyPath"] = verifyPath;
    responsePayload["previewToken"] = rawToken;
  }

  return Response.json(responsePayload, { status: 202 });
}
