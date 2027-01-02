// SPDX-License-Identifier: Apache-2.0
// Pure TypeScript 13-surface AI Desktop config path resolver and non-destructive merger.
// Zero Node builtins so browser/Tauri UI and Node tests share identical merge semantics.

import { getClient, type RemoteConfigKind } from "@colorado-startups/character-kit/registry";
import {
  buildSurfaceConfig,
  DEFAULT_MCP_URL,
  validateSafeMcpEndpoint,
  type AiSurfaceId,
  type SurfaceBuildOptions,
} from "../../mcp/surfaces.ts";

export interface MergeSurfaceOptions extends SurfaceBuildOptions {
  readonly surface: AiSurfaceId;
  readonly existingContent: string;
}

export interface MergeSurfaceResult {
  readonly surface: AiSurfaceId;
  readonly serverName: string;
  readonly format: "json" | "toml" | "yaml";
  readonly mergedContent: string;
}

const SERVER_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function assertValidServerName(serverName: string): string {
  if (!SERVER_NAME_RE.test(serverName)) {
    throw new Error(
      `Invalid MCP server name "${serverName}": use 1 to 64 lowercase letters, digits, hyphens, or underscores.`,
    );
  }
  return serverName;
}

const LINUX_PATH_OVERRIDES: Readonly<Record<string, string>> = {
  claude: "~/.config/Claude/claude_desktop_config.json",
  "github-copilot": "~/.config/Code/User/mcp.json",
  "m365-copilot": "~/.config/leaderbeard/m365-ai-plugin.json",
  gemini: "~/.gemini/settings.json",
  anythingllm: "~/.config/anythingllm-desktop/storage/plugins/anythingllm_mcp_servers.json",
};

const CONTAINER_KEY_BY_KIND: Readonly<Record<RemoteConfigKind, string>> = {
  mcpServers: "mcpServers",
  mcpServersHttp: "mcpServers",
  windsurfServerUrl: "mcpServers",
  geminiHttpUrl: "mcpServers",
  clineStreamableHttp: "mcpServers",
  anythingllmMcp: "mcpServers",
  zedContextServers: "context_servers",
  opencodeMcp: "mcp",
  openclawMcp: "mcp",
  vscodeServers: "servers",
  tomlMcpServers: "mcpServers",
  vibeTomlArray: "mcpServers",
  gooseYaml: "mcpServers",
  hermesYaml: "mcpServers",
  continueYaml: "mcpServers",
};

export function isValidAiSurfaceId(raw: string): raw is AiSurfaceId {
  return getClient(raw) !== null;
}

/** Returns the default Linux config path (with ~ prefix when home-scoped). */
export function getLinuxDefaultConfigPath(surface: AiSurfaceId): string {
  const normalized = String(surface || "").trim().toLowerCase();
  const directOverride = LINUX_PATH_OVERRIDES[normalized];
  if (directOverride) {
    return directOverride;
  }
  const client = getClient(normalized);
  if (!client) {
    throw new Error(`Unknown AI Desktop surface: ${surface}`);
  }
  const override = LINUX_PATH_OVERRIDES[client.id];
  if (override) {
    return override;
  }
  return client.configPath.startsWith("~/") ? client.configPath : `~/${client.configPath}`;
}

