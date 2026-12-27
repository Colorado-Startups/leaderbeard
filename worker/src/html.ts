// SPDX-License-Identifier: Apache-2.0
// Light-only #001970 navy-floor HTML renderer for Directory A-Z, Proof ($), Karma, Leagues, Quorum Shields, and 2D Quadrant.

import { portraitForTierId } from "../../src/karma-tier-portraits.ts";
import { RATING_TIERS } from "../../src/tiers.ts";
import type { KarmaConfig, QuadrantId } from "../../src/types.ts";
import { AI_DISCLOSURE, type AuthMode, type LeagueRow, type PublicEntityRecord, type StatsPayload } from "./db.ts";

function escapeHtml(raw: string): string {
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

function quadrantBadgeClass(quadrant: QuadrantId): string {
  switch (quadrant) {
    case "community-champions":
      return "badge-champion";
    case "beloved-emerging":
      return "badge-emerging";
    case "high-proof-building-karma":
      return "badge-proof";
    case "directory-only":
      return "badge-directory";
  }
}

function renderQuadrantSvg(
  entities: readonly PublicEntityRecord[],
  proofUnit: "usd" | "hours" = "usd",
): string {
  const width = 560;
  const height = 320;
  const padLeft = 56;
  const padRight = 24;
  const padTop = 28;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const midX = padLeft + plotW / 2;
  // Karma threshold 3.6 on a 1..5 scale -> (3.6 - 1) / 4 = 0.65 from bottom
  const karmaThresholdY = padTop + plotH * (1 - (3.6 - 1) / 4);

  const plottedEntities = entities.filter((entity) => entity.proof !== null && entity.karma !== null);
  const unplottedCount = entities.length - plottedEntities.length;

  const points = plottedEntities
    .map((entity) => {
      const proofVal = entity.proof!.proofPercentile;
      const karmaVal = entity.karma!.bayesianScore;
      const cx = padLeft + (proofVal / 100) * plotW;
      const cy = padTop + (1 - (karmaVal - 1) / 4) * plotH;
      const fill =
        entity.quadrantId === "community-champions"
          ? "#15803d"
          : entity.quadrantId === "beloved-emerging"
            ? "#1d4ed8"
            : entity.quadrantId === "high-proof-building-karma"
              ? "#b45309"
              : "#64748b";
      const label = escapeHtml(entity.name.split(" ").slice(0, 2).join(" "));
      const labelAnchor = cx > width - 130 ? "end" : "start";
      const labelDx = cx > width - 130 ? -8 : 8;
      return `
        <g>
          <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" fill="${fill}" stroke="#ffffff" stroke-width="2" />
          <text x="${(cx + labelDx).toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="${labelAnchor}" font-size="11" font-weight="600" fill="#0f172a">${label}</text>
        </g>`;
    })
    .join("");

  const unitAria = proofUnit === "hours" ? "Hours" : "Dollar";
  return `
    <svg viewBox="0 0 ${width} ${height}" class="quadrant-svg" role="img" aria-label="2D Proof ${unitAria} vs Community Karma Quadrant">
      <rect x="${padLeft}" y="${padTop}" width="${plotW / 2}" height="${karmaThresholdY - padTop}" fill="#eff6ff" />
      <rect x="${midX}" y="${padTop}" width="${plotW / 2}" height="${karmaThresholdY - padTop}" fill="#f0fdf4" />
      <rect x="${padLeft}" y="${karmaThresholdY}" width="${plotW / 2}" height="${padTop + plotH - karmaThresholdY}" fill="#f8fafc" />
      <rect x="${midX}" y="${karmaThresholdY}" width="${plotW / 2}" height="${padTop + plotH - karmaThresholdY}" fill="#fffbeb" />
      <rect x="${padLeft}" y="${padTop}" width="${plotW}" height="${plotH}" fill="none" stroke="#cbd5e1" stroke-width="1.5" />
      <line x1="${midX}" y1="${padTop}" x2="${midX}" y2="${padTop + plotH}" stroke="#94a3b8" stroke-dasharray="4 4" />
      <line x1="${padLeft}" y1="${karmaThresholdY}" x2="${padLeft + plotW}" y2="${karmaThresholdY}" stroke="#94a3b8" stroke-dasharray="4 4" />
      <text x="${padLeft + 10}" y="${padTop + 18}" font-size="11" font-weight="700" fill="#1d4ed8">Beloved Emerging</text>
      <text x="${midX + 10}" y="${padTop + 18}" font-size="11" font-weight="700" fill="#15803d">Community Champions</text>
      <text x="${padLeft + 10}" y="${padTop + plotH - 10}" font-size="11" font-weight="700" fill="#475569">Directory Only</text>
      <text x="${midX + 10}" y="${padTop + plotH - 10}" font-size="11" font-weight="700" fill="#b45309">High Proof, Building Karma</text>
      <text x="${padLeft + plotW / 2}" y="${height - 10}" text-anchor="middle" font-size="12" font-weight="600" fill="#334155">Past-Year Proof Percentile</text>
      <text x="16" y="${padTop + plotH / 2}" text-anchor="middle" transform="rotate(-90 16 ${padTop + plotH / 2})" font-size="12" font-weight="600" fill="#334155">Bayesian Karma (1.0 to 5.0)</text>
      ${points}
    </svg>
    <p class="muted">Plotted ${plottedEntities.length} entities with both verified Proof and public Karma; ${unplottedCount} entities remain unplotted while collecting quorum, single-pillar, or member-gated.</p>`;
}

function renderLeagueTable(
  title: string,
  rows: readonly LeagueRow[],
  unitBadge = "$",
): string {
  const body = rows
    .map(
      (row) => `
      <tr>
        <td><strong>${escapeHtml(row.name)}</strong></td>
        <td class="num">${row.entityCount}</td>
        <td class="num">${row.quorumMetCount}/${row.entityCount}</td>
        <td class="num">${row.proofVerifiedCount}</td>
        <td class="num">${row.avgPublicKarma !== null ? row.avgPublicKarma.toFixed(2) : "Collecting"}</td>
      </tr>`,
    )
    .join("");

  return `
    <div class="card">
      <h3>${escapeHtml(title)}</h3>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>League</th>
              <th class="num">Entities</th>
              <th class="num">Quorum Met</th>
              <th class="num">Proof (${unitBadge})</th>
              <th class="num">Avg Public Karma</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </div>`;
}

function renderDirectoryRow(entity: PublicEntityRecord): string {
  const proofCell = entity.proof
    ? `<div class="proof-range">${escapeHtml(entity.proof.displayRange)}</div>
       <div class="muted">${entity.proof.growthPct !== null ? `+${entity.proof.growthPct}% growth` : "Verified"} (${entity.proof.proofPercentile}th pct)</div>`
    : `<span class="muted">Pending March intake</span>`;

  let karmaCell = `<span class="pill pill-muted">Collecting</span>`;
  if (entity.visibilityStatus === "public" && entity.karma) {
    const toneClass = entity.karma.tier.tone === "positive" ? "pill-positive" : "pill-neutral";
    const portrait = portraitForTierId(entity.karma.tier.id);
    karmaCell = `<div class="karma-score">${entity.karma.bayesianScore.toFixed(2)}</div>
      <span class="pill ${toneClass}"><img class="tier-portrait-inline" src="${portrait.dataUri}" alt="" aria-hidden="true" width="20" height="20" />${escapeHtml(entity.karma.tier.label)}</span>`;
  } else if (entity.visibilityStatus === "gated-caution") {
    karmaCell = `<span class="pill pill-gated">Member-gated</span>
      <div class="muted">Caution tier shielded in top-public mode</div>`;
  }

  const shieldClass = entity.quorumMet ? "shield-met" : "shield-open";
  const shieldLabel = entity.quorumMet ? `${entity.ratingsCount}/5 Shielded` : `${entity.quorumProgress} Collecting`;
  const sourceLinks = entity.sources
    .map(
      (src, index) =>
        `<a href="${escapeHtml(src)}" target="_blank" rel="noopener noreferrer">Source ${index + 1}</a>`,
    )
    .join(" ");

  return `
    <tr>
      <td>
        <div class="entity-name"><a href="${escapeHtml(entity.website)}" target="_blank" rel="noopener noreferrer">${escapeHtml(entity.name)}</a></div>
        <div class="muted">${escapeHtml(entity.sector)} | ${escapeHtml(entity.region)} | ${escapeHtml(entity.cohort)}</div>
        <div class="desc">${escapeHtml(entity.description)}</div>
        <div class="sources">${sourceLinks}</div>
      </td>
      <td>${proofCell}</td>
      <td>${karmaCell}</td>
      <td><span class="shield ${shieldClass}">${escapeHtml(shieldLabel)}</span></td>
      <td><span class="quadrant-pill ${quadrantBadgeClass(entity.quadrantId)}">${escapeHtml(quadrantLabel(entity.quadrantId))}</span></td>
    </tr>`;
}

export function renderLeaderboardHtml(
  entities: readonly PublicEntityRecord[],
  stats: StatsPayload,
  karmaConfig: KarmaConfig,
  turnstileSiteKey?: string,
  proofUnit: "usd" | "hours" = "usd",
  authMode: AuthMode = "account-required",
): string {
  const isHours = proofUnit === "hours";
  const isAccountRequired = authMode === "account-required";
  const unitBadge = isHours ? "# hours" : "$";
  const cleanSiteKey = turnstileSiteKey?.trim() ?? "";
  const turnstileScriptHtml = cleanSiteKey
    ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>'
    : "";
  const turnstileFieldHtml = cleanSiteKey
    ? `<div class="cf-turnstile" data-sitekey="${escapeHtml(cleanSiteKey)}"></div>`
    : `<label>
            Turnstile Verification Token (requires Turnstile secret or explicit demo mode)
            <input type="text" name="turnstileToken" placeholder="Enter Turnstile challenge token" minlength="8" maxlength="2048" required />
          </label>`;
  const questKeyAttr = stats.karmaHook.questKey
    ? ` data-quest-key="${escapeHtml(stats.karmaHook.questKey)}"`
    : "";
  const memberQuestIdAttr = stats.karmaHook.memberQuestId
    ? ` data-member-quest-id="${escapeHtml(stats.karmaHook.memberQuestId)}"`
    : "";
  const fastPathAttr = stats.karmaHook.verifiedSessionFastPath
    ? ' data-fast-path="verified-member"'
    : "";
  const authModeAttr = ` data-auth-mode="${authMode}"`;
  const ratingCardAttrs = `id="rate-karma" class="card"${authModeAttr}${questKeyAttr}${memberQuestIdAttr}${fastPathAttr}`;
  const ratingFormAttrs = `id="rating-form" method="post" action="/api/ratings"${authModeAttr}${questKeyAttr}${memberQuestIdAttr}${fastPathAttr}`;
  const rowsHtml = entities.map(renderDirectoryRow).join("");
  const entityOptionsHtml = entities
    .map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`)
    .join("");
  const criteriaInputsHtml = karmaConfig.criteria
    .map(
      (c) => `
      <label class="criterion-field">
        <span>${escapeHtml(c.label)} (${Math.round(c.weight * 100)}%)</span>
        <input type="number" name="criterion_${escapeHtml(c.id)}" min="1" max="5" step="1" value="5" required />
      </label>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light only" />
  <meta name="description" content="Verified community directory, past-year Proof rankings, and Bayesian Community Karma standings by Leaderbeard." />
  <link rel="icon" href="/favicon.ico" type="image/svg+xml" />
  <title>${escapeHtml(stats.communityName)} | Leaderbeard</title>
  <style>
    :root {
      color-scheme: light only;
      --navy-floor: #001970;
      --navy-deep: #001252;
      --surface: #ffffff;
      --surface-soft: #f8fafc;
      --ink: #0f172a;
      --ink-muted: #475569;
      --border: #cbd5e1;
      --blue: #1d4ed8;
      --green: #15803d;
      --amber: #b45309;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--navy-floor);
      color: var(--ink);
      line-height: 1.5;
    }
    a { color: var(--blue); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .container {
      max-width: 1180px;
      margin: 0 auto;
      padding: 28px 20px 56px;
    }
    .hero {
      background: linear-gradient(135deg, #001970 0%, #0a2a96 100%);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.22);
      border-radius: 16px;
      padding: 24px 28px;
      margin-bottom: 20px;
    }
    .hero-top {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    .hero h1 {
      margin: 0;
      font-size: 1.75rem;
      letter-spacing: -0.02em;
    }
    .hero p {
      margin: 8px 0 0;
      color: #dbeafe;
      max-width: 780px;
    }
    .synergy-badge {
      background: #ffffff;
      color: var(--navy-floor);
      padding: 8px 14px;
      border-radius: 999px;
      font-weight: 700;
      font-size: 0.9rem;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
      gap: 14px;
      margin-bottom: 20px;
    }
    .kpi-card {
      background: var(--surface);
      border-radius: 12px;
      padding: 16px 18px;
      border: 1px solid var(--border);
    }
    .kpi-label {
      font-size: 0.8rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--ink-muted);
    }
    .kpi-value {
      font-size: 1.6rem;
      font-weight: 800;
      color: var(--navy-floor);
      margin-top: 4px;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 16px;
      margin-bottom: 20px;
    }
    .card {
      background: var(--surface);
      border-radius: 14px;
      padding: 20px;
      border: 1px solid var(--border);
      margin-bottom: 20px;
    }
    .card h2, .card h3 {
      margin: 0 0 12px;
      color: var(--navy-floor);
    }
    .quadrant-svg {
      width: 100%;
      height: auto;
      display: block;
    }
    .quadrant-summary {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 10px;
      margin-top: 12px;
    }
    .quadrant-box {
      background: var(--surface-soft);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .table-wrap { overflow-x: auto; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.92rem;
    }
    th, td {
      text-align: left;
      padding: 12px 10px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    th {
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--ink-muted);
      background: var(--surface-soft);
    }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .entity-name { font-weight: 700; font-size: 1rem; }
    .desc { margin-top: 4px; color: var(--ink); }
    .sources { margin-top: 4px; font-size: 0.82rem; }
    .muted { color: var(--ink-muted); font-size: 0.82rem; }
    .proof-range { font-weight: 700; color: var(--navy-floor); }
    .karma-score { font-weight: 800; font-size: 1.05rem; color: var(--navy-floor); }
    .pill, .shield, .quadrant-pill {
      display: inline-block;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
      white-space: nowrap;
    }
    .pill-positive { background: #dcfce7; color: #166534; }
    .pill-neutral { background: #e0f2fe; color: #075985; }
    .pill-muted { background: #f1f5f9; color: #475569; }
    .pill-gated { background: #fef3c7; color: #92400e; }
    .tier-ladder-grid {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 10px;
    }
    @media (max-width: 720px) {
      .tier-ladder-grid {
        grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      }
    }
    .tier-ladder-item {
      display: grid;
      justify-items: center;
      gap: 4px;
      padding: 12px 10px;
      border-radius: 12px;
      border: 1.5px solid var(--border);
      background: var(--surface);
      text-align: center;
    }
    .tier-ladder-item--titan { background: #faf3dd; border-color: #9e8107; }
    .tier-ladder-item--dwarf { background: #ebf5fe; border-color: #0689d7; }
    .tier-ladder-item--gnome { background: #e8f9e7; border-color: #269836; }
    .tier-ladder-item--gremlin { background: #fef0e9; border-color: #d26600; }
    .tier-ladder-item--goblin { background: #feefef; border-color: #de565d; }
    .tier-portrait {
      width: 52px;
      height: 52px;
      border-radius: 50%;
      object-fit: cover;
      border: 2px solid #001970;
      background: #ffffff;
    }
    .tier-portrait-inline {
      width: 20px;
      height: 20px;
      border-radius: 50%;
      object-fit: cover;
      vertical-align: middle;
      margin-right: 5px;
      border: 1.5px solid #001970;
      background: #ffffff;
    }
    .tier-ladder-label { font-size: 0.88rem; font-weight: 800; color: var(--navy-floor); }
    .tier-ladder-range { font-size: 0.78rem; color: var(--ink-muted); }
    .shield-met { background: #dbeafe; color: #1e3a8a; border: 1px solid #93c5fd; }
    .shield-open { background: #f8fafc; color: #334155; border: 1px solid #cbd5e1; }
    .badge-champion { background: #dcfce7; color: #166534; }
    .badge-emerging { background: #dbeafe; color: #1e40af; }
    .badge-proof { background: #fef3c7; color: #92400e; }
    .badge-directory { background: #f1f5f9; color: #475569; }
    form { display: grid; gap: 10px; }
    label { display: grid; gap: 4px; font-size: 0.85rem; font-weight: 600; color: var(--ink); }
    input, select, textarea, button {
      font: inherit;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: #ffffff;
      color: var(--ink);
    }
    .criteria-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 8px;
    }
    button {
      background: var(--navy-floor);
      color: #ffffff;
      font-weight: 700;
      border: none;
      cursor: pointer;
      padding: 10px 16px;
    }
    button:hover { background: var(--navy-deep); }
    .form-status { font-size: 0.85rem; font-weight: 600; color: var(--navy-floor); min-height: 1.2em; }
    footer {
      text-align: center;
      color: #dbeafe;
      font-size: 0.85rem;
      margin-top: 24px;
    }
    footer a { color: #ffffff; text-decoration: underline; }
  </style>
</head>
<body>
  <main class="container">
    <header class="hero">
      <div class="hero-top">
        <div>
          <h1>${escapeHtml(stats.communityName)}</h1>
          <p>${escapeHtml(AI_DISCLOSURE)}</p>
        </div>
        <div class="synergy-badge">${stats.integritySynergy.multiplier.toFixed(1)}x ${escapeHtml(stats.integritySynergy.label)} (${stats.integritySynergy.activeCount}/6 Shields)</div>
      </div>
    </header>

    <section class="kpi-grid" aria-label="Leaderboard summary">
      <div class="kpi-card">
        <div class="kpi-label">Directory A-Z</div>
        <div class="kpi-value">${stats.totals.entities}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Public Karma (N >= 5)</div>
        <div class="kpi-value">${stats.totals.publicKarmaEntities}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Verified Proof (${unitBadge})</div>
        <div class="kpi-value">${stats.totals.verifiedProofEntities}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Verified Ratings</div>
        <div class="kpi-value">${stats.totals.verifiedRatings}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Member-Gated Caution</div>
        <div class="kpi-value">${stats.totals.gatedCautionEntities}</div>
      </div>
    </section>

    <section class="card">
      <h2>2D Proof (${unitBadge}) x Community Karma Quadrant</h2>
      ${renderQuadrantSvg(entities, proofUnit)}
      <div class="quadrant-summary">
        <div class="quadrant-box"><strong>Community Champions</strong>: ${stats.quadrants["community-champions"]}</div>
        <div class="quadrant-box"><strong>Beloved Emerging</strong>: ${stats.quadrants["beloved-emerging"]}</div>
        <div class="quadrant-box"><strong>High Proof, Building Karma</strong>: ${stats.quadrants["high-proof-building-karma"]}</div>
        <div class="quadrant-box"><strong>Directory Only</strong>: ${stats.quadrants["directory-only"]}</div>
      </div>
    </section>

    <section class="grid-2">
      ${renderLeagueTable("Region Leagues", stats.regionLeagues, unitBadge)}
      ${renderLeagueTable("Cohort Leagues", stats.cohortLeagues, unitBadge)}
    </section>

    <section class="card" data-karma-tier-ladder>
      <h2>5-Tier Karma Ladder</h2>
      <p class="muted">All five tiers, including Gremlin and Goblin, publish publicly once an entity reaches quorum (N &gt;= 5).</p>
      <div class="tier-ladder-grid">
        ${RATING_TIERS.map((tier) => {
          const portrait = portraitForTierId(tier.id);
          return `<div class="tier-ladder-item tier-ladder-item--${portrait.id}" data-karma-tier-card="${portrait.id}"><img class="tier-portrait" src="${portrait.dataUri}" alt="${escapeHtml(portrait.alt)}" width="52" height="52" /><span class="tier-ladder-label">${escapeHtml(tier.label)}</span><span class="tier-ladder-range">${tier.min.toFixed(2)} to ${tier.max.toFixed(2)}</span></div>`;
        }).join("")}
      </div>
    </section>

    <section class="card">
      <h2>Directory A-Z, Proof (${unitBadge}), Karma &amp; Quorum Progress Shields</h2>
      <p class="muted">Bayesian prior C = ${stats.quorum.priorMean.toFixed(1)}, shrinkage m = ${stats.quorum.bayesianM}, ${stats.quorum.halfLifeMonths}-month half-life, quorum ${stats.quorum.minPublicRatings}/5, ${stats.quorum.visibilityMode} gating, ${stats.quorum.rawPurgeDays}-day raw Proof purge.</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Entity (A-Z)</th>
              <th>Past-Year Proof (${unitBadge})</th>
              <th>Community Karma</th>
              <th>Quorum Shield</th>
              <th>2D Quadrant</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    </section>

    <section class="grid-2">
      <div ${ratingCardAttrs}>
        <h2>Rate an Entity (Community Karma)</h2>
        ${
          isAccountRequired
            ? `<p class="muted" id="rating-auth-banner">Verified account required: sign in to rate once per entity and update your rating anytime. Ratings are keyed to your account subject ID so email changes and new editions never create duplicates.</p>`
            : `<p class="muted">Verified community members can rate in one step without an extra confirmation email; anonymous raters confirm via one-click email verification and Turnstile. Raw rater emails are hashed and never published.</p>`
        }
        <form ${ratingFormAttrs}>
          <label>
            Organization
            <select name="targetId" required>${entityOptionsHtml}</select>
          </label>
          ${
            isAccountRequired
              ? ""
              : `<label>
            Work or Community Email (for one-click verification)
            <input type="email" name="email" placeholder="rater@example.org" required />
          </label>`
          }
          <div class="criteria-grid">${criteriaInputsHtml}</div>
          ${turnstileFieldHtml}
          <button type="submit" id="rating-submit-btn">${isAccountRequired ? "Submit Rating" : "Send One-Click Verification Link"}</button>
          <div id="rating-status" class="form-status"></div>
        </form>
      </div>

      <div class="card">
        <h2>Private Past-Year Proof (${unitBadge}) Intake Vault</h2>
        <p class="muted">Submitted ${isHours ? "hour" : "USD"} figures stay in the private D1 vault and purge automatically 90 days after publication.</p>
        <form id="proof-form" method="post" action="/api/proof-intake" data-proof-unit="${proofUnit}">
          <label>
            Organization
            <select name="targetId" required>${entityOptionsHtml}</select>
          </label>
          <label>
            Cycle Year
            <input type="number" name="cycleYear" min="2020" max="2035" value="2026" required />
          </label>
          ${
            isHours
              ? `<label>
            Verified Past-Year Mentored Hours (Private Vault Only)
            <input type="number" name="amountHours" min="0" step="any" value="50" required />
          </label>`
              : `<label>
            Verified Past-Year USD Total (Private Vault Only)
            <input type="number" name="amountUsd" min="0" step="any" value="500000" required />
          </label>
          <label>
            Past-Year Growth Percentage (Optional)
            <input type="number" name="growthPct" step="any" value="85" />
          </label>`
          }
          <label>
            Private Steward Notes (Purged at 90 Days)
            <textarea name="privateNotes" rows="2" maxlength="2000" placeholder="Verification reference for steward review."></textarea>
          </label>
          ${turnstileFieldHtml}
          <button type="submit">Submit to Private D1 Vault</button>
          <div id="proof-status" class="form-status"></div>
        </form>
      </div>
    </section>

    <footer>
      <span>${escapeHtml(AI_DISCLOSURE)}</span>
      <span> | <a href="/forge">Forge Setup UI</a> | <a href="/mcp">MCP</a> | <a href="/directory.json">directory.json</a> | <a href="/stats.json">stats.json</a></span>
    </footer>
  </main>

  ${turnstileScriptHtml}
  <script>
    const ratingForm = document.getElementById("rating-form");
    const ratingStatus = document.getElementById("rating-status");
    const ratingSubmitBtn = document.getElementById("rating-submit-btn");
    if (ratingForm) {
      const authMode = ratingForm.dataset.authMode || "account-required";
      const targetSelect = ratingForm.querySelector('select[name="targetId"]');
      const sessionToken = window.__CS_VERIFIED_SESSION__ || null;
      let lookupSeq = 0;

      async function loadExistingRating(targetId) {
        if (!sessionToken || !targetId) return;
        const seq = ++lookupSeq;
        try {
          const res = await fetch("/api/ratings/mine?targetId=" + encodeURIComponent(targetId), {
            headers: { "X-CS-Verified-Session": sessionToken }
          });
          if (seq !== lookupSeq || !res.ok) return;
          const data = await res.json();
          if (seq !== lookupSeq) return;
          if (data.ok && data.rating && data.rating.criteria) {
            for (const [k, v] of Object.entries(data.rating.criteria)) {
              const input = ratingForm.querySelector('input[name="criterion_' + k + '"]');
              if (input) input.value = String(v);
            }
            if (ratingSubmitBtn) ratingSubmitBtn.textContent = "Update Rating";
            if (ratingStatus) ratingStatus.textContent = "Loaded your existing rating. Update anytime.";
          } else {
            for (const input of ratingForm.querySelectorAll('input[name^="criterion_"]')) {
              input.value = "5";
            }
            if (ratingSubmitBtn) {
              ratingSubmitBtn.textContent = authMode === "account-required" ? "Submit Rating" : "Send One-Click Verification Link";
            }
            if (ratingStatus) ratingStatus.textContent = "";
          }
        } catch {
          // Leave default form state intact on transient lookup errors.
        }
      }

      if (targetSelect && sessionToken) {
        targetSelect.addEventListener("change", () => {
          void loadExistingRating(targetSelect.value);
        });
        void loadExistingRating(targetSelect.value);
      }

      ratingForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        lookupSeq += 1;
        const fd = new FormData(ratingForm);
        const criteria = {};
        for (const [k, v] of fd.entries()) {
          if (k.startsWith("criterion_")) {
            criteria[k.slice("criterion_".length)] = Number(v);
          }
        }
        const token = fd.get("cf-turnstile-response") || fd.get("turnstileToken");
        const headers = { "Content-Type": "application/json" };
        if (sessionToken) headers["X-CS-Verified-Session"] = sessionToken;
        const payload = {
          targetId: fd.get("targetId"),
          turnstileToken: token,
          criteria
        };
        if (authMode !== "account-required") {
          payload.email = fd.get("email");
        }
        const res = await fetch("/api/ratings", {
          method: "POST",
          headers,
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        ratingStatus.textContent = data.ok ? (data.message || "Rating saved.") : (data.error || "Rating submission failed.");
        if (data.ok) {
          if (ratingSubmitBtn && (authMode === "account-required" || sessionToken)) {
            ratingSubmitBtn.textContent = "Update Rating";
          }
          window.dispatchEvent(new CustomEvent("leaderbeard:karma-rated", {
            detail: {
              rateAnchor: data.rateAnchor || "#rate-karma",
              questKey: data.questKey || ratingForm.dataset.questKey || null,
              memberQuestId: data.memberQuestId || ratingForm.dataset.memberQuestId || null,
              targetId: data.targetId || fd.get("targetId"),
              status: data.status || (authMode === "account-required" ? "verified" : "pending_verification"),
              fastPath: Boolean(data.fastPath),
              updated: Boolean(data.updated)
            }
          }));
        }
        if (window.turnstile && typeof window.turnstile.reset === "function") {
          window.turnstile.reset();
        }
      });
    }

    const proofForm = document.getElementById("proof-form");
    const proofStatus = document.getElementById("proof-status");
    if (proofForm) {
      proofForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const fd = new FormData(proofForm);
        const unit = proofForm.dataset.proofUnit === "hours" ? "hours" : "usd";
        const rawGrowth = String(fd.get("growthPct") || "").trim();
        const token = fd.get("cf-turnstile-response") || fd.get("turnstileToken");
        const payload = {
          targetId: fd.get("targetId"),
          cycleYear: Number(fd.get("cycleYear")),
          ...(unit === "hours"
            ? { amountHours: Number(fd.get("amountHours")) }
            : { amountUsd: Number(fd.get("amountUsd")) }),
          growthPct: rawGrowth === "" ? null : Number(rawGrowth),
          privateNotes: fd.get("privateNotes"),
          turnstileToken: token
        };
        const res = await fetch("/api/proof-intake", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        proofStatus.textContent = data.ok
          ? "Stored in private D1 vault (" + data.displayRange + ", 90-day auto-purge)."
          : (data.error || "Proof intake failed.");
        if (window.turnstile && typeof window.turnstile.reset === "function") {
          window.turnstile.reset();
        }
      });
    }
  </script>
</body>
</html>`;
}
