// The two channels: FOMO theses read from gmgn, the voices count, and the gain the louder channel is paid at.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rules as base } from '../server/config.ts';
import type { Chain, Outcome } from '../server/chain.ts';
import { Engine } from '../server/engine.ts';
import { FomoSource, parseThesis, type GmgnPage, type ThesisSource } from '../server/fomoApi.ts';
import { eventKey, type Row, type Source } from '../server/pumpApi.ts';
import { drain, eligibility, rewardFor, score, sideGain, sides, toUnits } from '../server/rewards.ts';
import { Store, hash } from '../server/store.ts';

const rules = { ...base, sideSwing: 0.5, sidePrior: 2, sideWindowHours: 24 };
const SUPPLY = 1_000_000_000n * 1_000_000n;
const MINT = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij';
const MIN = 60_000;

// ---------------------------------------------------------------- the gain

test('level channels pay 1x; the louder one earns more and the quieter one less, by the same amount', () => {
  assert.equal(sideGain(0, 0, rules), 1);
  assert.equal(sideGain(7, 7, rules), 1);
  for (const [a, b] of [[1, 0], [10, 3], [40, 0], [3, 200]] as const) {
    const up = sideGain(a, b, rules), down = sideGain(b, a, rules);
    assert.ok(Math.abs(up + down - 2) < 1e-12, 'the two gains always add up to 2');
    assert.ok(a > b ? up > 1 && down < 1 : up < 1 && down > 1);
    assert.ok(up < 1.5 && up > 0.5 && down < 1.5 && down > 0.5, 'never past 1 +/- the swing');
  }
  assert.ok(sideGain(1, 0, rules) < 1.11, 'the first voice on a coin moves the gain a little, not all the way');
  assert.ok(sideGain(200, 0, rules) > 1.49, 'a channel with all the voices gets close to the full swing');
  assert.ok(sideGain(20, 5, rules) > sideGain(10, 5, rules), 'more voices, more gain');
});

test('the gain is off when a channel is not being read, or the swing is 0', () => {
  const voices = { pump: 30, fomo: 0 };
  assert.deepEqual(sides(voices, rules, false).gain, { pump: 1, fomo: 1 });
  assert.equal(sides(voices, rules, false).on, false);
  assert.deepEqual(sides(voices, { ...rules, sideSwing: 0 }).gain, { pump: 1, fomo: 1 });
  const s = sides(voices, rules);
  assert.equal(s.lead, 'pump');
  assert.ok(s.gain.pump > 1.4 && s.gain.fomo < 0.6);
  assert.equal(sides({ pump: 4, fomo: 4 }, rules).lead, null);
  assert.equal(sideGain(5, 1, { ...rules, sideSwing: NaN }), 1, 'a setting that cannot be read pays 1x, never NaN');
});

test('the gain multiplies the reward, and the pot is still the limit', () => {
  const pot = toUnits(100_000);
  const one = rewardFor(pot, 0.4, 1, rules);
  assert.equal(rewardFor(pot, 0.4, 1, rules, 1.5), (one * 3n) / 2n);
  assert.equal(rewardFor(pot, 0.4, 1, rules, 0.5), one / 2n);
  assert.equal(rewardFor(pot, 0.4, 1, rules, NaN), 0n);
  assert.equal(rewardFor(pot, 0.4, 1, rules, 0), 0n);
  assert.equal(rewardFor(pot, 1, 2, { ...rules, maxPotShareBps: 9000 }, 1.5), pot, 'never more than the pot');
  const q = [{ id: 'loud', score: 0.4, readyAt: 0, gain: 1.4 }, { id: 'quiet', score: 0.4, readyAt: 1, gain: 0.6 }, { id: 'old', score: 0.4, readyAt: 2 }];
  const pay = new Map(drain(q, { reward: pot, burn: 0n }, 10, rules).payments.map((p) => [p.id, p.amount]));
  assert.ok(pay.get('loud')! > pay.get('old')! && pay.get('old')! > pay.get('quiet')!, 'a row with no gain recorded is paid at 1x');
});

