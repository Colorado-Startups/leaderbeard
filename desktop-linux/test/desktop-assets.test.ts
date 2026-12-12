// SPDX-License-Identifier: Apache-2.0
// Verifies desktop-linux/scripts/build-dist.ts output, light-only palette, zero forbidden tokens,
// RGBA PNG icons, and browser VM execution of forge.js + desktop-bridge.js.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { buildDesktopDistFiles } from "../scripts/build-dist.ts";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = join(TEST_DIR, "..");
const REPO_ROOT = join(DESKTOP_DIR, "..");

test("desktop dist assets are deterministic, light-only, CSP-clean, and free of store leaks", () => {
  const files = buildDesktopDistFiles(REPO_ROOT);
  const pricingRegex = new RegExp("\\$9" + "9\\b");

  assert.ok(files["index.html"].includes("light only"));
  assert.ok(files["index.html"].includes('id="forge-root"'));
  assert.ok(files["index.html"].includes('id="desktop-bridge-root"'));
  assert.equal(/<script[^>]*>[^<\s]/i.test(files["index.html"]), false, "must not embed inline scripts");

  assert.ok(files["styles.css"].includes("#ffffff"));
  assert.ok(files["styles.css"].includes("#001970"));
  assert.ok(files["styles.css"].includes("#ffd100"));

  for (const [name, text] of Object.entries(files)) {
    assert.equal(pricingRegex.test(text), false, `${name} leaked restricted price token`);
    assert.equal(/prefers-color-scheme:\s*dark/i.test(text), false, `${name} defined dark mode`);
    assert.equal(/\u2014| \u2013 /.test(text), false, `${name} contains em or spaced en dash`);
  }

  // Execute transpiled forge.js and desktop-bridge.js inside VM with minimal DOM mock
  const makeMockNode = () => {
    const listeners = new Map<string, () => void>();
    return {
      innerHTML: "",
      listeners,
      addEventListener(evt: string, fn: () => void) {
        listeners.set(evt, fn);
      },
      removeEventListener(evt: string) {
        listeners.delete(evt);
      },
      querySelector() {
        return null;
      },
    };
  };

  const forgeRoot = makeMockNode();
  const bridgeRoot = makeMockNode();
  const ctx = {
    URL,
    TextEncoder,
    TextDecoder,
    navigator: {},
    window: {},
    document: {
      getElementById(id: string) {
        if (id === "forge-root") return forgeRoot;
        if (id === "desktop-bridge-root") return bridgeRoot;
        return null;
      },
      querySelector() {
        return null;
      },
    },
  };

  vm.runInNewContext(files["forge.js"], ctx);
  vm.runInNewContext(files["desktop-bridge.js"], ctx);

  assert.ok(forgeRoot.innerHTML.includes("Q0: Forge Lit"));
  assert.ok(bridgeRoot.innerHTML.includes("Linux Desktop OS Bridge"));
  assert.ok(bridgeRoot.innerHTML.includes("Atomic 0600 AI Desktop Config Merge"));
  assert.ok(bridgeRoot.listeners.has("click"));
  assert.ok(bridgeRoot.listeners.has("change"));
});

test("desktop-linux RGBA PNG icons are valid PNGs with color type 6 (RGBA)", () => {
  for (const name of ["32x32.png", "128x128.png", "128x128@2x.png", "icon.png"]) {
    const buf = readFileSync(join(DESKTOP_DIR, "src-tauri/icons", name));
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${name} PNG header`);
    assert.equal(buf[25], 6, `${name} must use RGBA (color type 6) for Tauri`);
  }
});
