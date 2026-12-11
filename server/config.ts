// Every tunable lives here. Values come from .env; nothing secret is ever sent to the browser.
// Values are checked by settings.ts before the server starts, so a bad one stops it with a clear message.
//
// The whole site is a launchpad. Every coin launched here trades on Meteora, paired with SOL, with a 3% fee on every
// buy and sell that is paid to one launchpad wallet. Each fee claim is split three ways: the coin's own voices
// (swapped to USDC), a buyback and burn of the coin, and the platform coin's voices. A voice is a holder who posts
// about the coin on one of two channels: a callout on pump.fun (left) or a thesis on FOMO (right). The channel with
// more voices on a coin earns more per post.
const env = process.env;

/** Not a number: the default for now. settings.ts reports it and stops the server before it is used. */
const num = (k: string, d: number): number => {
  const raw = env[k]?.trim();
  if (!raw) return d;
  const n = Number(raw);
  return Number.isFinite(n) ? n : d;
};
const str = (k: string, d = ''): string => env[k]?.trim() || d;
const list = (k: string): string[] => str(k).split(',').map((s) => s.trim()).filter(Boolean);

export { LAMPORTS, SOL_MINT, USDC_DECIMALS, USDC_MINT } from './constants.ts';

/** How every coin's fees split, in percent. Checked to add up to 100. */
export const split = {
  reward: num('CALLER_PCT', 60),
  burn: num('BURN_PCT', 10),
  platform: num('PLATFORM_PCT', 30),
};
export type Split = typeof split;

/** The engine's share of a coin's USDC that goes to its voices; the rest buys the coin back to burn. */
export const rewardBpsOf = (s: Pick<Split, 'reward' | 'burn'>): number => {
  const kept = s.reward + s.burn;
  return kept > 0 ? Math.round((s.reward / kept) * 10_000) : 10_000;
};

export const rules = {
  /** Share of every USDC intake that funds rewards. The remainder buys the coin back and burns it. */
  rewardBps: rewardBpsOf(split),
  /** Largest slice of the reward pot one post can take (score = 1, gain = 1). */
  maxPotShareBps: num('MAX_POT_SHARE_BPS', 250),
  /** Score every qualifying post starts from. 0.2 x 2.5% = 0.5% of the pot ($5 per $1,000). */
  baseScore: num('BASE_SCORE', 0.2),
  /** Score a full bag adds. Followers add the rest (1 - base - bag), so each pays on its own. */
  bagWeight: num('BAG_WEIGHT', 0.5),
  /** Each rewarded post in a row where the wallet kept its bag grows the bag part by this much, compounding. */
  holdStreakRate: num('HOLD_STREAK_RATE', 0.1),
  /** The streak can multiply the bag part by at most this. */
  holdStreakCap: num('HOLD_STREAK_CAP', 3),
  /** Supply share at which the holding factor is maxed. 200 bps = 2%; more still counts as full. */
  holdFullBps: num('HOLD_FULL_BPS', 200),
  /** Below 1 flattens the holding curve. */
  holdExponent: num('HOLD_EXPONENT', 0.75),
  /** Minimum holding in basis points of supply. 10 bps = 0.1% = 1M tokens of 1B. */
  minHoldBps: num('MIN_HOLD_BPS', 10),
  /** Followers at which the follower factor is maxed. It starts from 0 at minFollowers. */
  followersFull: num('FOLLOWERS_FULL', 10_000),
  /** Fewest pump.fun followers a caller needs. */
  minFollowers: num('MIN_FOLLOWERS', 10),
  /** Fewest FOMO followers a thesis writer needs. */
  fomoMinFollowers: num('FOMO_MIN_FOLLOWERS', 10),
  /** 0 = new accounts can earn. Uses the account date the channel gives, when it gives one. */
  minAccountAgeDays: num('MIN_ACCOUNT_AGE_DAYS', 0),
  /** A bag must sit still this long after the post before it is paid. */
  holdMinutes: num('HOLD_MINUTES', 2),
  /** Minutes between rewarded posts from one wallet or account. */
  cooldownMinutes: num('COOLDOWN_MINUTES', 10),
  /** Smallest transfer worth sending, in whole USDC. Below it the post stays queued. */
  minPayout: num('MIN_PAYOUT_USDC', 0.5),
  /** A coin's reward pot must hold at least this much before anyone is paid, in whole USDC. */
  potFloor: num('POT_FLOOR_USDC', 25),
  /** Queued posts gain weight per hour waited, up to the cap. */
  agingPerHour: num('QUEUE_AGING_PER_HOUR', 0.05),
  agingCap: num('QUEUE_AGING_CAP', 2),
  queueExpiryDays: num('QUEUE_EXPIRY_DAYS', 7),
  /**
   * How far the louder channel's gain can rise above 1x, and the quieter one's fall below it. 0.5: a coin with
   * voices on one channel only pays that channel up to 1.5x and the other 0.5x. 0 switches the gain off.
   */
  sideSwing: num('SIDE_SWING', 0.5),
  /** Voices are counted over this many hours. */
  sideWindowHours: num('SIDE_WINDOW_HOURS', 24),
  /** Voices each channel is credited before any are counted, so the first post on a coin does not swing the gain all the way. */
  sidePrior: num('SIDE_PRIOR', 2),
};
export type Rules = typeof rules;

const dataDir = str('DATA_DIR', 'data').replace(/[\\/]+$/, '') || '.';

