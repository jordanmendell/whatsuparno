// Florence markets and events. No dependencies: needs only Node 18+.
// Run:  node server.js   then open http://localhost:3000/
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const SYNC_HOURS = Math.max(1, Number(process.env.FLORENCE_SYNC_HOURS) || 6);
const TLS_CERT = process.env.TLS_CERT || '', TLS_KEY = process.env.TLS_KEY || '';   // optional HTTPS: paths to PEM files

fs.mkdirSync(DATA_DIR, { recursive: true });
const storage = require('./storage').create(process.env, DATA_DIR);   // optional off-site copy (DigitalOcean Spaces)
const florenceFeed = require('./florence-feed');
const { SITEMAP_HEAD } = require('./meta');
const thumbs = require('./thumbs');   // small copies of card photos

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);   // atomic, so a crash never leaves half a file
  storage.queue(path.basename(file), fs.readFileSync(file, 'utf8'));   // no-op unless Spaces is configured
  if (meta) meta.invalidate();   // a feed refresh or an admin edit: listing pages get new metadata
}
let meta = null;
// What the page needs to know about its city (window.CITY).
const cityForPage = (c) => ({ id: c.id, base: c.base, name: c.name, listed: !!c.listed, ...(c.fresh ? { fresh: true } : {}) });
// The page's own city, plus every city for the picker and the switcher (with this week's count of events).
const cityInfo = (c) => ({ ...cityForPage(c), themes: CITY.get(c.id).meta.themeList(), top: CITY.get(c.id).meta.topInfo(), trail: CITY.get(c.id).meta.trailInfo(), visitor: CITY.get(c.id).meta.visitorInfo(), home: CITY.get(c.id).meta.homeInfo(), all: cities.CITIES.map((x) => ({ ...cityForPage(x), week: CITY.get(x.id).weekCount() })) });

// ---------- data ----------
// Each city (cities.js) has its own files, named by its prefix (Florence: florence-*, Rome: rome-*):
// data/<prefix>.json: the markets (and any hand-written events). Starts as a copy of the city's defaults file.
// data/<prefix>-sources.json: where the events feed reads from. Starts as a copy of the city's sources defaults file.
// data/<prefix>-feed.json: the events read from those sources, refreshed every SYNC_HOURS.
// <city museums file>: the museums, open most days. Each is marked sync, so it reaches saved lists too (see list()).
// <city eat file> (Florence, Rome): hand-checked places to eat, cat 'eat', merged the same way.
const cities = require('./cities');
const translator = require('./translate').create({ dataDir: DATA_DIR, readJson, writeJson });   // English for Italian listings; on only with ANTHROPIC_API_KEY (one cache for every city)
const rewrite = require('./rewrite');
const rewriter = rewrite.create({ dataDir: DATA_DIR, readJson, writeJson });   // feed descriptions in our own words, English and Italian (same key, one cache)
// "Remind me" emails (Resend; off until RESEND_API_KEY is set, reminders wait until then). One list for every city; each reminder knows its city.
const reminders = require('./remind').create({ dataDir: DATA_DIR, readJson, writeJson, send, findListing: (id, c) => cityOf(c).findListing(id) });

// Entries split up or removed in a later release: dropped from saved lists, and their old links go to the Markets page.
// "neighbourhood" was one entry for all the neighbourhood markets; each now has its own (2026-12-14).
const RETIRED = new Set(['neighbourhood']);