/** Expands a ~ home path against homeDir and rejects relative or .. traversal paths. */
export function resolveSafeHomePath(rawPath: string, homeDir: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new Error("Target config path must not be empty.");
  }
  if (trimmed.includes("\0")) {
    throw new Error("Target config path contains a null byte.");
  }
  const normalizedHome = homeDir.replace(/\/+$/, "");
  if (!normalizedHome.startsWith("/")) {
    throw new Error(`Home directory must be an absolute path: ${homeDir}`);
  }
  let expanded: string;
  if (trimmed === "~") {
    throw new Error("Target config path must reference a file, not the home directory itself.");
  } else if (trimmed.startsWith("~/")) {
    expanded = `${normalizedHome}/${trimmed.slice(2)}`;
  } else if (trimmed.startsWith("/")) {
    expanded = trimmed;
  } else {
    throw new Error(`Target config path must be absolute or start with ~/: ${rawPath}`);
  }

  const segments = expanded.split("/").filter((s) => s.length > 0);
  if (segments.length === 0) {
    throw new Error("Target config path must not be filesystem root.");
  }
  for (const seg of segments) {
    if (seg === "." || seg === "..") {
      throw new Error(`Refusing path with dot or parent traversal segment (${seg}): ${rawPath}`);
    }
  }
  return `/${segments.join("/")}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeJsonSurface(
  existingContent: string,
  snippetContent: string,
  surface: AiSurfaceId,
  serverName: string,
): string {
  const snippetParsed: unknown = JSON.parse(snippetContent);
  if (!isPlainRecord(snippetParsed)) {
    throw new Error(`Generated JSON snippet for ${surface} is not an object.`);
  }

  const existingTrimmed = existingContent.trim();
  let baseObj: Record<string, unknown> = {};
  if (existingTrimmed.length > 0) {
    const parsed: unknown = JSON.parse(existingTrimmed);
    if (!isPlainRecord(parsed)) {
      throw new Error(`Existing config for ${surface} must be a JSON object.`);
    }
    baseObj = { ...parsed };
  }

  const normalized = String(surface || "").trim().toLowerCase();
  const client = getClient(normalized);
  if (!client) {
    throw new Error(`Unknown AI Desktop surface: ${surface}`);
  }
  const containerKey =
    normalized === "gemini" || normalized === "anythingllm"
      ? "mcpServers"
      : CONTAINER_KEY_BY_KIND[client.remoteConfigKind];

  if (!(containerKey in snippetParsed) && "runtimes" in snippetParsed) {
    return `${JSON.stringify({ ...baseObj, ...snippetParsed }, null, 2)}\n`;
  }

  if (client.remoteConfigKind === "openclawMcp") {
    const existingMcpRaw = baseObj["mcp"];
    if (existingMcpRaw !== undefined && !isPlainRecord(existingMcpRaw)) {
      throw new Error(`Existing mcp entry in ${surface} config must be a JSON object.`);
    }
    const existingMcp: Record<string, unknown> = existingMcpRaw ? { ...existingMcpRaw } : {};
    const existingServersRaw = existingMcp["servers"];
    if (existingServersRaw !== undefined && !isPlainRecord(existingServersRaw)) {
      throw new Error(`Existing mcp.servers entry in ${surface} config must be a JSON object.`);
    }
    const snippetMcp = snippetParsed["mcp"];
    const snippetServers = isPlainRecord(snippetMcp) ? snippetMcp["servers"] : undefined;
    if (!isPlainRecord(snippetServers) || !(serverName in snippetServers)) {
      throw new Error(`Snippet missing mcp.servers.${serverName} for ${surface}.`);
    }
    baseObj["mcp"] = {
      ...existingMcp,
      servers: {
        ...(existingServersRaw ?? {}),
        [serverName]: snippetServers[serverName],
      },
    };
    return `${JSON.stringify(baseObj, null, 2)}\n`;
  }

  const existingContainerRaw = baseObj[containerKey];
  if (existingContainerRaw !== undefined && !isPlainRecord(existingContainerRaw)) {
    throw new Error(`Existing ${containerKey} entry in ${surface} config must be a JSON object.`);
  }
  const snippetContainer = snippetParsed[containerKey];
  if (!isPlainRecord(snippetContainer) || !(serverName in snippetContainer)) {
    throw new Error(`Snippet missing ${containerKey}.${serverName} for ${surface}.`);
  }

  baseObj[containerKey] = {
    ...(existingContainerRaw ?? {}),
    [serverName]: snippetContainer[serverName],
  };
  return `${JSON.stringify(baseObj, null, 2)}\n`;
}

function mergeTomlSurface(
  existingContent: string,
  snippetContent: string,
  surface: AiSurfaceId,
  serverName: string,
): string {
  const client = getClient(String(surface || "").trim().toLowerCase());
  const blockLines = snippetContent.trimEnd().split(/\r?\n/);
  const lines = existingContent.trim().length > 0 ? existingContent.replace(/\r\n/g, "\n").split("\n") : [];

  if (client?.remoteConfigKind === "vibeTomlArray") {
    const nameRe = new RegExp(`^\\s*name\\s*=\\s*["']${serverName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']\\s*$`);
    let startIdx = -1;
    let endIdx = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if ((lines[i] ?? "").trim() !== "[[mcp_servers]]") continue;
      let j = i + 1;
      let matched = false;
      while (j < lines.length && !/^\s*\[/.test(lines[j] ?? "")) {
        if (nameRe.test(lines[j] ?? "")) matched = true;
        j += 1;
      }
      if (matched) {
        startIdx = i;
        endIdx = j;
        break;
      }
    }
    if (startIdx === -1) {
      while (lines.length > 0 && lines[lines.length - 1]?.trim() === "") {
        lines.pop();
      }
      const separator = lines.length > 0 ? [""] : [];
      return `${[...lines, ...separator, ...blockLines].join("\n")}\n`;
    }
    const nextLines = [...lines.slice(0, startIdx), ...blockLines, ...lines.slice(endIdx)];
    while (nextLines.length > 0 && nextLines[nextLines.length - 1]?.trim() === "") {
      nextLines.pop();
    }
    return `${nextLines.join("\n")}\n`;
  }

  const sectionHeader = `[mcp_servers.${serverName}]`;

  const startIdx = lines.findIndex((line) => line.trim() === sectionHeader);
  if (startIdx === -1) {
    while (lines.length > 0 && lines[lines.length - 1]?.trim() === "") {
      lines.pop();
    }
    const separator = lines.length > 0 ? [""] : [];
    return `${[...lines, ...separator, ...blockLines].join("\n")}\n`;
  }

  let endIdx = startIdx + 1;
  while (endIdx < lines.length && !/^\s*\[/.test(lines[endIdx] ?? "")) {
    endIdx += 1;
  }
  const nextLines = [...lines.slice(0, startIdx), ...blockLines, ...lines.slice(endIdx)];
  while (nextLines.length > 0 && nextLines[nextLines.length - 1]?.trim() === "") {
    nextLines.pop();
  }
  return `${nextLines.join("\n")}\n`;
}

