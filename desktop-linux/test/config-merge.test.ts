// SPDX-License-Identifier: Apache-2.0
// Unit tests for atomic 0600 AI Desktop config merge, .bak backup, and ancestor-symlink refusal.

import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AI_SURFACE_IDS } from "../../mcp/surfaces.ts";
import {
  assertNoAncestorSymlinks,
  atomicWriteConfigWithBackup,
  mergeAndInstallDesktopConfig,
} from "../src/atomic-fs.ts";
import {
  getLinuxDefaultConfigPath,
  mergeDesktopConfigContent,
  resolveSafeHomePath,
} from "../src/config-merge.ts";

function makeCleanSandbox(label: string): string {
  const raw = mkdtempSync(join(tmpdir(), `leaderbeard-${label}-`));
  return realpathSync(raw);
}

test("resolves all 13 Linux AI Desktop paths and rejects traversal or relative paths", () => {
  for (const surface of AI_SURFACE_IDS) {
    const def = getLinuxDefaultConfigPath(surface);
    const resolved = resolveSafeHomePath(def, "/home/colorado");
    assert.ok(resolved.startsWith("/home/colorado/"), `${surface} resolved to ${resolved}`);
  }

  assert.throws(() => resolveSafeHomePath("relative/mcp.json", "/home/colorado"), /must be absolute/);
  assert.throws(() => resolveSafeHomePath("~/.config/../etc/passwd", "/home/colorado"), /traversal/);
  assert.throws(() => resolveSafeHomePath("~", "/home/colorado"), /must reference a file/);
  assert.throws(() => resolveSafeHomePath("/etc/\0bad", "/home/colorado"), /null byte/);
});

