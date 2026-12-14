import { COHORTS, DEX_LABELS, LIMITATIONS, SAMPLING, THRESHOLDS } from './config.js';

export function toNumber(value) {
  if (value === null || value === undefined || value === '') return 0;
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

export function toNullableNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function round(value, decimals = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function median(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  const mid = Math.floor(nums.length / 2);
  if (nums.length % 2 === 1) return nums[mid];
  return (nums[mid - 1] + nums[mid]) / 2;
}

export function stripNetworkPrefix(id) {
  if (!id || typeof id !== 'string') return '';
  return id.replace(/^solana_/, '').trim();
}

export function prettifyDexId(dexId) {
  if (!dexId) return 'Unknown';
  if (DEX_LABELS[dexId]) return DEX_LABELS[dexId];
  return String(dexId)
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => {
      if (['clmm', 'dlmm', 'amm', 'cp', 'v2', 'v3', 'v4', 'dex', 'dbc'].includes(part.toLowerCase())) {
        return part.toUpperCase();
      }
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

export function formatDuration(hours) {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return 'no data';
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return `${mins} min`;
  }
  if (hours < 48) {
    return `${round(hours, 1)} hours`;
  }
  return `${round(hours / 24, 1)} days`;
}

/**
 * Classifies a deduplicated token pool as 'alive', 'fading', or 'dead' from its last-6-hour activity.
 * - Alive: txns6h >= alive.txns6hMin AND volume6h >= alive.volume6hMin
 * - Dead: txns6h <= dead.txns6hMaxInclusive OR volume6h < dead.volume6hMaxExclusive
 * - Fading: everything else
 */
export function classifyToken(token, thresholds = THRESHOLDS) {
  const volume6h = toNumber(token?.volume6h);
  const txns6h = toNumber(token?.txns6h);
  if (txns6h >= thresholds.alive.txns6hMin && volume6h >= thresholds.alive.volume6hMin) return 'alive';
  if (txns6h <= thresholds.dead.txns6hMaxInclusive || volume6h < thresholds.dead.volume6hMaxExclusive) return 'dead';
  return 'fading';
}

/** 95% Wilson score interval for a proportion, returned in percent. */
export function wilson(k, n) {
  if (!n) return null;
  const z = 1.96, p = k / n, z2 = z * z;
  const den = 1 + z2 / n;
  const c = (p + z2 / (2 * n)) / den;
  const h = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den;
  return [round(Math.max(0, c - h) * 100, 1), round(Math.min(1, c + h) * 100, 1)];
}

function splitPoolName(poolName) {
  if (!poolName || typeof poolName !== 'string') return { symbol: '', name: '' };
  const basePart = poolName.split('/')[0].trim();
  return { symbol: basePart, name: basePart };
}

/**
 * Parses a CoinGecko /onchain/pools/megafilter JSON response for one age cohort.
 */
export function parseMegafilterPayload(payload, cohort, fetchedAtMs = Date.now(), thresholds = THRESHOLDS) {
  const data = Array.isArray(payload?.data) ? payload.data : [];
  const included = Array.isArray(payload?.included) ? payload.included : [];

  const tokensById = new Map();
  const dexById = new Map();

  for (const item of included) {
    if (!item?.id) continue;
    if (item.type === 'token') {
      tokensById.set(item.id, item.attributes || {});
    } else if (item.type === 'dex') {
      dexById.set(item.id, item.attributes || {});
    }
  }

  const parsed = [];

  for (const pool of data) {
    const attr = pool?.attributes || {};
    const rel = pool?.relationships || {};
    const baseTokenId = rel?.base_token?.data?.id || '';
    const tokenAttr = tokensById.get(baseTokenId) || {};
    const rawDexId = rel?.dex?.data?.id || 'unknown';
    const dexAttr = dexById.get(rawDexId) || {};

    const poolAddress = attr.address || stripNetworkPrefix(pool?.id);
    const mint = tokenAttr.address || stripNetworkPrefix(baseTokenId);
    if (!mint || !poolAddress) continue;

    const fallback = splitPoolName(attr.name);
    const symbol = (tokenAttr.symbol || fallback.symbol || mint.slice(0, 6)).trim();
    const name = (tokenAttr.name || fallback.name || symbol).trim();

    const createdMs = attr.pool_created_at ? Date.parse(attr.pool_created_at) : NaN;
    const ageHours = Number.isFinite(createdMs)
      ? Math.max(0, (fetchedAtMs - createdMs) / 3600000)
      : null;

    const buys24h = toNullableNumber(attr.transactions?.h24?.buys);
    const sells24h = toNullableNumber(attr.transactions?.h24?.sells);
    const buyers24h = toNullableNumber(attr.transactions?.h24?.buyers);
    const sellers24h = toNullableNumber(attr.transactions?.h24?.sellers);
    const txns24h = buys24h + sells24h;
    const liquidityUsd = toNullableNumber(attr.reserve_in_usd);
    const volume24h = toNullableNumber(attr.volume_usd?.h24);
    const buys6h = toNullableNumber(attr.transactions?.h6?.buys);
    const sells6h = toNullableNumber(attr.transactions?.h6?.sells);
    const volume6hRaw = toNullableNumber(attr.volume_usd?.h6);

    // A missing measurement cannot establish a token status. Preserve genuine zeros.
    if ([buys24h, sells24h, buys6h, sells6h, volume6hRaw, liquidityUsd, volume24h, ageHours].some(value => value === null)) continue;

    const record = {
      poolAddress,
      mint,
      name,
      symbol,
      pairName: attr.name || `${symbol} / ?`,
      imageUrl: tokenAttr.image_url && tokenAttr.image_url !== 'missing.png' ? tokenAttr.image_url : null,
      coingeckoCoinId: tokenAttr.coingecko_coin_id || null,
      dexId: rawDexId,
      dexName: dexAttr.name || prettifyDexId(rawDexId),
      poolCreatedAt: attr.pool_created_at || null,
      ageHours: round(ageHours, 2),
      liquidityUsd: round(liquidityUsd, 2),
      volume24h: round(volume24h, 2),
      volume6h: round(volume6hRaw, 2),
      txns6h: buys6h + sells6h,
      volume1h: round(toNullableNumber(attr.volume_usd?.h1), 2),
      txns24h,
      buys24h,
      sells24h,
      buyers24h,
      sellers24h,
      priceUsd: toNullableNumber(attr.base_token_price_usd),
      fdvUsd: toNullableNumber(attr.fdv_usd),
      marketCapUsd: toNullableNumber(attr.market_cap_usd),
      priceChange24h: toNullableNumber(attr.price_change_percentage?.h24),
      cohortId: cohort.id,
      cohortLabel: cohort.label,
      cohortMinHours: cohort.minHours,
      cohortMaxHours: cohort.maxHours,
      cohortMidpointHours: cohort.midpointHours,
      url: `https://www.geckoterminal.com/solana/pools/${poolAddress}`,
    };

    record.status = classifyToken(record, thresholds);
    parsed.push(record);
  }

  return parsed;
}

/**
 * Deduplicates pools by base token mint, keeping the highest-liquidity pool.
 * Tie-breakers: volume24h descending, then txns24h descending.
 */
export function dedupeByBaseToken(pools) {
  const best = new Map();

  for (const pool of pools) {
    if (!pool?.mint) continue;
    const prev = best.get(pool.mint);
    if (!prev) {
      best.set(pool.mint, pool);
      continue;
    }
    const replace =
      pool.liquidityUsd > prev.liquidityUsd ||
      (pool.liquidityUsd === prev.liquidityUsd && pool.volume24h > prev.volume24h) ||
      (pool.liquidityUsd === prev.liquidityUsd &&
        pool.volume24h === prev.volume24h &&
        pool.txns24h > prev.txns24h);
    if (replace) {
      best.set(pool.mint, pool);
    }
  }

  return Array.from(best.values());
}

export function computeCohortStats(tokens, cohort) {
  let alive = 0;
  let fading = 0;
  let dead = 0;
  let totalVolume24h = 0;
  let totalLiquidityUsd = 0;

  const ages = [];
  const liquidities = [];
  const volumes = [];

  for (const t of tokens) {
    if (t.status === 'alive') alive += 1;
    else if (t.status === 'fading') fading += 1;
    else dead += 1;

    totalVolume24h += toNumber(t.volume24h);
    totalLiquidityUsd += toNumber(t.liquidityUsd);
    if (typeof t.ageHours === 'number' && Number.isFinite(t.ageHours)) ages.push(t.ageHours);
    liquidities.push(toNumber(t.liquidityUsd));
    volumes.push(toNumber(t.volume24h));
  }

  const total = alive + fading + dead;
  const survival = total > 0 ? alive / total : null;

  return {
    id: cohort.id,
    label: cohort.label,
    minHours: cohort.minHours,
    maxHours: cohort.maxHours,
    midpointHours: cohort.midpointHours,
    total,
    alive,
    fading,
    dead,
    survival: survival !== null ? round(survival, 4) : null,
    survivalPct: survival !== null ? round(survival * 100, 1) : null,
    survivalCi95: wilson(alive, total),
    fadingPct: total > 0 ? round((fading / total) * 100, 1) : null,
    deadPct: total > 0 ? round((dead / total) * 100, 1) : null,
    medianAgeHours: round(median(ages), 1),
    medianLiquidityUsd: round(median(liquidities), 2),
    medianVolume24h: round(median(volumes), 2),
    totalLiquidityUsd: round(totalLiquidityUsd, 2),
    totalVolume24h: round(totalVolume24h, 2),
  };
}

/**
 * Computes half-life (hours) as the age when the survival curve drops to 50% of
 * the first valid cohort's survival rate, using linear interpolation between cohort midpoints.
 * Returns "> {last age}" if the curve never reaches 50% of baseline.
 */
export function computeHalfLife(cohortStats) {
  const valid = (cohortStats || []).filter((c) => c && c.total > 0 && c.survival !== null);

  if (valid[0]?.id !== COHORTS[0].id) {
    return {
      hours: null,
      display: 'no data',
      status: 'no_data',
      baselineCohortId: null,
      baselineSurvival: null,
      targetSurvival: null,
      crossedBetween: null,
    };
  }

  const baseline = valid[0];
  if (baseline.survival <= 0) {
    return {
      hours: null,
      display: 'no data',
      status: 'zero_baseline',
      baselineCohortId: baseline.id,
      baselineSurvival: 0,
      targetSurvival: 0,
      crossedBetween: null,
    };
  }

  const target = baseline.survival * 0.5;

  for (let i = 1; i < valid.length; i += 1) {
    const prev = valid[i - 1];
    const curr = valid[i];

    if (prev.survival > target && curr.survival <= target) {
      const denom = prev.survival - curr.survival;
      const ratio = denom > 0 ? (prev.survival - target) / denom : 0;
      const hours = prev.midpointHours + ratio * (curr.midpointHours - prev.midpointHours);
      const rounded = round(hours, 2);

      return {
        hours: rounded,
        display: formatDuration(rounded),
        status: 'crossed',
        baselineCohortId: baseline.id,
        baselineSurvival: round(baseline.survival, 4),
        targetSurvival: round(target, 4),
        crossedBetween: [prev.id, curr.id],
      };
    }
  }

  return {
    hours: null,
    display: valid.at(-1).id === COHORTS.at(-1).id ? `> ${COHORTS.at(-1).label}` : 'no data',
    status: valid.at(-1).id === COHORTS.at(-1).id ? 'above_half' : 'incomplete_window',
    baselineCohortId: baseline.id,
    baselineSurvival: round(baseline.survival, 4),
    targetSurvival: round(target, 4),
    crossedBetween: null,
  };
}

/**
 * Builds the Launchpad / DEX life table.
 * Only DEXs with >= minSample tokens are flagged as statistically sufficient;
 * smaller ones are retained and marked smallSample: true.
 */
export function computeDexLifeTable(allTokens, cohorts = COHORTS, minSample = THRESHOLDS.minDexSample) {
  const byDex = new Map();

  for (const token of allTokens) {
    const key = token.dexId || 'unknown';
    if (!byDex.has(key)) {
      byDex.set(key, {
        dexId: key,
        dexName: token.dexName || prettifyDexId(key),
        tokens: [],
      });
    }
    byDex.get(key).tokens.push(token);
  }

  const rows = [];

  for (const entry of byDex.values()) {
    const tokens = entry.tokens;
    let alive = 0;
    let fading = 0;
    let dead = 0;
    let totalLiquidityUsd = 0;
    let totalVolume24h = 0;

    const cohortBuckets = new Map();
    for (const c of cohorts) cohortBuckets.set(c.id, []);

    for (const t of tokens) {
      if (t.status === 'alive') alive += 1;
      else if (t.status === 'fading') fading += 1;
      else dead += 1;
      totalLiquidityUsd += toNumber(t.liquidityUsd);
      totalVolume24h += toNumber(t.volume24h);
      if (cohortBuckets.has(t.cohortId)) {
        cohortBuckets.get(t.cohortId).push(t);
      }
    }

    const total = tokens.length;
    const smallSample = total < minSample;

    const dexCohorts = cohorts.map((c) => computeCohortStats(cohortBuckets.get(c.id) || [], c));
    const halfLife = smallSample
      ? {
          hours: null,
          display: 'small sample',
          status: 'small_sample',
          baselineCohortId: null,
          baselineSurvival: null,
          targetSurvival: null,
          crossedBetween: null,
        }
      : computeHalfLife(dexCohorts);

    const cohort24h = dexCohorts.find((c) => c.id === '1d');
    const post24hTokens = tokens.filter((t) => t.cohortMinHours >= 24);
    const post24hAlive = post24hTokens.filter((t) => t.status === 'alive').length;

    rows.push({
      dexId: entry.dexId,
      dexName: entry.dexName,
      total,
      alive,
      fading,
      dead,
      overallSurvival: total > 0 ? round(alive / total, 4) : null,
      overallSurvivalPct: total > 0 ? round((alive / total) * 100, 1) : null,
      survival24h: cohort24h && cohort24h.total > 0 ? cohort24h.survival : null,
      survival24hPct: cohort24h && cohort24h.total > 0 ? cohort24h.survivalPct : null,
      sample24h: cohort24h ? cohort24h.total : 0,
      survivalPost24h: post24hTokens.length > 0 ? round(post24hAlive / post24hTokens.length, 4) : null,
      survivalPost24hPct:
        post24hTokens.length > 0 ? round((post24hAlive / post24hTokens.length) * 100, 1) : null,
      samplePost24h: post24hTokens.length,
      halfLife,
      totalLiquidityUsd: round(totalLiquidityUsd, 2),
      totalVolume24h: round(totalVolume24h, 2),
      smallSample,
    });
  }

  rows.sort((a, b) => {
    if (a.smallSample !== b.smallSample) return a.smallSample ? 1 : -1;
    if (b.total !== a.total) return b.total - a.total;
    return (b.overallSurvival || 0) - (a.overallSurvival || 0);
  });

  return rows.slice(0, SAMPLING.maxDexRows);
}

/**
 * Selects the oldest Alive tokens aged 7 days or more.
 */
export function selectSurvivors(allTokens, limit = SAMPLING.maxSurvivors) {
  return allTokens
    .filter((t) => t.cohortMinHours >= 168 && t.status === 'alive')
    .sort((a, b) => {
      const ageDiff = toNumber(b.ageHours) - toNumber(a.ageHours);
      if (ageDiff !== 0) return ageDiff;
      return toNumber(b.liquidityUsd) - toNumber(a.liquidityUsd);
    })
    .slice(0, limit)
    .map((t) => ({
      name: t.name,
      symbol: t.symbol,
      mint: t.mint,
      poolAddress: t.poolAddress,
      dexId: t.dexId,
      dexName: t.dexName,
      ageHours: t.ageHours,
      cohortId: t.cohortId,
      liquidityUsd: t.liquidityUsd,
      volume24h: t.volume24h,
      txns24h: t.txns24h,
      priceUsd: t.priceUsd,
      fdvUsd: t.fdvUsd,
      poolCreatedAt: t.poolCreatedAt,
      imageUrl: t.imageUrl,
      url: t.url,
    }));
}

/**
 * Selects notable recently Dead tokens in the 24–72h window for the obituary section.
 */
/** Keeps the first token per name+symbol so copycat launches do not fill a list. */
function uniqueByName(list) {
  const seen = new Set();
  return list.filter((t) => {
    const k = `${String(t.name || '').toLowerCase()}|${String(t.symbol || '').toLowerCase()}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function selectRecentlyDeparted(allTokens, limit = SAMPLING.maxDeparted) {
  const pool = allTokens.filter(
    (t) => t.cohortMinHours >= 24 && t.cohortMaxHours <= 76 && t.status === 'dead'
  );

  const sorted = pool.slice().sort((a, b) => {
    const aActive = toNumber(a.volume24h) > 0 ? 1 : 0;
    const bActive = toNumber(b.volume24h) > 0 ? 1 : 0;
    if (bActive !== aActive) return bActive - aActive;
    const volDiff = toNumber(b.volume24h) - toNumber(a.volume24h);
    if (volDiff !== 0) return volDiff;
    const fdvDiff = toNumber(b.fdvUsd) - toNumber(a.fdvUsd);
    if (fdvDiff !== 0) return fdvDiff;
    return toNumber(b.liquidityUsd) - toNumber(a.liquidityUsd);
  });

  return {
    totalInWindow: pool.length,
    items: uniqueByName(sorted).slice(0, limit).map((t) => ({
      name: t.name,
      symbol: t.symbol,
      mint: t.mint,
      poolAddress: t.poolAddress,
      dexId: t.dexId,
      dexName: t.dexName,
      ageHours: t.ageHours,
      cohortId: t.cohortId,
      liquidityUsd: t.liquidityUsd,
      volume24h: t.volume24h,
      txns24h: t.txns24h,
      fdvUsd: t.fdvUsd,
      poolCreatedAt: t.poolCreatedAt,
      imageUrl: t.imageUrl,
      url: t.url,
      ohlcv: null,
    })),
  };
}

/**
 * Summarizes CoinGecko /ohlcv/hour response for obituary enrichment.
 * CoinGecko skips empty intervals, so the latest candle with volume > 0 reflects the last active hour.
 */
export function extractOhlcvSummary(payload, fetchedAtMs = Date.now()) {
  const list = payload?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list) || list.length === 0) return null;

  let peakHourlyVolumeUsd = 0;
  let lastTradeTsSec = null;
  let priceHighUsd = null;
  let priceLowUsd = null;

  for (const row of list) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const [ts, , high, low, , vol] = row;
    const v = toNumber(vol);
    const tsNum = toNumber(ts);
    const h = toNullableNumber(high);
    const l = toNullableNumber(low);

    if (v > peakHourlyVolumeUsd) peakHourlyVolumeUsd = v;
    if (v > 0 && (lastTradeTsSec === null || tsNum > lastTradeTsSec)) {
      lastTradeTsSec = tsNum;
    }
    if (h !== null && (priceHighUsd === null || h > priceHighUsd)) priceHighUsd = h;
    if (l !== null && (priceLowUsd === null || l < priceLowUsd)) priceLowUsd = l;
  }

  const lastTradeAt = lastTradeTsSec !== null ? new Date(lastTradeTsSec * 1000).toISOString() : null;
  const lastTradeHoursAgo =
    lastTradeTsSec !== null ? round(Math.max(0, (fetchedAtMs - lastTradeTsSec * 1000) / 3600000), 1) : null;

  return {
    candleCount: list.length,
    peakHourlyVolumeUsd: round(peakHourlyVolumeUsd, 2),
    lastTradeAt,
    lastTradeHoursAgo,
    priceHighUsd,
    priceLowUsd,
  };
}

export function buildReportHeadline(halfLife, summary) {
  if (halfLife?.status === 'crossed' && halfLife.display) {
    return `Today, the half-life of a new Solana token is ${halfLife.display}.`;
  }
  if (halfLife?.status === 'above_half') {
    return 'The sampled age groups stayed above half their initial survival rate.';
  }
  if (summary?.overallSurvivalPct !== null && summary?.overallSurvivalPct !== undefined) {
    return `Today, ${summary.overallSurvivalPct}% of sampled Solana tokens are still alive.`;
  }
  return 'Daily Solana token survival report.';
}

export function buildDailyArchive(report) {
  return {
    date: report.date,
    generatedAt: report.generatedAt,
    sampleCount: report.summary.totalTokens,
    totalPoolsScanned: report.summary.totalPoolsScanned,
    aliveCount: report.summary.alive,
    fadingCount: report.summary.fading,
    deadCount: report.summary.dead,
    overallSurvival: report.summary.overallSurvival,
    overallSurvivalPct: report.summary.overallSurvivalPct,
    halfLife: report.halfLife,
    cohorts: report.cohorts,
    dexTable: report.dexTable,
    authority: report.authority || null,
  };
}

export function buildMethodologySnapshot() {
  return {
    thresholds: THRESHOLDS,
    cohorts: COHORTS,
    sampling: {
      pagesPerCohort: SAMPLING.pagesPerCohort,
      perPage: SAMPLING.perPage,
      solanaSamplePerCohort: SAMPLING.solanaSamplePerCohort,
      enrichDepartedOhlcvCount: SAMPLING.enrichDepartedOhlcvCount,
    },
    halfLifeDefinition:
      'Age at which survival falls to 50% of the 1-hour survival rate, interpolated linearly between age points. Reports "> 30d" if it never falls that far.',
    limitations: LIMITATIONS,
    source: {
      provider: 'CoinGecko',
      attribution: 'Data provided by CoinGecko',
      url: 'https://www.coingecko.com',
      primaryEndpoint: 'GET /api/v3/onchain/pools/megafilter',
      enrichmentEndpoint: 'GET /api/v3/onchain/networks/solana/pools/{address}/ohlcv/hour',
      solanaRpcMethod: 'getMultipleAccounts / getAccountInfo (jsonParsed)',
    },
  };
}
