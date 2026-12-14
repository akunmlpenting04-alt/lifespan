// Production Worker URL (deployed in Checklist #4).
export const PROD_API_BASE = 'https://lifespan-api.bsvk-news-ai-cloud.workers.dev';
export const LOCAL_API_BASE = 'http://127.0.0.1:8799';

export function resolveApiBase() {
  try {
    const params = new URLSearchParams(window.location.search);
    const override = params.get('api');
    if (override) {
      const parsed = new URL(override);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return override.replace(/\/+$/, '');
      }
    }
  } catch {
    // Ignore malformed query overrides and fall back safely.
  }

  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host === '') {
    return LOCAL_API_BASE;
  }
  return PROD_API_BASE;
}

// Mirrors cloud/config.js so the Methodology page remains accurate even before the first live run.
export const STATIC_METHODOLOGY = {
  thresholds: {
    alive: { txns6hMin: 10, volume6hMin: 500 },
    dead: { txns6hMaxInclusive: 1, volume6hMaxExclusive: 25 },
    window: 'h6',
    minDexSample: 30,
  },
  cohorts: [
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
  ],
  sampling: {
    pagesPerCohort: 3,
    perPage: 20,
    solanaSamplePerCohort: 3,
    enrichDepartedOhlcvCount: 3,
  },
  halfLifeDefinition:
    'Age at which survival falls to 50% of the 1-hour survival rate, interpolated linearly between age points. Reports "> 30d" if it never falls that far.',
  limitations: [
    'Snapshot sample: up to 3 pages (60 pools) per age point from CoinGecko megafilter, newest-first inside a narrow creation window (for example pools created 24-26 hours ago). It is a sample, not every token on Solana.',
    'Alive / Fading / Dead describe trading activity in the last 6 hours, not price. For tokens younger than 6 hours the window covers their whole life so far.',
    'Survivorship bias: pools already pruned from on-chain indexes do not appear, so true survival may be lower than measured.',
    'Classification thresholds are editorial choices by Lifespan and are published here and in the /report JSON.',
    'Small samples carry wide uncertainty; each age point shows a 95% Wilson confidence interval.',
    'Mint and freeze authority are read on-chain for a small sample per age point; they show correlation, not causation.',
    'Half-life is the age at which survival falls to 50% of the 1-hour survival rate, interpolated linearly between age points.',
    'No price predictions and not financial advice.',
  ],
};

