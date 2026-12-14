import assert from 'node:assert/strict';
import test from 'node:test';
import { COHORTS, THRESHOLDS } from './config.js';
import {
  classifyToken,
  computeCohortStats,
  computeDexLifeTable,
  computeHalfLife,
  dedupeByBaseToken,
  extractOhlcvSummary,
  parseMegafilterPayload,
  selectRecentlyDeparted,
  selectSurvivors,
} from './metrics.js';

test('classifyToken uses last-6-hour activity for Alive, Fading, and Dead', () => {
  assert.equal(classifyToken({ txns6h: 10, volume6h: 500 }), 'alive');
  assert.equal(classifyToken({ txns6h: 400, volume6h: 90000, liquidityUsd: 0 }), 'alive');
  assert.equal(classifyToken({ txns6h: 1, volume6h: 5000 }), 'dead');
  assert.equal(classifyToken({ txns6h: 50, volume6h: 24 }), 'dead');
  assert.equal(classifyToken({ txns6h: 9, volume6h: 800 }), 'fading');
  assert.equal(classifyToken({ txns6h: 30, volume6h: 499 }), 'fading');
});

test('dedupeByBaseToken keeps the pool with highest liquidity', () => {
  const deduped = dedupeByBaseToken([
    { mint: 'MINT_A', poolAddress: 'P1', liquidityUsd: 2000, volume24h: 5000, txns24h: 50 },
    { mint: 'MINT_A', poolAddress: 'P2', liquidityUsd: 12000, volume24h: 1000, txns24h: 25 },
    { mint: 'MINT_B', poolAddress: 'P3', liquidityUsd: 500, volume24h: 50, txns24h: 2 },
  ]);
  assert.equal(deduped.length, 2);
  const tokenA = deduped.find((t) => t.mint === 'MINT_A');
  assert.equal(tokenA.poolAddress, 'P2');
});

test('parseMegafilterPayload maps included base_token and dex records', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00Z');
  const payload = {
    data: [
      {
        id: 'solana_pool123',
        type: 'pool',
        attributes: {
          address: 'pool123',
          name: 'TEST / SOL',
          pool_created_at: '2026-12-14T10:00:00Z',
          reserve_in_usd: '12500.50',
          fdv_usd: '85000',
          base_token_price_usd: '0.000085',
          volume_usd: { h24: '4200.10', h6: '1200', h1: '300' },
          transactions: { h24: { buys: 30, sells: 22, buyers: 18, sellers: 14 }, h6: { buys: 9, sells: 6 } },
        },
        relationships: {
          base_token: { data: { id: 'solana_mintABC', type: 'token' } },
          dex: { data: { id: 'pump-fun', type: 'dex' } },
        },
      },
    ],
    included: [
      {
        id: 'solana_mintABC',
        type: 'token',
        attributes: { address: 'mintABC', name: 'Test Coin', symbol: 'TEST', image_url: 'missing.png' },
      },
      {
        id: 'pump-fun',
        type: 'dex',
        attributes: { name: 'Pump.fun' },
      },
    ],
  };

  const rows = parseMegafilterPayload(payload, COHORTS[0], nowMs, THRESHOLDS);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mint, 'mintABC');
  assert.equal(rows[0].dexName, 'Pump.fun');
  assert.equal(rows[0].ageHours, 2);
  assert.equal(rows[0].txns24h, 52);
  assert.equal(rows[0].imageUrl, null);
  assert.equal(rows[0].status, 'alive');
  payload.data[0].attributes.reserve_in_usd = null;
  assert.deepEqual(parseMegafilterPayload(payload, COHORTS[0], nowMs), []);
});

test('computeHalfLife linearly interpolates 50% of baseline survival', () => {
  const stats = [
    { id: '1h', midpointHours: 2, total: 10, survival: 0.8 },
    { id: '3h', midpointHours: 4.5, total: 10, survival: 0.6 },
    { id: '6h', midpointHours: 9, total: 10, survival: 0.2 },
  ];
  // Baseline = 0.8 -> target = 0.4 -> halfway between 4.5 (0.6) and 9 (0.2) = 6.75 hours
  const hl = computeHalfLife(stats);
  assert.equal(hl.status, 'crossed');
  assert.equal(hl.hours, 6.75);
  assert.equal(hl.targetSurvival, 0.4);
  assert.deepEqual(hl.crossedBetween, ['3h', '6h']);
});

