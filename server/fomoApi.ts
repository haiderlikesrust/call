// The right channel: theses on FOMO (fomo.family). A thesis is a holder's public case for a coin, posted from the
// FOMO app. FOMO's own API is private (it answers "unauthorized"), so theses are read from gmgn, which lists them
// per coin on the same endpoint this site already reads pump.fun callouts from:
//
//   GET {gmgn}/vas/api/v1/callout/token?...&token={mint}&platforms=fomo&limit=100[&cursor=...]
//
// The shape below was checked against a live answer on 2026-11-29 (see docs/FOMO_THESES.md).
//
// How FOMO differs from pump.fun, and what follows from it:
// - One wallet can post many theses on one coin (46 from a single wallet were seen), and there are no "updates":
//   every post is a new item with a new callout_id. So every item is its own event, deduped on callout_id alone,
//   and the per-account cooldown and one-in-line rule are what keep a prolific writer to one reward at a time.
// - The list includes writers who do not hold, and gmgn's `holding` snapshot is wrong often enough ($394 shown
//   for a wallet holding nothing) that it is never read here. The holding always comes from the chain.
// - `author.wallet` is the wallet that holds the coin: it is the one checked on-chain, and the one paid.
// - `author.followers` comes from gmgn alone. There is no FOMO API to check it against, and none to confirm a
//   thesis still exists. Those two limits are accepted: followers are taken as gmgn gives them, and a thesis
//   counts as removed only when gmgn's own list stops showing it (see `exists`).
import { BASE58, UUID, https, text, when, type Presence, type Row } from './pumpApi.ts';

export interface ThesisSource extends Presence {
  /** Every thesis on the coin from the last day; null when this round was skipped. Throws when gmgn does not answer. */
  theses(): Promise<Row[] | null>;
  /** True while the channel has been read recently enough for the gain to be trusted. */
  fresh(now: number): boolean;
  readonly health: { ok: boolean; note: string };
}

const HOUR = 3_600_000;
/** A little over the day a post can be rewarded for, so one that is about to be paid is still in the read. */
const WINDOW = 26 * HOUR;
const MAX_PAGES = 10;
const THESIS_ID = /^fomo:[A-Za-z0-9_-]{6,160}$/;

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * One thesis as a post the engine can judge, or null when it is not a FOMO thesis on this coin by a Solana wallet.
 * `userId` is the FOMO account, shared by all of one person's wallets, so limits apply per person.
 */
export function parseThesis(it: any, mint: string): Row | null {
  const id = typeof it?.callout_id === 'string' ? it.callout_id : '';
  const a = it?.author;
  const wallet = a?.wallet;
  if (it?.platform !== 'fomo' || !THESIS_ID.test(id) || it.token?.address !== mint) return null;
  if (typeof wallet !== 'string' || !BASE58.test(wallet) || wallet === mint) return null;
  const createdAt = when(it.created_at);
  if (!createdAt) return null;
  return {
    platform: 'fomo', key: id, calloutId: id, wallet,
    userId: `fomo:${UUID.test(a.id ?? '') ? a.id : wallet}`,
    username: text(a.name, 40) || text(a.handle, 40), avatar: https(a.avatar),
    thesis: text(it.content?.text, 280), likes: Number(it.stats?.likes) || 0, followers: Number(a.followers) || 0,
    // gmgn gives no account date, flags or kind for FOMO accounts.
    accountCreatedAt: null, createdAt, isDev: false, isGroup: false, isPumpUser: true, lowQuality: false,
  };
}

export interface GmgnPage { list: unknown[]; next: string }
export interface FomoOpts {
  /** The coin to read. */
  mint: string;
  /** One page of gmgn's FOMO list for the coin. The live reader shares pump.fun's gmgn connection and allowance. */
  page: (cursor: string) => Promise<GmgnPage>;
  /** How long the shared gmgn allowance is booked ahead, in ms. A read that would queue is skipped instead. */
  busy?: () => number;
  /** The gain needs a read this recent. */
  freshMs?: number;
  now?: () => number;
}

export class FomoSource implements ThesisSource {
  health = { ok: false, note: 'not read yet' };
  readonly mint: string;
  private readonly o: FomoOpts;
  private readonly now: () => number;
  /** The last read: its ids, and how far back in time it reached (0 when it reached the end of the list). */
  private last: { at: number; back: number; ids: Set<string>; followers: Map<string, number> } | null = null;
  /** When each thesis this reader has listed was posted, to tell "removed" from "further back than was read". */
  private readonly posted = new Map<string, number>();

  constructor(o: FomoOpts) {
    this.mint = o.mint;
    this.o = o;
    this.now = o.now ?? Date.now;
  }

  fresh(now: number): boolean { return this.last !== null && now - this.last.at <= (this.o.freshMs ?? 600_000); }

  async theses(): Promise<Row[] | null> {
    // gmgn's allowance is shared by every coin. Rather than queue behind it (and hold up the left channel),
    // skip this round; the next one reads again.
    if ((this.o.busy?.() ?? 0) > 2_000) return null;
    try {
      const now = this.now();
      const rows: Row[] = [];
      // Newest first. Read until the list ends, a page is empty, or the posts are older than a reward can be for.
      let cursor = '', ended = false, unread = 0, oldest = now;
      for (let page = 0; page < MAX_PAGES; page++) {
        const { list, next } = await this.o.page(cursor);
        for (const it of list) {
          const r = parseThesis(it, this.mint);
          if (r) { rows.push(r); oldest = Math.min(oldest, r.createdAt); } else unread++;
        }
        cursor = next;
        if (!cursor || list.length === 0) { ended = true; break; }
        if (now - oldest > WINDOW) break;
      }
      if (this.posted.size > 20_000) this.posted.clear();
      for (const r of rows) this.posted.set(r.calloutId, r.createdAt);
      this.last = { at: now, back: ended ? 0 : oldest, ids: new Set(rows.map((r) => r.calloutId)), followers: new Map(rows.map((r) => [r.wallet, r.followers])) };
      this.health = { ok: true, note: unread ? `live; ${unread} item${unread === 1 ? '' : 's'} could not be read` : 'live' };
      return rows;
    } catch (e) {
      this.health = { ok: false, note: (e instanceof Error ? e.message : String(e)).split(/\r?\n/)[0]!.slice(0, 120) };
      throw e;
    }
  }

  /**
   * Whether gmgn still lists the thesis. gmgn's list is the only witness there is: FOMO has no API to ask. So a
   * thesis counts as removed only when a recent read reached back past the time it was posted and it is not
   * there. When the read did not reach that far (a coin with more than a day's pages of theses), or this reader
   * never listed the thesis itself (after a restart), it is taken to still exist rather than held up forever.
   * Throws when there is no recent read; the post then waits for the next one.
   */
  async exists(id: string): Promise<boolean> {
    const l = this.last;
    if (!l || this.now() - l.at > 120_000) throw new Error('FOMO theses have not been read lately');
    if (l.ids.has(id)) return true;
    const at = this.posted.get(id);
    return !(l.back === 0 || (at !== undefined && at >= l.back));
  }
  /**
   * FOMO followers as gmgn last saw them, the only source there is; null for a wallet the last read did not
   * list (the engine then keeps the count it recorded when the thesis was first seen).
   */
  async followers(wallet: string): Promise<number | null> {
    return this.last?.followers.get(wallet) ?? null;
  }
}