test('a thesis writer is held to FOMO\'s follower minimum, a caller to pump.fun\'s', () => {
  const r = { ...rules, minFollowers: 10, fomoMinFollowers: 50 };
  const c = { wallet: 'w', balance: SUPPLY / 100n, supply: SUPPLY, followers: 20, accountCreatedAt: null, createdAt: 10, isDev: false, isGroup: false, isPumpUser: true, lowQuality: false };
  const ctx = { start: 0, now: 20, excluded: false, lastRewardedAt: null, hasOpen: false };
  assert.equal(eligibility(c, ctx, r), null);
  assert.equal(eligibility({ ...c, platform: 'pump' }, ctx, r), null);
  assert.equal(eligibility({ ...c, platform: 'fomo' }, ctx, r), 'low-followers');
  assert.equal(score(SUPPLY / 100n, SUPPLY, 20, r, 0, 'fomo'), 0);
  assert.ok(score(SUPPLY / 100n, SUPPLY, 20, r, 0, 'pump') > 0);
});

// ---------------------------------------------------------------- reading FOMO theses from gmgn

/** One item of gmgn's answer for platforms=fomo, as it was on 2026-11-29 (translation trimmed). */
const item = (x: Record<string, unknown> = {}) => ({
  platform: 'fomo', callout_id: 'fomo:t2-d576afe3edd9d94a28fae3b7aaf876b91929f96fa250549927efc929567d3156-dc084812', created_at: 1793733859943,
  author: { id: '3f9ec50e-da2d-5e97-a152-6efeb1826adb', name: 'ebryanr', handle: 'ebryanr', avatar: 'https://gmgn.ai/external-res/callout/798a2d47dbc4b4b594cb5c5b85bd0822.webp', followers: 1, wallet: '6jCVn7c1JGWfZrZwN3BoE8nHMVmXUYkdWNVcaYG65uiH' },
  token: { chain: 'sol', address: MINT }, content: { text: 'Working our way back up, come along.', translation: { en: 'Working our way back up, come along.' } },
  holding: { usd_value: 49.5005 }, stats: { likes: 0, replies: 0 }, ...x,
});

test('a thesis is read as its own post, keyed on its callout_id, paid to the author\'s wallet', () => {
  const r = parseThesis(item(), MINT)!;
  assert.equal(r.platform, 'fomo');
  assert.equal(eventKey(r), 'fomo:t2-d576afe3edd9d94a28fae3b7aaf876b91929f96fa250549927efc929567d3156-dc084812');
  assert.equal(r.calloutId, eventKey(r));
  assert.equal(r.wallet, '6jCVn7c1JGWfZrZwN3BoE8nHMVmXUYkdWNVcaYG65uiH');
  assert.equal(r.userId, 'fomo:3f9ec50e-da2d-5e97-a152-6efeb1826adb', 'the FOMO account, so limits apply per person across wallets');
  assert.equal(r.createdAt, 1793733859943);
  assert.deepEqual([r.username, r.followers, r.thesis, r.likes], ['ebryanr', 1, 'Working our way back up, come along.', 0]);
  assert.ok(!('holding' in r), 'gmgn\'s holding snapshot is never carried: the chain decides');
});

