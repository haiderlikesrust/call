import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ago, clock, compact, fmt, pct, share, short, sol, usd, useEased, useNow, usePoll, type CoinList, type LaunchpadView, type PublicCallout, type Snapshot } from './live.ts';
import { onLink } from './route.ts';
import { Avatar, Balance, CHANNEL, CoinArt, CoinImage, Empty, Logo, SplitBar, XLogo, gainText, side, who } from './ui.tsx';

const WHY: Record<string, string> = {
  'before-start': 'made before the coin launched', excluded: 'team wallet', dev: 'the dev cannot earn', group: 'squad callout',
  'not-pump-user': 'no pump.fun profile', 'low-quality': 'flagged low quality', 'not-holder': 'holds none', 'low-holding': 'bag too small', late: 'posted before buying',
  'low-followers': 'too few followers', 'new-account': 'account too new', rehearsal: 'made before payouts opened', cooldown: 'posted too soon', 'in-line': 'already has one in line', sold: 'sold before payout',
  deleted: 'post removed', 'payout-failed': 'transfer failed', 'no-profile': 'profile gone', expired: 'expired in line',
};
const minutes = (m: number) => `${m} minute${m === 1 ? '' : 's'}`;

type Live = Exclude<LaunchpadView, { pending: true }>;

export function CoinPage({ mint, list }: { mint: string; list: CoinList | null }) {
  const { data, error, status } = usePoll<LaunchpadView>(`/api/coins/${mint}`, 4_000);
  if (!data) {
    return (
      <main className="solo">
        <a className="back" href="/" onClick={onLink}>← All coins</a>
        <Empty>{status === 404 ? 'No coin by that address was launched here.' : error ?? 'Loading the coin…'}</Empty>
      </main>
    );
  }
  if ('pending' in data) {
    return (
      <main className="solo">
        <a className="back" href="/" onClick={onLink}>← All coins</a>
        <div className="coin-head"><CoinImage coin={data.coin} size={96} /><div className="coin-head-main"><h1>{data.coin.name}</h1><p className="coin-meta"><span className="chip">${data.coin.symbol}</span></p></div></div>
        <Empty>Waiting for the launch to land on Solana. This page fills in by itself the moment it does.</Empty>
      </main>
    );
  }
  return <Coin data={data} list={list} />;
}

function Coin({ data, list }: { data: Live; list: CoinList | null }) {
  const s = data.state;
  return (
    <main className="coin-page">
      <Header data={data} />
      <div className="coin-cols">
        <div className="coin-main">
          <Channels data={s} />
          <Feed data={s} />
          <Queue data={s} />
        </div>
        <div className="coin-side">
          <PotCard data={s} />
          <Board data={s} />
          <Burns data={s} />
          <Fees data={data} platformSymbol={data.platformSymbol ?? list?.platform?.symbol ?? null} />
        </div>
      </div>
      <Rules data={s} />
    </main>
  );
}

/** The coin's banner: its own art, softly blurred behind its name, with the ways to take part right under it. */
function Header({ data }: { data: Live }) {
  const c = data.coin;
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(c.mint); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* still selectable */ } };
  const meteora = c.venue === 'meteora';
  return (
    <header className="coin-hero">
      <div className="coin-hero-bg" aria-hidden="true"><CoinArt coin={c} /></div>
      <div className="coin-hero-in">
        <a className="back" href="/" onClick={onLink}>← All coins</a>
        <div className="coin-head">
          <CoinImage coin={c} size={112} />
          <div className="coin-head-main">
            <p className="coin-meta">
              {c.platform && <span className="tag tag-platform">platform coin</span>}
              <span className="chip">${c.symbol}</span>
              <button className="chip mono" onClick={copy} title="Copy the address">{copied ? 'Copied' : short(c.mint)}</button>
              <span className="chip">{meteora ? 'Meteora' : 'pump.fun'}{data.tradeFeePct ? ` · ${share(data.tradeFeePct)} per trade` : ''}</span>
            </p>
            <h1>{c.name}</h1>
            {c.description && <p className="coin-desc">{c.description}</p>}
          </div>
        </div>
        <div className="coin-actions">
          <a className="btn btn-big btn-soft" href={`https://pump.fun/coin/${c.mint}`} target="_blank" rel="noreferrer"><Logo p="pump" size={30} />Call it out on pump.fun</a>
          <a className="btn btn-big btn-soft" href="https://fomo.family" target="_blank" rel="noreferrer"><Logo p="fomo" size={30} />Write a thesis on FOMO</a>
          <a className="btn btn-big" href={meteora ? `https://jup.ag/swap/SOL-${c.mint}` : `https://pump.fun/coin/${c.mint}`} target="_blank" rel="noreferrer">Trade</a>
          {c.twitter && <a className="btn btn-big btn-ghost btn-icon" href={c.twitter} target="_blank" rel="noreferrer" aria-label="On X"><XLogo /></a>}
          {c.telegram && <a className="btn btn-big btn-ghost" href={c.telegram} target="_blank" rel="noreferrer">Telegram</a>}
          {c.website && <a className="btn btn-big btn-ghost" href={c.website} target="_blank" rel="noreferrer">Website</a>}
        </div>
      </div>
    </header>
  );
}