export const config = {
  siteName: str('SITE_NAME', 'Loudr'),
  /** The site's own X account; empty hides the link. */
  xUrl: str('X_URL'),
  port: num('PORT', 8787),
  host: str('HOST', '127.0.0.1'),
  /** The coin registry, every coin's payout ledger, hosted metadata and the leader lock live here. */
  dataDir,

  gmgnBase: str('GMGN_BASE', 'https://gmgn.ai'),
  /** pump.fun's site API: the holder feed, the callout and the author (followers, pump user, banned). */
  pumpFrontendBase: str('PUMP_FRONTEND_BASE', 'https://frontend-api-v3.pump.fun'),
  /**
   * pump.fun's holder feed and gmgn refuse many datacenter addresses. With a proxy set (http://, https://, socks5://,
   * usually a residential one), those two reads go through it; everything else stays direct.
   */
  proxyUrl: str('PROXY_URL'),

  rpcUrl: str('RPC_URL', 'https://api.mainnet-beta.solana.com'),
  /** Real transfers happen only with LIVE_PAYOUTS=true and a launchpad key. */
  live: str('LIVE_PAYOUTS') === 'true',
  /** A coin's burn pot is spent once it holds this much USDC. */
  minBurn: num('MIN_BURN_USDC', 5),
  burnSlippageBps: num('BURN_SLIPPAGE_BPS', 300),
  /** SOL to USDC is the deepest pair on Solana; 1% is generous. */
  swapSlippageBps: num('SWAP_SLIPPAGE_BPS', 100),
  jupiterBase: str('JUPITER_BASE', 'https://api.jup.ag/swap/v1'),
  jupiterKey: str('JUPITER_API_KEY'),
  claimEveryMs: num('CLAIM_EVERY_MS', 60_000),
  priorityMicroLamports: num('PRIORITY_MICROLAMPORTS', 50_000),
  /** SOL the launchpad wallet keeps for itself (network fees, new token accounts), on top of what coins are owed. */
  minSolReserve: num('MIN_SOL_RESERVE', 0.05),
  excludeWallets: new Set(list('EXCLUDE_WALLETS')),
  /** Coins left off the site (list, totals, coin page). They keep running: fees, swaps and payouts carry on. */
  hiddenCoins: new Set(list('HIDE_COINS')),
};

/**
 * The right channel: theses on FOMO, read from gmgn's list (FOMO's own API is private). While it is switched off
 * or has not been read lately, every gain is 1x: pump.fun callers are never paid more just because FOMO could not
 * be heard.
 */
export const fomo = {
  enabled: str('FOMO_ENABLED', 'true') !== 'false',
  /** The gain needs a read of the theses this recent; after that every gain goes back to 1x. */
  freshMs: num('FOMO_FRESH_MINUTES', 10) * 60_000,
};

/**
 * How coins launched here trade on Meteora's Dynamic Bonding Curve. These shape the config key, which is created
 * once (npm run meteora:setup) and then used by every launch; changing them afterwards needs a new config key.
 */
export const meteora = {
  /** The config key. Empty: the one meteora:setup saved in the data folder. */
  config: str('METEORA_CONFIG'),
  /** Fee on every buy and sell, in basis points, on the curve and on the pool it graduates to. 300 = 3%. */
  feeBps: num('TRADE_FEE_BPS', 300),
  /** Market cap a coin starts at, in SOL. */
  initialMcapSol: num('INITIAL_MCAP_SOL', 30),
  /** Market cap at which the curve is complete and the coin moves to a Meteora DAMM v2 pool, in SOL. */
  migrationMcapSol: num('MIGRATION_MCAP_SOL', 400),
  supply: 1_000_000_000,
  decimals: 6,
};

export const launchpad = {
  /** The launchpad wallet. It co-signs each launch and receives, swaps, pays and burns every coin's fees. */
  secret: str('LAUNCHPAD_SECRET_KEY'),
  /** Paid by the launcher into the launchpad wallet, to cover network fees for that coin's payouts. */
  feeSol: num('LAUNCH_FEE_SOL', 0.05),
  /** The platform coin: launched here like any other, and paid the platform share of every coin's fees. */
  platformMint: str('PLATFORM_MINT'),
  /** Fee claims smaller than this wait, so network fees never eat them. In SOL. */
  minClaimSol: num('MIN_CLAIM_SOL', 0.02),
  /** A coin's SOL is swapped to USDC once it has at least this much. */
  minSwapSol: num('MIN_SWAP_SOL', 0.05),
  /** Largest first buy a launcher can make, in SOL. */
  maxDevBuySol: num('MAX_DEV_BUY_SOL', 50),
  dir: `${dataDir}/launchpad`,
  /**
   * Public address of this site. Coin images and metadata are hosted here, under /media/, so it must be a domain
   * this server really answers on.
   */
  siteUrl: str('SITE_URL', 'https://usetug.xyz').replace(/\/+$/, ''),
};

/**
 * demo: invented coins and posts, for local work or DEMO=true. Never the default in production.
 * dry-run: real coins and posts, nothing sent. live: LIVE_PAYOUTS=true plus the launchpad key.
 */
export type Mode = 'demo' | 'dry-run' | 'live';
export const mode: Mode = str('DEMO') === 'true' || (!launchpad.secret && env.NODE_ENV !== 'production' && str('DEMO') !== 'false')
  ? 'demo'
  : launchpad.secret && config.live ? 'live' : 'dry-run';
