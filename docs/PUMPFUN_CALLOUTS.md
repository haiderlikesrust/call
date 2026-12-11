# Reading pump.fun callouts

How Loudr finds, reads and judges callouts on a coin's pump.fun page (the left channel), written so another project
can do exactly the same. pump.fun shows callouts for any Solana coin, not only ones launched there, so this works
for coins that trade elsewhere, like the ones Loudr launched on Meteora. The right channel, FOMO theses, is in [FOMO_THESES.md](FOMO_THESES.md).
Everything here was checked against the live APIs on 2026-11-29. None of these endpoints is a documented public
API: they are what pump.fun's and gmgn's own sites call, and they can change without notice. Re-check the shapes
below before relying on them.

The reference implementation is in this repo:

| File | What it holds |
|---|---|
| [`server/pumpApi.ts`](../server/pumpApi.ts) | The HTTP client, rate limits and every parser below |
| [`server/engine.ts`](../server/engine.ts) | `poll()`: the reading algorithm; `mature()`: the hold window |
| [`server/rewards.ts`](../server/rewards.ts) | `eligibility()`: every rule a callout is judged on |
| [`test/engine.test.ts`](../test/engine.test.ts) | The behaviour, as tests, including parsers fed trimmed real responses |

## 1. What a callout is

* A **callout** is a public post a wallet makes about a coin on pump.fun: a thesis, a timestamp, likes.
* **A wallet has one callout per coin.** To call the same coin out again, the author posts an **update** on that
  callout. Updates have their own id, text and time. Busy callouts carry many (19 on one we checked).
* **Treat every update as its own callout event.** If you only read the callout itself, everyone after their first
  callout becomes invisible. This was a real bug here; see section 5.
* A pump.fun **account** (`userId`, a UUID) can own several wallets. Rate limits that should apply per person must
  key on the account as well as the wallet.

## 2. The HTTP client

pump.fun and gmgn put their APIs behind bot protection. Today (2026-11-29) a plain `fetch` with no browser
fingerprint gets a 200, but both have refused non-browser clients before, with `403 Client not allowed`. Build the
client so that does not matter:

* **Browser TLS fingerprint.** Requests go through [`impit`](https://www.npmjs.com/package/impit) with
  `{ browser: 'chrome', timeout: 15_000 }`.
* **One reused connection** per source, not a new handshake per request.
* **Headers** on every request:
  ```
  accept: application/json, text/plain, */*
  accept-language: en-US,en;q=0.9
  ```
  plus, for pump.fun, `origin: https://pump.fun` and `referer: https://pump.fun/`; for gmgn,
  `referer: https://gmgn.ai/`.
* **On 403:** open a new connection and pause that endpoint for 5s, 10s, 15s ... up to 60s while the 403s continue.
  Reset after any success.
* **2026-12-08:** the holder feed (`/mint-positions`) answered `403 Client not allowed` on every try from our
  machine, on fresh connections, while `/callout/{id}`, `/users/{wallet}/overview` and gmgn answered normally.
  pump.fun's own site now calls it with extra parameters (`sortBy=RANKED`, `platform=WEB`, a `session_id`). Do not
  depend on the feed alone: see section 5 for reading without it.
* **On 429 or 503:** pause that endpoint for `retry-after` seconds (else `x-ratelimit-reset`, else 5).
* **When `x-ratelimit-remaining` reaches 0:** pause until `x-ratelimit-reset` seconds have passed.
* A 404 is an answer, not an error: the callout or user is gone.

### Rate limits

Every endpoint gets its own **lane**: requests are spaced evenly under a per-minute allowance, and a pause asked for
by the site holds the whole lane. If several coins are read from one process, they **share** one set of lanes.

| Lane | Endpoint | What pump.fun says | Allowance used here |
|---|---|---|---|
| `positions` | the holder feed | no rate-limit headers | 50 / min |
| `callout` | `/callout/{id}` (account lookups, and updates while the feed is down) | `x-ratelimit-limit: 60`, reset 60s | 50 / min (40 when shared by many coins) |
| `overview` | `/users/{wallet}/overview` | no rate-limit headers | 30 / min (25 shared) |
| `gmgn` | gmgn's callout list | none stated | 40 / min, shared by every coin. Launchpad coins read it for FOMO theses (`platforms=fomo`) every round, and for pump.fun callouts only while the holder feed is failing |

The per-callout lookups (`callout`, `overview`) **fail at once** when their lane is paused for more than 2s, instead
of queueing; the caller tries again on its next read. One slow site then never stalls intake.

## 3. The endpoints

Base URL for pump.fun: `https://frontend-api-v3.pump.fun`.

### 3.1 The holder feed (main source)

```
GET /mint-positions/{mint}?sortBy=LATEST&withThesis=true&includeProfile=true&updatesLimit=10&pageSize=50&page={n}
```

Lists the **current holders** of the coin that have a callout on it, each with their callout, its latest updates and
their profile. Pages start at 0.

```jsonc
{
  "positions": [{
    "coinMint": "…",                 // must equal the coin you asked for
    "walletAddress": "…",            // base58 Solana address
    "userId": "uuid",                // the pump.fun account; may be missing
    "userName": "…", "profileImage": "https://…",
    "accountKind": "person",         // "group" for squads
    "amountHeld": 31713231.30,       // UI amount; do not trust it for rewards, read the chain
    "lowQuality": false,             // pump.fun's own spam flag
    "callout": {
      "calloutId": "uuid",
      "thesis": "…", "calloutTimestamp": "2026-11-27T16:07:37.019Z", "likes": 6,
      "authorIsDev": false,
      "updateCount": 3,
      "updates": [                   // newest first, at most updatesLimit
        { "id": "uuid", "content": "…", "createdAt": "2026-11-27T17:19:49.223Z", "likeCount": 1, "parentMessageId": null }
      ]
    },
    "profile": {                     // present with includeProfile=true; may be null
      "userId": "uuid", "username": "…", "followerCount": 2895,
      "createdAt": "2026-07-10T18:21:00.752Z",   // account age
      "kind": "PERSON", "isPumpUser": true
    }
  }],
  "totalCount": 74,
  "hasMore": true
}
```

Facts that shape how it must be read:

* **Ordered by `calloutTimestamp`**, the time the callout was first posted, newest first. **Not** by the latest
  update. A new update on yesterday's callout stays where yesterday's callout is, often on a later page.
* **Holders only.** A wallet that sold is gone from the feed, and comes back if it buys again.
* `updatesLimit` can be at most **20**; 25 and above answer `400`. Each callout carries its latest
  `min(updatesLimit, updateCount)` updates. Loudr asks for 10, plenty when the feed is read every 10 seconds; a
  reader that polls less often should ask for 20.
* Case differs between fields: `accountKind` is lowercase (`"person"`, `"group"`), `profile.kind` is uppercase
  (`"PERSON"`). Compare case-insensitively.
* `updates` may include replies; they have a non-null `parentMessageId`. Skip them.
* No rate-limit headers.

### 3.2 One callout

```
GET /callout/{calloutId}
```

```jsonc
{ "callout": { "calloutId": "uuid", "coinMint": "…", "userId": "<wallet>", "user_uuid": "uuid",
               "authorIsDev": false, "accountKind": "person", "userName": "…", "profileImage": "https://…" } }
```

* `404` when the callout was deleted. Use this to refuse a callout deleted before it is paid.
* It also carries the callout's `updates` (same fields as in the feed). That is the only way to see updates while
  the feed is down, since gmgn never lists them. Not yet seen with a non-empty list here: on 2026-12-08 none of
  about 600 recent callouts we looked at had an update, so the shape is assumed to match the feed's.
* `/callout/user/{accountUuid}/mint/{mint}` returns the same callout by account and coin (`{ callout, quotes }`,
  `callout: null` when there is none), and `/callout/list/{wallet}?limit=30&sortBy=TIMESTAMP&sortOrder=DESC` a
  wallet's latest callouts on every coin, with `author.userId` (the account). Neither is needed when you have the
  callout id from gmgn: `/callout/{id}` gives the account (`user_uuid`) and the updates in one request.
* Careful: here `userId` is the **wallet** and `user_uuid` is the account.
* Only trust it when `calloutId`, `coinMint` and the wallet all match what you expected.
* Sends `x-ratelimit-limit: 60`.

### 3.3 One account

```
GET /users/{wallet}/overview
```

```jsonc
{ "address": "…", "isPumpUser": true, "banned": false,
  "counts": { "followers": 172, "following": 12 },
  "profile": { "address": "…", "username": "…", "profile_image": "https://…", "kind": "person",
               "is_pump_user": true, "is_banned": false, "followers": 172 } }
```

* `404` when there is no such user.
* Followers: `counts.followers`, else `profile.followers`. Pump user: `isPumpUser`, else `profile.is_pump_user`.
  Banned: `banned` or `profile.is_banned`.
* Only trust it when `profile.address` equals the wallet. Cache it (60s for judging, 5 min for follower refreshes).

### 3.4 gmgn (optional backup)

```
GET https://gmgn.ai/vas/api/v1/callout/token?from_app=gmgn&os=web&app_lang=en-US&chain=sol&token={mint}&platforms=pump&limit=100[&cursor=…]
```

```jsonc
{ "code": 0, "data": { "next_cursor": "…", "list": [{
    "callout_id": "pumpfun:<uuid>", "platform": "pump", "created_at": "…",
    "author": { "wallet": "…", "name": "…", "avatar": "https://…", "followers": 123 },
    "token": { "address": "<mint>" }, "content": { "text": "…" }, "stats": { "likes": 0 } }] } }
```

* **One item per wallet: the original callout only, never updates.** In our check, 71 of 100 items were wallets
  that no longer held the coin.
* So gmgn adds one thing the feed cannot: **callouts by non-holders**, seen the moment they are posted. Record those
  and turn them away, so a wallet that calls out first and buys after never earns.
* Its follower counts are often stale. Never judge on them: look a gmgn-only callout up with 3.2 and 3.3 first.
* Page with `next_cursor` until it is empty, a page is empty, or the oldest item is over a day old (at most 10 pages).
* Treat `code !== 0` or a missing list as "gmgn is down", and carry on without it.

## 4. Parsing

Validate everything; a field that fails a check drops the item rather than guessing.

* IDs are UUIDs. Wallets match `^[1-9A-HJ-NP-Za-km-z]{32,44}$`. Image URLs must start with `https://`.
* Timestamps may be ISO strings or epoch numbers; anything unparseable drops the item.
* Truncate text: thesis and update content 280 characters, names 40.
* The item's `coinMint` (or gmgn's `token.address`) must equal the coin you are reading.
* From a feed position:
  * `followers` = `profile.followerCount`. **If `profile` is null, the follower count is unknown**: look the
    account up (3.2 + 3.3) rather than assume zero.
  * `userId` = the position's `userId` if it is a UUID, else the wallet.
  * `isPumpUser` = `userId` is a UUID and `profile.isPumpUser !== false`.
  * `isGroup` = `accountKind` or `profile.kind` is `group`, compared case-insensitively.
  * `isDev` = `callout.authorIsDev === true`. `lowQuality` = `lowQuality === true`.
  * `accountCreatedAt` = `profile.createdAt`.
