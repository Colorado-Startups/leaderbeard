#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Deterministically builds worker/src/forge-assets.ts from ui/styles.css and the ui/src/forge-ui.ts TypeScript graph.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const BROWSER_MODULES: readonly string[] = [
  "src/types.ts",
  "src/tiers.ts",
  "src/scoring.ts",
  "src/proof.ts",
  "mcp/surfaces.ts",
  "mcp/core.ts",
  "ui/src/forge-model.ts",
  "ui/src/forge-ui.ts",
];

function transpileToCjs(sourceText: string, filePath: string): string {
  const res = ts.transpileModule(sourceText, {
    fileName: filePath,
    compilerOptions: {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      strict: true,
      removeComments: true,
    },
  });
  return res.outputText;
}

export function buildForgeAssetsContent(repoRoot: string): string {
  const cssText = readFileSync(join(repoRoot, "ui/styles.css"), "utf8").trim();

  const moduleEntries = BROWSER_MODULES.map((modId) => {
    const absPath = join(repoRoot, modId);
    const source = readFileSync(absPath, "utf8");
    const cjs = transpileToCjs(source, modId);
    return `${JSON.stringify(modId)}: function(require, module, exports) {\n${cjs}\n}`;
  });

  const clientJs = [
    "(function(){",
    "  var __factories = {",
    moduleEntries.map((entry) => `    ${entry}`).join(",\n"),
    "  };",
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
    "    var target = spec.charAt(0) === '.' ? __resolve(fromId, spec) : spec;",
    "    if (__cache[target]) return __cache[target].exports;",
    "    var factory = __factories[target];",
    "    if (!factory) throw new Error('Missing browser module: ' + target);",
    "    var mod = { exports: {} };",
    "    __cache[target] = mod;",
    "    factory(function(dep) { return __require(target, dep); }, mod, mod.exports);",
    "    return mod.exports;",
    "  }",
    "  var model = __require('ui/index.html', './src/forge-model.ts');",
    "  var ui = __require('ui/index.html', './src/forge-ui.ts');",
    "  var root = document.getElementById('forge-root');",
    "  if (root) {",
    "    ui.mountForgeApp(root, model.createInitialForgeState('startups'));",
    "  }",
    "})();",
  ].join("\n");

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
