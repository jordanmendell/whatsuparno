// Admin tool and public suggestions.
// - Admin (/admin): sign in with ADMIN_PASSWORD, add or edit events and markets, edit or hide feed events, review suggestions.
// - Public: POST /api/suggest stores a suggested new item or edit in a review queue (with spam checks).
// Data files (in DATA_DIR, backed up to Spaces like the others):
//   florence-events.json       events added by hand: [{ uid, title, date, endDate, days, from, to, where, url, desc, category, kind, area, priceMin, priceMax, image }]
//   florence-overrides.json    changes to feed events, by feed uid: { uid: { fields: {...}, hidden, title, updated } }. A feed refresh keeps them.
//   florence-suggestions.json  the review queue: [{ id, type: 'new'|'edit'|'tip', target, targetTitle, fields, note, contact, created, status }]
//   florence-recs.json         recommends and approved tips: { votes: { listingId: [device hashes] }, tips: { listingId: [{ sid, text, at }] } }
//   florence-local-tips.json   Dante's own tips on a place (market, museum, place to eat), written in the admin: { listingId: { tips: [{ en, it, kind }], updated } }.
//                              kind 'dante' = first-hand, shown as "Dante's tip"; 'fact' = a plain practical fact, shown as "Good to know".
//                              Starts from tips/<prefix>.json in the repo (facts only); a place saved here replaces its seeded tips (an empty list removes them).
const crypto = require('crypto');
const path = require('path');

const CATEGORIES = ['music', 'theatre', 'exhibition', 'museum', 'film', 'talks', 'church', 'festival'];
const EVENT_KINDS = ['event', 'market', 'bar'];   // bar: Surf Ventura's own events
const MARKET_KINDS = ['market', 'christmas', 'event'];   // 'event': a museum or venue open most days, listed under Events and its category
const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/;
const SESSION_DAYS = 30;
const REC_SHOW = 5;   // a listing's recommend count is shown once it has this many
const TIPS_SHOWN = 3;   // newest approved tips on a listing's page
const LOCAL_TIPS_MAX = 6, LOCAL_TIP_LEN = 280;   // Dante's own tips: per place, and characters per tip
const TIP_KINDS = ['dante', 'fact'];

