import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { sideGain } from '../../server/rewards.ts';
import { ago, compact, fmt, share, sol, usd, useEased, useNow, type CoinList, type ListedCoin } from './live.ts';
import { onLink } from './route.ts';
import { Balance, CHANNEL, CoinArt, Empty, Logo, Logos, SplitBar, gainText } from './ui.tsx';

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
    <main className="home">
      <Intro list={list} />
      {list ? (
        <>
          <Ticker list={list} />
          <Tally list={list} />
          <Coins list={list} />
          <How list={list} />
        </>
      ) : <p className="loading" role="status">{error ?? 'Loading coins…'}</p>}
    </main>
  );
}

/** The opening: the promise in big type, and the mark's volume bars, turned up, beside it. */
function Intro({ list }: { list: CoinList | null }) {
  const fee = list ? share(list.tradeFeePct) : '0.3%';
  return (
    <section className="intro">
      <div className="intro-copy">
        <p className="kicker"><Logos size={20} />Pays pump.fun callers and FOMO writers</p>
        <h1 className="mega">Get loud.<br /><em>Get paid.</em></h1>
        <p className="sub">Launch on pump.fun. The creator fee, <b>{fee} of every buy and sell</b>, is paid in USDC to the holders who talk your coin up, on pump.fun and on FOMO. The louder side earns more.</p>
        <div className="row">
          <a className="btn btn-big" href="/launch" onClick={onLink}>Launch a coin</a>
          <a className="btn btn-big btn-ghost" href="#how">How it works</a>
        </div>
      </div>
      <div className="volume" aria-hidden="true">
        {[0.34, 0.52, 0.72, 1].map((h, i) => <motion.i key={i} initial={{ scaleY: 0.2, opacity: 0 }} animate={{ scaleY: 1, opacity: 1 }} transition={{ delay: 0.1 + i * 0.09, type: 'spring', stiffness: 120, damping: 14 }} style={{ height: `${h * 100}%` }}><span style={{ animationDelay: `${-i * 0.4}s` }} /></motion.i>)}
      </div>
    </section>
  );
}

/** Every coin going by, with its pot: the room at a glance. */
function Ticker({ list }: { list: CoinList }) {
  const coins = list.coins.slice(0, 16);
  if (coins.length < 3) return null;
  const row = coins.map((c) => (
    <a key={c.mint} className="tick" href={`/coin/${c.mint}`} onClick={onLink} tabIndex={-1}>
      <CoinArt coin={c} className="tick-art" />
      <b>${c.symbol}</b><span>{usd(c.pot)} pot</span>
    </a>
  ));
  return (
    <div className="ticker" aria-hidden="true">
      <div className="ticker-track"><div className="ticker-run">{row}</div><div className="ticker-run">{row}</div></div>
    </div>
  );
}

/** The whole room in four numbers, and which side is louder across every coin. */
function Tally({ list }: { list: CoinList }) {
  const t = list.totals;
  const paid = useEased(t.paidOut);
  const voices = t.voices;
  const r = { sideSwing: list.sideSwing, sidePrior: list.sidePrior } as never;
  const gain = { pump: sideGain(voices.pump, voices.fomo, r), fomo: sideGain(voices.fomo, voices.pump, r) };
  return (
    <section className="tally" aria-label="Totals across every coin">
      <dl className="tally-nums">
        <div className="tally-main"><dt>Paid to voices</dt><dd>{usd(paid)}<small>USDC</small></dd></div>
        <div><dt>Posts paid</dt><dd>{fmt(t.paidCallouts)}</dd></div>
        <div><dt>Coins</dt><dd>{fmt(t.coins)}</dd></div>
        <div><dt>Fees claimed</dt><dd>{sol(t.feesSol)}</dd></div>
      </dl>
      <div className="tally-sides">
        <p className="label">Who is louder, last {list.sideWindowHours}h{list.mode === 'demo' ? ' (demo)' : ''}</p>
        <Balance gain={gain} ends={(
          <p className="meter-ends">
            <span><Logo p="pump" size={20} /><b>{gainText(gain.pump)}</b>{fmt(voices.pump)} {voices.pump === 1 ? CHANNEL.pump.one : CHANNEL.pump.who}</span>
            <span>{fmt(voices.fomo)} {voices.fomo === 1 ? CHANNEL.fomo.one : CHANNEL.fomo.who}<b>{gainText(gain.fomo)}</b><Logo p="fomo" size={20} /></span>
          </p>
        )} />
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
    <section className="block" id="coins">
      <div className="sec-head">
        <h2>Coins</h2>
        <div className="tools">
          <div className="tabs" role="tablist" aria-label="Sort coins">
            {SORTS.map((s) => <button key={s.k} role="tab" aria-selected={sort === s.k} className={sort === s.k ? 'on' : ''} onClick={() => setSort(s.k)}>{s.t}</button>)}
          </div>
          <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search coins" aria-label="Search coins" />
        </div>
      </div>
      {coins.length ? (
        <ol className="tiles">
          {coins.map((c, i) => (
            <motion.li key={c.mint} layout initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 9) * 0.03, duration: 0.35 }}>
              <CoinTile c={c} now={now} />
            </motion.li>
          ))}
        </ol>
      ) : (
        <Empty>{q ? 'No coin matches that.' : list.canLaunch ? 'No coins yet. Launch the first one.' : 'No coins yet. Launches open soon.'}</Empty>
      )}
    </section>
  );
}

