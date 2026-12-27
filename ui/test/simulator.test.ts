// SPDX-License-Identifier: Apache-2.0
// Tests for Leaderbeard Forge of Standings: 20% Q0 start, 10 blueprints, Balatro synergy deck,
// Live 2D Quadrant simulator, 3 real Audit Bosses, Anvil Seal modal, light-only palette, and asset sync.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { AI_SURFACE_IDS } from "../../mcp/surfaces.ts";
import { buildForgeAssetsContent } from "../../scripts/build-forge-assets.ts";
import {
  approveAnvilSeal,
  closeAnvilSealModal,
  computeProgressPercent,
  createInitialForgeState,
  exportForgeBundle,
  getForgeSynergy,
  openAnvilSealModal,
  rebalanceCriteriaWeights,
  runAllBossBattles,
  runBossBattle,
  selectTopicBlueprint,
  setActiveQuest,
  simulateQuadrant,
  toggleBossFault,
  toggleHudOption,
  toggleShieldCard,
  TOPIC_BLUEPRINTS,
  updateCriterionWeightPct,
  updateSimulatorControl,
  updateTextField,
} from "../src/forge-model.ts";
import { renderForgeDocument, renderForgeMarkup } from "../src/forge-ui.ts";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(TEST_DIR, "../..");

test("Q0 starts at 20% endowed progress with 3.0x Grand Herald Integrity and all 10 blueprints valid", () => {
  const initial = createInitialForgeState("startups");
  assert.equal(initial.activeQuest, "q0");
  assert.equal(computeProgressPercent(initial), 20);
  const synergy = getForgeSynergy(initial);
  assert.equal(synergy.multiplier, 3.0);
  assert.equal(synergy.activeCount, 6);
  assert.equal(synergy.label, "Grand Herald Integrity");

  assert.equal(TOPIC_BLUEPRINTS.length, 10);
  for (const bp of TOPIC_BLUEPRINTS) {
    const state = selectTopicBlueprint(initial, bp.id);
    assert.equal(state.selectedTopic, bp.id);
    assert.equal(getForgeSynergy(state).multiplier, 3.0);
    const weightSum = state.criteria.reduce((acc, c) => acc + c.weight, 0);
    assert.ok(Math.abs(weightSum - 1.0) < 1e-6, `Blueprint ${bp.id} weights summed to ${weightSum}`);
  }

  const sponsors = selectTopicBlueprint(initial, "sponsors");
  assert.equal(sponsors.coreRegisterOnly, true);
  assert.equal(sponsors.keeperName, "Sponsorus");

  const mentors = selectTopicBlueprint(initial, "mentors");
  assert.equal(mentors.proofUnit, "hours");
  assert.equal(mentors.keeperName, "Mentorus");
  const mentorSim = simulateQuadrant(mentors);
  assert.ok(mentorSim.points.some((p) => p.proofStanding?.displayRange.endsWith("hrs")));

  const contributors = selectTopicBlueprint(initial, "contributors");
  assert.equal(contributors.proofUnit, "lines");
  assert.equal(contributors.coreRegisterOnly, true);

  const econDev = selectTopicBlueprint(initial, "economic-development");
  assert.equal(econDev.proofUnit, "usd");
  assert.equal(econDev.coreRegisterOnly, true);

  const angelInvestors = selectTopicBlueprint(initial, "angel-investors");
  assert.equal(angelInvestors.proofUnit, "usd");
  assert.equal(angelInvestors.coreRegisterOnly, true);
  assert.equal(angelInvestors.keeperName, "Leaderbeard");

  const firms = TOPIC_BLUEPRINTS.find((bp) => bp.id === "investors");
  assert.equal(firms?.title, "Investment Firms Leaderboard");
});

test("Balatro Synergy Deck, weight rebalance, and Live 2D Quadrant Simulator respond to controls", () => {
  let state = createInitialForgeState("startups");

  // Unbalanced Weight Cards drop Balanced Criteria Shield (-0.4x)
  state = updateCriterionWeightPct(state, "product_innovation", 40);
  assert.equal(getForgeSynergy(state).multiplier, 2.6);

  // Auto-rebalance restores exact 1.00 and 3.0x
  state = rebalanceCriteriaWeights(state);
  assert.equal(getForgeSynergy(state).multiplier, 3.0);

  // Toggling Bayesian + Top-Public shields changes synergy and quadrant visibility
  state = toggleShieldCard(state, "bayesianEnabled");
  assert.equal(getForgeSynergy(state).multiplier, 2.6);

  const simBase = simulateQuadrant(state);
  assert.equal(simBase.collectingCount, 1);
  assert.equal(simBase.gatedCount, 1);
  assert.equal(simBase.plottedCount, 3);

  // Adding +3 verified ratings moves the collecting org (3 -> 6) past quorum 5
  const simPlus = simulateQuadrant(updateSimulatorControl(state, "extraRatingsPerEntity", 3));
  assert.equal(simPlus.collectingCount, 0);
});

