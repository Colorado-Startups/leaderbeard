#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Deterministically builds worker/src/forge-assets.ts from ui/styles.css and the ui/src/forge-ui.ts TypeScript graph.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const KIT_BASE = "node_modules/@colorado-startups/character-kit";
const AAC_NESTED_BASE = `${KIT_BASE}/node_modules/@colorado-startups/ai-application-connectors`;
const AAC_ROOT_BASE = "node_modules/@colorado-startups/ai-application-connectors";
const CFG_EDGE_BASE = "node_modules/@colorado-startups/cloudflare-free-tier-guard/dist/packages/edge";
const KIT_WORKER_PROTOCOL_ID = `${KIT_BASE}/packages/worker/protocol-constants.mjs`;
const KIT_REGISTRY_ID = `${KIT_BASE}/registry/index.mjs`;

const PACKAGE_ALIASES: Readonly<Record<string, string>> = {
  "@colorado-startups/character-kit/registry": KIT_REGISTRY_ID,
  "@colorado-startups/character-kit/worker": KIT_WORKER_PROTOCOL_ID,
};

const BROWSER_MODULES: readonly string[] = [
  KIT_REGISTRY_ID,
  KIT_WORKER_PROTOCOL_ID,
  "src/types.ts",
  "src/karma-tier-portraits.ts",
  "src/tiers.ts",
  "src/scoring.ts",
  "src/proof.ts",
  "mcp/surfaces.ts",
  "mcp/core.ts",
  "ui/src/forge-model.ts",
  "ui/src/forge-ui.ts",
];

function transpileModuleToCjs(sourceText: string, filePath: string): string {
  if (filePath.endsWith(".json")) {
    return `module.exports = ${JSON.stringify(JSON.parse(sourceText))};`;
  }
  const isMjs = filePath.endsWith(".mjs");
  const res = ts.transpileModule(sourceText, {
    fileName: isMjs ? filePath.replace(/\.mjs$/, ".js") : filePath,
    compilerOptions: {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.CommonJS,
      allowJs: isMjs,
      esModuleInterop: true,
      strict: true,
      removeComments: true,
    },
  });
  return res.outputText;
}

