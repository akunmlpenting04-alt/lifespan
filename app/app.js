import { resolveApiBase } from './config.js';
import { renderShareCard } from './share.js';

const state = {
  apiBase: resolveApiBase(),
  report: null,
  liveReport: null,
  chartMode: 'survival',
  dexSort: { key: 'total', dir: -1 },
  dexHideSmall: true,
  shareSize: 'portrait',
  cohortIdx: 0,
};

const C = {
  mint: '#14F195', purple: '#9945FF', fading: '#F5B73B', dead: '#4C576D',
  t1: '#F3F6FA', t2: '#A2B0C4', t3: '#6E7D96', line: '#232B3B', s1: '#11151E', s2: '#181E2B',
};
const MONO = "JetBrains Mono, ui-monospace, monospace";

/* ---------- helpers ---------- */
function esc(v) {
  return String(v ?? '').replace(/&(amp|lt|gt|quot|#39);/g, (m) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }[m])).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function safeHttpsUrl(url) {
  try { const u = new URL(url); return u.protocol === 'https:' ? u.href : '#'; } catch { return '#'; }
}
function fmtUsd(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  if (n === 0) return '$0';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}b`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}m`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`;
  if (n >= 1) return `$${n.toFixed(0)}`;
  return `$${n.toFixed(2)}`;
}
const fmtPct = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '—' : `${Number(v).toFixed(d)}%`);
const fmtInt = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('en-US'));
function fmtAge(h) {
  if (h === null || h === undefined || !Number.isFinite(Number(h))) return '—';
  const n = Number(h);
  if (n >= 24 * 365) return `${(n / 8760).toFixed(1)} years`;
  if (n >= 48) return `${(n / 24).toFixed(1)} days`;
  if (n >= 1) return `${n.toFixed(1)} hours`;
  return `${Math.round(n * 60)} min`;
}
function fmtUtc(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.toISOString().slice(11, 16)} UTC`;
}
function fmtDate(s) {
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(s || '') : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
const shortMint = (m) => (m && m.length > 12 ? `${m.slice(0, 4)}…${m.slice(-4)}` : m || '');
const AGE_WORDS = { '1h': '1 hour', '3h': '3 hours', '6h': '6 hours', '12h': '12 hours', '1d': '1 day', '2d': '2 days', '3d': '3 days', '5d': '5 days', '7d': '7 days', '14d': '14 days', '30d': '30 days' };
const validCohorts = (r) => (r?.cohorts || []).filter((c) => c && c.total > 0);

/* ---------- tooltip ---------- */
const tip = () => document.getElementById('chart-tooltip');
function showTip(html, e) {
  const el = tip(); if (!el) return;
  el.innerHTML = html; el.classList.add('is-visible');
  const pad = 14, w = el.offsetWidth, h = el.offsetHeight;
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + w > innerWidth - 8) x = e.clientX - w - pad;
  if (y + h > innerHeight - 8) y = e.clientY - h - pad;
  el.style.left = `${Math.max(8, x)}px`; el.style.top = `${Math.max(8, y)}px`;
}
function hideTip() { tip()?.classList.remove('is-visible'); }

/* ---------- notice ---------- */
function showNotice(title, body) {
  const b = document.getElementById('notice-banner'); if (!b) return;
  document.getElementById('notice-title').textContent = title;
  document.getElementById('notice-body').innerHTML = body;
  b.hidden = false;
}
function hideNotice() { const b = document.getElementById('notice-banner'); if (b) b.hidden = true; }

/* ---------- hero cohort of 100 ---------- */
let playTimer = null;
function renderCohortGrid(report) {
  const grid = document.getElementById('cohort-grid');
  const ages = document.getElementById('cohort-ages');
  const cap = document.getElementById('cohort-caption');
  if (!grid || !ages || !cap) return;
  const cohorts = validCohorts(report);
  if (!cohorts.length) { cap.textContent = 'No data in this edition yet.'; ages.innerHTML = ''; return; }
  if (grid.children.length !== 100) grid.innerHTML = Array.from({ length: 100 }, (_, i) => `<span class="dot" style="--i:${i}"></span>`).join('');
  const dots = Array.from(grid.children);
  ages.innerHTML = cohorts.map((c, i) => `<button type="button" data-idx="${i}" aria-pressed="false">${esc(c.label)}</button>`).join('');
  const show = (idx) => {
    state.cohortIdx = idx;
    const c = cohorts[idx];
    const a = Math.round((c.alive / c.total) * 100);
    const f = Math.min(100 - a, Math.round((c.fading / c.total) * 100));
    dots.forEach((d, i) => { d.className = `dot${i < a ? ' alive' : i < a + f ? ' fading' : ''}`; });
    ages.querySelectorAll('button').forEach((b, i) => { b.classList.toggle('is-active', i === idx); b.setAttribute('aria-pressed', String(i === idx)); });
    const ci = Array.isArray(c.survivalCi95) ? ` 95% range ${c.survivalCi95[0]}–${c.survivalCi95[1]}%.` : '';
    cap.innerHTML = `At <strong>${esc(AGE_WORDS[c.label] || c.label)}</strong> old, <span class="n-alive">${a}</span> of every 100 new tokens are still trading, ${f} are fading and ${100 - a - f} have stopped. <span class="mono" style="font-size:12px;color:var(--t3)">n=${c.total}.${ci}</span>`;
  };
  ages.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { stopPlay(); show(Number(b.dataset.idx)); }));
  const playBtn = document.getElementById('cohort-play');
  if (playBtn) {
    playBtn.onclick = () => {
      if (playTimer) { stopPlay(); return; }
      let k = 0; show(0); playBtn.textContent = 'Stop';
      playTimer = setInterval(() => { k += 1; if (k >= cohorts.length) { stopPlay(); return; } show(k); }, 900);
    };
  }
  show(Math.min(state.cohortIdx, cohorts.length - 1));
}
function stopPlay() {
  clearInterval(playTimer); playTimer = null;
  const b = document.getElementById('cohort-play'); if (b) b.textContent = 'Play';
}

