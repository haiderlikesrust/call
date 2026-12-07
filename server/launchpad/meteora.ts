// Everything that is specific to Meteora. Coins launched here start on Meteora's Dynamic Bonding Curve (DBC) and,
// once the curve is complete, move to a Meteora DAMM v2 pool. Both charge the same fee on every buy and sell
// (TRADE_FEE_BPS, 3% by default), collected in SOL, and both pay it to the launchpad wallet:
//
//   on the curve   the launchpad wallet is the config's fee claimer ("partner"), and the creator's share is 0
//   after it       all of the pool's liquidity is locked for good in a position the launchpad wallet owns,
//                  so nobody can pull it and its fees keep coming
//
// Meteora keeps a protocol share of the fee (PROTOCOL_FEE_PERCENT in its SDK, 20% when this was written); the rest
// is what a coin's fee claims bring in.
//
// All of that is fixed by one "config key", created once by `npm run meteora:setup` and used by every launch.
import { ComputeBudgetProgram, PublicKey, type Connection, type TransactionInstruction } from '@solana/web3.js';
import { NATIVE_MINT } from '@solana/spl-token';
import {
  ActivationType, BaseFeeMode, CollectFeeMode, DAMM_V2_MIGRATION_FEE_ADDRESS, DammV2DynamicFeeMode, DynamicBondingCurveClient,
  MigratedCollectFeeMode, MigrationFeeOption, MigrationOption, PROTOCOL_FEE_PERCENT, TokenAuthorityOption, TokenDecimal, TokenType,
  buildCurveWithMarketCap, deriveDammV2PoolAddress, deriveDbcPoolAddress, type ConfigParameters,
} from '@meteora-ag/dynamic-bonding-curve-sdk';
import { CpAmm, getTokenProgram, getUnClaimLpFee } from '@meteora-ag/cp-amm-sdk';
import BN from 'bn.js';
import { meteora } from '../config.ts';

export type MeteoraSettings = Pick<typeof meteora, 'feeBps' | 'initialMcapSol' | 'migrationMcapSol' | 'supply' | 'decimals'>;
/** Share of the trading fee Meteora keeps, in percent. */
export const PROTOCOL_PCT = PROTOCOL_FEE_PERCENT;

/**
 * The config every coin launched here shares. A flat fee from the first trade (no launch discount, so the first
 * buy pays the coin's voices too), in SOL only; a fixed supply nobody can mint more of; and on graduation all
 * liquidity locked in the launchpad wallet's position, at the same fee.
 */
export function curveParams(m: MeteoraSettings = meteora): ConfigParameters {
  if (m.decimals !== 6) throw new Error('coins launched here have 6 decimals');
  return buildCurveWithMarketCap({
    token: {
      tokenType: TokenType.SPLToken, tokenBaseDecimal: TokenDecimal.SIX, tokenQuoteDecimal: TokenDecimal.NINE,
      tokenAuthorityOption: TokenAuthorityOption.Immutable, totalTokenSupply: m.supply, leftover: 0,
    },
    fee: {
      baseFeeParams: { baseFeeMode: BaseFeeMode.FeeSchedulerLinear, feeSchedulerParam: { startingFeeBps: m.feeBps, endingFeeBps: m.feeBps, numberOfPeriod: 0, totalDuration: 0 } },
      dynamicFeeEnabled: false, collectFeeMode: CollectFeeMode.QuoteToken, creatorTradingFeePercentage: 0, poolCreationFee: 0, enableFirstSwapWithMinFee: false,
    },
    migration: {
      migrationOption: MigrationOption.MET_DAMM_V2, migrationFeeOption: MigrationFeeOption.Customizable,
      migrationFee: { feePercentage: 0, creatorFeePercentage: 0 },
      migratedPoolFee: { collectFeeMode: MigratedCollectFeeMode.QuoteToken, dynamicFee: DammV2DynamicFeeMode.Disabled, poolFeeBps: m.feeBps },
    },
    liquidityDistribution: {
      partnerLiquidityPercentage: 0, partnerPermanentLockedLiquidityPercentage: 100,
      creatorLiquidityPercentage: 0, creatorPermanentLockedLiquidityPercentage: 0,
    },
    lockedVesting: { totalLockedVestingAmount: 0, numberOfVestingPeriod: 0, cliffUnlockAmount: 0, totalVestingDuration: 0, cliffDurationFromMigrationTime: 0 },
    activationType: ActivationType.Timestamp,
    initialMarketCap: m.initialMcapSol,
    migrationMarketCap: m.migrationMcapSol,
  });
}