test('anything that is not a FOMO thesis on this coin by a Solana wallet is dropped', () => {
  assert.equal(parseThesis(item({ platform: 'pump' }), MINT), null);
  assert.equal(parseThesis(item({ token: { chain: 'sol', address: 'So11111111111111111111111111111111111111112' } }), MINT), null);
  assert.equal(parseThesis(item({ callout_id: 'pumpfun:511aa9be-cd30-4508-aa6f-21c3b017820d' }), MINT), null);
  assert.equal(parseThesis(item({ callout_id: 'fomo:has space' }), MINT), null);
  assert.equal(parseThesis(item({ created_at: 'soon' }), MINT), null);
  assert.equal(parseThesis(item({ author: { id: 'x', name: 'n', wallet: '0xabc' } }), MINT), null);
  assert.equal(parseThesis(item({ author: { id: 'x', name: 'n', wallet: MINT } }), MINT), null, 'the coin itself is never a wallet to pay');
  assert.equal(parseThesis(item({ author: null }), MINT), null);
  assert.equal(parseThesis(null, MINT), null);
  const odd = parseThesis(item({ author: { id: 'not-a-uuid', handle: 'h', avatar: 'http://plain', followers: 'many', wallet: '6jCVn7c1JGWfZrZwN3BoE8nHMVmXUYkdWNVcaYG65uiH' }, content: null }), MINT)!;
  assert.deepEqual([odd.userId, odd.username, odd.avatar, odd.followers, odd.thesis], ['fomo:6jCVn7c1JGWfZrZwN3BoE8nHMVmXUYkdWNVcaYG65uiH', 'h', null, 0, '']);
});

function feed(now: () => number) {
  const f = { items: [] as ReturnType<typeof item>[], calls: [] as string[], down: false, busy: 0, perPage: 100 };
  const page = async (cursor: string): Promise<GmgnPage> => {
    f.calls.push(cursor);
    if (f.down) throw new Error('gmgn 403');
    const from = Number(cursor || 0);
    const list = f.items.slice(from, from + f.perPage);
    return { list, next: from + f.perPage < f.items.length ? String(from + f.perPage) : '' };
  };
  const post = (n: number, ageMs: number, wallet = '6jCVn7c1JGWfZrZwN3BoE8nHMVmXUYkdWNVcaYG65uiH') => item({ callout_id: `fomo:t2-${String(n).padStart(8, '0')}`, created_at: now() - ageMs, author: { ...item().author, wallet } });
  return { f, post, src: new FomoSource({ mint: MINT, page, busy: () => f.busy, freshMs: 10 * MIN, now }) };
}

test('the list is read newest first until it ends or passes a day, and a busy allowance skips the round', async () => {
  let now = 1_800_000_000_000;
  const { f, post, src } = feed(() => now);
  f.perPage = 2;
  f.items = [post(1, 1000), post(2, 2000), post(3, 3_600_000), post(4, 30 * 3_600_000), post(5, 31 * 3_600_000), post(6, 40 * 3_600_000)];
  assert.equal(src.fresh(now), false, 'not fresh before the first read');
  const rows = (await src.theses())!;
  assert.deepEqual(f.calls, ['', '2'], 'stops after the page that reaches past a day');
  assert.equal(rows.length, 4);
  assert.ok(src.fresh(now) && src.health.ok);
  f.busy = 5_000;
  assert.equal(await src.theses(), null, 'skipped, not queued');
  assert.equal(f.calls.length, 2);
  f.busy = 0; f.down = true;
  await assert.rejects(src.theses());
  assert.equal(src.health.ok, false);
  now += 11 * MIN;
  assert.equal(src.fresh(now), false, 'a read older than FOMO_FRESH_MINUTES no longer counts');
});

test('a thesis counts as removed only when a read that reached its time no longer lists it', async () => {
  let now = 1_800_000_000_000;
  const { f, post, src } = feed(() => now);
  await assert.rejects(src.exists('fomo:t2-00000001'), 'no read yet: wait');
  f.items = [post(1, 1000), post(2, 2000)];
  await src.theses();
  assert.equal(await src.exists('fomo:t2-00000001'), true);
  assert.equal(await src.followers('6jCVn7c1JGWfZrZwN3BoE8nHMVmXUYkdWNVcaYG65uiH'), 1);
  assert.equal(await src.followers('someone-else'), null);
  f.items = [post(2, 2000)];
  await src.theses();
  assert.equal(await src.exists('fomo:t2-00000001'), false, 'the whole list was read and it is gone');
  // A coin with more theses than are read: an old one that fell off the end is not "removed".
  const old = item({ callout_id: 'fomo:t2-00000007', created_at: now - 25 * 3_600_000 });
  f.items = [post(2, 2000), old];
  await src.theses();
  assert.equal(await src.exists('fomo:t2-00000007'), true);
  now += 2 * 3_600_000;
  f.perPage = 1;
  f.items = [post(3, 500), post(4, 26.5 * 3_600_000), old];
  await src.theses();
  assert.deepEqual(f.calls.slice(-2), ['', '1'], 'stopped at the page that passed a day, before reaching it');
  assert.equal(await src.exists('fomo:t2-00000007'), true, 'the read did not reach back that far');
  assert.equal(await src.exists('fomo:t2-never-seen'), true, 'nor can it speak for one it never listed');
  assert.equal(await src.exists('fomo:t2-00000002'), false, 'but a recent one the read should have shown is gone');
  now += 3 * MIN;
  await assert.rejects(src.exists('fomo:t2-00000003'), 'a stale read is not asked');
});

