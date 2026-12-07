import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { sideGain } from '../../server/rewards.ts';
import { ago, fmt, share, sol, usd, useEased, useNow, type CoinList, type ListedCoin, type Platform } from './live.ts';
import { onLink } from './route.ts';
import { Balance, CHANNEL, CoinImage, Empty, Logo, Logos, SplitBar, gainText } from './ui.tsx';

type Sort = 'new' | 'pot' | 'paid' | 'busy';
const SORTS: { k: Sort; t: string }[] = [{ k: 'new', t: 'Newest' }, { k: 'pot', t: 'Biggest pot' }, { k: 'paid', t: 'Most paid' }, { k: 'busy', t: 'Loudest' }];
const ORDER: Record<Sort, (a: ListedCoin, b: ListedCoin) => number> = {
  new: (a, b) => Number(b.platform) - Number(a.platform) || b.createdAt - a.createdAt,
  pot: (a, b) => b.pot - a.pot,
  paid: (a, b) => b.paidOut - a.paidOut,
  busy: (a, b) => b.voices.pump + b.voices.fomo - (a.voices.pump + a.voices.fomo) || b.lastHour - a.lastHour,
};
/** The furthest a gain can go either way, as text: 1.5x and 0.5x for a swing of 0.5. */
const most = (swing: number) => `${Number((1 + swing).toFixed(2))}×`;
const least = (swing: number) => `${Number((1 - swing).toFixed(2))}×`;

export function Home({ list, error }: { list: CoinList | null; error: string | null }) {
  return (
    <main>
      <Hero list={list} />
      {list ? (
        <>
          <Coins list={list} />
          <How list={list} />
        </>
      ) : <p className="wrap loading" role="status">{error ?? 'Loading coins…'}</p>}
    </main>
  );
}

function Hero({ list }: { list: CoinList | null }) {
  const t = list?.totals;
  const paid = useEased(t?.paidOut ?? 0);
  const swing = list?.sideSwing ?? 0.5;
  const voices = t?.voices ?? { pump: 0, fomo: 0 };
  // Every coin's voices together, and the gain that would make. Each coin has its own; this is the whole room.
  const r = { sideSwing: swing, sidePrior: list?.sidePrior ?? 2 } as never;
  const gain = { pump: sideGain(voices.pump, voices.fomo, r), fomo: sideGain(voices.fomo, voices.pump, r) };
  const fee = list ? share(list.tradeFeePct) : '3%';
  const Side = ({ p }: { p: Platform }) => (
    <div className={`side side-${p === 'pump' ? 'l' : 'r'}`}>
      <span className="side-name"><Logo p={p} size={26} />{CHANNEL[p].site}</span>
      <span className="side-gain">{gainText(gain[p])}</span>
      <small>{fmt(voices[p])} {voices[p] === 1 ? CHANNEL[p].one : CHANNEL[p].who}</small>
    </div>
  );
  return (
    <section className="hero" id="top">
      <div className="wrap">
        <div className="hero-in">
          <span className="chip"><Logos size={22} />Pays pump.fun callers and FOMO writers</span>
          <h1>Two crowds. One pot.<br /><span className="hl">Pull harder.</span></h1>
          <p className="sub">Launch on Meteora. <b>{fee} of every buy and sell</b> is paid in USDC to the holders who talk your coin up, on pump.fun and on FOMO. The louder side earns more.</p>
          <div className="row">
            <a className="btn btn-big" href="/launch" onClick={onLink}>Launch a coin</a>
            <a className="btn btn-big btn-ghost" href="#how">How it works</a>
          </div>
        </div>
        <motion.div className="panel stage" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.6, ease: 'easeOut' }} aria-label="Totals across every coin">
          <div className="stage-top">
            {Side({ p: 'pump' })}
            <div className="stage-mid">
              <p className="label">Paid to voices</p>
              <p className="big">{usd(paid)}<small>USDC</small></p>
            </div>
            {Side({ p: 'fomo' })}
          </div>
          <Balance gain={gain} />
          <p className="stage-foot">
            <span><b>{fmt(t?.coins ?? 0)}</b> coins</span>
            <span><b>{fmt(t?.paidCallouts ?? 0)}</b> posts paid</span>
            <span><b>{sol(t?.feesSol ?? 0)}</b> in fees claimed</span>
            <span>{list?.mode === 'demo' ? 'demo numbers' : 'live'} · all coins, last {list?.sideWindowHours ?? 24}h</span>
          </p>
        </motion.div>
      </div>
    </section>
  );
}

function Coins({ list }: { list: CoinList }) {
  const [sort, setSort] = useState<Sort>('new');
  const [q, setQ] = useState('');
  const now = useNow(15_000);
  const coins = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/^\$/, '');
    return list.coins.filter((c) => !s || c.name.toLowerCase().includes(s) || c.symbol.toLowerCase().includes(s) || c.mint === q.trim()).sort(ORDER[sort]);
  }, [list.coins, q, sort]);
  return (
    <section className="wrap section" id="coins">
      <div className="sec-head">
        <h2>Coins</h2>
        <div className="tools">
          <div className="tabs" role="tablist" aria-label="Sort coins">
            {SORTS.map((s) => <button key={s.k} role="tab" aria-selected={sort === s.k} className={sort === s.k ? 'on' : ''} onClick={() => setSort(s.k)}>{s.t}</button>)}
          </div>
          <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, ticker or address" aria-label="Search coins" />
        </div>
      </div>
      {coins.length ? (
        <div className="list">
          <p className="list-head" aria-hidden="true"><span>Coin</span><span>Gain and voices, each side</span><span>Pot</span><span>Paid out</span><span>Age</span></p>
          <ol>
            {coins.map((c, i) => (
              <motion.li key={c.mint} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.025, duration: 0.3 }}>
                <CoinRow c={c} now={now} />
              </motion.li>
            ))}
          </ol>
        </div>
      ) : (
        <Empty>{q ? 'No coin matches that.' : list.canLaunch ? 'No coins yet. Launch the first one.' : 'No coins yet. Launches open soon.'}</Empty>
      )}
    </section>
  );
}