/** What a config on-chain must say for this site to launch with it. Returns what is wrong, or nothing. */
export function configProblems(cfg: { feeClaimer: PublicKey; quoteMint: PublicKey; creatorTradingFeePercentage: number; collectFeeMode: number; migrationOption: number; migrationFeeOption: number }, lp: PublicKey): string[] {
  const bad: string[] = [];
  if (!cfg.feeClaimer.equals(lp)) bad.push(`its fees go to ${cfg.feeClaimer.toBase58()}, not the launchpad wallet`);
  if (!cfg.quoteMint.equals(NATIVE_MINT)) bad.push('it is not paired with SOL');
  if (cfg.creatorTradingFeePercentage !== 0) bad.push(`${cfg.creatorTradingFeePercentage}% of its fees go to the pool creator`);
  if (cfg.collectFeeMode !== CollectFeeMode.QuoteToken) bad.push('its fees are not collected in SOL only');
  if (cfg.migrationOption !== MigrationOption.MET_DAMM_V2) bad.push('it does not graduate to DAMM v2');
  if (cfg.migrationFeeOption !== MigrationFeeOption.Customizable) bad.push('its graduated pool does not use this site\'s fee');
  return bad;
}

/** The SDK's instructions without its own compute-budget ones: each transaction here sets its own. */
const own = (ixs: TransactionInstruction[]) => ixs.filter((ix) => !ix.programId.equals(ComputeBudgetProgram.programId));

export interface Claimable {
  /** SOL in fees waiting on the bonding curve, in lamports. */
  curve: bigint;
  /** SOL in fees waiting in the graduated pool's locked position, in lamports. 0 before graduation. */
  pool: bigint;
  graduated: boolean;
}

export class Meteora {
  readonly conn: Connection;
  readonly config: PublicKey;
  readonly dbc: DynamicBondingCurveClient;
  readonly amm: CpAmm;

  constructor(conn: Connection, config: string | PublicKey) {
    this.conn = conn;
    this.config = new PublicKey(config);
    this.dbc = new DynamicBondingCurveClient(conn, 'confirmed');
    this.amm = new CpAmm(conn);
  }

  /** The coin's bonding-curve pool. Its address follows from the coin and the config, so it cannot be faked. */
  curveAddress(mint: PublicKey): PublicKey { return deriveDbcPoolAddress(NATIVE_MINT, mint, this.config); }
  /** The DAMM v2 pool the coin graduates to. */
  poolAddress(mint: PublicKey): PublicKey { return deriveDammV2PoolAddress(DAMM_V2_MIGRATION_FEE_ADDRESS[MigrationFeeOption.Customizable]!, mint, NATIVE_MINT); }
  /** The curve's state, or null when the coin has none under this config. */
  async curve(mint: PublicKey) { return (await this.dbc.state.getPool(this.curveAddress(mint)))?.poolState ?? null; }

