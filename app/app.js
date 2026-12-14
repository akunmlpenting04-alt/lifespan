import { resolveApiBase } from './config.js';
import { renderShareCard } from './share.js';

const state = {
  apiBase: resolveApiBase(),
  report: null,
  liveReport: null,
  chartMode: 'survival',
};

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeHttpsUrl(url) {
  if (!url || typeof url !== 'string') return '#';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.href : '#';
  } catch {
    return '#';
  }
}

function fmtUsd(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  if (n === 0) return '$0';
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}m`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}k`;
  if (n >= 1) return `$${n.toFixed(0)}`;
  return `$${n.toFixed(2)}`;
}

function fmtPct(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'no data';
  return `${Number(value).toFixed(1)}%`;
}

function fmtAge(hours) {
  if (hours === null || hours === undefined || !Number.isFinite(Number(hours))) return '—';
  const h = Number(hours);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 48) return `${h.toFixed(1)}h`;
  return `${(h / 24).toFixed(1)} days`;
}

function fmtInt(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString('en-US');
}

function fmtUtcTimestamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(11, 16)} UTC`;
}

function fmtIssueDate(dateStr) {
  if (!dateStr) return 'UNKNOWN';
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .toUpperCase();
}

function showNotice(title, bodyHtml) {
  const banner = document.getElementById('notice-banner');
  const t = document.getElementById('notice-title');
  const b = document.getElementById('notice-body');
  if (!banner || !t || !b) return;
  t.textContent = title;
  b.innerHTML = bodyHtml;
  banner.hidden = false;
}

function hideNotice() {
  const banner = document.getElementById('notice-banner');
  if (banner) banner.hidden = true;
}

function setTooltip(html, event) {
  const tip = document.getElementById('chart-tooltip');
  if (!tip) return;
  tip.innerHTML = html;
  tip.classList.add('is-visible');

  const pad = 14;
  const rect = tip.getBoundingClientRect();
  let x = (event.clientX || 0) + pad;
  let y = (event.clientY || 0) - rect.height - 10;
  if (x + rect.width > window.innerWidth - 12) x = window.innerWidth - rect.width - 12;
  if (x < 12) x = 12;
  if (y < 12) y = (event.clientY || 0) + 18;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

function hideTooltip() {
  const tip = document.getElementById('chart-tooltip');
  if (tip) tip.classList.remove('is-visible');
}

function renderSurvivalCurve(report) {
  const container = document.getElementById('survival-chart');
  const legend = document.getElementById('curve-legend');
  const note = document.getElementById('curve-note');
  if (!container || !legend) return;

  const cohorts = (report?.cohorts || []).filter((c) => c && c.total > 0);
  if (cohorts.length === 0) {
    container.innerHTML = '<div class="empty-state">No cohort data available in this snapshot.</div>';
    legend.innerHTML = '';
    return;
  }

  const width = 760;
  const height = 310;
  const padL = 52;
  const padR = 18;
  const padT = 26;
  const padB = 54;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const stepW = plotW / cohorts.length;

  if (state.chartMode === 'breakdown') {
    if (note) {
      note.textContent = 'Distribution of Alive, Fading, and Dead tokens inside each sampled cohort (100% stacked).';
    }

    let barsSvg = '';
    let gridSvg = '';
    for (let i = 0; i <= 4; i += 1) {
      const pct = i * 25;
      const y = padT + plotH - (pct / 100) * plotH;
      gridSvg += `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="rgba(245,242,235,0.08)" stroke-width="1" />`;
      gridSvg += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#8B8794" font-family="JetBrains Mono, monospace" font-size="11">${pct}%</text>`;
    }

    cohorts.forEach((c, i) => {
      const x = padL + i * stepW + stepW * 0.14;
      const bw = stepW * 0.72;
      const aliveH = ((c.alive || 0) / c.total) * plotH;
      const fadingH = ((c.fading || 0) / c.total) * plotH;
      const deadH = ((c.dead || 0) / c.total) * plotH;

      const yAlive = padT + plotH - aliveH;
      const yFading = yAlive - fadingH;
      const yDead = yFading - deadH;

      barsSvg += `<g class="cohort-hit" data-cohort-idx="${i}" tabindex="0" style="cursor:pointer;">`;
      barsSvg += `<rect x="${x}" y="${yAlive}" width="${bw}" height="${Math.max(0, aliveH)}" fill="#FFC75A" />`;
      barsSvg += `<rect x="${x}" y="${yFading}" width="${bw}" height="${Math.max(0, fadingH)}" fill="#FF6B40" />`;
      barsSvg += `<rect x="${x}" y="${yDead}" width="${bw}" height="${Math.max(0, deadH)}" fill="#D93373" fill-opacity="0.72" />`;
      barsSvg += `<text x="${x + bw / 2}" y="${padT + plotH + 22}" text-anchor="middle" fill="#A6A2AD" font-family="JetBrains Mono, monospace" font-size="10.5">${esc(c.label)}</text>`;
      barsSvg += `<text x="${x + bw / 2}" y="${padT + plotH + 38}" text-anchor="middle" fill="#6E6B75" font-family="JetBrains Mono, monospace" font-size="9.5">n=${c.total}</text>`;
      barsSvg += `</g>`;
    });

    container.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Alive, fading, and dead distribution per age cohort">${gridSvg}${barsSvg}</svg>`;
    legend.innerHTML = `
      <span class="legend-item"><span class="swatch" style="background:#FFC75A"></span>Alive</span>
      <span class="legend-item"><span class="swatch" style="background:#FF6B40"></span>Fading</span>
      <span class="legend-item"><span class="swatch" style="background:#D93373"></span>Dead</span>
    `;
  } else {
    const hl = report.halfLife;
    const baseText =
      hl?.baselineSurvival != null ? `${(hl.baselineSurvival * 100).toFixed(1)}%` : 'no data';
    const targetText =
      hl?.targetSurvival != null ? `${(hl.targetSurvival * 100).toFixed(1)}%` : '—';
    if (note) {
      note.textContent = `Share of sampled tokens still trading (Alive: traded in the last 6 hours) at each age. First point (${cohorts[0].label}) baseline: ${baseText}; half-life target (50% of baseline): ${targetText}.`;
    }

    const peakPct = Math.max(...cohorts.map((c) => Number(c.survivalPct || 0)));
    const maxY = Math.max(20, Math.ceil(peakPct / 10) * 10);
    const yFor = (pct) => padT + plotH - (Math.min(maxY, Math.max(0, pct)) / maxY) * plotH;

    let gridSvg = '';
    for (let i = 0; i <= 4; i += 1) {
      const val = (maxY * i) / 4;
      const y = yFor(val);
      gridSvg += `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="rgba(245,242,235,0.08)" stroke-width="1" />`;
      gridSvg += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#8B8794" font-family="JetBrains Mono, monospace" font-size="11">${Math.round(val)}%</text>`;
    }

    let stepPath = '';
    let areaPath = '';
    let hitsSvg = '';

    cohorts.forEach((c, i) => {
      const x0 = padL + i * stepW;
      const x1 = x0 + stepW;
      const y = yFor(c.survivalPct ?? 0);
      if (i === 0) {
        stepPath += `M ${x0} ${y}`;
        areaPath += `M ${x0} ${padT + plotH} L ${x0} ${y}`;
      } else {
        stepPath += ` L ${x0} ${y}`;
        areaPath += ` L ${x0} ${y}`;
      }
      stepPath += ` L ${x1} ${y}`;
      areaPath += ` L ${x1} ${y}`;

      hitsSvg += `<g class="cohort-hit" data-cohort-idx="${i}" tabindex="0" style="cursor:pointer;">`;
      hitsSvg += `<rect x="${x0}" y="${padT}" width="${stepW}" height="${plotH + 10}" fill="transparent" />`;
      hitsSvg += `<circle cx="${(x0 + x1) / 2}" cy="${y}" r="3.5" fill="#F5F2EB" fill-opacity="0.85" />`;
      hitsSvg += `<text x="${(x0 + x1) / 2}" y="${padT + plotH + 22}" text-anchor="middle" fill="#A6A2AD" font-family="JetBrains Mono, monospace" font-size="10.5">${esc(c.label)}</text>`;
      hitsSvg += `<text x="${(x0 + x1) / 2}" y="${padT + plotH + 38}" text-anchor="middle" fill="#6E6B75" font-family="JetBrains Mono, monospace" font-size="9.5">n=${c.total}</text>`;
      hitsSvg += `</g>`;
    });

    areaPath += ` L ${padL + cohorts.length * stepW} ${padT + plotH} Z`;

    let thresholdSvg = '';
    if (hl?.targetSurvival != null && hl.targetSurvival > 0) {
      const ty = yFor(hl.targetSurvival * 100);
      thresholdSvg += `<line x1="${padL}" y1="${ty}" x2="${padL + plotW}" y2="${ty}" stroke="rgba(245,242,235,0.42)" stroke-width="1.5" stroke-dasharray="6 6" />`;
      thresholdSvg += `<text x="${padL + plotW}" y="${ty - 7}" text-anchor="end" fill="rgba(245,242,235,0.75)" font-family="JetBrains Mono, monospace" font-size="10">50% of baseline (${(hl.targetSurvival * 100).toFixed(1)}%)</text>`;
    }

    let markerSvg = '';
    if (hl?.status === 'crossed' && Array.isArray(hl.crossedBetween)) {
      const [aId, bId] = hl.crossedBetween;
      const idxA = cohorts.findIndex((c) => c.id === aId);
      const idxB = cohorts.findIndex((c) => c.id === bId);
      if (idxA >= 0 && idxB >= 0) {
        const mA = cohorts[idxA].midpointHours;
        const mB = cohorts[idxB].midpointHours;
        const frac = mB > mA ? (hl.hours - mA) / (mB - mA) : 0;
        const dotX = padL + (idxA + 0.5) * stepW + frac * (idxB - idxA) * stepW;
        const dotY = yFor(hl.targetSurvival * 100);
        markerSvg = `
          <circle cx="${dotX}" cy="${dotY}" r="14" fill="#FF6B40" fill-opacity="0.22" />
          <circle cx="${dotX}" cy="${dotY}" r="8" fill="#FFFFFF" />
          <circle cx="${dotX}" cy="${dotY}" r="4" fill="#FF6B40" />
          <text x="${Math.min(width - 90, Math.max(padL + 60, dotX))}" y="${Math.max(16, dotY - 16)}" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700">Half-life: ${esc(hl.display)}</text>
        `;
      }
    }

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Solana token step survival curve from 1 hour to 30 days">
        <defs>
          <linearGradient id="curveStroke" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#FFC75A" />
            <stop offset="52%" stop-color="#FF6B40" />
            <stop offset="100%" stop-color="#D93373" />
          </linearGradient>
          <linearGradient id="curveFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#FF8C42" stop-opacity="0.25" />
            <stop offset="100%" stop-color="#D93373" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        ${gridSvg}
        <path d="${areaPath}" fill="url(#curveFill)" />
        <path d="${stepPath}" fill="none" stroke="url(#curveStroke)" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" />
        ${thresholdSvg}
        ${hitsSvg}
        ${markerSvg}
      </svg>
    `;

    legend.innerHTML = `
      <span class="legend-item"><span class="swatch" style="background:linear-gradient(90deg,#FFC75A,#FF6B40,#D93373)"></span>Alive survival rate</span>
      <span class="legend-item"><span class="swatch-line"></span>50% of 1-hour survival</span>
      <span class="legend-item"><span class="swatch-dot"></span>Half-life crossing</span>
    `;
  }

  container.querySelectorAll('.cohort-hit').forEach((el) => {
    const idx = Number(el.getAttribute('data-cohort-idx'));
    const c = cohorts[idx];
    if (!c) return;
    const html = `
      <div style="color:#FFC75A;font-weight:700;margin-bottom:4px;">Age ${esc(c.label)} (median sampled age ${fmtAge(c.medianAgeHours)})</div>
      <div>Still trading: <strong>${fmtPct(c.survivalPct)}</strong>${Array.isArray(c.survivalCi95) ? ` <span style="opacity:.7">(95% CI ${c.survivalCi95[0]}–${c.survivalCi95[1]}%)</span>` : ''}</div>
      <div>Alive: ${c.alive} · Fading: ${c.fading} · Dead: ${c.dead} (n=${c.total})</div>
      <div>Median liquidity ${fmtUsd(c.medianLiquidityUsd)} · Median 24h vol ${fmtUsd(c.medianVolume24h)}</div>
    `;
    el.addEventListener('pointermove', (e) => setTooltip(html, e));
    el.addEventListener('pointerleave', hideTooltip);
    el.addEventListener('click', (e) => setTooltip(html, e));
    el.addEventListener('blur', hideTooltip);
  });
}

function renderDexTable(report) {
  const tbody = document.getElementById('dex-table-body');
  if (!tbody) return;

  const rows = report?.dexTable || [];
  if (rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No launchpad data available.</td></tr>';
    return;
  }

  tbody.innerHTML = rows
    .map((d) => {
      const surv24 = d.survival24hPct != null ? `${d.survival24hPct.toFixed(1)}%` : '—';
      const overall = d.overallSurvivalPct != null ? d.overallSurvivalPct : 0;
      const smallBadge = d.smallSample ? '<span class="pill">small sample</span>' : '';
      const hlText = d.halfLife?.display || '—';
      return `
        <tr class="${d.smallSample ? 'is-small' : ''}">
          <td>
            <span class="dex-name">${esc(d.dexName)}${smallBadge}</span>
            <span class="dex-id">${esc(d.dexId)}</span>
          </td>
          <td class="num">${esc(surv24)}${d.sample24h ? `<span class="dex-id" style="display:block;">n=${d.sample24h}</span>` : ''}</td>
          <td class="num">
            ${d.overallSurvivalPct != null ? `${d.overallSurvivalPct.toFixed(1)}%` : '—'}
            <span class="mini-bar-track" aria-hidden="true"><span class="mini-bar-fill" style="width:${Math.min(100, Math.max(0, overall))}%"></span></span>
          </td>
          <td class="num">${esc(hlText)}</td>
          <td class="num">${fmtInt(d.total)}</td>
        </tr>
      `;
    })
    .join('');
}

function renderAuthorityPanel(report) {
  const panel = document.getElementById('authority-panel');
  if (!panel) return;

  const auth = report?.authority;
  if (!auth || !auth.resolvedCount) {
    panel.innerHTML = '<div class="empty-state">No on-chain authority sample available for this snapshot.</div>';
    return;
  }

  const rev = auth.revoked || { total: 0, survivalPct: null };
  const act = auth.active || { total: 0, survivalPct: null };
  const revPct = rev.survivalPct ?? 0;
  const actPct = act.survivalPct ?? 0;
  const maxBar = Math.max(20, revPct, actPct);

  let verdict = 'Compare the observed survival rates below.';
  if (rev.total && !act.total) verdict = `All ${rev.total} sampled mints already have mint authority revoked. On today's Solana launchpads revoking it is the default, so it cannot tell a survivor from a dead token.`;
  else if (act.total && !rev.total) verdict = `All ${act.total} sampled mints still have an active mint authority, so no survival gap can be measured.`;
  if (auth.deltaPctPoints !== null && auth.deltaPctPoints !== undefined) {
    if (auth.deltaPctPoints > 0) {
      verdict = `Tokens with revoked mint authority survive ${auth.deltaPctPoints.toFixed(1)} percentage points higher in this sample.`;
    } else if (auth.deltaPctPoints < 0) {
      verdict = `In this sample, mint-active tokens survive ${Math.abs(auth.deltaPctPoints).toFixed(1)} percentage points higher.`;
    } else {
      verdict = 'Both observed rates round to the same percentage in this sample.';
    }
  }

  const sampleWarn = auth.smallSample
    ? 'Small sample caveat: one or both groups have fewer than 10 checked tokens.'
    : `Checked ${auth.resolvedCount} of ${auth.sampledCount} sampled mints via ${auth.provider}.`;

  panel.innerHTML = `
    <p class="auth-verdict">${esc(verdict)}</p>
    <div class="auth-bar-group">
      <div class="auth-bar-meta">
        <span class="auth-bar-label">Mint authority revoked</span>
        <span class="auth-bar-stat">${rev.survivalPct != null ? `${revPct.toFixed(1)}%` : 'no data'} <span style="color:#736F7D;">(n=${rev.total})</span></span>
      </div>
      <div class="auth-track">
        <div class="auth-fill auth-fill-revoked" style="width:${(revPct / maxBar) * 100}%"></div>
      </div>
    </div>
    <div class="auth-bar-group">
      <div class="auth-bar-meta">
        <span class="auth-bar-label">Mint authority still active</span>
        <span class="auth-bar-stat">${act.survivalPct != null ? `${actPct.toFixed(1)}%` : 'no data'} <span style="color:#736F7D;">(n=${act.total})</span></span>
      </div>
      <div class="auth-track">
        <div class="auth-fill auth-fill-active" style="width:${(actPct / maxBar) * 100}%"></div>
      </div>
    </div>
    <div class="auth-sub-grid">
      <div class="auth-sub-box">
        Freeze revoked vs active
        <strong>${fmtPct(auth.freeze?.revoked?.survivalPct)} / ${fmtPct(auth.freeze?.active?.survivalPct)}</strong>
      </div>
      <div class="auth-sub-box">
        Program split (SPL / 2022)
        <strong>${fmtInt(auth.programs?.['spl-token'] ?? 0)} / ${fmtInt(auth.programs?.['spl-token-2022'] ?? 0)}</strong>
      </div>
    </div>
    <p class="footnote">${esc(sampleWarn)} Correlation only, not causation.</p>
  `;
}

