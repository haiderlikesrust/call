// Stand-ins for pump.fun, FOMO and Solana so the site runs with invented coins in demo mode.
// They drive the real engine with the real reward maths; only the inputs are invented.
import { randomBytes } from 'node:crypto';
import bs58 from 'bs58';
import type { Chain, OnSigned, Outcome } from './chain.ts';
import type { Platform } from './constants.ts';
import type { ThesisSource } from './fomoApi.ts';
import type { Listed, Row, Source } from './pumpApi.ts';
import { UNIT } from './rewards.ts';

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!;
const id = (n = 32) => bs58.encode(randomBytes(n));
const NAMES = ['demo_moss', 'demo_kiosk', 'demo_lantern', 'demo_pickle', 'demo_tugboat', 'demo_quartz', 'demo_biscuit', 'demo_static', 'demo_orchid', 'demo_rivet', 'demo_gumdrop', 'demo_falcon', 'demo_wicker', 'demo_turbine', 'demo_clover', 'demo_marble', 'demo_saffron', 'demo_pylon'] as const;
const CALLOUTS = ['getting paid in usdc to say what i was going to say anyway', 'every callout buys some back and burns it. love that', 'bought, held, called it out. that is the whole strategy', 'queue is moving again, pot just refilled', 'small bag, loud mouth, still got paid', 'left channel is winning today, gain is up', 'my followers asked what i am holding. this', 'two minutes of not selling is the easiest job i have had', 'dev launched on loudr so the callers eat first', 'chart looks good, pot looks better'] as const;
const THESES = ['Thesis: 3% of every trade comes back to holders who talk. That is a flywheel, not a meme.', 'Sized in after the pot crossed the floor. Fees fund the voices, the voices bring the volume.', 'Right channel is behind on this one, so every thesis here is cheap gain waiting to flip.', 'Holding through the dip. The burn keeps shrinking supply while I wait.', 'Liquidity is locked on Meteora, fees are paid in USDC. Easy hold.', 'More writers than callers on this coin now, which is why I posted here and not there.', 'Small position, long thesis. The payout covered my entry fee.', 'Volume is steady and the queue is short. Good time to have a view.'] as const;
const SUPPLY = 1_000_000_000n * UNIT;

interface Person { wallet: string; name: string; followers: number; bag: bigint; born: number; platform: Platform }

export class DemoWorld {
  supplyNow = SUPPLY;
  treasury = 0n;
  /** How often a new post is a FOMO thesis rather than a pump.fun callout. Drifts, so the gain visibly swings. */
  fomoShare: number;
  readonly people: Person[];
  readonly rows: Row[] = [];
  readonly swaps = new Map<string, bigint>();

  constructor(fomoShare = 0.2 + Math.random() * 0.6) {
    this.fomoShare = fomoShare;
    this.people = NAMES.map((name) => this.person(name, Math.random() < fomoShare ? 'fomo' : 'pump', 400));
  }
  private person(name: string, platform: Platform, maxAgeDays: number): Person {
    return {
      wallet: id(), name, platform, followers: Math.round(10 ** (1 + Math.random() * 4)),
      bag: (SUPPLY * BigInt(Math.round(10 ** (Math.random() * 2.3)))) / 10_000n, born: Date.now() - (2 + Math.random() * maxAgeDays) * 86_400_000,
    };
  }

  callout(at = Date.now()): void {
    this.fomoShare = Math.min(0.85, Math.max(0.15, this.fomoShare + (Math.random() - 0.5) * 0.06));
    const platform: Platform = Math.random() < this.fomoShare ? 'fomo' : 'pump';
    const known = this.people.filter((p) => p.platform === platform);
    const p = Math.random() < 0.4 && known.length ? pick(known) : this.newcomer(platform);
    const post = id(12);
    this.rows.unshift({
      platform, calloutId: post, ...(platform === 'fomo' ? { key: `fomo:${post}` } : {}),
      wallet: p.wallet, userId: platform === 'fomo' ? `fomo:${p.wallet}` : p.wallet, username: p.name, avatar: null,
      thesis: pick(platform === 'fomo' ? THESES : CALLOUTS), likes: 0, followers: p.followers,
      accountCreatedAt: p.born, createdAt: at, isDev: false, isGroup: false, isPumpUser: true, lowQuality: false,
    });
    this.rows.length = Math.min(this.rows.length, 160);
    if (Math.random() < 0.05) p.bag = 0n;
  }
  private newcomer(platform: Platform): Person {
    const p = this.person(`${pick(NAMES)}${Math.floor(Math.random() * 90 + 10)}`, platform, 200);
    this.people.push(p);
    if (this.people.length > 300) this.people.splice(0, 100);
    return p;
  }
  on(platform: Platform): Row[] { return this.rows.filter((r) => (r.platform ?? 'pump') === platform); }
  who(wallet: string): Person | undefined { return this.people.find((p) => p.wallet === wallet); }
}

