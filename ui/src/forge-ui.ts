// SPDX-License-Identifier: Apache-2.0
// Pure SSR + browser-hydrated renderer and interactive controller for Leaderbeard Forge of Standings.

import {
  LATEST_PROTOCOL_VERSION,
  LEGACY_PROTOCOL_VERSION,
} from "@colorado-startups/character-kit/worker";
import { AI_SURFACE_IDS, buildAllSurfaceConfigs } from "../../mcp/surfaces.ts";
import { portraitForTierId } from "../../src/karma-tier-portraits.ts";
import { RATING_TIERS } from "../../src/tiers.ts";
import type { QuadrantId } from "../../src/types.ts";
import {
  allBossesDefeated,
  approveAnvilSeal,
  buildLeaderboardConfigFromState,
  closeAnvilSealModal,
  computeProgressPercent,
  createInitialForgeState,
  criteriaWeightSum,
  DISCLOSURE,
  INSTRUCTIONS,
  exportForgeBundle,
  getBlueprint,
  getForgeSynergy,
  isCriteriaWeightSumOk,
  openAnvilSealModal,
  QUEST_ORDER,
  rebalanceCriteriaWeights,
  runAllBossBattles,
  runBossBattle,
  selectTopicBlueprint,
  setActiveQuest,
  SHIELD_CARDS,
  simulateQuadrant,
  toggleBossFault,
  toggleHudOption,
  toggleShieldCard,
  TOPIC_BLUEPRINTS,
  updateCriterionWeightPct,
  updateNumericField,
  updateSimulatorControl,
  updateTextField,
  validateEndpointCheck,
  validateForgeConfigLocally,
  type BossFaultFlags,
  type ForgeState,
  type HudSettings,
  type QuadrantSimulationResult,
  type QuestId,
  type ShieldDeckState,
  type SimulatorControls,
} from "./forge-model.ts";

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function quadrantLabel(quadrant: QuadrantId): string {
  switch (quadrant) {
    case "community-champions":
      return "Community Champions";
    case "beloved-emerging":
      return "Beloved Emerging";
    case "high-proof-building-karma":
      return "High Proof, Building Karma";
    case "directory-only":
      return "Directory Only";
  }
}

export function renderQuadrantSimulatorSvg(
  sim: QuadrantSimulationResult,
  showPortraits = true,
): string {
  const width = 560;
  const height = 310;
  const padLeft = 56;
  const padRight = 22;
  const padTop = 26;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const midX = padLeft + plotW / 2;
  const karmaThresholdY = padTop + plotH * (1 - (3.6 - 1) / 4);

  const plotted = sim.points.filter((p) => p.proofStanding !== null && p.karmaAggregate !== null);
  const pointsSvg = plotted
    .map((p) => {
      const proofPct = p.proofStanding!.proofPercentile;
      const karmaVal = p.karmaAggregate!.bayesianScore;
      const cx = padLeft + (proofPct / 100) * plotW;
      const cy = padTop + (1 - (karmaVal - 1) / 4) * plotH;
      const fill =
        p.quadrant === "community-champions"
          ? "#15803d"
          : p.quadrant === "beloved-emerging"
            ? "#1d4ed8"
            : "#b45309";
      const anchor = cx > width - 135 ? "end" : "start";
      const dx = cx > width - 135 ? -9 : 9;
      return `<g>
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="7" fill="${fill}" stroke="#ffd100" stroke-width="2" />
        <text x="${(cx + dx).toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="${anchor}" font-size="11" font-weight="700" fill="#001970">${escapeHtml(p.name.split(" ").slice(0, 2).join(" "))}</text>
      </g>`;
    })
    .join("");

  const rowsHtml = sim.points
    .map((p) => {
      const proofTxt = p.proofStanding ? `${escapeHtml(p.proofStanding.displayRange)} (${p.proofStanding.proofPercentile}th)` : "Pending March";
      let karmaTxt = `Collecting (${p.ratingsCount}/${p.quorumTarget})`;
      if (p.visibilityStatus === "public" && p.karmaAggregate) {
        const tier = p.karmaAggregate.tier;
        const iconHtml = showPortraits
          ? `<img class="tier-portrait-inline" src="${portraitForTierId(tier.id).dataUri}" alt="" aria-hidden="true" width="22" height="22" />`
          : "";
        karmaTxt = `${iconHtml}${p.karmaAggregate.bayesianScore.toFixed(2)} (${escapeHtml(tier.label)})`;
      } else if (p.visibilityStatus === "gated-caution") {
        karmaTxt = "Member-gated (caution shielded)";
      }
      return `<tr>
        <td><strong>${escapeHtml(p.name)}</strong></td>
        <td>${proofTxt}</td>
        <td>${karmaTxt}</td>
        <td>${escapeHtml(quadrantLabel(p.quadrant))}</td>
      </tr>`;
    })
    .join("");

  return `
    <svg viewBox="0 0 ${width} ${height}" class="quadrant-svg" role="img" aria-label="Live 2D Proof Dollar vs Community Karma Quadrant Simulator">
      <rect x="${padLeft}" y="${padTop}" width="${plotW / 2}" height="${karmaThresholdY - padTop}" fill="#eff6ff" />
      <rect x="${midX}" y="${padTop}" width="${plotW / 2}" height="${karmaThresholdY - padTop}" fill="#f0fdf4" />
      <rect x="${padLeft}" y="${karmaThresholdY}" width="${plotW / 2}" height="${padTop + plotH - karmaThresholdY}" fill="#f8fafc" />
      <rect x="${midX}" y="${karmaThresholdY}" width="${plotW / 2}" height="${padTop + plotH - karmaThresholdY}" fill="#fffbeb" />
      <rect x="${padLeft}" y="${padTop}" width="${plotW}" height="${plotH}" fill="none" stroke="#cbd5e1" stroke-width="1.5" />
      <line x1="${midX}" y1="${padTop}" x2="${midX}" y2="${padTop + plotH}" stroke="#001970" stroke-dasharray="4 4" stroke-opacity="0.45" />
      <line x1="${padLeft}" y1="${karmaThresholdY}" x2="${padLeft + plotW}" y2="${karmaThresholdY}" stroke="#001970" stroke-dasharray="4 4" stroke-opacity="0.45" />
      <text x="${padLeft + 10}" y="${padTop + 18}" font-size="11" font-weight="700" fill="#1d4ed8">Beloved Emerging (${sim.quadrantCounts["beloved-emerging"]})</text>
      <text x="${midX + 10}" y="${padTop + 18}" font-size="11" font-weight="700" fill="#15803d">Community Champions (${sim.quadrantCounts["community-champions"]})</text>
      <text x="${padLeft + 10}" y="${padTop + plotH - 10}" font-size="11" font-weight="700" fill="#475569">Directory Only (${sim.quadrantCounts["directory-only"]})</text>
      <text x="${midX + 10}" y="${padTop + plotH - 10}" font-size="11" font-weight="700" fill="#b45309">High Proof, Building Karma (${sim.quadrantCounts["high-proof-building-karma"]})</text>
      <text x="${padLeft + plotW / 2}" y="${height - 10}" text-anchor="middle" font-size="12" font-weight="700" fill="#001970">Past-Year Proof Percentile</text>
      <text x="16" y="${padTop + plotH / 2}" text-anchor="middle" transform="rotate(-90 16 ${padTop + plotH / 2})" font-size="12" font-weight="700" fill="#001970">Bayesian Karma (1.0 to 5.0)</text>
      ${pointsSvg}
    </svg>
    <p class="muted">Plotted ${sim.plottedCount} organizations with both verified Proof ($) and public Karma; ${sim.collectingCount} collecting quorum and ${sim.gatedCount} member-gated.</p>
    <table class="sim-table">
      <thead>
        <tr>
          <th>Sample Organization</th>
          <th>Proof ($)</th>
          <th>Community Karma</th>
          <th>2D Quadrant</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>`;
}

