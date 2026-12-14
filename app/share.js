const CARD_W = 1080;
const CARD_H = 1350;

function loadSameOriginImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapLines(ctx, text, maxWidth, maxLines = 3) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = word;
      if (lines.length === maxLines) {
        lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S+$/, '') + '…';
        return lines;
      }
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function drawFallbackMark(ctx, x, y, size) {
  const grad = ctx.createLinearGradient(x, y, x + size, y + size);
  grad.addColorStop(0, '#F0962F');
  grad.addColorStop(0.5, '#D05A92');
  grad.addColorStop(1, '#8B3A66');
  ctx.save();
  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(4, size * 0.14);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + size * 0.1, y + size * 0.2);
  ctx.lineTo(x + size * 0.35, y + size * 0.2);
  ctx.lineTo(x + size * 0.35, y + size * 0.45);
  ctx.lineTo(x + size * 0.62, y + size * 0.45);
  ctx.lineTo(x + size * 0.62, y + size * 0.72);
  ctx.lineTo(x + size * 0.9, y + size * 0.72);
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x + size * 0.48, y + size * 0.45, size * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#D05A92';
  ctx.beginPath();
  ctx.arc(x + size * 0.48, y + size * 0.45, size * 0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawStepCurve(ctx, cohorts, halfLife, box) {
  const valid = (cohorts || []).filter((c) => c && c.total > 0 && typeof c.survivalPct === 'number');
  if (valid.length === 0) {
    ctx.fillStyle = '#9C95B3';
    ctx.font = '24px "Instrument Sans", sans-serif';
    ctx.fillText('No cohort survival data', box.x + 24, box.y + box.h / 2);
    return;
  }

  const padL = 62;
  const padR = 26;
  const padT = 30;
  const padB = 56;
  const plotX = box.x + padL;
  const plotY = box.y + padT;
  const plotW = box.w - padL - padR;
  const plotH = box.h - padT - padB;

  const maxY = Math.max(20, Math.ceil(Math.max(...valid.map((c) => c.survivalPct)) / 10) * 10);
  const stepW = plotW / valid.length;
  const yFor = (pct) => plotY + plotH - (Math.min(maxY, Math.max(0, pct)) / maxY) * plotH;

  // Grid lines
  ctx.strokeStyle = 'rgba(236, 234, 243, 0.08)';
  ctx.lineWidth = 1;
  ctx.font = '18px "Instrument Sans", sans-serif';
  ctx.fillStyle = '#9C95B3';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i += 1) {
    const val = (maxY * i) / 4;
    const y = yFor(val);
    ctx.beginPath();
    ctx.moveTo(plotX, y);
    ctx.lineTo(plotX + plotW, y);
    ctx.stroke();
    ctx.fillText(`${Math.round(val)}%`, plotX - 12, y + 6);
  }

  // Half-life target dashed line
  if (halfLife?.targetSurvival != null && halfLife.targetSurvival > 0) {
    const targetPct = halfLife.targetSurvival * 100;
    const ty = yFor(targetPct);
    ctx.save();
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = 'rgba(236, 234, 243, 0.42)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(plotX, ty);
    ctx.lineTo(plotX + plotW, ty);
    ctx.stroke();
    ctx.restore();
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(236, 234, 243, 0.72)';
    ctx.font = '16px "Instrument Sans", sans-serif';
    ctx.fillText(`50% of baseline (${targetPct.toFixed(1)}%)`, plotX + plotW, ty - 10);
  }

  // Build step coordinates
  const pts = [];
  for (let i = 0; i < valid.length; i += 1) {
    const x0 = plotX + i * stepW;
    const x1 = x0 + stepW;
    const y = yFor(valid[i].survivalPct);
    pts.push({ x0, x1, y, c: valid[i] });
  }

  // Fill under curve
  const areaGrad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
  areaGrad.addColorStop(0, 'rgba(240, 150, 47, 0.24)');
  areaGrad.addColorStop(0.55, 'rgba(208, 90, 146, 0.14)');
  areaGrad.addColorStop(1, 'rgba(139, 58, 102, 0.02)');
  ctx.fillStyle = areaGrad;
  ctx.beginPath();
  ctx.moveTo(pts[0].x0, plotY + plotH);
  for (const p of pts) {
    ctx.lineTo(p.x0, p.y);
    ctx.lineTo(p.x1, p.y);
  }
  ctx.lineTo(pts[pts.length - 1].x1, plotY + plotH);
  ctx.closePath();
  ctx.fill();

  // Stroke step curve
  const strokeGrad = ctx.createLinearGradient(plotX, plotY, plotX + plotW, plotY + plotH);
  strokeGrad.addColorStop(0, '#F0962F');
  strokeGrad.addColorStop(0.52, '#D05A92');
  strokeGrad.addColorStop(1, '#8B3A66');
  ctx.strokeStyle = strokeGrad;
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0].x0, pts[0].y);
  for (const p of pts) {
    ctx.lineTo(p.x0, p.y);
    ctx.lineTo(p.x1, p.y);
  }
  ctx.stroke();

  // Half-life marker dot
  if (halfLife?.status === 'crossed' && Array.isArray(halfLife.crossedBetween)) {
    const [aId, bId] = halfLife.crossedBetween;
    const idxA = valid.findIndex((c) => c.id === aId);
    const idxB = valid.findIndex((c) => c.id === bId);
    if (idxA >= 0 && idxB >= 0) {
      const mA = valid[idxA].midpointHours;
      const mB = valid[idxB].midpointHours;
      const frac = mB > mA ? (halfLife.hours - mA) / (mB - mA) : 0;
      const xA = plotX + (idxA + 0.5) * stepW;
      const xB = plotX + (idxB + 0.5) * stepW;
      const dotX = xA + frac * (xB - xA);
      const dotY = yFor(halfLife.targetSurvival * 100);

      ctx.fillStyle = 'rgba(208, 90, 146, 0.25)';
      ctx.beginPath();
      ctx.arc(dotX, dotY, 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(dotX, dotY, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#D05A92';
      ctx.beginPath();
      ctx.arc(dotX, dotY, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // X labels (show alternating labels on tight widths so never colliding)
  ctx.textAlign = 'center';
  ctx.fillStyle = '#B9B2CC';
  ctx.font = '17px "Instrument Sans", sans-serif';
  for (let i = 0; i < pts.length; i += 1) {
    if (pts.length > 7 && i % 2 === 1 && i !== pts.length - 1) continue;
    ctx.fillText(pts[i].c.label, (pts[i].x0 + pts[i].x1) / 2, plotY + plotH + 30);
  }
}

export async function renderShareCard(canvas, report) {
  const ctx = canvas.getContext('2d');
  canvas.width = CARD_W;
  canvas.height = CARD_H;

  // Background
  ctx.fillStyle = '#1E1830';
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  const glowTop = ctx.createRadialGradient(180, 80, 20, 180, 80, 560);
  glowTop.addColorStop(0, 'rgba(240, 150, 47, 0.14)');
  glowTop.addColorStop(1, 'rgba(30, 24, 48, 0)');
  ctx.fillStyle = glowTop;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  const glowBot = ctx.createRadialGradient(920, 1180, 40, 920, 1180, 620);
  glowBot.addColorStop(0, 'rgba(139, 58, 102, 0.16)');
  glowBot.addColorStop(1, 'rgba(30, 24, 48, 0)');
  ctx.fillStyle = glowBot;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  const padX = 72;

  // Top hairline bar
  ctx.fillStyle = '#B9B2CC';
  ctx.font = '20px "Instrument Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`Edition of ${report.date || 'today'}`, padX, 74);
  ctx.textAlign = 'right';
  ctx.fillText('Solana token survival report', CARD_W - padX, 74);

  ctx.strokeStyle = 'rgba(236, 234, 243, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, 94);
  ctx.lineTo(CARD_W - padX, 94);
  ctx.stroke();

  // Brand mark (same-origin asset so canvas is never tainted)
  const mark = await loadSameOriginImage('assets/lifespan-mark.png');
  if (mark) {
    ctx.drawImage(mark, padX, 118, 60, 60);
  } else {
    drawFallbackMark(ctx, padX, 118, 60);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ECEAF3';
  ctx.font = '600 42px "Bricolage Grotesque", sans-serif';
  ctx.fillText('Lifespan', padX + 76, 158);
  ctx.fillStyle = '#B9B2CC';
  ctx.font = '22px "Bricolage Grotesque", sans-serif';
  ctx.fillText('How long does a Solana token live?', padX + 76, 188);

  // Double rule
  ctx.strokeStyle = 'rgba(236, 234, 243, 0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, 212);
  ctx.lineTo(CARD_W - padX, 212);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(236, 234, 243, 0.12)';
  ctx.beginPath();
  ctx.moveTo(padX, 219);
  ctx.lineTo(CARD_W - padX, 219);
  ctx.stroke();

  // Headline
  ctx.fillStyle = '#ECEAF3';
  ctx.font = '500 54px "Bricolage Grotesque", sans-serif';
  const headline = report.summary?.headline || 'Daily Solana token survival report.';
  const lines = wrapLines(ctx, headline, CARD_W - padX * 2, 3);
  let y = 294;
  for (const line of lines) {
    ctx.fillText(line, padX, y);
    y += 64;
  }

  // Hero stat pills
  y += 22;
  const kpiBoxH = 128;
  ctx.fillStyle = '#2A2240';
  ctx.fillRect(padX, y, CARD_W - padX * 2, kpiBoxH);
  ctx.strokeStyle = 'rgba(236, 234, 243, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(padX, y, CARD_W - padX * 2, kpiBoxH);

  const halfLifeText = report.halfLife?.display || 'no data';
  const overallText =
    report.summary?.overallSurvivalPct != null ? `${report.summary.overallSurvivalPct}%` : 'no data';
  const sampleText =
    report.summary?.totalTokens != null ? report.summary.totalTokens.toLocaleString('en-US') : '—';

  const cols = [
    { label: 'Half-life', value: halfLifeText, accent: true },
    { label: 'Overall still trading', value: overallText, accent: false },
    { label: 'Tokens sampled', value: sampleText, accent: false },
  ];
  const colW = (CARD_W - padX * 2) / 3;
  cols.forEach((col, i) => {
    const cx = padX + i * colW + 26;
    if (i > 0) {
      ctx.strokeStyle = 'rgba(236, 234, 243, 0.12)';
      ctx.beginPath();
      ctx.moveTo(padX + i * colW, y + 18);
      ctx.lineTo(padX + i * colW, y + kpiBoxH - 18);
      ctx.stroke();
    }
    ctx.fillStyle = '#B9B2CC';
    ctx.font = '18px "Instrument Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(col.label, cx, y + 40);

    if (col.accent) {
      const g = ctx.createLinearGradient(cx, y, cx + 220, y);
      g.addColorStop(0, '#F0962F');
      g.addColorStop(0.55, '#D05A92');
      g.addColorStop(1, '#8B3A66');
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = '#ECEAF3';
    }
    ctx.font = '600 40px "Bricolage Grotesque", sans-serif';
    ctx.fillText(col.value, cx, y + 96);
  });

  // Survival curve box
  y += kpiBoxH + 30;
  const chartBox = { x: padX, y, w: CARD_W - padX * 2, h: 350 };
  ctx.fillStyle = '#2A2240';
  ctx.fillRect(chartBox.x, chartBox.y, chartBox.w, chartBox.h);
  ctx.strokeStyle = 'rgba(236, 234, 243, 0.12)';
  ctx.strokeRect(chartBox.x, chartBox.y, chartBox.w, chartBox.h);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#B9B2CC';
  ctx.font = '18px "Instrument Sans", sans-serif';
  ctx.fillText('Share still trading, 1 hour to 30 days', chartBox.x + 22, chartBox.y + 30);
  drawStepCurve(ctx, report.cohorts, report.halfLife, {
    x: chartBox.x,
    y: chartBox.y + 24,
    w: chartBox.w,
    h: chartBox.h - 24,
  });

  // Bottom 2-col summary: Launchpads + Authority
  y += chartBox.h + 34;
  const halfW = (CARD_W - padX * 2 - 28) / 2;

  // Left: top launchpads
  ctx.fillStyle = '#F0962F';
  ctx.font = '18px "Instrument Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Launchpads', padX, y);
  ctx.strokeStyle = 'rgba(236, 234, 243, 0.14)';
  ctx.beginPath();
  ctx.moveTo(padX, y + 12);
  ctx.lineTo(padX + halfW, y + 12);
  ctx.stroke();

  const dexRows = (report.dexTable || []).slice(0, 4);
  if (dexRows.length === 0) {
    ctx.fillStyle = '#9C95B3';
    ctx.font = '20px "Instrument Sans", sans-serif';
    ctx.fillText('No launchpad data', padX, y + 54);
  } else {
    dexRows.forEach((d, idx) => {
      const ry = y + 48 + idx * 42;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ECEAF3';
      ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const label = d.smallSample ? `${d.dexName} *` : d.dexName;
      ctx.fillText(label.slice(0, 18), padX, ry);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#F0962F';
      ctx.font = '20px "Instrument Sans", sans-serif';
      const val = d.smallSample
        ? `n=${d.total}`
        : `${d.overallSurvivalPct ?? '—'}% · ${d.halfLife?.display || '—'}`;
      ctx.fillText(val, padX + halfW, ry);
    });
  }

  // Right: Authority comparison
  const rx = padX + halfW + 28;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F0962F';
  ctx.font = '18px "Instrument Sans", sans-serif';
  ctx.fillText('MINT AUTHORITY (ON-CHAIN)', rx, y);
  ctx.strokeStyle = 'rgba(236, 234, 243, 0.14)';
  ctx.beginPath();
  ctx.moveTo(rx, y + 12);
  ctx.lineTo(rx + halfW, y + 12);
  ctx.stroke();

  const auth = report.authority;
  if (!auth || auth.resolvedCount === 0) {
    ctx.fillStyle = '#9C95B3';
    ctx.font = '20px "Instrument Sans", sans-serif';
    ctx.fillText('No on-chain sample', rx, y + 54);
  } else {
    const revPct = auth.revoked?.survivalPct ?? 0;
    const actPct = auth.active?.survivalPct ?? 0;
    const barMax = Math.max(20, revPct, actPct);

    ctx.fillStyle = '#ECEAF3';
    ctx.font = '20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(`Revoked (n=${auth.revoked?.total ?? 0})`, rx, y + 48);
    ctx.textAlign = 'right';
    ctx.font = '20px "Instrument Sans", sans-serif';
    ctx.fillText(auth.revoked?.survivalPct != null ? `${revPct}%` : 'no data', rx + halfW, y + 48);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(rx, y + 58, halfW, 20);
    const revGrad = ctx.createLinearGradient(rx, 0, rx + halfW, 0);
    revGrad.addColorStop(0, '#F0962F');
    revGrad.addColorStop(1, '#D05A92');
    ctx.fillStyle = revGrad;
    ctx.fillRect(rx, y + 58, (revPct / barMax) * halfW, 20);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ECEAF3';
    ctx.font = '20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(`Still active (n=${auth.active?.total ?? 0})`, rx, y + 116);
    ctx.textAlign = 'right';
    ctx.font = '20px "Instrument Sans", sans-serif';
    ctx.fillText(auth.active?.survivalPct != null ? `${actPct}%` : 'no data', rx + halfW, y + 116);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(rx, y + 126, halfW, 20);
    ctx.fillStyle = '#8B3A66';
    ctx.fillRect(rx, y + 126, (actPct / barMax) * halfW, 20);
  }

  // Footer attribution (mandatory per SPEC.md)
  ctx.strokeStyle = 'rgba(236, 234, 243, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, CARD_H - 112);
  ctx.lineTo(CARD_W - padX, CARD_H - 112);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#F0962F';
  ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Data provided by CoinGecko', padX, CARD_H - 68);
  ctx.fillStyle = '#9C95B3';
  ctx.font = '18px "Instrument Sans", sans-serif';
  ctx.fillText('https://www.coingecko.com · Snapshot sample', padX, CARD_H - 38);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ECEAF3';
  ctx.font = '19px "Instrument Sans", sans-serif';
  ctx.fillText('lifespan-solana.pages.dev', CARD_W - padX, CARD_H - 54);
}