function mergeYamlSurface(
  existingContent: string,
  snippetContent: string,
  surface: AiSurfaceId,
  serverName: string,
): string {
  const client = getClient(String(surface || "").trim().toLowerCase());
  const rootKey = client?.remoteConfigKind === "hermesYaml" ? "mcp_servers" : "extensions";
  const snippetLines = snippetContent.trimEnd().split(/\r?\n/);
  // Snippet starts with "<rootKey>:" on line 0; entry starts at line 1 ("  <serverName>:").
  const entryLines = snippetLines.slice(1);
  const trimmed = existingContent.trim();
  if (!trimmed) {
    return `${snippetLines.join("\n")}\n`;
  }

  const lines = existingContent.replace(/\r\n/g, "\n").split("\n");
  while (lines.length > 0 && lines[lines.length - 1]?.trim() === "") {
    lines.pop();
  }

  const rootHeaderRe = new RegExp(`^${rootKey}\\s*:`);
  const extIdx = lines.findIndex((line) => rootHeaderRe.test(line));
  if (extIdx === -1) {
    return `${[...lines, "", ...snippetLines].join("\n")}\n`;
  }

  let extEnd = extIdx + 1;
  while (extEnd < lines.length) {
    const line = lines[extEnd] ?? "";
    if (line.trim() !== "" && !/^\s+/.test(line)) break;
    extEnd += 1;
  }

  const entryHeaderRe = new RegExp(`^  ${serverName}:\\s*$`);
  let entryStart = -1;
  for (let i = extIdx + 1; i < extEnd; i += 1) {
    if (entryHeaderRe.test(lines[i] ?? "")) {
      entryStart = i;
      break;
    }
  }

  if (entryStart === -1) {
    const updated = [...lines.slice(0, extEnd), ...entryLines, ...lines.slice(extEnd)];
    return `${updated.join("\n")}\n`;
  }

  let entryEnd = entryStart + 1;
  while (entryEnd < extEnd) {
    const line = lines[entryEnd] ?? "";
    if (line.trim() !== "" && !/^    /.test(line)) break;
    entryEnd += 1;
  }

  const updated = [...lines.slice(0, entryStart), ...entryLines, ...lines.slice(entryEnd)];
  return `${updated.join("\n")}\n`;
}

/** Merges the validated MCP config snippet into existing config text without clobbering sibling entries. */
export function mergeDesktopConfigContent(options: MergeSurfaceOptions): MergeSurfaceResult {
  const serverName = assertValidServerName(options.serverName ?? "leaderbeard");
  const endpointUrl = validateSafeMcpEndpoint(options.endpointUrl ?? DEFAULT_MCP_URL).href;
  const client = getClient(options.surface);
  if (client?.configFormat === "portal" && client.id !== "m365-copilot") {
    throw new Error(`${client.name} uses manual connector setup and cannot be auto-merged into a local config file.`);
  }
  const pkg = buildSurfaceConfig(options.surface, {
    ...options,
    serverName,
    endpointUrl,
  });

  let mergedContent: string;
  if (pkg.format === "json") {
    mergedContent = mergeJsonSurface(options.existingContent, pkg.content, pkg.id, serverName);
  } else if (pkg.format === "toml") {
    mergedContent = mergeTomlSurface(options.existingContent, pkg.content, pkg.id, serverName);
  } else {
    mergedContent = mergeYamlSurface(options.existingContent, pkg.content, pkg.id, serverName);
  }

  return {
    surface: pkg.id,
    serverName,
    format: pkg.format,
    mergedContent,
  };
}