export class DemoSource implements Source {
  health = { ok: true, note: 'demo data', remaining: null };
  readonly everyMs = 1000;
  private readonly w: DemoWorld;
  constructor(w: DemoWorld) { this.w = w; }
  private listed(r: Row): Listed {
    return { calloutId: r.calloutId, wallet: r.wallet, createdAt: r.createdAt, thesis: r.thesis, likes: r.likes, username: r.username, avatar: r.avatar, followers: r.followers };
  }
  async positions(page: number) {
    const held = this.w.on('pump').filter((r) => (this.w.who(r.wallet)?.bag ?? 0n) > 0n);
    return { items: held.slice(page * 50, page * 50 + 50).map((r) => ({ listed: this.listed(r), row: r })), hasMore: held.length > (page + 1) * 50 };
  }
  async callouts() { return this.w.on('pump').map((r) => this.listed(r)); }
  async account(l: Listed) {
    const p = this.w.who(l.wallet);
    return { calloutId: l.calloutId, wallet: l.wallet, userId: l.wallet, isDev: false, isGroup: false, username: l.username, avatar: null, followers: p?.followers ?? 100, isPumpUser: true, banned: false };
  }
  /** The demo feed never goes down, so updates are never read one by one. */
  async updates() { return []; }
  async exists() { return Math.random() > 0.02; }
  async followers(wallet: string) { return this.w.who(wallet)?.followers ?? 100; }
}

/** The right channel in the demo: invented theses, always answering. */
export class DemoTheses implements ThesisSource {
  health = { ok: true, note: 'demo data' };
  private readonly w: DemoWorld;
  constructor(w: DemoWorld) { this.w = w; }
  fresh() { return true; }
  async theses() { return this.w.on('fomo'); }
  async exists() { return Math.random() > 0.02; }
  async followers(wallet: string) { return this.w.who(wallet)?.followers ?? 100; }
}

export class DemoChain implements Chain {
  readonly canSign = true;
  private readonly w: DemoWorld;
  constructor(w: DemoWorld) { this.w = w; }
  async treasuryBalance() { return this.w.treasury; }
  async supply() { return this.w.supplyNow; }
  async holding(wallet: string) { return this.w.who(wallet)?.bag ?? 0n; }
  async holders() { return { at: Date.now(), balances: new Map(this.w.people.filter((p) => p.bag > 0n).map((p) => [p.wallet, p.bag])) }; }
  async solOk() { return true; }
  async claim() { return null; }
  async resolve(): Promise<Outcome> { return 'confirmed'; }
  async pay(items: { wallet: string; amount: bigint }[], onSigned: OnSigned): Promise<Outcome> {
    onSigned(id(64), 0);
    for (const i of items) this.w.treasury -= i.amount;
    return 'confirmed';
  }
  async buyback(pumpIn: bigint, onSigned: OnSigned): Promise<Outcome> {
    const sig = id(64);
    onSigned(sig, 0);
    this.w.treasury -= pumpIn;
    this.w.swaps.set(sig, pumpIn * 9n);
    return 'confirmed';
  }
  async bought(sig: string) { return this.w.swaps.get(sig) ?? 0n; }
  async burn(which: 'quote' | 'coin', amount: bigint, onSigned: OnSigned): Promise<Outcome> {
    onSigned(id(64), 0);
    if (which === 'quote') this.w.treasury -= amount;
    else this.w.supplyNow -= amount;
    return 'confirmed';
  }
}