test("merges JSON, TOML, and YAML configs non-destructively and idempotently", () => {
  const jsonExisting = `${JSON.stringify({ theme: "light", mcp: { sibling: { url: "https://example.org/mcp" } } }, null, 2)}\n`;
  const jsonMerged = mergeDesktopConfigContent({
    surface: "opencode",
    serverName: "leaderbeard",
    endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    existingContent: jsonExisting,
  });
  const parsed = JSON.parse(jsonMerged.mergedContent) as Record<string, Record<string, unknown>>;
  assert.equal(parsed["theme"], "light");
  assert.ok(parsed["mcp"]?.["sibling"]);
  assert.ok(parsed["mcp"]?.["leaderbeard"]);

  const tomlExisting = [
    'model = "gpt-5"',
    "",
    "[mcp_servers.leaderbeard]",
    'url = "https://old.coloradostartups.org/mcp"',
    "enabled = false",
    "",
    "[mcp_servers.other]",
    'url = "https://example.org/other"',
    "",
  ].join("\n");
  const tomlMerged = mergeDesktopConfigContent({
    surface: "chatgpt",
    serverName: "leaderbeard",
    endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    existingContent: tomlExisting,
  });
  assert.ok(tomlMerged.mergedContent.includes('model = "gpt-5"'));
  assert.ok(tomlMerged.mergedContent.includes("[mcp_servers.other]"));
  assert.ok(tomlMerged.mergedContent.includes('url = "https://coloradostartups.org/mcp/leaderbeard"'));
  assert.equal(tomlMerged.mergedContent.match(/\[mcp_servers\.leaderbeard\]/g)?.length, 1);

  const yamlExisting = [
    "GOOSE_MODEL: gpt-5",
    "extensions:",
    "  sibling:",
    "    enabled: true",
    "    type: streamable_http",
    "    uri: https://example.org/goose",
    "  leaderbeard:",
    "    enabled: false",
    "    type: streamable_http",
    "    uri: https://old.coloradostartups.org/mcp",
    "",
  ].join("\n");
  const yamlMerged = mergeDesktopConfigContent({
    surface: "goose",
    serverName: "leaderbeard",
    endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    existingContent: yamlExisting,
  });
  assert.ok(yamlMerged.mergedContent.includes("GOOSE_MODEL: gpt-5"));
  assert.ok(yamlMerged.mergedContent.includes("  sibling:"));
  assert.ok(yamlMerged.mergedContent.includes('uri: "https://coloradostartups.org/mcp/leaderbeard"'));
  assert.equal(yamlMerged.mergedContent.match(/  leaderbeard:/g)?.length, 1);

  const m365Merged = mergeDesktopConfigContent({
    surface: "m365-copilot",
    serverName: "leaderbeard",
    endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    existingContent: '{"customField":"keep"}\n',
  });
  assert.throws(
    () =>
      mergeDesktopConfigContent({
        surface: "openwebui",
        serverName: "leaderbeard",
        endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
        existingContent: "",
      }),
    /manual connector setup/,
  );
  const m365Parsed = JSON.parse(m365Merged.mergedContent) as {
    customField: string;
    schema_version: string;
    runtimes: Array<{ type: string; spec: { url: string } }>;
  };
  assert.equal(m365Parsed.customField, "keep");
  assert.equal(m365Parsed.schema_version, "v2.4");
  assert.equal(m365Parsed.runtimes[0]?.type, "RemoteMCPServer");

  const geminiMerged = mergeDesktopConfigContent({
    surface: "gemini",
    serverName: "leaderbeard",
    endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    existingContent: '{"mcpServers":{"other":{"httpUrl":"https://example.org/mcp"}}}\n',
  });
  const geminiParsed = JSON.parse(geminiMerged.mergedContent) as Record<string, Record<string, Record<string, string>>>;
  assert.equal(geminiParsed["mcpServers"]?.["other"]?.["httpUrl"], "https://example.org/mcp");
  assert.equal(geminiParsed["mcpServers"]?.["leaderbeard"]?.["httpUrl"], "https://coloradostartups.org/mcp/leaderbeard");

  const anythingMerged = mergeDesktopConfigContent({
    surface: "anythingllm",
    serverName: "leaderbeard",
    endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    existingContent: "",
  });
  const anythingParsed = JSON.parse(anythingMerged.mergedContent) as Record<string, Record<string, Record<string, string>>>;
  assert.equal(anythingParsed["mcpServers"]?.["leaderbeard"]?.["type"], "streamable");

  // openclaw (openclawMcp nested mcp.servers.<name>) idempotency
  const openclawFirst = mergeDesktopConfigContent({
    surface: "openclaw",
    serverName: "leaderbeard",
    endpointUrl: "https://old.example.org/mcp",
    existingContent: '{"mcp":{"servers":{"sibling":{"url":"https://sibling.example.org/mcp"}}}}\n',
  });
  const openclawSecond = mergeDesktopConfigContent({
    surface: "openclaw",
    serverName: "leaderbeard",
    endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    existingContent: openclawFirst.mergedContent,
  });
  const openclawParsed = JSON.parse(openclawSecond.mergedContent) as {
    mcp: { servers: Record<string, { url: string }> };
  };
  assert.equal(openclawParsed.mcp.servers["sibling"]?.url, "https://sibling.example.org/mcp");
  assert.equal(openclawParsed.mcp.servers["leaderbeard"]?.url, "https://coloradostartups.org/mcp/leaderbeard");
  assert.equal(Object.keys(openclawParsed.mcp.servers).length, 2);

  // hermes (hermesYaml mcp_servers: root) idempotency
  const hermesExisting = [
    "model: gpt-5",
    "mcp_servers:",
    "  sibling:",
    "    url: https://sibling.example.org/mcp",
    "  leaderbeard:",
    "    url: https://old.example.org/mcp",
    "",
  ].join("\n");
  const hermesMerged = mergeDesktopConfigContent({
    surface: "hermes",
    serverName: "leaderbeard",
    endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    existingContent: hermesExisting,
  });
  assert.equal(hermesMerged.mergedContent.match(/^mcp_servers:/gm)?.length, 1);
  assert.equal(hermesMerged.mergedContent.match(/  leaderbeard:/g)?.length, 1);
  assert.ok(hermesMerged.mergedContent.includes("  sibling:"));
  assert.ok(hermesMerged.mergedContent.includes("https://coloradostartups.org/mcp/leaderbeard"));

  // mistral-vibe (vibeTomlArray [[mcp_servers]] matched by name) idempotency
  const vibeExisting = [
    'model = "devstral"',
    "",
    "[[mcp_servers]]",
    'name = "sibling"',
    'url = "https://sibling.example.org/mcp"',
    "",
    "[[mcp_servers]]",
    'name = "leaderbeard"',
    'url = "https://old.example.org/mcp"',
    "",
  ].join("\n");
  const vibeMerged = mergeDesktopConfigContent({
    surface: "mistral-vibe",
    serverName: "leaderbeard",
    endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    existingContent: vibeExisting,
  });
  assert.equal(vibeMerged.mergedContent.match(/\[\[mcp_servers\]\]/g)?.length, 2);
  assert.equal(vibeMerged.mergedContent.match(/name\s*=\s*"leaderbeard"/g)?.length, 1);
  assert.ok(vibeMerged.mergedContent.includes('name = "sibling"'));
  assert.ok(vibeMerged.mergedContent.includes('https://coloradostartups.org/mcp/leaderbeard'));

  // cline (clineStreamableHttp) idempotency
  const clineFirst = mergeDesktopConfigContent({
    surface: "cline",
    serverName: "leaderbeard",
    endpointUrl: "https://old.example.org/mcp",
    existingContent: '{"mcpServers":{"sibling":{"url":"https://sibling.example.org/mcp"}}}\n',
  });
  const clineSecond = mergeDesktopConfigContent({
    surface: "cline",
    serverName: "leaderbeard",
    endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    existingContent: clineFirst.mergedContent,
  });
  const clineParsed = JSON.parse(clineSecond.mergedContent) as {
    mcpServers: Record<string, { url: string }>;
  };
  assert.equal(clineParsed.mcpServers["sibling"]?.url, "https://sibling.example.org/mcp");
  assert.equal(clineParsed.mcpServers["leaderbeard"]?.url, "https://coloradostartups.org/mcp/leaderbeard");
  assert.equal(Object.keys(clineParsed.mcpServers).length, 2);
});