test("HUD toggles (Express Mode, Hide Game HUD, Pause Motion) and Advanced drawer render cleanly", () => {
  let state = createInitialForgeState("investors");
  state = setActiveQuest(state, "q2");
  state = { ...state, advancedOpen: true };
  state = toggleHudOption(state, "expressMode");
  state = toggleHudOption(state, "hideGameHud");
  state = toggleHudOption(state, "pauseMotion");

  const html = renderForgeMarkup(state);
  assert.ok(html.includes('data-motion="paused"'));
  assert.ok(html.includes('data-hud="minimal"'));
  assert.ok(html.includes("Leaderbeard Setup Utility"));
  assert.ok(html.includes("AI-powered Hero Agent"));
  assert.ok(html.includes("can make mistakes"));
  assert.ok(html.includes("Bayesian formula:"));
  // Top-public caution tier labels never leak in public simulation table
  const simTableMatch = html.match(/<table class="sim-table">[\s\S]*?<\/table>/);
  assert.ok(simTableMatch, "expected sim-table in Q2 markup");
  assert.equal(simTableMatch[0].includes("Gremlin"), false);
  assert.equal(simTableMatch[0].includes("Goblin"), false);

  // Character-register blueprints show all 5 Karma Tier portraits; Core-register stays text-only.
  const startupsQ2 = renderForgeMarkup(setActiveQuest(createInitialForgeState("startups"), "q2"));
  assert.ok(startupsQ2.includes("data-karma-tier-ladder"));
  assert.equal((startupsQ2.match(/class="tier-portrait"/g) ?? []).length, 5);
  const sponsorsQ2 = renderForgeMarkup(setActiveQuest(createInitialForgeState("sponsors"), "q2"));
  assert.ok(sponsorsQ2.includes("data-karma-tier-ladder"));
  assert.equal(sponsorsQ2.includes("class=\"tier-portrait\""), false);
  assert.equal(sponsorsQ2.includes("class=\"tier-portrait-inline\""), false);

  const q1Html = renderForgeMarkup(setActiveQuest(createInitialForgeState("startups"), "q1"));
  assert.ok(q1Html.includes("Hero Agent Name"));
  assert.ok(q1Html.includes("Hero Agent identity"));
  assert.equal(q1Html.includes("AI Keeper Name"), false);
  assert.equal(/ai[-_ ]agents?/i.test(q1Html), false);
});

test("3 Real Audit Boss Battles defeat cleanly and catch real faults, then Anvil Seal approves", () => {
  let state = createInitialForgeState("startups");
  state = runAllBossBattles(state);
  assert.equal(state.bosses.phantomLedger?.defeated, true);
  assert.equal(state.bosses.brigaderSwarm?.defeated, true);
  assert.equal(state.bosses.towerOfBabel?.defeated, true);
  assert.equal(state.bosses.towerOfBabel?.checkedSurfaces.length, AI_SURFACE_IDS.length);

  // Fault injection must cause each boss to detect the real violation
  const b1Fault = runBossBattle(toggleBossFault(state, "phantomLedger"), "phantom-ledger");
  assert.equal(b1Fault.bosses.phantomLedger?.defeated, false);

  const b2Fault = runBossBattle(toggleBossFault(state, "brigaderSwarm"), "brigader-swarm");
  assert.equal(b2Fault.bosses.brigaderSwarm?.defeated, false);

  const b3Fault = runBossBattle(toggleBossFault(state, "towerOfBabel"), "tower-of-babel");
  assert.equal(b3Fault.bosses.towerOfBabel?.defeated, false);

  // Blocking .cn endpoint fails Boss 3 and Anvil Seal approval
  const cnState = updateTextField(state, "mcpEndpointUrl", "https://bad.example.cn/mcp");
  const cnSeal = approveAnvilSeal(cnState, "2026-12-12T00:00:00.000Z");
  assert.equal(cnSeal.ok, false);

  // Clean state stamps Anvil Seal to 100% progress and exports 13-surface bundle
  let clean = setActiveQuest(state, "q1");
  clean = setActiveQuest(clean, "q2");
  clean = setActiveQuest(clean, "q3");
  clean = setActiveQuest(clean, "q4");
  clean = setActiveQuest(clean, "q5");
  clean = openAnvilSealModal(clean);
  assert.equal(clean.anvil.modalOpen, true);
  clean = closeAnvilSealModal(clean);
  assert.equal(clean.anvil.modalOpen, false);

  const sealed = approveAnvilSeal(clean, "2026-12-12T00:00:00.000Z");
  assert.equal(sealed.ok, true);
  assert.equal(sealed.state.anvil.sealed, true);
  assert.equal(computeProgressPercent(sealed.state), 100);

  const exported = exportForgeBundle(sealed.state);
  assert.equal(exported.surfaces.length, AI_SURFACE_IDS.length);
  assert.equal(exported.synergy.multiplier, 3.0);
});

