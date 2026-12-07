// What every coin launched here is created with on Meteora. Built from the SDK, nothing is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey } from '@solana/web3.js';
import { NATIVE_MINT } from '@solana/spl-token';
import { CollectFeeMode, MigrationFeeOption, MigrationOption, feeNumeratorToBps } from '@meteora-ag/dynamic-bonding-curve-sdk';
import { meteora } from '../server/config.ts';
import { Meteora, configProblems, curveParams } from '../server/launchpad/meteora.ts';
import { Registry } from '../server/launchpad/registry.ts';
import { checkSettings } from '../server/settings.ts';

const settings = { feeBps: 300, initialMcapSol: 30, migrationMcapSol: 400, supply: 1_000_000_000, decimals: 6 };

test('the config charges a flat 3% on every buy and sell, in SOL, with nothing for the creator role', () => {
  const p = curveParams(settings);
  const base = p.poolFees.baseFee;
  assert.equal(base.cliffFeeNumerator.toString(), '30000000', '3% of Meteora\'s 1e9 fee denominator');
  assert.equal(feeNumeratorToBps(base.cliffFeeNumerator), 300);
  assert.deepEqual([base.firstFactor, base.secondFactor.toString(), base.thirdFactor.toString()], [0, '0', '0'], 'no schedule: the fee never steps down');
  assert.equal(p.poolFees.dynamicFee, null, 'no extra fee in volatile moments');
  assert.equal(p.collectFeeMode, CollectFeeMode.QuoteToken);
  assert.equal(p.creatorTradingFeePercentage, 0);
  assert.equal(p.enableFirstSwapWithMinFee, false, 'the first buy pays the fee like any other trade');
  assert.equal(p.poolCreationFee.toString(), '0');
});

test('on graduation all liquidity is locked for good in the fee claimer\'s position, at the same 3%', () => {
  const p = curveParams(settings);
  assert.equal(p.migrationOption, MigrationOption.MET_DAMM_V2);
  assert.equal(p.migrationFeeOption, MigrationFeeOption.Customizable);
  assert.equal(p.migratedPoolFee.poolFeeBps, 300);
  assert.equal(p.migratedPoolFee.collectFeeMode, 0, 'graduated pool fees are in SOL too');
  assert.deepEqual(
    [p.partnerPermanentLockedLiquidityPercentage, p.partnerLiquidityPercentage, p.creatorLiquidityPercentage, p.creatorPermanentLockedLiquidityPercentage],
    [100, 0, 0, 0],
  );
  assert.deepEqual([p.migrationFee.feePercentage, p.migrationFee.creatorFeePercentage], [0, 0]);
});

test('the coin has a fixed supply nobody can change, and the curve runs from the start to the graduation cap', () => {
  const p = curveParams(settings);
  assert.equal(p.tokenType, 0, 'classic SPL token');
  assert.equal(p.tokenDecimal, 6);
  assert.equal(p.tokenUpdateAuthority, 1, 'immutable');
  assert.ok(p.migrationQuoteThreshold.gtn(0));
  assert.ok(p.curve.length >= 1 && p.curve[0]!.sqrtPrice.gt(p.sqrtStartPrice));
  const cheap = curveParams({ ...settings, feeBps: 100 });
  assert.equal(feeNumeratorToBps(cheap.poolFees.baseFee.cliffFeeNumerator), 100);
  assert.equal(cheap.migratedPoolFee.poolFeeBps, 100, 'TRADE_FEE_BPS sets both');
  assert.equal(meteora.feeBps, 300, 'the default is 3%');
});

test('a config that would send fees anywhere else, or in anything but SOL, is refused', () => {
  const lp = Keypair.generate().publicKey;
  const good = { feeClaimer: lp, quoteMint: NATIVE_MINT, creatorTradingFeePercentage: 0, collectFeeMode: 0, migrationOption: 1, migrationFeeOption: 6 };
  assert.deepEqual(configProblems(good, lp), []);
  assert.equal(configProblems({ ...good, feeClaimer: Keypair.generate().publicKey }, lp).length, 1);
  assert.equal(configProblems({ ...good, quoteMint: new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v') }, lp).length, 1);
  assert.equal(configProblems({ ...good, creatorTradingFeePercentage: 50, collectFeeMode: 1 }, lp).length, 2);
  assert.equal(configProblems({ ...good, migrationOption: 0, migrationFeeOption: 2 }, lp).length, 2);
});

test('a coin\'s curve and pool addresses follow from its mint and this site\'s config alone', () => {
  const conn = { rpcEndpoint: 'http://127.0.0.1:1', commitment: 'confirmed' } as never;
  const a = new Meteora(conn, Keypair.generate().publicKey), b = new Meteora(conn, Keypair.generate().publicKey);
  const mint = Keypair.generate().publicKey, other = Keypair.generate().publicKey;
  assert.ok(a.curveAddress(mint).equals(a.curveAddress(mint)));
  assert.ok(!a.curveAddress(mint).equals(a.curveAddress(other)), 'one coin\'s claim can never point at another coin\'s curve');
  assert.ok(!a.curveAddress(mint).equals(b.curveAddress(mint)), 'nor at a curve under someone else\'s config');
  assert.ok(!a.poolAddress(mint).equals(a.poolAddress(other)));
});

test('the registry remembers where each coin trades; coins from before the move stay on pump.fun', () => {
  const reg = new Registry(':memory:');
  const coin = { name: 'n', symbol: 'S', description: '', image: '', uri: '', website: null, twitter: null, telegram: null, launcher: 'L', created_at: 1, last_valid: 0, dev_buy: '0' };
  reg.addCoin({ ...coin, mint: 'new', venue: 'meteora', config: 'CONFIG_A' }, 'live');
  assert.deepEqual([reg.coin('new')!.venue, reg.coin('new')!.config], ['meteora', 'CONFIG_A'], 'the config it was launched under stays with the coin');
  reg.db.exec("INSERT INTO coins(mint, name, symbol, description, image, uri, launcher, created_at, status, last_valid) VALUES ('old', 'o', 'O', '', '', '', 'L', 0, 'live', 0)");
  assert.deepEqual([reg.coin('old')!.venue, reg.coin('old')!.config], ['pump', null], 'a row written without a venue is a pump.fun coin');
});

test('fee and curve settings Meteora would refuse are named before anything is built', () => {
  const errs = (env: Record<string, string>) => checkSettings(env).errors.join('\n');
  assert.equal(errs({ TRADE_FEE_BPS: '300', INITIAL_MCAP_SOL: '30', MIGRATION_MCAP_SOL: '400', SIDE_SWING: '0.5' }), '');
  assert.match(errs({ TRADE_FEE_BPS: '3' }), /TRADE_FEE_BPS must be between 25 and 1000/);
  assert.match(errs({ TRADE_FEE_BPS: '2500' }), /TRADE_FEE_BPS/);
  assert.match(errs({ INITIAL_MCAP_SOL: '500' }), /MIGRATION_MCAP_SOL must be above INITIAL_MCAP_SOL/);
  assert.match(errs({ SIDE_SWING: '2' }), /SIDE_SWING must be between 0 and 1/);
  assert.match(errs({ METEORA_CONFIG: 'nope' }), /METEORA_CONFIG is not a Solana address/);
  assert.match(checkSettings({ PUMP_IPFS_URL: 'https://pump.fun/api/ipfs' }).warnings.join('\n'), /no longer read/);
});