// ---------------------------------------------------------------- the engine, with both channels

function rig(withFomo = true) {
  let now = 1_800_000_000_000;
  const bags = new Map<string, bigint>();
  const w = { treasury: 0n, paid: new Map<string, bigint>(), callouts: [] as Row[], theses: [] as Row[], gone: new Set<string>(), fomoDown: false, fresh: true };
  const source: Source = {
    health: { ok: true, note: '', remaining: null }, everyMs: 10_000,
    positions: async () => ({ items: w.callouts.filter((x) => (bags.get(x.wallet) ?? 0n) > 0n).map((x) => ({ listed: x, row: x })), hasMore: false }),
    callouts: async () => null,
    account: async () => null,
    updates: async () => [],
    exists: async (id) => !w.gone.has(id),
    followers: async () => 1000,
  };
  const fomo: ThesisSource = {
    health: { ok: true, note: '' },
    theses: async () => { if (w.fomoDown) throw new Error('gmgn 403'); return w.theses; },
    fresh: () => w.fresh,
    exists: async (id) => !w.gone.has(id),
    followers: async () => null,
  };
  const chain: Chain = {
    canSign: true, treasuryBalance: async () => w.treasury, supply: async () => SUPPLY,
    holding: async (a) => bags.get(a) ?? 0n, holders: async () => ({ at: now, balances: new Map([...bags].filter(([, b]) => b > 0n)) }),
    solOk: async () => true, claim: async () => null,
    pay: async (items, onSigned) => { onSigned(`sig${w.paid.size}`, 1); for (const i of items) { w.paid.set(i.wallet, (w.paid.get(i.wallet) ?? 0n) + i.amount); w.treasury -= i.amount; } return 'confirmed' as Outcome; },
    resolve: async () => 'confirmed' as Outcome, buyback: async (p, s) => { s('swap', 1); w.treasury -= p; return 'confirmed' as Outcome; },
    bought: async () => 1n, burn: async (_m, _a, s) => { s('burn', 1); return 'confirmed' as Outcome; },
  };
  const store = new Store(':memory:');
  const engine = new Engine({ store, source, fomo: withFomo ? fomo : null, chain, rules: { ...rules }, mode: 'live', burnMode: 'buyback', minBurn: 1e9, exclude: new Set(), start: () => 0, now: () => now });
  const row = (wallet: string, x: Partial<Row>): Row => ({
    calloutId: `c-${wallet}`, wallet, userId: `u-${wallet}`, username: wallet, avatar: null, thesis: 'x', likes: 0, followers: 1000,
    accountCreatedAt: null, createdAt: now - 1000, isDev: false, isGroup: false, isPumpUser: true, lowQuality: false, ...x,
  });
  const call = (wallet: string, bag = SUPPLY / 200n) => { bags.set(wallet, bag); const r = row(wallet, {}); w.callouts.unshift(r); return hash(eventKey(r)); };
  const thesis = (wallet: string, bag = SUPPLY / 200n, x: Partial<Row> = {}) => {
    bags.set(wallet, bag);
    const r = row(wallet, { platform: 'fomo', calloutId: `fomo:t2-${wallet}-${w.theses.length}`, key: `fomo:t2-${wallet}-${w.theses.length}`, userId: `fomo:u-${wallet}`, ...x });
    w.theses.unshift(r);
    return hash(eventKey(r));
  };
  return { w, bags, store, engine, call, thesis, tick: (ms: number) => { now += ms; } };
}

