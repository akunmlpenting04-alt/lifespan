// Holder concentration: what share of a token's supply sits in its 10 largest *wallets*.
// Pools, bonding curves and other program vaults are excluded: their token accounts are
// owned by program-derived addresses, which are off the ed25519 curve. Wallets are on it.
import { SAMPLING } from './config.js';
import { resolveSolanaRpc } from './solana.js';
import { round } from './metrics.js';

const P = (1n << 255n) - 19n;
const mod = (a) => { const r = a % P; return r >= 0n ? r : r + P; };
function modPow(b, e) { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; }
const D = mod(-121665n * modPow(121666n, P - 2n));
const ALPH = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58Decode(s) {
  let n = 0n;
  for (const c of s) { const i = ALPH.indexOf(c); if (i < 0) throw new Error('invalid base58'); n = n * 58n + BigInt(i); }
  const out = [];
  while (n > 0n) { out.push(Number(n & 255n)); n >>= 8n; }
  for (const c of s) { if (c === '1') out.push(0); else break; }
  return Uint8Array.from(out.reverse());
}

/** Same rule as PublicKey.isOnCurve: true for wallet keys, false for program-derived addresses. */
export function isOnCurve(address) {
  let bytes;
  try { bytes = base58Decode(address); } catch { return false; }
  if (bytes.length !== 32) return false;
  let y = 0n;
  for (let i = 31; i >= 0; i -= 1) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i]);
  if (y >= P) return false;
  const y2 = (y * y) % P;
  const x2 = (mod(y2 - 1n) * modPow(mod(D * y2 + 1n), P - 2n)) % P;
  if (x2 === 0n) return true;
  return modPow(x2, (P - 1n) / 2n) === 1n;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpcBatch(url, calls) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(calls) });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const json = await res.json();
  const arr = Array.isArray(json) ? json : [json];
  const byId = new Map(arr.map((x) => [x.id, x]));
  return calls.map((c) => byId.get(c.id));
}

/**
 * Computes top-10 wallet share for each mint.
 * supplyByMint: Map mint -> { supply: string (raw), decimals: number } from the mint account read.
 * Returns { results: Map mint -> metrics, rpcCalls, errors, skipped }.
 */
export async function fetchHolderConcentration(mints, supplyByMint, env, budget) {
  const results = new Map();
  const errors = [];
  let rpcCalls = 0;
  const rpc = resolveSolanaRpc(env);
  if (rpc.provider !== 'helius') {
    return { results, rpcCalls, errors, skipped: 'Holder reads need a dedicated RPC (getTokenLargestAccounts is blocked on public endpoints).' };
  }
  const list = Array.from(new Set(mints)).filter((m) => supplyByMint.get(m)?.supply);
  const largest = new Map();
  const per = SAMPLING.holderBatchSize;

  for (let i = 0; i < list.length; i += per) {
    if (budget && !budget.canSpend(1)) { errors.push('Holder reads stopped early: subrequest budget guard'); break; }
    if (budget) budget.spend(1);
    if (i > 0) await sleep(1100);
    const chunk = list.slice(i, i + per);
    rpcCalls += 1;
    try {
      const out = await rpcBatch(rpc.url, chunk.map((m, k) => ({ jsonrpc: '2.0', id: k, method: 'getTokenLargestAccounts', params: [m, { commitment: 'confirmed' }] })));
      out.forEach((x, k) => { const v = x?.result?.value; if (Array.isArray(v)) largest.set(chunk[k], v.slice(0, 20)); });
    } catch (err) {
      errors.push(`Holder read failed: ${String(err.message || err).slice(0, 120)}`);
    }
  }

  const accounts = [];
  for (const v of largest.values()) for (const a of v) if (a?.address) accounts.push(a.address);
  const owners = new Map();
  if (accounts.length && (!budget || budget.canSpend(1))) {
    if (budget) budget.spend(1);
    if (rpcCalls > 1) await sleep(1100);
    rpcCalls += 1;
    const chunks = [];
    for (let i = 0; i < accounts.length; i += 100) chunks.push(accounts.slice(i, i + 100));
    try {
      const out = await rpcBatch(rpc.url, chunks.map((c, k) => ({ jsonrpc: '2.0', id: k, method: 'getMultipleAccounts', params: [c, { encoding: 'jsonParsed', commitment: 'confirmed' }] })));
      out.forEach((x, k) => (x?.result?.value || []).forEach((acc, j) => { const o = acc?.data?.parsed?.info?.owner; if (o) owners.set(chunks[k][j], o); }));
    } catch (err) {
      errors.push(`Holder owner read failed: ${String(err.message || err).slice(0, 120)}`);
    }
  }

  for (const [mint, accts] of largest) {
    const s = supplyByMint.get(mint);
    const supply = Number(s.supply) / 10 ** (s.decimals || 0);
    if (!(supply > 0)) continue;
    let walletSum = 0; let programSum = 0; let largestWallet = 0; let wallets = 0; let unknown = 0;
    for (const a of accts) {
      const amt = Number(a.uiAmount ?? (Number(a.amount) / 10 ** (a.decimals || 0))) || 0;
      const owner = owners.get(a.address);
      if (!owner) { unknown += 1; continue; }
      if (isOnCurve(owner)) {
        if (wallets < 10) { walletSum += amt; wallets += 1; }
        if (amt > largestWallet) largestWallet = amt;
      } else {
        programSum += amt;
      }
    }
    if (unknown === accts.length) continue;
    const outside = supply - programSum;
    results.set(mint, {
      top10WalletPct: round((walletSum / supply) * 100, 1),
      // Share of the tokens that have left pools and bonding curves that sits in the 10 largest wallets.
      top10OfCirculatingPct: outside / supply > 0.001 ? round(Math.min(100, (walletSum / outside) * 100), 1) : null,
      largestWalletPct: round((largestWallet / supply) * 100, 1),
      programHeldPct: round((programSum / supply) * 100, 1),
      walletsCounted: wallets,
    });
  }
  return { results, rpcCalls, errors, skipped: null };
}

