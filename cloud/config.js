export const COINGECKO_BASE = 'https://pro-api.coingecko.com/api/v3';
export const NETWORK = 'solana';
export const PUBLIC_SOLANA_RPC = 'https://api.mainnet-beta.solana.com';
export const FALLBACK_SOLANA_RPC = 'https://solana-rpc.publicnode.com';
export const CACHE_CONTROL_PUBLIC = 'public, max-age=300';
export const CACHE_CONTROL_ARCHIVE = 'public, max-age=3600';

export const KV_KEYS = {
  latest: 'latest',
  dayPrefix: 'day-',
};

/**
 * Age points. Each cohort is a NARROW creation-time window just after a target age
 * (e.g. pools created 24-26 hours ago), so every sampled token in a cohort has almost the same age.
 * Midpoints are used for linear half-life interpolation.
 */
export const COHORTS = [
  { id: '1h', label: '1h', minHours: 1, maxHours: 2, midpointHours: 1.5 },
  { id: '3h', label: '3h', minHours: 3, maxHours: 4, midpointHours: 3.5 },
  { id: '6h', label: '6h', minHours: 6, maxHours: 7, midpointHours: 6.5 },
  { id: '12h', label: '12h', minHours: 12, maxHours: 13, midpointHours: 12.5 },
  { id: '1d', label: '1d', minHours: 24, maxHours: 26, midpointHours: 25 },
  { id: '2d', label: '2d', minHours: 48, maxHours: 51, midpointHours: 49.5 },
  { id: '3d', label: '3d', minHours: 72, maxHours: 76, midpointHours: 74 },
  { id: '5d', label: '5d', minHours: 120, maxHours: 126, midpointHours: 123 },
  { id: '7d', label: '7d', minHours: 168, maxHours: 176, midpointHours: 172 },
  { id: '14d', label: '14d', minHours: 336, maxHours: 352, midpointHours: 344 },
  { id: '30d', label: '30d', minHours: 720, maxHours: 744, midpointHours: 732 },
];

/**
 * Single source of truth for token classification thresholds.
 * Exposed verbatim inside /report.methodology so the Methodology page always matches live code.
 */
export const THRESHOLDS = {
  // "Alive" means the token is still being traded right now: activity in the last 6 hours.
  // Liquidity is NOT required, because launchpad bonding-curve pools report little or no reserve while trading.
  alive: {
    txns6hMin: 10,
    volume6hMin: 500,
  },
  // "Dead" means essentially nobody traded it in the last 6 hours.
  dead: {
    txns6hMaxInclusive: 1,
    volume6hMaxExclusive: 25,
  },
  window: 'h6',
  minDexSample: 30,
  minDexCohortSample: 5,
};

/**
 * Sampling & Cloudflare Workers Free Tier budget settings.
 * Workers Free allows 50 subrequests per invocation (including KV reads/writes).
 * Default budget: 30 megafilter + 1 Solana batch RPC + 6 OHLCV + <=4 KV = <=42 subrequests.
 */
export const SAMPLING = {
  pagesPerCohort: 3,
  perPage: 20,
  requestDelayMs: 120,
  enrichDepartedOhlcvCount: 3,
  solanaSamplePerCohort: 3,
  solanaBatchSize: 100,
  holderSamplePerCohort: 2,
  holderBatchSize: 8,
  maxRetries: 1,
  maxSubrequests: 46,
  maxSurvivors: 8,
  maxDeparted: 8,
  maxDexRows: 16,
  maxTrendDays: 60,
};

export const DEX_LABELS = {
  'pump-fun': 'Pump.fun',
  pumpswap: 'PumpSwap',
  raydium: 'Raydium',
  'raydium-clmm': 'Raydium CLMM',
  'raydium-cp': 'Raydium CP',
  'raydium-launchpad': 'Raydium LaunchLab',
  meteora: 'Meteora',
  'meteora-dlmm': 'Meteora DLMM',
  'meteora-damm-v2': 'Meteora DAMM v2',
  'meteora-dbc': 'Meteora DBC',
  orca: 'Orca',
  jupiter: 'Jupiter',
  moonshot: 'Moonshot',
  launchlab: 'LaunchLab',
  boop: 'Boop',
};

export const LIMITATIONS = [
  'Snapshot sample: up to 3 pages (60 pools) per age point from CoinGecko megafilter, newest-first inside a narrow creation window (for example pools created 24-26 hours ago). It is a sample, not every token on Solana.',
  'Alive / Fading / Dead describe trading activity in the last 6 hours, not price. For tokens younger than 6 hours the window covers their whole life so far.',
  'Survivorship bias: pools already pruned from on-chain indexes do not appear, so true survival may be lower than measured.',
  'Classification thresholds are editorial choices by Lifespan and are published here and in the /report JSON.',
  'Small samples carry wide uncertainty; each age point shows a 95% Wilson confidence interval.',
  'Mint and freeze authority are read on-chain for a small sample per age point; they show correlation, not causation.',
  'Half-life is the age at which survival falls to 50% of the 1-hour survival rate, interpolated linearly between age points.',
  'No price predictions and not financial advice.',
];
