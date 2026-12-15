# Lifespan

*How long does a Solana token live?*

Lifespan publishes an hourly edition about activity in new Solana pools. Open the report to see which age groups still trade, how launchpads compare, and what Solana itself says about the sampled tokens: how concentrated their holders are and whether their authorities are revoked. Built for the **Analytics, Data & Media** track of the Long Tail hackathon (CoinGecko API × Superteam).

[Read the live report](https://lifespan-solana.pages.dev) · [Methodology](https://lifespan-solana.pages.dev/methodology.html) · [Report JSON](https://lifespan-api.bsvk-news-ai-cloud.workers.dev/report) · [Demo video](https://youtu.be/2mDuNJvGyOc)

**Built from 1 Dec 2026 onward.**

## Reading an edition

The survival curve measures the share of each age group that is still being traded (*Alive*), with a 95% Wilson confidence interval per point. Switch to the stacked chart to see where the rest of the sample falls. The half-life is the age at which that share falls to half of the 1-hour rate. Each point represents a different group of mints. The age of the selected pool serves as a proxy for token age.

The launchpad table shows sample sizes and flags small groups. *Survivors* highlights active pools aged 7–30 days. *Recently departed* shows pools aged 1–3 days that meet the *Dead* definition at collection time. The exact moment activity stopped is unknown. Readers can choose a daily archive or download the current report as a 1080 × 1350 PNG.

## How CoinGecko API is used

The Worker calls `GET /onchain/pools/megafilter` on the CoinGecko Pro API. It sends the server-side `x-cg-pro-api-key` header, filters to Solana, and passes a narrow creation-age window for each of eleven age points (1h, 3h, 6h, 12h, 1d, 2d, 3d, 5d, 7d, 14d, 30d; for example pools created 24–26 hours ago). Each request includes base token and DEX metadata. The Worker reads up to three pages of 20 pools per window, newest first.

Rows need a creation time, liquidity, and 6-hour and 24-hour volume and transaction counts. When a mint appears in multiple eligible pools, its highest-liquidity pool represents it. Status is about trading activity in the **last 6 hours**: at least 10 trades and $500 of volume is *Alive*; at most 1 trade or under $25 of volume is *Dead*; anything in between is *Fading*. Liquidity is not required, because launchpad bonding-curve pools report little reserve while trading.

For up to three entries in *Recently departed*, the Worker also requests hourly OHLCV candles from `/onchain/networks/solana/pools/{address}/ohlcv/hour`. The latest nonzero-volume candle and peak hourly volume describe observed trading in the returned history. Newest-first sampling favors younger pools within each window, and removed pools can disappear from the index. The report is a sample and offers no price forecast. [Data provided by CoinGecko](https://www.coingecko.com)

## Token check

Paste any Solana mint into the page (try chips for BONK and tokens from the current report are offered) (or open `https://lifespan-solana.pages.dev/?mint=<address>`). The Worker endpoint `GET /lookup?mint=` reads the token's pools from CoinGecko (`/onchain/networks/solana/tokens/{mint}/pools`), sums the last 6 hours of trades and volume across them, applies the same Alive / Fading / Dead rule, and compares the token with the age point closest to its age in the latest edition.

## How Solana is used

Lifespan reads Solana directly through a Helius RPC endpoint (the key is a Worker secret, `HELIUS_KEY`; without it the Worker falls back to the public mainnet RPC).

**Where the supply sits.** Each hourly run takes two mints per age point and asks Solana for their 20 largest token accounts (`getTokenLargestAccounts`, sent as one JSON-RPC batch). A second batched `getMultipleAccounts` call reads who owns each account. An owner on the ed25519 curve is a wallet; an owner off the curve is a program-derived address, such as a pool vault or a launchpad bonding curve. From this the report gives, per mint, the share of supply still held by pools and bonding curves and the share of the *bought* supply (everything outside them) held by the 10 largest wallets. It reports how many new tokens were barely bought at all (95% or more still in the curve or pool), then splits the bought tokens at their median top-10 share and compares how many in each half are still trading. The off-curve check is implemented in `cloud/holders.js` without any SDK.

**Authorities and token program.** Three mints per age point are read with `getMultipleAccounts` (`jsonParsed`) for `mintAuthority`, `freezeAuthority`, supply and the token program (SPL Token or Token-2022). A null authority means it has been revoked. Finding so far: nearly every new launchpad token already has its mint authority revoked, so a revoked authority alone no longer separates survivors from the rest, which is why holder concentration is measured too.

**Token check.** `/lookup` reads the mint account (`getAccountInfo`) and its largest holders for any address a reader pastes, and shows mint/freeze/Token-2022 tags and the top-10 wallet share next to the CoinGecko trading data.

Samples are small (22 to 33 mints an hour), so each split is labelled as a signal, not proof. A failed RPC read stays unresolved instead of being guessed.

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
| [GET /report](https://lifespan-api.bsvk-news-ai-cloud.workers.dev/report) | Latest edition with cohorts, DEX rows, holder concentration, authority groups, highlights and collection warnings |
| [GET /lookup?mint=](https://lifespan-api.bsvk-news-ai-cloud.workers.dev/lookup?mint=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263) | One token: 6-hour activity across its pools, age, on-chain authorities, top-10 wallet share and the matching age point |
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

Production editions from 15 December 2026. The report updates hourly. [Data provided by CoinGecko](https://www.coingecko.com)

![Report hero: headline, 100-token cohort grid and key figures](docs/report-desktop.png)

| Phone | Survival curve with 95% band and half-life |
| --- | --- |
| <img src="docs/report-phone.png" alt="Live report on a phone" width="300"> | <img src="docs/cohort-breakdown.png" alt="Survival curve with confidence band and half-life callout" width="680"> |

![On-chain panel: where the supply sits, holder split and authorities read on Solana](docs/onchain.png)

![Launchpad comparison table with sorting and CSV download](docs/launchpads.png)

![Public methodology page explaining data sources and classification](docs/methodology.png)
