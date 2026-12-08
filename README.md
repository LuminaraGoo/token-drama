# Token Drama

**Who really made money on your coin?**

Paste any Solana token and get its episode: the cast (the dev, the main character who sold the top, the wallet that bought it, the bot, the whale, diamond and paper hands), the plot (price and holders over time), and the twist (cast wallets funded by the same address, read straight from Solana).

Every episode also plays as a 30-second vertical video on a pink laptop screen right on the page. Share it to X with one click (the link opens the episode and its video, with a card that names the token), or save it as an mp4 that is recorded in the browser, with no upload and no server rendering. The video has music: pick a track in `vibes.mp3` on the laptop desktop and it plays with the episode and goes into the mp4. All tracks are CC0, listed in [MUSIC-SOURCES.md](MUSIC-SOURCES.md).

Live: https://luminarago.xyz/drama/

Built for the **Long Tail Solana Hackathon** by Coingecko API × Superteam, track: **Consumer Apps**. Started from scratch during the hackathon: first commit on 2026-12-08.

Data by [Coingecko API](https://www.coingecko.com/en/api?utm_source=tokendrama&utm_medium=referral).

## How Coingecko API is used

- `GET /onchain/networks/solana/tokens/{address}?include=top_pools`: token, price, first pool
- `GET /onchain/networks/solana/tokens/{address}/info`: holders, top 10 share, dev wallet and dev holding, authorities
- `GET /onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}`: the price story
- `GET /onchain/networks/solana/tokens/{address}/top_traders` (Analyst): realized and unrealized PnL, buys, sells and average prices per wallet, sorted three ways, with address labels. This is where the cast comes from.
- `GET /onchain/networks/solana/tokens/{address}/top_holders` (Analyst): the whale
- `GET /onchain/networks/solana/tokens/{address}/holders_chart` (Analyst): holders over time
- `GET /onchain/networks/solana/trending_pools`: tokens trending right now

## How Solana is used

For every cast wallet, the server reads Solana directly: `getSignaturesForAddress` for wallet age and activity, `getTransaction` on its first transaction to find who funded it. Cast wallets with the same funder, or funding each other, become the plot twist.

## Run it

```bash
cp .env.example .env    # add your Coingecko key (optional: without it only public data)
node dev.mjs            # http://localhost:8787/drama/
npm test                # offline tests
```

On Cloudflare Pages, `functions/drama/api/[[path]].js` serves the API and the key lives in the project secrets, never in the browser.

Not financial advice. An episode is a record of what wallets did, not a judgement of people and not a recommendation.

## Deploy

```bash
./build-deploy.sh                                   # main site dist + /drama into deploy/public
npx wrangler pages deploy deploy/public --project-name luminarago --branch main
```

Secrets on the Pages project: `CG_API_KEY`, `CG_API_PLAN`, `SOLANA_RPC_URL`. The function keeps each episode under Cloudflare's 50 outgoing requests per visit (Solana calls are batched).