test('a thesis is judged like a callout: recorded on its channel, held, paid in USDC to its wallet', async () => {
  const r = rig();
  r.w.treasury = toUnits(100_000);
  const t = r.thesis('F1');
  const c = r.call('P1');
  await r.engine.poll();
  assert.equal(r.store.callout(t)!.platform, 'fomo');
  assert.equal(r.store.callout(c)!.platform, 'pump');
  assert.equal(r.store.callout(t)!.status, 'maturing');
  r.tick(3 * MIN);
  await r.engine.mature(); await r.engine.payCycle();
  assert.equal(r.store.callout(t)!.status, 'paid');
  assert.ok(r.w.paid.get('F1')! > 0n && r.w.paid.get('P1')! > 0n);
  await r.engine.poll();
  assert.equal(r.store.db.prepare('SELECT COUNT(*) AS n FROM callouts').get()!.n, 2, 'read again, recorded once');
});

test('the channel with more voices is paid more per post, and the gain is locked when the hold ends', async () => {
  const r = rig();
  r.w.treasury = toUnits(1_000_000);
  const loud = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6'].map((a) => r.thesis(a));
  const quiet = r.call('P1');
  await r.engine.poll();
  const s = r.engine.sides();
  assert.deepEqual(s.voices, { pump: 1, fomo: 6 });
  assert.equal(s.lead, 'fomo');
  r.tick(3 * MIN);
  await r.engine.mature();
  const f = r.store.callout(loud[0]!)!, p = r.store.callout(quiet)!;
  assert.equal(f.status, 'ready');
  assert.ok(f.gain > 1.2 && p.gain < 0.8 && Math.abs(f.gain + p.gain - 2) < 1e-9, `gains ${f.gain} and ${p.gain}`);
  assert.equal(f.score, p.score, 'same bag, same followers: only the gain differs');
  // The other channel catching up afterwards does not change what these are owed.
  for (const a of ['P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9']) r.call(a);
  await r.engine.poll();
  assert.equal(r.engine.sides().lead, 'pump');
  await r.engine.payCycle();
  assert.equal(r.store.callout(loud[0]!)!.gain, f.gain);
  assert.ok(r.w.paid.get('F1')! > r.w.paid.get('P1')!, 'the louder channel\'s post was paid more');
});

test('posts that were turned away are not voices', async () => {
  const r = rig();
  r.thesis('HOLDER');
  r.thesis('EMPTY', 0n);
  r.thesis('DUST', SUPPLY / 1_000_000n);
  r.thesis('NOBODY', SUPPLY / 200n, { followers: 0 });
  await r.engine.poll();
  assert.deepEqual(r.engine.sides().voices, { pump: 0, fomo: 1 });
  const why = (r.store.db.prepare("SELECT reason FROM callouts WHERE status = 'rejected' ORDER BY reason").all() as { reason: string }[]).map((x) => x.reason);
  assert.deepEqual(why, ['low-followers', 'low-holding', 'not-holder'], 'gmgn lists non-holders; the chain turns them away');
});

test('one FOMO account posting again and again earns one reward at a time', async () => {
  const r = rig();
  const first = r.thesis('F1');
  r.tick(50);
  const second = r.thesis('F1');
  r.tick(50);
  const otherWallet = r.thesis('F1b', SUPPLY / 200n, { userId: 'fomo:u-F1' });
  await r.engine.poll();
  assert.equal(r.store.callout(first)!.status, 'maturing');
  assert.equal(r.store.callout(second)!.reason, 'cooldown');
  assert.equal(r.store.callout(otherWallet)!.reason, 'cooldown', 'the same FOMO account from another wallet');
  assert.deepEqual(r.engine.sides().voices, { pump: 0, fomo: 1 }, 'forty-six theses from one account are one voice');
  // The pot is empty, so the first one is still in line after the cooldown: a new thesis waits its turn.
  r.tick(11 * MIN);
  await r.engine.mature(); await r.engine.payCycle();
  assert.equal(r.store.callout(first)!.status, 'ready');
  const third = r.thesis('F1');
  await r.engine.poll();
  assert.equal(r.store.callout(third)!.reason, 'in-line');
});

