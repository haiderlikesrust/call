# Loudr

A pump.fun launchpad. Anyone can launch a coin here; it goes live on pump.fun against SOL, with its own fee-sharing vault that pays the launchpad wallet pump.fun's creator fee on every buy and sell (0.3% of each trade in Dec 2026). That fee is claimed in SOL, swapped to USDC, and paid to the holders who talk the coin up on two channels: **callouts on pump.fun** (left) and **theses on FOMO** (right). The channel with more voices on a coin is paid more per post. Some of every fee buys the coin back and burns it, and a share goes to the voices of the platform coin.

(Formerly Holler, a pump.fun launchpad that paid pump.fun callers only, then Tug for a few days on Meteora. Coins launched then keep working: see "Coins from before".)

## Run

```
npm install
npm run build
npm start                    # http://127.0.0.1:8787, demo coins until .env is filled
npm test                     # reward maths, the two channels, money accounting, engine, rolling updates
npm run doctor               # read-only check of your setup
npm run meteora:setup        # only for the Meteora era: shows or creates a Meteora config (not needed to launch)
```

Modes: **demo** (no `LAUNCHPAD_SECRET_KEY` outside production, or `DEMO=true`), **dry-run** (real coins and posts, nothing sent; launches open once the key is set), **live** (`LIVE_PAYOUTS=true` plus the key).

## How the money moves

```
pump.fun's creator fee on every buy and sell (SOL)   into the coin's own fee-sharing vault
  '- all of it  ->  launchpad wallet, claimed per coin
                   |- PLATFORM_PCT (30%)  -> credited to the platform coin
                   '- the rest            -> swapped SOL -> USDC through Jupiter
                                             |- CALLER_PCT share -> the coin's reward pot (USDC), both channels
                                             '- BURN_PCT share   -> buys the coin back, burns it
```

* **pump.fun.** Every coin is created with pump.fun's `create_v2`, paired with SOL, in the same transaction as its own fee-sharing config (whose only shareholder is the launchpad wallet), the launcher's optional first buy and the launch fee ([`server/launchpad/build.ts`](server/launchpad/build.ts)). The creator fee is pump.fun's to set; the site reads it from pump.fun's fee settings every hour and shows it. When the curve completes, pump.fun moves the coin to PumpSwap and the creator fee keeps arriving in the same vault.
* **Meteora (Dec 8 to Dec 11, 2026).** Coins launched in that window were created on Meteora's Dynamic Bonding Curve under one config key (`npm run meteora:setup`, [`server/launchpad/meteora.ts`](server/launchpad/meteora.ts)): a flat `TRADE_FEE_BPS` fee from the first trade, collected in SOL, with the launchpad wallet as the fee claimer and nothing for the pool-creator role. The supply is fixed and the metadata immutable. When the curve completes, the coin moves to a Meteora DAMM v2 pool at the same fee, with **all of its liquidity locked for good** in a position the launchpad wallet owns, so its fees keep coming and nobody can pull the pool.
* All coins share one wallet. `server/launchpad/registry.ts` keeps them apart: a coin can only swap the SOL its own claims brought in, and only pay out the USDC its own swaps made. SOL in a swap is written down before it is sent, so it is never swapped twice; USDC counts once the swap confirms.
* The platform coin (`PLATFORM_MINT`) is launched through the site like any other. It keeps all of its own fees and is credited `PLATFORM_PCT` of everyone else's. Until it is set, those shares wait in the wallet.
* Every claim, swap, payout and burn is measured from its own confirmed transaction. Every signature is saved before broadcast and retried only once its blockhash is provably dead, so a crash cannot pay twice. A fee claim is simulated first and refused unless it brings the fees into the wallet as SOL. Jupiter swaps are simulated and refused if they would change any token account's authority, spend more than allowed or return less than quoted.

## The two channels

| | Left | Right |
|---|---|---|
| Where | a callout on the coin's pump.fun page | a thesis on the coin in the FOMO app |
| Read from | pump.fun's holder feed ([docs/PUMPFUN_CALLOUTS.md](docs/PUMPFUN_CALLOUTS.md)) | gmgn's list, `platforms=fomo` ([docs/FOMO_THESES.md](docs/FOMO_THESES.md)) |
| A repeat post | an update on the wallet's one callout | a new thesis with its own id |
| Followers | pump.fun's, `MIN_FOLLOWERS` | FOMO's as gmgn last saw them, `FOMO_MIN_FOLLOWERS` |

Both are judged by the same rules, from the same pot. The holding always comes from the chain; what pump.fun, FOMO or gmgn say a wallet holds is never used.

**The gain.** A voice is one account with a post that counted (holding, in line or paid) in the last `SIDE_WINDOW_HOURS`, however often it posted. Per coin:

```
gain(channel) = 1 + SIDE_SWING x (mine - theirs) / (mine + theirs)      each side counted with SIDE_PRIOR extra voices
```

Level channels are both paid at 1x. With the default swing of 0.5, a channel with every voice approaches 1.5x and the other 0.5x; the two gains always add up to 2. A post's gain is locked when its hold ends. While FOMO cannot be read (or `FOMO_ENABLED=false`), every gain is 1x: pump.fun callers are never paid more just because the other channel could not be heard.

## The reward

```
reward = coin's reward pot x 2.5% x min(1, 0.2 + 0.5 x bag x streak + 0.3 x reach) x queue weight x gain
bag    = min(1, share of supply / 2%) ^ 0.75   (0.1% of supply needed to qualify)
reach  = min(1, log(followers / 10) / log(10,000 / 10))
streak = min(3, 1.1 ^ paid posts in a row that kept the bag)
```

Paid in USDC. Below `MIN_PAYOUT_USDC`, or while the pot is below `POT_FLOOR_USDC`, a post waits in line, oldest first, gaining weight each hour. Launchers cannot earn from their own coin.

## Guards

Holding is read from the chain, sampled through the 2-minute hold, and re-read just before paying; the lowest value counts. One wallet or account earns at most every 10 minutes, with one post in line at a time, on either channel. Dev, squad, low-quality and under-10-follower accounts are refused. Posts that were turned away are not voices, so accounts that do not qualify cannot move the gain.

pump.fun, FOMO and gmgn data (names, avatars, text, follower counts) is dropped after 24 hours. The ledgers keep wallets and amounts.

## Coins from before

Coins launched on pump.fun while this was Holler stay in the registry with `venue = pump`, like every new coin. Coins launched while the site was on Meteora have `venue = meteora` and the config they were launched under: they keep claiming from their curve and, after graduation, their locked pool. New launches are always on pump.fun.

## Going live

See [docs/DOKPLOY.md](docs/DOKPLOY.md). In short: a fresh launchpad wallet with ~0.1 SOL, a paid RPC, a Jupiter API key, `npm run doctor`, launch the platform coin through the site and set `PLATFORM_MINT`, then `LIVE_PAYOUTS=true`. Back up the `data/` folder: it is the payout ledger. Set `SITE_URL` to the domain the site really answers on: coin images and metadata are served from it.

The pump.fun launch and its fee claims ran live while this was Holler. **Meteora coins are less proven:** the Meteora launch, the fee claims (curve and graduated pool) and graduation itself are built from Meteora's SDK and type-checked and unit-tested here, but have not been run against mainnet or devnet. Do a rehearsal with a throwaway coin and small amounts before trusting it with real fees: launch, trade, check `npm run doctor`, watch the first claim, swap and payout land, and take the coin through graduation once.
