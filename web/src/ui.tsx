// Small pieces every page uses: the mark, the two channels' logos and balance, coin images, avatars, the fee split.
import { useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { hue, share, short, type LaunchpadList, type Platform } from './live.ts';

/** What each channel is called on the site. Left is pump.fun, right is FOMO. */
export const CHANNEL: Record<Platform, { site: string; post: string; posts: string; who: string; one: string }> = {
  pump: { site: 'pump.fun', post: 'callout', posts: 'callouts', who: 'callers', one: 'caller' },
  fomo: { site: 'FOMO', post: 'thesis', posts: 'theses', who: 'writers', one: 'writer' },
};
export const side = (c: { platform?: string }): Platform => (c.platform === 'fomo' ? 'fomo' : 'pump');
/** A gain as it is shown everywhere: 1.27x. */
export const gainText = (g: number): string => `${g.toFixed(2)}×`;

/**
 * The mark: a T made of the rope. The top bar is the rope (mint for pump.fun, periwinkle for FOMO) and the stem is
 * the centre flag. Hovering the brand gives the rope a tug.
 */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg className="brand-mark" viewBox="0 0 42 32" width={(size * 42) / 32} height={size} aria-hidden="true">
      <g className="rope">
        <rect x="0" y="0" width="20" height="9" rx="4.5" fill="var(--l)" />
        <rect x="22" y="0" width="20" height="9" rx="4.5" fill="var(--r)" />
      </g>
      <rect className="flag" x="16.5" y="5" width="9" height="27" rx="4.5" fill="var(--ink)" />
    </svg>
  );
}
/** The mark and the name, as live text so it is sharp at any size. */
export function Wordmark({ size = 22, name }: { size?: number; name: string }) {
  return <><Mark size={size} /><span className="brand-name" style={{ fontSize: size * 1.1 }}>{name.toLowerCase()}</span></>;
}

/** pump.fun's and FOMO's own logos, as small app icons. */
export function Logo({ p, size = 22 }: { p: Platform; size?: number }) {
  return <img className="logo" src={`/brands/${p}.png`} alt={CHANNEL[p].site} width={size} height={size} style={{ width: size, height: size }} />;
}
export const Logos = ({ size = 22 }: { size?: number }) => <span className="logos"><Logo p="pump" size={size} /><Logo p="fomo" size={size} /></span>;

export const XLogo = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path fill="currentColor" d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.4 22H3.3l7.3-8.3L2.9 2h6.4l4.4 5.9L18.9 2Zm-1.1 18.1h1.7L8.3 3.8H6.5l11.3 16.3Z" /></svg>
);

export function CoinImage({ coin, size }: { coin: { image: string; symbol: string; mint: string }; size: number }) {
  const [bad, setBad] = useState(false);
  return coin.image && !bad
    ? <img className="coin-img" src={coin.image} alt="" width={size} height={size} referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)} style={{ width: size, height: size }} />
    : (
      <span className="coin-img coin-img-none" style={{ width: size, height: size, ['--h' as string]: hue(coin.mint), fontSize: size * 0.3 }} aria-hidden="true">
        {coin.symbol.slice(0, 2)}
      </span>
    );
}

/** An avatar, with its channel's logo in the corner when the channel is known. */
export function Avatar({ c, size = 40 }: { c: { wallet: string; avatar: string | null; platform?: string }; size?: number }) {
  const [bad, setBad] = useState(false);
  const face = c.avatar && !bad
    ? <img className="ava" src={c.avatar} alt="" width={size} height={size} referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)} style={{ width: size, height: size }} />
    : <span className="ava ava-none" style={{ width: size, height: size, ['--h' as string]: hue(c.wallet) }} aria-hidden="true" />;
  return <span className="ava-wrap">{face}{c.platform && <Logo p={side(c)} size={Math.round(size * 0.42)} />}</span>;
}

export const who = (c: { username: string | null; wallet: string }) => c.username ?? short(c.wallet);

/**
 * The balance between the channels, as one bar: mint from the left, periwinkle from the right. The two gains
 * always add up to 2, so the left's share of the bar is its gain over 2: half and half when they are level.
 */
export function Balance({ gain, on = true, small, ends }: { gain: { pump: number; fomo: number }; on?: boolean; small?: boolean; ends?: ReactNode }) {
  const left = Math.max(4, Math.min(96, (gain.pump / (gain.pump + gain.fomo || 2)) * 100));
  return (
    <div className={`bal ${small ? 'bal-sm' : ''} ${on ? '' : 'bal-off'}`} role="img" aria-label={`pump.fun callouts are paid at ${gainText(gain.pump)}, FOMO theses at ${gainText(gain.fomo)}`}>
      <div className="bal-bar">
        <motion.i className="bal-l" initial={false} animate={{ width: `${left}%` }} transition={{ type: 'spring', stiffness: 90, damping: 16 }} />
        <i className="bal-r" />
      </div>
      {ends}
    </div>
  );
}

/** Where a coin's fees go, as one bar and its legend. */
export function SplitBar({ split, platform, compact }: { split: LaunchpadList['split']; platform?: string | null; compact?: boolean }) {
  const parts = [
    { k: 'reward', v: split.reward, t: 'to the coin\'s voices on both channels, swapped to USDC' },
    { k: 'burn', v: split.burn, t: 'buys the coin back and burns it' },
    { k: 'platform', v: split.platform, t: `to ${platform ? `$${platform}` : 'the platform coin'}'s voices` },
  ].filter((p) => p.v > 0);
  return (
    <div className={`split ${compact ? 'split-compact' : ''}`}>
      <div className="split-bar" role="img" aria-label={parts.map((p) => `${share(p.v)} ${p.t}`).join(', ')}>
        {parts.map((p) => <i key={p.k} className={`seg seg-${p.k}`} style={{ flexGrow: p.v }}><b>{share(p.v)}</b></i>)}
      </div>
      {!compact && (
        <ul className="split-legend">
          {parts.map((p) => <li key={p.k}><i className={`dot seg-${p.k}`} /><b>{share(p.v)}</b> {p.t}</li>)}
        </ul>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