type TileCoin = Pick<ListedCoin, 'mint' | 'name' | 'symbol' | 'image' | 'description' | 'createdAt' | 'pot' | 'paidOut' | 'gain' | 'voices' | 'sidesOn' | 'lastHour' | 'platform'>;

/** One coin as a tile: its art, then its name, pot and how loud each side is. Also the launch page's preview. */
export function CoinTile({ c, now, href = `/coin/${c.mint}` }: { c: TileCoin; now: number; href?: string | null }) {
  const fresh = now - c.createdAt < 6 * 3_600_000;
  const tag = c.platform ? <span className="tag tag-platform">platform</span> : fresh ? <span className="tag tag-new">new</span> : c.lastHour > 4 ? <span className="tag tag-hot">{c.lastHour} posts/h</span> : null;
  const body = (
    <>
      <div className="tile-art">
        <CoinArt coin={c} />
        {tag && <span className="tile-tag">{tag}</span>}
      </div>
      <div className="tile-body">
        <div className="tile-head">
          <div className="tile-id">
            <p className="tile-name">{c.name}</p>
            <p className="tile-sub">${c.symbol} · {ago(now - c.createdAt)}</p>
          </div>
          <div className="tile-pot"><b>{usd(c.pot)}</b><small>in the pot</small></div>
        </div>
        {c.description && <p className="tile-desc">{c.description}</p>}
        <Balance gain={c.gain} on={c.sidesOn} small ends={(
          <p className="meter-ends">
            <span><Logo p="pump" size={14} />{gainText(c.gain.pump)} · {fmt(c.voices.pump)}</span>
            <span className="meter-mid">${compact(c.paidOut)} paid</span>
            <span>{fmt(c.voices.fomo)} · {gainText(c.gain.fomo)}<Logo p="fomo" size={14} /></span>
          </p>
        )} />
      </div>
    </>
  );
  return href ? <a className="tile" href={href} onClick={onLink}>{body}</a> : <div className="tile">{body}</div>;
}

function How({ list }: { list: CoinList }) {
  const fee = share(list.tradeFeePct);
  const steps = [
    { t: 'Launch', d: `Name it, add an image, sign once. It goes live on pump.fun against SOL, and its creator fee, ${fee} of every buy and sell, goes to its voices. Launching costs ${list.feeSol} SOL.` },
    { t: 'Speak up', d: 'Holders call it out on pump.fun or write a thesis on FOMO. Both are picked up within seconds and the bag is checked on-chain.' },
    { t: 'Louder earns more', d: `Voices are counted per side over ${list.sideWindowHours} hours. The side with more is paid up to ${most(list.sideSwing)} per post, the quieter one down to ${least(list.sideSwing)}.` },
    { t: 'Paid in USDC', d: 'After a short hold, the reward lands in the wallet as USDC. Nothing to claim, nothing to sign.' },
  ];
  return (
    <section className="block how" id="how">
      <div className="sec-head"><h2>How it works</h2></div>
      <ol className="steps">
        {steps.map((s, i) => <li key={s.t}><span className="step-n">0{i + 1}</span><h3>{s.t}</h3><p>{s.d}</p></li>)}
      </ol>
      <div className="how-pair">
        <Bench swing={list.sideSwing} hours={list.sideWindowHours} prior={list.sidePrior} />
        <div className="panel fee">
          <div>
            <h3>Where the creator fee goes</h3>
            <p>pump.fun pays each coin's creator fee, {fee} of every trade, in SOL into that coin's own vault. The site claims it and splits it like this, on every coin.</p>
          </div>
          <SplitBar split={list.split} platform={list.platform?.symbol} />
        </div>
      </div>
      <p className="how-note">Launchers cannot earn from their own coin. When a coin graduates to PumpSwap, its creator fee keeps coming. Every payout is checked against the chain twice, and every transfer is written down before it is sent, so nobody is paid twice.</p>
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
        <p>A voice is one account with a post that counted in the last {hours} hours, however often it posts. Level sides are both paid at 1×.</p>
      </div>
      <div className="bench-desk">
        {(['pump', 'fomo'] as const).map((p) => (
          <label key={p} className="fader">
            <Logo p={p} size={24} />
            <input type="range" min={0} max={40} value={n[p]} onChange={(e) => setN((v) => ({ ...v, [p]: Number(e.target.value) }))} aria-label={`${CHANNEL[p].site} ${CHANNEL[p].who}`} />
            <output>{n[p]}</output>
          </label>
        ))}
        <Balance gain={gain} />
        <dl className="bench-out">
          <div><dt>A pump.fun callout pays</dt><dd>{gainText(gain.pump)}</dd></div>
          <div><dt>A FOMO thesis pays</dt><dd>{gainText(gain.fomo)}</dd></div>
        </dl>
      </div>
    </div>
  );
}
