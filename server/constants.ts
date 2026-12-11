/** USDC: a classic SPL Token mint with 6 decimals. Callers are paid in it. */
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDC_DECIMALS = 6;
/** Wrapped SOL: what Jupiter swaps from when the input is native SOL. */
export const SOL_MINT = 'So11111111111111111111111111111111111111112';
export const LAMPORTS = 1_000_000_000;

/**
 * The two channels a coin is talked up on. Left: callouts on pump.fun. Right: theses on FOMO.
 * Every post is judged by the same rules; the channel with more voices on a coin earns more per post.
 */
export type Platform = 'pump' | 'fomo';
export const PLATFORMS: readonly Platform[] = ['pump', 'fomo'];
/** Where a coin trades and where its fees are claimed from. 'pump' for every new coin; 'meteora' for the ones launched Dec 8 to 11, 2026. */
export type Venue = 'meteora' | 'pump';