// ---------------------------------------------------------------- the summary: pot, channels, burn

function PotCard({ data }: { data: Snapshot }) {
  const { pots, stats, rules } = data;
  const reward = useEased(pots.reward);
  const floor = Math.min(100, (pots.reward / Math.max(1e-9, rules.potFloor)) * 100);
  const [pops, setPops] = useState<{ id: string; text: string }[]>([]);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const paid = data.feed.filter((c) => c.status === 'paid');
    if (!seen.current) { seen.current = new Set(paid.map((c) => c.id)); return; }
    const fresh = paid.filter((c) => !seen.current!.has(c.id)).slice(0, 3);
    for (const c of paid) seen.current.add(c.id);
    if (!fresh.length) return;
    setPops((p) => [...p, ...fresh.map((c) => ({ id: c.id, text: `${who(c)} +${usd(c.amount ?? 0)}` }))].slice(-3));
    const t = setTimeout(() => setPops((p) => p.filter((x) => !fresh.some((f) => f.id === x.id))), 3200);
    return () => clearTimeout(t);
  }, [data.feed]);
  return (
    <div className="panel pot-card">
      <p className="label">Reward pot</p>
      <p className="big">{usd(reward)}<small>USDC</small></p>
      <div className="pops" aria-hidden="true">
        <AnimatePresence>
          {pops.map((p) => <motion.span key={p.id} initial={{ opacity: 0, y: 8, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -14 }}>{p.text}</motion.span>)}
        </AnimatePresence>
      </div>
      {pots.reward < rules.potFloor && (
        <div className="floor">
          <div className="floor-bar"><i style={{ width: `${floor}%` }} /></div>
          <p>Payouts start at {usd(rules.potFloor)}.</p>
        </div>
      )}
      <dl className="facts">
        <div><dt>Paid out</dt><dd>{usd(stats.paidOut)}</dd></div>
        <div><dt>Posts paid</dt><dd>{fmt(stats.paidCallouts)}</dd></div>
      </dl>
    </div>
  );
}

function Channels({ data }: { data: Snapshot }) {
  const s = data.sides;
  const lead = s.lead ? CHANNEL[s.lead] : null;
  return (
    <div className="panel" id="channels">
      <div className="panel-head">
        <p className="label">The two sides, last {s.windowHours}h</p>
        {s.on && <span className="live-tag"><i className="live-dot" />live</span>}
      </div>
      <Balance gain={s.gain} on={s.on} ends={(
        <p className="meter-ends">
          <span><Logo p="pump" size={22} /><b>{gainText(s.gain.pump)}</b>{fmt(s.voices.pump)} {s.voices.pump === 1 ? 'caller' : 'callers'}</span>
          <span>{fmt(s.voices.fomo)} {s.voices.fomo === 1 ? 'writer' : 'writers'}<b>{gainText(s.gain.fomo)}</b><Logo p="fomo" size={22} /></span>
        </p>
      )} />
      <p className="panel-note">
        {!s.on
          ? (data.health.fomo === null ? 'Only pump.fun is being read, so every post is paid at 1×.' : 'FOMO theses cannot be read right now, so every post is paid at 1× until they can.')
          : lead
            ? `${lead.site} is louder, so a ${lead.post} there is paid at ${gainText(s.gain[s.lead!])}. Posting on the other side is what brings it level.`
            : 'Both sides are level and paid at 1×. The next voice tips it.'}
      </p>
    </div>
  );
}

