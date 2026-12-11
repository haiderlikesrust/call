// Small pieces every page uses: the mark, the two channels' logos and balance, coin images, avatars, the fee split.
import { useState, type ReactNode } from 'react';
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
 * The mark: a speech bubble with three rising volume bars, one voice getting louder. The bars are cut out of the
 * bubble in the page colour. Hovering the brand turns the volume up.
 */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg className="brand-mark" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <path fill="var(--accent)" d="M22 9h20c10.5 0 19 8.5 19 19v2c0 10.5-8.5 19-19 19H24.5l-9.3 7.4c-1.6 1.3-4 .1-3.9-2l.3-7.1C7.2 44 3 37.6 3 30v-2C3 17.5 11.5 9 22 9Z" />
      <rect className="vol vol-1" x="17" y="30" width="7.5" height="9" rx="3.75" fill="var(--bg)" />
      <rect className="vol vol-2" x="28.25" y="24" width="7.5" height="15" rx="3.75" fill="var(--bg)" />
      <rect className="vol vol-3" x="39.5" y="18" width="7.5" height="21" rx="3.75" fill="var(--bg)" />
    </svg>
  );
}
/** The mark and the name, as live text so it is sharp at any size. */
export function Wordmark({ size = 22, name }: { size?: number; name: string }) {
  return <><Mark size={size * 1.25} /><span className="brand-name" style={{ fontSize: size * 1.15 }}>{name.toLowerCase()}</span></>;
}

/** pump.fun's and FOMO's own logos, as small app icons. */
export function Logo({ p, size = 22 }: { p: Platform; size?: number }) {
  return <img className="logo" src={`/brands/${p}.png`} alt={CHANNEL[p].site} width={size} height={size} style={{ width: size, height: size }} />;
}
export const Logos = ({ size = 22 }: { size?: number }) => <span className="logos"><Logo p="pump" size={size} /><Logo p="fomo" size={size} /></span>;

export const XLogo = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path fill="currentColor" d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.4 22H3.3l7.3-8.3L2.9 2h6.4l4.4 5.9L18.9 2Zm-1.1 18.1h1.7L8.3 3.8H6.5l11.3 16.3Z" /></svg>
);

/**
 * A coin's picture. Coins without one get generated art: two soft colour fields picked from the address, so the
 * same coin always looks the same, with its ticker set large in the corner.
 */
export function CoinImage({ coin, size }: { coin: { image: string; symbol: string; mint: string }; size: number }) {
  const [bad, setBad] = useState(false);
  return coin.image && !bad
    ? <img className="coin-img" src={coin.image} alt="" width={size} height={size} referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)} style={{ width: size, height: size }} />
    : <span className="coin-img art-gen" style={{ width: size, height: size, ['--h' as string]: hue(coin.mint), fontSize: size * 0.26 }} aria-hidden="true"><b>{coin.symbol.slice(0, 4)}</b></span>;
}
/** The same picture as a cover, filling whatever box it is put in. */
export function CoinArt({ coin, className = '' }: { coin: { image: string; symbol: string; mint: string }; className?: string }) {
  const [bad, setBad] = useState(false);
  return coin.image && !bad
    ? <img className={`art ${className}`} src={coin.image} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)} />
    : <span className={`art art-gen ${className}`} style={{ ['--h' as string]: hue(coin.mint) }} aria-hidden="true"><b>${coin.symbol}</b></span>;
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

/** Bar heights for the meter: an uneven, speech-like contour, the same every time. */
const contour = (n: number) => Array.from({ length: n }, (_, i) => 0.28 + 0.72 * Math.abs(Math.sin(i * 0.83 + 0.4) * 0.65 + Math.sin(i * 0.31 + 1.2) * 0.35));

/**
 * The balance between the channels, as a volume meter: a row of soft bars, bright for pump.fun from the left and
 * dim for FOMO from the right. The two gains always add up to 2, so pump.fun's share of the bars is its gain over 2:
 * half and half when they are level. The big meter hums while the sides are live.
 */
export function Balance({ gain, on = true, small, ends }: { gain: { pump: number; fomo: number }; on?: boolean; small?: boolean; ends?: ReactNode }) {
  const n = small ? 22 : 44;
  const left = Math.round(Math.max(0.06, Math.min(0.94, gain.pump / (gain.pump + gain.fomo || 2))) * n);
  const hs = contour(n);
  return (
    <div className={`meter ${small ? 'meter-sm' : ''} ${on ? 'meter-on' : 'meter-off'}`} role="img" aria-label={`pump.fun callouts are paid at ${gainText(gain.pump)}, FOMO theses at ${gainText(gain.fomo)}`}>
      <div className="meter-bars">
        {hs.map((h, i) => <i key={i} className={i < left ? 'm-l' : 'm-r'} style={{ height: `${Math.round(h * 100)}%`, animationDelay: `${(-i * 0.17).toFixed(2)}s` }} />)}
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