test("atomic 0600 install creates 0600 .bak backup and preserves prior bytes", () => {
  const home = makeCleanSandbox("atomic-bak");
  try {
    const target = join(home, ".config/opencode/opencode.json");
    mkdirSync(join(home, ".config/opencode"), { recursive: true });
    const original = '{"theme":"light","mcp":{"keep":{"type":"remote","url":"https://example.org/m"}}}\n';
    writeFileSync(target, original, { mode: 0o644 });

    const out = mergeAndInstallDesktopConfig({
      surface: "opencode",
      homeDir: home,
      serverName: "leaderbeard",
      endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
    });

    assert.equal(out.targetPath, target);
    assert.equal(out.backupPath, `${target}.bak`);
    assert.equal(readFileSync(`${target}.bak`, "utf8"), original);
    assert.equal(statSync(target).mode & 0o777, 0o600);
    assert.equal(statSync(`${target}.bak`).mode & 0o777, 0o600);

    const updated = JSON.parse(readFileSync(target, "utf8")) as Record<string, Record<string, unknown>>;
    assert.ok(updated["mcp"]?.["keep"]);
    assert.ok(updated["mcp"]?.["leaderbeard"]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("refuses symlinked target file, symlinked .bak file, and symlinked ancestor directories", () => {
  const home = makeCleanSandbox("symlink-refusal");
  try {
    // 1. Symlinked target file
    const decoy = join(home, "decoy.json");
    writeFileSync(decoy, '{"decoy":true}\n');
    const dir1 = join(home, "case1");
    mkdirSync(dir1);
    const linkedTarget = join(dir1, "config.json");
    symlinkSync(decoy, linkedTarget);

    assert.throws(
      () =>
        mergeAndInstallDesktopConfig({
          surface: "opencode",
          homeDir: home,
          targetPath: linkedTarget,
          endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
        }),
      /symbolic link/,
    );
    assert.equal(readFileSync(decoy, "utf8"), '{"decoy":true}\n');

    // 2. Symlinked .bak file
    const dir2 = join(home, "case2");
    mkdirSync(dir2);
    const realTarget = join(dir2, "config.json");
    writeFileSync(realTarget, '{"ok":true}\n');
    symlinkSync(decoy, `${realTarget}.bak`);
    assert.throws(
      () => atomicWriteConfigWithBackup(realTarget, '{"ok":false}\n'),
      /symbolic link/,
    );
    assert.equal(readFileSync(realTarget, "utf8"), '{"ok":true}\n');
    assert.equal(readFileSync(decoy, "utf8"), '{"decoy":true}\n');

    // 3. Symlinked parent directory (even when target does not exist yet)
    const realParent = join(home, "real-parent");
    mkdirSync(realParent);
    const linkParent = join(home, "link-parent");
    symlinkSync(realParent, linkParent);
    const nestedUnderParentLink = join(linkParent, "opencode.json");
    assert.throws(() => assertNoAncestorSymlinks(nestedUnderParentLink), /symbolic link/);
    assert.equal(existsSync(join(realParent, "opencode.json")), false);

    // 4. Symlinked grandparent directory
    const linkGrand = join(home, "link-grand");
    symlinkSync(realParent, linkGrand);
    const deepNested = join(linkGrand, "sub/deeper/config.json");
    assert.throws(
      () =>
        mergeAndInstallDesktopConfig({
          surface: "opencode",
          homeDir: home,
          targetPath: deepNested,
          endpointUrl: "https://coloradostartups.org/mcp/leaderbeard",
        }),
      /symbolic link/,
    );
    assert.equal(existsSync(join(realParent, "sub")), false);

    // 5. Dangling symlink at ancestor
    const dangling = join(home, "dangling");
    symlinkSync(join(home, "does-not-exist"), dangling);
    assert.equal(lstatSync(dangling).isSymbolicLink(), true);
    assert.throws(() => assertNoAncestorSymlinks(join(dangling, "mcp.json")), /symbolic link/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("rejects .cn, PRC-hosted, and non-HTTPS endpoints before touching disk", () => {
  const home = makeCleanSandbox("blocked-url");
  try {
    const target = join(home, "config.json");
    assert.throws(
      () =>
        mergeAndInstallDesktopConfig({
          surface: "opencode",
          homeDir: home,
          targetPath: target,
          endpointUrl: "https://example.cn/mcp",
        }),
      /Blocked \.cn/,
    );
    assert.throws(
      () =>
        mergeAndInstallDesktopConfig({
          surface: "opencode",
          homeDir: home,
          targetPath: target,
          endpointUrl: "http://coloradostartups.org/mcp",
        }),
      /HTTPS/,
    );
    assert.equal(existsSync(target), false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