function renderProgressBlock(state: ForgeState): string {
  const pct = computeProgressPercent(state);
  const label = state.hud.hideGameHud
    ? `Setup Progress: ${pct}%`
    : `Q0 Forge Lit Endowed Progress: ${pct}%`;
  return `
    <div class="progress-meta">
      <span>${label}</span>
      <span>${state.anvil.sealed ? `Sealed (${escapeHtml(state.anvil.sealCode ?? "VERIFIED")})` : "Reversible Local Draft"}</span>
    </div>
    <div class="progress-track" role="progressbar" aria-label="Forge setup progress" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
      <div class="progress-fill" style="width: ${pct}%"></div>
    </div>`;
}

function renderSynergyPill(state: ForgeState): string {
  const synergy = getForgeSynergy(state);
  return state.hud.hideGameHud
    ? `Integrity: ${synergy.multiplier.toFixed(1)}x (${synergy.activeCount}/6)`
    : `${synergy.multiplier.toFixed(1)}x ${escapeHtml(synergy.label)} (${synergy.activeCount}/6 Shields)`;
}

function renderQuestQ0(state: ForgeState): string {
  const synergy = getForgeSynergy(state);
  const bp = getBlueprint(state.selectedTopic);
  return `
    <section class="quest-panel" id="quest-q0">
      <div class="quest-header">
        <div>
          <h2>${state.hud.hideGameHud ? "Overview & Verified Defaults" : "Q0: Forge Lit (20% Endowed Start)"}</h2>
          <p>Sensible Colorado dual-pillar defaults are pre-loaded so you start 20% forged with zero empty screens.</p>
        </div>
        <span class="tag">${state.hud.hideGameHud ? "Ready" : "20% Endowed"}</span>
      </div>
      <div class="kpi-strip">
        <div class="kpi-box">
          <div class="label">Active Blueprint</div>
          <div class="value">${escapeHtml(bp.label)}</div>
        </div>
        <div class="kpi-box">
          <div class="label">Integrity Multiplier</div>
          <div class="value">${synergy.multiplier.toFixed(1)}x</div>
        </div>
        <div class="kpi-box">
          <div class="label">Quorum &amp; Decay</div>
          <div class="value">${state.minPublicRatings} / ${state.halfLifeMonths}m</div>
        </div>
        <div class="kpi-box">
          <div class="label">AI Desktops</div>
          <div class="value">${AI_SURFACE_IDS.length} MCP</div>
        </div>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="goto-quest" data-quest="q1">Continue to Q1: Topic Blueprint</button>
        <button type="button" class="btn btn-gold" data-action="run-all-bosses">Run All 3 Audit Bosses Now</button>
        <button type="button" class="btn btn-secondary" data-action="toggle-hud" data-hud="expressMode">${state.hud.expressMode ? "Switch to Guided Quests" : "Enable Express Mode"}</button>
      </div>
    </section>`;
}

