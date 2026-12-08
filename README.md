<div align="center">

<img src="site/drama/favicon.svg" width="88" alt="Token Drama kitty">

# token drama ✦

**a reality show starring solana wallets**

*Paste any Solana token. See who really made money on it, who bought the top, and who's secretly the same person.*

[![live](https://img.shields.io/badge/live-luminarago.xyz%2Fdrama-ff5fb0?style=for-the-badge)](https://luminarago.xyz/drama/)
[![data](https://img.shields.io/badge/data-CoinGecko%20API-b79cff?style=for-the-badge)](https://www.coingecko.com/en/api?utm_source=tokendrama&utm_medium=referral)
[![chain](https://img.shields.io/badge/chain-Solana-2a1238?style=for-the-badge)](https://solana.com)
[![hackathon](https://img.shields.io/badge/Long%20Tail%20hackathon-Consumer%20Apps-ffb3d9?style=for-the-badge)](https://earn.superteam.fun)

<img src="site/drama/og.png" width="760" alt="Token Drama: who really made money on your coin?">

</div>

---

## `tokendrama.exe` ✦ what it is

Crypto charts tell you *what* happened. Token Drama tells you *who* did it.

Paste a Solana token and get its **episode**:

- **the cast**: the dev, the main character who sold the top, the wallet that bought the top, the bot, the whale, diamond hands, paper hands. Every role is a real wallet with real numbers.
- **the plot**: price and holders over time, with the peak and the fall.
- **the plot twist**: wallets that are secretly connected, read straight from the Solana blockchain. If the chain has no secret, the twist comes from the numbers instead (bots out-earning every human, a winner who never bought on a DEX, a dev who already cashed out).
- **the verdict**: the whole episode in a few lines and one picture you can copy into an X post.
- **the video**: a 30-second 4:5 episode with music, playing on a pink laptop, shareable to X in one click or saved as an mp4 made right in your browser.

Plus three reasons to come back:

- **drama of the day**: the juiciest episode rolled today, at the top of the page.
- **your season**: paste your own wallet and see the roles you played across every Solana token you traded.
- **battles**: two tokens side by side, eight rounds, one winner: the messier show.

Live at **https://luminarago.xyz/drama/**, light and dark, on desktop and phones.

<div align="center">
<img src="docs/screens/hero-light.png" width="49%" alt="the start page, light">
<img src="docs/screens/hero-dark.png" width="49%" alt="the start page, dark">
</div>

---

## `episode.mp4` ✦ a tour

### the video, on a laptop

Every episode plays as a short video on the laptop screen. The desk icons open little apps: `my bags`, `alpha.txt`, `dms`, `wishlist`, `trash`, and `vibes.mp3`, an iPod that picks the soundtrack. The music goes into the recorded mp4 too. All tracks are CC0 (see [MUSIC-SOURCES.md](MUSIC-SOURCES.md)).

<div align="center"><img src="docs/screens/video.png" width="720" alt="the episode video on the pink laptop"></div>

### the plot, and where each wallet bought and sold

Tap a cast card and the chart shows where that wallet bought and sold on average (CoinGecko top traders data).

<div align="center"><img src="docs/screens/chart-focus.png" width="720" alt="the price chart with a wallet's average buy and sell"></div>

### the cast

Each card links the wallet to Solscan and the token to CoinGecko's GeckoTerminal, where every trade can be filtered by that wallet.

<div align="center"><img src="docs/screens/cast.png" width="860" alt="the cast cards"></div>

### the verdict, as one picture

One tap draws the whole cast and the verdict as a PNG. Copy it and paste it straight into a post.

<div align="center"><img src="docs/screens/picture.png" width="760" alt="the episode picture"></div>

### your season

Paste a wallet instead of a token. CoinGecko's wallet PnL gives every Solana token it traded; Token Drama turns that into roles (main character, bought the top, free bag, diamond hands, paper hands, cannot stop clicking) and a persona for the whole season.

<div align="center"><img src="docs/screens/season.png" width="760" alt="a wallet's season"></div>

### battles

Type `A vs B` in the box, or use "battle it against" on any episode.

<div align="center"><img src="docs/screens/battle.png" width="640" alt="two tokens in a battle, dark theme"></div>

### on a phone

On a phone, "share video" opens the phone's own share sheet with the mp4, so it goes to X, Telegram or anywhere else in two taps.

<div align="center"><img src="docs/screens/phone.png" width="300" alt="an episode on a phone, dark theme"></div>

---

## `coingecko_api.txt` ✦ how the CoinGecko API is used

Token Drama is built on the CoinGecko API (Analyst plan) and uses it for everything except the raw chain reads. Ten endpoints, each with a job in the story:

| endpoint | what the show gets from it |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | the token, its price and FDV, its first pool (the episode's start date) |
| `GET /onchain/networks/solana/tokens/{address}/info` | holder count, top 10 share, **the dev wallet and how much it still holds**, mint and freeze authority |
| `GET /onchain/networks/solana/tokens/{address}/ohlcv/{timeframe}` | the price story, paged back to the first pool so old tokens get their real peak |
| `GET /coins/{id}/market_chart?days=max` | the full daily history for tokens older than six months that have a coin page |
| `GET /onchain/networks/solana/tokens/{address}/top_traders` | **the cast**: realized and unrealized PnL, buys, sells, average buy and sell price per wallet, with address labels. Called three ways (by PnL, by buys, by balance) to find winners, bagholders, bots, diamond and paper hands |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | **the whale**, plus the 40 wallets searched for hidden bundles |
| `GET /onchain/networks/solana/tokens/{address}/holders_chart` | holders over time: when the crowd arrived and when it left |
| `GET /onchain/wallets/{address}/pnl?networks=solana` | **your season**: every Solana token a wallet traded, with its PnL, in one call |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | token pictures for the season cards, up to 30 in one call |
| `GET /onchain/networks/solana/trending_pools` | the trending row, and the tokens the site rolls by itself for drama of the day |

The page also links back to CoinGecko: every cast card has a **CoinGecko ↗** button to the token on GeckoTerminal, and the X share card names the token through the same API.

The key never reaches the browser. It lives in the Cloudflare Pages secrets and only the server function talks to CoinGecko.

## `solana.txt` ✦ what is read from the chain

The plot twist comes from Solana itself, through plain JSON-RPC (batched, so one visit stays inside Cloudflare's 50 outgoing requests):

- **wallet age and activity**: `getSignaturesForAddress`, paged.
- **who funded a wallet**: `getTransaction` on its very first transaction, then the first SOL transfer into it.
- **the dev's footprint**: for a fresh deployer wallet, everyone it sent SOL or this token to.
- **bundles**: the first funders of the top 40 holders. Three or more holders funded by the same wallet is a twist; a busy wallet (an exchange) is not.
- **cosigned transactions**: two cast wallets that signed the same transaction.

## `how_it_works.png` ✦ the pieces

```mermaid
flowchart LR
  U([you paste a token or a wallet]) --> P[page<br/>site/drama]
  P -->|/drama/api/episode| F[Cloudflare Pages Function]
  P -->|/drama/api/wallet| F
  P -->|/drama/api/daily| F
  F --> CG[(CoinGecko API<br/>onchain + core)]
  F --> RPC[(Solana RPC)]
  F --> KV[(Cloudflare KV<br/>today's episodes)]
  F -->|episode JSON| P
  P --> V[video on canvas<br/>music, mp4 in the browser]
  P --> I[verdict picture<br/>PNG on canvas]
```

| file | job |
|---|---|
| [`lib/episode.mjs`](lib/episode.mjs) | builds one episode: CoinGecko calls, Solana forensics, the request budget |
| [`lib/story.mjs`](lib/story.mjs) | pure functions: the cast, the storyline, the twists, the wallet season. Every sentence is built from a number that was fetched |
| [`lib/solana.mjs`](lib/solana.mjs) | batched RPC, wallet forensics, dev footprint, bundles, cosigned transactions |
| [`lib/wallet.mjs`](lib/wallet.mjs) | your season |
| [`lib/daily.mjs`](lib/daily.mjs) | drama of the day: the drama score, KV storage, background warm-up of trending tokens |
| [`site/drama/video.js`](site/drama/video.js) | the 4:5 episode video on a canvas, recorded with MediaRecorder |
| [`site/drama/card.js`](site/drama/card.js) | the verdict picture |
| [`site/drama/desk.js`](site/drama/desk.js) | the laptop desk apps and the iPod |
| [`functions/drama/`](functions/drama) | the Cloudflare Pages Function and the share card middleware |

## `run_it.bat` ✦ run it yourself

```bash
cp .env.example .env    # add your CoinGecko key (without one, only public data shows)
node dev.mjs            # http://localhost:8787/drama/
npm test                # offline tests
```

Deploy (Cloudflare Pages):

```bash
./build-deploy.sh
npx wrangler pages deploy deploy/public --project-name luminarago --branch main
```

Secrets on the Pages project: `CG_API_KEY`, `CG_API_PLAN`, `SOLANA_RPC_URL`. The KV namespace for drama of the day is bound in [`wrangler.toml`](wrangler.toml).

## `fine_print.txt` ✦

- Every number comes from CoinGecko onchain data and the Solana blockchain at the time of the episode. Nothing is guessed, and when something can't be proven the episode says so.
- Wallets are addresses, not people we know. An episode is a story about what happened, not a judgement of anyone and **not financial advice**.

<div align="center">

---

made by [@LuminaraGo](https://x.com/LuminaraGo) for the **Long Tail Solana Hackathon** by CoinGecko API × Superteam · track: Consumer Apps

data by [CoinGecko API](https://www.coingecko.com/en/api?utm_source=tokendrama&utm_medium=referral) · wallets read from Solana

</div>
