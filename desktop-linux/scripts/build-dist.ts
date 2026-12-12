#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Builds desktop-linux/dist/ by reusing scripts/build-forge-assets.ts and bundling desktop-bridge.ts.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import ts from "typescript";
import { buildForgeAssetsContent } from "../../scripts/build-forge-assets.ts";

const BRIDGE_MODULES: readonly string[] = [
  "mcp/surfaces.ts",
  "desktop-linux/src/config-merge.ts",
  "desktop-linux/src/desktop-bridge.ts",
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

function extractExportedJsonString(source: string, constName: string): string {
  const rx = new RegExp(`export const ${constName}: string = (".*");`);
  const match = source.match(rx);
  if (!match || !match[1]) {
    throw new Error(`Could not extract ${constName} from buildForgeAssetsContent output.`);
  }
  return JSON.parse(match[1]) as string;
}

function buildBridgeBundleJs(repoRoot: string): string {
  const moduleEntries = BRIDGE_MODULES.map((modId) => {
    const source = readFileSync(join(repoRoot, modId), "utf8");
    const cjs = transpileToCjs(source, modId);
    return `${JSON.stringify(modId)}: function(require, module, exports) {\n${cjs}\n}`;
  });

  return [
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
    "    if (!factory) throw new Error('Missing bridge module: ' + target);",
    "    var mod = { exports: {} };",
    "    __cache[target] = mod;",
    "    factory(function(dep) { return __require(target, dep); }, mod, mod.exports);",
    "    return mod.exports;",
    "  }",
    "  __require('desktop-linux/dist/index.html', '../src/desktop-bridge.ts');",
    "})();",
    "",
  ].join("\n");
}

function buildDesktopIndexHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light only" />
  <title>Leaderbeard Desktop | Colorado Startups</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <div id="forge-root"></div>
  <div class="forge-shell" style="padding-top: 0;">
    <div id="desktop-bridge-root"></div>
  </div>
  <script defer src="./forge.js"></script>
  <script defer src="./desktop-bridge.js"></script>
</body>
</html>
`;
}

export interface DesktopDistFiles {
  readonly "index.html": string;
  readonly "styles.css": string;
  readonly "forge.js": string;
  readonly "desktop-bridge.js": string;
}

export function buildDesktopDistFiles(repoRoot: string): DesktopDistFiles {
  const forgeAssets = buildForgeAssetsContent(repoRoot);
  const css = `${extractExportedJsonString(forgeAssets, "FORGE_CSS")}\n`;
  const forgeJs = `${extractExportedJsonString(forgeAssets, "FORGE_CLIENT_JS")}\n`;
  const bridgeJs = buildBridgeBundleJs(repoRoot);
  const indexHtml = buildDesktopIndexHtml();

  const forbidden = new RegExp("\\$9" + "9\\b");
  for (const [name, content] of [
    ["index.html", indexHtml],
    ["styles.css", css],
    ["forge.js", forgeJs],
    ["desktop-bridge.js", bridgeJs],
  ] as const) {
    if (forbidden.test(content)) {
      throw new Error(`Forbidden pricing token found in ${name}.`);
    }
  }

  return {
    "index.html": indexHtml,
    "styles.css": css,
    "forge.js": forgeJs,
    "desktop-bridge.js": bridgeJs,
  };
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

/** Generates a deterministic RGBA PNG badge in #001970 navy, #FFD100 gold, and #FFFFFF ground. */
export function renderLeaderbeardIconPng(size: number): Buffer {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const outerR = size * 0.44;
  const innerR = size * 0.34;

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < size; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      let r = 255;
      let g = 255;
      let b = 255;
      let a = 0;

      if (dist <= outerR) {
        a = 255;
        if (dist >= innerR) {
          // Aspen gold ring (#FFD100)
          r = 255;
          g = 209;
          b = 0;
        } else {
          // Deep navy core (#001970)
          r = 0;
          g = 25;
          b = 112;
          // White mountain peak emblem inside core
          const nx = (x - cx) / innerR;
          const ny = (y - cy) / innerR;
          if (ny > -0.35 && ny < 0.38 && Math.abs(nx) < (ny + 0.35) * 0.78) {
            r = 255;
            g = 255;
            b = 255;
          }
        }
      }

      const px = rowStart + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = deflateSync(raw);
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
}

function main(): void {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const desktopDir = join(scriptDir, "..");
  const repoRoot = join(desktopDir, "..");
  const args = new Set(process.argv.slice(2));

  const files = buildDesktopDistFiles(repoRoot);

  if (args.has("--write-icons")) {
    const iconsDir = join(desktopDir, "src-tauri/icons");
    mkdirSync(iconsDir, { recursive: true });
    writeFileSync(join(iconsDir, "32x32.png"), renderLeaderbeardIconPng(32));
    writeFileSync(join(iconsDir, "128x128.png"), renderLeaderbeardIconPng(128));
    writeFileSync(join(iconsDir, "128x128@2x.png"), renderLeaderbeardIconPng(256));
    writeFileSync(join(iconsDir, "icon.png"), renderLeaderbeardIconPng(512));
    console.log("Generated RGBA PNG icons in desktop-linux/src-tauri/icons/");
  }

  if (args.has("--check")) {
    const distDir = join(desktopDir, "dist");
    if (existsSync(distDir)) {
      for (const [name, expected] of Object.entries(files)) {
        const p = join(distDir, name);
        if (!existsSync(p) || readFileSync(p, "utf8") !== expected) {
          throw new Error(`desktop-linux/dist/${name} is out of date; run node desktop-linux/scripts/build-dist.ts`);
        }
      }
    }
    console.log("desktop-linux build-dist --check passed.");
    return;
  }

  const distDir = join(desktopDir, "dist");
  mkdirSync(distDir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(distDir, name), content, "utf8");
  }
  console.log("Built desktop-linux/dist/ assets.");
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isCli) {
  main();
}