function renderQuestQ1(state: ForgeState): string {
  const cards = TOPIC_BLUEPRINTS.map((bp) => {
    const active = state.selectedTopic === bp.id;
    return `
      <button type="button" class="blueprint-card" data-action="select-blueprint" data-topic="${bp.id}" aria-pressed="${active ? "true" : "false"}">
        <div class="blueprint-card-top">
          <span class="blueprint-title">${escapeHtml(bp.label)}</span>
          <span class="tag ${bp.coreRegisterOnly ? "tag-navy" : ""}">${bp.coreRegisterOnly ? "Core-Register UI" : escapeHtml(bp.keeperName)}</span>
        </div>
        <div class="muted">${escapeHtml(bp.subtitle)}</div>
        <div class="muted"><strong>Proof:</strong> ${escapeHtml(bp.proofMetricName)} (${bp.criteria.length} criteria)</div>
      </button>`;
  }).join("");

  return `
    <section class="quest-panel" id="quest-q1">
      <div class="quest-header">
        <div>
          <h2>${state.hud.hideGameHud ? "1. Topic Blueprint & Identity" : "Q1: 1-Click Topic Blueprint Cards"}</h2>
          <p>Pick a community blueprint to load criteria weights, Hero Agent identity, and Proof ($) unit conventions.</p>
        </div>
        <span class="tag">${escapeHtml(state.keeperName)}</span>
      </div>
      <div class="blueprint-grid">${cards}</div>
      <div class="field-grid">
        <label class="text-field">
          Community Name
          <input type="text" data-text-field="communityName" value="${escapeHtml(state.communityName)}" maxlength="120" />
        </label>
        <label class="text-field">
          Kebab-Case Slug
          <input type="text" data-text-field="slug" value="${escapeHtml(state.slug)}" maxlength="80" />
        </label>
        <label class="text-field">
          Hero Agent Name
          <input type="text" data-text-field="keeperName" value="${escapeHtml(state.keeperName)}" maxlength="40" />
        </label>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="goto-quest" data-quest="q2">Next: Q2 Rubric Synergy Deck</button>
      </div>
    </section>`;
}

function renderWeightsSummary(state: ForgeState): string {
  const sumPct = Math.round(criteriaWeightSum(state.criteria) * 100);
  const ok = isCriteriaWeightSumOk(state.criteria);
  return ok
    ? `<span class="ok-banner">Weight Cards balanced: ${sumPct}% (+0.4x Balanced Criteria Shield active)</span>`
    : `<span class="error-banner">Weight Cards currently sum to ${sumPct}% (must equal 100% for valid config and +0.4x Shield)</span>`;
}

function renderAdvancedPreview(state: ForgeState): string {
  const config = buildLeaderboardConfigFromState(state);
  const errors = validateForgeConfigLocally(config);
  const errHtml =
    errors.length > 0
      ? `<div class="error-banner">${errors.map((e) => escapeHtml(e)).join(" | ")}</div>`
      : `<div class="ok-banner">Config passes strict schema validation (C = ${config.karma.priorMean.toFixed(1)}, m = ${config.karma.bayesianM}, ${config.karma.halfLifeMonths}m half-life, ${config.karma.visibilityMode}).</div>`;
  return `${errHtml}<pre class="code-preview">${escapeHtml(JSON.stringify(config, null, 2))}</pre>`;
}

function renderKarmaTierLadder(coreRegisterOnly: boolean): string {
  const items = RATING_TIERS.map((tier) => {
    const portrait = portraitForTierId(tier.id);
    const imgHtml = coreRegisterOnly
      ? ""
      : `<img class="tier-portrait" src="${portrait.dataUri}" alt="" aria-hidden="true" width="48" height="48" />`;
    return `<div class="tier-ladder-item tier-ladder-item--${portrait.id}" data-karma-tier-card="${portrait.id}">${imgHtml}<span class="tier-ladder-label">${escapeHtml(tier.label)}</span><span class="tier-ladder-range">${tier.min.toFixed(2)} to ${tier.max.toFixed(2)}</span></div>`;
  }).join("");
  return `<div class="subcard" data-karma-tier-ladder><h3>5-Tier Karma Ladder</h3><div class="tier-ladder-grid">${items}</div></div>`;
}

