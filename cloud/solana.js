import { FALLBACK_SOLANA_RPC, PUBLIC_SOLANA_RPC, SAMPLING } from './config.js';
import { round } from './metrics.js';

const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SPL_TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function resolveSolanaRpc(env) {
  if (env && env.HELIUS_KEY) {
    return { url: `https://mainnet.helius-rpc.com/?api-key=${env.HELIUS_KEY}`, fallback: PUBLIC_SOLANA_RPC, provider: 'helius', delayMs: 300 };
  }
  return { url: PUBLIC_SOLANA_RPC, fallback: FALLBACK_SOLANA_RPC, provider: 'solana-mainnet-public', delayMs: 3500 };
}

/**
 * Evenly selects up to `perCohort` deduplicated tokens from each cohort
 * so the on-chain sample spans the full cohort without favoring Alive/Dead.
 */
export function selectAuthoritySample(tokensByCohort, perCohort = SAMPLING.solanaSamplePerCohort) {
  const selected = [];
  const seen = new Set();

  for (const tokens of tokensByCohort.values()) {
    if (!Array.isArray(tokens) || tokens.length === 0) continue;
    const count = Math.min(perCohort, tokens.length);

    if (count === tokens.length) {
      for (const token of tokens) {
        if (token?.mint && !seen.has(token.mint)) {
          seen.add(token.mint);
          selected.push(token);
        }
      }
      continue;
    }

    for (let i = 0; i < count; i += 1) {
      const idx = Math.floor(((i + 0.5) * tokens.length) / count);
      const token = tokens[idx];
      if (token?.mint && !seen.has(token.mint)) {
        seen.add(token.mint);
        selected.push(token);
      }
    }
  }

  return selected;
}

/**
 * Parses a single Solana jsonParsed account value from getAccountInfo or getMultipleAccounts.
 */
export function parseMintAccountInfo(accountInfo) {
  if (!accountInfo || typeof accountInfo !== 'object') {
    return {
      found: false,
      mintAuthority: null,
      freezeAuthority: null,
      mintAuthorityRevoked: null,
      freezeAuthorityRevoked: null,
      bothRevoked: null,
      program: null,
      decimals: null,
      supply: null,
    };
  }

  const parsed = accountInfo.data?.parsed;
  const info = parsed?.type === 'mint' ? parsed.info : null;
  if (!info || typeof info !== 'object') {
    return {
      found: false,
      mintAuthority: null,
      freezeAuthority: null,
      mintAuthorityRevoked: null,
      freezeAuthorityRevoked: null,
      bothRevoked: null,
      program: accountInfo.data?.program || null,
      decimals: null,
      supply: null,
    };
  }

  const mintAuthority = info.mintAuthority ?? null;
  const freezeAuthority = info.freezeAuthority ?? null;
  const mintAuthorityRevoked = mintAuthority === null;
  const freezeAuthorityRevoked = freezeAuthority === null;

  let program = accountInfo.data?.program || null;
  if (!program) {
    if (accountInfo.owner === TOKEN_2022_PROGRAM) program = 'spl-token-2022';
    else if (accountInfo.owner === SPL_TOKEN_PROGRAM) program = 'spl-token';
  }

  return {
    found: true,
    mintAuthority,
    freezeAuthority,
    mintAuthorityRevoked,
    freezeAuthorityRevoked,
    bothRevoked: mintAuthorityRevoked && freezeAuthorityRevoked,
    program,
    decimals: typeof info.decimals === 'number' ? info.decimals : null,
    supply: typeof info.supply === 'string' ? info.supply : null,
  };
}

/**
 * Fetches on-chain mint/freeze authorities via batched getMultipleAccounts (jsonParsed).
 * Keeps subrequest usage low (10 mints per public RPC request).
 */
