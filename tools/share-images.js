// Draws the link-preview pictures in public/share/: one 1200x630 PNG per listing icon (the same drawings the cards use,
// taken from public/florence.html) and share.png for pages that aren't one listing. Run again after changing an icon:
//   node tools/share-images.js     (needs Playwright with Chromium; not needed by the site itself)
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..'), pub = path.join(root, 'public'), out = path.join(pub, 'share');
const html = fs.readFileSync(path.join(pub, 'florence.html'), 'utf8');
const css = html.match(/\.ic-coral \{[^\n]*\n[^\n]*\n/)[0];
const js = html.match(/const T = [^\n]*\nconst ICONS = \{[\s\S]*?\n\};/)[0];
const ICONS = new Function(js + '\nreturn ICONS;')();
const font = 'data:font/woff2;base64,' + fs.readFileSync(path.join(pub, 'marcellus.woff2')).toString('base64');
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(pub, 'logo-dante.png')).toString('base64');
const page = (body) => `<!doctype html><html data-theme="dark"><head><style>
@font-face { font-family: Marcellus; src: url(${font}) format('woff2'); }
html, body { margin: 0; width: 1200px; height: 630px; background: #121212; overflow: hidden; }
body { display: flex; flex-direction: column; align-items: center; justify-content: center; font-family: Marcellus, serif; color: #fff; }
${css.replace(/html\[data-theme=dark\] /g, 'html[data-theme=dark] ')}
.tile svg { display: block; width: 380px; height: 380px; }
.brand { display: flex; align-items: center; gap: 14px; margin-top: 34px; font-size: 54px; }
.brand img { width: 72px; height: 72px; }
.big img { width: 300px; height: 300px; }
.tag { font-size: 40px; color: #ff6b5e; margin-top: 14px; }
</style></head><body>${body}</body></html>`;
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  for (const [k, svg] of Object.entries(ICONS)) {
    await p.setContent(page(`<div class="tile">${svg}</div><div class="brand"><img src="${logo}" alt="">DanteKnows</div>`));
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(out, k + '.png') });
  }
  await p.setContent(page(`<div class="big"><img src="${logo}" alt=""></div><div class="brand" style="margin-top:6px;font-size:76px">DanteKnows</div><div class="tag">Florence, finally in one place.</div>`));
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(out, 'share.png') });
  await b.close();
  console.log('Wrote ' + (Object.keys(ICONS).length + 1) + ' pictures to public/share/');
})();
