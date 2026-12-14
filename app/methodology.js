import { STATIC_METHODOLOGY, resolveApiBase } from './config.js';

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtMoney(n) {
  return `$${Number(n).toLocaleString('en-US')}`;
}

function renderMethodology(meth, sourceLabel) {
  const statusEl = document.getElementById('meth-source-status');
  if (statusEl) statusEl.textContent = sourceLabel;

  const t = meth.thresholds || STATIC_METHODOLOGY.thresholds;
  const s = meth.sampling || STATIC_METHODOLOGY.sampling;
  const cohorts = Array.isArray(meth.cohorts) ? meth.cohorts : STATIC_METHODOLOGY.cohorts;
  const limitations = Array.isArray(meth.limitations) ? meth.limitations : STATIC_METHODOLOGY.limitations;

  const thresholdsBody = document.getElementById('meth-thresholds-body');
  if (thresholdsBody) {
    const a = t.alive || {}, d = t.dead || {};
    thresholdsBody.innerHTML = a.txns6hMin != null ? `
      <tr>
        <td><span class="pill pill-amber">Alive</span></td>
        <td>Still trading: ≥ ${esc(a.txns6hMin)} trades <strong>AND</strong> ≥ ${esc(fmtMoney(a.volume6hMin))} volume in the last 6 hours</td>
      </tr>
      <tr>
        <td><span class="pill pill-magenta">Dead</span></td>
        <td>Nobody trading: ≤ ${esc(d.txns6hMaxInclusive)} trade <strong>OR</strong> &lt; ${esc(fmtMoney(d.volume6hMaxExclusive))} volume in the last 6 hours</td>
      </tr>
      <tr>
        <td><span class="pill">Fading</span></td>
        <td>Some trading, but below the Alive bar</td>
      </tr>
    ` : '<tr><td colspan="2">no data</td></tr>';
  }

  const cohortsBody = document.getElementById('meth-cohorts-body');
  if (cohortsBody) {
    cohortsBody.innerHTML = cohorts
      .map(
        (c) => `
        <tr>
          <td><strong>${esc(c.label)}</strong></td>
          <td class="num">${esc(c.minHours)}</td>
          <td class="num">${esc(c.maxHours)}</td>
          <td class="num">${esc(c.midpointHours)}</td>
        </tr>`
      )
      .join('');
  }

  const hlDef = document.getElementById('meth-halflife-def');
  if (hlDef) hlDef.textContent = meth.halfLifeDefinition || STATIC_METHODOLOGY.halfLifeDefinition;

  const minDex = document.getElementById('meth-min-dex');
  if (minDex) minDex.textContent = String(t.minDexSample ?? 30);

  const pagesEl = document.getElementById('meth-pages');
  const perCohortEl = document.getElementById('meth-pools-per-cohort');
  const perPage = s.perPage ?? 20;
  const pages = s.pagesPerCohort ?? 3;
  if (pagesEl) pagesEl.textContent = String(pages);
  if (perCohortEl) perCohortEl.textContent = String(pages * perPage);

  const ohlcvEl = document.getElementById('meth-ohlcv-count');
  if (ohlcvEl) ohlcvEl.textContent = String(s.enrichDepartedOhlcvCount ?? 6);

  const solSampleEl = document.getElementById('meth-sol-sample');
  if (solSampleEl) solSampleEl.textContent = String(s.solanaSamplePerCohort ?? 1);

  const limList = document.getElementById('meth-limitations-list');
  if (limList) {
    limList.innerHTML = limitations.map((item) => `<li>${esc(item)}</li>`).join('');
  }
}

async function init() {
  renderMethodology(STATIC_METHODOLOGY, 'LOCAL CONFIG');
  try {
    const apiBase = resolveApiBase();
    const res = await fetch(`${apiBase}/report`, { cache: 'no-store' });
    if (!res.ok) return;
    const report = await res.json();
    if (report?.methodology) {
      renderMethodology(report.methodology, `LIVE · ${report.date || 'REPORT'}`);
    }
  } catch {
    // Keep static mirrored config definitions if Worker is unreachable.
  }
}

init();