function renderQuestQ2(state: ForgeState): string {
  const sim = simulateQuadrant(state);
  const synergy = getForgeSynergy(state);
  const weightCards = state.criteria
    .map((c) => {
      const pct = Math.round(c.weight * 100);
      return `
        <div class="weight-card">
          <div class="weight-card-head">
            <span>${escapeHtml(c.label)}</span>
            <span data-weight-readout="${escapeHtml(c.id)}">${pct}%</span>
          </div>
          <input type="range" min="5" max="60" step="1" value="${pct}" data-weight-id="${escapeHtml(c.id)}" aria-label="${escapeHtml(c.label)} weight percent" />
        </div>`;
    })
    .join("");

  const shieldCards = SHIELD_CARDS.map((card) => {
    const active =
      card.id === "criteriaWeightsSumOk"
        ? isCriteriaWeightSumOk(state.criteria)
        : state.shields[card.id];
    const attrs = card.autoDerived
      ? `data-active="${active ? "true" : "false"}" disabled`
      : `data-action="toggle-shield" data-shield="${card.id}" data-active="${active ? "true" : "false"}" aria-pressed="${active ? "true" : "false"}"`;
    return `
      <button type="button" class="shield-card" ${attrs}>
        <div class="shield-card-head">
          <span>${escapeHtml(card.title)}</span>
          <span class="tag ${active ? "tag-green" : ""}">${active ? card.bonusLabel : "Off"}</span>
        </div>
        <div class="muted">${escapeHtml(card.plainSummary)}</div>
      </button>`;
  }).join("");

  return `
    <section class="quest-panel" id="quest-q2">
      <div class="quest-header">
        <div>
          <h2>${state.hud.hideGameHud ? "2. Scoring Criteria, Integrity Shields & Simulator" : "Q2: Balatro Rubric Synergy Deck & Live Quadrant Simulator"}</h2>
          <p>Adjust Weight Cards, toggle Integrity Shield Cards (${synergy.multiplier.toFixed(1)}x), and watch entities move live on the 2D Quadrant.</p>
        </div>
        <button type="button" class="btn btn-secondary" data-action="rebalance-weights">Auto-Balance Weights to 100%</button>
      </div>

      <div class="deck-layout">
        <div>
          <div class="subcard">
            <h3>${state.hud.hideGameHud ? "Criteria Weight Sliders" : "Weight Cards (Must Sum to 100%)"}</h3>
            <div data-region="weights-sum">${renderWeightsSummary(state)}</div>
            <div class="weight-grid" style="margin-top: 10px;">${weightCards}</div>
          </div>

          <div class="subcard">
            <h3>${state.hud.hideGameHud ? "Integrity Guardrails" : "Shield Cards (1.0x to 3.0x Multiplier)"}</h3>
            <div class="shield-grid">${shieldCards}</div>
          </div>

          <div class="subcard">
            <h3>Plain-Language Sliders</h3>
            <div class="slider-grid">
              <label class="slider-field">
                <span>Minimum verified ratings before public rank: <span class="slider-readout" data-num-readout="minPublicRatings">${state.minPublicRatings}</span></span>
                <input type="range" min="1" max="20" step="1" value="${state.minPublicRatings}" data-num-field="minPublicRatings" />
              </label>
              <label class="slider-field">
                <span>Small-sample anchor weight (m): <span class="slider-readout" data-num-readout="bayesianM">${state.bayesianM}</span></span>
                <input type="range" min="1" max="50" step="1" value="${state.bayesianM}" data-num-field="bayesianM" />
              </label>
              <label class="slider-field">
                <span>Rating freshness half-life (months): <span class="slider-readout" data-num-readout="halfLifeMonths">${state.halfLifeMonths}</span></span>
                <input type="range" min="3" max="60" step="1" value="${state.halfLifeMonths}" data-num-field="halfLifeMonths" />
              </label>
              <label class="slider-field">
                <span>Auto-purge private Proof ($) sheets (days): <span class="slider-readout" data-num-readout="rawPurgeDays">${state.rawPurgeDays}</span></span>
                <input type="range" min="14" max="180" step="1" value="${state.rawPurgeDays}" data-num-field="rawPurgeDays" />
              </label>
            </div>
          </div>
        </div>

        <div>
          <div class="subcard">
            <h3>Live 2D Proof ($) x Karma Quadrant Simulator</h3>
            <div class="slider-grid" style="margin-bottom: 12px;">
              <label class="slider-field">
                <span>Add verified ratings per org: <span class="slider-readout" data-sim-readout="extraRatingsPerEntity">+${state.simulator.extraRatingsPerEntity}</span></span>
                <input type="range" min="0" max="10" step="1" value="${state.simulator.extraRatingsPerEntity}" data-sim-field="extraRatingsPerEntity" />
              </label>
              <label class="slider-field">
                <span>Simulate low-score wave (1.0): <span class="slider-readout" data-sim-readout="brigaderLowRatings">${state.simulator.brigaderLowRatings}</span></span>
                <input type="range" min="0" max="15" step="1" value="${state.simulator.brigaderLowRatings}" data-sim-field="brigaderLowRatings" />
              </label>
              <label class="slider-field">
                <span>Sample rating age (months): <span class="slider-readout" data-sim-readout="ratingAgeMonths">${state.simulator.ratingAgeMonths}m</span></span>
                <input type="range" min="0" max="48" step="1" value="${state.simulator.ratingAgeMonths}" data-sim-field="ratingAgeMonths" />
              </label>
            </div>
            <div data-region="quadrant-sim">${renderQuadrantSimulatorSvg(sim, !state.coreRegisterOnly)}</div>
          </div>

          ${renderKarmaTierLadder(state.coreRegisterOnly)}

          <div class="subcard">
            <button type="button" class="btn btn-secondary" data-action="toggle-advanced" aria-expanded="${state.advancedOpen ? "true" : "false"}">
              ${state.advancedOpen ? "Hide Advanced Formula & JSON" : "Advanced (Formula & Config JSON)"}
            </button>
            ${
              state.advancedOpen
                ? `<div style="margin-top: 12px;">
                    <p class="muted">Bayesian formula: (n * weightedAvg + m * C) / (n + m) where fixed prior C = 3.00. Exponential decay weight = 0.5^(monthsAgo / ${state.halfLifeMonths}).</p>
                    <div data-region="advanced-preview">${renderAdvancedPreview(state)}</div>
                  </div>`
                : `<div data-region="advanced-preview" style="display:none;"></div>`
            }
          </div>
        </div>
      </div>

      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="goto-quest" data-quest="q3">Next: Q3 GitHub Vault</button>
      </div>
    </section>`;
}

function renderQuestQ3(state: ForgeState): string {
  const config = buildLeaderboardConfigFromState(state);
  return `
    <section class="quest-panel" id="quest-q3">
      <div class="quest-header">
        <div>
          <h2>${state.hud.hideGameHud ? "3. GitHub Public Directory Vault" : "Q3: GitHub Vault (Public A-Z Directory & Zero PII)"}</h2>
          <p>GitHub stores only alphabetical first-party HTTPS directory entries and public configuration. Raw Proof ($) and emails never enter Git.</p>
        </div>
        <span class="tag">Zero PII in Git</span>
      </div>
      <div class="field-grid">
        <label class="text-field">
          GitHub Repository (owner/repo)
          <input type="text" data-text-field="githubRepo" value="${escapeHtml(state.githubRepo)}" maxlength="120" />
        </label>
        <label class="text-field">
          Past-Year Proof Metric Name
          <input type="text" data-text-field="proofMetricName" value="${escapeHtml(state.proofMetricName)}" maxlength="120" />
        </label>
      </div>
      <div class="subcard" style="margin-top: 14px;">
        <h3>Sanitized leaderboard.config.json Preview</h3>
        <pre class="code-preview">${escapeHtml(JSON.stringify(config, null, 2))}</pre>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="goto-quest" data-quest="q4">Next: Q4 Cloudflare Free Edge</button>
      </div>
    </section>`;
}

