import test from 'node:test';
import assert from 'node:assert/strict';
import { isOnCurve, computeHolderComparison } from './holders.js';

test('isOnCurve separates wallets from program-derived addresses', () => {
  assert.equal(isOnCurve('9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'), true);
  assert.equal(isOnCurve('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'), true);
  assert.equal(isOnCurve('Ce6TQqeHC9p8KetsN6JsjHK7UTZk7nasjjnr7XxXp9F1'), false);
  assert.equal(isOnCurve('not-base58!'), false);
});

test('computeHolderComparison splits at the median and compares survival', () => {
  const toks = [
    { mint: 'a', status: 'alive' }, { mint: 'b', status: 'alive' },
    { mint: 'c', status: 'dead' }, { mint: 'd', status: 'dead' },
  ];
  const m = new Map([
    ['a', { top10WalletPct: 10, top10OfCirculatingPct: 20, programHeldPct: 50 }], ['b', { top10WalletPct: 12, top10OfCirculatingPct: 20, programHeldPct: 40 }],
    ['c', { top10WalletPct: 40, top10OfCirculatingPct: 57, programHeldPct: 30 }], ['d', { top10WalletPct: 60, top10OfCirculatingPct: 75, programHeldPct: 20 }],
  ]);
  const r = computeHolderComparison(toks, m);
  assert.equal(r.resolvedCount, 4);
  assert.equal(r.medianTop10OfCirculatingPct, 38.5);
  assert.equal(r.medianProgramHeldPct, 35);
  assert.equal(r.spread.survivalPct, 100);
  assert.equal(r.concentrated.survivalPct, 0);
  assert.equal(r.deltaPctPoints, 100);
});

test('computeHolderComparison reports nothing when no mint was read', () => {
  const r = computeHolderComparison([{ mint: 'a', status: 'alive' }], new Map(), 'skipped');
  assert.equal(r.resolvedCount, 0);
  assert.equal(r.skipped, 'skipped');
});

test('tokens still held by the curve count as barely bought', () => {
  const r = computeHolderComparison([{ mint: 'a', status: 'dead' }, { mint: 'b', status: 'alive' }],
    new Map([['a', { top10WalletPct: 0, top10OfCirculatingPct: null, programHeldPct: 99.8 }], ['b', { top10WalletPct: 20, top10OfCirculatingPct: 30, programHeldPct: 10 }]]));
  assert.equal(r.barelyBought.total, 1);
  assert.equal(r.barelyBought.sharePct, 50);
  assert.equal(r.concentrated, undefined);
});