test('computeHalfLife returns > 30d when curve never drops to half', () => {
  const stats = [
    { id: '1h', midpointHours: 1.5, total: 10, survival: 0.5 },
    { id: '30d', midpointHours: 732, total: 10, survival: 0.3 },
  ];
  const hl = computeHalfLife(stats);
  assert.equal(hl.status, 'above_half');
  assert.equal(hl.display, '> 30d');
});

test('half-life requires a baseline and a late observation for the open-ended result', () => {
  assert.equal(computeHalfLife([{ id: '3h', total: 5, survival: 1 }]).display, 'no data');
  assert.equal(computeHalfLife([{ id: '1h', total: 5, survival: 1 }]).display, 'no data');
});

test('computeDexLifeTable flags small sample DEXs below threshold', () => {
  const tokens = [];
  for (let i = 0; i < 30; i += 1) {
    tokens.push({
      dexId: 'pump-fun',
      dexName: 'Pump.fun',
      cohortId: i < 15 ? '1h' : '1d',
      cohortMinHours: i < 15 ? 1 : 24,
      status: i < 10 ? 'alive' : 'dead',
      liquidityUsd: 1000,
      volume24h: 100,
    });
  }
  for (let i = 0; i < 5; i += 1) {
    tokens.push({
      dexId: 'orca',
      dexName: 'Orca',
      cohortId: '1h',
      cohortMinHours: 1,
      status: 'alive',
      liquidityUsd: 10000,
      volume24h: 5000,
    });
  }

  const table = computeDexLifeTable(tokens, COHORTS, 30);
  assert.equal(table[0].dexId, 'pump-fun');
  assert.equal(table[0].smallSample, false);
  assert.equal(table[1].dexId, 'orca');
  assert.equal(table[1].smallSample, true);
  assert.equal(table[1].halfLife.display, 'small sample');
});

test('selectSurvivors and selectRecentlyDeparted filter exact windows', () => {
  const tokens = [
    { mint: 'S1', name: 'Old', symbol: 'OLD', cohortMinHours: 336, cohortMaxHours: 720, ageHours: 500, status: 'alive', liquidityUsd: 8000 },
    { mint: 'S2', name: 'DeadOld', symbol: 'DO', cohortMinHours: 336, cohortMaxHours: 720, ageHours: 600, status: 'dead', liquidityUsd: 100 },
    { mint: 'D1', name: 'Gone', symbol: 'GONE', cohortMinHours: 24, cohortMaxHours: 48, ageHours: 30, status: 'dead', volume24h: 80, fdvUsd: 5000, liquidityUsd: 200 },
  ];
  assert.equal(selectSurvivors(tokens, 5).length, 1);
  assert.equal(selectSurvivors(tokens, 5)[0].symbol, 'OLD');
  const departed = selectRecentlyDeparted(tokens, 5);
  assert.equal(departed.totalInWindow, 1);
  assert.equal(departed.items[0].symbol, 'GONE');
});

test('extractOhlcvSummary extracts peak hourly volume and last trade time', () => {
  const nowMs = Date.parse('2026-12-14T12:00:00Z');
  const sixHoursAgo = Math.floor(Date.parse('2026-12-14T06:00:00Z') / 1000);
  const tenHoursAgo = Math.floor(Date.parse('2026-12-14T02:00:00Z') / 1000);
  const res = extractOhlcvSummary(
    {
      data: {
        attributes: {
          ohlcv_list: [
            [sixHoursAgo, 1, 2, 0.5, 0.8, 1200],
            [tenHoursAgo, 0.5, 3, 0.4, 1, 9500],
          ],
        },
      },
    },
    nowMs
  );
  assert.equal(res.peakHourlyVolumeUsd, 9500);
  assert.equal(res.lastTradeHoursAgo, 6);
});

test('computeCohortStats calculates exact percentages and medians', () => {
  const tokens = [
    { status: 'alive', ageHours: 2, liquidityUsd: 10000, volume24h: 3000 },
    { status: 'dead', ageHours: 1.5, liquidityUsd: 200, volume24h: 20 },
  ];
  const stats = computeCohortStats(tokens, COHORTS[0]);
  assert.equal(stats.survivalPct, 50);
  assert.equal(stats.medianAgeHours, 1.8);
});
