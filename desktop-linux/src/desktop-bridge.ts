// SPDX-License-Identifier: Apache-2.0
// Browser/Tauri Thin OS Bridge panel for Leaderbeard Linux Desktop.
// Connects to Tauri 2.13 Rust commands when running in the desktop WebView.

import {
  AI_SURFACE_IDS,
  buildSurfaceConfig,
  DEFAULT_MCP_URL,
  validateSafeMcpEndpoint,
  type AiSurfaceId,
} from "../../mcp/surfaces.ts";
import { getLinuxDefaultConfigPath, mergeDesktopConfigContent } from "./config-merge.ts";

interface TauriInvokeGlobal {
  readonly core?: {
    readonly invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

interface BridgeState {
  selectedSurface: AiSurfaceId;
  serverName: string;
  endpointUrl: string;
  targetPathOverride: string;
  keyringAccount: string;
  keyringStatus: string;
  pkceStatus: string;
  proxyStatus: string;
  mergeStatus: string;
  saveStatus: string;
}

function getTauriInvoke(): (<T>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null {
  const win = typeof window !== "undefined" ? (window as unknown as { __TAURI__?: TauriInvokeGlobal }) : undefined;
  const fn = win?.__TAURI__?.core?.invoke;
  return typeof fn === "function" ? fn : null;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function readForgeInputs(): { endpointUrl: string; serverName: string } {
  const mcpInput = document.querySelector<HTMLInputElement>('[data-text-field="mcpEndpointUrl"]');
  const slugInput = document.querySelector<HTMLInputElement>('[data-text-field="slug"]');
  return {
    endpointUrl: mcpInput?.value.trim() || DEFAULT_MCP_URL,
    serverName: slugInput?.value.trim() || "leaderbeard",
  };
}

function renderBridgeMarkup(state: BridgeState, inTauri: boolean): string {
  const defaultPath = getLinuxDefaultConfigPath(state.selectedSurface);
  const surfaceOptions = AI_SURFACE_IDS.map((id) => {
    const pkg = buildSurfaceConfig(id, { endpointUrl: DEFAULT_MCP_URL });
    const selected = id === state.selectedSurface ? "selected" : "";
    return `<option value="${id}" ${selected}>${escapeHtml(pkg.label)} (${escapeHtml(getLinuxDefaultConfigPath(id))})</option>`;
  }).join("");

  let previewContent = "";
  let previewError = "";
  try {
    validateSafeMcpEndpoint(state.endpointUrl);
    previewContent = mergeDesktopConfigContent({
      surface: state.selectedSurface,
      serverName: state.serverName,
      endpointUrl: state.endpointUrl,
      existingContent: "",
    }).mergedContent;
  } catch (err) {
    previewError = err instanceof Error ? err.message : String(err);
  }

  return `
    <section class="quest-panel" id="desktop-os-bridge" style="margin-top: 18px;">
      <div class="quest-header">
        <div>
          <h2>Linux Desktop OS Bridge (Tauri 2.13)</h2>
          <p>Atomic 0600 AI Desktop config merge with .bak backup, OS keyring storage, loopback PKCE, native save dialog, and allowlisted HTTPS proxy.</p>
        </div>
        <span class="tag ${inTauri ? "tag-green" : ""}">${inTauri ? "Tauri OS Bridge Ready" : "Browser Preview"}</span>
      </div>

      <div class="deck-layout">
        <div>
          <div class="subcard">
            <h3>1. Atomic 0600 AI Desktop Config Merge</h3>
            <p class="muted">Refuses any symbolic link in ancestor directories or target files, writes a 0600 .bak backup, and atomically replaces the config at mode 0600.</p>
            <div class="field-grid" style="grid-template-columns: 1fr;">
              <label class="text-field">
                AI Desktop Client
                <select data-bridge-field="selectedSurface">${surfaceOptions}</select>
              </label>
              <label class="text-field">
                MCP Server Key
                <input type="text" data-bridge-field="serverName" value="${escapeHtml(state.serverName)}" maxlength="64" />
              </label>
              <label class="text-field">
                HTTPS MCP Endpoint (.cn and PRC domains blocked)
                <input type="url" data-bridge-field="endpointUrl" value="${escapeHtml(state.endpointUrl)}" maxlength="240" />
              </label>
              <label class="text-field">
                Target Config Path (default: ${escapeHtml(defaultPath)})
                <input type="text" data-bridge-field="targetPathOverride" value="${escapeHtml(state.targetPathOverride)}" placeholder="${escapeHtml(defaultPath)}" maxlength="240" />
              </label>
            </div>
            ${previewError ? `<div class="error-banner" style="margin-top: 10px;">${escapeHtml(previewError)}</div>` : `<pre class="code-preview" style="margin-top: 10px;">${escapeHtml(previewContent)}</pre>`}
            <div class="btn-row">
              <button type="button" class="btn btn-primary" data-bridge-action="install-config">Install Config (0600 + .bak)</button>
              <button type="button" class="btn btn-secondary" data-bridge-action="save-export">Save Config File</button>
              <button type="button" class="btn btn-secondary" data-bridge-action="sync-forge">Sync Endpoint From Forge</button>
            </div>
            ${state.mergeStatus ? `<div class="muted" style="margin-top: 8px;">${escapeHtml(state.mergeStatus)}</div>` : ""}
            ${state.saveStatus ? `<div class="muted" style="margin-top: 4px;">${escapeHtml(state.saveStatus)}</div>` : ""}
          </div>
        </div>

        <div>
          <div class="subcard">
            <h3>2. OS Keyring Vault</h3>
            <p class="muted">Stores tokens in Linux Secret Service / OS Keychain (never in git or plaintext files).</p>
            <div class="field-grid">
              <label class="text-field">
                Keyring Slot
                <input type="text" data-bridge-field="keyringAccount" value="${escapeHtml(state.keyringAccount)}" maxlength="64" />
              </label>
              <label class="text-field">
                Secret Value (never echoed)
                <input type="password" id="bridge-keyring-secret" placeholder="Enter token to store" maxlength="256" autocomplete="off" />
              </label>
            </div>
            <div class="btn-row">
              <button type="button" class="btn btn-primary" data-bridge-action="keyring-save">Save to Keyring</button>
              <button type="button" class="btn btn-secondary" data-bridge-action="keyring-check">Check Status</button>
              <button type="button" class="btn btn-secondary" data-bridge-action="keyring-delete">Clear Slot</button>
            </div>
            ${state.keyringStatus ? `<div class="muted" style="margin-top: 8px;">${escapeHtml(state.keyringStatus)}</div>` : ""}
          </div>

          <div class="subcard">
            <h3>3. Loopback PKCE &amp; Allowlisted HTTPS Proxy</h3>
            <p class="muted">Binds 127.0.0.1:0 with S256 PKCE and proxies HTTPS requests only to allowlisted hosts.</p>
            <div class="btn-row">
              <button type="button" class="btn btn-primary" data-bridge-action="start-pkce">Generate Loopback PKCE Session</button>
              <button type="button" class="btn btn-secondary" data-bridge-action="probe-https">Probe Allowlisted /mcp Endpoint</button>
            </div>
            ${state.pkceStatus ? `<div class="muted" style="margin-top: 8px;">${escapeHtml(state.pkceStatus)}</div>` : ""}
            ${state.proxyStatus ? `<div class="muted" style="margin-top: 4px;">${escapeHtml(state.proxyStatus)}</div>` : ""}
          </div>
        </div>
      </div>
    </section>`;
}

export function mountDesktopBridge(root: HTMLElement): void {
  const invoke = getTauriInvoke();
  const initialInputs = readForgeInputs();
  const state: BridgeState = {
    selectedSurface: "opencode",
    serverName: initialInputs.serverName,
    endpointUrl: initialInputs.endpointUrl,
    targetPathOverride: "",
    keyringAccount: "github-oauth-token",
    keyringStatus: "",
    pkceStatus: "",
    proxyStatus: "",
    mergeStatus: "",
    saveStatus: "",
  };

  function render(): void {
    root.innerHTML = renderBridgeMarkup(state, invoke !== null);
  }

  root.addEventListener("change", (event) => {
    const el = event.target as HTMLInputElement | HTMLSelectElement | null;
    const field = el?.dataset["bridgeField"] as keyof BridgeState | undefined;
    if (!field || !el) return;
    if (field === "selectedSurface") {
      state.selectedSurface = el.value as AiSurfaceId;
    } else if (field === "serverName") {
      state.serverName = el.value.trim() || "leaderbeard";
    } else if (field === "endpointUrl") {
      state.endpointUrl = el.value.trim() || DEFAULT_MCP_URL;
    } else if (field === "targetPathOverride") {
      state.targetPathOverride = el.value.trim();
    } else if (field === "keyringAccount") {
      state.keyringAccount = el.value.trim() || "github-oauth-token";
    }
    render();
  });

  root.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest<HTMLElement>("[data-bridge-action]");
    if (!btn) return;
    const action = btn.dataset["bridgeAction"];

    if (action === "sync-forge") {
      const synced = readForgeInputs();
      state.endpointUrl = synced.endpointUrl;
      state.serverName = synced.serverName;
      state.mergeStatus = "Synced endpoint and server key from Forge inputs.";
      render();
      return;
    }

    if (!invoke) {
      const msg = "Tauri OS Bridge commands run inside the Leaderbeard Linux desktop app.";
      if (action === "install-config") state.mergeStatus = msg;
      if (action === "save-export") state.saveStatus = msg;
      if (action?.startsWith("keyring-")) state.keyringStatus = msg;
      if (action === "start-pkce") state.pkceStatus = msg;
      if (action === "probe-https") state.proxyStatus = msg;
      render();
      return;
    }

    if (action === "install-config") {
      let merged: ReturnType<typeof mergeDesktopConfigContent>;
      try {
        merged = mergeDesktopConfigContent({
          surface: state.selectedSurface,
          serverName: state.serverName,
          endpointUrl: state.endpointUrl,
          existingContent: "",
        });
      } catch (err: unknown) {
        state.mergeStatus = `Merge refused: ${err instanceof Error ? err.message : String(err)}`;
        render();
        return;
      }
      const targetPath = state.targetPathOverride || getLinuxDefaultConfigPath(state.selectedSurface);
      void invoke<{ targetPath: string; backupPath: string | null }>("merge_desktop_config", {
        req: {
          surface: merged.surface,
          serverName: merged.serverName,
          endpointUrl: state.endpointUrl,
          targetPath,
          format: merged.format,
          snippetContent: merged.mergedContent,
        },
      })
        .then((res) => {
          state.mergeStatus = `Installed at 0600 to ${res.targetPath}${res.backupPath ? ` (backup: ${res.backupPath})` : ""}.`;
          render();
        })
        .catch((err: unknown) => {
          state.mergeStatus = `Merge refused: ${err instanceof Error ? err.message : String(err)}`;
          render();
        });
      return;
    }

    if (action === "save-export") {
      const pkg = buildSurfaceConfig(state.selectedSurface, {
        endpointUrl: state.endpointUrl,
        serverName: state.serverName,
      });
      void invoke<string | null>("save_exported_file", {
        suggestedName: pkg.filename,
        content: pkg.content,
      })
        .then((savedPath) => {
          state.saveStatus = savedPath ? `Saved file to ${savedPath}` : "Save canceled.";
          render();
        })
        .catch((err: unknown) => {
          state.saveStatus = `Save failed: ${err instanceof Error ? err.message : String(err)}`;
          render();
        });
      return;
    }

    if (action === "keyring-save") {
      const input = document.getElementById("bridge-keyring-secret") as HTMLInputElement | null;
      const secret = input?.value ?? "";
      if (!secret) {
        state.keyringStatus = "Enter a secret value before saving to keyring.";
        render();
        return;
      }
      void invoke<void>("keyring_set_secret", {
        account: state.keyringAccount,
        secret,
      })
        .then(() => {
          if (input) input.value = "";
          state.keyringStatus = `Stored secret in OS keyring slot "${state.keyringAccount}".`;
          render();
        })
        .catch((err: unknown) => {
          state.keyringStatus = `Keyring error: ${err instanceof Error ? err.message : String(err)}`;
          render();
        });
      return;
    }

    if (action === "keyring-check") {
      void invoke<boolean>("keyring_has_secret", { account: state.keyringAccount })
        .then((exists) => {
          state.keyringStatus = exists
            ? `OS keyring slot "${state.keyringAccount}" holds a stored secret.`
            : `OS keyring slot "${state.keyringAccount}" is empty.`;
          render();
        })
        .catch((err: unknown) => {
          state.keyringStatus = `Keyring error: ${err instanceof Error ? err.message : String(err)}`;
          render();
        });
      return;
    }

    if (action === "keyring-delete") {
      void invoke<void>("keyring_delete_secret", { account: state.keyringAccount })
        .then(() => {
          state.keyringStatus = `Cleared OS keyring slot "${state.keyringAccount}".`;
          render();
        })
        .catch((err: unknown) => {
          state.keyringStatus = `Keyring error: ${err instanceof Error ? err.message : String(err)}`;
          render();
        });
      return;
    }

    if (action === "start-pkce") {
      void invoke<{ redirectUri: string; codeChallenge: string; state: string }>("begin_pkce_auth")
        .then((res) => {
          state.pkceStatus = `Loopback PKCE ready at ${res.redirectUri} (S256 challenge prepared, state ${res.state.slice(0, 8)}...).`;
          render();
        })
        .catch((err: unknown) => {
          state.pkceStatus = `PKCE error: ${err instanceof Error ? err.message : String(err)}`;
          render();
        });
      return;
    }

    if (action === "probe-https") {
      void invoke<{ status: number; body: string }>("proxy_https_request", {
        req: {
          url: state.endpointUrl,
          method: "GET",
          headers: { Accept: "application/json" },
          body: null,
        },
      })
        .then((res) => {
          state.proxyStatus = `HTTPS proxy returned HTTP ${res.status} (${res.body.length} bytes).`;
          render();
        })
        .catch((err: unknown) => {
          state.proxyStatus = `Proxy refused: ${err instanceof Error ? err.message : String(err)}`;
          render();
        });
    }
  });

  render();
}

const bridgeRoot = typeof document !== "undefined" ? document.getElementById("desktop-bridge-root") : null;
if (bridgeRoot) {
  mountDesktopBridge(bridgeRoot);
}