* **Events.** Each position yields its callout and one event per update:
  ```
  callout event: key = calloutId                     time = calloutTimestamp   text = thesis
  update event:  key = calloutId + "/" + update.id   time = update.createdAt   text = update.content
  ```
  An update event keeps the parent's `calloutId` and the author's profile. Skip updates with a `parentMessageId`.

## 5. The reading loop

Every 10 seconds per coin (pump.fun lists a new callout within seconds):

1. **Read the whole feed:** pages 0, 1, 2 … until `hasMore` is false or a page is empty, capped (5 pages = 250
   holders per read; a slower sweep every few minutes can go to 20).
   **Do not stop at the first callout you already know.** Because the feed is sorted by first-callout time, a new
   update can be on any page; stopping early silently drops every repeat callout on an older position. This was the
   bug fixed in commit `9bad0b5`.
2. Turn each position into events (section 4). If the feed failed, note it and carry on with gmgn alone.
   **Without the feed, updates are invisible** (gmgn lists callouts only). So while it fails, read the callouts
   gmgn lists from wallets holding enough with `/callout/{id}`, a couple a round, each at most every 2 minutes,
   least recently read first, and add their updates as events. The feed's `lowQuality` flag and account age are
   not available this way; callouts judged without the feed skip the account-age rule, as gmgn-only ones always have.
