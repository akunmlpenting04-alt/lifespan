import { computeHolderComparison, fetchHolderConcentration } from './holders.js';
import {
  CACHE_CONTROL_ARCHIVE,
  CACHE_CONTROL_PUBLIC,
  COHORTS,
  COINGECKO_BASE,
  FALLBACK_SOLANA_RPC,
  KV_KEYS,
  NETWORK,
  PUBLIC_SOLANA_RPC,
  SAMPLING,
  THRESHOLDS,
} from './config.js';
import {
  buildDailyArchive,
  buildMethodologySnapshot,
  buildReportHeadline,
  classifyToken,
  computeCohortStats,
  computeDexLifeTable,
  computeHalfLife,
  dedupeByBaseToken,
  extractOhlcvSummary,
  parseMegafilterPayload,
  round,
  selectRecentlyDeparted,
  selectSurvivors,
} from './metrics.js';
import {
  computeAuthorityComparison,
  fetchMintAuthorities,
  parseMintAccountInfo,
  selectAuthoritySample,
  resolveSolanaRpc,
} from './solana.js';

// Bump when the Alive/Dead definition changes so today's archive is rewritten once.
const METHODOLOGY_VERSION = 2;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function jsonResponse(body, status = 200, cacheControl = 'no-store') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...CORS_HEADERS,
    },
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function utcDateString(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

class BudgetTracker {
  constructor(limit) {
    this.limit = limit;
    this.used = 0;
  }

  canSpend(n = 1) {
    return this.used + n <= this.limit;
  }

  spend(n = 1) {
    this.used += n;
  }
}

async function fetchCoinGeckoJson(path, apiKey, budget) {
  const url = `${COINGECKO_BASE}${path}`;
  let lastError = null;

  for (let attempt = 0; attempt <= SAMPLING.maxRetries; attempt += 1) {
    if (!budget.canSpend(1)) {
      throw new Error('Subrequest budget exhausted before CoinGecko fetch');
    }
    budget.spend(1);

    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'x-cg-pro-api-key': apiKey,
        },
      });

      if (res.ok) {
        return await res.json();
      }

      const text = await res.text().catch(() => '');
      lastError = new Error(`CoinGecko HTTP ${res.status}: ${text.slice(0, 180)}`);

      if ((res.status === 429 || res.status >= 500) && attempt < SAMPLING.maxRetries) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      throw lastError;
    } catch (err) {
      lastError = err;
      if (attempt < SAMPLING.maxRetries && budget.canSpend(1)) {
        await sleep(400 * (attempt + 1));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new Error('CoinGecko request failed');
}

function mergeTrendPoints(existingTrend, report) {
  const byDate = new Map();
  if (Array.isArray(existingTrend)) {
    for (const point of existingTrend) {
      if (point?.date) byDate.set(point.date, point);
    }
  }

  byDate.set(report.date, {
    date: report.date,
    halfLifeHours: report.halfLife?.hours ?? null,
    halfLifeDisplay: report.halfLife?.display ?? 'no data',
    overallSurvivalPct: report.summary?.overallSurvivalPct ?? null,
    sampleCount: report.summary?.totalTokens ?? 0,
    revokedSurvivalPct: report.authority?.revoked?.survivalPct ?? null,
    activeSurvivalPct: report.authority?.active?.survivalPct ?? null,
  });

  return Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-SAMPLING.maxTrendDays);
}

/**
 * Main data collection job triggered hourly by Cron Trigger (or optional authenticated manual run).
 */