  /**
   * Creates the coin and its curve, with an optional first buy by the payer. The launchpad wallet is the pool's
   * creator, so nothing the creator role can ever claim goes anywhere else; the launcher pays and buys.
   */
  async launchIxs(o: { mint: PublicKey; payer: PublicKey; creator: PublicKey; name: string; symbol: string; uri: string; firstBuy: bigint }): Promise<TransactionInstruction[]> {
    const tx = await this.dbc.creator.createPoolWithFirstBuy({
      createPoolParam: { baseMint: o.mint, config: this.config, name: o.name, symbol: o.symbol, uri: o.uri, payer: o.payer, poolCreator: o.creator },
      // Nobody can trade before this buy: the pool is created in the same transaction. So any amount out is fine.
      ...(o.firstBuy > 0n ? { firstBuyParam: { buyer: o.payer, buyAmount: new BN(o.firstBuy.toString()), minimumAmountOut: new BN(1), referralTokenAccount: null } } : {}),
    });
    return own(tx.instructions);
  }

  /** True once the coin's curve exists under this config with the launchpad wallet as its creator. */
  async landed(mint: PublicKey, lp: PublicKey): Promise<boolean> {
    const pool = await this.curve(mint);
    return !!pool && pool.config.equals(this.config) && pool.baseMint.equals(mint) && pool.creator.equals(lp);
  }

  /** The launchpad wallet's position in the graduated pool, with the SOL it can claim; null before graduation. */
  private async position(mint: PublicKey, owner: PublicKey) {
    const address = this.poolAddress(mint);
    const state = await this.amm.fetchPoolState(address);
    const quoteIsB = state.tokenBMint.equals(NATIVE_MINT);
    if (!quoteIsB && !state.tokenAMint.equals(NATIVE_MINT)) throw new Error('the graduated pool is not paired with SOL');
    let best: { position: PublicKey; positionNftAccount: PublicKey; fee: bigint } | null = null;
    for (const p of await this.amm.getUserPositionByPool(address, owner)) {
      const un = getUnClaimLpFee(state, p.positionState);
      const fee = BigInt((quoteIsB ? un.feeTokenB : un.feeTokenA).toString());
      if (!best || fee > best.fee) best = { position: p.position, positionNftAccount: p.positionNftAccount, fee };
    }
    return best ? { ...best, address, state } : null;
  }

  async claimable(mint: PublicKey, owner: PublicKey): Promise<Claimable | null> {
    const curve = await this.curve(mint);
    if (!curve) return null;
    const graduated = curve.isMigrated !== 0;
    const pos = graduated ? await this.position(mint, owner) : null;
    return { curve: BigInt(curve.partnerQuoteFee.toString()), pool: pos?.fee ?? 0n, graduated };
  }

  /** Claims the curve's SOL fees to the launchpad wallet. Coin-side fees do not exist: fees are collected in SOL. */
  async claimCurveIxs(mint: PublicKey, owner: PublicKey, lamports: bigint): Promise<TransactionInstruction[]> {
    const tx = await this.dbc.partner.claimPartnerTradingFee({
      pool: this.curveAddress(mint), feeClaimer: owner, payer: owner, maxBaseAmount: new BN(0), maxQuoteAmount: new BN(lamports.toString()), receiver: owner,
    });
    return own(tx.instructions);
  }

  /** Claims the graduated pool's SOL fees from the launchpad wallet's locked position. */
  async claimPoolIxs(mint: PublicKey, owner: PublicKey): Promise<TransactionInstruction[]> {
    const pos = await this.position(mint, owner);
    if (!pos) throw new Error('the launchpad wallet has no position in the graduated pool');
    const s = pos.state;
    const tx = await this.amm.claimPositionFee({
      owner, receiver: owner, feePayer: owner, pool: pos.address, position: pos.position, positionNftAccount: pos.positionNftAccount,
      tokenAMint: s.tokenAMint, tokenBMint: s.tokenBMint, tokenAVault: s.tokenAVault, tokenBVault: s.tokenBVault,
      tokenAProgram: getTokenProgram(s.tokenAFlag), tokenBProgram: getTokenProgram(s.tokenBFlag),
    });
    return own(tx.instructions);
  }
}