function Burns({ data }: { data: Snapshot }) {
  const now = useNow(5000);
  const burned = useEased(data.stats.burnedCoin);
  return (
    <div className="panel" id="burns">
      <p className="label">Bought back and burned</p>
      <p className="big burn-big">{compact(burned)}<small>${data.coin.symbol}</small></p>
      <ul className="burns">
        {data.burns.slice(0, 2).map((b) => (
          <li key={b.id}><span><b>{compact(b.coin ?? 0)}</b> burned {ago(now - b.at)} ago</span>
            {data.mode !== 'demo' && b.sig ? <a href={`https://solscan.io/tx/${b.sig}`} target="_blank" rel="noreferrer">receipt</a> : <span>{usd(b.usdc)}</span>}</li>
        ))}
        {data.burns.length === 0 && <li className="panel-empty">The first burn follows the first paid posts.</li>}
      </ul>
    </div>
  );
}

function Fees({ data, platformSymbol }: { data: Live; platformSymbol: string | null }) {
  const c = data.coin;
  return (
    <div className="panel">
      <p className="label">Where this coin's fees go</p>
      <SplitBar split={data.state.split} platform={platformSymbol} />
      <dl className="facts">
        <div><dt>Fees claimed</dt><dd>{sol(data.sol.fees)}</dd></div>
        {c.platform
          ? <div><dt>From other coins</dt><dd>{sol(data.sol.fromOthers)}</dd></div>
          : <div><dt>Sent to {platformSymbol ? `$${platformSymbol}` : 'platform'}</dt><dd>{sol(data.sol.toPlatform)}</dd></div>}
      </dl>
      <p className="panel-note">
        {data.tradeFeePct ? (c.venue === 'meteora'
          ? `Every buy and sell pays ${share(data.tradeFeePct)}${data.protocolPct ? `, of which Meteora keeps ${share(data.protocolPct)}` : ''}. `
          : `Every buy and sell pays pump.fun's creator fee, ${share(data.tradeFeePct)}, into this coin's own vault. `) : ''}
        Fees arrive in SOL and are swapped to USDC before anyone is paid.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- live feed

function Feed({ data }: { data: Snapshot }) {
  const now = useNow();
  const hold = data.rules.holdMinutes * 60_000;
  const demo = data.mode === 'demo';
  return (
    <div className="panel" id="live">
      <div className="panel-head">
        <p className="label">Posts, as they land</p>
        <span className="live-tag"><i className="live-dot" />live</span>
      </div>
      <ol className="feed" aria-label="Latest posts">
        <AnimatePresence initial={false}>
          {data.feed.slice(0, 12).map((c) => <FeedRow key={c.id} c={c} now={now} hold={hold} demo={demo} />)}
        </AnimatePresence>
        {data.feed.length === 0 && <li className="feed-empty">Nothing yet. Call it out on pump.fun or write a thesis on FOMO, and it shows up here within seconds.</li>}
      </ol>
      <p className="stages"><span><b>1</b>Bag checked on-chain</span><span><b>2</b>Held for {demo ? 'a few seconds' : minutes(data.rules.holdMinutes)}</span><span><b>3</b>In line, oldest first</span><span><b>4</b>Paid in USDC</span></p>
    </div>
  );
}

function FeedRow({ c, now, hold, demo }: { c: PublicCallout; now: number; hold: number; demo: boolean }) {
  const left = c.seenAt + hold - now;
  const p = side(c);
  const out = c.status === 'rejected' || c.status === 'expired';
  return (
    <motion.li layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 26 }} className={`call is-${c.status}`}>
      <Avatar c={c} />
      <div className="call-main">
        <p className="call-who"><b>{who(c)}</b><span>{pct(c.holdPct)} held</span>{c.followers !== null && <span>{compact(c.followers)} followers</span>}<span>{ago(now - c.createdAt)}</span></p>
        {c.thesis && <p className="call-text">{c.thesis}</p>}
      </div>
      <div className="call-end">
        {c.status === 'paid' && (<><b className="paid">+{usd(c.amount ?? 0)}</b>{c.sig && !demo ? <a href={`https://solscan.io/tx/${c.sig}`} target="_blank" rel="noreferrer">{gainText(c.gain)} · receipt</a> : <small>at {gainText(c.gain)}</small>}</>)}
        {c.status === 'maturing' && (<><b className={`ring ring-${p}`} style={{ ['--p' as string]: `${Math.min(100, Math.max(0, (1 - left / hold) * 100))}%` }}>{left > 0 ? clock(left) : '…'}</b><small>~{usd(c.estimate ?? 0)}</small></>)}
        {(c.status === 'ready' || c.status === 'sending') && (<><b>{c.status === 'sending' ? 'Sending' : 'In line'}</b><small>~{usd(c.estimate ?? c.amount ?? 0)}</small></>)}
        {out && <small className="why">{WHY[c.reason ?? ''] ?? 'not eligible'}</small>}
      </div>
    </motion.li>
  );
}

