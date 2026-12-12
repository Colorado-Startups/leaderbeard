// SPDX-License-Identifier: Apache-2.0
// Pure TypeScript 13-surface AI Desktop config path resolver and non-destructive merger.
// Zero Node builtins so browser/Tauri UI and Node tests share identical merge semantics.

import {
  AI_SURFACE_IDS,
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

export function isValidAiSurfaceId(raw: string): raw is AiSurfaceId {
  return (AI_SURFACE_IDS as readonly string[]).includes(raw);
}

/** Returns the default Linux config path (with ~ prefix when home-scoped). */
export function getLinuxDefaultConfigPath(surface: AiSurfaceId): string {
  switch (surface) {
    case "chatgpt":
      return "~/.codex/config.toml";
    case "claude":
      return "~/.config/Claude/claude_desktop_config.json";
    case "copilot":
      return "~/.config/Code/User/mcp.json";
    case "m365-copilot":
      return "~/.config/leaderbeard/m365-ai-plugin.json";
    case "grok-build":
      return "~/.grok/mcp.json";
    case "devin":
      return "~/.devin/mcp.json";
    case "opencode":
      return "~/.config/opencode/opencode.json";
    case "lm-studio":
      return "~/.lmstudio/mcp.json";
    case "antigravity":
      return "~/.gemini/antigravity/mcp_config.json";
    case "gemini":
      return "~/.gemini/settings.json";
    case "anythingllm":
      return "~/.config/anythingllm-desktop/storage/plugins/anythingllm_mcp_servers.json";
    case "goose":
      return "~/.config/goose/config.yaml";
    case "zed":
      return "~/.config/zed/settings.json";
  }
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

  const containerKey =
    surface === "copilot"
      ? "servers"
      : surface === "opencode"
        ? "mcp"
        : surface === "zed"
          ? "context_servers"
          : surface === "m365-copilot"
            ? null
            : "mcpServers";

  if (containerKey === null) {
    return `${JSON.stringify({ ...baseObj, ...snippetParsed }, null, 2)}\n`;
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
  serverName: string,
): string {
  const sectionHeader = `[mcp_servers.${serverName}]`;
  const blockLines = snippetContent.trimEnd().split(/\r?\n/);
  const lines = existingContent.trim().length > 0 ? existingContent.replace(/\r\n/g, "\n").split("\n") : [];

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

function mergeYamlGooseSurface(
  existingContent: string,
  snippetContent: string,
  serverName: string,
): string {
  const snippetLines = snippetContent.trimEnd().split(/\r?\n/);
  // Snippet starts with "extensions:" on line 0; entry starts at line 1 ("  <serverName>:").
  const entryLines = snippetLines.slice(1);
  const trimmed = existingContent.trim();
  if (!trimmed) {
    return `${snippetLines.join("\n")}\n`;
  }

  const lines = existingContent.replace(/\r\n/g, "\n").split("\n");
  while (lines.length > 0 && lines[lines.length - 1]?.trim() === "") {
    lines.pop();
  }

  const extIdx = lines.findIndex((line) => /^extensions\s*:/.test(line));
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
  const pkg = buildSurfaceConfig(options.surface, {
    ...options,
    serverName,
    endpointUrl,
  });

  let mergedContent: string;
  if (pkg.format === "json") {
    mergedContent = mergeJsonSurface(options.existingContent, pkg.content, pkg.id, serverName);
  } else if (pkg.format === "toml") {
    mergedContent = mergeTomlSurface(options.existingContent, pkg.content, serverName);
  } else {
    mergedContent = mergeYamlGooseSurface(options.existingContent, pkg.content, serverName);
  }

  return {
    surface: pkg.id,
    serverName,
    format: pkg.format,
    mergedContent,
  };
}
