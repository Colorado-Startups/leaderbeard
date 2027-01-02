// SPDX-License-Identifier: Apache-2.0
// Pure AI Desktop config packager and .cn / PRC-hosted domain blocker backed by @colorado-startups/character-kit/registry.
// Zero Node builtins or import.meta.url so Workerd and Node share one module.

import {
  AI_CLIENTS,
  PRC_BLOCKED_DOMAINS,
  getClient,
  isAllowedAiClient,
  renderClientRecipe,
} from "@colorado-startups/character-kit/registry";

export const DEFAULT_MCP_URL = "https://coloradostartups.org/mcp/leaderbeard" as const;

const PLACEHOLDER_MCP_URL = "https://mcp.invalid/mcp-placeholder" as const;

const surfaceIds = [...new Set([...AI_CLIENTS.map((client) => client.id), "gemini", "anythingllm"])];
if (surfaceIds.length === 0) {
  throw new Error("@colorado-startups/character-kit/registry returned zero AI clients.");
}

export const AI_SURFACE_IDS = Object.freeze(surfaceIds) as readonly [string, ...string[]];

export type AiSurfaceId = (typeof AI_SURFACE_IDS)[number];

export interface SurfacePackage {
  readonly id: AiSurfaceId;
  readonly label: string;
  readonly transport: "streamable-http" | "stdio";
  readonly configPath: string;
  readonly format: "json" | "toml" | "yaml";
  readonly filename: string;
  readonly content: string;
}

export interface SurfaceBuildOptions {
  readonly endpointUrl?: string;
  readonly serverName?: string;
  readonly title?: string;
  readonly stdioCommand?: string;
  readonly stdioArgs?: readonly string[];
}

const EXTRA_PRC_DOMAINS: readonly string[] = [
  "bcebos.com",
  "qcloud.com",
  "huaweicloud.com",
  "zhipuai.com",
  "gitee.com",
];

const BLOCKED_PRC_DOMAINS: readonly string[] = Object.freeze([
  ...new Set([...PRC_BLOCKED_DOMAINS, ...EXTRA_PRC_DOMAINS]),
]);

const BANNED_AGGREGATOR_HOSTS: readonly string[] = [
  "crunchbase.com",
  "pitchbook.com",
  "cbinsights.com",
  "tracxn.com",
  "zoominfo.com",
  "owler.com",
  "apollo.io",
  "rocketreach.co",
  "linkedin.com",
  "wikipedia.org",
];

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, "");
}

function matchesDomainList(host: string, list: readonly string[]): boolean {
  return list.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function isBlockedPrcHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (!host) return true;
  if (host === "cn" || host.endsWith(".cn")) return true;
  if (matchesDomainList(host, BLOCKED_PRC_DOMAINS)) return true;
  return !isAllowedAiClient(host);
}

/** Validates an MCP endpoint URL over HTTPS, rejects control/quote injection, and blocks .cn/PRC hosts. */
export function validateSafeMcpEndpoint(rawUrl: string): URL {
  if (/[\u0000-\u001F\u007F"'\\]/.test(rawUrl)) {
    throw new Error(`Invalid characters in MCP endpoint URL: ${rawUrl}`);
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid MCP endpoint URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`MCP endpoint URL must use HTTPS: ${rawUrl}`);
  }
  const host = normalizeHost(parsed.hostname);
  if (!host) {
    throw new Error(`MCP endpoint URL missing hostname: ${rawUrl}`);
  }
  if (isBlockedPrcHost(host)) {
    throw new Error(`Blocked .cn or PRC-hosted MCP domain: ${host}`);
  }
  if (matchesDomainList(host, BANNED_AGGREGATOR_HOSTS)) {
    throw new Error(`Blocked banned third-party aggregator host: ${host}`);
  }
  return parsed;
}

function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function toSurfaceFormat(configFormat: string, remoteConfigKind?: string | null): SurfacePackage["format"] {
  if (configFormat === "toml") return "toml";
  if (configFormat === "yaml" || remoteConfigKind === "continueYaml") return "yaml";
  return "json";
}

export function buildSurfaceConfig(surface: AiSurfaceId, options: SurfaceBuildOptions = {}): SurfacePackage {
  const endpointUrl = validateSafeMcpEndpoint(options.endpointUrl ?? DEFAULT_MCP_URL).href;
  const serverName = options.serverName ?? "leaderbeard";
  const title = options.title ?? "Leaderbeard by Colorado Startups";
  const normalizedSurface = String(surface || "").trim().toLowerCase();

  if (normalizedSurface === "gemini") {
    return {
      id: "gemini",
      label: "Gemini CLI",
      transport: "streamable-http",
      configPath: "~/.gemini/settings.json",
      format: "json",
      filename: "gemini.json",
      content: jsonText({
        mcpServers: {
          [serverName]: {
            httpUrl: endpointUrl,
          },
        },
      }),
    };
  }

  if (normalizedSurface === "anythingllm") {
    return {
      id: "anythingllm",
      label: "AnythingLLM",
      transport: "streamable-http",
      configPath: "plugins/anythingllm_mcp_servers.json",
      format: "json",
      filename: "anythingllm.json",
      content: jsonText({
        mcpServers: {
          [serverName]: {
            type: "streamable",
            url: endpointUrl,
          },
        },
      }),
    };
  }

  const client = getClient(normalizedSurface);
  if (!client) {
    throw new Error(`Unknown AI Desktop surface: ${surface}`);
  }

  if (client.id === "m365-copilot") {
    return {
      id: client.id,
      label: client.name,
      transport: "streamable-http",
      configPath: "appPackage/ai-plugin.json",
      format: "json",
      filename: "m365-copilot.json",
      content: jsonText({
        schema_version: "v2.4",
        name_for_human: title,
        description_for_human:
          "Leaderbeard is an AI-powered Hero Agent and open-source leaderboard engine run by Colorado Startups. Read-only MCP; AI can make mistakes, so verify scores and changes before publishing.",
        namespace: serverName,
        runtimes: [
          {
            type: "RemoteMCPServer",
            auth: {
              type: "None",
            },
            spec: {
              url: endpointUrl,
            },
          },
        ],
      }),
    };
  }

  const recipe = renderClientRecipe(client, {
    slug: serverName,
    name: title,
    mcpUrl: PLACEHOLDER_MCP_URL,
  });
  const remoteConfig = recipe.remoteConfig.replaceAll(PLACEHOLDER_MCP_URL, () => endpointUrl);
  const format = toSurfaceFormat(recipe.configFormat, client.remoteConfigKind);

  return {
    id: client.id,
    label: recipe.name,
    transport: "streamable-http",
    configPath: recipe.configPath,
    format,
    filename: `${client.id}.${format}`,
    content: `${remoteConfig}\n`,
  };
}

export function buildAllSurfaceConfigs(options: SurfaceBuildOptions = {}): SurfacePackage[] {
  const endpointUrl = validateSafeMcpEndpoint(options.endpointUrl ?? DEFAULT_MCP_URL).href;
  return AI_SURFACE_IDS.map((surface) => buildSurfaceConfig(surface, { ...options, endpointUrl }));
}