test('while FOMO cannot be read, nobody\'s gain moves and the left channel carries on', async () => {
  const r = rig();
  r.w.treasury = toUnits(100_000);
  r.w.fomoDown = true; r.w.fresh = false;
  const ids = ['P1', 'P2', 'P3'].map((a) => r.call(a));
  await r.engine.poll();
  assert.ok(r.engine.problems.has('theses'), 'the status strip says FOMO is down');
  assert.equal(r.engine.sides().on, false);
  r.tick(3 * MIN);
  await r.engine.mature(); await r.engine.payCycle();
  for (const id of ids) assert.deepEqual([r.store.callout(id)!.status, r.store.callout(id)!.gain], ['paid', 1]);
  r.w.fomoDown = false; r.w.fresh = true;
  await r.engine.poll();
  assert.ok(!r.engine.problems.has('theses'));
  assert.equal(r.engine.sides().on, true);
});

test('with FOMO switched off the engine pays exactly as it did before', async () => {
  const r = rig(false);
  r.w.treasury = toUnits(100_000);
  const id = r.call('P1');
  r.thesis('F1');
  await r.engine.poll();
  assert.equal(r.store.db.prepare('SELECT COUNT(*) AS n FROM callouts').get()!.n, 1, 'theses are not read');
  r.tick(3 * MIN);
  await r.engine.mature(); await r.engine.payCycle();
  const c = r.store.callout(id)!;
  assert.equal(c.gain, 1);
  assert.equal(BigInt(c.amount!), rewardFor(toUnits(100_000) * BigInt(rules.rewardBps) / 10_000n, c.score, 1, rules));
});

test('a thesis removed before its hold ends is not paid', async () => {
  const r = rig();
  r.w.treasury = toUnits(100_000);
  const t = r.thesis('F1');
  await r.engine.poll();
  r.w.gone.add(r.store.callout(t)!.callout_id!);
  r.tick(3 * MIN);
  await r.engine.mature(); await r.engine.payCycle();
  assert.deepEqual([r.store.callout(t)!.status, r.store.callout(t)!.reason], ['rejected', 'deleted']);
  assert.equal(r.w.paid.size, 0);
});

test('a ledger from before the second channel opens as all pump.fun callouts at 1x', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'loudr-')), 'old.db');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE callouts (
    id TEXT PRIMARY KEY, callout_id TEXT, wallet TEXT NOT NULL, user_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL, seen_at INTEGER NOT NULL, status TEXT NOT NULL, reason TEXT,
    username TEXT, avatar TEXT, thesis TEXT, likes INTEGER, followers INTEGER, api_at INTEGER,
    min_balance TEXT NOT NULL, supply TEXT NOT NULL, score REAL NOT NULL DEFAULT 0, ready_at INTEGER,
    amount TEXT, burn TEXT, payout_id INTEGER, paid_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0);
    INSERT INTO callouts(id, wallet, user_hash, created_at, seen_at, status, min_balance, supply, score, ready_at) VALUES ('a', 'w', 'u', 1, 2, 'ready', '5', '100', 0.5, 3);`);
  old.close();
  const store = new Store(path);
  const c = store.callout('a')!;
  assert.deepEqual([c.platform, c.gain, c.status], ['pump', 1, 'ready']);
  assert.deepEqual(store.voices(0), { pump: 1, fomo: 0 });
  store.db.close();
  assert.doesNotThrow(() => new Store(path).db.close(), 'opening it a second time changes nothing');
});