/* ---------- KPIs ---------- */
function renderKpis(report) {
  const s = report.summary || {};
  const hl = report.halfLife || {};
  document.getElementById('kpi-halflife').textContent = hl.display || 'no data';
  document.getElementById('kpi-halflife-sub').textContent = hl.baselineSurvival != null
    ? `Half of the ${(hl.baselineSurvival * 100).toFixed(1)}% still trading at 1 hour are gone`
    : 'Not measurable in this edition';
  document.getElementById('kpi-survival').textContent = fmtPct(s.overallSurvivalPct);
  const fading = s.fading ?? (s.totalTokens != null && s.alive != null && s.dead != null ? s.totalTokens - s.alive - s.dead : null);
  document.getElementById('kpi-survival-sub').textContent = s.alive != null ? `${fmtInt(s.alive)} trading · ${fmtInt(fading)} fading · ${fmtInt(s.dead)} stopped` : '—';
  const a = report.authority || {};
  const rev = a.revoked?.total || 0, act = a.active?.total || 0;
  const h = report.holders || {};
  const kl = document.getElementById('kpi-auth-label');
  if (h.resolvedCount && h.barelyBought) {
    if (kl) kl.textContent = 'Barely bought';
    document.getElementById('kpi-auth-delta').textContent = fmtPct(h.barelyBought.sharePct);
    document.getElementById('kpi-auth-delta-sub').textContent = `of ${h.resolvedCount} sampled tokens: 95%+ of supply never left the curve or pool, read on Solana`;
  } else {
    if (kl) kl.textContent = 'Mint authority revoked';
    document.getElementById('kpi-auth-delta').textContent = rev + act > 0 ? `${Math.round((rev / (rev + act)) * 100)}%` : 'next hour';
    document.getElementById('kpi-auth-delta-sub').textContent = rev + act > 0 ? `${rev} of ${rev + act} sampled mints, read on Solana` : 'On-chain read runs at the top of each hour';
  }
  document.getElementById('kpi-sample').textContent = fmtInt(s.totalTokens);
  document.getElementById('kpi-sample-sub').textContent = s.totalPoolsScanned != null ? `${fmtInt(s.totalPoolsScanned)} pools scanned, deduplicated by mint` : '—';
}

