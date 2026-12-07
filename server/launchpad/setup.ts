// npm run meteora:setup: creates this site's Meteora config key, once. Every coin launched here uses it, so it is
// what fixes the trading fee, where that fee goes, the curve, and what happens to liquidity on graduation.
//
// Without --send it only prints what it would create. With --send it sends ONE transaction from the launchpad
// wallet (rent for the config account, about 0.01 SOL), saves the key in the data folder and prints it.
// A config cannot be edited afterwards: to change the fee or the curve, create a new one and point METEORA_CONFIG
// at it. Coins already launched keep the config they were launched with.
import { Connection, Keypair, sendAndConfirmTransaction } from '@solana/web3.js';
import { NATIVE_MINT } from '@solana/spl-token';
import { DynamicBondingCurveClient } from '@meteora-ag/dynamic-bonding-curve-sdk';
import { LAMPORTS, config, launchpad, meteora } from '../config.ts';
import { keypair } from '../chain.ts';
import { checkSettings, report } from '../settings.ts';
import { PROTOCOL_PCT, configProblems, curveParams } from './meteora.ts';
import { Registry } from './registry.ts';

if (report(checkSettings(process.env), 'npm run meteora:setup')) process.exit(1);
const send = process.argv.includes('--send');
const force = process.argv.includes('--new');

const fee = meteora.feeBps / 100;
console.log('The config this would create:');
console.log(`  fee      ${fee}% on every buy and sell, on the curve and on the pool it graduates to, collected in SOL`);
console.log(`           Meteora keeps ${PROTOCOL_PCT}% of that fee; the launchpad wallet claims the rest (${(fee * (100 - PROTOCOL_PCT)) / 100}% of each trade)`);
console.log(`  coin     ${meteora.supply.toLocaleString('en-US')} supply, ${meteora.decimals} decimals, nobody can mint more or change its metadata`);
console.log(`  curve    starts at a ${meteora.initialMcapSol} SOL market cap, graduates to a Meteora DAMM v2 pool at ${meteora.migrationMcapSol} SOL`);
console.log('  after    100% of the pool\'s liquidity is locked for good in a position the launchpad wallet owns');

if (!launchpad.secret) { console.error('\nSet LAUNCHPAD_SECRET_KEY first: the launchpad wallet creates the config and is its fee claimer.'); process.exit(1); }
const lp = keypair(launchpad.secret);
const registry = new Registry(launchpad.dir);
const conn = new Connection(config.rpcUrl, 'confirmed');
const client = new DynamicBondingCurveClient(conn, 'confirmed');

const existing = meteora.config || registry.get('meteora_config');
if (existing && !force) {
  const cfg = await client.state.getPoolConfig(existing);
  const bad = cfg ? configProblems(cfg, lp.publicKey) : ['it does not exist on this network'];
  console.log(`\nThis site already has a config: ${existing}${bad.length ? `\n  but ${bad.join('; ')}` : ' (it checks out)'}`);
  console.log('To create another one anyway, run it again with --new.');
  process.exit(bad.length ? 1 : 0);
}

// Building the parameters also checks them: a curve Meteora would refuse fails here, before anything is sent.
const params = curveParams();
const key = Keypair.generate();
const tx = await client.partner.createConfig2({ ...params, config: key.publicKey, feeClaimer: lp.publicKey, leftoverReceiver: lp.publicKey, quoteMint: NATIVE_MINT, payer: lp.publicKey });

if (!send) {
  console.log(`\nNothing was sent. It would be created by ${lp.publicKey.toBase58()}.`);
  console.log('Run `npm run meteora:setup -- --send` to create it (one transaction, about 0.01 SOL).');
  process.exit(0);
}
const sol = (await conn.getBalance(lp.publicKey)) / LAMPORTS;
if (sol < 0.02) { console.error(`\nThe launchpad wallet ${lp.publicKey.toBase58()} holds ${sol} SOL. It needs about 0.02 to create the config.`); process.exit(1); }
const sig = await sendAndConfirmTransaction(conn, tx, [lp, key], { commitment: 'confirmed' });
registry.set('meteora_config', key.publicKey.toBase58());
console.log(`\nCreated ${key.publicKey.toBase58()}  (${sig})`);
console.log('It is saved in the data folder, so launches open by themselves. To pin it, set:');
console.log(`  METEORA_CONFIG=${key.publicKey.toBase58()}`);