function create({ dataDir, readJson, writeJson, send, areaOf, florenceList, marketsFile, feedFile, sync, remindStatus, updatesStatus, summaryStatus, people, backupStatus, rewriteTrial, translator = null, city = { prefix: 'florence', tz: 'Europe/Rome' }, env = process.env }) {
  const EVENTS_FILE = path.join(dataDir, city.prefix + '-events.json');
  const OVERRIDES_FILE = path.join(dataDir, city.prefix + '-overrides.json');
  const SUGGESTIONS_FILE = path.join(dataDir, city.prefix + '-suggestions.json');
  const RECS_FILE = path.join(dataDir, city.prefix + '-recs.json');
  const LOCAL_TIPS_FILE = path.join(dataDir, city.prefix + '-local-tips.json');
  const TIP_SEEDS = readJson(path.join(__dirname, 'tips', city.prefix + '.json'), {}) || {};
  const password = String(env.ADMIN_PASSWORD || '').trim();
  const key = password ? crypto.createHash('sha256').update('whatsuparno-admin|' + password).digest() : null;   // a new password signs everyone out

  // ---------- helpers ----------
  const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
  const url = (v) => { const s = str(v, 500); return /^https?:\/\/[^\s]+$/i.test(s) ? s : ''; };
  const cents = (v) => { if (v === '' || v == null) return undefined; const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n < 1e7 ? n : undefined; };
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: city.tz || 'Europe/Rome' }).format(new Date());
  const newId = (p) => p + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
  const ipOf = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const cookie = (req, name) => { const m = new RegExp('(?:^|;\\s*)' + name + '=([^;]+)').exec(req.headers.cookie || ''); return m ? m[1] : ''; };

  async function body(req, max = 64 * 1024) {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) { const e = new Error('Send JSON'); e.code = 415; throw e; }   // also stops plain cross-site form posts
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > max) { const e = new Error('Too large'); e.code = 413; throw e; } chunks.push(c); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { const e = new Error('Bad JSON'); e.code = 400; throw e; }
  }

  // Cleans an event from the admin form or a suggestion into the feed event shape. Returns { ev } or { error }.
  function cleanEvent(x) {
    const ev = { title: str(x.title, 120), date: str(x.date, 10), endDate: str(x.endDate, 10), from: str(x.from, 5), to: str(x.to, 5), where: str(x.where, 160), url: url(x.url), desc: str(x.desc, 600) };
    if (!ev.title) return { error: 'A title is needed.' };
    if (!DATE.test(ev.date)) return { error: 'A date is needed (YYYY-MM-DD).' };
    if (!DATE.test(ev.endDate) || ev.endDate < ev.date) ev.endDate = ev.date;
    if (ev.from && !TIME.test(ev.from)) return { error: 'Start time must look like 18:30.' };
    if (ev.to && !TIME.test(ev.to)) return { error: 'End time must look like 22:00.' };
    if (!ev.from) ev.to = '';
    // Weekly: weekly is a weekday 0-6 (Sunday = 0). It runs from date to endDate on that day; with no last day it runs for six months.
    const wk = str(x.weekly, 1);
    if (/^[0-6]$/.test(wk)) { ev.days = [Number(wk)]; if (ev.endDate === ev.date) ev.endDate = addDays(ev.date, 182); }
    const cat = str(x.category, 20); if (CATEGORIES.includes(cat)) ev.category = cat;
    const kind = str(x.kind, 10); if (EVENT_KINDS.includes(kind) && kind !== 'event') ev.kind = kind;
    const area = str(x.area, 30) || areaOf(ev.where); if (area) ev.area = area;
    const pMin = cents(x.priceMin), pMax = cents(x.priceMax);
    if (pMin !== undefined) { ev.priceMin = pMin; ev.priceMax = pMax !== undefined && pMax >= pMin ? pMax : pMin; }
    const img = url(x.image); if (img) ev.image = img;
    if (!ev.url) delete ev.url; if (!ev.desc) delete ev.desc;
    return { ev };
  }

  function cleanMarket(x) {
    const loc = (v, max) => { if (v && typeof v === 'object') { const o = {}; for (const l of ['en', 'it']) { const s = str(v[l], max); if (s) o[l] = s; } return Object.keys(o).length ? o : undefined; } const s = str(v, max); return s || undefined; };
    const m = { title: str(x.title, 120), kind: MARKET_KINDS.includes(x.kind) ? x.kind : 'market', where: str(x.where, 160) };
    if (!m.title) return { error: 'A title is needed.' };
    let sch = x.schedules;
    if (typeof sch === 'string') { try { sch = JSON.parse(sch); } catch { return { error: 'The schedules are not valid JSON.' }; } }
    if (!Array.isArray(sch) || !sch.length || sch.some((s) => !s || typeof s !== 'object' || Array.isArray(s))) return { error: 'At least one schedule is needed, as a JSON list of objects.' };
    m.schedules = sch.slice(0, 40);
    for (const [k, max] of [['blurb', 600], ['text', 200], ['organizer', 120]]) { const v = loc(x[k], max); if (v) m[k] = v; }
    const link = url(x.link); if (link) m.link = link;
    for (const [k, max] of [['q', 200], ['area', 30], ['icon', 20]]) { const v = str(x[k], max); if (v) m[k] = v; }
    const cat = str(x.cat, 20); if (m.kind === 'event' && CATEGORIES.includes(cat)) m.cat = cat;
    const p = cents(x.price); if (p !== undefined) m.price = p;
    const pm = cents(x.priceMax); if (pm !== undefined && p !== undefined && pm > p) m.priceMax = pm;
    return { m };
  }

  // English for text the admin wrote (an edited title or description, a hand-added event), from the same translation cache as the feed.
  // Only fills what is missing, so the English of a field the admin didn't touch stays as it was.
  let trCache = null, trAt = 0;
  function english(o, srcDesc) {
    if (!translator || !o || !o.title || (o.title_en && (o.desc_en || !o.desc))) return o;
    if (!trCache || Date.now() - trAt > 6e4) { trCache = readJson(translator.file, {}); trAt = Date.now(); }
    let x = { title: o.title, desc: o.desc }; translator.apply([x], trCache);
    if (!x.title_en && srcDesc != null && srcDesc !== o.desc) { x = { title: o.title, desc: srcDesc }; translator.apply([x], trCache); delete x.desc_en; }   // a new title over a rewritten description: translated with the source text
    if (!o.title_en && x.title_en) o.title_en = x.title_en;
    if (!o.desc_en && x.desc_en) o.desc_en = x.desc_en;
    return o;
  }
  // The admin-written listings still without English, for the next feed refresh to translate.
  function needsEnglish(feed) {
    const ov = readJson(OVERRIDES_FILE, {}), t = today(), out = [];
    for (const e of Array.isArray(feed && feed.events) ? feed.events : []) {
      const f = ov[e.uid] && ov[e.uid].fields;
      if (f && ('title' in f || 'desc' in f) && !ov[e.uid].hidden) out.push({ title: f.title != null ? f.title : e.title, desc: (f.desc != null ? f.desc : e.desc) || '' });
    }
    for (const e of readJson(EVENTS_FILE, [])) if (e && e.title && e.endDate >= t) out.push({ title: e.title, desc: e.desc || '' });
    return out;
  }

  // ---------- data the public page reads ----------
  // Feed events with the admin's changes applied and hidden ones left out, plus the hand-added events that have not ended.
  function feedForPage(feed) {
    const ov = readJson(OVERRIDES_FILE, {}), t = today();
    // An edit to the title or description drops the automatic English for it, so the page never shows a translation of the old text.
    const out = (Array.isArray(feed.events) ? feed.events : []).filter((e) => !(ov[e.uid] && ov[e.uid].hidden)).map((e) => { const f = ov[e.uid] && ov[e.uid].fields; const { src_desc, page, ...ev } = e; if (!f) return ev; const o = { ...ev, ...f };   // src_desc: the source's own text, and page: what a reader kept of the event's own page, both for the next refresh only
      if ('title' in f) delete o.title_en; if ('desc' in f) delete o.desc_en; return english(o, src_desc); });
    for (const e of readJson(EVENTS_FILE, [])) if (e && e.endDate >= t) out.push(english({ ...e }));
    out.sort((a, b) => a.date.localeCompare(b.date) || String(a.from || '').localeCompare(String(b.from || '')));
    // A readable address for each event: "machiavelli-the-immortal-2027-04-07" (title and first day; a second one with the same title and day gets "-2").
    const used = new Map();
    for (const e of [...out].sort((a, b) => String(a.uid).localeCompare(String(b.uid)))) {
      const base = (String(e.title || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(.{70}).+$/, (x, a) => a.replace(/-[^-]*$/, '')) || 'event') + '-' + e.date;
      const n = (used.get(base) || 0) + 1; used.set(base, n);
      e.slug = n > 1 ? base + '-' + n : base;
    }
    return out;
  }

  // ---------- Dante's local tips ----------
  const cleanTip = (x) => { const o = { en: str(x && x.en, LOCAL_TIP_LEN), it: str(x && x.it, LOCAL_TIP_LEN), kind: TIP_KINDS.includes(x && x.kind) ? x.kind : 'dante' }; return o.en || o.it ? o : null; };
  // Every place's tips: the seeded ones, with the admin's saved places on top. { listingId: [{ en, it, kind }] }
  function localTips() {
    const saved = readJson(LOCAL_TIPS_FILE, {}) || {}, out = {};
    for (const [id, v] of Object.entries(TIP_SEEDS)) { if (id.startsWith('_')) continue; const l = (Array.isArray(v) ? v : []).map(cleanTip).filter(Boolean); if (l.length) out[id] = l; }
    for (const [id, v] of Object.entries(saved)) if (v && Array.isArray(v.tips)) { const l = v.tips.map(cleanTip).filter(Boolean); if (l.length) out[id] = l; else delete out[id]; }
    return out;
  }
  // For the page: shorter keys. { listingId: [{ en, it, k: 'd' | 'f' }] }
  const localTipsForPage = () => Object.fromEntries(Object.entries(localTips()).map(([id, l]) => [id, l.map((t) => ({ ...(t.en ? { en: t.en } : {}), ...(t.it ? { it: t.it } : {}), k: t.kind === 'fact' ? 'f' : 'd' }))]));
  // English to Italian (or back) for a tip written in the admin, with Claude. Only when ANTHROPIC_API_KEY is set.
  let claude = null;
  async function translateTip(text, to) {
    if (!env.ANTHROPIC_API_KEY) { const e = new Error('Translation needs ANTHROPIC_API_KEY on the server. Write the other language by hand, or leave it empty: the page then shows the one you wrote.'); e.code = 503; throw e; }
    if (!claude) { const Anthropic = require('@anthropic-ai/sdk'); claude = new Anthropic({ timeout: 30e3, maxRetries: 1 }); }
    const r = await claude.messages.create({
      model: 'claude-haiku-5-5', max_tokens: 1000,
      system: 'You translate short first-hand tips about places in Italian and Dutch cities (markets, museums, restaurants) for a city guide website. Translate the user\'s text into ' + (to === 'it' ? 'natural, everyday Italian' : 'natural, everyday English') + '. Keep the same meaning, tone, length and first person. Keep names of places, dishes and streets as they are. Reply with the translation only.',
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: text }]
    });
    if (r.stop_reason === 'refusal') throw new Error('Could not translate this one.');
    return r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim().replace(/^["\u201c]|["\u201d]$/g, '').slice(0, LOCAL_TIP_LEN);
  }

  // ---------- auth ----------
  const sign = (exp) => crypto.createHmac('sha256', key).update(String(exp)).digest('base64url');
  function signedIn(req) {
    if (!key) return false;
    const [exp, sig] = decodeURIComponent(cookie(req, 'wa_admin')).split('.');
    if (!exp || !sig || Number(exp) < Date.now()) return false;
    const want = Buffer.from(sign(exp)), got = Buffer.from(sig);
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  }
  const secure = (req) => req.socket.encrypted || /^https/i.test(String(req.headers['x-forwarded-proto'] || ''));
  const setSession = (req, value, maxAge) => 'wa_admin=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + (secure(req) ? '; Secure' : '');

  const tries = new Map();   // ip -> { n, until } for failed sign-ins
  const posts = new Map();   // ip -> [times] for suggestions
  const taps = new Map();    // ip -> [times] for recommends
  setInterval(() => { const n = Date.now(); for (const [k, v] of tries) if (v.until < n) tries.delete(k); for (const m of [posts, taps]) for (const [k, v] of m) if (!v.some((x) => x > n - 3600e3)) m.delete(k); }, 600e3).unref();

  // ---------- recommends and tips ----------
  // No accounts: the page makes a random id for the device and keeps it; the server stores a short hash of it per listing, so one device counts once.
  const readRecs = () => { const r = readJson(RECS_FILE, {}); return { votes: r.votes && typeof r.votes === 'object' ? r.votes : {}, tips: r.tips && typeof r.tips === 'object' ? r.tips : {} }; };
  const listed = (id) => florenceList().some((m) => m && m.id === id) || (/^feed-/.test(id) && feedForPage(readJson(feedFile, { events: [] })).some((e) => 'feed-' + e.uid === id));
  // What the page shows: counts only from REC_SHOW up, and the newest tips.
  function recsForPage() {
    const r = readRecs(), n = {}, tips = {};
    for (const [id, v] of Object.entries(r.votes)) if (Array.isArray(v) && v.length >= REC_SHOW) n[id] = v.length;
    for (const [id, v] of Object.entries(r.tips)) if (Array.isArray(v) && v.length) tips[id] = v.slice(0, TIPS_SHOWN).map((x) => ({ t: x.text, at: x.at }));
    return { show: REC_SHOW, n, tips };
  }
  async function recommend(req, res) {
    const ip = ipOf(req), now = Date.now();
    const recent = (taps.get(ip) || []).filter((x) => x > now - 3600e3);
    if (recent.length >= 60) return send(req, res, 429, { error: 'Too many taps from here. Please try again later.' });
    const x = await body(req, 2048);
    const id = str(x.id, 220), device = str(x.device, 64);
    if (!id || !/^[A-Za-z0-9_-]{12,64}$/.test(device)) return send(req, res, 400, { error: 'Bad request' });
    if (!listed(id)) return send(req, res, 404, { error: 'That listing is gone.' });
    recent.push(now); taps.set(ip, recent);
    const r = readRecs(), h = crypto.createHash('sha256').update('dk-rec|' + device).digest('base64url').slice(0, 12);
    const v = Array.isArray(r.votes[id]) ? r.votes[id] : [], had = v.includes(h);
    if (x.on && !had) v.push(h);
    if (!x.on && had) v.splice(v.indexOf(h), 1);
    if (had !== !!x.on) { if (v.length) r.votes[id] = v; else delete r.votes[id]; writeJson(RECS_FILE, r); }
    return send(req, res, 200, { ok: true, on: !!x.on, n: v.length >= REC_SHOW ? v.length : null });
  }
  // A tip goes on the page once approved; moving it back to waiting or rejecting takes it off.
  function syncTip(s) {
    if (!s || s.type !== 'tip' || !s.target) return;
    const r = readRecs(), list = (Array.isArray(r.tips[s.target]) ? r.tips[s.target] : []).filter((t) => t.sid !== s.id);
    if (s.status === 'approved') list.push({ sid: s.id, text: s.note || '', at: (s.created || '').slice(0, 10) });
    list.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    if (list.length) r.tips[s.target] = list.slice(0, 20); else delete r.tips[s.target];
    writeJson(RECS_FILE, r);
  }

  // ---------- public suggestions ----------
  async function suggest(req, res) {
    const ip = ipOf(req), now = Date.now();
    const recent = (posts.get(ip) || []).filter((x) => x > now - 3600e3);
    if (recent.length >= 5) return send(req, res, 429, { error: 'Too many suggestions from here in the last hour. Please try again later.' });
    const x = await body(req, 16 * 1024);
    // Spam checks: a hidden field people never fill in, a form filled in faster than a person can, too many links.
    const ok = { ok: true };
    if (str(x.website, 200)) return send(req, res, 200, ok);   // pretend it worked so bots do not adapt
    if (!(Number(x.elapsed) >= 3000)) return send(req, res, 400, { error: 'That was quick. Please check the form and send it again.' });
    const type = x.type === 'edit' ? 'edit' : x.type === 'tip' ? 'tip' : 'new';
    const note = str(x.note, type === 'tip' ? 140 : 1000), contact = type === 'tip' ? '' : str(x.contact, 120);
    const f = type !== 'tip' && x.fields && typeof x.fields === 'object' ? x.fields : {};
    const fields = {};
    for (const [k, max] of [['title', 120], ['date', 10], ['endDate', 10], ['from', 5], ['to', 5], ['where', 160], ['desc', 600], ['category', 20], ['weekly', 1]]) { const v = str(f[k], max); if (v) fields[k] = v; }
    const link = url(f.url); if (link) fields.url = link;
    if (fields.weekly && !/^[0-6]$/.test(fields.weekly)) delete fields.weekly;
    const text = Object.values(fields).join(' ') + ' ' + note;
    if ((text.match(/https?:\/\//gi) || []).length > 3) return send(req, res, 400, { error: 'Please include at most one or two links.' });
    if (/<a\s+href|\[url=/i.test(text)) return send(req, res, 400, { error: 'Links as plain addresses only, please.' });
    if (type === 'new') {
      if (!fields.title) return send(req, res, 400, { error: 'Please give the event a name.' });
      if (!DATE.test(fields.date || '')) return send(req, res, 400, { error: 'Please give a date.' });
    } else if (type === 'tip') {
      if (!note) return send(req, res, 400, { error: 'Please write your tip.' });
      if (/https?:\/\/|www\./i.test(note)) return send(req, res, 400, { error: 'Please leave links out of tips.' });
      if (!listed(str(x.target, 220))) return send(req, res, 404, { error: 'That listing is gone.' });
    } else if (!note && Object.keys(fields).length === 0) return send(req, res, 400, { error: 'Please say what should change.' });
    const list = readJson(SUGGESTIONS_FILE, []);
    if (list.filter((s) => s.status === 'pending').length >= 300) return send(req, res, 503, { error: 'The review queue is full right now. Please try again in a few days.' });
    const sig = crypto.createHash('sha1').update(type + JSON.stringify(fields) + note).digest('hex').slice(0, 12);
    if (list.some((s) => s.sig === sig && s.status === 'pending')) return send(req, res, 200, ok);   // the same suggestion twice
    const s = { id: newId('s'), type, created: new Date().toISOString(), status: 'pending', sig, fields };
    if (type !== 'new') { s.target = str(x.target, 220); s.targetTitle = str(x.targetTitle, 120); }
    if (note) s.note = note; if (contact) s.contact = contact;
    list.unshift(s);
    writeJson(SUGGESTIONS_FILE, list.filter((y) => y.status === 'pending' || (y.type === 'tip' && y.status === 'approved') || y.created > new Date(now - 90 * 864e5).toISOString()).slice(0, 1000));   // done ones are kept 90 days; approved tips stay, so they can be taken off the page later
    recent.push(now); posts.set(ip, recent);
    return send(req, res, 200, ok);
  }

  // ---------- admin api ----------
  async function admin(req, res, p, feedFile) {
    if (p === '/api/admin/login' && req.method === 'POST') {
      if (!key) return send(req, res, 503, { error: 'The admin is off. Set ADMIN_PASSWORD on the server to turn it on.' });
      const ip = ipOf(req), tr = tries.get(ip);
      if (tr && tr.n >= 8 && tr.until > Date.now()) return send(req, res, 429, { error: 'Too many tries. Wait 15 minutes.' });
      const x = await body(req, 2048);
      const a = crypto.createHash('sha256').update(String(x.password || '')).digest(), b = crypto.createHash('sha256').update(password).digest();
      if (!crypto.timingSafeEqual(a, b)) { tries.set(ip, { n: (tr && tr.until > Date.now() ? tr.n : 0) + 1, until: Date.now() + 15 * 60e3 }); return send(req, res, 401, { error: 'Wrong password.' }); }
      tries.delete(ip);
      const exp = Date.now() + SESSION_DAYS * 864e5;
      res.setHeader('Set-Cookie', setSession(req, encodeURIComponent(exp + '.' + sign(exp)), SESSION_DAYS * 86400));
      return send(req, res, 200, { ok: true });
    }
    if (p === '/api/admin/logout' && req.method === 'POST') { res.setHeader('Set-Cookie', setSession(req, '', 0)); return send(req, res, 200, { ok: true }); }
    if (p === '/api/admin/me') return send(req, res, 200, { enabled: !!key, signedIn: signedIn(req) });
    if (!signedIn(req)) return send(req, res, 401, { error: 'Please sign in.' });

    if (p === '/api/admin/data' && req.method === 'GET') {
      const feed = readJson(feedFile, { events: [] });
      return send(req, res, 200, {
        events: readJson(EVENTS_FILE, []), feed: Array.isArray(feed.events) ? feed.events : [], feedUpdated: feed.updated || '', sources: feed.sources || [], translation: feed.translation || null, rewrite: feed.rewrite || null,
        overrides: readJson(OVERRIDES_FILE, {}), markets: florenceList(), suggestions: readJson(SUGGESTIONS_FILE, []), today: today(),
        recs: Object.fromEntries(Object.entries(readRecs().votes).map(([id, v]) => [id, Array.isArray(v) ? v.length : 0])), recShow: REC_SHOW,
        reminders: remindStatus ? remindStatus() : null,
        localTips: localTips(), localTipsSaved: Object.keys(readJson(LOCAL_TIPS_FILE, {}) || {}), tipMax: LOCAL_TIPS_MAX, tipLen: LOCAL_TIP_LEN, canTranslate: !!env.ANTHROPIC_API_KEY,
        updates: updatesStatus ? updatesStatus() : null,
        summary: summaryStatus ? summaryStatus() : null
      });
    }
    // The Subscribers tab: email addresses, so only here behind the sign-in, never in the public API or in a URL. Fetched only when the tab opens.
    if (p === '/api/admin/subscribers' && req.method === 'GET') {
      const pp = people ? people() : null;
      res.setHeader('X-Robots-Tag', 'noindex');
      return send(req, res, 200, { updates: pp ? pp.updates.adminList() : null, reminders: pp ? pp.reminders.adminList() : null, backup: backupStatus ? backupStatus() : null, now: new Date().toISOString() });
    }
    if (req.method !== 'POST') return send(req, res, 405, { error: 'Method not allowed' });
    const x = await body(req);
    if (p === '/api/admin/subscriber' && people) {   // { id, action: 'remove' | 'resend' }
      const id = str(x.id, 80), u = people().updates;
      if (x.action === 'remove') return u.adminRemove(id) ? send(req, res, 200, { ok: true }) : send(req, res, 404, { error: 'Not found. They may have unsubscribed already.' });
      if (x.action === 'resend') { const r = await u.adminResend(id); return send(req, res, r.ok ? 200 : 400, r); }
      return send(req, res, 400, { error: 'Unknown action' });
    }
    if (p === '/api/admin/reminder' && people) {   // { id, action: 'remove' }
      if (x.action !== 'remove') return send(req, res, 400, { error: 'Unknown action' });
      return people().reminders.adminRemove(str(x.id, 80)) ? send(req, res, 200, { ok: true }) : send(req, res, 404, { error: 'Not found. It may have been sent or cancelled already.' });
    }
    const done = (sid, status) => {   // marks a suggestion as handled
      if (!sid) return; const list = readJson(SUGGESTIONS_FILE, []), s = list.find((y) => y.id === sid);
      if (s) { s.status = status; s.handled = new Date().toISOString(); writeJson(SUGGESTIONS_FILE, list); }
    };

    if (p === '/api/admin/event') {   // add or change a hand-added event
      const list = readJson(EVENTS_FILE, []);
      if (x.delete) { writeJson(EVENTS_FILE, list.filter((e) => e.uid !== x.uid)); return send(req, res, 200, { ok: true }); }
      const r = cleanEvent(x.event || {}); if (r.error) return send(req, res, 400, { error: r.error });
      const i = list.findIndex((e) => e.uid === x.uid);
      const ev = { uid: i >= 0 ? list[i].uid : newId('m-'), ...r.ev, manual: true, updated: new Date().toISOString() };
      if (i >= 0) list[i] = ev; else list.push(ev);
      writeJson(EVENTS_FILE, list.filter((e) => e.endDate >= addDays(today(), -30)));   // ended over a month ago: dropped
      done(x.suggestion, 'approved');
      return send(req, res, 200, { ok: true, event: ev });
    }
    if (p === '/api/admin/override') {   // change, hide or restore a feed event
      const ov = readJson(OVERRIDES_FILE, {}), uid = str(x.uid, 220);
      if (!uid) return send(req, res, 400, { error: 'Missing uid' });
      if (x.reset) { delete ov[uid]; writeJson(OVERRIDES_FILE, ov); return send(req, res, 200, { ok: true }); }
      const orig = (readJson(feedFile, { events: [] }).events || []).find((e) => e.uid === uid);
      const cur = ov[uid] || { fields: {} };
      if (typeof x.hidden === 'boolean') cur.hidden = x.hidden;
      if (x.clearFields) cur.fields = {};
      if (x.event) {
        const r = cleanEvent(x.event); if (r.error) return send(req, res, 400, { error: r.error });
        const fields = {};   // keep only what differs from the feed, so the feed can still update the rest
        for (const k of ['title', 'date', 'endDate', 'from', 'to', 'where', 'url', 'desc', 'category', 'kind', 'area', 'priceMin', 'priceMax', 'image']) {
          const v = r.ev[k] === undefined ? (k === 'kind' ? 'event' : '') : r.ev[k], o = orig ? (orig[k] === undefined ? (k === 'kind' ? 'event' : '') : orig[k]) : undefined;
          if (!orig || v !== o) fields[k] = r.ev[k] === undefined ? (k === 'priceMin' || k === 'priceMax' ? null : k === 'kind' ? 'event' : '') : r.ev[k];
        }
        cur.fields = fields;
      }
      cur.title = (orig && orig.title) || cur.title || ''; cur.date = (orig && orig.date) || cur.date || ''; cur.updated = new Date().toISOString();
      if (!cur.hidden && !Object.keys(cur.fields || {}).length) delete ov[uid]; else ov[uid] = cur;
      writeJson(OVERRIDES_FILE, ov);
      done(x.suggestion, 'approved');
      return send(req, res, 200, { ok: true });
    }
    if (p === '/api/admin/market') {   // add, change or remove a market in florence.json
      const list = readJson(marketsFile, []).filter(Boolean);
      if (x.delete) { writeJson(marketsFile, list.filter((m) => m.id !== x.id)); return send(req, res, 200, { ok: true }); }
      const r = cleanMarket(x.market || {}); if (r.error) return send(req, res, 400, { error: r.error });
      const full = florenceList(), i = list.findIndex((m) => m.id === x.id), base = i < 0 ? full.find((m) => m.id === x.id) : null;
      let id = i >= 0 || base ? x.id : r.m.title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'market';
      if (i < 0 && !base) { const b = id; let n = 2; while (full.some((m) => m.id === id)) id = b + '-' + n++; }
      const m = { id, ...r.m };
      const was = full.find((o) => o && o.id === id); if (was && was.rev) m.rev = was.rev;   // an edit by hand keeps the default's rev, so a later release doesn't overwrite it with the same correction
      if (i >= 0) list[i] = m; else list.push(m);
      writeJson(marketsFile, list);
      done(x.suggestion, 'approved');
      return send(req, res, 200, { ok: true, market: m });
    }
    if (p === '/api/admin/suggestion') {
      const list = readJson(SUGGESTIONS_FILE, []);
      if (x.purge) { writeJson(SUGGESTIONS_FILE, list.filter((s) => s.status === 'pending' || (s.type === 'tip' && s.status === 'approved'))); return send(req, res, 200, { ok: true }); }
      const s = list.find((y) => y.id === x.id); if (!s) return send(req, res, 404, { error: 'Not found' });
      s.status = ['pending', 'approved', 'rejected'].includes(x.status) ? x.status : s.status; s.handled = new Date().toISOString();
      writeJson(SUGGESTIONS_FILE, list);
      syncTip(s);
      return send(req, res, 200, { ok: true });
    }
    if (p === '/api/admin/local-tips') {   // { id, tips: [{ en, it, kind }] } replaces a place's tips; { id, reset: true } goes back to the seeded ones
      const id = str(x.id, 120); if (!id || !florenceList().some((m) => m && m.id === id)) return send(req, res, 400, { error: 'Unknown place.' });
      const saved = readJson(LOCAL_TIPS_FILE, {}) || {};
      if (x.reset) delete saved[id];
      else {
        const tips = (Array.isArray(x.tips) ? x.tips : []).map(cleanTip).filter(Boolean);
        if (tips.length > LOCAL_TIPS_MAX) return send(req, res, 400, { error: 'Up to ' + LOCAL_TIPS_MAX + ' tips per place.' });
        saved[id] = { tips, updated: new Date().toISOString() };
      }
      writeJson(LOCAL_TIPS_FILE, saved);
      return send(req, res, 200, { ok: true, tips: localTips()[id] || [] });
    }
    if (p === '/api/admin/translate-tip') {   // { text, to: 'it' | 'en' }
      const text = str(x.text, LOCAL_TIP_LEN); if (!text) return send(req, res, 400, { error: 'Nothing to translate.' });
      try { return send(req, res, 200, { text: await translateTip(text, x.to === 'en' ? 'en' : 'it') }); } catch (e) { return send(req, res, e.code === 503 ? 503 : 502, { error: e.code === 503 ? e.message : 'Translation failed: ' + (e.message || 'try again') }); }
    }
    if (p === '/api/admin/rewrite-trial' && rewriteTrial) {   // { model, n }: compare another model's rewrites with the cached ones; writes nothing
      const model = /^claude-[a-z0-9-]{3,40}$/.test(String(x.model || '')) ? String(x.model) : 'claude-haiku-5-5', n = Math.min(30, Math.max(1, Number(x.n) || 20));
      try { return send(req, res, 200, await rewriteTrial(readJson(feedFile, { events: [] }).events || [], { model, n })); } catch (e) { return send(req, res, 502, { error: String(e && e.message || e).slice(0, 300) }); }
    }
    if (p === '/api/admin/sync') { sync(); return send(req, res, 200, { ok: true }); }
    return send(req, res, 404, { error: 'Not found' });
  }

  return { enabled: !!key, feedForPage, needsEnglish, suggest, admin, recommend, recsForPage, body, signedIn, localTips, localTipsForPage };
}

function addDays(d, n) { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }

module.exports = { create };