function bucket(tokens) {
  let alive = 0; let fading = 0; let dead = 0;
  for (const t of tokens) { if (t.status === 'alive') alive += 1; else if (t.status === 'fading') fading += 1; else dead += 1; }
  const total = alive + fading + dead;
  return { total, alive, fading, dead, survivalPct: total ? round((alive / total) * 100, 1) : null };
}

/**
 * Two views of the sample:
 * - how much supply never left pools and bonding curves (programHeldPct),
 * - among tokens that were bought, how much of the bought supply sits in the top 10 wallets,
 *   split at the median, with survival compared between the halves.
 */
export function computeHolderComparison(sampledTokens, holderMap, skipped = null) {
  const rows = sampledTokens
    .map((t) => ({ t, h: holderMap.get(t.mint) }))
    .filter((r) => r.h && Number.isFinite(r.h.programHeldPct));
  if (!rows.length) return { sampledCount: sampledTokens.length, resolvedCount: 0, skipped };
  const median = (arr) => { const v = [...arr].sort((a, b) => a - b); return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2; };
  const program = rows.map((r) => r.h.programHeldPct);
  const unbought = rows.filter((r) => r.h.programHeldPct >= 95).map((r) => r.t);
  const bought = rows.filter((r) => Number.isFinite(r.h.top10OfCirculatingPct));
  const out = {
    sampledCount: sampledTokens.length,
    resolvedCount: rows.length,
    medianProgramHeldPct: round(median(program), 1),
    medianTop10WalletPct: round(median(rows.map((r) => r.h.top10WalletPct)), 1),
    barelyBought: { ...bucket(unbought), sharePct: round((unbought.length / rows.length) * 100, 1) },
    programDistribution: [...program].sort((a, b) => a - b),
    comparedCount: bought.length,
    smallSample: bought.length < 20,
    method: 'getTokenLargestAccounts + getMultipleAccounts (owner). Wallet = owner on the ed25519 curve; pools and bonding curves (program-derived owners) are counted separately.',
    skipped,
  };
  if (bought.length >= 4) {
    const m = median(bought.map((r) => r.h.top10OfCirculatingPct));
    const c = bucket(bought.filter((r) => r.h.top10OfCirculatingPct > m).map((r) => r.t));
    const sp = bucket(bought.filter((r) => r.h.top10OfCirculatingPct <= m).map((r) => r.t));
    Object.assign(out, {
      medianTop10OfCirculatingPct: round(m, 1),
      distribution: bought.map((r) => r.h.top10OfCirculatingPct).sort((a, b) => a - b),
      concentrated: c,
      spread: sp,
      deltaPctPoints: c.survivalPct !== null && sp.survivalPct !== null ? round(sp.survivalPct - c.survivalPct, 1) : null,
    });
  }
  return out;
}
