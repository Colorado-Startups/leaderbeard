#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Leaderbeard is an AI agent and open-source leaderboard engine run by Colorado Startups.
// Offline, read-only dual-spec MCP over stdio (2026-07-28 + 2025-06-18).

import { readFileSync } from "node:fs";
import {
  DEFAULT_LEADERBEARD_DATASET,
  DISCLOSURE,
  createLeaderbeardCore,
  type LeaderbeardDataset,
} from "./core.ts";

function resolveBundlePath(argv: readonly string[]): string | null {
  const idx = argv.indexOf("--bundle");
  if (idx !== -1 && typeof argv[idx + 1] === "string" && argv[idx + 1]!.trim()) {
    return argv[idx + 1]!.trim();
  }
  const envPath = process.env.LEADERBEARD_BUNDLE?.trim();
  return envPath || null;
}

function loadDataset(): LeaderbeardDataset {
  const bundlePath = resolveBundlePath(process.argv.slice(2));
  if (!bundlePath) {
    return DEFAULT_LEADERBEARD_DATASET;
  }
  try {
    const raw = readFileSync(bundlePath, "utf8");
    const parsed = JSON.parse(raw) as LeaderbeardDataset;
    if (!parsed || !parsed.config || !Array.isArray(parsed.entities)) {
      throw new Error("Invalid Leaderbeard dataset shape");
    }
    return parsed;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error(`${DISCLOSURE} Failed to load dataset from ${bundlePath}: ${detail}`);
    process.exit(1);
  }
}

export function startStdioServer(): void {
  const core = createLeaderbeardCore(loadDataset());

  function processLine(rawLine: string): void {
    const line = rawLine.trim();
    if (!line) return;
    try {
      const message: unknown = JSON.parse(line);
      const reply = core.handlePayload(message);
      if (reply !== null) {
        process.stdout.write(`${JSON.stringify(reply)}\n`);
      }
    } catch {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`,
      );
    }
  }

  let buffer = Buffer.alloc(0);
  process.stdin.on("data", (chunk: Buffer | string) => {
    const piece = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    buffer = Buffer.concat([buffer, piece]);
    while (true) {
      const end = buffer.indexOf("\n");
      if (end === -1) break;
      const line = buffer.subarray(0, end).toString("utf8");
      buffer = buffer.subarray(end + 1);
      processLine(line);
    }
  });

  process.stdin.on("end", () => {
    if (buffer.length > 0) {
      processLine(buffer.toString("utf8"));
      buffer = Buffer.alloc(0);
    }
  });
}

const isRunningUnderNodeTest = process.execArgv.some((arg) => arg === "--test" || arg.startsWith("--test-"));
if (!isRunningUnderNodeTest) {
  startStdioServer();
}