function renderQuestQ4(state: ForgeState): string {
  const siteCheck = validateEndpointCheck(state.siteUrl);
  return `
    <section class="quest-panel" id="quest-q4">
      <div class="quest-header">
        <div>
          <h2>${state.hud.hideGameHud ? "4. Cloudflare Edge Runtime" : "Q4: Cloudflare Free Edge (Worker + D1 + R2 + Turnstile)"}</h2>
          <p>D1 isolates raw Proof ($) intake with an automated ${state.rawPurgeDays}-day purge cron while R2 caches weekly public JSON snapshots.</p>
        </div>
        <span class="tag">Cron 0 3 * * *</span>
      </div>
      <div class="field-grid">
        <label class="text-field">
          Public HTTPS Site URL
          <input type="url" data-text-field="siteUrl" value="${escapeHtml(state.siteUrl)}" maxlength="200" />
        </label>
        <label class="text-field">
          Cloudflare Worker Name
          <input type="text" data-text-field="workerName" value="${escapeHtml(state.workerName)}" maxlength="80" />
        </label>
      </div>
      <div style="margin-top: 12px;">
        ${
          siteCheck.ok
            ? `<div class="ok-banner">HTTPS site URL verified: ${escapeHtml(siteCheck.normalized ?? state.siteUrl)}</div>`
            : `<div class="error-banner">${escapeHtml(siteCheck.error ?? "Invalid HTTPS site URL.")}</div>`
        }
      </div>
      <div class="kpi-strip" style="margin-top: 14px;">
        <div class="kpi-box">
          <div class="label">Daily Purge Cron</div>
          <div class="value">${state.rawPurgeDays}d Auto-Purge</div>
        </div>
        <div class="kpi-box">
          <div class="label">Bot Defense</div>
          <div class="value">${state.shields.verificationEnabled ? "Turnstile + Email" : "Warning: Disabled"}</div>
        </div>
        <div class="kpi-box">
          <div class="label">R2 Public Snapshots</div>
          <div class="value">Mondays 03:00 UTC</div>
        </div>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="goto-quest" data-quest="q5">Next: Q5 Pair ${AI_SURFACE_IDS.length} AI Desktops</button>
      </div>
    </section>`;
}

function renderQuestQ5(state: ForgeState): string {
  const endpointCheck = validateEndpointCheck(state.mcpEndpointUrl);
  const safeEndpoint = endpointCheck.normalized ?? "https://coloradostartups.org/mcp/leaderbeard";
  const surfaces = buildAllSurfaceConfigs({
    endpointUrl: safeEndpoint,
    serverName: state.slug || "leaderbeard",
    title: `${state.communityName || "Leaderbeard"} (${state.keeperName})`,
  });
  const activeSurface = surfaces.find((s) => s.id === state.selectedSurfaceId) ?? surfaces[0]!;

  const pills = surfaces
    .map(
      (s) =>
        `<button type="button" class="surface-pill" data-action="select-surface" data-surface="${s.id}" aria-pressed="${s.id === activeSurface.id ? "true" : "false"}">${escapeHtml(s.label)}</button>`,
    )
    .join("");

  return `
    <section class="quest-panel" id="quest-q5">
      <div class="quest-header">
        <div>
          <h2>${state.hud.hideGameHud ? "5. Dual-Spec MCP & AI Desktop Configs" : `Q5: Pair ${AI_SURFACE_IDS.length} AI Desktops (${LATEST_PROTOCOL_VERSION} + ${LEGACY_PROTOCOL_VERSION})`}</h2>
          <p>Generates client snippets for all ${surfaces.length} AI Desktops over HTTPS while automatically blocking .cn and PRC-hosted domains.</p>
        </div>
        <span class="tag">${surfaces.length} Surfaces</span>
      </div>
      <label class="text-field">
        HTTPS MCP Endpoint URL
        <input type="url" data-text-field="mcpEndpointUrl" value="${escapeHtml(state.mcpEndpointUrl)}" maxlength="240" />
      </label>
      <div style="margin-top: 10px;">
        ${
          endpointCheck.ok
            ? `<div class="ok-banner">Safe HTTPS MCP endpoint verified (.cn and PRC domains blocked).</div>`
            : `<div class="error-banner">${escapeHtml(endpointCheck.error ?? "Invalid MCP endpoint.")}</div>`
        }
      </div>
      <div class="subcard" style="margin-top: 14px;">
        <h3>Select AI Desktop Config (${escapeHtml(activeSurface.configPath)})</h3>
        <div class="surface-pills">${pills}</div>
        <pre class="code-preview">${escapeHtml(activeSurface.content)}</pre>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-action="goto-quest" data-quest="bosses">Next: 3 Audit Boss Battles &amp; Anvil Seal</button>
      </div>
    </section>`;
}

function renderBossStatusBanner(
  title: string,
  result: { defeated: boolean; findings: readonly string[] } | null,
): string {
  if (!result) {
    return `<div class="muted">Not tested yet. Run the automated audit probe to challenge ${escapeHtml(title)}.</div>`;
  }
  if (result.defeated) {
    return `<div class="ok-banner">Defeated: 0 findings. Automated checks verified clean.</div>`;
  }
  return `<div class="error-banner">Blocked (${result.findings.length} finding): ${escapeHtml(result.findings.join(" | "))}</div>`;
}