function renderTrend(report) {
  const container = document.getElementById('trend-container');
  if (!container) return;

  const trend = Array.isArray(report?.trend) ? report.trend.filter((p) => p?.date) : [];
  const points = trend.filter((p) => typeof p.halfLifeHours === 'number' && Number.isFinite(p.halfLifeHours));

  if (points.length < 2) {
    const first = trend[0];
    container.innerHTML = first
      ? `<div class="trend-placeholder">Archive initialized on <strong>${esc(first.date)}</strong> (half-life: <strong>${esc(first.halfLifeDisplay || 'no data')}</strong>, overall survival: <strong>${fmtPct(first.overallSurvivalPct)}</strong>). The trend needs two archived days with a measurable half-life.</div>`
      : '<div class="trend-placeholder">No archived snapshots yet.</div>';
    return;
  }

  const width = 960;
  const height = 220;
  const padL = 54;
  const padR = 24;
  const padT = 22;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(12, ...points.map((p) => p.halfLifeHours)) * 1.15;

  const xFor = (i) => padL + (i / (points.length - 1)) * plotW;
  const yFor = (v) => padT + plotH - (v / maxVal) * plotH;

  let path = '';
  let dots = '';
  points.forEach((p, i) => {
    const x = xFor(i);
    const y = yFor(p.halfLifeHours);
    path += i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`;
    dots += `<circle cx="${x}" cy="${y}" r="4.5" fill="#FFFFFF" stroke="#FF6B40" stroke-width="2" />`;
    if (i === 0 || i === points.length - 1 || points.length <= 7) {
      dots += `<text x="${x}" y="${padT + plotH + 24}" text-anchor="middle" fill="#A6A2AD" font-family="JetBrains Mono, monospace" font-size="11">${esc(p.date.slice(5))}</text>`;
    }
  });

  container.innerHTML = `
    <div class="chart-box">
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily half-life trend chart">
        <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="rgba(245,242,235,0.16)" />
        <text x="${padL - 8}" y="${padT + 8}" text-anchor="end" fill="#8B8794" font-family="JetBrains Mono, monospace" font-size="11">${maxVal.toFixed(0)}h</text>
        <text x="${padL - 8}" y="${padT + plotH + 4}" text-anchor="end" fill="#8B8794" font-family="JetBrains Mono, monospace" font-size="11">0h</text>
        <path d="${path}" fill="none" stroke="#FFC75A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        ${dots}
      </svg>
    </div>
  `;
}

function authorityPill(item) {
  if (item.mintAuthorityRevoked === true) return '<span class="pill pill-amber">mint revoked</span>';
  if (item.mintAuthorityRevoked === false) return '<span class="pill pill-magenta">mint active</span>';
  return '';
}

function renderSurvivors(report) {
  const list = document.getElementById('survivors-list');
  if (!list) return;

  const items = report?.survivors || [];
  if (items.length === 0) {
    list.innerHTML = '<li class="empty-state">No Alive tokens found in the 168–720h sample window.</li>';
    return;
  }

  list.innerHTML = items
    .map(
      (t) => `
      <li class="record-item">
        <div class="record-top">
          <div class="record-title">
            <a href="${safeHttpsUrl(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.name)}</a>
            <span class="record-symbol">${esc(t.symbol)}</span>
            ${authorityPill(t)}
          </div>
          <span class="record-age">${fmtAge(t.ageHours)} old</span>
        </div>
        <p class="record-copy">
          Liquidity <strong>${fmtUsd(t.liquidityUsd)}</strong> · 24h volume <strong>${fmtUsd(t.volume24h)}</strong> · ${fmtInt(t.txns24h)} txns
        </p>
        <div class="record-meta">
          <span>${esc(t.dexName || t.dexId)}</span>
          <span>Cohort ${esc(t.cohortId)}</span>
          <a href="${safeHttpsUrl(t.url)}" target="_blank" rel="noopener noreferrer">View pool ↗</a>
        </div>
      </li>
    `
    )
    .join('');
}

function renderDeparted(report) {
  const list = document.getElementById('departed-list');
  const note = document.getElementById('departed-note');
  if (!list) return;

  const departed = report?.recentlyDeparted;
  const items = departed?.items || [];

  if (note && departed?.totalInWindow != null) {
    note.textContent = `${fmtInt(departed.totalInWindow)} sampled tokens aged 1–3 days have stopped trading. Showing the most notable.`;
  }

  if (items.length === 0) {
    list.innerHTML = '<li class="empty-state">No 1–3 day old token has stopped trading in this sample.</li>';
    return;
  }

  list.innerHTML = items
    .map((t) => {
      const parts = [`${t.symbol}, ${fmtAge(t.ageHours)} old.`];
      parts.push(`Current liquidity ${fmtUsd(t.liquidityUsd)}.`);
      if (t.ohlcv?.peakHourlyVolumeUsd != null && t.ohlcv.peakHourlyVolumeUsd > 0) {
        parts.push(`Peak hourly vol ${fmtUsd(t.ohlcv.peakHourlyVolumeUsd)}.`);
      }
      if (t.ohlcv?.lastTradeHoursAgo != null) {
        parts.push(`Last active candle ~${t.ohlcv.lastTradeHoursAgo}h ago.`);
      }
      return `
        <li class="record-item">
          <div class="record-top">
            <div class="record-title">
              <a href="${safeHttpsUrl(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.name)}</a>
              <span class="record-symbol">${esc(t.symbol)}</span>
              ${authorityPill(t)}
            </div>
            <span class="record-age">† ${fmtAge(t.ageHours)}</span>
          </div>
          <p class="record-copy obituary-copy">${esc(parts.join(' '))}</p>
          <div class="record-meta">
            <span>${esc(t.dexName || t.dexId)}</span>
            <span>24h vol ${fmtUsd(t.volume24h)}</span>
            <a href="${safeHttpsUrl(t.url)}" target="_blank" rel="noopener noreferrer">View pool ↗</a>
          </div>
        </li>
      `;
    })
    .join('');
}

function renderReport(report, isArchive = false) {
  state.report = report;

  const editionDate = document.getElementById('edition-date');
  const editionStatus = document.getElementById('edition-status');
  const kicker = document.getElementById('hero-kicker');
  const headline = document.getElementById('report-headline');
  const deck = document.getElementById('report-deck');
  const shareBtn = document.getElementById('open-share-btn');

  if (editionDate) editionDate.textContent = `ISSUE · ${fmtIssueDate(report.date)}`;
  if (editionStatus) {
    editionStatus.innerHTML = `<span class="edition-dot"></span>${isArchive ? 'ARCHIVE EDITION' : `LIVE · UPDATED ${esc(fmtUtcTimestamp(report.generatedAt))}`}`;
  }
  if (kicker) {
    kicker.textContent = isArchive
      ? `Archived Edition · ${report.date}`
      : 'Daily Edition · Solana New Pools (1h–30d)';
  }

  const hlDisplay = report.halfLife?.display || 'no data';
  const sampleCount = report.summary?.totalTokens ?? report.sampleCount ?? null;
  const scannedCount = report.summary?.totalPoolsScanned ?? report.totalPoolsScanned ?? null;
  const overallPct = report.summary?.overallSurvivalPct ?? report.overallSurvivalPct ?? null;

  if (headline) {
    headline.textContent =
      report.summary?.headline ||
      (report.halfLife?.status === 'crossed'
        ? `Today, the half-life of a new Solana token is ${hlDisplay}.`
        : 'Daily Solana token survival report.');
  }
  if (deck) {
    deck.textContent = `Measured from ${fmtInt(sampleCount)} unique Solana tokens (${fmtInt(scannedCount)} pools scanned) across ${fmtInt((report.cohorts || []).length)} age points. Age is measured from pool creation. Each group is a separate sample.`;
  }

  document.getElementById('kpi-halflife').textContent = hlDisplay;
  document.getElementById('kpi-halflife-sub').textContent =
    report.halfLife?.status === 'zero_baseline' ? 'No Alive tokens in the youngest cohort' :
    report.halfLife?.baselineSurvival != null
      ? `50% of ${(report.halfLife.baselineSurvival * 100).toFixed(1)}% baseline`
      : '50% of 1-hour survival';

  document.getElementById('kpi-survival').textContent = overallPct != null ? `${overallPct.toFixed(1)}%` : 'no data';
  const aliveCount = report.summary?.alive ?? report.aliveCount;
  const deadCount = report.summary?.dead ?? report.deadCount;
  document.getElementById('kpi-survival-sub').textContent =
    aliveCount != null && deadCount != null
      ? `${fmtInt(aliveCount)} alive · ${fmtInt(deadCount)} dead`
      : 'Alive / all sampled tokens';

  const delta = report.authority?.deltaPctPoints;
  const ra = report.authority || {};
  const revN = ra.revoked?.total || 0, actN = ra.active?.total || 0;
  document.getElementById('kpi-auth-delta').textContent =
    delta != null ? `${delta > 0 ? '+' : ''}${delta.toFixed(1)} pp` : (revN + actN > 0 ? `${Math.round((revN / (revN + actN)) * 100)}% revoked` : 'no data');
  document.getElementById('kpi-auth-delta-sub').textContent =
    report.authority?.resolvedCount != null
      ? `On-chain sample n=${report.authority.resolvedCount}`
      : 'Mint revoked vs active';

  document.getElementById('kpi-sample').textContent = fmtInt(sampleCount);
  document.getElementById('kpi-sample-sub').textContent =
    scannedCount != null ? `${fmtInt(scannedCount)} pools deduplicated` : 'Unique tokens deduplicated';

  renderSurvivalCurve(report);
  renderDexTable(report);
  renderAuthorityPanel(report);
  renderTrend(isArchive ? { trend: (state.liveReport?.trend || []).filter(point => point.date <= report.date) } : report);

  if (!isArchive) {
    renderSurvivors(report);
    renderDeparted(report);
  } else {
    const sList = document.getElementById('survivors-list');
    const dList = document.getElementById('departed-list');
    if (sList) {
      sList.innerHTML =
        '<li class="empty-state">Per-token survivor entries are stored for the latest live edition only.</li>';
    }
    if (dList) {
      dList.innerHTML =
        '<li class="empty-state">Per-token obituary entries are stored for the latest live edition only.</li>';
    }
  }

  if (shareBtn) shareBtn.disabled = isArchive;

  if (Array.isArray(report.errors) && report.errors.length > 0) {
    showNotice(
      'Partial snapshot notice',
      `This edition completed with ${esc(report.errors.length)} minor fetch warning(s). Figures reflect only successfully retrieved records.`
    );
  } else {
    hideNotice();
  }
}

function populateArchivePicker(dates, liveDate) {
  const control = document.getElementById('archive-control');
  const select = document.getElementById('archive-select');
  if (!control || !select) return;

  const uniqueDates = Array.from(new Set(dates || [])).sort().reverse();
  if (uniqueDates.length === 0) {
    control.hidden = true;
    return;
  }

  control.hidden = false;
  select.innerHTML =
    `<option value="latest">Latest (${esc(liveDate)})</option>` +
    uniqueDates.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');

  select.onchange = async () => {
    const val = select.value;
    if (val === 'latest' && state.liveReport) {
      renderReport(state.liveReport, false);
      return;
    }
    try {
      const res = await fetch(`${state.apiBase}/day/${encodeURIComponent(val)}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const archive = await res.json();
      if (select.value === val) renderReport(archive, true);
    } catch {
      if (select.value !== val) return;
      showNotice('Archive unavailable', `Could not load snapshot for <code>${esc(val)}</code>.`);
    }
  };
}