// ---------------------------------------------------------------- top voices, the line

function Board({ data }: { data: Snapshot }) {
  return (
    <div className="panel">
      <p className="label">Top voices</p>
      {data.board.length ? (
        <ol className="board">
          {data.board.slice(0, 6).map((b, i) => (
            <li key={b.wallet}>
              <span className="board-n">{i + 1}</span><Avatar c={b} size={34} />
              <span className="board-who"><b>{who(b)}</b><small>{b.n} {b.n === 1 ? 'post' : 'posts'}</small></span>
              <b>{usd(b.total)}</b>
            </li>
          ))}
        </ol>
      ) : <p className="panel-empty">Fills in as the first rewards land.</p>}
    </div>
  );
}

function Queue({ data }: { data: Snapshot }) {
  const now = useNow();
  if (!data.queue.length) return null;
  return (
    <section className="panel" id="queue">
      <p className="label">{data.queue.length} waiting to be paid</p>
      <ol className="tickets">
        <AnimatePresence initial={false}>
          {data.queue.slice(0, 9).map((c) => (
            <motion.li layout key={c.id} className={`ticket ${c.payableNow ? 'next' : ''}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }}>
              <Avatar c={c} size={36} /><b className="ticket-who">{who(c)}</b>
              <span className="ticket-est">~{usd(c.estimate ?? 0)}</span>
              <span className="ticket-wait">at {gainText(c.gain)} · {ago(now - (c.readyAt ?? now))} in line</span>
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------- rules

function Rules({ data }: { data: Snapshot }) {
  const r = data.rules;
  const demo = data.mode === 'demo';
  const reach = Math.round((1 - r.baseScore - r.bagWeight) * 100);
  const sameMin = r.minFollowers === r.fomoMinFollowers;
  const list: [string, string][] = [
    ['Hold', `At least ${r.minHoldBps / 100}% of supply, read from the chain when you post and again right before you are paid.`],
    ['Keep holding', `${minutes(demo ? 2 : r.holdMinutes)} without selling. The lowest balance seen is the one that counts.`],
    ['Have a following', sameMin ? `${r.minFollowers}+ followers where you post.` : `${r.minFollowers}+ pump.fun followers for a callout, ${r.fomoMinFollowers}+ FOMO followers for a thesis.`],
    ['Take turns', `One reward every ${demo ? 10 : r.cooldownMinutes} minutes per account, one post in line at a time. Posting forty times is still one voice.`],
    ['Leave it up', 'Removing the post before payout gives up the reward. The launcher can never earn.'],
  ];
  return (
    <section id="rules">
      <div className="panel rules">
        <div>
          <h2>What one post pays</h2>
          <p className="formula"><span>pot</span> × <span>{r.maxPotShareBps / 100}%</span> × (<span>{Math.round(r.baseScore * 100)}%</span> + <span>{Math.round(r.bagWeight * 100)}%</span> × bag × streak + <span>{reach}%</span> × reach) × <span>gain</span></p>
          <ul className="rules-notes">
            <li>Every post that qualifies starts at {Math.round(r.baseScore * 100)}%. Your bag adds up to {Math.round(r.bagWeight * 100)}% (full at {r.holdFullBps / 100}% of supply), your followers up to {reach}% (full at {compact(r.followersFull)}).</li>
            <li>The gain is your side's: up to {gainText(1 + r.sideSwing)} when it is the louder one, down to {gainText(1 - r.sideSwing)} when it is the quieter. It is locked when your hold ends.</li>
            <li>Keeping your bag from one paid post to the next grows the bag part {Math.round(r.holdStreakRate * 100)}% each time, up to {r.holdStreakCap}×.</li>
            <li>Anything under {usd(r.minPayout)} waits for a bigger pot, and waiting in line adds up to {r.agingCap}×.</li>
          </ul>
        </div>
        <dl className="rules-list">{list.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
      </div>
    </section>
  );
}