test("strict light-only palette, zero forbidden tokens, and fresh worker/src/forge-assets.ts bundle", () => {
  const css = readFileSync(join(REPO_ROOT, "ui/styles.css"), "utf8");
  const indexHtml = readFileSync(join(REPO_ROOT, "ui/index.html"), "utf8");
  const modelSrc = readFileSync(join(REPO_ROOT, "ui/src/forge-model.ts"), "utf8");
  const uiSrc = readFileSync(join(REPO_ROOT, "ui/src/forge-ui.ts"), "utf8");
  const assetsSrc = readFileSync(join(REPO_ROOT, "worker/src/forge-assets.ts"), "utf8");

  // Palette verification
  assert.ok(css.includes("#ffffff"));
  assert.ok(css.includes("#001970"));
  assert.ok(css.includes("#ffd100"));
  assert.ok(css.includes("light only"));
  assert.ok(indexHtml.includes("light only"));

  // Zero dark mode, zero black/#000, zero store pricing leaks
  const boundaryLeakRegex = new RegExp("\\$9" + "9\\b");
  for (const [name, text] of [
    ["ui/styles.css", css],
    ["ui/index.html", indexHtml],
    ["ui/src/forge-model.ts", modelSrc],
    ["ui/src/forge-ui.ts", uiSrc],
  ] as const) {
    assert.equal(/prefers-color-scheme:\s*dark/i.test(text), false, `${name} must not define dark mode`);
    assert.equal(/#000\b|#000000\b|\bblack\b|rgba\(\s*0\s*,\s*0\s*,\s*0/i.test(text), false, `${name} used forbidden black`);
    assert.equal(boundaryLeakRegex.test(text), false, `${name} leaked restricted price token`);
  }

  // Freshness check against scripts/build-forge-assets.ts
  const expectedAssets = buildForgeAssetsContent(REPO_ROOT);
  assert.equal(assetsSrc, expectedAssets, "worker/src/forge-assets.ts is out of sync; run node scripts/build-forge-assets.ts");

  // Execute transpiled browser script inside a minimal DOM mock to prove zero browser runtime errors
  const docHtml = renderForgeDocument(createInitialForgeState("startups"), css, "// noop");
  assert.ok(docHtml.includes("Q0: Forge Lit"));

  const listeners = new Map<string, () => void>();
  const mockRoot = {
    innerHTML: "",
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
  const assetExports: Record<string, string> = {};
  // Extract FORGE_CLIENT_JS from generated module via vm
  const scriptMatch = assetsSrc.match(/export const FORGE_CLIENT_JS: string = (".*");/s);
  assert.ok(scriptMatch && scriptMatch[1]);
  const clientJs = JSON.parse(scriptMatch[1]) as string;
  vm.runInNewContext(clientJs, {
    URL,
    TextEncoder,
    TextDecoder,
    navigator: {},
    document: {
      getElementById(id: string) {
        return id === "forge-root" ? mockRoot : null;
      },
    },
  });
  void assetExports;
  assert.ok(mockRoot.innerHTML.includes("Q0: Forge Lit"));
  assert.ok(listeners.has("click"));
  assert.ok(listeners.has("input"));

  // Verify data-topic="mentors" hydrates via FORGE_CLIENT_JS without reverting to startups
  const mentorAttrs: Record<string, string> = {
    "data-topic": "mentors",
    "data-community-name": "Colorado Mentors Hub",
    "data-site-url": "https://mentors.example",
    "data-mcp-url": "https://mentors.example/mcp",
  };
  const mockMentorRoot = {
    innerHTML: "",
    getAttribute(key: string) {
      return mentorAttrs[key] ?? null;
    },
    addEventListener() {},
    removeEventListener() {},
    querySelector() {
      return null;
    },
  };
  vm.runInNewContext(clientJs, {
    URL,
    TextEncoder,
    TextDecoder,
    navigator: {},
    document: {
      getElementById(id: string) {
        return id === "forge-root" ? mockMentorRoot : null;
      },
    },
  });
  assert.ok(mockMentorRoot.innerHTML.includes('<div class="value">Mentors</div>'));
});