export async function runCollection(env, options = {}) {
  if (!env.CG_KEY) {
    throw new Error('Missing required secret CG_KEY. Set it via wrangler secret put CG_KEY or cloud/.dev.vars.');
  }
  if (!env.LIFESPAN_KV) {
    throw new Error('Missing KV binding LIFESPAN_KV.');
  }

  const startedAtMs = options.scheduledTime || Date.now();
  const dateStr = utcDateString(startedAtMs);
  const budget = new BudgetTracker(SAMPLING.maxSubrequests);

  // Reserve 4 subrequests at the end for KV read/writes.
  const fetchBudget = new BudgetTracker(SAMPLING.maxSubrequests - 4);

  const errors = [];
  const rawPools = [];
  let cgCalls = 0;
  let poolsScanned = 0;

  for (const cohort of COHORTS) {
    for (let page = 1; page <= SAMPLING.pagesPerCohort; page += 1) {
      if (!fetchBudget.canSpend(1)) {
        errors.push(`Stopped early at cohort ${cohort.id} page ${page}: subrequest budget guard`);
        break;
      }

      const params = new URLSearchParams({
        networks: NETWORK,
        pool_created_hour_min: String(cohort.minHours),
        pool_created_hour_max: String(cohort.maxHours),
        sort: 'pool_created_at_desc',
        page: String(page),
        include: 'base_token,dex',
      });

      try {
        const payload = await fetchCoinGeckoJson(`/onchain/pools/megafilter?${params.toString()}`, env.CG_KEY, fetchBudget);
        cgCalls += 1;
        const parsed = parseMegafilterPayload(payload, cohort, startedAtMs, THRESHOLDS);
        rawPools.push(...parsed);

        const rawCount = Array.isArray(payload?.data) ? payload.data.length : 0;
        poolsScanned += rawCount;
        if (rawCount < SAMPLING.perPage) {
          break;
        }
      } catch (err) {
        cgCalls += 1;
        errors.push(`cohort ${cohort.id} p${page}: ${err.message}`);
        break;
      }

      if (SAMPLING.requestDelayMs > 0) {
        await sleep(SAMPLING.requestDelayMs);
      }
    }
  }

  // Dedupe globally by base token mint (highest liquidity pool wins).
  const dedupedTokens = dedupeByBaseToken(rawPools);

  if (dedupedTokens.length === 0) {
    throw new Error(`No tokens fetched from CoinGecko megafilter. Errors: ${errors.join(' | ')}`);
  }

  const tokensByCohort = new Map();
  for (const cohort of COHORTS) tokensByCohort.set(cohort.id, []);
  for (const token of dedupedTokens) {
    if (tokensByCohort.has(token.cohortId)) {
      tokensByCohort.get(token.cohortId).push(token);
    }
  }

  const cohortStats = COHORTS.map((cohort) => computeCohortStats(tokensByCohort.get(cohort.id) || [], cohort));
  const halfLife = computeHalfLife(cohortStats);
  const dexTable = computeDexLifeTable(dedupedTokens, COHORTS, THRESHOLDS.minDexSample);
  const survivors = selectSurvivors(dedupedTokens, SAMPLING.maxSurvivors);
  const departed = selectRecentlyDeparted(dedupedTokens, SAMPLING.maxDeparted);

  // Enrich top recently departed tokens with hourly OHLCV for real peak hourly volume & last trade hour.
  let ohlcvEnriched = 0;
  for (let i = 0; i < Math.min(departed.items.length, SAMPLING.enrichDepartedOhlcvCount); i += 1) {
    if (!fetchBudget.canSpend(1)) break;
    const item = departed.items[i];
    try {
      const ohlcv = await fetchCoinGeckoJson(
        `/onchain/networks/${NETWORK}/pools/${item.poolAddress}/ohlcv/hour?aggregate=1&limit=72&currency=usd`,
        env.CG_KEY,
        fetchBudget
      );
      cgCalls += 1;
      const summary = extractOhlcvSummary(ohlcv, startedAtMs);
      if (summary) {
        item.ohlcv = summary;
        ohlcvEnriched += 1;
      }
      if (SAMPLING.requestDelayMs > 0) await sleep(SAMPLING.requestDelayMs);
    } catch (err) {
      cgCalls += 1;
      errors.push(`ohlcv ${item.symbol}: ${err.message}`);
    }
  }

  // On-chain Solana authority check (mintAuthority / freezeAuthority) across sampled tokens.
  const authoritySample = selectAuthoritySample(tokensByCohort, SAMPLING.solanaSamplePerCohort);
  const authorityFetch = await fetchMintAuthorities(
    authoritySample.map((t) => t.mint),
    fetchBudget,
    env
  );
  if (authorityFetch.errors.length > 0) {
    errors.push(...authorityFetch.errors);
  }
  const authority = computeAuthorityComparison(
    authoritySample,
    authorityFetch.results,
    authorityFetch.provider
  );

  // Holder concentration (top-10 wallets) for up to SAMPLING.holderSamplePerCohort mints per age point.
  const holderSample = [];
  const perCohortCount = new Map();
  for (const t of authoritySample) {
    const n = perCohortCount.get(t.cohortId) || 0;
    if (n >= SAMPLING.holderSamplePerCohort) continue;
    if (!authorityFetch.results.get(t.mint)?.found) continue;
    perCohortCount.set(t.cohortId, n + 1);
    holderSample.push(t);
  }
  const supplyByMint = new Map();
  for (const t of holderSample) { const info = authorityFetch.results.get(t.mint); supplyByMint.set(t.mint, { supply: info.supply, decimals: info.decimals }); }
  const holderFetch = await fetchHolderConcentration(holderSample.map((t) => t.mint), supplyByMint, env, fetchBudget);
  if (holderFetch.errors.length) errors.push(...holderFetch.errors);
  const holders = computeHolderComparison(holderSample, holderFetch.results, holderFetch.skipped);

  // Attach verified on-chain flags to highlighted tokens when they were part of the sample.
  for (const item of survivors) {
    const info = authorityFetch.results.get(item.mint);
    item.mintAuthorityRevoked = info?.found ? info.mintAuthorityRevoked : null;
    item.freezeAuthorityRevoked = info?.found ? info.freezeAuthorityRevoked : null;
    item.tokenProgram = info?.found ? info.program : null;
    item.top10WalletPct = holderFetch.results.get(item.mint)?.top10WalletPct ?? null;
  }
  for (const item of departed.items) {
    const info = authorityFetch.results.get(item.mint);
    item.mintAuthorityRevoked = info?.found ? info.mintAuthorityRevoked : null;
    item.freezeAuthorityRevoked = info?.found ? info.freezeAuthorityRevoked : null;
    item.tokenProgram = info?.found ? info.program : null;
    item.top10WalletPct = holderFetch.results.get(item.mint)?.top10WalletPct ?? null;
  }

  const alive = dedupedTokens.filter((t) => t.status === 'alive').length;
  const fading = dedupedTokens.filter((t) => t.status === 'fading').length;
  const dead = dedupedTokens.filter((t) => t.status === 'dead').length;
  const totalTokens = dedupedTokens.length;
  const overallSurvival = totalTokens > 0 ? alive / totalTokens : null;

  const summary = {
    totalPoolsScanned: poolsScanned,
    excludedPools: poolsScanned - rawPools.length,
    totalTokens,
    alive,
    fading,
    dead,
    overallSurvival: overallSurvival !== null ? round(overallSurvival, 4) : null,
    overallSurvivalPct: overallSurvival !== null ? round(overallSurvival * 100, 1) : null,
    headline: '',
  };
  summary.headline = buildReportHeadline(halfLife, summary);

  // Read existing latest (1 KV subrequest) to preserve daily trend history & archive marker.
  budget.spend(1);
  const existingLatest = await env.LIFESPAN_KV.get(KV_KEYS.latest, { type: 'json' });

  const report = {
    schemaVersion: 1,
    date: dateStr,
    generatedAt: new Date(startedAtMs).toISOString(),
    trigger: options.trigger || 'cron',
    summary,
    halfLife,
    cohorts: cohortStats,
    dexTable,
    authority,
    holders,
    survivors,
    recentlyDeparted: departed,
    trend: [],
    archivedDates: Array.isArray(existingLatest?.archivedDates) ? existingLatest.archivedDates.slice(-60) : [],
    methodology: buildMethodologySnapshot(),
    stats: {
      coingeckoCalls: cgCalls,
      ohlcvEnriched,
      solanaRpcCalls: authorityFetch.rpcCalls + holderFetch.rpcCalls,
      solanaRpcProvider: authorityFetch.provider,
      subrequestsApprox: fetchBudget.used + 3,
      durationMs: Date.now() - startedAtMs,
    },
    errors,
    methodologyVersion: METHODOLOGY_VERSION,
  };

  const firstToday = !report.archivedDates.includes(dateStr);
  // The first edition may predate working RPC access. Upgrade it once on a complete sample.
  const previousResolved = existingLatest?.archiveResolved ?? existingLatest?.authority?.resolvedCount;
  const previousComplete = existingLatest?.archiveComplete ??
    (previousResolved > 0 && previousResolved === existingLatest?.authority?.sampledCount);
  const complete = authority.sampledCount > 0 && authority.resolvedCount === authority.sampledCount && !errors.length;
  const methodologyChanged = existingLatest?.date === dateStr && existingLatest?.methodologyVersion !== METHODOLOGY_VERSION;
  const repairArchive = existingLatest?.date === dateStr && ((!previousComplete && complete) || methodologyChanged);
  const archivedToday = firstToday || repairArchive;
  report.archiveComplete = archivedToday ? complete : previousComplete;
  report.archiveResolved = archivedToday ? authority.resolvedCount : previousResolved;
  report.trend = archivedToday ? mergeTrendPoints(existingLatest?.trend, report) : existingLatest?.trend || [];

  if (archivedToday) {
    if (firstToday) report.archivedDates.push(dateStr);
    report.archivedDates = report.archivedDates.sort().slice(-SAMPLING.maxTrendDays);
    budget.spend(1);
    await env.LIFESPAN_KV.put(KV_KEYS.dayPrefix + dateStr, JSON.stringify(buildDailyArchive(report)));
  }

  budget.spend(1);
  await env.LIFESPAN_KV.put(KV_KEYS.latest, JSON.stringify(report));

  return {
    ok: true,
    date: dateStr,
    totalPoolsScanned: poolsScanned,
    totalTokens,
    halfLife: halfLife.display,
    overallSurvivalPct: summary.overallSurvivalPct,
    coingeckoCalls: cgCalls,
    ohlcvEnriched,
    solanaRpcCalls: authorityFetch.rpcCalls,
    authorityResolved: authority.resolvedCount,
    archivedToday,
    errorsCount: errors.length,
  };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'GET' && (path === '/' || path === '/health')) {
      return jsonResponse(
        {
          service: 'lifespan-api',
          status: 'ok',
          endpoints: ['/report', '/days', '/day/YYYY-MM-DD', '/lookup?mint='],
          configured: {
            cgKey: Boolean(env.CG_KEY),
            solanaRpc: resolveSolanaRpc(env).provider,
            kv: Boolean(env.LIFESPAN_KV),
          },
          attribution: 'Data provided by CoinGecko (https://www.coingecko.com)',
        },
        200,
        'no-store'
      );
    }


    if (request.method === 'GET' && path === '/lookup') {
      const mint = (url.searchParams.get('mint') || '').trim();
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) {
        return jsonResponse({ error: 'Enter a Solana token mint address (32 to 44 base58 characters).' }, 400, 'no-store');
      }
      if (!env.CG_KEY) return jsonResponse({ error: 'CoinGecko key is not configured.' }, 500, 'no-store');
      try {
        const budget = new BudgetTracker(6);
        const payload = await fetchCoinGeckoJson(`/onchain/networks/${NETWORK}/tokens/${mint}/pools?include=base_token,dex&page=1`, env.CG_KEY, budget);
        const now = Date.now();
        const all = parseMegafilterPayload(payload, { id: 'lookup', minHours: 0, maxHours: 1e9 }, now);
        const own = all.filter((t) => t.mint === mint);
        if (!own.length) {
          return jsonResponse({ error: 'CoinGecko has no Solana pool where this token is the base token.', mint }, 404, 'public, max-age=120');
        }
        const main = own.slice().sort((a, b) => (b.liquidityUsd || 0) - (a.liquidityUsd || 0))[0];
        const sum = (k) => own.reduce((acc, t) => acc + (Number(t[k]) || 0), 0);
        const agg = { txns6h: sum('txns6h'), volume6h: sum('volume6h') };
        const status = classifyToken(agg);
        const ageHours = Math.max(...own.map((t) => t.ageHours || 0));
        let authority = null;
        let mintSupply = null;
        const rpcCfg = resolveSolanaRpc(env);
        for (const rpcUrl of [rpcCfg.url, rpcCfg.fallback]) {
          try {
            const r = await fetch(rpcUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }] }) });
            if (!r.ok) continue;
            const j = await r.json();
            const info = parseMintAccountInfo(j?.result?.value);
            if (info.found) {
              authority = { mintAuthorityRevoked: info.mintAuthorityRevoked, freezeAuthorityRevoked: info.freezeAuthorityRevoked, tokenProgram: info.program };
              mintSupply = { supply: info.supply, decimals: info.decimals };
            }
            break;
          } catch { /* try next RPC */ }
        }
        let holders = null;
        if (mintSupply?.supply) {
          try {
            const hf = await fetchHolderConcentration([mint], new Map([[mint, mintSupply]]), env, null);
            holders = hf.results.get(mint) || null;
          } catch { holders = null; }
        }
        let comparison = null;
        const latest = env.LIFESPAN_KV ? await env.LIFESPAN_KV.get(KV_KEYS.latest, { type: 'json' }) : null;
        if (ageHours > 1000) {
          comparison = { outOfRange: true };
        } else if (latest && Array.isArray(latest.cohorts)) {
          const pts = latest.cohorts.filter((c) => c.total > 0);
          if (pts.length) {
            const near = pts.reduce((best, c) => (Math.abs(Math.log((c.midpointHours || 1) / Math.max(ageHours, 0.5))) < Math.abs(Math.log((best.midpointHours || 1) / Math.max(ageHours, 0.5))) ? c : best), pts[0]);
            comparison = { label: near.label, survivalPct: near.survivalPct, survivalCi95: near.survivalCi95 || null, total: near.total, edition: latest.generatedAt };
          }
        }
        return jsonResponse({
          mint,
          name: main.name,
          symbol: main.symbol,
          dexName: main.dexName,
          poolAddress: main.poolAddress,
          poolCount: own.length,
          ageHours: Math.round(ageHours * 10) / 10,
          status,
          txns6h: agg.txns6h,
          volume6h: Math.round(agg.volume6h),
          liquidityUsd: Math.round(sum('liquidityUsd')),
          comparison,
          authority,
          holders,
          holderMedianPct: latest?.holders?.medianTop10OfCirculatingPct ?? null,
          attribution: 'Data provided by CoinGecko (https://www.coingecko.com)',
        }, 200, 'public, max-age=120');
      } catch (err) {
        return jsonResponse({ error: `Lookup failed: ${String(err.message || err).slice(0, 160)}` }, 502, 'no-store');
      }
    }
    if (request.method === 'GET' && path === '/report') {
      if (!env.LIFESPAN_KV) {
        return jsonResponse({ error: 'KV binding LIFESPAN_KV is not configured.' }, 500);
      }
      const data = await env.LIFESPAN_KV.get(KV_KEYS.latest, { type: 'json' });
      if (!data) {
        return jsonResponse(
          {
            error: 'No report generated yet. Waiting for first scheduled collection run.',
            status: 'pending_first_run',
          },
          404,
          'no-store'
        );
      }
      return jsonResponse(data, 200, CACHE_CONTROL_PUBLIC);
    }

    if (request.method === 'GET' && path === '/days') {
      if (!env.LIFESPAN_KV) {
        return jsonResponse({ error: 'KV binding LIFESPAN_KV is not configured.' }, 500);
      }
      const days = [];
      let cursor = undefined;
      for (let i = 0; i < 5; i += 1) {
        const page = await env.LIFESPAN_KV.list({ prefix: KV_KEYS.dayPrefix, cursor });
        for (const key of page.keys) {
          days.push(key.name.slice(KV_KEYS.dayPrefix.length));
        }
        if (page.list_complete) break;
        cursor = page.cursor;
      }
      days.sort();
      return jsonResponse({ days, count: days.length }, 200, CACHE_CONTROL_PUBLIC);
    }

    if (request.method === 'GET' && path.startsWith('/day/')) {
      const dateStr = path.slice('/day/'.length);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return jsonResponse({ error: 'Invalid date format. Use /day/YYYY-MM-DD.' }, 400);
      }
      if (!env.LIFESPAN_KV) {
        return jsonResponse({ error: 'KV binding LIFESPAN_KV is not configured.' }, 500);
      }
      const data = await env.LIFESPAN_KV.get(`${KV_KEYS.dayPrefix}${dateStr}`, { type: 'json' });
      if (!data) {
        return jsonResponse({ error: `No archive found for ${dateStr}.` }, 404, 'no-store');
      }
      return jsonResponse(data, 200, CACHE_CONTROL_ARCHIVE);
    }

    if (request.method === 'POST' && path === '/admin/run') {
      const authHeader = request.headers.get('Authorization') || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const allowedByToken = Boolean(env.ADMIN_TOKEN) && timingSafeEqual(token, env.ADMIN_TOKEN);
      const isLocal = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
      const allowedLocal = isLocal && env.ALLOW_LOCAL_TRIGGER === 'true';

      if (!allowedByToken && !allowedLocal) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }

      try {
        const result = await runCollection(env, { trigger: 'manual', scheduledTime: Date.now() });
        return jsonResponse(result, 200, 'no-store');
      } catch (err) {
        return jsonResponse({ error: err.message }, 500, 'no-store');
      }
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      runCollection(env, {
        trigger: 'cron',
        scheduledTime: controller.scheduledTime || Date.now(),
      })
    );
  },
};