function makeCity(c) {
  const MUSEUMS_FILE = path.join(__dirname, c.museums), EAT_FILE = c.eat ? path.join(__dirname, c.eat) : '';
  const DEFAULT_FILE = path.join(__dirname, c.defaults), DEFAULT_SOURCES_FILE = path.join(__dirname, c.sources);
  const LIST_FILE = path.join(DATA_DIR, c.prefix + '.json');
  const FEED_FILE = path.join(DATA_DIR, c.prefix + '-feed.json'), SOURCES_FILE = path.join(DATA_DIR, c.prefix + '-sources.json');
  const C = { city: c, FEED_FILE };
  // Longer write-ups for the markets (history, what to buy, tips, getting there), English and Italian, keyed by listing id:
  // guides/<prefix>-markets.json. Shown on a market's own page (fetched by the page, and in the server's plain-HTML copy for search engines).
  const GUIDES = readJson(path.join(__dirname, 'guides', c.prefix + '-markets.json'), {}) || {};
  C.guide = (id) => (Object.prototype.hasOwnProperty.call(GUIDES, id) ? GUIDES[id] : null);
  // Theme pages (?t=rainy-day, ?t=january…): their written introductions, English and Italian, in guides/<prefix>-themes.json (see meta.js).
  const THEMES = readJson(path.join(__dirname, 'guides', c.prefix + '-themes.json'), {}) || {};
  // "Top things to do" (/things-to-do, /rome/things-to-do): Dante's ordered list, in guides/<prefix>-top.json (see meta.js).
  const TOP = readJson(path.join(__dirname, 'guides', c.prefix + '-top.json'), null);
  // Visitor helper: "Florence for food lovers" (/food) and "Plan my free time" (/plan). Texts and the draft workshop list in
  // guides/<prefix>-food.json; the page draws both from the live listings (public/visitor.js). No AI calls.
  C.food = readJson(path.join(__dirname, 'guides', c.prefix + '-food.json'), null);
  // "Before you go" lines on market, museum and eat pages: hand-checked ones from guides/<prefix>-good.json plus closures and free days from the listing itself (good.js).
  C.good = require('./good').create({ file: path.join(__dirname, 'guides', c.prefix + '-good.json'), readJson, findListing: (id) => C.findListing(id) });

  // Saved copies made before Directions links and areas existed get the address search text, area and icon from the default list (matched by id).
  function list() {
    const l = readJson(LIST_FILE, []);
    const defs = new Map([].concat(readJson(DEFAULT_FILE, []) || [], readJson(MUSEUMS_FILE, []) || [], (EAT_FILE && readJson(EAT_FILE, [])) || []).map((d) => [d.id, d]));
    const out = (Array.isArray(l) ? l : []).map((it) => {
      const d = it && defs.get(it.id); if (!d) return it;
      if ((d.rev || 0) > (it.rev || 0)) return d;   // the default was corrected in a later release (its rev went up): it replaces the saved copy
      const o = { ...it };
      if (o.q == null && d.q != null) o.q = d.q;
      if (o.area == null && d.area != null) o.area = d.area;
      if (o.icon == null && d.icon != null) o.icon = d.icon;
      if (o.freeDays == null && d.freeDays != null) o.freeDays = d.freeDays;   // free-entry days (state museums: first Sunday), from the museums file
      if (d.id === 'museo-stibbert' && o.cat === 'exhibition') { o.cat = 'museum'; if (o.icon === 'exhibition') o.icon = 'museum'; }   // saved before the Museums category existed
      if (Array.isArray(o.schedules) && Array.isArray(d.schedules)) o.schedules = o.schedules.map((sc, i) => (sc && sc.q == null && d.schedules[i] && d.schedules[i].q != null ? { ...sc, q: d.schedules[i].q } : sc));
      return o;
    });
    for (const d of defs.values()) if (d.sync && !out.some((o) => o && o.id === d.id)) out.push(d);   // new default entries marked sync reach saved lists too
    // Listed in the same order as the default file (markets grouped: city centre, fairs, farmers', neighbourhood, Christmas); ones added by hand keep their place after them.
    const at = new Map([...defs.keys()].map((id, i) => [id, i]));
    return out.filter((o) => !(o && RETIRED.has(o.id))).map((o, i) => [o, o && at.has(o.id) ? at.get(o.id) : defs.size + i]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  }
  C.list = list;
  // How many events are on in the next 7 days (the city picker shows it). Counted again at most every 10 minutes.
  let wk = null;
  C.weekCount = function weekCount() {
    if (wk && Date.now() - wk.at < 6e5) return wk.n;
    const from = new Date().toLocaleDateString('en-CA', { timeZone: c.tz }), to = new Date(Date.parse(from) + 6 * 864e5).toISOString().slice(0, 10);
    let n = 0;
    try { for (const e of feedEvents()) if (e.date && e.date <= to && (e.endDate || e.date) >= from) n++; } catch {}
    wk = { at: Date.now(), n };
    return n;
  };
  const feedEvents = () => C.admin.feedForPage(readJson(FEED_FILE, { events: [] }));
  const schedOf = (e) => Object.assign(e.endDate > e.date ? { range: [e.date, e.endDate] } : { dates: [e.date] }, Array.isArray(e.days) && e.days.length ? { days: e.days } : {}, e.from ? { from: e.from } : {}, e.to ? { to: e.to } : {});

  // Every listing in the page's shape: markets, museums and hand-written ones, then the feed events (marked feed: true).
  C.allListings = function allListings() {
    const feed = feedEvents().map((e) => ({
      id: 'feed-' + e.uid, slug: e.slug, feed: true, kind: e.kind === 'market' || e.kind === 'bar' ? e.kind : 'event', cat: e.category || '', title: e.title_en ? { it: e.title, en: e.title_en } : e.title, where: e.where || '',
      ov: !!e.ov, ov_lang: e.ov_lang || '', ov_lang_it: e.ov_lang_it || '', in_it: !e.ov && !!e.in_it, schedules: [schedOf(e)]
    }));
    return list().filter(Boolean).concat(feed);
  };
  // Every listing as the page builds it (feed events with their description, picture and price too), for page metadata.
  C.pageListings = function pageListings() {
    const feed = feedEvents().map((e) => ({
      id: 'feed-' + e.uid, slug: e.slug, kind: e.kind === 'market' || e.kind === 'bar' ? e.kind : 'event', cat: e.category || '', icon: e.icon || e.category || undefined, image: e.image || undefined,
      title: e.title_en ? { it: e.title, en: e.title_en } : e.title, desc: e.desc || '', desc_en: e.desc_en || undefined, where: e.where || '', link: e.url || '', organizer: e.organizer || e.source || undefined,
      price: Number.isFinite(e.priceMin) ? e.priceMin : undefined, schedules: [schedOf(e)]
    }));
    return list().filter(Boolean).concat(feed);
  };
  // One listing by the id the page uses, in the page's shape (schedules), for reminders: markets and museums by id, feed events as 'feed-' + uid.
  C.findListing = function findListing(id) {
    if (!id) return null;
    if (/^feed-|-\d{4}-\d{2}-\d{2}(-\d+)?$/.test(id)) {
      const e = feedEvents().find((x) => 'feed-' + x.uid === id || x.slug === id);
      if (e) return { id: 'feed-' + e.uid, title: e.title_en ? { it: e.title, en: e.title_en } : e.title, where: e.where || '', link: e.url || '', schedules: [schedOf(e)] };
    }
    return list().find((m) => m && m.id === id) || null;
  };

  C.admin = require('./admin').create({ dataDir: DATA_DIR, readJson, writeJson, send, areaOf: c.areas ? florenceFeed.areaOf : () => '', florenceList: list, marketsFile: LIST_FILE, feedFile: FEED_FILE, sync: () => C.sync(), remindStatus: () => reminders.status(), updatesStatus: () => C.updates.status(), summaryStatus: () => C.dailySummary.status(), people: () => ({ updates: C.updates, reminders }), backupStatus: () => storage.status(), rewriteTrial: (events, o) => rewriter.trial(events, o), translator, city: c });
  // "Today in <city>": a short note about the day's listings at the top of the home page, and Monday's letter: built from the listings, no AI call.
  C.dailySummary = require('./daily-summary').create({ listings: C.pageListings, city: c });
  // Each listing's own title, description, preview picture and schema.org data in the page's <head>, for link previews and search engines.
  C.meta = require('./meta').create({ origin: process.env.PUBLIC_ORIGIN || '', listings: C.pageListings, summary: () => C.dailySummary.today(), guide: C.guide, good: C.good, localTips: () => C.admin.localTips(), themes: THEMES, top: TOP, food: C.food, others: () => [...CITY.values()].filter((x) => x.city.id !== c.id && x.city.listed !== false && x.meta.topInfo()).map((x) => ({ name: x.city.name, path: x.meta.topInfo().path })), city: c });
  // "Get updates": weekly or daily emails of the listings added in the categories a visitor picked (same Resend settings).
  C.updates = require('./updates').create({ dataDir: DATA_DIR, readJson, writeJson, send, allListings: C.allListings, letter: () => C.dailySummary.weekLetter(), city: c });

  C.setup = function setup() {
    if (!fs.existsSync(LIST_FILE)) writeJson(LIST_FILE, readJson(DEFAULT_FILE, []));
    if (!fs.existsSync(SOURCES_FILE)) writeJson(SOURCES_FILE, readJson(DEFAULT_SOURCES_FILE, []));
    // A source added to the defaults in a later release is added to the saved list once; if it is removed by hand, it stays removed.
    const seenFile = path.join(DATA_DIR, c.prefix + '-sources-seen.json'), defs = readJson(DEFAULT_SOURCES_FILE, []);
    const saved = readJson(SOURCES_FILE, []), seen = new Set(readJson(seenFile, saved.map((x) => x.url)));
    const add = defs.filter((d) => d && d.url && !seen.has(d.url) && !saved.some((x) => x.url === d.url));
    if (add.length) writeJson(SOURCES_FILE, saved.concat(add));
    writeJson(seenFile, [...new Set([...seen, ...defs.map((d) => d.url)])]);
  };

  let syncing = false;
  C.syncing = () => syncing;
  C.sync = async function sync() {   // keeps the last good list when every source is down: a failed run never empties the page
    if (syncing) return; syncing = true;
    const label = c.name.en + ' feed';
    try {
      const prev = readJson(FEED_FILE, { events: [] });
      const next = await florenceFeed.syncAll(readJson(SOURCES_FILE, []), { previous: prev.events, areas: !!c.areas });
      const anyOk = next.sources.some((x) => x.ok);
      // A source that fails this time, or suddenly finds nothing (a site half down), keeps its events from the last good run (still upcoming ones), so one broken site doesn't empty a whole category.
      const today = new Date(Date.now() + 36e5).toISOString().slice(0, 10);
      for (const st of next.sources) if (!st.ok || !st.count) {
        const kept = (prev.events || []).filter((e) => e.feed === st.name && (e.endDate || e.date) >= today);
        if (kept.length) { next.events.push(...kept); st.kept = kept.length; }
      }
      if (next.soonFailed || (!next.soon.length && next.sources.some((x) => !x.ok && /surf ventura/i.test(x.name)))) next.soon = prev.soon || [];   // the bar's site down: keep its coming-soon list
      delete next.soonFailed;
      next.events.sort((a, b) => a.date.localeCompare(b.date) || String(a.from || '').localeCompare(String(b.from || '')));
      rewrite.restoreSource(next.events);   // events kept from last time carry last time's rewrite: back to the source text, which the caches are keyed by
      if (anyOk) {
        // Show the new list now, with every translation and rewrite already known; only new listings wait for Claude (or keep the source text if it's down).
        translator.apply(next.events); rewriter.apply(next.events);
        writeJson(FEED_FILE, { ...next, translation: prev.translation, rewrite: prev.rewrite });
        rewrite.restoreSource(next.events);
        // Titles and descriptions the admin wrote (edits, hand-added events) are translated too; they only go in the cache.
        let tr; try { tr = await translator.translateEvents(next.events.concat(C.admin.needsEnglish(next))); } catch (e) { tr = { error: String(e && e.message || e).slice(0, 300) }; }
        next.translation = { ...tr, at: new Date().toISOString() };   // shown on the admin page
        console.log(label + ' translation: ' + JSON.stringify(tr));
        // After translation: the rewrite replaces desc (Italian) and desc_en (English); a listing without one yet keeps the source text and its translation.
        let rw; try { rw = await rewriter.rewriteEvents(next.events); } catch (e) { rw = { error: String(e && e.message || e).slice(0, 300) }; }
        next.rewrite = { ...rw, at: new Date().toISOString() };
        console.log(label + ' rewrite: ' + JSON.stringify(rw));
      }
      writeJson(FEED_FILE, anyOk ? next : { ...prev, sources: next.sources, checked: next.updated });
      console.log(label + ': ' + next.sources.map((s) => s.name + ' ' + (s.ok ? s.count + (s.skipped ? ' (skipped ' + s.skipped + ')' : '') : 'failed (' + s.error + ')' + (s.kept ? ', kept ' + s.kept + ' from last time' : ''))).join(', '));
    } catch (e) { console.warn(label + ' sync failed:', e && e.message); } finally { syncing = false; }
    C.dailySummary.ensure().catch(() => {});   // the day's note is rebuilt from the new list
  };
  return C;
}
const CITY = new Map(cities.CITIES.map((c) => [c.id, makeCity(c)]));
const cityOf = (id) => CITY.get(cities.city(id).id);
const FLORENCE = CITY.get('florence');

// Search across the other cities: the home page's search box shows these under "In Rome", "In Milan"… so someone who
// lands on the wrong city (from Google, say) still finds what they typed. Every word has to appear in the listing's
// name, place or map query (accents and capitals ignored), and the listing has to have a date in the next year.
// Each city's listings are read at most once every 5 minutes; a city's name typed on its own offers that city.
const { schedMatches: sMatch, romeToday: rToday } = require('./meta');
const sFold = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2018\u2019\u02bc\u00b4`]/g, '').toLowerCase();
const sBoth = (v) => (v && typeof v === 'object') ? Object.values(v).join(' ') : (v || '');
const sIndex = new Map();
function searchIndex(C) {
  const hit = sIndex.get(C.city.id); if (hit && Date.now() - hit.at < 3e5) return hit.rows;
  const rows = C.pageListings().filter((it) => it && !it.href).map((it) => ({ it, hay: sFold([sBoth(it.title), it.where, it.q, ...(it.schedules || []).map((s) => (s.where || '') + ' ' + (s.q || ''))].join(' ')) }));
  sIndex.set(C.city.id, { at: Date.now(), rows }); return rows;
}
function searchCities(q, here) {
  const words = sFold(q).split(/[^a-z0-9]+/).filter(Boolean);
  if (words.join('').length < 3) return { cities: [] };
  const t0 = rToday(), out = [];
  for (const c of cities.CITIES) {
    if (!c.listed || c.id === here) continue;
    const C = CITY.get(c.id), names = [c.name.en, c.name.it, c.id].map(sFold);
    const isCity = names.includes(words.join(' '));
    const found = [];
    if (!isCity) for (const { it, hay } of searchIndex(C)) {
      if (!words.every((w) => /^\d+$/.test(w) ? new RegExp('(^|\\D)' + w + '(\\D|$)').test(hay) : hay.includes(w))) continue;
      let d = null; for (let k = 0; k < 370 && d === null; k++) if ((it.schedules || []).some((s) => sMatch(s, t0 + k * 864e5))) d = t0 + k * 864e5;
      if (d !== null) found.push({ it, d });
    }
    if (!found.length && !isCity) continue;
    found.sort((a, b) => a.d - b.d);
    out.push({ id: c.id, base: c.base, name: c.name, city: isCity, n: found.length, items: found.slice(0, 5).map(({ it, d }) => ({
      e: it.slug || it.id, title: it.title, where: it.where || '', cat: it.cat || '', kind: it.kind || '', d: new Date(d).toISOString().slice(0, 10), daily: it.cat === 'museum' || it.cat === 'eat' || it.kind === 'market' && (it.schedules || []).some((s) => Array.isArray(s.days) && s.days.length >= 5)
    })) });
  }
  out.sort((a, b) => b.city - a.city || b.n - a.n);
  return { cities: out };
}
meta = { invalidate() { for (const C of CITY.values()) C.meta.invalidate(); } };

async function setup() {
  await storage.restore();
  for (const C of CITY.values()) C.setup();
}

// ---------- http ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
const BUILD_ID = process.env.BUILD_ID || (() => {
  const h = crypto.createHash('sha1');
  for (const f of ['server.js', 'florence-feed.js']) h.update(fs.readFileSync(path.join(__dirname, f)));
  for (const n of fs.readdirSync(PUBLIC_DIR).sort()) if (fs.statSync(path.join(PUBLIC_DIR, n)).isFile()) h.update(n).update(fs.readFileSync(path.join(PUBLIC_DIR, n)));
  return h.digest('hex').slice(0, 10);
})();
const etagOf = (buf) => '"' + crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 22) + '"';

function sendBody(req, res, code, headers, buf) {
  if (buf.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '') && /^(text|application\/json|image\/svg)/.test(headers['Content-Type'] || '')) {
    buf = zlib.gzipSync(buf); headers = { ...headers, 'Content-Encoding': 'gzip' };
  }
  res.writeHead(code, { ...headers, Vary: 'Accept-Encoding', 'Content-Length': buf.length });
  res.end(buf);
}
function send(req, res, code, body) {
  const json = typeof body !== 'string';
  sendBody(req, res, code, { 'Content-Type': json ? 'application/json' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, Buffer.from(json ? JSON.stringify(body) : body));
}
// Public listings: an ETag lets a returning visitor get "not changed" instead of the whole list, and the gzipped copy is kept so it isn't recompressed for every visitor.
const zipped = new Map();
function sendListing(req, res, body) {
  const raw = Buffer.from(JSON.stringify(body)), tag = etagOf(raw);
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ETag: tag, Vary: 'Accept-Encoding' };
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, headers); return res.end(); }
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { res.writeHead(200, { ...headers, 'Content-Length': raw.length }); return res.end(raw); }
  let z = zipped.get(tag); if (!z) { z = zlib.gzipSync(raw); if (zipped.size > 8) zipped.clear(); zipped.set(tag, z); }
  res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': z.length }); res.end(z);
}
function originOf(req) {
  if (process.env.PUBLIC_ORIGIN) return process.env.PUBLIC_ORIGIN;
  const host = String(req.headers.host || '').replace(/[^A-Za-z0-9.:\-\[\]]/g, '');
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim() === 'https' ? 'https' : 'http';
  return host ? proto + '://' + host : '';
}
function sendFile(req, res, full, url, C) {
  const ext = path.extname(full), type = MIME[ext] || 'application/octet-stream';
  let body = fs.readFileSync(full);
  if (ext === '.html') {
    const origin = originOf(req);
    let html = body.toString('utf8');
    if (url && C && path.basename(full) === 'florence.html') {   // this listing's or view's own <head> tags, and the page language
      html = html.replace('/*%CITY%*/null', () => JSON.stringify(cityInfo(C.city)));   // which city this page shows
      const m = C.meta.head(url, origin);
      html = html.replace(/<!--meta:[^>]*-->[\s\S]*?<!--\/meta-->/, () => '<!--email_off-->' + m.html + '<!--/email_off-->');   // email_off: Cloudflare must not turn the address into a /cdn-cgi/ link (Google reports those as 404s)
      if (m.lang === 'it') html = html.replace('<html lang="en">', '<html lang="it">');
      const b = C.meta.body(url, origin);   // the page's text and links as plain HTML, for search engines (the script swaps in its own view)
      if (b) html = html.replace('<main>', () => '<main>\n<!--email_off-->' + b + '<!--/email_off-->');
    }
    body = Buffer.from(html.replace(/%BUILD%/g, BUILD_ID).replace(/%ORIGIN%/g, origin));
  }
  // Files the page asks for with ?v=<build> change name on every release, so browsers may keep them for a year.
  const tag = etagOf(body), cache = /[?&]v=/.test(req.url) && ext !== '.html' ? 'public, max-age=31536000, immutable' : ext === '.png' || ext === '.jpg' || ext === '.woff2' || ext === '.ico' ? 'public, max-age=3600, stale-while-revalidate=86400' : 'no-cache';
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag, 'Cache-Control': cache }); return res.end(); }
  sendBody(req, res, 200, { 'Content-Type': type, 'Cache-Control': cache, ETag: tag }, body);
}

async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://x'), p = url.pathname;
    // www.danteknows.com → danteknows.com, so search engines see one site
    const host = String(req.headers.host || '').toLowerCase();
    if (/^www\.[a-z0-9.-]+$/.test(host.split(':')[0]) && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(301, { Location: 'https://' + host.split(':')[0].slice(4) + req.url, 'Cache-Control': 'public, max-age=86400' }); return res.end();
    }
    // Requests for one city say which with ?c=<city id> (or ?city= on the admin page); none means Florence.
    const QC = cityOf(url.searchParams.get('c') || url.searchParams.get('city'));
    const admin = QC.admin;
    if (p.startsWith('/api/admin/')) return await admin.admin(req, res, p, QC.FEED_FILE);
    if (p === '/api/suggest' && req.method === 'POST') return await admin.suggest(req, res);
    if (p === '/api/recommend' && req.method === 'POST') return await admin.recommend(req, res);
    if (p === '/api/remind' && req.method === 'POST') return await reminders.add(req, res, admin.body);
    if (p === '/reminders' && (req.method === 'GET' || req.method === 'POST')) return await reminders.cancelPage(req, res, url);
    if (p === '/api/reminders/mine' && req.method === 'POST') return await reminders.mine(req, res, admin.body);
    if (p === '/api/reminders/remove' && req.method === 'POST') return await reminders.removeOne(req, res, admin.body);
    if (p === '/api/reminders/link' && req.method === 'POST') return await reminders.sendLink(req, res, admin.body);
    if (p === '/api/updates' && req.method === 'POST') return await QC.updates.subscribe(req, res, admin.body);
    if (p === '/updates' && (req.method === 'GET' || req.method === 'POST')) return await QC.updates.page(req, res, url);
    // /api/<city>/..., e.g. /api/florence/feed, /api/rome/summary
    const api = /^\/api\/([a-z]+)(\/[a-z]+)?$/.exec(p), AC = api && CITY.get(api[1]);
    // Manual feed refresh: POST /api/<city>/sync with "Authorization: Bearer <SYNC_TOKEN>". Off unless SYNC_TOKEN is set.
    if (AC && api[2] === '/sync' && req.method === 'POST') {
      const want = process.env.SYNC_TOKEN || '', got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (!want) return send(req, res, 404, 'Not found');
      const a = Buffer.from(got), b = Buffer.from(want);
      if (a.length !== b.length || !require('crypto').timingSafeEqual(a, b)) return send(req, res, 401, 'Unauthorized');
      const running = AC.syncing(); if (!running) AC.sync();
      return send(req, res, 202, { started: !running, running: true, note: 'Check /api/florence/feed for the new "updated" time in a few minutes.' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 405, 'Method not allowed');
    if (p === '/thumb' && (req.method === 'GET' || req.method === 'HEAD')) return await thumbs.handle(req, res, url);
    if (p === '/api/version') return send(req, res, 200, { build: BUILD_ID, translations: translator.enabled ? translator.health() : 'off' });
    // Add to calendar inside the iPhone app: the page can't download a file there, so it opens this link (the event's .ics, built by the page) in Safari's sheet, which offers "Add to Calendar".
    if (p === '/api/ics') {
      const raw = String(url.searchParams.get('d') || ''), ics = raw.length < 12000 ? Buffer.from(raw, 'base64url').toString('utf8') : '';
      if (!/^BEGIN:VCALENDAR\r?\n/.test(ics) || !/END:VCALENDAR\s*$/.test(ics)) return send(req, res, 400, 'Bad calendar file');
      const name = String(url.searchParams.get('n') || 'event').replace(/[^\w-]/g, '').slice(0, 60) || 'event';
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="' + name + '.ics"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end(ics);
    }
    if (p === '/sitemap.xml') return sendBody(req, res, 200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }, Buffer.from(SITEMAP_HEAD + [...CITY.values()].map((C) => C.meta.sitemap(originOf(req), true)).filter(Boolean).join('\n') + '\n</urlset>\n'));
    if (p === '/robots.txt') return sendBody(req, res, 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' }, Buffer.from('User-agent: *\nDisallow: /admin\n\nSitemap: ' + originOf(req) + '/sitemap.xml\n'));
    if (AC && !api[2]) return sendListing(req, res, AC.list());
    // A listing's extra text for its own page: a market's write-up (en/it sections) and the "Before you go" lines (good: { en, it }).
    if (AC && api[2] === '/guide') { const id = String(url.searchParams.get('id') || ''), g = AC.guide(id), gd = AC.good(id); return g || gd ? sendListing(req, res, Object.assign({}, g || {}, gd ? { good: gd } : {})) : send(req, res, 404, 'Not found'); }
    if (AC && api[2] === '/theme') { const r = AC.meta.theme(String(url.searchParams.get('t') || ''), url.searchParams.get('lang') === 'it' ? 'it' : 'en'); return r ? send(req, res, 200, r) : send(req, res, 404, 'Not found'); }
    if (AC && api[2] === '/top') { const r = AC.meta.topList(url.searchParams.get('lang') === 'it' ? 'it' : 'en'); return r ? send(req, res, 200, r) : send(req, res, 404, 'Not found'); }
    if (AC && api[2] === '/food') return AC.food ? sendListing(req, res, AC.food) : send(req, res, 404, 'Not found');
    if (AC && api[2] === '/summary') return sendListing(req, res, AC.dailySummary.today() || {});
    if (AC && api[2] === '/feed') { const f = readJson(AC.FEED_FILE, { events: [] }); return sendListing(req, res, { updated: f.updated || '', events: AC.admin.feedForPage(f), soon: Array.isArray(f.soon) ? f.soon : [] }); }
    if (p === '/api/recs') return sendListing(req, res, { ...admin.recsForPage(), local: admin.localTipsForPage() });   // recommends, visitors' tips and Dante's own tips
    if (p === '/api/search') return send(req, res, 200, searchCities(String(url.searchParams.get('q') || '').slice(0, 100), QC.city.id));
    if (p === '/api/cities') return sendListing(req, res, cities.CITIES.filter((c) => c.listed).map(cityForPage));
    // A city's page: "/" is Florence, "/rome" is Rome ("/rome/" moves to "/rome").
    // A city's Italian address (/venezia, /roma, /firenze) or any capitalisation of its name (/Rome) moves to its home address (/venice).
    const pk = p.toLowerCase().replace(/\/+$/, '');
    const AL = pk && cities.CITIES.find((c) => [c.id, c.name.en, c.name.it].map((n) => '/' + n.toLowerCase()).concat(c.alias || []).includes(pk) && p !== c.base && p !== c.base + '/');
    if (AL && (req.method === 'GET' || req.method === 'HEAD')) { res.writeHead(301, { Location: AL.base + url.search, 'Cache-Control': 'public, max-age=86400' }); return res.end(); }
    // Visitor helper pages (/food "Florence for food lovers", /plan "Plan my free time"): Florence only (guides/florence-food.json).
    if ((p === '/food' || p === '/plan') && FLORENCE.food && (req.method === 'GET' || req.method === 'HEAD')) return sendFile(req, res, path.join(PUBLIC_DIR, 'florence.html'), url, FLORENCE);
    if ((p === '/food/' || p === '/plan/') && FLORENCE.food && (req.method === 'GET' || req.method === 'HEAD')) { res.writeHead(301, { Location: p.slice(0, -1) + url.search }); return res.end(); }
    // A city's "Top things to do" page (/things-to-do for Florence, /rome/things-to-do): the same page, which shows the list.
    const TC = [...CITY.values()].find((C) => { const ti = C.meta.topInfo(); return ti && (p === ti.path || p === ti.path + '/'); });
    if (TC && p.endsWith('/') && (req.method === 'GET' || req.method === 'HEAD')) { res.writeHead(301, { Location: TC.meta.topInfo().path + url.search }); return res.end(); }
    const PC = TC || p === '/' ? TC || FLORENCE : [...CITY.values()].find((C) => C.city.base !== '/' && (p === C.city.base || p === C.city.base + '/'));
    if (PC && p.endsWith('/') && p !== '/' && (req.method === 'GET' || req.method === 'HEAD')) { res.writeHead(301, { Location: PC.city.base + url.search }); return res.end(); }
    // An event's old address (?e=feed-<source link>) moves to its readable one (?e=<title>-<date>).
    if (PC && /^feed-/.test(url.searchParams.get('e') || '') && (req.method === 'GET' || req.method === 'HEAD')) {
      const old = url.searchParams.get('e'), ev = PC.admin.feedForPage(readJson(PC.FEED_FILE, { events: [] })).find((x) => 'feed-' + x.uid === old);
      if (ev && ev.slug) { url.searchParams.set('e', ev.slug); res.writeHead(301, { Location: PC.city.base + '?' + url.searchParams.toString() }); return res.end(); }
    }
    // The page's old addresses (/florence, /florence/, /florence.html) move to the home address, so search engines see one copy of each page.
    if ((p === '/florence' || p === '/florence/' || p === '/florence.html') && (req.method === 'GET' || req.method === 'HEAD')) { res.writeHead(301, { Location: '/' + url.search, 'Cache-Control': 'public, max-age=86400' }); return res.end(); }
    if (PC && RETIRED.has(url.searchParams.get('e') || '')) { res.writeHead(301, { Location: '/?p=markets' + (url.searchParams.get('lang') === 'it' ? '&lang=it' : '') }); return res.end(); }
    const file = PC ? '/florence.html' : p === '/admin' || p === '/admin/' ? '/admin.html' : p === '/privacy' ? '/privacy.html' : p;
    const full = path.normalize(path.join(PUBLIC_DIR, file));
    if (!full.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return send(req, res, 404, 'Not found');
    if (file === '/admin.html') { res.setHeader('X-Robots-Tag', 'noindex, nofollow'); res.setHeader('Referrer-Policy', 'no-referrer'); }   // never in search results
    return sendFile(req, res, full, url, PC);
  } catch (e) {
    if (e && e.code >= 400 && e.code < 500) return send(req, res, e.code, { error: e.message });   // a bad request body
    console.warn('Request error:', e && e.message);
    send(req, res, 500, 'Server error');
  }
}

setup().then(() => {
  const server = TLS_CERT || TLS_KEY
    ? require('https').createServer({ cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY) }, handler)
    : http.createServer(handler);
  server.listen(PORT, '0.0.0.0', () => {
    console.log('Florence markets and events: ' + (TLS_CERT ? 'https' : 'http') + '://localhost:' + PORT + '/');
    console.log('  Admin: ' + (FLORENCE.admin.enabled ? '/admin (password from ADMIN_PASSWORD)' : 'off (set ADMIN_PASSWORD to turn on /admin)'));
    if (storage.enabled) console.log('  Storage: Spaces sync on (every change is saved to the bucket within a second and restored at startup)');
    else console.error('  Storage: WARNING Spaces backup is OFF (missing ' + storage.missing.join(', ') + '). Subscribers, reminders and admin edits are only on this server and a deploy WILL lose them.');
  });
  storage.onChange(() => { if (meta) meta.invalidate(); });   // another server's change merged in during a deploy
  storage.startPull();
  reminders.start();
  [...CITY.values()].forEach((C, i) => {
    C.updates.start();
    setTimeout(C.sync, 3000 + i * 60e3);   // one city at a time
    setInterval(C.sync, SYNC_HOURS * 3600 * 1000);
  });
  // On a redeploy the platform sends SIGTERM: push any waiting changes to the bucket before exiting.
  let stopping = false;
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => {
    if (stopping) return; stopping = true;
    console.log('  ' + sig + ': saving data before exit');
    const cap = setTimeout(() => { console.error('  Storage: ERROR gave up saving after 25s'); process.exit(1); }, 25000);
    storage.flush().catch((e) => console.error('  Storage: ERROR ' + e.message)).finally(() => { clearTimeout(cap); process.exit(0); });
  });
}).catch((e) => { console.error('Startup stopped: ' + e.message); process.exit(1); });
