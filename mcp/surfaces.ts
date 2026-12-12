// SPDX-License-Identifier: Apache-2.0
// Pure 13-surface AI Desktop config packager and .cn / PRC-hosted domain blocker.
// Zero Node builtins or import.meta.url so Workerd and Node share one module.

export const DEFAULT_MCP_URL = "https://coloradostartups.org/mcp/leaderbeard" as const;

export const AI_SURFACE_IDS = [
  "chatgpt",
  "claude",
  "copilot",
  "m365-copilot",
  "grok-build",
  "devin",
  "opencode",
  "lm-studio",
  "antigravity",
  "gemini",
  "anythingllm",
  "goose",
  "zed",
] as const;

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

const BLOCKED_PRC_DOMAINS: readonly string[] = [
  "baidu.com",
  "bcebos.com",
  "aliyun.com",
  "aliyuncs.com",
  "alibabacloud.com",
  "tencent.com",
  "qcloud.com",
  "huaweicloud.com",
  "volces.com",
  "bytedance.com",
  "deepseek.com",
  "zhipuai.com",
  "baichuan-ai.com",
  "minimaxi.com",
  "moonshot.ai",
  "gitee.com",
];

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
  return matchesDomainList(host, BLOCKED_PRC_DOMAINS);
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

export function buildSurfaceConfig(surface: AiSurfaceId, options: SurfaceBuildOptions = {}): SurfacePackage {
  const endpointUrl = validateSafeMcpEndpoint(options.endpointUrl ?? DEFAULT_MCP_URL).href;

  const serverName = options.serverName ?? "leaderbeard";
  const title = options.title ?? "Leaderbeard by Colorado Startups";
  const stdioCommand = options.stdioCommand ?? "node";
  const stdioArgs = options.stdioArgs ?? ["mcp/stdio-server.ts"];

  switch (surface) {
    case "chatgpt":
      return {
        id: surface,
        label: "ChatGPT / Codex",
        transport: "streamable-http",
        configPath: "~/.codex/config.toml",
        format: "toml",
        filename: "chatgpt-codex.toml",
        content: [
          `[mcp_servers.${serverName}]`,
          `url = "${endpointUrl}"`,
          `enabled = true`,
          "",
        ].join("\n"),
      };
    case "claude":
      return {
        id: surface,
        label: "Claude Desktop",
        transport: "stdio",
        configPath: "~/Library/Application Support/Claude/claude_desktop_config.json",
        format: "json",
        filename: "claude-desktop.json",
        content: jsonText({
          mcpServers: {
            [serverName]: {
              command: stdioCommand,
              args: [...stdioArgs],
              env: {},
            },
          },
        }),
      };
    case "copilot":
      return {
        id: surface,
        label: "GitHub Copilot",
        transport: "streamable-http",
        configPath: ".vscode/mcp.json",
        format: "json",
        filename: "github-copilot.json",
        content: jsonText({
          servers: {
            [serverName]: {
              type: "http",
              url: endpointUrl,
            },
          },
        }),
      };
    case "m365-copilot":
      return {
        id: surface,
        label: "Microsoft 365 Copilot",
        transport: "streamable-http",
        configPath: "appPackage/ai-plugin.json",
        format: "json",
        filename: "m365-copilot.json",
        content: jsonText({
          schema_version: "v2.4",
          name_for_human: title,
          description_for_human:
            "Leaderbeard is an AI agent and open-source leaderboard engine run by Colorado Startups.",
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
    case "grok-build":
      return {
        id: surface,
        label: "Grok Build",
        transport: "streamable-http",
        configPath: ".grok/mcp.json",
        format: "json",
        filename: "grok-build.json",
        content: jsonText({
          mcpServers: {
            [serverName]: {
              transport: "streamable-http",
              url: endpointUrl,
            },
          },
        }),
      };
    case "devin":
      return {
        id: surface,
        label: "Devin",
        transport: "streamable-http",
        configPath: "~/.devin/mcp.json",
        format: "json",
        filename: "devin.json",
        content: jsonText({
          mcpServers: {
            [serverName]: {
              type: "http",
              url: endpointUrl,
              readOnly: true,
            },
          },
        }),
      };
    case "opencode":
      return {
        id: surface,
        label: "OpenCode",
        transport: "streamable-http",
        configPath: "~/.config/opencode/opencode.json",
        format: "json",
        filename: "opencode.json",
        content: jsonText({
          mcp: {
            [serverName]: {
              type: "remote",
              url: endpointUrl,
              enabled: true,
            },
          },
        }),
      };
    case "lm-studio":
      return {
        id: surface,
        label: "LM Studio",
        transport: "streamable-http",
        configPath: "~/.lmstudio/mcp.json",
        format: "json",
        filename: "lm-studio.json",
        content: jsonText({
          mcpServers: {
            [serverName]: {
              url: endpointUrl,
            },
          },
        }),
      };
    case "antigravity":
      return {
        id: surface,
        label: "Antigravity",
        transport: "streamable-http",
        configPath: "~/.gemini/antigravity/mcp_config.json",
        format: "json",
        filename: "antigravity.json",
        content: jsonText({
          mcpServers: {
            [serverName]: {
              serverUrl: endpointUrl,
            },
          },
        }),
      };
    case "gemini":
      return {
        id: surface,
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
    case "anythingllm":
      return {
        id: surface,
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
    case "goose":
      return {
        id: surface,
        label: "Goose",
        transport: "streamable-http",
        configPath: "~/.config/goose/config.yaml",
        format: "yaml",
        filename: "goose.yaml",
        content: [
          "extensions:",
          `  ${serverName}:`,
          "    enabled: true",
          "    type: streamable_http",
          `    name: ${serverName}`,
          `    uri: ${endpointUrl}`,
          "",
        ].join("\n"),
      };
    case "zed":
      return {
        id: surface,
        label: "Zed",
        transport: "stdio",
        configPath: "~/.config/zed/settings.json",
        format: "json",
        filename: "zed.json",
        content: jsonText({
          context_servers: {
            [serverName]: {
              command: {
                path: stdioCommand,
                args: [...stdioArgs],
              },
            },
          },
        }),
      };
  }
}

export function buildAllSurfaceConfigs(options: SurfaceBuildOptions = {}): SurfacePackage[] {
  const endpointUrl = validateSafeMcpEndpoint(options.endpointUrl ?? DEFAULT_MCP_URL).href;
  return AI_SURFACE_IDS.map((surface) => buildSurfaceConfig(surface, { ...options, endpointUrl }));
}