export async function fetchMintAuthorities(mints, budget, env) {
  const rpc = resolveSolanaRpc(env);
  const results = new Map();
  const errors = [];
  let rpcCalls = 0;

  const uniqueMints = Array.from(new Set(mints.filter((m) => typeof m === 'string' && m.length >= 32)));
  const batchSize = SAMPLING.solanaBatchSize;

  for (let i = 0; i < uniqueMints.length; i += batchSize) {
    const chunk = uniqueMints.slice(i, i + batchSize);
    if (i > 0) await sleep(800);
    let succeeded = false;

    for (let attempt = 0; attempt <= SAMPLING.maxRetries; attempt += 1) {
      if (budget && !budget.canSpend(1)) {
        errors.push(`Solana RPC stopped early at batch ${Math.floor(i / batchSize) + 1}: subrequest budget guard`);
        return { results, rpcCalls, errors, provider: rpc.provider, checkedCount: uniqueMints.length };
      }
      if (budget) budget.spend(1);
      rpcCalls += 1;

      try {
        const res = await fetch(attempt === 0 ? rpc.url : rpc.fallback, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'getMultipleAccounts',
            params: [chunk, { encoding: 'jsonParsed', commitment: 'confirmed' }],
          }),
        });

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          if ((res.status === 429 || res.status >= 500) && attempt < SAMPLING.maxRetries) {
            const retryAfter = Number(res.headers.get('Retry-After'));
            if (retryAfter > 60) {
              errors.push('Solana RPC requested a cooldown; remaining reads deferred to the next edition.');
              return { results, rpcCalls, errors, provider: rpc.provider, checkedCount: uniqueMints.length };
            }
            await sleep(1000);
            continue;
          }
          errors.push(`Solana RPC HTTP ${res.status}: ${text.slice(0, 140)}`);
          break;
        }

        const json = await res.json();
        if (json?.error) {
          errors.push(`Solana RPC error: ${json.error.message || JSON.stringify(json.error).slice(0, 120)}`);
          break;
        }

        const values = Array.isArray(json?.result?.value) ? json.result.value : [];
        for (let idx = 0; idx < chunk.length; idx += 1) {
          results.set(chunk[idx], parseMintAccountInfo(values[idx]));
        }
        succeeded = true;
        break;
      } catch (err) {
        if (attempt < SAMPLING.maxRetries) {
          await sleep(rpc.delayMs * (attempt + 2));
          continue;
        }
        errors.push(`Solana RPC fetch failed: ${err?.message || err}`);
      }
    }

    if (succeeded && i + batchSize < uniqueMints.length && rpc.delayMs > 0) {
      await sleep(rpc.delayMs);
    }
  }

  return {
    results,
    rpcCalls,
    errors,
    provider: rpc.provider,
    checkedCount: uniqueMints.length,
  };
}

function summarizeBucket(tokens) {
  let alive = 0;
  let fading = 0;
  let dead = 0;
  for (const t of tokens) {
    if (t.status === 'alive') alive += 1;
    else if (t.status === 'fading') fading += 1;
    else dead += 1;
  }
  const total = alive + fading + dead;
  const survival = total > 0 ? alive / total : null;
  return {
    total,
    alive,
    fading,
    dead,
    survival: survival !== null ? round(survival, 4) : null,
    survivalPct: survival !== null ? round(survival * 100, 1) : null,
  };
}

/**
 * Compares survival rates between mint-authority-revoked and mint-authority-active tokens,
 * plus freeze-authority, both-revoked, and SPL vs Token-2022 program breakdowns.
 */
export function computeAuthorityComparison(sampledTokens, authorityMap, provider = 'publicnode-solana-mainnet') {
  const mintRevoked = [];
  const mintActive = [];
  const freezeRevoked = [];
  const freezeActive = [];
  const bothRevoked = [];
  const anyActive = [];
  const programCounts = { 'spl-token': 0, 'spl-token-2022': 0, other: 0 };
  const byCohortMap = new Map();

  let resolvedCount = 0;
  let unresolvedCount = 0;

  for (const token of sampledTokens) {
    const info = authorityMap.get(token.mint);
    if (!info || !info.found) {
      unresolvedCount += 1;
      continue;
    }

    resolvedCount += 1;

    if (info.mintAuthorityRevoked) mintRevoked.push(token);
    else mintActive.push(token);

    if (info.freezeAuthorityRevoked) freezeRevoked.push(token);
    else freezeActive.push(token);

    if (info.bothRevoked) bothRevoked.push(token);
    else anyActive.push(token);

    if (info.program === 'spl-token') programCounts['spl-token'] += 1;
    else if (info.program === 'spl-token-2022') programCounts['spl-token-2022'] += 1;
    else programCounts.other += 1;

    if (!byCohortMap.has(token.cohortId)) {
      byCohortMap.set(token.cohortId, {
        cohortId: token.cohortId,
        cohortLabel: token.cohortLabel,
        cohortMinHours: token.cohortMinHours,
        revoked: [],
        active: [],
      });
    }
    const bucket = byCohortMap.get(token.cohortId);
    if (info.mintAuthorityRevoked) bucket.revoked.push(token);
    else bucket.active.push(token);
  }

  const revoked = summarizeBucket(mintRevoked);
  const active = summarizeBucket(mintActive);
  const freezeRev = summarizeBucket(freezeRevoked);
  const freezeAct = summarizeBucket(freezeActive);
  const bothRev = summarizeBucket(bothRevoked);
  const anyAct = summarizeBucket(anyActive);

  const deltaPctPoints =
    revoked.survivalPct !== null && active.survivalPct !== null
      ? round(revoked.survivalPct - active.survivalPct, 1)
      : null;

  const byCohort = Array.from(byCohortMap.values())
    .sort((a, b) => a.cohortMinHours - b.cohortMinHours)
    .map((entry) => ({
      cohortId: entry.cohortId,
      cohortLabel: entry.cohortLabel,
      revoked: summarizeBucket(entry.revoked),
      active: summarizeBucket(entry.active),
    }));

  return {
    provider,
    sampledCount: sampledTokens.length,
    resolvedCount,
    unresolvedCount,
    revoked,
    active,
    deltaPctPoints,
    freeze: {
      revoked: freezeRev,
      active: freezeAct,
    },
    bothAuthorities: {
      revoked: bothRev,
      active: anyAct,
    },
    programs: programCounts,
    byCohort,
    smallSample: revoked.total < 10 || active.total < 10,
  };
}
