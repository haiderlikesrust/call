# Reading FOMO theses

How Loudr finds, reads and judges theses posted about a coin in the FOMO app (fomo.family): the right channel.
Checked against a live answer on 2026-11-29. The endpoint is gmgn's own site API, not a documented public one, and
can change without notice. Re-check the shape below before relying on it.

| File | What it holds |
|---|---|
| [`server/fomoApi.ts`](../server/fomoApi.ts) | `parseThesis`, and `FomoSource`: the reading loop, the "is it still there" check |
| [`server/pumpApi.ts`](../server/pumpApi.ts) | `gmgnPage`: the HTTP client, headers and rate limits, shared with pump.fun callouts |
| [`server/engine.ts`](../server/engine.ts) | `pollTheses()`, and `sides()`: the voice count and the gain |
| [`test/channels.test.ts`](../test/channels.test.ts) | The behaviour, as tests, fed a trimmed real item |

## Why gmgn

FOMO's own API (`prod-api.fomo.family/feed/token/thesis`) is private: it answers `{"error":"unauthorized"}` without
the app's credentials. gmgn lists the same theses publicly, per coin, on the endpoint it lists pump.fun callouts on.

## The endpoint

```
GET https://gmgn.ai/vas/api/v1/callout/token?from_app=gmgn&os=web&app_lang=en-US&chain=sol&token={mint}&platforms=fomo&limit=100[&cursor=…]
```

* `platforms=fomo` returns FOMO theses only. (`platforms=pump,fomo` mixes both; each item says which in `platform`.)
* Same client as for pump.fun callouts: browser-like headers (`accept`, `accept-language`, `referer: https://gmgn.ai/`),
  one reused connection, and the 403 / 429 / 503 handling described in
  [PUMPFUN_CALLOUTS.md](PUMPFUN_CALLOUTS.md#2-the-http-client). A plain client is answered `403` by gmgn's bot protection.
* No rate limit is stated. Requests are spaced under **40 a minute in total, shared by every coin**. A read that
  would have to queue behind that allowance is skipped, not queued, so it never holds up the left channel.

```jsonc
{ "code": 0, "message": "success", "data": { "next_cursor": "", "list": [{
    "platform": "fomo",
    "callout_id": "fomo:t2-d576afe3…-dc084812",   // also seen as "fomo:<hex>". Unique per thesis; treat as opaque
    "created_at": 1793733859943,                  // epoch milliseconds
    "author": {
      "id": "3f9ec50e-da2d-5e97-a152-6efeb1826adb",   // the FOMO account (UUID): one person, possibly many wallets
      "name": "ebryanr", "handle": "ebryanr", "avatar": "https://gmgn.ai/external-res/…",
      "followers": 1,                               // FOMO followers, as gmgn last saw them
      "wallet": "6jCVn7c1JGWfZrZwN3BoE8nHMVmXUYkdWNVcaYG65uiH" },
    "token": { "chain": "sol", "address": "<mint>" },
    "content": { "text": "Working our way back up, come along.", "translation": { "en": "…", "zh_hans": "…" } },
    "holding": { "usd_value": 49.5 },               // gmgn's snapshot. Never used: see below
    "stats": { "likes": 0, "replies": 0 } }] } }
```

## How FOMO differs from pump.fun

* **One wallet can post many theses on one coin** (441 theses from 92 wallets were seen on one coin, 46 from a
  single wallet), and there are **no updates**: every post is a new item with a new `callout_id`. So every item is
  its own event, deduped on `callout_id` alone. The per-account cooldown and the one-in-line rule keep a prolific
  writer to one reward at a time, and however often an account posts, it is **one voice**.
* **The list includes non-holders**, and gmgn's `holding` is a snapshot that is wrong often enough to matter (one
  wallet showed $394 on gmgn and held nothing on-chain). It is never read. The balance always comes from the chain.
* **`author.wallet` is the wallet that holds the coin.** It is the one checked on-chain, and the one paid.
* **`author.followers` comes from gmgn alone.** There is no FOMO API to check it against.
* **Nothing can confirm a thesis was not deleted** except gmgn's list itself. See "Removed theses".

## Parsing

An item is dropped unless all of these hold (`parseThesis`):

* `platform === "fomo"` and `callout_id` matches `^fomo:[A-Za-z0-9_-]{6,160}$`
* `token.address` is the coin being read
* `author.wallet` is a base58 Solana address, and is not the coin's own mint
* `created_at` is a time

Then: the event key and stored id are the `callout_id`; the account is `fomo:<author.id>` when that is a UUID, else
`fomo:<wallet>`; the name is `author.name`, else `author.handle`; text is cut to 280 characters, names to 40.
gmgn gives no account date, dev flag or squad flag for FOMO accounts, so those rules do not apply on this channel.

## The reading loop

Every time a coin is read (at most every 10 seconds):

1. If the shared gmgn allowance is booked more than 2 seconds ahead, skip this round.
2. Read pages, newest first, until the cursor is empty, a page is empty, or the oldest item is more than 26 hours
   old (10 pages at most).
3. Drop theses older than 24 hours and those already recorded, then judge the rest oldest first, exactly as a
   pump.fun callout is judged ([PUMPFUN_CALLOUTS.md, section 6](PUMPFUN_CALLOUTS.md#6-judging-a-callout)), with
   `FOMO_MIN_FOLLOWERS` in place of `MIN_FOLLOWERS`. A wallet that does not hold enough **when the thesis is first
   seen** is recorded and turned away, so buying in afterwards does not make that thesis count.

If gmgn does not answer, the status strip shows it under `theses`, the left channel carries on, and after
`FOMO_FRESH_MINUTES` (10) without a read every gain goes back to 1x.

## Removed theses

At the end of the hold a post's channel is asked whether it still exists. For a thesis that means: is it in gmgn's
list. It counts as removed only when a read from the last two minutes **reached back past the time the thesis was
posted** and does not have it. When the read did not reach that far (a coin with more than ten pages of theses in a
day), or the reader never listed the thesis itself (right after a restart), it is taken to still exist rather than
held up forever. If gmgn keeps listing theses that were deleted in the app, they are paid: that limit is accepted.

## Data retention

Same as for pump.fun data: names, avatars, text, likes and follower counts are blanked after about 24 hours; ids
are stored hashed; wallets and amounts are kept, because they are the payout ledger.