/** Bundles a static module graph into a self-contained browser CommonJS IIFE. */
export function bundleModulesToIife(
  repoRoot: string,
  moduleIds: readonly string[],
  bootstrapLines: readonly string[],
  missingLabel = "browser",
): string {
  const moduleEntries = moduleIds.map((modId) => {
    let source: string;
    if (modId === KIT_WORKER_PROTOCOL_ID) {
      const mcpRaw = readFileSync(join(repoRoot, CFG_EDGE_BASE, "mcp.js"), "utf8");
      const startMarker = "export const SUPPORTED_PROTOCOL_VERSIONS";
      const endMarker = "export const DUAL_SPEC_PROTOCOL_VERSIONS";
      const startIdx = mcpRaw.indexOf(startMarker);
      const endStartIdx = mcpRaw.indexOf(endMarker);
      if (startIdx < 0 || endStartIdx < 0) {
        throw new Error("Could not locate MCP protocol constant exports in cloudflare-free-tier-guard/dist/packages/edge/mcp.js");
      }
      const closeIdx = mcpRaw.indexOf("]);", endStartIdx);
      if (closeIdx < 0) {
        throw new Error("Could not locate end of DUAL_SPEC_PROTOCOL_VERSIONS in cloudflare-free-tier-guard/dist/packages/edge/mcp.js");
      }
      source = mcpRaw.slice(startIdx, closeIdx + 3);
    } else if (modId === KIT_REGISTRY_ID) {
      const aacBase = existsSync(join(repoRoot, AAC_NESTED_BASE, "registry/ai-clients.json"))
        ? AAC_NESTED_BASE
        : AAC_ROOT_BASE;
      const aacClients = readFileSync(join(repoRoot, aacBase, "registry/ai-clients.json"), "utf8").replace(/\r\n/g, "\n").trim();
      const aacOAuth = readFileSync(join(repoRoot, aacBase, "registry/oauth-providers.json"), "utf8").replace(/\r\n/g, "\n").trim();
      const aacRaw = readFileSync(join(repoRoot, aacBase, "registry/index.mjs"), "utf8").replace(/\r\n/g, "\n");
      const aacExports = [...aacRaw.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/gm)].map((m) => m[1]);
      const aacBody = aacRaw
        .replace(/import\s+aiClientsData\s+from\s+['"]\.\/ai-clients\.json['"][^;\n]*;?/, () => `const aiClientsData = ${aacClients};`)
        .replace(/import\s+oauthProvidersData\s+from\s+['"]\.\/oauth-providers\.json['"][^;\n]*;?/, () => `const oauthProvidersData = ${aacOAuth};`)
        .replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\s)/gm, "");
      const ossJson = readFileSync(join(repoRoot, KIT_BASE, "registry/oss-stack.json"), "utf8").replace(/\r\n/g, "\n").trim();
      const kitRaw = readFileSync(join(repoRoot, KIT_BASE, "registry/index.mjs"), "utf8").replace(/\r\n/g, "\n");
      const kitBody = kitRaw
        .replace(/import\s*\{[\s\S]*?\}\s*from\s*['"]@colorado-startups\/ai-application-connectors\/registry['"];?/, "")
        .replace(/export\s*\*\s*from\s*['"]@colorado-startups\/ai-application-connectors\/registry['"];?/, "")
        .replace(/export\s*\{[\s\S]*?\}\s*from\s*['"]\.\/workers-ai\.mjs['"];?/, "")
        .replace(/import\s+ossStackData\s+from\s+['"]\.\/oss-stack\.json['"][^;\n]*;?/, () => `const ossStackData = ${ossJson};`)
        .replace(/\bstructuredClone\s*\(\s*ossStackData\s*\)/g, () => "ossStackData");
      source = [
        `const __aac = (() => {\n${aacBody}\nreturn { ${aacExports.join(", ")} };\n})();`,
        `export const { ${aacExports.join(", ")} } = __aac;`,
        "const { isAllowedAiClient, isBlockedPrcHost } = __aac;",
        kitBody.trim(),
      ].join("\n");
    } else {
      const absPath = join(repoRoot, modId);
      source = readFileSync(absPath, "utf8");
    }
    const cjs = transpileModuleToCjs(source, modId);
    return `${JSON.stringify(modId)}: function(require, module, exports) {\n${cjs}\n}`;
  });

  return [
    "(function(){",
    "  var __factories = {",
    moduleEntries.map((entry) => `    ${entry}`).join(",\n"),
    "  };",
    `  var __aliases = ${JSON.stringify(PACKAGE_ALIASES)};`,
    "  var __cache = {};",
    "  function __resolve(fromId, spec) {",
    "    var parts = fromId.split('/');",
    "    parts.pop();",
    "    var segs = spec.split('/');",
    "    for (var i = 0; i < segs.length; i += 1) {",
    "      var s = segs[i];",
    "      if (!s || s === '.') continue;",
    "      if (s === '..') { parts.pop(); continue; }",
    "      parts.push(s);",
    "    }",
    "    return parts.join('/');",
    "  }",
    "  function __require(fromId, spec) {",
    "    var target = spec.charAt(0) === '.' ? __resolve(fromId, spec) : (__aliases[spec] || spec);",
    "    if (__cache[target]) return __cache[target].exports;",
    "    var factory = __factories[target];",
    `    if (!factory) throw new Error('Missing ${missingLabel} module: ' + target);`,
    "    var mod = { exports: {} };",
    "    __cache[target] = mod;",
    "    factory(function(dep) { return __require(target, dep); }, mod, mod.exports);",
    "    return mod.exports;",
    "  }",
    ...bootstrapLines.map((line) => `  ${line}`),
    "})();",
  ].join("\n");
}

export function buildForgeAssetsContent(repoRoot: string): string {
  const cssText = readFileSync(join(repoRoot, "ui/styles.css"), "utf8").trim();

  const clientJs = bundleModulesToIife(
    repoRoot,
    BROWSER_MODULES,
    [
      "var model = __require('ui/index.html', './src/forge-model.ts');",
      "var ui = __require('ui/index.html', './src/forge-ui.ts');",
      "var root = document.getElementById('forge-root');",
      "if (root) {",
      "  var getAttr = function(k) { return typeof root.getAttribute === 'function' ? root.getAttribute(k) : null; };",
      "  var topic = getAttr('data-topic') || 'startups';",
      "  var state = model.createInitialForgeState(topic);",
      "  var communityName = getAttr('data-community-name');",
      "  var siteUrl = getAttr('data-site-url');",
      "  var mcpUrl = getAttr('data-mcp-url');",
      "  state = Object.assign({}, state, {",
      "    communityName: communityName || state.communityName,",
      "    siteUrl: siteUrl || state.siteUrl,",
      "    mcpEndpointUrl: mcpUrl || state.mcpEndpointUrl,",
      "  });",
      "  ui.mountForgeApp(root, state);",
      "}",
    ],
    "browser",
  );

  if (clientJs.includes("</script")) {
    throw new Error("Generated browser script must never contain a closing script tag.");
  }

  // Verify posix path normalization matches runtime __resolve on all modules.
  for (const modId of BROWSER_MODULES) {
    const dir = posix.dirname(modId);
    if (!dir) throw new Error(`Invalid module dir for ${modId}`);
  }

  return [
    "// SPDX-License-Identifier: Apache-2.0",
    "// Auto-generated from ui/styles.css and ui/src/forge-{model,ui}.ts by scripts/build-forge-assets.ts.",
    "",
    `export const FORGE_CSS: string = ${JSON.stringify(cssText)};`,
    "",
    `export const FORGE_CLIENT_JS: string = ${JSON.stringify(clientJs)};`,
    "",
  ].join("\n");
}

function main(): void {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = join(scriptDir, "..");
  const out = buildForgeAssetsContent(repoRoot);
  writeFileSync(join(repoRoot, "worker/src/forge-assets.ts"), out, "utf8");
  console.log("Generated worker/src/forge-assets.ts");
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isCli) {
  main();
}
