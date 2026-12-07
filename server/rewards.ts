// Pure reward maths. No I/O, so every rule here is unit-tested.
// Token amounts are bigint base units; only the dimensionless score and gain are floats.
// The site's calculator imports this file too, so what it shows is what the engine pays.
import { USDC_DECIMALS, type Platform } from './constants.ts';
import type { Rules } from './config.ts';

export const UNIT = 10n ** BigInt(USDC_DECIMALS);
export const toUnits = (whole: number): bigint => BigInt(Math.round(whole * Number(UNIT)));
const PPB = 1_000_000_000n;

/** 0..1. Share of supply on a gentle curve, capped at holdFullBps. */
export function holdFactor(balance: bigint, supply: bigint, r: Rules): number {
  if (supply <= 0n || balance <= 0n) return 0;
  const share = Number((balance * PPB) / supply) / Number(PPB);
  return Math.min(1, share / (r.holdFullBps / 10_000)) ** r.holdExponent;
}

/** The fewest followers a post's author needs on its own channel. */
export const minFollowersFor = (platform: Platform, r: Rules): number => (platform === 'fomo' ? r.fomoMinFollowers : r.minFollowers);

/** 0..1, from 0 at minFollowers to 1 at followersFull. Logarithmic: every 10x more followers adds the same. */
export function followFactor(followers: number, r: Rules): number {
  const f = Number.isFinite(followers) ? followers : 0;
  const lo = Math.max(1, r.minFollowers);
  if (f <= lo) return 0;
  if (r.followersFull <= lo) return 1;
  return Math.min(1, Math.log(f / lo) / Math.log(r.followersFull / lo));
}

/** True when the bag and following clear the entry rules (min holding, min followers). */
export const qualifies = (balance: bigint, supply: bigint, followers: number, r: Rules, platform: Platform = 'pump'): boolean =>
  supply > 0n && balance > 0n && balance * 1_000_000n >= supply * BigInt(Math.round(r.minHoldBps * 100)) && followers >= minFollowersFor(platform, r);

/** 1..holdStreakCap. Compounds per rewarded post in a row that kept the bag. */
export const streakBoost = (streak: number, r: Rules): number =>
  Math.min(r.holdStreakCap, (1 + r.holdStreakRate) ** Math.max(0, Math.floor(streak)));

/**
 * 0..1, or 0 for a post that doesn't qualify. base + bagWeight x bag x streak + the rest x reach:
 * a small holder still earns the base, more followers raise the reward whatever the bag size, and
 * holding the same bag from one post to the next compounds the bag part. The total stays capped at 1.
 * The base and reach pay per post, so splitting one bag across accounts earns more; the entry rules,
 * the hold window and the per-account cooldown are what limit that. Splitting also restarts the streak.
 */
export function score(balance: bigint, supply: bigint, followers: number, r: Rules, streak = 0, platform: Platform = 'pump'): number {
  if (!qualifies(balance, supply, followers, r, platform)) return 0;
  const reachWeight = Math.max(0, 1 - r.baseScore - r.bagWeight);
  const bagPart = r.bagWeight * holdFactor(balance, supply, r) * streakBoost(streak, r);
  return Math.min(1, r.baseScore + bagPart + reachWeight * followFactor(followers, r));
}

export function aging(hoursQueued: number, r: Rules): number {
  return Math.min(r.agingCap, 1 + Math.max(0, hoursQueued) * r.agingPerHour);
}

// ---------------------------------------------------------------- the two channels

export type Voices = Record<Platform, number>;
export interface Sides {
  /** False while the gain is off: one channel is not being read, or SIDE_SWING is 0. Every gain is then 1. */
  on: boolean;
  /** Distinct accounts with a post that counted, per channel, over the window. */
  voices: Voices;
  /** What a post on each channel is multiplied by. They always add up to 2. */
  gain: Voices;
  /** The louder channel, or null when they are level. */
  lead: Platform | null;
}

/**
 * The gain for a channel with `mine` voices against `theirs`: 1 when they are level, up to 1 + swing when it has
 * them all, down to 1 - swing when it has none. Each channel starts with `sidePrior` voices, so the first post on
 * a coin moves the gain a little, not all the way.
 */
export function sideGain(mine: number, theirs: number, r: Rules): number {
  const swing = Math.min(1, Math.max(0, Number.isFinite(r.sideSwing) ? r.sideSwing : 0));
  const prior = Math.max(0, Number.isFinite(r.sidePrior) ? r.sidePrior : 0);
  const a = Math.max(0, mine) + prior, b = Math.max(0, theirs) + prior;
  if (!(a + b > 0) || swing === 0) return 1;
  return 1 + swing * ((a - b) / (a + b));
}

/** Both channels' gains from their voice counts. `on` false (a channel is not being read) leaves both at 1. */
export function sides(voices: Voices, r: Rules, on = true): Sides {
  const live = on && r.sideSwing > 0;
  const gain: Voices = live
    ? { pump: sideGain(voices.pump, voices.fomo, r), fomo: sideGain(voices.fomo, voices.pump, r) }
    : { pump: 1, fomo: 1 };
  return { on: live, voices, gain, lead: voices.pump === voices.fomo ? null : voices.pump > voices.fomo ? 'pump' : 'fomo' };
}

