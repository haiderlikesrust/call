import { useRef, useState, type FormEvent } from 'react';
import { fmt, share, short, type CoinList } from './live.ts';
import { go, onLink } from './route.ts';
import { CoinImage, Empty, SplitBar } from './ui.tsx';
import { connect, signAndSend, useWallets, type Wallet, type WalletAccount } from './wallet.ts';

type Step = 'idle' | 'preparing' | 'signing' | 'landing';
const STEP: Record<Step, string> = { idle: 'Launch it', preparing: 'Building the launch…', signing: 'Approve it in your wallet…', landing: 'Landing on Solana…' };
const b64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

export function Launch({ list }: { list: CoinList | null }) {
  const wallets = useWallets();
  const [wallet, setWallet] = useState<{ w: Wallet; a: WalletAccount } | null>(null);
  const [f, setF] = useState({ name: '', symbol: '', description: '', website: '', twitter: '', telegram: '', devBuy: '' });
  const [image, setImage] = useState<string>('');
  const [step, setStep] = useState<Step>('idle');
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  const pick = async (w: Wallet) => {
    setError(null);
    try { setWallet({ w, a: await connect(w) }); } catch (e) { setError(e instanceof Error ? e.message : 'The wallet did not connect.'); }
  };
  const readImage = (fl: File | undefined) => {
    setError(null);
    if (!fl) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(fl.type)) return setError('Use a PNG, JPEG, GIF or WebP image.');
    if (fl.size > 4 * 1024 * 1024) return setError('The image can be at most 4 MB.');
    const r = new FileReader();
    r.onload = () => setImage(String(r.result));
    r.readAsDataURL(fl);
  };

  const launch = async (e: FormEvent) => {
    e.preventDefault();
    if (!wallet) return setError('Connect a wallet first.');
    if (!image) return setError('Add an image for the coin.');
    setError(null);
    setStep('preparing');
    try {
      const r = await fetch('/api/launch/prepare', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...f, devBuy: Number(f.devBuy || 0), image, launcher: wallet.a.address }),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error(body?.error ?? 'Could not build the launch.');
      setStep('signing');
      await signAndSend(wallet.w, wallet.a, b64(body.tx));
      setStep('landing');
      await fetch('/api/launch/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mint: body.mint }) }).catch(() => null);
      go(`/coin/${body.mint}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(/reject|denied|cancel/i.test(msg) ? 'The launch was cancelled in the wallet. Nothing was sent.' : msg);
      setStep('idle');
    }
  };

  const busy = step !== 'idle';
  const closed = list && !list.canLaunch;
  const buy = Number(f.devBuy) || 0;
  return (
    <main className="wrap section launch">
      <a className="back" href="/" onClick={onLink}>← All coins</a>
      <div className="sec-head">
        <div>
          <h1>Launch a coin</h1>
          <p className="sub">It goes live on Meteora, paired with SOL, with a <b>{list ? share(list.tradeFeePct) : '3%'} fee on every buy and sell</b> that pays the people who talk it up. You sign and pay in your own wallet; nothing is sent until you approve it there.</p>
        </div>
      </div>
      {closed && <Empty>{list.mode === 'demo' ? 'Launches are off in the demo. Everything else on the site works.' : 'Launches open soon.'}</Empty>}
      <form className="launch-grid" onSubmit={launch} aria-disabled={!!closed}>
        <fieldset className="panel launch-form" disabled={busy || !!closed}>
          <div className="fields">
            <label>Name<input value={f.name} onChange={set('name')} maxLength={32} required placeholder="Moth Lamp" /></label>
            <label>Ticker<input value={f.symbol} onChange={set('symbol')} maxLength={10} required placeholder="MOTH" pattern="\$?[A-Za-z0-9]{1,10}" /></label>
            <label className="wide">Description<textarea value={f.description} onChange={set('description')} maxLength={500} rows={3} placeholder="What is it about?" /></label>
            <label>Website<input value={f.website} onChange={set('website')} maxLength={200} placeholder="https://" inputMode="url" /></label>
            <label>X<input value={f.twitter} onChange={set('twitter')} maxLength={200} placeholder="https://x.com/…" inputMode="url" /></label>
            <label>Telegram<input value={f.telegram} onChange={set('telegram')} maxLength={200} placeholder="https://t.me/…" inputMode="url" /></label>
            <label>First buy, in SOL<input value={f.devBuy} onChange={set('devBuy')} inputMode="decimal" placeholder="0 (optional)" pattern="[0-9]*[.]?[0-9]*" /></label>
          </div>
          <button type="button" className="drop" onClick={() => file.current?.click()}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); readImage(e.dataTransfer.files[0]); }}>
            {image ? <img src={image} alt="The coin's image" /> : <span><b>Add an image</b><small>PNG, JPEG, GIF or WebP, up to 4 MB. Drop it here or click.</small></span>}
          </button>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => readImage(e.target.files?.[0])} />
        </fieldset>

        <div className="launch-side">
          <div className="panel preview" aria-label="Preview">
            <p className="label">Preview</p>
            <div className="preview-top">
              {image ? <img className="coin-img" src={image} alt="" width={56} height={56} style={{ width: 56, height: 56 }} /> : <CoinImage coin={{ image: '', symbol: f.symbol || '??', mint: f.name || 'new' }} size={56} />}
              <div>
                <p className="coin-name"><span>{f.name || 'Your coin'}</span><span className="tag tag-new">new</span></p>
                <p className="coin-sub">${(f.symbol || 'TICKER').replace(/^\$/, '').toUpperCase()}{f.description ? ` · ${f.description}` : ''}</p>
              </div>
            </div>
            {list && <SplitBar split={list.split} platform={list.platform?.symbol} compact />}
          </div>

          {list && (
            <div className="panel">
              <p className="label">What every coin here is launched with</p>
              <ul className="terms">
                <li>Fee on every buy and sell<b>{share(list.tradeFeePct)}</b></li>
                <li>Supply, fixed for good<b>1,000,000,000</b></li>
                <li>Liquidity when it graduates<b>locked</b></li>
                <li>The louder side is paid up to<b>{(1 + list.sideSwing).toFixed(2)}×</b></li>
              </ul>
            </div>
          )}

          <div className="panel">
            <p className="label">Wallet</p>
            {wallet
              ? <p>Launching from <b className="mono">{short(wallet.a.address)}</b> <button type="button" className="linkish" onClick={() => setWallet(null)} disabled={busy}>change</button></p>
              : wallets.length
                ? <div className="row">{wallets.map((w) => <button type="button" key={w.name} className="btn btn-ghost" onClick={() => pick(w)} disabled={!!closed}><img src={w.icon} alt="" width="20" height="20" />{w.name}</button>)}</div>
                : <p className="dim">No Solana wallet found in this browser. Install Phantom, Solflare or Backpack, then reload.</p>}
            <p className="cost">Costs {list ? list.feeSol : '…'} SOL launch fee, about 0.03 SOL to create the coin's accounts on Solana, and the network fee{buy > 0 ? `, plus ${fmt(buy, 4)} SOL for your first buy (it pays the trading fee like any other buy)` : ''}. You cannot earn from posts about your own coin.</p>
            <button className="btn btn-big btn-wide" disabled={busy || !wallet || !!closed}>{STEP[step]}</button>
            {!wallet && !closed && !busy && <p className="dim hint">Connect a wallet above to launch.</p>}
            {error && <p className="bad" role="alert">{error}</p>}
          </div>
        </div>
      </form>
    </main>
  );
}
