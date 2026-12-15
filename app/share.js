// Share card drawn on canvas in the browser. Portrait 1080x1350 or landscape 1200x675 (X/Twitter).
const COL = { bg: '#090B10', s1: '#11151E', s2: '#181E2B', line: '#232B3B', t1: '#F3F6FA', t2: '#A2B0C4', t3: '#6E7D96', mint: '#14F195', purple: '#9945FF', cg: '#8DC63F', fading: '#F5B73B', dead: '#4C576D' };
const DISPLAY = '"Schibsted Grotesk", "IBM Plex Sans", sans-serif';
const TEXT = '"IBM Plex Sans", sans-serif';
const MONO = '"JetBrains Mono", monospace';

function loadImage(src) {
  return new Promise((resolve) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => resolve(null); i.src = src; });
}
function wrap(ctx, text, maxW, maxLines) {
  const words = String(text || '').split(/\s+/); const lines = []; let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width <= maxW) line = t; else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] += '…'; }
  return lines;
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

function drawCurve(ctx, cohorts, hl, x, y, w, h) {
  rr(ctx, x, y, w, h, 18); ctx.fillStyle = COL.s1; ctx.fill(); ctx.strokeStyle = COL.line; ctx.lineWidth = 2; ctx.stroke();
  const pl = x + 56, pr = x + w - 24, pt = y + 52, pb = y + h - 50;
  ctx.fillStyle = COL.t2; ctx.font = `500 22px ${TEXT}`; ctx.textAlign = 'left';
  ctx.fillText('Still trading, by age', x + 24, y + 34);
  if (!cohorts.length) return;
  const peak = Math.max(20, ...cohorts.map((c) => c.survivalPct || 0));
  const maxY = Math.ceil(peak / 10) * 10;
  const yFor = (p) => pb - (Math.min(maxY, Math.max(0, p)) / maxY) * (pb - pt);
  const step = (pr - pl) / cohorts.length;
  ctx.strokeStyle = COL.line; ctx.lineWidth = 1.5; ctx.font = `500 16px ${MONO}`; ctx.fillStyle = COL.t3; ctx.textAlign = 'right';
  for (let i = 0; i <= 2; i += 1) { const v = (maxY * i) / 2, yy = yFor(v); ctx.beginPath(); ctx.moveTo(pl, yy); ctx.lineTo(pr, yy); ctx.stroke(); ctx.fillText(`${Math.round(v)}%`, pl - 10, yy + 6); }
  const g = ctx.createLinearGradient(pl, 0, pr, 0); g.addColorStop(0, COL.mint); g.addColorStop(1, COL.purple);
  ctx.beginPath();
  cohorts.forEach((c, i) => { const x0 = pl + i * step, yy = yFor(c.survivalPct || 0); if (i) ctx.lineTo(x0, yy); else ctx.moveTo(x0, yy); ctx.lineTo(x0 + step, yy); });
  ctx.strokeStyle = g; ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillStyle = COL.t2; ctx.font = `500 16px ${MONO}`;
  cohorts.forEach((c, i) => { if (i % 2 === 0 || i === cohorts.length - 1) ctx.fillText(c.label, pl + i * step + step / 2, pb + 30); });
  if (hl?.targetSurvival > 0) {
    const ty = yFor(hl.targetSurvival * 100);
    ctx.setLineDash([8, 8]); ctx.strokeStyle = COL.t3; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(pl, ty); ctx.lineTo(pr, ty); ctx.stroke(); ctx.setLineDash([]);
  }
}