function renderQuestBosses(state: ForgeState): string {
  const b1 = state.bosses.phantomLedger;
  const b2 = state.bosses.brigaderSwarm;
  const b3 = state.bosses.towerOfBabel;
  const allPassed = allBossesDefeated(state);

  const bossCards = [
    {
      id: "phantom-ledger" as const,
      faultKey: "phantomLedger" as keyof BossFaultFlags,
      title: state.hud.hideGameHud ? "Audit 1: Raw Proof Privacy" : "Boss 1: Phantom Ledger",
      summary: "Verifies public Proof ($) standings contain zero private notes, emails, raw USD, or unpurged expired sheets.",
      result: b1,
      extra: "",
    },
    {
      id: "brigader-swarm" as const,
      faultKey: "brigaderSwarm" as keyof BossFaultFlags,
      title: state.hud.hideGameHud ? "Audit 2: Quorum & Caution Gate" : "Boss 2: Brigader Swarm",
      summary: "Verifies low-quorum ratings stay hidden until N >= 5 with Bayesian + Turnstile shields active (all 5 tiers publish publicly at quorum).",
      result: b2,
      extra: "",
    },
    {
      id: "tower-of-babel" as const,
      faultKey: "towerOfBabel" as keyof BossFaultFlags,
      title: state.hud.hideGameHud ? "Audit 3: Dual-Spec MCP Probe" : "Boss 3: Tower of Babel",
      summary: `Probes ${LATEST_PROTOCOL_VERSION} server/discover, ${LEGACY_PROTOCOL_VERSION} initialize, 6 tools, ${AI_SURFACE_IDS.length} surfaces, and .cn host blocking.`,
      result: b3,
      extra: b3
        ? `<div class="muted">Protocols: ${escapeHtml(b3.checkedProtocols.join(", ") || "none")} | Tools: ${b3.checkedTools.length}/6 | Surfaces: ${b3.checkedSurfaces.length}/${AI_SURFACE_IDS.length}</div>`
        : "",
    },
  ]
    .map((b) => {
      const defeatedAttr = b.result === null ? "pending" : b.result.defeated ? "true" : "false";
      const faultOn = state.bosses.faults[b.faultKey];
      return `
        <div class="boss-card" data-defeated="${defeatedAttr}">
          <div class="blueprint-card-top">
            <strong>${escapeHtml(b.title)}</strong>
            <span class="tag ${b.result?.defeated ? "tag-green" : b.result ? "tag-red" : ""}">${b.result?.defeated ? "Passed" : b.result ? "Failed" : "Pending"}</span>
          </div>
          <div class="muted">${escapeHtml(b.summary)}</div>
          ${b.extra}
          ${renderBossStatusBanner(b.title, b.result)}
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-action="run-boss" data-boss="${b.id}">Run Audit Probe</button>
            <button type="button" class="btn btn-secondary" data-action="toggle-fault" data-fault="${b.faultKey}" aria-pressed="${faultOn ? "true" : "false"}">${faultOn ? "Fault Injection: ON" : "Test Fault Catch"}</button>
          </div>
        </div>`;
    })
    .join("");

  let exportSection = "";
  if (state.anvil.sealed) {
    const bundle = exportForgeBundle(state);
    exportSection = `
      <div class="subcard" style="margin-top: 16px;">
        <div class="ok-banner">Anvil Seal Stamped (${escapeHtml(state.anvil.sealCode ?? "")}) at ${escapeHtml(state.anvil.sealedAtIso ?? "")}.</div>
        <p class="muted" style="margin-top: 8px;">Sanitized configuration and ${AI_SURFACE_IDS.length}-surface MCP export ready. Zero remote writes occurred automatically.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-action="copy-export">Copy Sealed Bundle JSON</button>
          <span class="muted" data-region="copy-status"></span>
        </div>
        <pre class="code-preview" style="margin-top: 10px;">${escapeHtml(JSON.stringify(bundle.config, null, 2))}</pre>
      </div>`;
  }

  return `
    <section class="quest-panel" id="quest-bosses">
      <div class="quest-header">
        <div>
          <h2>${state.hud.hideGameHud ? "Automated Verification & Approval Seal" : "3 Audit Boss Battles & Tactile Anvil Seal"}</h2>
          <p>Badges unlock only after real TypeScript audit checks pass. Nothing deploys until you click to approve the Anvil Seal.</p>
        </div>
        <span class="tag ${allPassed ? "tag-green" : ""}">${allPassed ? "All 3 Defeated" : "Verification Required"}</span>
      </div>
      <div class="boss-grid">${bossCards}</div>
      <div class="btn-row" style="margin-top: 16px;">
        <button type="button" class="btn btn-primary" data-action="run-all-bosses">Run All 3 Audit Bosses</button>
        <button type="button" class="btn btn-gold" data-action="open-anvil">Anvil Seal (Click to Approve)</button>
      </div>
      ${exportSection}
    </section>`;
}

function renderAnvilModal(state: ForgeState): string {
  if (!state.anvil.modalOpen) return "";
  const synergy = getForgeSynergy(state);
  const config = buildLeaderboardConfigFromState(state);
  const localErrors = validateForgeConfigLocally(config);
  const endpointCheck = validateEndpointCheck(state.mcpEndpointUrl);
  if (!endpointCheck.ok && endpointCheck.error) localErrors.push(endpointCheck.error);
  const bossesOk = allBossesDefeated(state);

  return `
    <div class="anvil-backdrop" role="dialog" aria-modal="true" aria-labelledby="anvil-modal-title">
      <div class="anvil-modal">
        <h2 id="anvil-modal-title">Anvil Seal: Explicit Approval Gate</h2>
        <p class="muted">Zero remote GitHub or Cloudflare writes run without your explicit click. Review your reversible configuration summary below.</p>
        <div class="kpi-strip" style="margin-top: 12px;">
          <div class="kpi-box">
            <div class="label">Community</div>
            <div class="value" style="font-size: 1rem;">${escapeHtml(config.communityName)}</div>
          </div>
          <div class="kpi-box">
            <div class="label">Integrity</div>
            <div class="value" style="font-size: 1rem;">${synergy.multiplier.toFixed(1)}x (${synergy.activeCount}/6)</div>
          </div>
          <div class="kpi-box">
            <div class="label">Audit Bosses</div>
            <div class="value" style="font-size: 1rem;">${bossesOk ? "3/3 Passed" : "Auto-verify on stamp"}</div>
          </div>
        </div>
        ${
          localErrors.length > 0
            ? `<div class="error-banner">${localErrors.map((e) => escapeHtml(e)).join(" | ")}</div>`
            : `<div class="ok-banner">Config, HTTPS site URL, and safe MCP endpoint validated. Ready to stamp Anvil Seal.</div>`
        }
        <div class="btn-row" style="margin-top: 16px;">
          <button type="button" class="btn btn-gold" data-action="approve-anvil" ${localErrors.length > 0 ? "disabled" : ""}>Stamp Anvil Seal (Click to Approve)</button>
          <button type="button" class="btn btn-secondary" data-action="close-anvil">Cancel &amp; Keep Editing</button>
        </div>
      </div>
    </div>`;
}