/* ---------- survival chart ---------- */
function renderSurvivalCurve(report) {
  const box = document.getElementById('survival-chart');
  const legend = document.getElementById('curve-legend');
  const note = document.getElementById('curve-note');
  const title = document.getElementById('sec-curve-title');
  if (!box) return;
  const cohorts = validCohorts(report);
  if (!cohorts.length) { box.innerHTML = '<div class="empty-state">No cohort data in this edition.</div>'; legend.innerHTML = ''; return; }
  const narrow = box.clientWidth < 560;
  const W = narrow ? 420 : 1000, H = narrow ? 300 : 340;
  const padL = narrow ? 36 : 48, padR = 14, padT = 30, padB = 46;
  const pw = W - padL - padR, ph = H - padT - padB, step = pw / cohorts.length;
  const fs = narrow ? 10 : 11.5;
  const showLabel = (i) => !narrow || i % 2 === 0 || i === cohorts.length - 1;
  let svg = '';

  if (state.chartMode === 'breakdown') {
    title.textContent = 'Trading, fading and stopped at each age';
    note.textContent = 'Every sampled token at each age, split by its trading in the last 6 hours. Bars add up to 100%.';
    for (let i = 0; i <= 4; i += 1) {
      const y = padT + ph - (i / 4) * ph;
      svg += `<line x1="${padL}" y1="${y}" x2="${padL + pw}" y2="${y}" stroke="${C.line}"/><text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="${C.t3}" font-family="${MONO}" font-size="${fs}">${i * 25}%</text>`;
    }
    cohorts.forEach((c, i) => {
      const x = padL + i * step + step * 0.16, bw = step * 0.68;
      const segs = [['alive', C.mint, '#06130E'], ['fading', C.fading, '#1A1203'], ['dead', C.dead, C.t1]];
      let yTop = padT + ph;
      svg += `<g class="hit" data-idx="${i}" tabindex="0">`;
      segs.forEach(([k, col, ink]) => {
        const hgt = ((c[k] || 0) / c.total) * ph;
        yTop -= hgt;
        svg += `<rect x="${x}" y="${yTop}" width="${bw}" height="${Math.max(0, hgt)}" fill="${col}" rx="2"/>`;
        const pct = Math.round(((c[k] || 0) / c.total) * 100);
        if (pct >= 12 && !narrow) svg += `<text x="${x + bw / 2}" y="${yTop + hgt / 2 + 4}" text-anchor="middle" fill="${ink}" font-family="${MONO}" font-size="11" font-weight="600">${pct}%</text>`;
      });
      if (showLabel(i)) svg += `<text x="${x + bw / 2}" y="${padT + ph + 20}" text-anchor="middle" fill="${C.t2}" font-family="${MONO}" font-size="${fs}">${esc(c.label)}</text>`;
      svg += `<text x="${x + bw / 2}" y="${padT + ph + 36}" text-anchor="middle" fill="${C.t3}" font-family="${MONO}" font-size="${fs - 1.5}">${showLabel(i) ? `n=${c.total}` : ''}</text></g>`;
    });
    legend.innerHTML = `<span class="legend-item"><span class="swatch" style="background:${C.mint}"></span>Still trading</span><span class="legend-item"><span class="swatch" style="background:${C.fading}"></span>Fading</span><span class="legend-item"><span class="swatch" style="background:${C.dead}"></span>Stopped</span>`;
  } else {
    const hl = report.halfLife || {};
    title.textContent = 'How many are still trading at each age';
    note.textContent = `Share of sampled tokens with at least 10 trades and $500 of volume in the last 6 hours. The shaded band is the 95% confidence range.${hl.baselineSurvival != null ? ` At 1 hour: ${(hl.baselineSurvival * 100).toFixed(1)}%.` : ''}`;
    const peak = Math.max(...cohorts.map((c) => (Array.isArray(c.survivalCi95) ? c.survivalCi95[1] : c.survivalPct || 0)));
    const maxY = Math.max(20, Math.ceil(peak / 10) * 10);
    const yFor = (p) => padT + ph - (Math.min(maxY, Math.max(0, p)) / maxY) * ph;
    for (let i = 0; i <= 4; i += 1) {
      const v = (maxY * i) / 4, y = yFor(v);
      svg += `<line x1="${padL}" y1="${y}" x2="${padL + pw}" y2="${y}" stroke="${C.line}"/><text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="${C.t3}" font-family="${MONO}" font-size="${fs}">${Math.round(v)}%</text>`;
    }
    let line = '', area = '', bandTop = '', bandBot = [];
    cohorts.forEach((c, i) => {
      const x0 = padL + i * step, x1 = x0 + step, y = yFor(c.survivalPct ?? 0);
      line += `${i ? ' L' : 'M'} ${x0} ${y} L ${x1} ${y}`;
      area += `${i ? ' L' : `M ${x0} ${padT + ph} L`} ${x0} ${y} L ${x1} ${y}`;
      const ci = Array.isArray(c.survivalCi95) ? c.survivalCi95 : [c.survivalPct ?? 0, c.survivalPct ?? 0];
      bandTop += `${i ? ' L' : 'M'} ${x0} ${yFor(ci[1])} L ${x1} ${yFor(ci[1])}`;
      bandBot.unshift(`L ${x1} ${yFor(ci[0])} L ${x0} ${yFor(ci[0])}`);
    });
    area += ` L ${padL + pw} ${padT + ph} Z`;
    svg += `<defs><linearGradient id="lsArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.mint}" stop-opacity=".16"/><stop offset="1" stop-color="${C.mint}" stop-opacity="0"/></linearGradient><linearGradient id="lsLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.mint}"/><stop offset="1" stop-color="${C.purple}"/></linearGradient></defs>`;
    svg += `<path d="${area}" fill="url(#lsArea)"/>`;
    svg += `<path d="${bandTop} ${bandBot.join(' ')} Z" fill="${C.mint}" fill-opacity=".12"/>`;
    if (hl.targetSurvival > 0) {
      const ty = yFor(hl.targetSurvival * 100);
      svg += `<line x1="${padL}" y1="${ty}" x2="${padL + pw}" y2="${ty}" stroke="${C.t3}" stroke-dasharray="5 6"/>`;
      svg += `<text x="${padL + pw}" y="${ty - 7}" text-anchor="end" fill="${C.t3}" font-family="${MONO}" font-size="${fs - 1}">half of 1h (${(hl.targetSurvival * 100).toFixed(1)}%)</text>`;
    }
    svg += `<path d="${line}" fill="none" stroke="url(#lsLine)" stroke-width="3" stroke-linejoin="round"/>`;
    cohorts.forEach((c, i) => {
      const x0 = padL + i * step, cx = x0 + step / 2, y = yFor(c.survivalPct ?? 0);
      svg += `<g class="hit" data-idx="${i}" tabindex="0"><rect x="${x0}" y="${padT}" width="${step}" height="${ph + 40}" fill="transparent"/><circle cx="${cx}" cy="${y}" r="3.5" fill="${C.t1}"/>`;
      if (showLabel(i)) svg += `<text x="${cx}" y="${padT + ph + 20}" text-anchor="middle" fill="${C.t2}" font-family="${MONO}" font-size="${fs}">${esc(c.label)}</text><text x="${cx}" y="${padT + ph + 36}" text-anchor="middle" fill="${C.t3}" font-family="${MONO}" font-size="${fs - 1.5}">n=${c.total}</text>`;
      svg += '</g>';
    });
    if (hl.status === 'crossed' && Array.isArray(hl.crossedBetween)) {
      const ia = cohorts.findIndex((c) => c.id === hl.crossedBetween[0]);
      const ib = cohorts.findIndex((c) => c.id === hl.crossedBetween[1]);
      if (ia >= 0 && ib >= 0) {
        const mA = cohorts[ia].midpointHours, mB = cohorts[ib].midpointHours;
        const frac = mB > mA ? (hl.hours - mA) / (mB - mA) : 0;
        const dx = padL + (ia + 0.5 + frac * (ib - ia)) * step, dy = yFor(hl.targetSurvival * 100);
        const label = `Half-life ${hl.display}`;
        const lw = label.length * (narrow ? 6.4 : 7.2) + 20;
        const lx = Math.min(padL + pw - lw, Math.max(padL, dx - lw / 2)), ly = padT - 26 + 4;
        svg += `<line x1="${dx}" y1="${ly + 22}" x2="${dx}" y2="${dy - 8}" stroke="${C.purple}" stroke-width="1.5"/>`;
        svg += `<rect x="${lx}" y="${ly}" width="${lw}" height="22" rx="11" fill="${C.s2}" stroke="${C.purple}"/>`;
        svg += `<text x="${lx + lw / 2}" y="${ly + 15}" text-anchor="middle" fill="${C.t1}" font-family="${MONO}" font-size="${narrow ? 10.5 : 12}" font-weight="600">${esc(label)}</text>`;
        svg += `<circle cx="${dx}" cy="${dy}" r="7" fill="${C.purple}" fill-opacity=".3"/><circle cx="${dx}" cy="${dy}" r="3.5" fill="${C.purple}"/>`;
      }
    }
    legend.innerHTML = `<span class="legend-item"><span class="swatch" style="background:linear-gradient(90deg,${C.mint},${C.purple})"></span>Still trading</span><span class="legend-item"><span class="swatch-band"></span>95% range</span><span class="legend-item"><span class="swatch-line"></span>Half of the 1-hour rate</span><span class="legend-item"><span class="swatch-dot"></span>Half-life</span>`;
  }
  box.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Survival of new Solana tokens by age">${svg}</svg>`;
  box.querySelectorAll('.hit').forEach((g) => {
    const c = cohorts[Number(g.dataset.idx)];
    const html = `<div class="tt-title">Age ${esc(c.label)} · median sampled age ${esc(fmtAge(c.medianAgeHours))}</div>
      <div>Still trading <b>${fmtPct(c.survivalPct)}</b>${Array.isArray(c.survivalCi95) ? ` (95% range ${c.survivalCi95[0]}–${c.survivalCi95[1]}%)` : ''}</div>
      <div>${c.alive} trading · ${c.fading} fading · ${c.dead} stopped · n=${c.total}</div>
      <div style="color:${C.t3}">Median liquidity ${fmtUsd(c.medianLiquidityUsd)} · median 24h volume ${fmtUsd(c.medianVolume24h)}</div>`;
    g.addEventListener('pointermove', (e) => showTip(html, e));
    g.addEventListener('pointerleave', hideTip);
    g.addEventListener('click', (e) => showTip(html, e));
    g.addEventListener('blur', hideTip);
  });
}