export async function renderShareCard(canvas, report, size = 'portrait') {
  const land = size === 'landscape';
  const W = land ? 1200 : 1080, H = land ? 675 : 1350;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  try { await document.fonts?.ready; } catch {}
  const cohorts = (report.cohorts || []).filter((c) => c && c.total > 0);
  const hl = report.halfLife || {};
  const s = report.summary || {};
  const P = land ? 52 : 64;

  ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, W * 0.7);
  glow.addColorStop(0, 'rgba(153,69,255,0.18)'); glow.addColorStop(1, 'rgba(153,69,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  const stripe = ctx.createLinearGradient(0, 0, W, 0); stripe.addColorStop(0, COL.purple); stripe.addColorStop(1, COL.mint);
  ctx.fillStyle = stripe; ctx.fillRect(0, 0, W, 6);

  const mark = await loadImage('assets/lifespan-mark.png');
  if (mark) ctx.drawImage(mark, P, P - 8, 52, 52);
  ctx.fillStyle = COL.t1; ctx.font = `800 36px ${DISPLAY}`; ctx.textAlign = 'left';
  ctx.fillText('Lifespan', P + 66, P + 30);
  ctx.fillStyle = COL.t3; ctx.font = `500 20px ${MONO}`; ctx.textAlign = 'right';
  ctx.fillText(`${report.date || ''} · ${(report.generatedAt || '').slice(11, 16)} UTC`, W - P, P + 26);

  const head = hl.status === 'crossed' ? `Half of today's new Solana tokens stop trading within ${hl.display}.` : 'How long does a new Solana token live?';
  ctx.textAlign = 'left'; ctx.fillStyle = COL.t1; ctx.font = `800 ${land ? 50 : 66}px ${DISPLAY}`;
  const lines = wrap(ctx, head, land ? W * 0.56 : W - P * 2, 3);
  let y = land ? P + 110 : P + 140;
  lines.forEach((l) => { ctx.fillText(l, P, y); y += land ? 58 : 76; });

  const a = report.authority || {}; const rv = a.revoked?.total || 0, ac = a.active?.total || 0;
  const stats = [
    ['Half-life', hl.display || '—', COL.mint],
    ['Still trading', s.overallSurvivalPct != null ? `${s.overallSurvivalPct.toFixed(1)}%` : '—', COL.t1],
    report.holders?.barelyBought ? ['Barely bought', `${Math.round(report.holders.barelyBought.sharePct)}%`, COL.t1] : ['Mint revoked', rv + ac ? `${Math.round((rv / (rv + ac)) * 100)}%` : '—', COL.t1],
    ['Tokens', s.totalTokens != null ? s.totalTokens.toLocaleString('en-US') : '—', COL.t1],
  ];
  if (land) {
    const sx = W * 0.62, sw = W - sx - P;
    stats.forEach(([k, v, c], i) => {
      const yy = P + 70 + i * 104;
      rr(ctx, sx, yy, sw, 90, 14); ctx.fillStyle = COL.s1; ctx.fill(); ctx.strokeStyle = COL.line; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = COL.t3; ctx.font = `500 19px ${TEXT}`; ctx.fillText(k, sx + 20, yy + 32);
      ctx.fillStyle = c; ctx.font = `600 34px ${MONO}`; ctx.fillText(v, sx + 20, yy + 72);
    });
    drawCurve(ctx, cohorts, hl, P, y + 10, W * 0.56, H - (y + 10) - 82);
  } else {
    const gw = (W - P * 2 - 36) / 4;
    stats.forEach(([k, v, c], i) => {
      const xx = P + i * (gw + 12), yy = y + 10;
      rr(ctx, xx, yy, gw, 120, 16); ctx.fillStyle = COL.s1; ctx.fill(); ctx.strokeStyle = COL.line; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = COL.t3; ctx.font = `500 20px ${TEXT}`; ctx.fillText(k, xx + 18, yy + 38);
      ctx.fillStyle = c; ctx.font = `600 ${v.length > 8 ? 28 : 36}px ${MONO}`; ctx.fillText(v, xx + 18, yy + 92);
    });
    const cy = y + 160;
    drawCurve(ctx, cohorts, hl, P, cy, W - P * 2, 420);
    const dex = (report.dexTable || []).filter((d) => !d.smallSample).slice(0, 3);
    let ty = cy + 470;
    ctx.fillStyle = COL.t2; ctx.font = `500 22px ${TEXT}`; ctx.fillText('Launchpads', P, ty); ty += 18;
    dex.forEach((d) => {
      ty += 50;
      ctx.fillStyle = COL.t1; ctx.font = `600 26px ${TEXT}`; ctx.textAlign = 'left'; ctx.fillText(d.dexName, P, ty);
      ctx.fillStyle = COL.mint; ctx.font = `600 26px ${MONO}`; ctx.textAlign = 'right';
      ctx.fillText(`${(d.overallSurvivalPct ?? 0).toFixed(1)}% trading · ${d.halfLife?.hours != null ? `${d.halfLife.hours.toFixed(1)}h half-life` : 'n/a'}`, W - P, ty);
      ctx.textAlign = 'left';
    });
  }

  ctx.fillStyle = COL.line; ctx.fillRect(P, H - (land ? 62 : 84), W - P * 2, 2);
  ctx.font = `500 ${land ? 19 : 22}px ${TEXT}`; ctx.textAlign = 'left';
  ctx.fillStyle = COL.t3; ctx.fillText('Data provided by ', P, H - (land ? 28 : 40));
  const w0 = ctx.measureText('Data provided by ').width;
  ctx.fillStyle = COL.cg; ctx.font = `600 ${land ? 19 : 22}px ${TEXT}`; ctx.fillText('CoinGecko', P + w0, H - (land ? 28 : 40));
  ctx.fillStyle = COL.t2; ctx.font = `500 ${land ? 19 : 22}px ${MONO}`; ctx.textAlign = 'right';
  ctx.fillText('lifespan-solana.pages.dev', W - P, H - (land ? 28 : 40));
}
