# Lifespan

*How long does a Solana token live?*

Lifespan publishes an hourly edition about activity in new Solana pools. Open the report to see which age groups still trade, how launchpads compare, and what the sampled mint accounts say about token authorities. Built for the **Analytics, Data & Media** track of the Long Tail hackathon (CoinGecko API × Superteam).

[Read the live report](https://lifespan-solana.pages.dev) · [Methodology](https://lifespan-solana.pages.dev/methodology.html) · [Report JSON](https://lifespan-api.bsvk-news-ai-cloud.workers.dev/report) · [Demo video](https://youtu.be/35DBPZ0EpsU)

**Built from 1 Dec 2026 onward.**

## Reading an edition

The survival curve measures the share of each age group that is still being traded (*Alive*), with a 95% Wilson confidence interval per point. Switch to the stacked chart to see where the rest of the sample falls. The half-life is the age at which that share falls to half of the 1-hour rate. Each point represents a different group of mints. The age of the selected pool serves as a proxy for token age.

The launchpad table shows sample sizes and flags small groups. *Survivors* highlights active pools aged 7–30 days. *Recently departed* shows pools aged 1–3 days that meet the *Dead* definition at collection time. The exact moment activity stopped is unknown. Readers can choose a daily archive or download the current report as a 1080 × 1350 PNG.

## How CoinGecko API is used

The Worker calls `GET /onchain/pools/megafilter` on the CoinGecko Pro API. It sends the server-side `x-cg-pro-api-key` header, filters to Solana, and passes a narrow creation-age window for each of eleven age points (1h, 3h, 6h, 12h, 1d, 2d, 3d, 5d, 7d, 14d, 30d; for example pools created 24–26 hours ago). Each request includes base token and DEX metadata. The Worker reads up to three pages of 20 pools per window, newest first.

Rows need a creation time, liquidity, and 6-hour and 24-hour volume and transaction counts. When a mint appears in multiple eligible pools, its highest-liquidity pool represents it. Status is about trading activity in the **last 6 hours**: at least 10 trades and $500 of volume is *Alive*; at most 1 trade or under $25 of volume is *Dead*; anything in between is *Fading*. Liquidity is not required, because launchpad bonding-curve pools report little reserve while trading.

For up to three entries in *Recently departed*, the Worker also requests hourly OHLCV candles from `/onchain/networks/solana/pools/{address}/ohlcv/hour`. The latest nonzero-volume candle and peak hourly volume describe observed trading in the returned history. Newest-first sampling favors younger pools within each window, and removed pools can disappear from the index. The report is a sample and offers no price forecast. [Data provided by CoinGecko](https://www.coingecko.com)

## Token check

Paste any Solana mint into the page (or open `https://lifespan-solana.pages.dev/?mint=<address>`). The Worker endpoint `GET /lookup?mint=` reads the token's pools from CoinGecko (`/onchain/networks/solana/tokens/{mint}/pools`), sums the last 6 hours of trades and volume across them, applies the same Alive / Fading / Dead rule, and compares the token with the age point closest to its age in the latest edition.

## How Solana is used

Each hourly run picks three evenly spaced mints from each nonempty age group and reads them with confirmed `getMultipleAccounts` calls (ten accounts per call). The Worker reads `mintAuthority`, `freezeAuthority` and the token program from `jsonParsed` mint accounts. A null authority means it has been revoked. It groups resolved mints by authority status and computes the share that is still *Alive* in each group. Finding so far: nearly every new launchpad token already has its mint authority revoked, so a revoked authority alone no longer separates survivors from the rest.

The small sample fits the public RPC batch limit. An empty group has no measured rate, and a failed RPC lookup remains unresolved. An observed gap describes this snapshot only. The deployment uses the keyless [PublicNode Solana mainnet endpoint](https://solana.publicnode.com/).

## Run locally

Use Node.js 22.19 or later, npm and any static web server. From the repository root, install the locked Worker dependencies and run the tests.

```sh
npm --prefix cloud ci
npm --prefix cloud test
python -m http.server 8926 --bind 127.0.0.1 --directory app
```

Open the [local report with the live API](http://127.0.0.1:8926/?api=https://lifespan-api.bsvk-news-ai-cloud.workers.dev) or the [local methodology with the live API](http://127.0.0.1:8926/methodology.html?api=https://lifespan-api.bsvk-news-ai-cloud.workers.dev). This preview needs no local secret. To run the Worker locally in a second terminal, use the command below. Without a local CoinGecko credential, its health check and empty-state routes are available.

```sh
cd cloud
npx wrangler dev --local --port 8799 --test-scheduled
```

## Deployment and API

The static site lives in `app/` and has no build step. The Worker lives in `cloud/`. Its hourly UTC cron writes the latest edition to the `lifespan-data` KV namespace. The first available snapshot of a UTC day initializes the daily archive. A complete snapshot can repair an incomplete first edition. The daily trend uses archived measurements when at least two days have a measurable half-life.

| Endpoint | Response |
| --- | --- |
| [GET /health](https://lifespan-api.bsvk-news-ai-cloud.workers.dev/health) | Worker status and configured bindings |
| [GET /report](https://lifespan-api.bsvk-news-ai-cloud.workers.dev/report) | Latest edition with cohorts, DEX rows, authority groups, highlights and collection warnings |
| [GET /days](https://lifespan-api.bsvk-news-ai-cloud.workers.dev/days) | Available UTC archive dates |
| [GET /day/2026-12-14](https://lifespan-api.bsvk-news-ai-cloud.workers.dev/day/2026-12-14) | Example daily archive with aggregate statistics |

For your own deployment, create a KV namespace, set its ID for `LIFESPAN_KV` in `cloud/wrangler.toml`, deploy the Worker, and enter the CoinGecko Pro key at Wrangler's interactive secret prompt. The required binding name is documented in [.env.example](.env.example). The published Worker already has this secret.

```sh
cd cloud
npx wrangler deploy
npx wrangler secret put CG_KEY
```

The maintainer can trigger the published Worker once from the repo root with `./cloud/run-once.ps1` in PowerShell 7. The script creates a temporary authorization secret, runs the collector and removes the temporary secret. Set `PROD_API_BASE` in `app/config.js` for your own Worker. To deploy the official frontend to classic Cloudflare Pages, run this from the repository root after installing dependencies.

```powershell
.\cloud\node_modules\.bin\wrangler.cmd pages deploy app --project-name lifespan-solana --branch main --force
```

## Screenshots

Production edition from 14 December 2026. The current report updates hourly. [Data provided by CoinGecko](https://www.coingecko.com)

![Desktop edition with the headline, sample size and cohort chart](docs/report-desktop.png)

| Samsung Galaxy S10+ | Cohort distribution |
| --- | --- |
| <img src="docs/report-phone.png" alt="Live report on a physical Samsung phone" width="300"> | <img src="docs/cohort-breakdown.png" alt="Stacked distribution of Alive, Fading and Dead pools" width="680"> |

![Public methodology page explaining data sources and classification](docs/methodology.png)