function CoinRow({ c, now }: { c: ListedCoin; now: number }) {
  const fresh = now - c.createdAt < 6 * 3_600_000;
  return (
    <a className="coin-row" href={`/coin/${c.mint}`} onClick={onLink}>
      <span className="coin-id">
        <CoinImage coin={c} size={46} />
        <div>
          <p className="coin-name"><span>{c.name}</span>{c.platform ? <span className="tag tag-platform">platform</span> : fresh ? <span className="tag tag-new">new</span> : c.lastHour > 4 && <span className="tag tag-hot">{c.lastHour}/h</span>}</p>
          <p className="coin-sub">${c.symbol}{c.description ? ` · ${c.description}` : ''}</p>
        </div>
      </span>
      <Balance gain={c.gain} on={c.sidesOn} small ends={<p className="bal-ends"><span><Logo p="pump" size={15} />{gainText(c.gain.pump)} · {fmt(c.voices.pump)}</span><span>{fmt(c.voices.fomo)} · {gainText(c.gain.fomo)}<Logo p="fomo" size={15} /></span></p>} />
      <span className="num">{usd(c.pot)}</span>
      <span className="num num-paid">{usd(c.paidOut)}</span>
      <span className="num dim">{ago(now - c.createdAt)}</span>
    </a>
  );
}

function How({ list }: { list: CoinList }) {
  const fee = share(list.tradeFeePct);
  const kept = share((list.tradeFeePct * (100 - list.protocolPct)) / 100);
  const steps = [
    { t: 'Launch', d: `Name it, add an image, sign once. It trades on Meteora against SOL with a ${fee} fee on every buy and sell. Launching costs ${list.feeSol} SOL.` },
    { t: 'Speak up', d: 'Holders call it out on pump.fun or write a thesis on FOMO. Both are picked up within seconds and the bag is checked on-chain.' },
    { t: 'Louder earns more', d: `Voices are counted per side over ${list.sideWindowHours} hours. The side with more is paid up to ${most(list.sideSwing)} per post, the quieter one down to ${least(list.sideSwing)}.` },
    { t: 'Paid in USDC', d: 'After a short hold, the reward lands in the wallet as USDC. Nothing to claim, nothing to sign.' },
  ];
  return (
    <section className="wrap section" id="how">
      <div className="sec-head"><h2>How it works</h2></div>
      <ol className="steps">
        {steps.map((s, i) => <li key={s.t}><span className="step-n">{i + 1}</span><h3>{s.t}</h3><p>{s.d}</p></li>)}
      </ol>
      <Bench swing={list.sideSwing} hours={list.sideWindowHours} prior={list.sidePrior} />
      <div className="panel fee">
        <div>
          <h2>Where the {fee} goes</h2>
          <p>The fee is taken by the coin's Meteora pool, in SOL. Meteora keeps {share(list.protocolPct)} of it. The other {kept} of each trade is split like this, on every coin.</p>
        </div>
        <SplitBar split={list.split} platform={list.platform?.symbol} />
      </div>
      <p className="how-note">Launchers cannot earn from their own coin. Liquidity is locked when a coin graduates. Every payout is checked against the chain twice, and every transfer is written down before it is sent, so nobody is paid twice.</p>
    </section>
  );
}

/** Try the gain: move the two sliders and see what each side is paid at. The same maths the engine pays with. */
function Bench({ swing, hours, prior }: { swing: number; hours: number; prior: number }) {
  const [n, setN] = useState({ pump: 14, fomo: 5 });
  const r = { sideSwing: swing, sidePrior: prior } as never;
  const gain = { pump: sideGain(n.pump, n.fomo, r), fomo: sideGain(n.fomo, n.pump, r) };
  return (
    <div className="panel bench" id="gain">
      <div className="bench-copy">
        <h3>Two crowds, one pot. It leans toward the louder one.</h3>
        <p>A voice is one account with a post that counted in the last {hours} hours, however often it posts. Level sides are both paid at 1×. When one pulls ahead it earns more and the other less, by the same amount.</p>
      </div>
      <div className="bench-desk">
        {(['pump', 'fomo'] as const).map((p) => (
          <label key={p} className="fader">
            <Logo p={p} size={26} />
            <input type="range" min={0} max={40} value={n[p]} onChange={(e) => setN((v) => ({ ...v, [p]: Number(e.target.value) }))} aria-label={`${CHANNEL[p].site} ${CHANNEL[p].who}`} />
            <output>{n[p]}</output>
          </label>
        ))}
        <Balance gain={gain} />
        <dl className="bench-out">
          <div><dt>A pump.fun callout pays</dt><dd className="c-l">{gainText(gain.pump)}</dd></div>
          <div><dt>A FOMO thesis pays</dt><dd className="c-r">{gainText(gain.fomo)}</dd></div>
        </dl>
      </div>
    </div>
  );
}
