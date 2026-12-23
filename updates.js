// "Get updates": a visitor picks categories and how often (weekly or daily), confirms by email, and then gets a digest
// of the listings that were added to DanteKnows in those categories since the last one.
// - POST /api/updates              { email, cats[], freq, lang, website (honeypot), elapsed }  -> pending subscription + confirm email
// - GET  /updates?s=<id>&t=<token> the manage page (a pending one first shows a Confirm button: mail scanners only GET links)
// - POST /updates?s=<id>&t=<token> form: action=confirm|save|pause|resume|unsub; or "List-Unsubscribe=One-Click" (unsubscribe)
// Emails go through Resend (RESEND_API_KEY, EMAIL_FROM, SITE_URL), the same settings as the reminders.
// Data (both backed up to Spaces with the other files):
//   florence-updates.json { secret, subs: [{ id, email, lang, cats, freq, status, created, confirmed, since, lastSlot, pausedUntil, confirmSent }], stats }
//   florence-seen.json    { started, keys: { <key>: { first, last } } }   when each listing was first seen, so "new" means new to the site
// "New": a listing whose key was first seen after the subscriber's last digest. Feed events are keyed by category + title, so a film
// with 20 screenings, or a show on several nights, counts once; markets and hand-added listings by id. Keys stay remembered for
// 180 days after they were last seen, so a source that goes down and comes back doesn't make its listings new again.
// Museums are left out: they are open all year and are rarely new.
// Weekly subscribers also get Dante's letter on Monday at 8am: a day-by-day note on the week ahead, written by
// daily-summary.js (florence-week.json). A subscriber can turn it off on the manage page (sub.letter === false).
const crypto = require('crypto');
const path = require('path');
const { romeToUtc, schedMatches } = require('./remind');
const cities = require('./cities');

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const CATS = ['market', 'christmas', 'event', 'music', 'theatre', 'exhibition', 'film', 'talks', 'church', 'festival'];
const FREQS = ['week', 'day'];
const MAX_ITEMS = 15, MAX_SUBS = 20000, PER_IP_HOUR = 10, CONFIRMS_PER_DAY = 3, PENDING_DAYS = 7, KEEP_KEYS_DAYS = 180, LATE_HOURS = 12;
const SEND_HOUR = '08:00', WEEKDAY = 4;   // Thursday, for the weekend ahead
const LETTER_DAY = 1;   // Monday, for the week ahead
const CHECK_MS = 10 * 60e3;

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loc = (v, lang) => (v && typeof v === 'object' ? v[lang] || v.en || Object.values(v)[0] || '' : v || '');
const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const romeDate = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(ms));
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const LABEL = {
  en: { market: 'Markets', christmas: 'Christmas markets', event: 'Events', music: 'Music', theatre: 'Theatre', exhibition: 'Exhibitions', film: 'Film', talks: 'Talks and tours', church: 'Churches', festival: 'Festivals' },
  it: { market: 'Mercati', christmas: 'Mercatini di Natale', event: 'Eventi', music: 'Musica', theatre: 'Teatro', exhibition: 'Mostre', film: 'Cinema', talks: 'Incontri e visite', church: 'Chiese', festival: 'Feste e tradizioni' }
};
const listText = (cats, lang) => { const n = cats.map((c) => LABEL[lang][c]); return n.length > 1 ? n.slice(0, -1).join(', ') + (lang === 'it' ? ' e ' : ' and ') + n[n.length - 1] : n[0] || ''; };

// Which subscription category a listing (in the page's shape) belongs to, or '' for none (museums).
function catOf(it) {
  if (it.kind === 'market' || it.kind === 'christmas') return it.kind;
  if (it.cat === 'museum' || it.cat === 'eat') return '';
  return CATS.includes(it.cat) && it.cat !== 'market' && it.cat !== 'christmas' ? it.cat : 'event';
}
// The key that decides whether something is new: one per film or show (category + title), one per market or hand-added listing.
// The neighbourhood markets were one listing ("neighbourhood") until 2026-12-14, when each got its own: they keep that one key, so the split doesn't email them all out as new.
const keyOf = (it) => (it.feed ? catOf(it) + ':' + norm(loc(it.title, 'it') || loc(it.title, 'en')) : it.group === 'rionale' ? 'id:neighbourhood' : 'id:' + it.id);

// The dates a listing is on in the next `days` days (page schedules), with the start time of each.
function upcoming(it, from, days) {
  const out = [];
  for (let i = 0; i < days && out.length < 40; i++) {
    const d = addDays(from, i), sc = (it.schedules || []).find((s) => s && schedMatches(s, d));
    if (sc) out.push({ date: d, from: sc.from || '', range: Array.isArray(sc.range) ? sc.range : null });
  }
  return out;
}

