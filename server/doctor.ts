// npm run doctor: read-only preflight. Sends no transactions and prints no secrets.
import { Connection, PublicKey } from '@solana/web3.js';
import { DynamicBondingCurveClient, feeNumeratorToBps } from '@meteora-ag/dynamic-bonding-curve-sdk';
import { LAMPORTS, SOL_MINT, USDC_MINT, config, fomo, launchpad, meteora, mode, rules, split } from './config.ts';
import { keypair } from './chain.ts';
import { Meteora, PROTOCOL_PCT, configProblems } from './launchpad/meteora.ts';
import { Registry } from './launchpad/registry.ts';
import { LiveSource } from './pumpApi.ts';
import { checkSettings, report } from './settings.ts';

if (report(checkSettings(process.env), 'npm run doctor')) process.exit(1);

let bad = 0;
const check = async (name: string, fn: () => Promise<string>) => {
  try { console.log(`  ok    ${name}: ${await fn()}`); } catch (e) { bad++; console.log(`  FIX   ${name}: ${e instanceof Error ? e.message : e}`); }
};
const fail = (m: string): never => { throw new Error(m); };

console.log(`mode: ${mode}`);
const conn = new Connection(config.rpcUrl, 'confirmed');
await check('RPC', async () => `slot ${await conn.getSlot()}${config.rpcUrl.includes('api.mainnet-beta') ? ' (public RPC: fine for testing, use a paid one live)' : ''}`);

const key = launchpad.secret ? keypair(launchpad.secret) : null;
const registry = new Registry(launchpad.dir);
await check('launchpad wallet', async () => {
  if (!key) fail('set LAUNCHPAD_SECRET_KEY: a NEW wallet that only this site uses. Until then launches stay closed');
  const sol = (await conn.getBalance(key!.publicKey)) / LAMPORTS;
  const held = Number(registry.solHeldForCoins()) / LAMPORTS;
  const free = sol - held;
  if (free < config.minSolReserve) fail(`${key!.publicKey.toBase58()} has ${free.toFixed(4)} SOL of its own (${sol} in all, ${held} owed to coins). It needs ${config.minSolReserve}+ for network fees and new USDC accounts`);
  return `${key!.publicKey.toBase58()}, ${sol} SOL (${held} owed to coins)`;
});

await check('SOL to USDC route', async () => {
  const q = new URLSearchParams({ inputMint: SOL_MINT, outputMint: USDC_MINT, amount: String(Math.round(launchpad.minSwapSol * LAMPORTS)), slippageBps: String(config.swapSlippageBps) });
  const r = await fetch(`${config.jupiterBase}/quote?${q}`, { headers: config.jupiterKey ? { 'x-api-key': config.jupiterKey } : {} });
  if (!r.ok) fail(`Jupiter answered ${r.status}${config.jupiterKey ? '' : ': set JUPITER_API_KEY'}. Fees cannot be turned into USDC without it`);
  const body = await r.json() as { outAmount: string };
  return `${launchpad.minSwapSol} SOL is ${(Number(body.outAmount) / 1e6).toFixed(2)} USDC now`;
});

const configKey = meteora.config || registry.get('meteora_config');
const onMeteora = registry.coins('live').filter((c) => c.venue === 'meteora').length + registry.coins('pending').filter((c) => c.venue === 'meteora').length;
if (onMeteora) await check('Meteora config', async () => {
  // New coins launch on pump.fun. This is for the ones launched while the site was on Meteora.
  if (!configKey) fail(`${onMeteora} coin(s) trade on Meteora, but no config is on record. Set METEORA_CONFIG to the one they were launched under`);
  const cfg = await new DynamicBondingCurveClient(conn, 'confirmed').state.getPoolConfig(configKey!);
  if (!cfg) fail(`${configKey} is not a Meteora config on this network`);
  const wrong = key ? configProblems(cfg!, key.publicKey) : [];
  if (wrong.length) fail(`${configKey}: ${wrong.join('; ')}`);
  const fee = feeNumeratorToBps(cfg!.poolFees.baseFee.cliffFeeNumerator) / 100;
  const note = fee === meteora.feeBps / 100 ? '' : ` (TRADE_FEE_BPS says ${meteora.feeBps / 100}%: the config decides, and it cannot be changed)`;
  return `${configKey}, ${fee}% on every buy and sell${note}; Meteora keeps ${PROTOCOL_PCT}% of the fee`;
});

await check('platform coin', async () => {
  if (!launchpad.platformMint) fail(`set PLATFORM_MINT once the platform coin is launched through the site. Until then its ${split.platform}% share waits in the wallet`);
  const listed = registry.coin(launchpad.platformMint);
  if (!listed || listed.status !== 'live') fail('it is not in this site\'s registry. Launch it through the site, so its fees reach the launchpad wallet');
  if (listed!.venue === 'meteora') {
    if (!configKey || !key) fail('it trades on Meteora, which needs the config and the launchpad wallet above');
    if (!(await new Meteora(conn, listed!.config ?? configKey!).landed(new PublicKey(launchpad.platformMint), key!.publicKey))) fail('its Meteora curve was not found under the config it was launched with');
  }
  return `${listed!.name} ($${listed!.symbol}), on ${listed!.venue === 'meteora' ? 'Meteora' : 'pump.fun'}`;
});

await check('coins', async () => {
  const live = registry.coins('live');
  const met = live.filter((c) => c.venue === 'meteora').length;
  return `${live.length} launched here${met ? ` (${met} of them on Meteora)` : ''}, ${registry.coins('pending').length} waiting to land, ${(Number(registry.feesSol()) / LAMPORTS).toFixed(4)} SOL claimed in fees`;
});
await check('callout reads', async () => {
  // pump.fun's holder feed and gmgn's lists are how posts are found; both refuse many datacenter addresses.
  const mint = launchpad.platformMint || registry.coins('live')[0]?.mint || USDC_MINT;
  const src = new LiveSource({ mint, gmgn: true });
  const via = config.proxyUrl ? 'through PROXY_URL' : 'direct';
  const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).split(/\r?\n/)[0]!.slice(0, 80);
  const feed = await src.positions(0).then(() => null, why);
  const gmgn = await src.gmgnPage('pump', '').then(() => null, why);
  if (feed && gmgn) fail(`pump.fun feed (${feed}) and gmgn (${gmgn}) both refuse this server, ${via}. No callouts or FOMO theses can be found. ${config.proxyUrl ? 'Check the proxy, or try another one' : 'Set PROXY_URL to a residential proxy'}`);
  if (gmgn) fail(`pump.fun feed answers but gmgn refuses (${gmgn}), ${via}: FOMO theses cannot be read${config.proxyUrl ? '' : '. Set PROXY_URL to a residential proxy'}`);
  return `${feed ? `pump.fun feed refused (${feed}), gmgn answers: callouts are found through gmgn` : 'pump.fun feed and gmgn both answer'}, ${via}`;
});
console.log(`  split ${split.reward}% the coin's voices (in USDC) / ${split.burn}% buyback and burn / ${split.platform}% the platform coin's voices`);
console.log(`  channels: pump.fun callouts${fomo.enabled ? ' and FOMO theses (read from gmgn)' : ' only (FOMO_ENABLED=false)'}; the louder one is paid up to ${1 + rules.sideSwing}x, the quieter down to ${1 - rules.sideSwing}x`);
process.exit(bad ? 1 : 0);