export function renderForgeMarkup(state: ForgeState): string {
  const hud = state.hud;
  const navHtml = hud.expressMode
    ? ""
    : `<nav class="quest-nav" aria-label="Forge setup steps">
        ${QUEST_ORDER.map((q) => {
          const label = hud.hideGameHud ? q.shortLabel.replace("Bosses", "Verify") : q.title;
          return `<button type="button" class="quest-tab" data-action="goto-quest" data-quest="${q.id}" aria-current="${state.activeQuest === q.id ? "step" : "false"}">${escapeHtml(label)}</button>`;
        }).join("")}
      </nav>`;

  let panelsHtml = "";
  if (hud.expressMode) {
    panelsHtml = [
      renderQuestQ1(state),
      renderQuestQ2(state),
      renderQuestQ3(state),
      renderQuestQ4(state),
      renderQuestQ5(state),
      renderQuestBosses(state),
    ].join("");
  } else {
    switch (state.activeQuest) {
      case "q0":
        panelsHtml = renderQuestQ0(state);
        break;
      case "q1":
        panelsHtml = renderQuestQ1(state);
        break;
      case "q2":
        panelsHtml = renderQuestQ2(state);
        break;
      case "q3":
        panelsHtml = renderQuestQ3(state);
        break;
      case "q4":
        panelsHtml = renderQuestQ4(state);
        break;
      case "q5":
        panelsHtml = renderQuestQ5(state);
        break;
      case "bosses":
        panelsHtml = renderQuestBosses(state);
        break;
    }
  }

  return `
    <div class="forge-shell" data-motion="${hud.pauseMotion ? "paused" : "normal"}" data-hud="${hud.hideGameHud ? "minimal" : "full"}">
      <header class="forge-topbar">
        <div class="forge-topbar-row">
          <div class="forge-brand">
            <h1>${hud.hideGameHud ? "Leaderbeard Setup Utility" : "Forge of Standings | Leaderbeard"}</h1>
            <p>${escapeHtml(INSTRUCTIONS)}</p>
          </div>
          <div class="forge-hud-controls">
            <button type="button" class="hud-toggle" data-action="toggle-hud" data-hud="expressMode" aria-pressed="${hud.expressMode ? "true" : "false"}">Express Mode</button>
            <button type="button" class="hud-toggle" data-action="toggle-hud" data-hud="hideGameHud" aria-pressed="${hud.hideGameHud ? "true" : "false"}">Hide Game HUD</button>
            <button type="button" class="hud-toggle" data-action="toggle-hud" data-hud="pauseMotion" aria-pressed="${hud.pauseMotion ? "true" : "false"}">Pause Motion</button>
            <span class="synergy-pill" data-region="synergy-badge">${renderSynergyPill(state)}</span>
          </div>
        </div>
        <div class="progress-row" data-region="progress-row">${renderProgressBlock(state)}</div>
      </header>

      ${navHtml}
      <main>${panelsHtml}</main>
      ${renderAnvilModal(state)}

      <footer class="forge-footer">
        <span>${escapeHtml(DISCLOSURE)}</span>
        <span> | <a href="/">Live Leaderboard</a> | <a href="/mcp">MCP Endpoint</a></span>
      </footer>
    </div>`;
}

