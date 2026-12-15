#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Emits MCP configs for all 13+ AI Desktops while blocking .cn and PRC-hosted domains.

import { assertSafePublicUrl, buildZip } from "@colorado-startups/character-kit/pack";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DISCLOSURE, REGISTRY_NAMESPACE } from "../mcp/core.ts";
import {
  AI_SURFACE_IDS,
  DEFAULT_MCP_URL,
  buildAllSurfaceConfigs,
  validateSafeMcpEndpoint,
  type SurfacePackage,
} from "../mcp/surfaces.ts";

export interface PackagePluginsResult {
  readonly disclosure: string;
  readonly registryNamespace: string;
  readonly endpointUrl: string;
  readonly surfacesCount: number;
  readonly surfaces: readonly SurfacePackage[];
  readonly outDir?: string;
}

export function packagePlugins(options: { endpointUrl?: string; outDir?: string; repoRoot?: string } = {}): PackagePluginsResult {
  const endpointUrl = validateSafeMcpEndpoint(options.endpointUrl ?? DEFAULT_MCP_URL).href;
  const stdioArgs = options.repoRoot
    ? [join(options.repoRoot, "mcp", "stdio-server.ts")]
    : undefined;

  const surfaces = buildAllSurfaceConfigs({ endpointUrl, stdioArgs });
  if (surfaces.length < 13) {
    throw new Error(`Expected at least 13 AI Desktop surfaces, got ${surfaces.length}`);
  }

  if (options.outDir) {
    assertSafePublicUrl(endpointUrl);
    mkdirSync(options.outDir, { recursive: true });
    for (const surface of surfaces) {
      writeFileSync(join(options.outDir, surface.filename), surface.content, "utf8");
    }
    const manifest = {
      disclosure: DISCLOSURE,
      registryNamespace: REGISTRY_NAMESPACE,
      endpointUrl,
      surfacesCount: surfaces.length,
      surfaces: surfaces.map((s) => ({
        id: s.id,
        label: s.label,
        transport: s.transport,
        configPath: s.configPath,
        format: s.format,
        filename: s.filename,
      })),
    };
    const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
    writeFileSync(join(options.outDir, "manifest.json"), manifestJson, "utf8");
    writeFileSync(
      join(options.outDir, "leaderbeard-mcp-clients.zip"),
      buildZip([
        ...surfaces.map((s) => ({ path: s.filename, content: s.content })),
        { path: "manifest.json", content: manifestJson },
      ]),
    );
  }

  return {
    disclosure: DISCLOSURE,
    registryNamespace: REGISTRY_NAMESPACE,
    endpointUrl,
    surfacesCount: surfaces.length,
    surfaces,
    ...(options.outDir ? { outDir: options.outDir } : {}),
  };
}

export function runSelfCheck(): void {
  const pkg = packagePlugins({ endpointUrl: DEFAULT_MCP_URL });
  assert.ok(pkg.surfacesCount >= 13, "must emit at least 13 AI Desktop surfaces");
  assert.equal(pkg.surfaces.length, AI_SURFACE_IDS.length);
  assert.throws(() => packagePlugins({ endpointUrl: "https://mcp.example.cn/leaderbeard" }), /Blocked \.cn/);
  assert.throws(() => packagePlugins({ endpointUrl: "https://api.aliyun.com/mcp" }), /Blocked \.cn or PRC/);
  console.log(`package-plugins.ts check passed (${pkg.surfacesCount} surfaces, .cn/PRC rejection verified).`);
}

function getArgValue(argv: readonly string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  if (idx === -1) return undefined;
  const value = argv[idx + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes("--check")) {
    runSelfCheck();
    return;
  }
  const endpointUrl = getArgValue(argv, "--endpoint");
  const outDir = getArgValue(argv, "--out");
  const repoRoot = getArgValue(argv, "--repo-root");
  const result = packagePlugins({ endpointUrl, outDir, repoRoot });

  if (argv.includes("--json")) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }

  console.log(
    `Packaged ${result.surfacesCount} AI Desktop MCP configs for ${result.registryNamespace} (${result.endpointUrl})${outDir ? ` -> ${outDir}` : ""}.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
