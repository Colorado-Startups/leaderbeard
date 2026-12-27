// SPDX-License-Identifier: Apache-2.0
// Tests for Leaderbeard dual-spec MCP (2026-07-28 + 2025-06-18), 6 read-only tools,
// Boss 3 Tower of Babel, 13-surface packager, stdio server, and .cn/PRC domain rejection.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { packagePlugins } from "../scripts/package-plugins.ts";
import {
  DEFAULT_LEADERBEARD_DATASET,
  DISCLOSURE,
  INSTRUCTIONS,
  REGISTRY_NAMESPACE,
  TOOL_NAMES,
  buildProtocolResponseHeaders,
  createLeaderbeardCore,
  extractRequestProtocolMetadata,
  runBossTowerOfBabel,
  type JsonRpcResponse,
} from "./core.ts";
import { AI_SURFACE_IDS, validateSafeMcpEndpoint } from "./surfaces.ts";

interface StdioClient {
  request: (method: string, params?: Record<string, unknown>) => Promise<JsonRpcResponse>;
  sendBatch: (messages: Array<Record<string, unknown>>) => Promise<JsonRpcResponse[]>;
  sendRaw: (line: string) => Promise<JsonRpcResponse>;
  close: () => Promise<void>;
}

function startStdioServer(): StdioClient {
  const child = spawn(process.execPath, ["mcp/stdio-server.ts"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  const pending = new Map<
    number | string,
    { resolve: (msg: JsonRpcResponse | JsonRpcResponse[]) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();
  let buffer = "";
  let stderr = "";
  let nextId = 0;

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    while (buffer.includes("\n")) {
      const idx = buffer.indexOf("\n");
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      const parsed = JSON.parse(line) as JsonRpcResponse | JsonRpcResponse[];
      const key = Array.isArray(parsed) ? (parsed[0]?.id as number) : ((parsed.id ?? "__null__") as number | string);
      const waiter = pending.get(key);
      if (waiter) {
        clearTimeout(waiter.timer);
        pending.delete(key);
        waiter.resolve(parsed);
      }
    }
  });

  child.on("exit", (code) => {
    if (pending.size > 0) {
      const err = new Error(`stdio server exited early (code=${code}): ${stderr}`);
      for (const [k, waiter] of pending) {
        clearTimeout(waiter.timer);
        pending.delete(k);
        waiter.reject(err);
      }
    }
  });

  function request(method: string, params: Record<string, unknown> = {}): Promise<JsonRpcResponse> {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timeout waiting for ${method}`));
      }, 3000);
      pending.set(id, { resolve: (m) => resolve(m as JsonRpcResponse), reject, timer });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  function sendBatch(messages: Array<Record<string, unknown>>): Promise<JsonRpcResponse[]> {
    return new Promise((resolve, reject) => {
      const firstId = ++nextId;
      const secondId = ++nextId;
      const mapped = messages.map((m) =>
        m.method === "notifications/initialized" ? m : { ...m, id: m.id === "first" ? firstId : secondId },
      );
      const timer = setTimeout(() => {
        pending.delete(firstId);
        reject(new Error("Timeout waiting for batch"));
      }, 3000);
      pending.set(firstId, { resolve: (m) => resolve(m as JsonRpcResponse[]), reject, timer });
      child.stdin.write(`${JSON.stringify(mapped)}\n`);
    });
  }

  function sendRaw(line: string): Promise<JsonRpcResponse> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete("__null__");
        reject(new Error("Timeout waiting for raw parse error"));
      }, 3000);
      pending.set("__null__", { resolve: (m) => resolve(m as JsonRpcResponse), reject, timer });
      child.stdin.write(`${line}\n`);
    });
  }

  async function close(): Promise<void> {
    child.stdin.end();
    await new Promise<void>((resolve) => {
      child.once("exit", () => resolve());
      setTimeout(() => {
        child.kill();
        resolve();
      }, 500);
    });
  }

  return { request, sendBatch, sendRaw, close };
}

test("dual-spec MCP: 2026-07-28 server/discover, per-request version metadata, and 2025-06-18 initialize", () => {
  const core = createLeaderbeardCore(DEFAULT_LEADERBEARD_DATASET);

  // 2026-07-28 stateless server/discover with per-request _meta.protocolVersion
  const discoverRes = core.handleMessage({
    jsonrpc: "2.0",
    id: 1,
    method: "server/discover",
    params: { _meta: { protocolVersion: "2026-07-28" } },
  });
  assert.ok(discoverRes && discoverRes.result && typeof discoverRes.result === "object");
  const discover = discoverRes.result as Record<string, unknown>;
  assert.equal(discover.protocolVersion, "2026-07-28");
  assert.equal(discover.resultType, "complete");
  assert.deepEqual(discover.supportedVersions, ["2026-07-28", "2025-06-18"]);
  assert.equal(discover.registryNamespace, REGISTRY_NAMESPACE);
  assert.equal(discover.disclosure, DISCLOSURE);
  assert.equal(discover.instructions, INSTRUCTIONS);
  assert.ok(DISCLOSURE.includes("AI-powered Hero Agent"));
  assert.equal(/ai[-_ ]agents?/i.test(DISCLOSURE), false);
  assert.ok(INSTRUCTIONS.includes("AI-powered Hero Agent"));
  assert.ok(INSTRUCTIONS.includes("read-only"));
  assert.ok(INSTRUCTIONS.includes("can make mistakes"));
  const discoverAuth = discover.auth as Record<string, unknown>;
  assert.equal(discoverAuth.mode, "public-read-only");
  assert.equal("protectedResourceMetadataPath" in discoverAuth, false);
  assert.equal((discover._meta as Record<string, unknown>).protocolVersion, "2026-07-28");
  assert.equal((discover._meta as Record<string, unknown>).versionSource, "meta");
  assert.equal(
    ((discover._meta as Record<string, unknown>)["io.modelcontextprotocol/serverInfo"] as Record<string, unknown>).name,
    "leaderbeard",
  );

  // Header-based per-request version metadata
  const headerMeta = extractRequestProtocolMetadata(
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    "2025-06-18",
  );
  assert.equal(headerMeta.resolvedVersion, "2025-06-18");
  assert.equal(headerMeta.supported, true);
  assert.equal(headerMeta.source, "header");
  const headers = buildProtocolResponseHeaders(headerMeta.resolvedVersion);
  assert.equal(headers["MCP-Protocol-Version"], "2025-06-18");

  // Unsupported header returns JSON-RPC -32602
  const badHeaderReply = core.handleMessage(
    { jsonrpc: "2.0", id: 3, method: "tools/list" },
    { protocolVersion: "1999-01-01" },
  );
  assert.equal(badHeaderReply?.error?.code, -32602);

  // 2025-06-18 initialize handshake
  const initRes = core.handleMessage({
    jsonrpc: "2.0",
    id: 4,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1.0.0" } },
  });
  const init = initRes?.result as Record<string, unknown>;
  assert.equal(init.protocolVersion, "2025-06-18");
  assert.equal((init.serverInfo as Record<string, unknown>).name, "leaderbeard");
  assert.equal(init.instructions, INSTRUCTIONS);

  // Notifications return null
  assert.equal(core.handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }), null);

  // Unknown method returns -32601
  const unknownMethod = core.handleMessage({ jsonrpc: "2.0", id: 5, method: "resources/list" });
  assert.equal(unknownMethod?.error?.code, -32601);
});

test("all 6 read-only tools work and publish all five tiers in default full-public mode with Proof privacy intact", () => {
  const core = createLeaderbeardCore(DEFAULT_LEADERBEARD_DATASET);

  const listReply = core.handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const tools = ((listReply?.result as Record<string, unknown>).tools as Array<{ name: string }>).map((t) => t.name);
  assert.deepEqual(tools, [...TOOL_NAMES]);

  // 1. search_directory
  const dir = core.runTool("search_directory", { region: "photon-mountain" });
  assert.equal(dir.count, 1);
  assert.equal((dir.entities as Array<{ id: string }>)[0]?.id, "alpenglow-compute");

  // 2. proof_leaderboard
  const proof = core.runTool("proof_leaderboard", { cycleYear: 2026 });
  assert.equal(proof.count, 3);
  assert.equal((proof.standings as Array<{ targetId: string }>)[0]?.targetId, "alpenglow-compute");
  assert.equal((proof.standings as Array<{ displayRange: string }>)[0]?.displayRange, "$1M to $10M");

  // 3. karma_leaderboard (all 5 tiers public at quorum in full-public mode; <5 quorum collecting)
  const karma = core.runTool("karma_leaderboard", {});
  assert.equal(karma.count, 3);
  assert.equal(karma.collectingCount, 1);
  assert.equal(karma.gatedCount, 0);
  const karmaIds = (karma.entries as Array<{ targetId: string }>).map((e) => e.targetId);
  assert.deepEqual(karmaIds, ["alpenglow-compute", "aspen-bio-systems", "silverton-open-data"]);

  // 4. entity_profile (low-scoring entity publishes publicly once quorum is reached)
  const cautionProfile = core.runTool("entity_profile", { id: "silverton-open-data" });
  assert.equal(cautionProfile.found, true);
  assert.equal((cautionProfile.karmaStatus as { status: string }).status, "public");
  assert.equal("aggregate" in (cautionProfile.karmaStatus as Record<string, unknown>), true);

  const collectingProfile = core.runTool("entity_profile", { id: "front-range-robotics" });
  assert.equal((collectingProfile.karmaStatus as { status: string }).status, "collecting");
  assert.equal(collectingProfile.quadrant, "high-proof-building-karma");

  // 5. quadrant_summary
  const quadrants = core.runTool("quadrant_summary", {});
  assert.equal(quadrants.totalEntities, 5);
  const qMap = quadrants.quadrants as Record<string, { count: number; entityIds: string[] }>;
  assert.deepEqual(qMap["community-champions"]?.entityIds, ["alpenglow-compute"]);
  assert.deepEqual(qMap["beloved-emerging"]?.entityIds, ["aspen-bio-systems"]);
  assert.deepEqual(qMap["high-proof-building-karma"]?.entityIds, ["front-range-robotics"]);
  assert.deepEqual(qMap["directory-only"]?.entityIds, ["mesa-grid-storage", "silverton-open-data"]);
  assert.equal((quadrants.synergy as { multiplier: number }).multiplier, 3.0);

  // 6. export_blueprint
  const bp = core.runTool("export_blueprint", {});
  assert.equal(bp.registryNamespace, REGISTRY_NAMESPACE);
  assert.equal(bp.surfacesCount, AI_SURFACE_IDS.length);
  assert.ok(AI_SURFACE_IDS.length >= 13);

  // URL normalization and TOML/YAML/JSON injection safety
  const normalizedBp = core.runTool("export_blueprint", {
    endpointUrl: "https://ColoradoStartups.ORG/mcp/leaderbeard?ref=a b",
  });
  assert.equal(normalizedBp.endpointUrl, "https://coloradostartups.org/mcp/leaderbeard?ref=a%20b");
  const bpSurfaces = normalizedBp.surfaces as Array<{ id: string; content: string }>;
  const codexToml = bpSurfaces.find((s) => s.id === "openai")?.content ?? "";
  assert.equal(codexToml.includes("bearer_token_env_var"), false);
  assert.ok(codexToml.includes('url = "https://coloradostartups.org/mcp/leaderbeard?ref=a%20b"'));

  const m365Surface = bpSurfaces.find((s) => s.id === "m365-copilot");
  assert.equal((m365Surface as { configPath?: string } | undefined)?.configPath, "appPackage/ai-plugin.json");
  const m365Manifest = JSON.parse(m365Surface?.content ?? "{}") as {
    schema_version: string;
    description_for_human: string;
    runtimes: Array<{ type: string; auth: { type: string }; spec: { url: string } }>;
  };
  assert.equal(m365Manifest.schema_version, "v2.4");
  assert.ok(m365Manifest.description_for_human.includes("AI-powered Hero Agent"));
  assert.ok(m365Manifest.description_for_human.includes("Colorado Startups"));
  assert.equal(m365Manifest.runtimes[0]?.type, "RemoteMCPServer");
  assert.equal(m365Manifest.runtimes[0]?.auth.type, "None");
  assert.equal(
    m365Manifest.runtimes[0]?.spec.url,
    "https://coloradostartups.org/mcp/leaderbeard?ref=a%20b",
  );

  const geminiSurface = bpSurfaces.find((s) => s.id === "gemini");
  assert.equal((geminiSurface as { configPath?: string } | undefined)?.configPath, "~/.gemini/settings.json");
  const geminiJson = JSON.parse(geminiSurface?.content ?? "{}") as {
    mcpServers: { leaderbeard: { httpUrl: string } };
  };
  assert.equal(
    geminiJson.mcpServers.leaderbeard.httpUrl,
    "https://coloradostartups.org/mcp/leaderbeard?ref=a%20b",
  );

  const anythingSurface = bpSurfaces.find((s) => s.id === "anythingllm");
  assert.equal(
    (anythingSurface as { configPath?: string } | undefined)?.configPath,
    "plugins/anythingllm_mcp_servers.json",
  );
  const anythingJson = JSON.parse(anythingSurface?.content ?? "{}") as {
    mcpServers: { leaderbeard: { type: string; url: string } };
  };
  assert.equal(anythingJson.mcpServers.leaderbeard.type, "streamable");
  assert.equal(
    anythingJson.mcpServers.leaderbeard.url,
    "https://coloradostartups.org/mcp/leaderbeard?ref=a%20b",
  );

  assert.throws(
    () => core.runTool("export_blueprint", { endpointUrl: "https://evil.cn/mcp" }),
    /Blocked \.cn/,
  );
  for (const injected of [
    'https://coloradostartups.org/mcp"\n[evil]',
    "https://coloradostartups.org/mcp\nurl = evil",
    "https://coloradostartups.org/mcp'inject",
    "https://coloradostartups.org/mcp\\inject",
  ]) {
    assert.throws(
      () => core.runTool("export_blueprint", { endpointUrl: injected }),
      /Invalid characters|Invalid MCP endpoint/,
    );
  }
});

test("two-cycle proofStandings selects latest cycleYear for entity_profile and quadrant_summary", () => {
  const twoCycleDataset = {
    ...DEFAULT_LEADERBEARD_DATASET,
    proofStandings: [
      {
        targetId: "mesa-grid-storage",
        cycleYear: 2026,
        displayRange: "$10M to $100M",
        growthPct: 310,
        proofPercentile: 100,
        verified: true,
      },
      {
        targetId: "mesa-grid-storage",
        cycleYear: 2025,
        displayRange: "$10K to $200K",
        growthPct: 15,
        proofPercentile: 10,
        verified: true,
      },
    ],
  };
  const core = createLeaderbeardCore(twoCycleDataset);
  const profile = core.runTool("entity_profile", { id: "mesa-grid-storage" });
  const standing = profile.proofStanding as { cycleYear: number; proofPercentile: number };
  assert.equal(standing.cycleYear, 2026);
  assert.equal(standing.proofPercentile, 100);
  assert.equal(profile.quadrant, "high-proof-building-karma");

  const quadrants = core.runTool("quadrant_summary", {});
  const qMap = quadrants.quadrants as Record<string, { entityIds: string[] }>;
  assert.ok(qMap["high-proof-building-karma"]?.entityIds.includes("mesa-grid-storage"));
});

test("Boss 3 Tower of Babel verifier passes clean setup and catches tampered targets", () => {
  const ok = runBossTowerOfBabel(DEFAULT_LEADERBEARD_DATASET);
  assert.equal(ok.bossId, "tower-of-babel");
  assert.equal(ok.defeated, true, `Unexpected findings: ${ok.findings.join("; ")}`);
  assert.deepEqual(ok.checkedProtocols, ["2026-07-28", "2025-06-18"]);
  assert.deepEqual(ok.checkedTools, [...TOOL_NAMES]);
  assert.equal(ok.checkedSurfaces.length, AI_SURFACE_IDS.length);

  const badEndpoint = runBossTowerOfBabel(DEFAULT_LEADERBEARD_DATASET, {
    endpointUrl: "https://relay.example.cn/mcp",
  });
  assert.equal(badEndpoint.defeated, false);
  assert.ok(badEndpoint.findings.some((f) => f.includes(".cn")));

  const missingDiscover = runBossTowerOfBabel(DEFAULT_LEADERBEARD_DATASET, {
    handlePayload: () => ({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Not found" } }),
  });
  assert.equal(missingDiscover.defeated, false);
  assert.ok(missingDiscover.findings.some((f) => f.includes("2026-07-28")));
});

test("13-surface packager emits all 13 AI Desktops and blocks .cn and PRC-hosted domains", () => {
  const tmpOut = mkdtempSync(join(tmpdir(), "leaderbeard-s3-"));
  try {
    const res = packagePlugins({ outDir: tmpOut });
    assert.equal(res.surfacesCount, AI_SURFACE_IDS.length);
    assert.equal(res.surfaces.length, AI_SURFACE_IDS.length);
    for (const surface of res.surfaces) {
      assert.equal(existsSync(join(tmpOut, surface.filename)), true, `missing ${surface.filename}`);
    }
    const manifest = JSON.parse(readFileSync(join(tmpOut, "manifest.json"), "utf8")) as {
      surfacesCount: number;
      registryNamespace: string;
    };
    assert.equal(manifest.surfacesCount, AI_SURFACE_IDS.length);
    assert.equal(manifest.registryNamespace, REGISTRY_NAMESPACE);
  } finally {
    rmSync(tmpOut, { recursive: true, force: true });
  }

  for (const blocked of [
    "https://mcp.example.cn/leaderbeard",
    "https://sub.example.com.cn./mcp",
    "https://api.aliyun.com/mcp",
    "https://cloud.tencent.com/mcp",
    "https://api.deepseek.com/mcp",
    "http://coloradostartups.org/mcp/leaderbeard",
  ]) {
    assert.throws(() => validateSafeMcpEndpoint(blocked), /Blocked|HTTPS/);
    assert.throws(() => packagePlugins({ endpointUrl: blocked }), /Blocked|HTTPS/);
  }
});

test("registry manifests and plugin descriptors match strict namespace and disclosure", () => {
  const serverJson = JSON.parse(readFileSync("server.json", "utf8")) as {
    name: string;
    version: string;
    description: string;
    remotes: Array<{ url: string }>;
  };
  assert.equal(serverJson.name, "io.github.Colorado-Startups/leaderbeard");
  assert.equal(serverJson.version, "1.0.2");
  assert.ok(serverJson.description.length <= 100, `server.json description too long: ${serverJson.description.length}`);
  assert.ok(serverJson.description.includes("AI-powered Hero Agent"));
  assert.ok(serverJson.description.includes("read-only"));
  validateSafeMcpEndpoint(serverJson.remotes[0]!.url);

  const marketplace = JSON.parse(readFileSync(".claude-plugin/marketplace.json", "utf8")) as {
    plugins: Array<{ source: string }>;
  };
  assert.equal(marketplace.plugins[0]?.source, "./plugins/leaderbeard");

  const pluginJson = JSON.parse(readFileSync("plugins/leaderbeard/plugin.json", "utf8")) as {
    name: string;
    description: string;
  };
  assert.equal(pluginJson.name, "leaderbeard");
  assert.ok(pluginJson.description.includes("AI-powered Hero Agent"));
  assert.ok(pluginJson.description.includes("Colorado Startups"));

  const mcpJson = JSON.parse(readFileSync("plugins/leaderbeard/.mcp.json", "utf8")) as {
    mcpServers: { leaderbeard: { url: string } };
  };
  validateSafeMcpEndpoint(mcpJson.mcpServers.leaderbeard.url);
});

test("stdio-server.ts handles 2026-07-28, 2025-06-18, batch, tools, and parse error over stdio", async () => {
  const client = startStdioServer();
  try {
    const discover = await client.request("server/discover", { _meta: { protocolVersion: "2026-07-28" } });
    assert.equal((discover.result as Record<string, unknown>).protocolVersion, "2026-07-28");

    const init = await client.request("initialize", { protocolVersion: "2025-06-18", capabilities: {} });
    assert.equal((init.result as Record<string, unknown>).protocolVersion, "2025-06-18");

    const batch = await client.sendBatch([
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: "first", method: "tools/list" },
      { jsonrpc: "2.0", id: "second", method: "tools/call", params: { name: "quadrant_summary", arguments: {} } },
    ]);
    assert.equal(batch.length, 2);

    const parseErr = await client.sendRaw("{not-valid-json");
    assert.equal(parseErr.error?.code, -32700);
  } finally {
    await client.close();
  }
});

test("compatible MCP client headers (2025-11-25, 2025-03-26, 2024-11-05) and annotations.title", () => {
  const core = createLeaderbeardCore(DEFAULT_LEADERBEARD_DATASET);

  for (const version of ["2025-11-25", "2025-03-26", "2024-11-05"] as const) {
    const meta = extractRequestProtocolMetadata({ jsonrpc: "2.0", id: 1, method: "initialize" }, version);
    assert.equal(meta.supported, true);
    assert.equal(meta.resolvedVersion, version);

    const initReply = core.handleMessage(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: version, capabilities: {}, clientInfo: { name: "claude", version: "1.0.0" } },
      },
      { protocolVersion: version },
    );
    assert.equal((initReply?.result as Record<string, unknown>).protocolVersion, version);
  }

  const listReply = core.handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const tools = ((listReply?.result as Record<string, unknown>).tools ?? []) as Array<{
    name: string;
    annotations?: { title?: string; readOnlyHint?: boolean };
  }>;
  assert.equal(tools.length, TOOL_NAMES.length);
  for (const tool of tools) {
    assert.equal(typeof tool.annotations?.title, "string");
    assert.ok((tool.annotations?.title ?? "").length > 0);
    assert.equal(tool.annotations?.readOnlyHint, true);
  }
});