3. If gmgn is on, add its items that are not already there, keyed the same way.
4. **Drop** events older than 24 hours, and events whose key you have already recorded.
5. Judge what is left (section 6), smallest qualifying bag first, oldest first.

Store events under a **hash of the key**, so the ledger survives deleting pump.fun's data (section 7).

### Spotting "called out first, bought after"

The feed lists holders only. If the feed has been read continuously (no gap over a minute) since before an event's
time, and that event only shows up now, more than 5 minutes after it was posted, then the wallet was not holding
when it posted. Turn it away as `late`. Reset the "continuously since" clock whenever a read fails. With gmgn on,
the non-holder is usually caught directly, the moment they post.

## 6. Judging a callout

Turned away at once, in this order (`eligibility()` in `server/rewards.ts`):

| Reason | Rule |
|---|---|
| `before-start` | posted before rewards began (for a launched coin, before it launched) |
| `excluded` | a team, launcher or treasury wallet |
| `dev` | `authorIsDev` |
| `group` | a squad account |
| `not-pump-user` | no pump.fun account |
| `low-quality` | flagged low quality, or banned |
| `not-holder` / `low-holding` | holds none, or under the minimum (0.1% of supply), **read on-chain** |
| `low-followers` | under 10 pump.fun followers |
| `new-account` | account younger than the minimum age (0 days by default) |
| `cooldown` | this wallet **or this pump.fun account** had a callout counted in the last 10 minutes |
| `in-line` | this wallet or account already has one waiting to mature or be paid |
| `late` | see above |

Then, for one that passes:

1. **Hold window, 2 minutes.** Sample the wallet's balance on-chain throughout; the **lowest** balance seen is the one
   that counts. Falling under the minimum at any point turns it away as `sold`.
2. At the end of the window, check the parent callout still exists (`/callout/{id}`, 404 means `deleted`) and
   re-read followers.
3. **Right before paying,** read the balance on-chain once more and recompute the reward from the lowest balance.

Holdings always come from the chain: one `getProgramAccounts` read of every token account for the mint, cached 30s,
for ordering and quick rejections, and a direct read of the wallet's token accounts before anything is admitted or
paid. Never use the API's `amountHeld` for money.

## Proxy

From 2026-12-08 the holder feed and `/callout/list/{wallet}` answer 403 "Client not allowed" to the VPS and, for the feed, to a home connection too; gmgn answers home connections but serves the VPS a Cloudflare challenge. `/callout/{id}` and `/users/{wallet}` still answer the VPS. With `PROXY_URL` set, the `positions` and `gmgn` lanes use a second client through the proxy (`PROXIED` in `server/pumpApi.ts`); the other lanes stay direct.

## 7. Data retention

pump.fun's terms ask that API data is not kept past 24 hours. Here:

* Store callout ids and account ids **hashed** (sha256, first 32 hex characters).
* After about 23.5 hours, blank the username, avatar, text, likes and follower count, and the raw callout id (except
  on callouts still waiting to be paid, which need it for the deleted check).
* Keep wallets and amounts: that is the payout ledger.

## 8. Checklist for a new project

- [ ] Browser-fingerprint HTTP client, one connection per source, pump.fun's `origin` and `referer`
- [ ] Separate rate-limit lanes per endpoint, shared across coins, obeying `retry-after` and `x-ratelimit-*`
- [ ] `updatesLimit` 10 to 20 (20 is the maximum), and every update is its own event keyed `calloutId/updateId`
- [ ] Read the feed to the end, never "until a known callout"
- [ ] Dedupe on the event key; drop events older than a day
- [ ] Cooldown and one-in-line per wallet **and** per pump.fun account
- [ ] Holdings from the chain, lowest balance over the hold window, re-read before paying
- [ ] Deleted check on the parent callout before paying
- [ ] Hash ids; purge pump.fun data after a day