function setupControls() {
  document.querySelectorAll('[data-chart-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-chart-mode');
      state.chartMode = mode;
      document.querySelectorAll('[data-chart-mode]').forEach((b) => {
        const active = b.getAttribute('data-chart-mode') === mode;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      if (state.report) renderSurvivalCurve(state.report);
    });
  });

  const modal = document.getElementById('share-modal');
  const openBtn = document.getElementById('open-share-btn');
  const closeBtn = document.getElementById('close-share-btn');
  const dlBtn = document.getElementById('download-png-btn');
  const copyBtn = document.getElementById('copy-png-btn');
  const statusEl = document.getElementById('share-status');
  const canvas = document.getElementById('share-canvas');

  openBtn?.addEventListener('click', async () => {
    if (!state.report || !modal || !canvas) return;
    modal.hidden = false;
    if (statusEl) statusEl.textContent = 'Rendering 1080×1350 PNG card...';
    await renderShareCard(canvas, state.report);
    if (statusEl) statusEl.textContent = 'Ready to download or copy.';
  });

  const closeModal = () => {
    if (modal) modal.hidden = true;
  };
  closeBtn?.addEventListener('click', closeModal);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.hidden) closeModal();
  });

  dlBtn?.addEventListener('click', () => {
    if (!canvas || !state.report) return;
    const link = document.createElement('a');
    link.download = `lifespan-${state.report.date || 'report'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    if (statusEl) statusEl.textContent = 'PNG downloaded.';
  });

  copyBtn?.addEventListener('click', () => {
    if (!canvas) return;
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
      if (statusEl) statusEl.textContent = 'Clipboard image copy is not supported in this browser — use Download PNG.';
      return;
    }
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        if (statusEl) statusEl.textContent = 'Copied PNG to clipboard.';
      } catch {
        if (statusEl) statusEl.textContent = 'Could not copy automatically — click Download PNG instead.';
      }
    }, 'image/png');
  });
}

async function loadLiveReport() {
  const statusEl = document.getElementById('edition-status');
  const dateEl = document.getElementById('edition-date');

  try {
    const res = await fetch(`${state.apiBase}/report`, { cache: 'no-store' });
    if (res.status === 404) {
      if (dateEl) dateEl.textContent = 'ISSUE · PENDING';
      if (statusEl) statusEl.innerHTML = '<span class="edition-dot is-offline"></span>AWAITING FIRST RUN';
      showNotice(
        'First snapshot not collected yet',
        `The API at <code>${esc(state.apiBase)}</code> is online but waiting for its first scheduled CoinGecko and Solana collection run. No placeholder numbers are displayed.`
      );
      return;
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const report = await res.json();
    state.liveReport = report;
    renderReport(report, false);
    populateArchivePicker(report.archivedDates, report.date);
  } catch (err) {
    if (dateEl) dateEl.textContent = 'ISSUE · OFFLINE';
    if (statusEl) statusEl.innerHTML = '<span class="edition-dot is-offline"></span>API UNREACHABLE';
    showNotice(
      'Unable to reach report API',
      `Could not load live data from <code>${esc(state.apiBase)}/report</code> (${esc(err.message)}). No fabricated numbers are displayed.`
    );
  }
}

setupControls();
loadLiveReport();