// One of these per city (cities.js): its own subscribers and data files (<prefix>-updates.json, <prefix>-seen.json).
function create({ dataDir, readJson, writeJson, send, allListings, letter = () => null, city = cities.city('florence'), env = process.env, log = console }) {
  const FILE = path.join(dataDir, city.prefix + '-updates.json'), SEEN = path.join(dataDir, city.prefix + '-seen.json');
  const CEN = city.name.en, CIT = city.name.it;
  const homeQ = (q) => cities.link(city, q);   // this city's page: "/" or "/rome", with a query string
  const clean = (v) => String(v || '').replace(/^[\s"']+|[\s"']+$/g, '');
  const apiKey = clean(env.RESEND_API_KEY), from = clean(env.EMAIL_FROM) || 'DanteKnows <hello@danteknows.com>';
  const site = (clean(env.SITE_URL) || 'https://danteknows.com').replace(/\/+$/, '');
  let lastError = '', lastSent = '';

  function read() {
    const d = readJson(FILE, {});
    const out = { secret: typeof d.secret === 'string' && d.secret.length >= 32 ? d.secret : '', subs: Array.isArray(d.subs) ? d.subs : [], stats: { digests: 0, unsubscribed: 0, ...(d.stats || {}) } };
    if (!out.secret) { out.secret = crypto.randomBytes(32).toString('hex'); writeJson(FILE, out); }
    return out;
  }
  const tokenOf = (secret, id) => crypto.createHmac('sha256', secret).update('dk-updates|' + id).digest('base64url').slice(0, 32);
  const okToken = (secret, id, t) => { const a = Buffer.from(tokenOf(secret, id)), b = Buffer.from(String(t || '')); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const manageUrl = (secret, s, lang) => site + '/updates?' + (city.id !== 'florence' ? 'c=' + city.id + '&' : '') + 's=' + encodeURIComponent(s.id) + '&t=' + tokenOf(secret, s.id) + ((lang || s.lang) === 'it' ? '&lang=it' : '');

  // ---------- what is new ----------
  // Records the first time each listing key is seen. The very first run only learns what is already there (nothing is new yet).
  function recordSeen() {
    const list = allListings().filter((it) => catOf(it));
    const s = readJson(SEEN, {}), keys = s.keys && typeof s.keys === 'object' ? s.keys : {}, now = new Date().toISOString(), first = !s.started;
    let changed = first;
    for (const it of list) {
      const k = keyOf(it); if (!k || /:$/.test(k)) continue;
      const e = keys[k];
      if (!e) { keys[k] = { first: first ? '' : now, last: now }; changed = true; }
      else if (e.last.slice(0, 10) !== now.slice(0, 10)) { e.last = now; changed = true; }   // once a day is enough
    }
    const old = new Date(Date.now() - KEEP_KEYS_DAYS * 864e5).toISOString();
    for (const k of Object.keys(keys)) if (keys[k].last < old) { delete keys[k]; changed = true; }
    if (changed) writeJson(SEEN, { started: s.started || now, keys });
    return { keys, list };
  }

  // The new listings for one subscriber: first seen after `since`, still on in the next 60 days, grouped by key (a film's screenings together).
  function newFor(sub, keys, list) {
    const today = romeDate(Date.now()), groups = new Map();
    for (const it of list) {
      const c = catOf(it); if (!sub.cats.includes(c)) continue;
      const k = keyOf(it), e = keys[k]; if (!e || !e.first || e.first <= sub.since) continue;
      const occ = upcoming(it, today, 60); if (!occ.length) continue;
      const g = groups.get(k) || { cat: c, it, occ: [], first: e.first };
      g.occ.push(...occ); groups.set(k, g);
    }
    const out = [...groups.values()];
    for (const g of out) g.occ.sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from));
    return out.sort((a, b) => sub.cats.indexOf(a.cat) - sub.cats.indexOf(b.cat) || a.occ[0].date.localeCompare(b.occ[0].date));
  }

  // ---------- public: subscribe ----------
  const posts = new Map();
  setInterval(() => { const n = Date.now(); for (const [k, v] of posts) if (!v.some((x) => x > n - 3600e3)) posts.delete(k); }, 600e3).unref();
  const ipOf = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
  const pickCats = (v) => CATS.filter((c) => Array.isArray(v) && v.includes(c));

  async function subscribe(req, res, body) {
    const ip = ipOf(req), now = Date.now();
    const recent = (posts.get(ip) || []).filter((x) => x > now - 3600e3);
    if (recent.length >= PER_IP_HOUR) return send(req, res, 429, { error: 'Too many sign-ups from here in the last hour. Please try again later.' });
    const x = await body(req, 4096);
    const lang = x.lang === 'it' ? 'it' : 'en', E = (en, it) => (lang === 'it' ? it : en);
    if (str(x.website, 200)) return send(req, res, 200, { ok: true });   // honeypot
    if (!(Number(x.elapsed) >= 2000)) return send(req, res, 400, { error: E('That was quick, even for me. Please check the form and send it again.', 'Troppo veloce, persino per me. Controlla il modulo e invialo di nuovo.') });
    const email = str(x.email, 200).toLowerCase();
    if (!EMAIL.test(email) || email.length > 120) return send(req, res, 400, { error: E('Please check your email address.', 'Controlla il tuo indirizzo email.') });
    const cats = pickCats(x.cats), freq = FREQS.includes(x.freq) ? x.freq : 'week';
    if (!cats.length) return send(req, res, 400, { error: E('Pick at least one thing to hear about.', 'Scegli almeno una categoria.') });
    recent.push(now); posts.set(ip, recent);
    const d = read();
    let s = d.subs.find((y) => y.email === email);
    const day = new Date(now - 864e5).toISOString();
    if (s && (s.confirmSent || []).filter((t) => t > day).length >= CONFIRMS_PER_DAY) return send(req, res, 200, { ok: true });   // same answer; no more emails today
    if (!s) {
      if (d.subs.length >= MAX_SUBS) return send(req, res, 503, { error: E('My list is full right now. Please try again in a few days.', 'La mia lista è piena. Riprova tra qualche giorno.') });
      s = { id: 'u' + now.toString(36) + crypto.randomBytes(5).toString('hex'), email, lang, cats, freq, status: 'pending', created: new Date(now).toISOString(), confirmSent: [] };
      d.subs.push(s);
    } else if (s.status === 'pending') Object.assign(s, { lang, cats, freq });   // an active one keeps its choices: the email links to the page that changes them
    s.confirmSent = (s.confirmSent || []).filter((t) => t > day).concat(new Date(now).toISOString());
    writeJson(FILE, d);
    mailConfirm(s.id);   // in the background
    return send(req, res, 200, { ok: true, email: apiKey ? 'sent' : 'off' });
  }

  async function mailConfirm(id, strict) {
    if (!apiKey) { if (strict) throw new Error('Emails are off (RESEND_API_KEY is not set).'); return; }
    try {
      const d = read(), s = d.subs.find((y) => y.id === id); if (!s) return;
      const lang = s.lang, E = (en, it) => (lang === 'it' ? it : en), url = manageUrl(d.secret, s);
      const active = s.status === 'active';
      const subject = active ? E('Your link to change what I send you', 'Il link per cambiare cosa ti mando') : E('Just checking it’s you: confirm your DanteKnows updates', 'Solo per essere sicuro: conferma gli aggiornamenti DanteKnows');
      const what = listText(s.cats, lang), how = s.freq === 'day' ? E('a daily email, at 8am on days with something new', 'un’email al giorno, alle 8, solo quando c’è qualcosa di nuovo') : E('a weekly email on Thursday mornings, plus my letter on the week ahead on Mondays', 'un’email a settimana il giovedì mattina, più la mia lettera sulla settimana il lunedì');
      const inner = active
        ? p(E('You are already getting updates at this address. Use the button to change what you get, or to stop them.', 'Ricevi già gli aggiornamenti a questo indirizzo. Usa il pulsante per cambiare cosa ricevi, o per smettere.')) + btn(url, E('Manage updates', 'Gestisci aggiornamenti'), true)
        : p(E('Just checking it was you. Tap the button and I’ll start sending you new ', 'Solo per essere sicuro che sei tu. Tocca il pulsante e comincio a mandarti le novità in ') + '<b style="color:#ffffff">' + esc(what) + '</b>' + E(' in ', ' con ') + esc(how) + '.') + btn(url, E('Yes, send me updates', 'Sì, inviami gli aggiornamenti'), true)
          + '<p style="margin:4px 0 0;color:#a6a6a6;font-size:14px;line-height:1.5">' + E('Didn’t ask for this? Ignore this email and I won’t write again. The link works for ' + PENDING_DAYS + ' days.', 'Non sei stato tu? Ignora questa email e non ti scriverò più. Il link vale ' + PENDING_DAYS + ' giorni.') + '</p>';
      const html = shell(lang, subject, active ? E('Your updates', 'I tuoi aggiornamenti') : E('One more step', 'Ultimo passo'), active ? E('You’re already on my list', 'Sei già nella mia lista') : E('Is it really you?', 'Sei proprio tu?'), inner,
        E('Someone (I hope you) asked me for DanteKnows updates at this address on danteknows.com.', 'Qualcuno (spero tu) mi ha chiesto gli aggiornamenti di DanteKnows per questo indirizzo su danteknows.com.'));
      const text = subject + '\n\n' + (active ? E('Manage updates', 'Gestisci aggiornamenti') : E('Confirm', 'Conferma')) + ': ' + url + '\n\nDanteKnows';
      await resend({ from, to: [s.email], subject, html, text }, 'dk-upd-confirm-' + s.id + '-' + (s.confirmSent || []).length + '-' + romeDate(Date.now()));
      const cur = read(), x = cur.subs.find((y) => y.id === id); if (x && !x.mailed) { x.mailed = true; writeJson(FILE, cur); }
    } catch (e) { lastError = 'confirm: ' + String(e.message || e).slice(0, 220); log.warn('Updates confirm email ' + id + ' not sent: ' + lastError); if (strict) throw e; }
  }

  async function rawBody(req) { const c = []; let n = 0; for await (const b of req) { n += b.length; if (n > 4096) break; c.push(b); } return Buffer.concat(c).toString('utf8'); }

  // ---------- the manage page: /updates ----------
  const T = {
    en: { h: 'What I’ll write to you about', hPending: 'Just checking it’s you', what: 'What I tell you about', how: 'How often', week: 'Weekly digest', weekS: 'Thursday morning', letter: 'My letter on the week ahead', letterS: 'Monday morning, day by day', day: 'Daily digest', dayS: '8am, only on days with something new', lang: 'Language',
      save: 'Save', saved: 'Saved.', confirm: 'Yes, send me updates', confirmP: 'Tap the button to start your updates. You can change them here any time.', youre: 'You’re in. I’ll be in touch.', next: 'I’ll write first on {d}, with anything new in {c}.',
      breakH: 'Take a break', pause: 'Pause for a month', paused: 'Paused until {d}.', resume: 'Start again now', unsub: 'Unsubscribe from everything', unsubP: 'Unsubscribing deletes your address from my list straight away.',
      gone: 'You’re unsubscribed and I’ve deleted your address. Sorry to see you go. The door stays open.', bad: 'This link doesn’t work any more. If you unsubscribed, your address is already deleted.', for: 'For {e}.', pickOne: 'Pick at least one.', home: 'Back to DanteKnows', see: 'See what’s on now' },
    it: { h: 'Di cosa ti scriverò', hPending: 'Solo per essere sicuro che sei tu', what: 'Di cosa ti scrivo', how: 'Ogni quanto', week: 'Riepilogo settimanale', weekS: 'Il giovedì mattina', letter: 'La mia lettera sulla settimana', letterS: 'Il lunedì mattina, giorno per giorno', day: 'Riepilogo giornaliero', dayS: 'Alle 8, solo quando c’è qualcosa di nuovo', lang: 'Lingua',
      save: 'Salva', saved: 'Salvato.', confirm: 'Sì, inviami gli aggiornamenti', confirmP: 'Tocca il pulsante per attivare gli aggiornamenti. Puoi cambiarli qui quando vuoi.', youre: 'Fatto. Ci sentiamo presto.', next: 'Ti scrivo per la prima volta {d}, con le novità in {c}.',
      breakH: 'Fai una pausa', pause: 'Pausa di un mese', paused: 'In pausa fino al {d}.', resume: 'Riprendi ora', unsub: 'Annulla l’iscrizione', unsubP: 'Annullando l’iscrizione cancello subito il tuo indirizzo.',
      gone: 'Iscrizione annullata e indirizzo cancellato. Mi dispiace vederti andare. La porta resta aperta.', bad: 'Questo link non è più valido. Se hai annullato l’iscrizione, il tuo indirizzo è già stato cancellato.', for: 'Per {e}.', pickOne: 'Scegline almeno una.', home: 'Torna a DanteKnows', see: 'Guarda cosa c’è ora' }
  };
  const longDate = (ms, lang) => new Date(ms).toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Rome' });

  async function page(req, res, url) {
    let lang = url.searchParams.get('lang') === 'it' ? 'it' : 'en';
    const id = String(url.searchParams.get('s') || ''), t = String(url.searchParams.get('t') || '');
    const d = read(); let s = d.subs.find((y) => y.id === id);
    if (!s || !okToken(d.secret, id, t)) return html(res, lang, T[lang].h, '<p>' + esc(T[lang].bad) + '</p>');
    lang = url.searchParams.get('lang') ? lang : s.lang;
    let note = '', err = '';
    if (req.method === 'POST') {
      const raw = await rawBody(req), f = new URLSearchParams(raw), act = f.get('action') || (/List-Unsubscribe=One-Click/.test(raw) ? 'unsub' : '');
      if (act === 'unsub') {
        d.subs = d.subs.filter((y) => y !== s); d.stats.unsubscribed += 1; writeJson(FILE, d);
        if (/List-Unsubscribe=One-Click/.test(raw)) return send(req, res, 200, 'OK');
        return html(res, lang, T[lang].h, '<p>' + esc(T[lang].gone) + '</p>');
      }
      if (act === 'confirm' && s.status === 'pending') {
        Object.assign(s, { status: 'active', confirmed: new Date().toISOString(), since: new Date().toISOString(), lastSlot: slotOf(s, Date.now()).key, lastLetter: letterSlot(Date.now()).key });
        writeJson(FILE, d);
        const nx = nextSlot(s, Date.now());
        return html(res, lang, T[lang].youre, '<p class="lead">' + esc(T[lang].next.replace('{d}', longDate(nx, lang)).replace('{c}', listText(s.cats, lang))) + '</p>'
          + '<p class="box">' + esc(lang === 'it' ? 'Ogni email ha un link per cambiare le tue scelte o annullare l’iscrizione.' : 'Every email has a link to change what you get, or to unsubscribe.') + ' <a href="' + esc(manageUrl(d.secret, s, lang)) + '">' + esc(lang === 'it' ? 'Cambia ora' : 'Change it now') + '</a></p>'
          + '<a class="btn" href="' + homeQ(lang === 'it' ? 'lang=it' : '') + '">' + esc(T[lang].see) + '</a>', true);
      }
      if (act === 'save') {
        const cats = CATS.filter((c) => f.getAll('cat').includes(c));
        if (!cats.length) err = T[lang].pickOne;
        else {
          const freq = FREQS.includes(f.get('freq')) ? f.get('freq') : s.freq, nl = f.get('lang') === 'it' ? 'it' : 'en';
          if (freq !== s.freq) { s.lastSlot = slotOf({ freq }, Date.now()).key; s.lastLetter = letterSlot(Date.now()).key; }   // the new rhythm starts from the next slot, not one already passed
          if (freq === 'week') s.letter = f.get('letter') === '1';
          Object.assign(s, { cats, freq, lang: nl }); lang = nl; writeJson(FILE, d); note = T[lang].saved;
        }
      }
      if (act === 'pause' && s.status === 'active') { s.pausedUntil = new Date(Date.now() + 30 * 864e5).toISOString(); writeJson(FILE, d); }
      if (act === 'resume') { delete s.pausedUntil; writeJson(FILE, d); }
      s = d.subs.find((y) => y.id === id);
    }
    const L = T[lang], act = esc(manageUrl(d.secret, s, lang).replace(site, ''));
    if (s.status === 'pending') {
      return html(res, lang, L.hPending, '<p class="lead">' + esc(L.confirmP) + '</p><p class="m">' + esc(L.for.replace('{e}', s.email)) + ' ' + esc(listText(s.cats, lang)) + ' · ' + esc(s.freq === 'day' ? L.day : L.week) + '</p>'
        + '<form method="post" action="' + act + '"><input type="hidden" name="action" value="confirm"><button>' + esc(L.confirm) + '</button></form>', true);
    }
    const chip = (c) => '<label class="chip"><input type="checkbox" name="cat" value="' + c + '"' + (s.cats.includes(c) ? ' checked' : '') + '><span>' + esc(LABEL[lang][c]) + '</span></label>';
    const radio = (name, v, label, small) => '<label class="opt"><input type="radio" name="' + name + '" value="' + v + '"' + ((name === 'freq' ? s.freq : s.lang) === v ? ' checked' : '') + '><span>' + esc(label) + (small ? '<small>' + esc(small) + '</small>' : '') + '</span></label>';
    const paused = s.pausedUntil && Date.parse(s.pausedUntil) > Date.now();
    const body = '<p class="m">' + esc(L.for.replace('{e}', s.email)) + '</p>'
      + '<form method="post" action="' + act + '"><input type="hidden" name="action" value="save">'
      + '<h2>' + esc(L.what) + '</h2><div class="chips">' + CATS.map(chip).join('') + '</div>' + (err ? '<p class="e">' + esc(err) + '</p>' : '')
      + '<h2>' + esc(L.how) + '</h2><div class="opts">' + radio('freq', 'week', L.week, L.weekS) + radio('freq', 'day', L.day, L.dayS) + '</div>'
      + (s.freq === 'week' ? '<div class="opts"><label class="opt"><input type="checkbox" name="letter" value="1"' + (s.letter !== false ? ' checked' : '') + '><span>' + esc(L.letter) + '<small>' + esc(L.letterS) + '</small></span></label></div>' : '<input type="hidden" name="letter" value="1">')
      + '<h2>' + esc(L.lang) + '</h2><div class="opts row">' + radio('lang', 'en', 'English') + radio('lang', 'it', 'Italiano') + '</div>'
      + '<button>' + esc(L.save) + '</button>' + (note ? '<p class="ok">' + esc(note) + '</p>' : '') + '</form>'
      + '<h2>' + esc(L.breakH) + '</h2>'
      + (paused ? '<p class="m">' + esc(L.paused.replace('{d}', longDate(Date.parse(s.pausedUntil), lang))) + '</p><form method="post" action="' + act + '"><input type="hidden" name="action" value="resume"><button class="all">' + esc(L.resume) + '</button></form>'
        : '<form method="post" action="' + act + '"><input type="hidden" name="action" value="pause"><button class="all">' + esc(L.pause) + '</button></form>')
      + '<form method="post" action="' + act + '"><input type="hidden" name="action" value="unsub"><button class="all">' + esc(L.unsub) + '</button></form><p class="m">' + esc(L.unsubP) + '</p>';
    return html(res, lang, L.h, body);
  }
  function html(res, lang, h1, body, hero) {
    hero = hero && city.id === 'florence';   // the picture's speech bubble names Florence
    const out = '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="dark"><meta name="theme-color" content="#121212"><title>' + esc(h1) + ' · DanteKnows</title>'
      + '<style>body{margin:0;background:#121212;color:#fff;font:17px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere}main{max-width:560px;margin:0 auto;padding:24px 16px 40px}a{color:#fff;text-underline-offset:3px;text-decoration-color:#e8322f}'
      + '.top{display:flex;align-items:center;gap:10px;text-decoration:none;margin-bottom:6px}.top span{font-family:Georgia,serif;font-size:22px}img.hero{display:block;width:100%;height:auto;margin:6px 0 0}h1{font-family:Georgia,serif;font-weight:400;font-size:30px;margin:8px 0 12px}h2{font-size:15px;font-weight:600;color:#a6a6a6;margin:24px 0 8px}'
      + '.m{color:#a6a6a6;font-size:15px}.lead{color:#d6d6d6}.box{background:#1c1c1c;border:1px solid #2e2e2e;border-radius:12px;padding:12px 14px;font-size:15px;color:#d6d6d6}.ok{color:#9bbf8f;text-align:center;font-size:15px;margin:8px 0 0}.e{color:#ff6b5e;font-size:15px}'
      + 'button,.btn{display:block;box-sizing:border-box;width:100%;padding:14px;border:0;border-radius:12px;background:#e8322f;color:#fff;font:inherit;font-weight:700;cursor:pointer;margin-top:16px;text-align:center;text-decoration:none}button.all{background:none;border:1px solid #3a3a3a;font-weight:500;margin-top:8px}form{margin:0}'
      + '.chips{display:flex;flex-wrap:wrap;gap:6px}.chip input,.opt input{position:absolute;opacity:0;width:1px;height:1px}.chip span{display:inline-block;border:1px solid #2e2e2e;background:#1c1c1c;border-radius:99px;padding:7px 14px;font-size:15px;cursor:pointer}'
      + '.chip input:checked+span{background:#e8322f;border-color:#e8322f}.chip input:checked+span::after{content:" ✓";font-weight:700}.chip input:focus-visible+span,.opt input:focus-visible+span{outline:3px solid #e8322f;outline-offset:2px}'
      + '.opts{display:flex;flex-direction:column;gap:6px}.opts.row{flex-direction:row}.opts.row .opt{flex:1}.opt span{display:block;padding:10px 12px 10px 38px;border:1px solid #2e2e2e;border-radius:10px;position:relative;cursor:pointer;line-height:1.25}'
      + '.opt span::before{content:"";position:absolute;left:12px;top:13px;width:14px;height:14px;border-radius:50%;border:2px solid #777}.opt input:checked+span{border-color:#e8322f;background:rgba(232,50,47,.12)}.opt input:checked+span::before{border-color:#e8322f;background:radial-gradient(#e8322f 45%,transparent 50%)}'
      + '.opt small{display:block;color:#a6a6a6;font-size:13px}.opt input[type=checkbox]+span::before{border-radius:4px}.opt input[type=checkbox]:checked+span::before{background:#e8322f}p.f{color:#a6a6a6;font-size:14px;margin-top:28px}</style></head>'
      + '<body><main><a class="top" href="' + homeQ(lang === 'it' ? 'lang=it' : '') + '"><img src="/logo-dante-128.png" width="44" height="44" alt=""><span>DanteKnows</span></a>'
      + (hero ? '<img class="hero" src="/dante-updates.jpg?v=1" width="900" height="595" alt="' + esc(lang === 'it' ? 'Dante: «Ecco le novità a ' + CIT + ' per te»' : 'Dante: “Here’s what’s new in ' + CEN + ' for you”') + '">' : '')
      + '<h1>' + esc(h1) + '</h1>' + body
      + '<p class="f"><a href="' + homeQ(lang === 'it' ? 'lang=it' : '') + '">' + esc(T[lang].home) + '</a> · <a href="/privacy">Privacy</a></p></main></body></html>';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
    res.end(out);
  }

  // ---------- emails ----------
  const p = (t) => '<p style="margin:0 0 16px;color:#d6d6d6;font-size:16px;line-height:1.5">' + t + '</p>';
  const btn = (href, text, solid) => '<a href="' + esc(href) + '" style="display:block;margin:0 0 10px;padding:14px 18px;border-radius:12px;text-align:center;text-decoration:none;font-size:16px;font-weight:700;' + (solid ? 'background:#e8322f;color:#ffffff' : 'border:1px solid #3a3a3a;color:#ffffff') + '">' + esc(text) + '</a>';
  const FONT = '-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif';
  function shell(lang, title, kicker, h1, inner, foot, hero, preheader) {
    hero = hero && city.id === 'florence';   // the picture's speech bubble names Florence
    const E = (en, it) => (lang === 'it' ? it : en);
    return '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>' + esc(title) + '</title></head><body style="margin:0;padding:0;background:#121212">'
      + (preheader ? '<div style="display:none;max-height:0;overflow:hidden">' + esc(preheader) + '</div>' : '')
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#121212"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;font-family:' + FONT + ';color:#ffffff">'
      + '<tr><td style="padding:0 4px 18px"><a href="' + esc(site + homeQ(lang === 'it' ? 'lang=it' : '')) + '" style="text-decoration:none;color:#ffffff"><img src="' + esc(site) + '/logo-dante-128.png" width="48" height="48" alt="" style="vertical-align:middle;border:0"> <span style="font-family:Georgia,\'Times New Roman\',serif;font-size:24px;vertical-align:middle;color:#ffffff">DanteKnows</span></a></td></tr>'
      + (hero ? '<tr><td style="padding:0 0 14px"><img src="' + esc(site) + '/dante-updates.jpg" width="520" alt="' + esc(E('Dante: “Here’s what’s new in ' + CEN + ' for you”', 'Dante: «Ecco le novità a ' + CIT + ' per te»')) + '" style="display:block;width:100%;max-width:520px;height:auto;border:0;border-radius:16px;color:#a6a6a6;font-size:14px"></td></tr>' : '')
      + '<tr><td style="background:#1c1c1c;border:1px solid #2e2e2e;border-top:3px solid #e8322f;border-radius:16px;padding:22px 18px"><p style="margin:0 0 6px;color:#ff6b5e;font-size:13px;letter-spacing:.06em;text-transform:uppercase">' + esc(kicker) + '</p>'
      + '<h1 style="margin:0 0 12px;font-family:Georgia,\'Times New Roman\',serif;font-weight:400;font-size:26px;line-height:1.2;color:#ffffff">' + esc(h1) + '</h1>' + inner + '</td></tr>'
      + '<tr><td style="padding:18px 6px 0;color:#a6a6a6;font-size:13px;line-height:1.55">' + foot + '<br><br><span style="font-family:Georgia,serif;color:#ffffff">DanteKnows</span> · ' + E('' + CEN + ', finally in one place.', '' + CIT + ', finalmente in un unico posto.') + '</td></tr></table></td></tr></table></body></html>';
  }
  const hm12 = (s) => { const [h, m] = s.split(':').map(Number); return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm'); };
  const shortDay = (d, lang) => new Date(d + 'T12:00:00Z').toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  // "Sat 19 Dec, 5:30pm", "Until 31 Jan", "Fri 18 – Wed 23 Dec, 4 shows"
  function whenText(g, lang) {
    const E = (en, it) => (lang === 'it' ? it : en), o = g.occ[0], tm = (v) => (lang === 'it' ? v : hm12(v));
    if (o.range && o.range[1] > o.range[0]) return o.range[0] <= romeDate(Date.now()) ? E('Until ', 'Fino al ') + new Date(o.range[1] + 'T12:00:00Z').toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : shortDay(o.range[0], lang) + ' – ' + shortDay(o.range[1], lang);
    const days = [...new Set(g.occ.map((x) => x.date))];
    if (g.occ.length === 1) return shortDay(o.date, lang) + (o.from ? ', ' + tm(o.from) : '');
    if (days.length === 1) return shortDay(o.date, lang) + ', ' + g.occ.length + E(' shows', ' spettacoli');
    return shortDay(days[0], lang) + ' – ' + shortDay(days[days.length - 1], lang) + ', ' + g.occ.length + (g.cat === 'film' || g.occ.length > days.length ? E(' shows', ' spettacoli') : E(' dates', ' date'));
  }
  function digest(sub, groups, secret, slotKey) {
    const lang = sub.lang, E = (en, it) => (lang === 'it' ? it : en), manage = manageUrl(secret, sub), n = groups.length;
    const shown = groups.slice(0, MAX_ITEMS), more = n - shown.length;
    const weekly = sub.freq === 'week';
    const subject = (weekly ? E('What I found in ' + CEN + ' this week: ', 'Cosa ho trovato a ' + CIT + ' questa settimana: ') : E('What I found in ' + CEN + ' today: ', 'Cosa ho trovato a ' + CIT + ' oggi: ')) + (n === 1 ? loc(groups[0].it.title, lang) : n + E(' new for you', ' novità per te'));
    const tag = (it) => (it.ov ? (it.ov_lang ? E('In ', 'In ') + (lang === 'it' ? it.ov_lang_it || it.ov_lang : it.ov_lang) : E('Original language', 'Lingua originale')) : it.in_it ? E('In Italian', 'In italiano') : '');
    let rows = '', cur = '';
    for (const g of shown) {
      if (g.cat !== cur) {
        cur = g.cat; const c = shown.filter((x) => x.cat === cur).length;
        rows += '<tr><td colspan="2" style="padding:20px 2px 6px"><span style="font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#ff6b5e;font-weight:600">' + esc(LABEL[lang][cur]) + '</span> <span style="color:#a6a6a6;font-size:13px">· ' + c + E(' new', ' novità') + '</span></td></tr>';
      }
      const it = g.it, href = site + homeQ('e=' + encodeURIComponent(it.slug || it.id) + (lang === 'it' ? '&lang=it' : '')), tg = tag(it);
      rows += '<tr><td style="padding:12px 0;border-top:1px solid #2e2e2e"><a href="' + esc(href) + '" style="color:#ffffff;text-decoration:none;font-family:Georgia,serif;font-size:18px;line-height:1.25">' + esc(loc(it.title, lang)) + '</a>'
        + (tg ? ' <span style="display:inline-block;font-size:12px;color:#c9cdf2;background:#2a2c44;border-radius:6px;padding:1px 6px;vertical-align:2px">' + esc(tg) + '</span>' : '')
        + '<div style="color:#d6d6d6;font-size:15px;margin-top:3px"><b style="color:#ffffff;font-weight:600">' + esc(whenText(g, lang)) + '</b>' + (it.where ? ' · ' + esc(it.where) : '') + '</div></td></tr>';
    }
    const kicker = (weekly ? E('This week', 'Questa settimana') : E('Today', 'Oggi')) + ' · ' + new Date().toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/Rome' });
    const h1 = n === 1 ? E('I found 1 new thing in ' + CEN + ' for you', 'Ho trovato 1 novità a ' + CIT + ' per te') : E('I found ' + n + ' new things in ' + CEN + ' for you', 'Ho trovato ' + n + ' novità a ' + CIT + ' per te');
    const inner = '<p style="margin:0;color:#d6d6d6;font-size:15px;line-height:1.5">' + esc((weekly ? E('Here’s what I found this past week in ', 'Ecco cosa ho trovato nell’ultima settimana per ') : E('Here’s what I found since yesterday in ', 'Ecco cosa ho trovato da ieri per ')) + listText(sub.cats, lang) + '.') + '</p>'
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">' + rows + '</table>'
      + (more > 0 ? '<p style="margin:12px 0 0;color:#a6a6a6;font-size:15px">' + esc(E('And ' + more + ' more on the site.', 'E altre ' + more + ' sul sito.')) + '</p>' : '')
      + '<div style="height:16px"></div>' + btn(site + homeQ(lang === 'it' ? 'lang=it' : ''), E('See everything on DanteKnows', 'Vedi tutto su DanteKnows'), true);
    const foot = esc(E('You asked me for ' + (weekly ? 'weekly' : 'daily') + ' ' + listText(sub.cats, lang) + ' updates, so here they are.', 'Mi hai chiesto gli aggiornamenti ' + (weekly ? 'settimanali' : 'giornalieri') + ' per ' + listText(sub.cats, lang) + ': eccoli.'))
      + '<br><a href="' + esc(manage) + '" style="color:#ffffff">' + E('Manage updates', 'Gestisci aggiornamenti') + '</a> · <a href="' + esc(manage) + '" style="color:#ffffff">' + E('Unsubscribe', 'Annulla l’iscrizione') + '</a>';
    const html = shell(lang, subject, kicker, h1, inner, foot, true, shown.slice(0, 3).map((g) => loc(g.it.title, lang)).join(', '));
    const text = [h1, ''].concat(shown.map((g) => '- ' + loc(g.it.title, lang) + ' (' + whenText(g, lang) + (g.it.where ? ', ' + g.it.where : '') + ')\n  ' + site + homeQ('e=' + encodeURIComponent(g.it.slug || g.it.id))), more > 0 ? E('And ' + more + ' more: ', 'E altre ' + more + ': ') + site : '', '', E('Manage or unsubscribe', 'Gestisci o annulla') + ': ' + manage, '', 'DanteKnows').join('\n');
    return { subject, html, text, manage, key: 'dk-dig-' + sub.id + '-' + slotKey };
  }

  // Dante's letter on the week ahead (Monday). `w` is daily-summary.js's weekLetter(): { week, en/it: { intro, days[7], also }, refs }.
  const SIGN = '<p style="margin:0 0 18px;font-family:Georgia,serif;font-size:18px;color:#ffffff">– Dante</p>';
  function weekMail(sub, w, secret) {
    const lang = sub.lang, E = (en, it) => (lang === 'it' ? it : en), L = w[lang] || w.en, manage = manageUrl(secret, sub), LOCALE = lang === 'it' ? 'it-IT' : 'en-GB';
    const byId = new Map(allListings().map((it) => [it.id, it]));
    const link = (s) => esc(s).replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, text, k) => {
      const it = byId.get(w.refs && w.refs[k]);
      return it ? '<a href="' + esc(site + homeQ('e=' + encodeURIComponent(it.slug || it.id) + (lang === 'it' ? '&lang=it' : ''))) + '" style="color:#ffffff;text-decoration:underline;text-decoration-color:#e8322f;text-underline-offset:3px">' + text + '</a>' : text;
    });
    const plain = (s) => String(s || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    const dayMs = (i) => Date.parse(w.week + 'T12:00:00Z') + i * 864e5;
    const dayName = (i) => { const t = new Date(dayMs(i)).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', timeZone: 'UTC' }); return t.charAt(0).toUpperCase() + t.slice(1); };
    const dm = (i, month) => new Date(dayMs(i)).toLocaleDateString(LOCALE, { day: 'numeric', ...(month ? { month: 'long' } : {}), timeZone: 'UTC' });
    const sameMonth = new Date(dayMs(0)).getUTCMonth() === new Date(dayMs(6)).getUTCMonth();
    const span = sameMonth ? dm(0) + '–' + dm(6, true) : dm(0, true) + ' – ' + dm(6, true);
    const subject = E('Your week in ' + CEN + ', ', 'La tua settimana a ' + CIT + ', ') + span;
    const rows = L.days.map((t, i) => t ? '<tr><td style="padding:14px 0;border-top:1px solid #2e2e2e"><div style="font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#ff6b5e;font-weight:600;margin-bottom:4px">' + esc(dayName(i)) + '</div><div style="color:#d6d6d6;font-size:16px;line-height:1.5">' + link(t) + '</div></td></tr>' : '').join('');
    const inner = p(link(L.intro))
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">' + rows + '</table>'
      + (L.also ? '<p style="margin:4px 0 18px;padding-top:14px;border-top:1px solid #2e2e2e;color:#a6a6a6;font-size:15px;line-height:1.5">' + link(L.also) + '</p>' : '<div style="height:16px"></div>')
      + SIGN + btn(site + homeQ(lang === 'it' ? 'lang=it' : ''), E('See the whole week on DanteKnows', 'Vedi tutta la settimana su DanteKnows'), true);
    const foot = esc(E('You get this because you asked me for weekly updates. I write it on Mondays from the week’s listings, so check times before you go.', 'Ricevi questa email perché mi hai chiesto gli aggiornamenti settimanali. La scrivo il lunedì a partire dagli eventi della settimana: controlla gli orari prima di andare.'))
      + '<br><a href="' + esc(manage) + '" style="color:#ffffff">' + E('Stop the Monday letter', 'Niente più lettera del lunedì') + '</a> · <a href="' + esc(manage) + '" style="color:#ffffff">' + E('Unsubscribe', 'Annulla l’iscrizione') + '</a>';
    const kicker = E('Week of ', 'Settimana del ') + dm(0, true);
    const html = shell(lang, subject, kicker, E('Here’s your week in ' + CEN + '', 'Ecco la tua settimana a ' + CIT + ''), inner, foot, false, plain(L.intro));
    const text = [E('Here’s your week in ' + CEN + '', 'Ecco la tua settimana a ' + CIT + ''), '', plain(L.intro), ''].concat(L.days.map((t, i) => t ? dayName(i).toUpperCase() + '\n' + plain(t) + '\n' : '').filter(Boolean), L.also ? [plain(L.also), ''] : [], [site, '', '– Dante', '', E('Stop the Monday letter or unsubscribe', 'Niente più lettera o annulla') + ': ' + manage]).join('\n');
    return { subject, html, text, manage, key: 'dk-week-' + sub.id + '-' + w.week };
  }

  async function resend(payload, key) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
      body: JSON.stringify(payload)
    });
    if (r.ok) return;
    let why = ''; try { const j = await r.json(); why = j && (j.message || j.name) || ''; } catch {}
    const e = new Error('Resend HTTP ' + r.status + (why ? ': ' + String(why).slice(0, 200) : '')); e.status = r.status; throw e;
  }

  // ---------- schedule ----------
  // The most recent send time (08:00 Florence; Thursdays for weekly) at or before `now`, and its key.
  function slotOf(sub, now) {
    let d = romeDate(now);
    for (let i = 0; i < 8; i++, d = addDays(d, -1)) {
      const at = romeToUtc(d, SEND_HOUR);
      if (at > now) continue;
      if (sub.freq === 'week' && new Date(d + 'T12:00:00Z').getUTCDay() !== WEEKDAY) continue;
      return { key: d, at };
    }
    return { key: '', at: 0 };
  }
  function nextSlot(sub, now) {
    let d = romeDate(now);
    for (let i = 0; i < 9; i++, d = addDays(d, 1)) {
      const at = romeToUtc(d, SEND_HOUR);
      if (at <= now) continue;
      if (sub.freq === 'week' && new Date(d + 'T12:00:00Z').getUTCDay() !== WEEKDAY) continue;
      return at;
    }
    return now;
  }

  // The most recent Monday 08:00 (Florence) at or before `now`, and its key: when the weekly letter goes.
  function letterSlot(now) {
    let d = romeDate(now);
    for (let i = 0; i < 8; i++, d = addDays(d, -1)) {
      const at = romeToUtc(d, SEND_HOUR);
      if (at > now || new Date(d + 'T12:00:00Z').getUTCDay() !== LETTER_DAY) continue;
      return { key: d, at };
    }
    return { key: '', at: 0 };
  }

  let busy = false;
  async function tick() {
    if (busy) return; busy = true;
    try {
      const now = Date.now(), { keys, list } = recordSeen(), d = read();
      // Unconfirmed sign-ups go after a week.
      const stale = new Date(now - PENDING_DAYS * 864e5).toISOString(), before = d.subs.length;
      d.subs = d.subs.filter((s) => s.status === 'active' || (s.renewed || s.created) > stale);
      if (d.subs.length !== before) writeJson(FILE, d);
      if (!apiKey) return;
      for (const s of d.subs.filter((x) => x.status === 'pending' && !x.mailed).slice(0, 20)) await mailConfirm(s.id);   // signed up while email was off
      const due = d.subs.filter((s) => s.status === 'active' && !(s.pausedUntil && Date.parse(s.pausedUntil) > now) && slotOf(s, now).key && slotOf(s, now).key !== s.lastSlot).slice(0, 50);
      for (const s0 of due) {
        const slot = slotOf(s0, now);
        const cur = read(), s = cur.subs.find((y) => y.id === s0.id); if (!s) continue;
        if (now - slot.at > LATE_HOURS * 36e5) { s.lastSlot = slot.key; writeJson(FILE, cur); continue; }   // server was down: skip this one; its listings come in the next
        const groups = newFor(s, keys, list);
        if (!groups.length) { s.lastSlot = slot.key; s.since = new Date(now).toISOString(); writeJson(FILE, cur); continue; }   // nothing new: no email
        const m = digest(s, groups, cur.secret, slot.key);
        try {
          await resend({ from, to: [s.email], subject: m.subject, html: m.html, text: m.text, headers: { 'List-Unsubscribe': '<' + m.manage + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }, m.key);
          const after = read(), x = after.subs.find((y) => y.id === s.id);
          if (x) { x.lastSlot = slot.key; x.since = new Date(now).toISOString(); x.lastDigest = new Date().toISOString(); }
          after.stats.digests += 1; lastSent = new Date().toISOString(); writeJson(FILE, after);
        } catch (e) {
          lastError = String(e.message || e).slice(0, 240); log.warn('Updates digest ' + s.id + ' not sent: ' + lastError);
          if (e.status === 400 || e.status === 422) { const after = read(); after.subs = after.subs.filter((y) => y.id !== s.id); writeJson(FILE, after); }   // a bad address
          // otherwise lastSlot stays, so the next check (10 minutes) tries again; the Idempotency-Key stops a double send
        }
      }
      await sendLetters(now);
    } catch (e) { log.warn('Updates check failed: ' + (e && e.message)); } finally { busy = false; }
  }
  // Monday's letter to each weekly subscriber who hasn't turned it off. Waits (without marking anyone) until the letter is written;
  // after LATE_HOURS that week's letter is skipped.
  async function sendLetters(now) {
    const slot = letterSlot(now); if (!slot.key) return;
    const w = letter(), late = now - slot.at > LATE_HOURS * 36e5;
    const due = read().subs.filter((s) => s.status === 'active' && s.freq === 'week' && s.letter !== false && !(s.pausedUntil && Date.parse(s.pausedUntil) > now) && s.lastLetter !== slot.key).slice(0, 50);
    for (const s0 of due) {
      const cur = read(), s = cur.subs.find((y) => y.id === s0.id); if (!s) continue;
      if (late || (s.confirmed && s.confirmed > new Date(slot.at).toISOString())) { s.lastLetter = slot.key; writeJson(FILE, cur); continue; }
      if (!w || w.week !== slot.key) return;   // not written yet: try again at the next check
      const m = weekMail(s, w, cur.secret);
      try {
        await resend({ from, to: [s.email], subject: m.subject, html: m.html, text: m.text, headers: { 'List-Unsubscribe': '<' + m.manage + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }, m.key);
        const after = read(), x = after.subs.find((y) => y.id === s.id);
        if (x) x.lastLetter = slot.key;
        after.stats.letters = (after.stats.letters || 0) + 1; lastSent = new Date().toISOString(); writeJson(FILE, after);
      } catch (e) {
        lastError = 'letter: ' + String(e.message || e).slice(0, 230); log.warn('Weekly letter ' + s.id + ' not sent: ' + lastError);
        if (e.status === 400 || e.status === 422) { const after = read(); after.subs = after.subs.filter((y) => y.id !== s.id); writeJson(FILE, after); }
      }
    }
  }

  function start() { setTimeout(tick, 20000); setInterval(tick, CHECK_MS).unref(); }

  function status() {
    const d = read(), s = readJson(SEEN, {});
    return { on: !!apiKey, active: d.subs.filter((x) => x.status === 'active').length, pending: d.subs.filter((x) => x.status === 'pending').length, weekly: d.subs.filter((x) => x.status === 'active' && x.freq === 'week').length, tracked: Object.keys(s.keys || {}).length, ...d.stats, lastError, lastSent };
  }

  // ---------- admin: the Subscribers tab ----------
  // The list, for the signed-in admin only (admin.js checks that). Unsubscribed people are deleted, so only their count is kept.
  function adminList() {
    const d = read(), now = Date.now();
    return {
      subs: d.subs.map((s) => ({ id: s.id, email: s.email, lang: s.lang, cats: s.cats || [], freq: s.freq,
        status: s.status === 'pending' ? 'pending' : s.pausedUntil && Date.parse(s.pausedUntil) > now ? 'paused' : 'confirmed',
        created: s.created || '', confirmed: s.confirmed || '', pausedUntil: s.pausedUntil || '', lastDigest: s.lastDigest || '', lastSlot: s.lastSlot || '',
        confirmSent: (s.confirmSent || []).length, lastConfirmSent: (s.confirmSent || []).slice(-1)[0] || '' })),
      stats: d.stats, on: !!apiKey, pendingDays: PENDING_DAYS
    };
  }
  function adminRemove(id) {
    const d = read(), n = d.subs.length;
    d.subs = d.subs.filter((s) => s.id !== id);
    if (d.subs.length === n) return false;
    d.stats.removed = (d.stats.removed || 0) + 1; writeJson(FILE, d);
    return true;
  }
  // Sends the confirm email again to someone who hasn't confirmed yet (same daily limit as the sign-up form).
  async function adminResend(id) {
    const d = read(), s = d.subs.find((y) => y.id === id), now = Date.now();
    if (!s) return { error: 'Not found. They may have unsubscribed.' };
    if (s.status !== 'pending') return { error: 'Already confirmed.' };
    if (!apiKey) return { error: 'Emails are off (RESEND_API_KEY is not set).' };
    const day = new Date(now - 864e5).toISOString();
    if ((s.confirmSent || []).filter((t) => t > day).length >= CONFIRMS_PER_DAY) return { error: 'Already sent ' + CONFIRMS_PER_DAY + ' times in the last 24 hours. Try again tomorrow.' };
    s.confirmSent = (s.confirmSent || []).filter((t) => t > day).concat(new Date(now).toISOString());
    s.renewed = new Date(now).toISOString();   // the link works for another PENDING_DAYS days
    writeJson(FILE, d);
    try { await mailConfirm(id, true); } catch (e) { return { error: 'Not sent: ' + String(e.message || e).slice(0, 200) }; }
    return { ok: true };
  }

  return { subscribe, page, tick, start, status, recordSeen, newFor, digest, weekMail, adminList, adminRemove, adminResend, _read: read, slotOf, letterSlot };
}

module.exports = { create, catOf, keyOf, CATS };
