// SPDX-License-Identifier: Apache-2.0
// Private D1 Proof ($) intake vault and 90-day raw submission purge handler.

import { formatProofRangeHours, formatProofRangeUsd, selectExpiredProofIds } from "../../src/proof.ts";
import type { RawProofSubmission } from "../../src/types.ts";
import { entityExists, resolveWorkerProofUnit, type D1Database, type WorkerEnv } from "./db.ts";
import { verifyTurnstileToken, type FetchLike } from "./ratings.ts";

interface ProofVaultRow {
  readonly id: string;
  readonly target_id: string;
  readonly cycle_year: number;
  readonly amount_usd: number;
  readonly amount_hours: number | null;
  readonly growth_pct: number | null;
  readonly private_notes: string;
  readonly submitted_at: string;
  readonly published_at: string | null;
  readonly purge_after: string | null;
  readonly verified: number;
}

export async function handleProofIntake(
  request: Request,
  env: WorkerEnv,
  nowIso: string = new Date().toISOString(),
  fetchImpl: FetchLike = fetch,
): Promise<Response> {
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
  const targetId = typeof record["targetId"] === "string" ? record["targetId"].trim() : "";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(targetId)) {
    return Response.json({ ok: false, error: "Valid kebab-case targetId is required." }, { status: 400 });
  }

  const cycleYear = record["cycleYear"];
  if (typeof cycleYear !== "number" || !Number.isInteger(cycleYear) || cycleYear < 2020 || cycleYear > 2035) {
    return Response.json({ ok: false, error: "cycleYear must be an integer between 2020 and 2035." }, { status: 400 });
  }

  const proofUnit = resolveWorkerProofUnit(env.TOPIC);
  const rawHours = record["amountHours"];
  let amountHours: number | null = null;
  if (rawHours !== undefined && rawHours !== null) {
    if (typeof rawHours !== "number" || !Number.isFinite(rawHours) || rawHours < 0) {
      return Response.json({ ok: false, error: "amountHours must be a nonnegative number." }, { status: 400 });
    }
    amountHours = rawHours;
  } else if (proofUnit === "hours") {
    return Response.json({ ok: false, error: "amountHours must be a nonnegative number." }, { status: 400 });
  }

  const rawUsd = record["amountUsd"];
  let amountUsd = 0;
  if (rawUsd !== undefined && rawUsd !== null) {
    if (typeof rawUsd !== "number" || !Number.isFinite(rawUsd) || rawUsd < 0) {
      return Response.json({ ok: false, error: "amountUsd must be a nonnegative number." }, { status: 400 });
    }
    amountUsd = rawUsd;
  } else if (proofUnit !== "hours") {
    return Response.json({ ok: false, error: "amountUsd must be a nonnegative number." }, { status: 400 });
  }

  const rawGrowth = record["growthPct"];
  let growthPct: number | null = null;
  if (rawGrowth !== undefined && rawGrowth !== null) {
    if (typeof rawGrowth !== "number" || !Number.isFinite(rawGrowth)) {
      return Response.json({ ok: false, error: "growthPct must be null or a finite number." }, { status: 400 });
    }
    growthPct = rawGrowth;
  }

  const rawNotes = record["privateNotes"];
  const privateNotes = typeof rawNotes === "string" ? rawNotes.trim() : "";
  if (privateNotes.length > 2000) {
    return Response.json({ ok: false, error: "privateNotes must be 2000 characters or fewer." }, { status: 400 });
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

  const exists = await entityExists(env.DB, targetId);
  if (!exists) {
    return Response.json({ ok: false, error: `Unknown directory entity: ${targetId}` }, { status: 404 });
  }

  const submissionId = crypto.randomUUID();
  await env.DB
    .prepare(
      `INSERT INTO proof_submissions (
        id, target_id, cycle_year, amount_usd, amount_hours, proof_unit, growth_pct, private_notes, submitted_at, published_at, purge_after, verified
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0)`,
    )
    .bind(submissionId, targetId, cycleYear, amountUsd, amountHours, proofUnit, growthPct, privateNotes, nowIso)
    .run();

  const displayRange =
    proofUnit === "hours" && amountHours !== null
      ? formatProofRangeHours(amountHours)
      : formatProofRangeUsd(amountUsd);

  return Response.json(
    {
      ok: true,
      id: submissionId,
      targetId,
      cycleYear,
      status: "stored_in_private_vault",
      displayRange,
      rawPurgeDays: 90,
    },
    { status: 201 },
  );
}

export interface PurgeSummary {
  readonly purgedProofCount: number;
  readonly purgedProofIds: readonly string[];
  readonly purgedTokensCount: number;
}

/** Deletes raw Proof submissions past their 90-day post-publish purge deadline while keeping public aggregates intact. */
export async function purgeExpiredProofSubmissions(
  db: D1Database,
  nowIso: string = new Date().toISOString(),
): Promise<PurgeSummary> {
  const rowsRes = await db
    .prepare(
      `SELECT id, target_id, cycle_year, amount_usd, amount_hours, growth_pct, private_notes, submitted_at, published_at, purge_after, verified
       FROM proof_submissions
       WHERE purge_after IS NOT NULL OR published_at IS NOT NULL`,
    )
    .all<ProofVaultRow>();

  const submissions: RawProofSubmission[] = rowsRes.results.map((r) => ({
    id: r.id,
    targetId: r.target_id,
    cycleYear: r.cycle_year,
    amountUsd: r.amount_usd,
    ...(r.amount_hours !== null && r.amount_hours !== undefined ? { amountHours: r.amount_hours } : {}),
    growthPct: r.growth_pct,
    privateNotes: r.private_notes,
    submittedAt: r.submitted_at,
    publishedAt: r.published_at,
    purgeAfter: r.purge_after,
    verified: r.verified === 1,
  }));

  const expiredIds = selectExpiredProofIds(submissions, nowIso, 90);
  if (expiredIds.length > 0) {
    const deletes = expiredIds.map((id) =>
      db.prepare("DELETE FROM proof_submissions WHERE id = ?").bind(id),
    );
    await db.batch(deletes);
  }

  const tokenCleanup = await db
    .prepare("DELETE FROM rating_tokens WHERE expires_at <= ? OR used_at IS NOT NULL")
    .bind(nowIso)
    .run();

  return {
    purgedProofCount: expiredIds.length,
    purgedProofIds: expiredIds,
    purgedTokensCount: tokenCleanup.meta?.changes ?? 0,
  };
}