/** reward = pot x maxPotShare x score x aging x gain. A share of the pot, so it can never overdraw it. */
export function rewardFor(pot: bigint, s: number, age: number, r: Rules, gain = 1): bigint {
  // An open page from an older build can hand this rules it doesn't know, which gives NaN. Pay nothing, don't throw.
  const k = Math.min(1, s) * age * gain;
  if (pot <= 0n || !(k > 0) || !Number.isFinite(k) || !Number.isInteger(r.maxPotShareBps)) return 0n;
  const ppb = BigInt(Math.floor(k * Number(PPB)));
  const amount = (pot * BigInt(r.maxPotShareBps) * ppb) / (10_000n * PPB);
  return amount > pot ? pot : amount;
}

export function splitIntake(amount: bigint, r: Rules): { reward: bigint; burn: bigint } {
  const reward = (amount * BigInt(r.rewardBps)) / 10_000n;
  return { reward, burn: amount - reward };
}

/** The burn a paid post releases: the same ratio as the split, capped by what the burn pot holds. */
export function burnFor(reward: bigint, burnPot: bigint, r: Rules): bigint {
  if (r.rewardBps <= 0) return 0n;
  const b = (reward * BigInt(10_000 - r.rewardBps)) / BigInt(r.rewardBps);
  return b > burnPot ? burnPot : b;
}

export interface Pots { reward: bigint; burn: bigint }
export interface QueueItem { id: string; score: number; readyAt: number; gain?: number }
export interface Payment { id: string; amount: bigint; burn: bigint }

/**
 * Walk the queue oldest-first and decide who can be paid from the pots right now.
 * Items whose reward is still below the minimum keep their place and do not block the rest.
 */
export function drain(queue: QueueItem[], pots: Pots, now: number, r: Rules): { payments: Payment[] } & Pots {
  let { reward, burn } = pots;
  const floor = toUnits(r.potFloor);
  const min = toUnits(r.minPayout);
  const payments: Payment[] = [];
  for (const q of [...queue].sort((a, b) => a.readyAt - b.readyAt || (a.id < b.id ? -1 : 1))) {
    if (reward < floor) break;
    const amount = rewardFor(reward, q.score, aging((now - q.readyAt) / 3_600_000, r), r, q.gain ?? 1);
    if (amount <= 0n || amount < min) continue;
    const b = burnFor(amount, burn, r);
    reward -= amount;
    burn -= b;
    payments.push({ id: q.id, amount, burn: b });
  }
  return { payments, reward, burn };
}

/**
 * Match the ledger to the wallet. Anything above the ledger is new fee income and is split between the pots.
 * Anything below means USDC left the wallet by hand, so both pots shrink in proportion.
 */
export function reconcile(onchain: bigint, pots: Pots, r: Rules): Pots & { intake: bigint; toReward: bigint; toBurn: bigint } {
  const ledger = pots.reward + pots.burn;
  if (onchain >= ledger) {
    const intake = onchain - ledger;
    const s = splitIntake(intake, r);
    return { reward: pots.reward + s.reward, burn: pots.burn + s.burn, intake, toReward: s.reward, toBurn: s.burn };
  }
  const reward = (pots.reward * onchain) / ledger;
  const burn = onchain - reward;
  return { reward, burn, intake: onchain - ledger, toReward: reward - pots.reward, toBurn: burn - pots.burn };
}

export interface Candidate {
  platform?: Platform;
  wallet: string;
  balance: bigint;
  supply: bigint;
  followers: number;
  accountCreatedAt: number | null;
  createdAt: number;
  isDev: boolean;
  isGroup: boolean;
  isPumpUser: boolean;
  lowQuality: boolean;
}

export type Reject =
  | 'before-start' | 'excluded' | 'dev' | 'group' | 'not-pump-user' | 'low-quality'
  | 'not-holder' | 'low-holding' | 'low-followers' | 'new-account' | 'in-line' | 'cooldown'
  /** Called out before buying in: the callout only reached pump.fun's holder feed after the buy. */
  | 'late';

export function eligibility(
  c: Candidate,
  ctx: { start: number; now: number; excluded: boolean; lastRewardedAt: number | null; hasOpen: boolean },
  r: Rules,
): Reject | null {
  if (c.createdAt < ctx.start) return 'before-start';
  if (ctx.excluded) return 'excluded';
  if (c.isDev) return 'dev';
  if (c.isGroup) return 'group';
  if (!c.isPumpUser) return 'not-pump-user';
  if (c.lowQuality) return 'low-quality';
  if (c.balance <= 0n) return 'not-holder';
  if (c.balance * 1_000_000n < c.supply * BigInt(Math.round(r.minHoldBps * 100))) return 'low-holding';
  if (c.followers < minFollowersFor(c.platform ?? 'pump', r)) return 'low-followers';
  if (c.accountCreatedAt !== null && ctx.now - c.accountCreatedAt < r.minAccountAgeDays * 86_400_000) return 'new-account';
  if (ctx.lastRewardedAt !== null && ctx.now - ctx.lastRewardedAt < r.cooldownMinutes * 60_000) return 'cooldown';
  // One at a time, so a dry pot cannot be stacked with tickets from the same person.
  if (ctx.hasOpen) return 'in-line';
  return null;
}
