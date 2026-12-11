// node brand/loudr/render.mjs: draws every Loudr image (app icons, the social preview, the X banners) from HTML
// with a headless Edge or Chrome, so the logo is the same SVG and the type the same fonts as the site.
// Set BROWSER to the browser's path when it is not in the usual Windows place.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const pub = join(root, 'web/public');
const browser = process.env.BROWSER ?? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
if (!browser) throw new Error('Set BROWSER to an Edge or Chrome executable.');

const font = (pkg, file) => pathToFileURL(join(root, 'node_modules/@fontsource-variable', pkg, 'files', file)).href;
const bare = readFileSync(join(here, 'mark-bare.svg'), 'utf8').replace(/<svg[^>]*>/, '').replace('</svg>', '');
const mark = (size) => `<svg viewBox="0 0 64 64" width="${size}" height="${size}">${bare}</svg>`;

const C = { bg: '#0f0e0d', card: '#181715', card2: '#1f1d1b', ink: '#f5efe8', muted: '#a69e96', faint: '#6f6862', accent: '#ffb68f', l: '#c2ea8c', r: '#c8b6ff' };
const head = `<style>
@font-face { font-family: B; src: url(${font('bricolage-grotesque', 'bricolage-grotesque-latin-standard-normal.woff2')}) format('woff2-variations'); font-weight: 200 800; font-stretch: 75% 100%; }
@font-face { font-family: D; src: url(${font('dm-sans', 'dm-sans-latin-wght-normal.woff2')}) format('woff2-variations'); font-weight: 100 1000; }
* { box-sizing: border-box; margin: 0; }
html, body { background: transparent; color: ${C.ink}; font-family: D; -webkit-font-smoothing: antialiased; overflow: hidden; }
.b { font-family: B; font-weight: 700; letter-spacing: -0.045em; line-height: 0.95; }
.lock { display: flex; align-items: center; gap: 0.28em; font-family: B; font-weight: 700; letter-spacing: -0.05em; line-height: 1; }
.glow { position: absolute; border-radius: 50%; filter: blur(80px); pointer-events: none; }
.meter { display: grid; gap: 14px; padding: 28px 30px; border-radius: 30px; background: ${C.card}; }
.bar { display: flex; gap: 6px; height: 16px; } .bar i { border-radius: 99px; display: block; height: 100%; }
.ends { display: flex; justify-content: space-between; gap: 24px; white-space: nowrap; font-size: 20px; font-weight: 600; color: ${C.muted}; }
.ends b { color: ${C.ink}; }
</style>`;

const meter = (w, big) => `<div class="meter" style="width:${w}px">
  <div style="display:flex;justify-content:space-between;align-items:baseline"><span style="font-size:${big ? 22 : 18}px;font-weight:600;color:${C.muted}">The louder side earns more</span><span style="font-size:${big ? 18 : 15}px;font-weight:600;color:${C.faint}">last 24h</span></div>
  <div class="bar"><i style="width:62%;background:${C.l}"></i><i style="flex:1;background:${C.r}"></i></div>
  <div class="ends"><span><b>1.24×</b> pump.fun</span><span>FOMO <b>0.76×</b></span></div>
</div>`;

const pages = {
  // Rounded tile, transparent outside: the favicon and the PWA icons.
  tile: (s) => `<body style="width:${s}px;height:${s}px"><div style="width:${s}px;height:${s}px;border-radius:${s * 0.25}px;background:${C.bg};display:grid;place-items:center">${mark(s * 0.7)}</div></body>`,
  // Full-bleed square: Apple's touch icon and profile pictures (they round it themselves).
  square: (s) => `<body style="width:${s}px;height:${s}px;background:${C.bg};display:grid;place-items:center">${mark(s * 0.66)}</body>`,
  og: () => `<body style="width:1200px;height:630px;background:${C.bg};position:relative;overflow:hidden">
    <div class="glow" style="left:-160px;top:-220px;width:720px;height:560px;background:rgb(255 182 143 / 0.2)"></div>
    <div style="position:absolute;inset:0;padding:64px 72px;display:grid;grid-template-columns:1fr 430px;gap:56px;align-items:center">
      <div style="display:grid;gap:30px">
        <div class="lock" style="font-size:44px">${mark(54)}loudr</div>
        <h1 class="b" style="font-size:118px">Get loud.<br><span style="color:${C.accent}">Get paid.</span></h1>
        <p style="font-size:26px;line-height:1.4;color:${C.muted};max-width:30ch">Launch on pump.fun. Holders who call your coin out on pump.fun and FOMO are paid in USDC.</p>
      </div>
      ${meter(430, false)}
    </div></body>`,
  banner: (w, h) => {
    const k = w / 1500;
    return `<body style="width:${w}px;height:${h}px;background:${C.bg};position:relative;overflow:hidden">
    <div class="glow" style="left:${-120 * k}px;top:${-260 * k}px;width:${760 * k}px;height:${620 * k}px;background:rgb(255 182 143 / 0.18);filter:blur(${90 * k}px)"></div>
    <div class="glow" style="right:${-200 * k}px;bottom:${-320 * k}px;width:${700 * k}px;height:${560 * k}px;background:rgb(200 182 255 / 0.1);filter:blur(${90 * k}px)"></div>
    <div style="position:absolute;inset:0;padding:0 ${110 * k}px 0 ${420 * k}px;display:flex;align-items:center;justify-content:space-between;gap:${60 * k}px">
      <h1 class="b" style="font-size:${92 * k}px">Get loud.<br><span style="color:${C.accent}">Get paid.</span></h1>
      <div style="transform:scale(${k});transform-origin:right center">${meter(470, true)}</div>
    </div></body>`;
  },
};

const tmp = join(tmpdir(), `loudr-render-${process.pid}`);
mkdirSync(tmp, { recursive: true });
function shot(html, w, h, out) {
  const file = join(tmp, 'page.html');
  writeFileSync(file, `<!doctype html><html><head><meta charset="utf-8">${head}</head>${html}</html>`);
  mkdirSync(dirname(out), { recursive: true });
  execFileSync(browser, ['--headless=new', `--user-data-dir=${join(tmp, 'profile')}`, '--no-first-run', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--default-background-color=00000000', '--force-device-scale-factor=1', `--window-size=${w},${h}`, `--screenshot=${out}`, pathToFileURL(file).href], { stdio: 'ignore', timeout: 60_000 });
  console.log(out);
}

for (const s of [32, 512]) shot(pages.tile(s), s, s, join(pub, `icon-${s}.png`));
shot(pages.square(180), 180, 180, join(pub, 'icon-180.png'));
shot(pages.og(), 1200, 630, join(pub, 'og.png'));
for (const s of [512, 1024]) shot(pages.tile(s), s, s, join(here, `icon-${s}.png`));
shot(pages.square(1024), 1024, 1024, join(here, 'logo-square-1024.png'));
shot(pages.og(), 1200, 630, join(here, 'og-1200x630.png'));
shot(pages.banner(1500, 500), 1500, 500, join(here, 'banner-1500x500.png'));
shot(pages.banner(3000, 1000), 3000, 1000, join(here, 'banner-3000x1000.png'));
rmSync(tmp, { recursive: true, force: true });