/* ---------- launchpad table ---------- */
function dexRows(report) {
  const rows = (report?.dexTable || []).slice();
  const { key, dir } = state.dexSort;
  const val = (r) => (key === 'halfLife' ? r.halfLife?.hours ?? null : key === 'dexName' ? String(r.dexName || '').toLowerCase() : r[key] ?? null);
  rows.sort((a, b) => {
    const va = val(a), vb = val(b);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    return (va > vb ? 1 : va < vb ? -1 : 0) * dir;
  });
  return rows;
}
function renderDexTable(report) {
  const tbody = document.getElementById('dex-table-body');
  const foot = document.getElementById('dex-foot');
  if (!tbody) return;
  const all = dexRows(report);
  const small = all.filter((d) => d.smallSample).length;
  const rows = state.dexHideSmall ? all.filter((d) => !d.smallSample) : all;
  document.querySelectorAll('.dex-table th[data-sort]').forEach((th) => {
    th.classList.toggle('is-sorted', th.dataset.sort === state.dexSort.key);
    th.classList.toggle('asc', th.dataset.sort === state.dexSort.key && state.dexSort.dir === 1);
  });
  if (!rows.length) { tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No launchpad has 30 or more sampled tokens in this edition.</td></tr>'; return; }
  tbody.innerHTML = rows.map((d) => `
    <tr class="${d.smallSample ? 'is-small' : ''}">
      <td><span class="dex-name">${esc(d.dexName)}</span>${d.smallSample ? '<span class="tag">small sample</span>' : ''}<span class="dex-id">${esc(d.dexId)}</span></td>
      <td class="num"><div class="bar-cell"><span>${fmtPct(d.overallSurvivalPct)}</span><span class="bar" aria-hidden="true"><span style="width:${Math.min(100, d.overallSurvivalPct || 0) * 2}%"></span></span></div></td>
      <td class="num">${fmtPct(d.survival24hPct)}<span class="sub-n">${d.sample24h ? `n=${d.sample24h}` : ''}</span></td>
      <td class="num">${esc(d.halfLife?.hours != null ? `${Number(d.halfLife.hours).toFixed(1)}h` : d.smallSample ? '—' : d.halfLife?.display || '—')}</td>
      <td class="num col-liq">${fmtUsd(d.totalLiquidityUsd)}</td>
      <td class="num">${fmtInt(d.total)}</td>
    </tr>`).join('');
  if (foot) foot.textContent = state.dexHideSmall && small ? `${small} launchpads with fewer than 30 sampled tokens are hidden.` : 'Bars are scaled so 50% fills the bar.';
}
function downloadDexCsv() {
  const r = state.report; if (!r) return;
  const head = ['dex_id', 'dex_name', 'tokens', 'still_trading', 'fading', 'stopped', 'still_trading_pct', 'at_1_day_pct', 'half_life_hours', 'liquidity_usd', 'volume_24h_usd', 'small_sample'];
  const lines = [head.join(',')].concat((r.dexTable || []).map((d) => [d.dexId, `"${String(d.dexName).replace(/"/g, '""')}"`, d.total, d.alive, d.fading, d.dead, d.overallSurvivalPct ?? '', d.survival24hPct ?? '', d.halfLife?.hours ?? '', Math.round(d.totalLiquidityUsd || 0), Math.round(d.totalVolume24h || 0), d.smallSample].join(',')));
  lines.push('', '# Data provided by CoinGecko (https://www.coingecko.com). Edition ' + (r.generatedAt || r.date));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  a.download = `lifespan-launchpads-${r.date || 'edition'}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- on-chain authority ---------- */
function holderBlock(h) {
  if (!h || !h.resolvedCount || !h.barelyBought) return '';
  const bb = h.barelyBought || {};
  const head = `In ${fmtPct(bb.sharePct)} of sampled new tokens, pools and bonding curves still hold 95% or more of the supply: almost nobody bought them.`;
  const dots = (h.programDistribution || []).map((v) => `<span class="hd ${v >= 95 ? 'hd-c' : 'hd-s'}" style="left:${Math.min(100, Math.max(0, v))}%" title="${v}%"></span>`).join('');
  const bar = (label, b, cls) => `<div class="auth-row"><div class="auth-row-label"><span>${label}</span><b>${fmtPct(b.survivalPct)} still trading · n=${b.total || 0}</b></div><div class="comp"><span class="${cls}" style="width:${Math.max(2, b.survivalPct || 0)}%"></span></div></div>`;
  let split = '';
  if (h.concentrated && h.spread && h.concentrated.total >= 2 && h.spread.total >= 2) {
    const c = h.concentrated, s = h.spread;
    const v = h.deltaPctPoints > 0 ? `Among tokens that were bought, spread-out holders go with longer life: ${fmtPct(s.survivalPct)} still trade, against ${fmtPct(c.survivalPct)} when the top 10 wallets hold more than ${h.medianTop10OfCirculatingPct}% of what was bought.`
      : h.deltaPctPoints < 0 ? `Among tokens that were bought, the more concentrated half is trading more this hour: ${fmtPct(c.survivalPct)} against ${fmtPct(s.survivalPct)}.`
      : `Among tokens that were bought, both halves trade at the same rate this hour (${fmtPct(s.survivalPct)}).`;
    split = `<p class="auth-verdict small">${esc(v)}</p>
      ${bar(`Top 10 wallets hold ≤ ${h.medianTop10OfCirculatingPct}% of bought supply`, s, 'c-rev')}
      ${bar(`Top 10 wallets hold > ${h.medianTop10OfCirculatingPct}% of bought supply`, c, 'c-act')}`;
  }
  return `<div class="holder-block">
    <h3 class="sub-head">Where the supply sits</h3>
    <p class="auth-verdict">${esc(head)}</p>
    <div class="holder-strip" aria-label="Share of supply still in pools and bonding curves, one dot per token">${dots}<span class="hd-median${h.medianProgramHeldPct > 70 ? ' flip' : ''}" style="left:${h.medianProgramHeldPct}%"><i>median ${h.medianProgramHeldPct}%</i></span></div>
    <div class="holder-axis"><span>0%</span><span>Supply still in pools and bonding curves</span><span>100%</span></div>
    ${split || (h.comparedCount ? `<p class="auth-verdict small">${esc(`Only ${h.comparedCount} sampled tokens were bought enough to compare holders this hour; in those, the top 10 wallets hold a median ${h.medianTop10OfCirculatingPct}% of what was bought.`)}</p>` : '')}
    <div class="auth-grid">
      <div class="mini">Barely bought, still trading<b>${fmtPct(bb.survivalPct)} · n=${bb.total || 0}</b></div>
      <div class="mini">Median top-10 wallet share<b>${h.medianTop10OfCirculatingPct != null ? `${h.medianTop10OfCirculatingPct}% of bought` : `${h.medianTop10WalletPct}% of supply`}</b></div>
    </div>
    <p class="footnote">From the 20 largest token accounts of each mint (getTokenLargestAccounts) and their owners (getMultipleAccounts). An owner on the ed25519 curve is a wallet; an owner off the curve is a program address, such as a pool vault or a bonding curve. ${h.resolvedCount} mints read${h.comparedCount != null ? `, ${h.comparedCount} with bought supply to compare` : ''}${h.smallSample ? '; a small sample, so read the split as a signal, not proof' : ''}.</p>
  </div>`;
}

function renderAuthority(report) {
  const p = document.getElementById('authority-panel'); if (!p) return;
  const a = report?.authority;
  const rpcErr = (report?.errors || []).some((e) => String(e).startsWith('Solana RPC'));
  if (!a || !a.resolvedCount) {
    p.innerHTML = `<p class="rpc-state">${rpcErr ? `Solana RPC did not answer this hour's check, so ${a?.sampledCount || 'the'} sampled mints were not read. CoinGecko figures above are complete; the check runs again at the top of the next hour.` : 'No on-chain sample in this edition.'}</p>`;
    return;
  }
  const rev = a.revoked || { total: 0 }, act = a.active || { total: 0 };
  const n = rev.total + act.total;
  let verdict;
  if (rev.total && !act.total) verdict = `All ${rev.total} sampled mints already have mint authority revoked. On today's launchpads that is the default, so it no longer separates a survivor from a dead token.`;
  else if (act.total && !rev.total) verdict = `All ${act.total} sampled mints still have an active mint authority.`;
  else if (a.deltaPctPoints > 0) verdict = `Tokens with mint authority revoked are ${a.deltaPctPoints.toFixed(1)} points more likely to still be trading.`;
  else if (a.deltaPctPoints < 0) verdict = `Tokens that kept mint authority are ${Math.abs(a.deltaPctPoints).toFixed(1)} points more likely to still be trading in this sample.`;
  else verdict = 'Both groups are still trading at the same rate in this sample.';
  const spl = a.programs?.['spl-token'] || 0, t22 = a.programs?.['spl-token-2022'] || 0;
  const pct = (x, tot) => (tot ? (x / tot) * 100 : 0);
  p.innerHTML = `${holderBlock(report.holders)}
    <h3 class="sub-head">Mint and freeze authority</h3>
    <p class="auth-verdict small">${esc(verdict)}</p>
    <div class="auth-row"><div class="auth-row-label"><span>Mint authority</span><b>${rev.total} revoked · ${act.total} active</b></div>
      <div class="comp">${rev.total ? `<span class="c-rev" style="width:${pct(rev.total, n)}%">${Math.round(pct(rev.total, n))}%</span>` : ''}${act.total ? `<span class="c-act" style="width:${pct(act.total, n)}%">${Math.round(pct(act.total, n))}%</span>` : ''}</div></div>
    <div class="auth-row"><div class="auth-row-label"><span>Token program</span><b>${spl} SPL · ${t22} Token-2022</b></div>
      <div class="comp">${spl ? `<span class="c-spl" style="width:${pct(spl, spl + t22)}%">SPL</span>` : ''}${t22 ? `<span class="c-2022" style="width:${pct(t22, spl + t22)}%">2022</span>` : ''}</div></div>
    <div class="auth-grid">
      <div class="mini">Still trading, revoked<b>${fmtPct(rev.survivalPct)}</b></div>
      <div class="mini">Still trading, active<b>${act.total ? fmtPct(act.survivalPct) : 'none sampled'}</b></div>
      <div class="mini">Freeze revoked, still trading<b>${fmtPct(a.freeze?.revoked?.survivalPct)}</b></div>
      <div class="mini">Mints read on-chain<b>${a.resolvedCount} of ${a.sampledCount}</b></div>
    </div>
    <p class="footnote">Read with Solana getMultipleAccounts (jsonParsed) through Helius RPC. A small sample shows correlation, not cause.</p>`;
}

/* ---------- trend ---------- */
function renderTrend(report, live) {
  const box = document.getElementById('trend-container'); if (!box) return;
  const trend = (report?.trend || []).filter((p) => p?.date);
  const pts = trend.filter((p) => Number.isFinite(p.halfLifeHours));
  if (pts.length < 2) {
    const first = trend[0];
    box.innerHTML = `<div class="milestones">
      <div class="milestone"><small>First archived snapshot${first ? `, ${esc(fmtDate(first.date))}` : ''}</small><b>${esc(first?.halfLifeDisplay || '—')}</b><span>${first ? `${fmtPct(first.overallSurvivalPct)} still trading, ${fmtInt(first.sampleCount)} tokens` : 'Waiting for the first day'}</span></div>
      <div class="milestone"><small>Latest hourly update, ${esc(fmtUtc(live?.generatedAt))}</small><b>${esc(live?.halfLife?.display || '—')}</b><span>${fmtPct(live?.summary?.overallSurvivalPct)} still trading, ${fmtInt(live?.summary?.totalTokens)} tokens</span></div>
    </div><p class="footnote">The daily line starts once two days are archived. Each day keeps its first complete snapshot.</p>`;
    return;
  }
  const W = 560, H = 220, pl = 40, pr = 12, pt = 16, pb = 34, pw = W - pl - pr, ph = H - pt - pb;
  const max = Math.max(12, ...pts.map((p) => p.halfLifeHours)) * 1.15;
  const x = (i) => pl + (i / (pts.length - 1)) * pw, y = (v) => pt + ph - (v / max) * ph;
  let d = '', dots = '', area = `M ${x(0)} ${pt + ph}`;
  pts.forEach((p, i) => { d += `${i ? ' L' : 'M'} ${x(i)} ${y(p.halfLifeHours)}`; area += ` L ${x(i)} ${y(p.halfLifeHours)}`; dots += `<circle cx="${x(i)}" cy="${y(p.halfLifeHours)}" r="3.5" fill="${C.t1}"/>`; if (i === 0 || i === pts.length - 1 || pts.length <= 8) dots += `<text x="${x(i)}" y="${H - 10}" text-anchor="middle" fill="${C.t3}" font-family="${MONO}" font-size="11">${esc(p.date.slice(5))}</text>`; });
  area += ` L ${x(pts.length - 1)} ${pt + ph} Z`;
  box.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily half-life"><line x1="${pl}" y1="${pt + ph}" x2="${pl + pw}" y2="${pt + ph}" stroke="${C.line}"/><text x="${pl - 6}" y="${pt + 8}" text-anchor="end" fill="${C.t3}" font-family="${MONO}" font-size="11">${max.toFixed(0)}h</text><path d="${area}" fill="${C.purple}" fill-opacity=".12"/><path d="${d}" fill="none" stroke="${C.purple}" stroke-width="2.5"/>${dots}</svg>`;
}

/* ---------- token lists ---------- */
function authTag(t) {
  if (t.mintAuthorityRevoked === true) return '<span class="tag tag-mint">mint revoked</span>';
  if (t.mintAuthorityRevoked === false) return '<span class="tag tag-danger">mint active</span>';
  return '';
}
function recordActions(t) {
  return `<div class="record-actions">
    <button type="button" class="copy-mint" data-copy="${esc(t.mint)}" title="Copy mint address">${esc(shortMint(t.mint))}</button>
    <span>${esc(t.dexName || t.dexId)}</span>
    <a href="https://solscan.io/token/${encodeURIComponent(t.mint)}" target="_blank" rel="noopener noreferrer">Solscan</a>
    <a href="${safeHttpsUrl(t.url)}" target="_blank" rel="noopener noreferrer">Pool</a>
    <button type="button" class="link-btn" data-check="${esc(t.mint)}">Check this token</button>
  </div>`;
}
function renderList(id, countId, items, renderItem, emptyText) {
  const list = document.getElementById(id); if (!list) return;
  const count = document.getElementById(countId);
  if (count) count.textContent = items.length ? `${items.length}` : '';
  if (!items.length) { list.innerHTML = `<li class="empty-state">${esc(emptyText)}</li>`; return; }
  const LIMIT = 6;
  const draw = (all) => {
    list.innerHTML = (all ? items : items.slice(0, LIMIT)).map(renderItem).join('') + (items.length > LIMIT && !all ? `<li><button type="button" class="show-all">Show all ${items.length}</button></li>` : '');
    list.querySelector('.show-all')?.addEventListener('click', () => draw(true));
  };
  draw(false);
}
function renderTokens(report, isArchive) {
  if (isArchive) {
    ['survivors-list', 'departed-list'].forEach((id) => { const l = document.getElementById(id); if (l) l.innerHTML = '<li class="empty-state">Token lists are kept for the latest edition only.</li>'; });
    return;
  }
  renderList('survivors-list', 'survivors-count', report.survivors || [], (t) => `
    <li class="record-item"><div class="record-top"><div class="record-title"><a href="${safeHttpsUrl(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.name)}</a><span class="record-symbol">${esc(t.symbol)}</span>${authTag(t)}</div><span class="record-age">${esc(fmtAge(t.ageHours))}</span></div>
    <p class="record-copy">Liquidity <b>${fmtUsd(t.liquidityUsd)}</b> · 24h volume <b>${fmtUsd(t.volume24h)}</b> · <b>${fmtInt(t.txns24h)}</b> trades</p>${recordActions(t)}</li>`, 'No token 7 to 30 days old is still trading in this sample.');
  const dep = report.recentlyDeparted || {};
  renderList('departed-list', 'departed-count', dep.items || [], (t) => {
    const o = t.ohlcv || {};
    const extra = o.peakHourlyVolumeUsd > 0 ? ` Peak hour <b>${fmtUsd(o.peakHourlyVolumeUsd)}</b>.${o.lastTradeHoursAgo != null ? ` Last active candle ${esc(o.lastTradeHoursAgo)}h ago.` : ''}` : '';
    return `<li class="record-item"><div class="record-top"><div class="record-title"><a href="${safeHttpsUrl(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.name)}</a><span class="record-symbol">${esc(t.symbol)}</span>${authTag(t)}</div><span class="record-age">${esc(fmtAge(t.ageHours))}</span></div>
    <p class="record-copy">24h volume <b>${fmtUsd(t.volume24h)}</b>, now liquidity <b>${fmtUsd(t.liquidityUsd)}</b>.${extra}</p>${recordActions(t)}</li>`;
  }, 'No 1 to 3 day old token stopped trading in this sample.');
  const dc = document.getElementById('departed-count');
  if (dc && dep.totalInWindow != null) dc.textContent = `${(dep.items || []).length} of ${fmtInt(dep.totalInWindow)}`;
}

/* ---------- token check ---------- */
function setupLookup() {
  const form = document.getElementById('lookup-form');
  const input = document.getElementById('lookup-input');
  const out = document.getElementById('lookup-result');
  const btn = document.getElementById('lookup-btn');
  if (!form) return;
  const run = async (mint) => {
    out.hidden = false;
    out.innerHTML = '<p class="lookup-verdict">Reading pools from CoinGecko and the mint account from Solana…</p>';
    btn.disabled = true;
    try {
      const res = await fetch(`${state.apiBase}/lookup?mint=${encodeURIComponent(mint)}`);
      const d = await res.json();
      if (!res.ok) { out.innerHTML = `<p class="lookup-verdict">${esc(d.error || 'Lookup failed.')}</p>`; return; }
      const label = { alive: ['Still trading', 'tag-mint'], fading: ['Fading', 'tag-amber'], dead: ['Stopped', 'tag-dead'] }[d.status] || [d.status, ''];
      const c = d.comparison;
      const peer = c?.outOfRange ? 'It is older than 30 days, past the range Lifespan measures.'
        : c?.survivalPct != null ? `Among tokens about <b>${esc(c.label)}</b> old in this edition, <b>${fmtPct(c.survivalPct)}</b> are still trading${Array.isArray(c.survivalCi95) ? ` (95% range ${c.survivalCi95[0]}–${c.survivalCi95[1]}%)` : ''}.` : '';
      const verdict = { alive: 'It is still being traded.', fading: 'Trading has thinned out.', dead: 'Almost nobody trades it any more.' }[d.status] || '';
      const au = d.authority;
      const auTags = au ? `${au.mintAuthorityRevoked === true ? '<span class="tag tag-mint">mint revoked</span>' : au.mintAuthorityRevoked === false ? '<span class="tag tag-danger">mint active</span>' : ''}${au.freezeAuthorityRevoked === true ? '<span class="tag tag-mint">freeze revoked</span>' : au.freezeAuthorityRevoked === false ? '<span class="tag tag-danger">freeze active</span>' : ''}${au.tokenProgram ? `<span class="tag tag-purple">${au.tokenProgram === 'spl-token-2022' ? 'Token-2022' : 'SPL token'}</span>` : ''}` : '';
      out.innerHTML = `
        <div class="lookup-name">${esc(d.name)}<small>${esc(d.symbol)}</small><span class="tag ${label[1]}">${esc(label[0])}</span>${auTags}</div>
        <p class="lookup-verdict">At <b>${esc(fmtAge(d.ageHours))}</b> old. ${verdict} ${peer}</p>
        <div class="lookup-facts">
          <div class="mini">Trades, last 6h<b>${fmtInt(d.txns6h)}</b></div>
          <div class="mini">Volume, last 6h<b>${fmtUsd(d.volume6h)}</b></div>
          <div class="mini">Liquidity<b>${fmtUsd(d.liquidityUsd)}</b></div>
          <div class="mini">Pools<b>${fmtInt(d.poolCount)}</b></div>
          ${d.holders ? `<div class="mini">Top 10 wallets hold<b>${d.holders.top10WalletPct}% of supply</b></div><div class="mini">Largest wallet<b>${d.holders.largestWalletPct}%</b></div>` : ''}
        </div>
        ${d.holders ? `<p class="lookup-verdict small"><b>${d.holders.programHeldPct}%</b> of supply sits in pools and bonding curves. ${d.holders.top10OfCirculatingPct != null ? `Of the rest, <b>${d.holders.top10OfCirculatingPct}%</b> is in the 10 largest wallets${d.holderMedianPct != null ? ` (today's sample median: ${d.holderMedianPct}%)` : ''}.` : 'Almost none of it has been bought.'}</p>` : ''}
        <div class="lookup-links">
          <button type="button" class="copy-mint" data-copy="${esc(d.mint)}">${esc(shortMint(d.mint))}</button>
          <span>Main pool on ${esc(d.dexName || 'unknown DEX')}</span>
          <a href="https://solscan.io/token/${encodeURIComponent(d.mint)}" target="_blank" rel="noopener noreferrer">Solscan</a>
          <a href="https://www.geckoterminal.com/solana/pools/${encodeURIComponent(d.poolAddress)}" target="_blank" rel="noopener noreferrer">GeckoTerminal</a>
          <span class="credit">Data provided by <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">CoinGecko</a></span>
        </div>`;
      try { history.replaceState(null, '', `?mint=${encodeURIComponent(mint)}#check`); } catch {}
    } catch {
      out.innerHTML = '<p class="lookup-verdict">Could not reach the Lifespan data service. Try again in a minute.</p>';
    } finally { btn.disabled = false; }
  };
  state.runLookup = (mint) => { input.value = mint; document.getElementById('check')?.scrollIntoView({ behavior: 'smooth' }); run(mint); };
  form.addEventListener('submit', (e) => { e.preventDefault(); const v = input.value.trim(); if (v) run(v); });
  const pre = new URLSearchParams(location.search).get('mint');
  if (pre) { input.value = pre; run(pre); }
}
function renderTryChips(report) {
  const box = document.getElementById('lookup-try'); if (!box) return;
  const picks = [{ label: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' }];
  const s = report.survivors?.[0]; if (s) picks.push({ label: s.symbol, mint: s.mint });
  const d = report.recentlyDeparted?.items?.[0]; if (d) picks.push({ label: d.symbol, mint: d.mint });
  box.innerHTML = '<span>Try</span>' + picks.map((p) => `<button type="button" class="chip-btn" data-check="${esc(p.mint)}">${esc(p.label)}</button>`).join('');
}

/* ---------- main render ---------- */
function renderReport(report, isArchive = false) {
  state.report = report;
  document.getElementById('edition-date').textContent = `${isArchive ? 'Archived edition' : 'Edition'} of ${fmtDate(report.date)}`;
  document.getElementById('edition-status').innerHTML = `<span class="edition-dot${isArchive ? ' is-offline' : ''}"></span>${isArchive ? 'Archive' : `Live · ${esc(fmtUtc(report.generatedAt))}`}`;
  const hl = report.halfLife || {};
  const h = document.getElementById('report-headline');
  h.textContent = hl.status === 'crossed' ? `Half of today's new Solana tokens stop trading within ${hl.display}.` : 'How long does a new Solana token live?';
  const s = report.summary || {};
  document.getElementById('report-deck').textContent = `Every hour Lifespan samples new Solana pools at ${validCohorts(report).length} ages, from 1 hour to 30 days, using the CoinGecko API, and checks who is still trading them. This edition covers ${fmtInt(s.totalTokens)} tokens.`;
  renderCohortGrid(report);
  renderKpis(report);
  renderSurvivalCurve(report);
  renderDexTable(report);
  renderAuthority(report);
  renderTrend(isArchive ? { trend: (state.liveReport?.trend || []).filter((p) => p.date <= report.date) } : report, state.liveReport || report);
  renderTokens(report, isArchive);
  if (!isArchive) renderTryChips(report);
  const shareBtn = document.getElementById('open-share-btn'); if (shareBtn) shareBtn.disabled = isArchive;
  const errs = (report.errors || []).filter((e) => !String(e).startsWith('Solana RPC'));
  if (errs.length) showNotice('Partial data.', `${errs.length} CoinGecko request(s) failed this hour; figures use the records that loaded.`); else hideNotice();
}

function populateArchive(dates, liveDate) {
  const control = document.getElementById('archive-control');
  const select = document.getElementById('archive-select');
  if (!control || !select) return;
  const older = Array.from(new Set(dates || [])).filter((d) => d !== liveDate).sort().reverse();
  if (!older.length) { control.hidden = true; document.querySelector('.edition-sep')?.setAttribute('hidden', ''); return; }
  control.hidden = false;
  document.querySelector('.edition-sep')?.removeAttribute('hidden');
  select.innerHTML = `<option value="latest">Latest</option>${older.map((d) => `<option value="${esc(d)}">${esc(fmtDate(d))}</option>`).join('')}`;
  select.onchange = async () => {
    const v = select.value;
    if (v === 'latest') { renderReport(state.liveReport, false); return; }
    try {
      const res = await fetch(`${state.apiBase}/day/${encodeURIComponent(v)}`);
      if (!res.ok) throw new Error();
      renderReport(await res.json(), true);
    } catch { showNotice('Archive unavailable.', `The ${esc(v)} edition could not be loaded.`); }
  };
}

/* ---------- controls ---------- */
function setupControls() {
  document.querySelectorAll('[data-chart-mode]').forEach((b) => b.addEventListener('click', () => {
    state.chartMode = b.dataset.chartMode;
    document.querySelectorAll('[data-chart-mode]').forEach((x) => { const on = x === b; x.classList.toggle('is-active', on); x.setAttribute('aria-selected', String(on)); });
    if (state.report) renderSurvivalCurve(state.report);
  }));
  document.querySelectorAll('.dex-table th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    state.dexSort = state.dexSort.key === k ? { key: k, dir: -state.dexSort.dir } : { key: k, dir: k === 'dexName' ? 1 : -1 };
    if (state.report) renderDexTable(state.report);
  }));
  document.getElementById('dex-hide-small')?.addEventListener('change', (e) => { state.dexHideSmall = e.target.checked; if (state.report) renderDexTable(state.report); });
  document.getElementById('dex-csv')?.addEventListener('click', downloadDexCsv);
  document.querySelectorAll('[data-list]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-list]').forEach((x) => { const on = x === b; x.classList.toggle('is-active', on); x.setAttribute('aria-selected', String(on)); });
    document.querySelectorAll('[data-list-panel]').forEach((p) => p.classList.toggle('is-hidden', p.dataset.listPanel !== b.dataset.list));
  }));
  document.querySelector('[data-list-panel="departed"]')?.classList.add('is-hidden');

  document.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      try { await navigator.clipboard.writeText(copy.dataset.copy); const t = copy.textContent; copy.textContent = 'Copied'; copy.classList.add('done'); setTimeout(() => { copy.textContent = t; copy.classList.remove('done'); }, 1200); } catch {}
      return;
    }
    const chk = e.target.closest('[data-check]');
    if (chk && state.runLookup) state.runLookup(chk.dataset.check);
  });

  const links = Array.from(document.querySelectorAll('[data-nav]'));
  const ids = ['report', 'launchpads', 'onchain', 'tokens', 'check'];
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const id = en.target.id === 'curve' ? 'report' : en.target.id;
      links.forEach((a) => a.classList.toggle('is-active', a.getAttribute('href') === `#${id}`));
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  ids.concat('curve').forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });

  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => state.report && renderSurvivalCurve(state.report), 150); });

  const modal = document.getElementById('share-modal');
  const canvas = document.getElementById('share-canvas');
  const status = document.getElementById('share-status');
  const draw = async () => {
    if (!state.report || !canvas) return;
    status.textContent = 'Drawing…';
    await renderShareCard(canvas, state.report, state.shareSize);
    status.textContent = `Ready · ${canvas.width}×${canvas.height}. Drawn in your browser.`;
  };
  document.getElementById('open-share-btn')?.addEventListener('click', () => { modal.hidden = false; draw(); });
  document.querySelectorAll('[data-share-size]').forEach((b) => b.addEventListener('click', () => {
    state.shareSize = b.dataset.shareSize;
    document.querySelectorAll('[data-share-size]').forEach((x) => x.classList.toggle('is-active', x === b));
    draw();
  }));
  const close = () => { modal.hidden = true; };
  document.getElementById('close-share-btn')?.addEventListener('click', close);
  modal?.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  document.getElementById('download-png-btn')?.addEventListener('click', () => {
    const a = document.createElement('a');
    a.download = `lifespan-${state.report?.date || 'report'}-${state.shareSize}.png`;
    a.href = canvas.toDataURL('image/png'); a.click();
    status.textContent = 'PNG downloaded.';
  });
  document.getElementById('copy-png-btn')?.addEventListener('click', () => {
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') { status.textContent = 'This browser cannot copy images. Use Download PNG.'; return; }
    canvas.toBlob(async (blob) => {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); status.textContent = 'Image copied.'; } catch { status.textContent = 'Copy failed. Use Download PNG.'; }
    }, 'image/png');
  });
}

async function loadLiveReport() {
  const st = document.getElementById('edition-status');
  try {
    const res = await fetch(`${state.apiBase}/report`, { cache: 'no-store' });
    if (res.status === 404) { st.innerHTML = '<span class="edition-dot is-offline"></span>Waiting for first run'; showNotice('No edition yet.', 'The first hourly snapshot has not been collected.'); return; }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const report = await res.json();
    state.liveReport = report;
    renderReport(report, false);
    populateArchive(report.archivedDates, report.date);
  } catch (err) {
    st.innerHTML = '<span class="edition-dot is-offline"></span>Offline';
    showNotice('Data service unreachable.', `Could not load ${esc(state.apiBase)}/report. No numbers are shown rather than made up.`);
  }
}

setupControls();
setupLookup();
loadLiveReport();