export function renderForgeDocument(
  state: ForgeState,
  cssText: string,
  clientScriptOrUrl: string | { readonly inlineScript?: string; readonly scriptSrc?: string },
): string {
  const scriptTag =
    typeof clientScriptOrUrl === "string"
      ? ["<scr", "ipt>", clientScriptOrUrl, "</scr", "ipt>"].join("")
      : clientScriptOrUrl.scriptSrc
        ? ["<scr", `ipt defer src="${escapeHtml(clientScriptOrUrl.scriptSrc)}"></scr`, "ipt>"].join("")
        : ["<scr", "ipt>", clientScriptOrUrl.inlineScript ?? "", "</scr", "ipt>"].join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light only" />
  <meta name="description" content="Forge of Standings interactive 5-quest leaderboard setup and dual-pillar simulator by Leaderbeard." />
  <link rel="icon" href="/favicon.ico" type="image/svg+xml" />
  <title>Forge of Standings | Leaderbeard by Colorado Startups</title>
  <style>${cssText}</style>
</head>
<body>
  <div id="forge-root" data-topic="${escapeHtml(state.selectedTopic)}" data-community-name="${escapeHtml(state.communityName)}" data-site-url="${escapeHtml(state.siteUrl)}" data-mcp-url="${escapeHtml(state.mcpEndpointUrl)}">${renderForgeMarkup(state)}</div>
  ${scriptTag}
</body>
</html>`;
}

function updateLiveRegions(root: HTMLElement, state: ForgeState): void {
  const synergyEl = root.querySelector<HTMLElement>('[data-region="synergy-badge"]');
  if (synergyEl) synergyEl.textContent = renderSynergyPill(state);

  const progressEl = root.querySelector<HTMLElement>('[data-region="progress-row"]');
  if (progressEl) progressEl.innerHTML = renderProgressBlock(state);

  const weightsSumEl = root.querySelector<HTMLElement>('[data-region="weights-sum"]');
  if (weightsSumEl) weightsSumEl.innerHTML = renderWeightsSummary(state);

  const simEl = root.querySelector<HTMLElement>('[data-region="quadrant-sim"]');
  if (simEl) simEl.innerHTML = renderQuadrantSimulatorSvg(simulateQuadrant(state), !state.coreRegisterOnly);

  const advEl = root.querySelector<HTMLElement>('[data-region="advanced-preview"]');
  if (advEl && state.advancedOpen) advEl.innerHTML = renderAdvancedPreview(state);
}

export function mountForgeApp(
  root: HTMLElement,
  initialState?: ForgeState,
): {
  getState: () => ForgeState;
  setState: (next: ForgeState) => void;
  destroy: () => void;
} {
  let state = initialState ?? createInitialForgeState("startups");

  function fullRender(): void {
    root.innerHTML = renderForgeMarkup(state);
  }

  function onClick(event: Event): void {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest<HTMLElement>("[data-action]");
    if (!btn) return;
    const action = btn.dataset["action"];

    if (action === "toggle-hud") {
      const hudKey = btn.dataset["hud"] as keyof HudSettings | undefined;
      if (hudKey) {
        state = toggleHudOption(state, hudKey);
        fullRender();
      }
      return;
    }

    if (action === "goto-quest") {
      const quest = btn.dataset["quest"] as QuestId | undefined;
      if (quest) {
        state = setActiveQuest(state, quest);
        fullRender();
      }
      return;
    }

    if (action === "select-blueprint") {
      const topic = btn.dataset["topic"] as ForgeState["selectedTopic"] | undefined;
      if (topic) {
        state = selectTopicBlueprint(state, topic);
        fullRender();
      }
      return;
    }

    if (action === "rebalance-weights") {
      state = rebalanceCriteriaWeights(state);
      fullRender();
      return;
    }

    if (action === "toggle-shield") {
      const shieldKey = btn.dataset["shield"] as keyof ShieldDeckState | undefined;
      if (shieldKey) {
        state = toggleShieldCard(state, shieldKey);
        fullRender();
      }
      return;
    }

    if (action === "toggle-advanced") {
      state = { ...state, advancedOpen: !state.advancedOpen };
      fullRender();
      return;
    }

    if (action === "select-surface") {
      const surfaceId = btn.dataset["surface"] as ForgeState["selectedSurfaceId"] | undefined;
      if (surfaceId) {
        state = { ...state, selectedSurfaceId: surfaceId };
        fullRender();
      }
      return;
    }

    if (action === "run-boss") {
      const bossId = btn.dataset["boss"] as "phantom-ledger" | "brigader-swarm" | "tower-of-babel" | undefined;
      if (bossId) {
        state = runBossBattle(state, bossId);
        fullRender();
      }
      return;
    }

    if (action === "run-all-bosses") {
      state = runAllBossBattles(state);
      state = setActiveQuest(state, "bosses");
      fullRender();
      return;
    }

    if (action === "toggle-fault") {
      const faultKey = btn.dataset["fault"] as keyof BossFaultFlags | undefined;
      if (faultKey) {
        state = toggleBossFault(state, faultKey);
        fullRender();
      }
      return;
    }

    if (action === "open-anvil") {
      state = openAnvilSealModal(state);
      fullRender();
      return;
    }

    if (action === "close-anvil") {
      state = closeAnvilSealModal(state);
      fullRender();
      return;
    }

    if (action === "approve-anvil") {
      const res = approveAnvilSeal(state);
      state = res.state;
      fullRender();
      return;
    }

    if (action === "copy-export") {
      const bundle = exportForgeBundle(state);
      const statusEl = root.querySelector<HTMLElement>('[data-region="copy-status"]');
      const nav = typeof navigator !== "undefined" ? navigator : undefined;
      if (nav?.clipboard && typeof nav.clipboard.writeText === "function") {
        void nav.clipboard.writeText(JSON.stringify(bundle, null, 2)).then(() => {
          if (statusEl) statusEl.textContent = "Copied sealed bundle JSON.";
        });
      } else if (statusEl) {
        statusEl.textContent = "Sealed bundle ready below.";
      }
    }
  }

  function onInput(event: Event): void {
    const el = event.target as HTMLInputElement | null;
    if (!el) return;

    const weightId = el.dataset["weightId"];
    if (weightId) {
      const pct = Number(el.value);
      state = updateCriterionWeightPct(state, weightId, pct);
      const readout = root.querySelector<HTMLElement>(`[data-weight-readout="${weightId}"]`);
      if (readout) readout.textContent = `${Math.round(pct)}%`;
      updateLiveRegions(root, state);
      return;
    }

    const numField = el.dataset["numField"] as
      | "minPublicRatings"
      | "bayesianM"
      | "halfLifeMonths"
      | "rawPurgeDays"
      | "rollingYears"
      | undefined;
    if (numField) {
      const val = Number(el.value);
      state = updateNumericField(state, numField, val);
      const readout = root.querySelector<HTMLElement>(`[data-num-readout="${numField}"]`);
      if (readout) readout.textContent = String(Math.round(val));
      updateLiveRegions(root, state);
      return;
    }

    const simField = el.dataset["simField"] as keyof SimulatorControls | undefined;
    if (simField) {
      const val = Number(el.value);
      state = updateSimulatorControl(state, simField, val);
      const readout = root.querySelector<HTMLElement>(`[data-sim-readout="${simField}"]`);
      if (readout) {
        readout.textContent =
          simField === "extraRatingsPerEntity"
            ? `+${Math.round(val)}`
            : simField === "ratingAgeMonths"
              ? `${Math.round(val)}m`
              : String(Math.round(val));
      }
      updateLiveRegions(root, state);
      return;
    }

    const textField = el.dataset["textField"] as
      | "communityName"
      | "slug"
      | "siteUrl"
      | "keeperName"
      | "githubRepo"
      | "workerName"
      | "mcpEndpointUrl"
      | "proofMetricName"
      | undefined;
    if (textField) {
      state = updateTextField(state, textField, el.value);
      updateLiveRegions(root, state);
    }
  }

  function onChange(event: Event): void {
    const el = event.target as HTMLInputElement | null;
    if (!el || !el.dataset["textField"]) return;
    fullRender();
  }

  fullRender();
  root.addEventListener("click", onClick);
  root.addEventListener("input", onInput);
  root.addEventListener("change", onChange);

  return {
    getState: () => state,
    setState: (next: ForgeState) => {
      state = next;
      fullRender();
    },
    destroy: () => {
      root.removeEventListener("click", onClick);
      root.removeEventListener("input", onInput);
      root.removeEventListener("change", onChange);
    },
  };
}
