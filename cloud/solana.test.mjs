import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAuthorityComparison,
  parseMintAccountInfo,
  resolveSolanaRpc,
  selectAuthoritySample,
} from './solana.js';

test('uses the public keyless Solana mainnet endpoint', () => {
  assert.equal(resolveSolanaRpc().url, 'https://api.mainnet-beta.solana.com');
});

test('parseMintAccountInfo handles revoked, active, Token-2022, and missing accounts', () => {
  const revoked = parseMintAccountInfo({
    owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
    data: {
      program: 'spl-token',
      parsed: {
        type: 'mint',
        info: { mintAuthority: null, freezeAuthority: null, decimals: 6, supply: '1000000' },
      },
    },
  });
  assert.equal(revoked.found, true);
  assert.equal(revoked.mintAuthorityRevoked, true);
  assert.equal(revoked.freezeAuthorityRevoked, true);
  assert.equal(revoked.bothRevoked, true);

  const active = parseMintAccountInfo({
    owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
    data: {
      program: 'spl-token-2022',
      parsed: {
        type: 'mint',
        info: { mintAuthority: 'Auth1111', freezeAuthority: null, decimals: 9, supply: '500' },
      },
    },
  });
  assert.equal(active.found, true);
  assert.equal(active.mintAuthorityRevoked, false);
  assert.equal(active.freezeAuthorityRevoked, true);
  assert.equal(active.bothRevoked, false);
  assert.equal(active.program, 'spl-token-2022');

  const missing = parseMintAccountInfo(null);
  assert.equal(missing.found, false);
  assert.equal(missing.mintAuthorityRevoked, null);
});

test('selectAuthoritySample distributes picks evenly across a cohort', () => {
  const map = new Map([
    [
      '1-3h',
      Array.from({ length: 10 }, (_, i) => ({ mint: `MINT_${i}`, cohortId: '1-3h' })),
    ],
  ]);
  const sample = selectAuthoritySample(map, 5);
  assert.equal(sample.length, 5);
  assert.deepEqual(
    sample.map((t) => t.mint),
    ['MINT_1', 'MINT_3', 'MINT_5', 'MINT_7', 'MINT_9']
  );
});

test('computeAuthorityComparison calculates survival rates and delta accurately', () => {
  const tokens = [
    { mint: 'R1', cohortId: '24-48h', cohortLabel: '24–48h', cohortMinHours: 24, status: 'alive' },
    { mint: 'R2', cohortId: '24-48h', cohortLabel: '24–48h', cohortMinHours: 24, status: 'dead' },
    { mint: 'A1', cohortId: '24-48h', cohortLabel: '24–48h', cohortMinHours: 24, status: 'dead' },
    { mint: 'A2', cohortId: '24-48h', cohortLabel: '24–48h', cohortMinHours: 24, status: 'dead' },
    { mint: 'U1', cohortId: '24-48h', cohortLabel: '24–48h', cohortMinHours: 24, status: 'alive' },
  ];
  const map = new Map([
    ['R1', { found: true, mintAuthorityRevoked: true, freezeAuthorityRevoked: true, bothRevoked: true, program: 'spl-token' }],
    ['R2', { found: true, mintAuthorityRevoked: true, freezeAuthorityRevoked: false, bothRevoked: false, program: 'spl-token-2022' }],
    ['A1', { found: true, mintAuthorityRevoked: false, freezeAuthorityRevoked: false, bothRevoked: false, program: 'spl-token' }],
    ['A2', { found: true, mintAuthorityRevoked: false, freezeAuthorityRevoked: true, bothRevoked: false, program: 'spl-token' }],
  ]);

  const cmp = computeAuthorityComparison(tokens, map, 'solana-mainnet-public');
  assert.equal(cmp.resolvedCount, 4);
  assert.equal(cmp.unresolvedCount, 1);
  assert.equal(cmp.revoked.survivalPct, 50);
  assert.equal(cmp.active.survivalPct, 0);
  assert.equal(cmp.deltaPctPoints, 50);
  assert.equal(cmp.programs['spl-token'], 3);
  assert.equal(cmp.programs['spl-token-2022'], 1);
  assert.equal(cmp.smallSample, true);
});
