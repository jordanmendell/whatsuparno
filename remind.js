// "Remind me": a visitor leaves an email and a lead time for one listing, and gets one email when that time comes.
// - POST /api/remind                 { id, date, lead, email, lang, website (honeypot), elapsed }  -> stores a reminder
// - GET  /reminders?t=<token>        page with one button that cancels every waiting reminder for that address
// - POST /reminders?t=<token>        the cancel itself (also the one-click List-Unsubscribe target)
// Emails go through Resend's REST API (RESEND_API_KEY, EMAIL_FROM; optional EMAIL_TO gets a note when a send keeps failing).
// Without RESEND_API_KEY reminders are still stored and wait; the admin page says email is off.
// Data: florence-reminders.json (backed up to Spaces with the other files):
//   { secret, reminders: [{ id, email, lang, listing, date, from, lead, fireAt, start, snap, created, tries, nextTry }], stats: { sent, cancelled, missed, failed } }
// A reminder is deleted (email and all) as soon as its email is sent; only the counts are kept.
// Sends are idempotent: Resend's Idempotency-Key is the reminder id, so a restart in the middle of a send never emails twice.
const crypto = require('crypto');
const path = require('path');

const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/;
const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const LEADS = ['1h', '3h', 'morning', '1d', 'eve', '1w'];
const PER_EMAIL = 20, PER_EMAIL_HOUR = 5, MAX_PENDING = 5000, PER_IP_HOUR = 10, MAX_TRIES = 6;
const CHECK_MS = 60e3;

// ---------- Florence time ----------
// Offset of Europe/Rome from UTC (ms) at a given instant.
function romeOffset(ms) {
  const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Rome', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
// Florence wall-clock date + time -> UTC ms.
function romeToUtc(date, time) {
  const [y, m, d] = date.split('-').map(Number), [hh, mm] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - romeOffset(guess);
  t = guess - romeOffset(t);   // settle across a DST change
  return t;
}
const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const romeToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());

// When a lead time fires, for a start on `date` at `from` (or no time). Same rules as the form in public/suggest.js.
function fireTime(date, from, lead) {
  if (from) {
    const start = romeToUtc(date, from);
    if (lead === '1h') return start - 36e5;
    if (lead === '3h') return start - 3 * 36e5;
    if (lead === 'morning') return from >= '10:00' ? romeToUtc(date, '08:00') : null;
    if (lead === '1d') return romeToUtc(addDays(date, -1), from);
    if (lead === '1w') return romeToUtc(addDays(date, -7), from);
    return null;
  }
  if (lead === 'morning') return romeToUtc(date, '08:00');
  if (lead === 'eve') return romeToUtc(addDays(date, -1), '18:00');
  if (lead === '1w') return romeToUtc(addDays(date, -7), '08:00');
  return null;
}

// The listing schedules, as the page reads them (see schedMatches in public/florence.html).
function schedMatches(s, key) {
  const d = new Date(key + 'T00:00:00Z'), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, dom = d.getUTCDate(), dow = d.getUTCDay();
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (Array.isArray(s.months) && !s.months.includes(m)) return false;
  if (Array.isArray(s.exceptMonths) && s.exceptMonths.includes(m)) return false;
  if (Array.isArray(s.exceptDates) && s.exceptDates.includes(key.slice(5))) return false;
  if (Array.isArray(s.season)) { const md = key.slice(5), [a, b] = s.season; if (a <= b ? md < a || md > b : md < a && md > b) return false; }
  if (Array.isArray(s.exceptNth) && s.exceptNth.some(([wd, n]) => wd === dow && (n > 0 ? Math.ceil(dom / 7) === n : dom + 7 > daysIn))) return false;
  if (Array.isArray(s.dates)) return s.dates.includes(key);
  if (Array.isArray(s.range) && (key < s.range[0] || key > s.range[1])) return false;
  if (Array.isArray(s.days) && !s.days.includes(dow)) return false;
  if (s.nth) { if (s.nth > 0 ? Math.ceil(dom / 7) !== s.nth : dom + 7 <= daysIn) return false; }
  return Array.isArray(s.dates) || Array.isArray(s.range) || Array.isArray(s.days) || !!s.nth;
}

const loc = (v, lang) => (v && typeof v === 'object' ? v[lang] || v.en || Object.values(v)[0] || '' : v || '');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function create({ dataDir, readJson, writeJson, send, findListing, env = process.env, log = console }) {
  const FILE = path.join(dataDir, 'florence-reminders.json');
  const clean = (v) => String(v || '').replace(/^[\s"']+|[\s"']+$/g, '');
  const apiKey = clean(env.RESEND_API_KEY), from = clean(env.EMAIL_FROM) || 'DanteKnows <hello@danteknows.com>', adminTo = clean(env.EMAIL_TO);
  const site = (clean(env.SITE_URL) || 'https://danteknows.com').replace(/\/+$/, '');
  let lastError = '', lastSent = '';

  function read() {
    const d = readJson(FILE, {});
    const out = { secret: typeof d.secret === 'string' && d.secret.length >= 32 ? d.secret : '', reminders: Array.isArray(d.reminders) ? d.reminders : [], stats: { sent: 0, cancelled: 0, missed: 0, failed: 0, ...(d.stats || {}) } };
    if (!out.secret) { out.secret = crypto.randomBytes(32).toString('hex'); writeJson(FILE, out); }
    return out;
  }
  // One token per address (not per reminder), so the link in any email cancels everything still waiting for that address.
  const tokenFor = (secret, email) => crypto.createHmac('sha256', secret).update('dk-remind|' + email).digest('base64url').slice(0, 32);
  const cancelUrl = (secret, email, lang) => site + '/reminders?t=' + tokenFor(secret, email) + (lang === 'it' ? '&lang=it' : '');
  // And one per reminder, for the "Cancel this reminder" button in the confirmation email.
  const oneToken = (secret, id) => crypto.createHmac('sha256', secret).update('dk-remind-one|' + id).digest('base64url').slice(0, 32);
  const cancelOneUrl = (secret, r) => site + '/reminders?r=' + encodeURIComponent(r.id) + '&t=' + oneToken(secret, r.id) + (r.lang === 'it' ? '&lang=it' : '');

  // ---------- public: add a reminder ----------
  const posts = new Map();
  setInterval(() => { const n = Date.now(); for (const [k, v] of posts) if (!v.some((x) => x > n - 3600e3)) posts.delete(k); }, 600e3).unref();
  const ipOf = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);

  async function add(req, res, body) {
    const ip = ipOf(req), now = Date.now();
    const recent = (posts.get(ip) || []).filter((x) => x > now - 3600e3);
    if (recent.length >= PER_IP_HOUR) return send(req, res, 429, { error: 'Too many reminders from here in the last hour. Please try again later.' });
    const x = await body(req, 4096);
    const lang = x.lang === 'it' ? 'it' : 'en';
    const E = (en, itx) => (lang === 'it' ? itx : en);
    const ok = { ok: true };
    if (str(x.website, 200)) return send(req, res, 200, ok);   // honeypot: pretend it worked
    if (!(Number(x.elapsed) >= 2000)) return send(req, res, 400, { error: E('That was quick. Please check the form and send it again.', 'Troppo veloce. Controlla il modulo e invialo di nuovo.') });
    const email = str(x.email, 200).toLowerCase();
    if (!EMAIL.test(email) || email.length > 120) return send(req, res, 400, { error: E('Please check your email address.', 'Controlla il tuo indirizzo email.') });
    const id = str(x.id, 220), date = str(x.date, 10), lead = str(x.lead, 10);
    if (!DATE.test(date) || !LEADS.includes(lead)) return send(req, res, 400, { error: E('Please pick a day and when to remind you.', 'Scegli un giorno e quando ricevere il promemoria.') });
    const item = findListing(id);
    if (!item) return send(req, res, 404, { error: E('That listing is gone.', 'Questa scheda non esiste più.') });
    const today = romeToday();
    if (date < today || date > addDays(today, 400)) return send(req, res, 400, { error: E('Please pick a day that is coming up.', 'Scegli un giorno in arrivo.') });
    const sc = (item.schedules || []).find((s) => s && schedMatches(s, date));
    if (!sc) return send(req, res, 400, { error: E('It is not on that day. Please pick another.', 'Quel giorno non c\u2019è. Scegline un altro.') });
    const start = sc.from && TIME.test(sc.from) ? sc.from : '';
    const fire = fireTime(date, start, lead);
    if (fire == null || fire < now + 60e3) return send(req, res, 400, { error: E('That time has already passed. Please pick a later reminder.', 'Quell\u2019orario è già passato. Scegli un altro promemoria.') });

    const d = read();
    const pending = d.reminders;
    if (pending.length >= MAX_PENDING) return send(req, res, 503, { error: E('Reminders are full right now. Please try again in a few days.', 'Al momento i promemoria sono al completo. Riprova tra qualche giorno.') });
    if (pending.some((r) => r.email === email && r.listing === id && r.date === date && r.lead === lead)) return send(req, res, 200, { ...ok, fireAt: new Date(fire).toISOString() });   // the same one twice
    // Each new reminder sends a confirmation to the typed address, so one address gets at most PER_EMAIL_HOUR of them an hour.
    if (pending.filter((r) => r.email === email && Date.parse(r.created) > now - 3600e3).length >= PER_EMAIL_HOUR) return send(req, res, 429, { error: E('That address has had several reminders set in the last hour. Please try again later.', 'Per questo indirizzo sono stati impostati diversi promemoria nell\u2019ultima ora. Riprova più tardi.') });
    if (pending.filter((r) => r.email === email).length >= PER_EMAIL) return send(req, res, 429, { error: E('That address already has a lot of reminders waiting.', 'Questo indirizzo ha già molti promemoria in attesa.') });
    const r = {
      id: 'r' + now.toString(36) + crypto.randomBytes(4).toString('hex'), email, lang, listing: id, date, from: start, lead,
      fireAt: new Date(fire).toISOString(), start: new Date(start ? romeToUtc(date, start) : romeToUtc(addDays(date, 1), '00:00')).toISOString(),
      snap: snapOf(item, sc), created: new Date(now).toISOString(), tries: 0
    };
    pending.push(r);
    pending.sort((a, b) => a.fireAt.localeCompare(b.fireAt));
    writeJson(FILE, d);
    recent.push(now); posts.set(ip, recent);
    confirm(r.id);   // in the background; the visitor doesn't wait for the email provider
    return send(req, res, 200, { ...ok, fireAt: r.fireAt, confirm: !!apiKey });
  }

  // What the email needs, kept with the reminder in case the listing has gone from the feed by then.
  function snapOf(item, sc) {
    const where = (sc && sc.where) || item.where || '';
    return { title: item.title || '', where, q: (sc && sc.q) || item.q || where, link: item.link || '', to: (sc && sc.to) || '', text: item.text || '', until: sc && Array.isArray(sc.range) ? sc.range[1] : '' };
  }

  // ---------- cancel page ----------
  async function cancelPage(req, res, url) {
    const d = read(), t = String(url.searchParams.get('t') || '').slice(0, 64);
    const lang = url.searchParams.get('lang') === 'it' ? 'it' : 'en', E = (en, it) => (lang === 'it' ? it : en);
    const rid = String(url.searchParams.get('r') || '').slice(0, 40);
    let msg, button = '';
    if (rid) {   // one reminder, from the confirmation email
      const good = t.length === 32 && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(oneToken(d.secret, rid)));
      const r = good ? d.reminders.find((x) => x.id === rid) : null;
      const rest = r ? d.reminders.filter((x) => x !== r && x.email === r.email).length : 0;
      if (req.method === 'POST') {
        if (r) { d.reminders = d.reminders.filter((x) => x !== r); d.stats.cancelled += 1; writeJson(FILE, d); }
        msg = r ? E('Done. That reminder is cancelled' + (rest ? '.' : ' and your address is deleted from our list.'), 'Fatto. Il promemoria è annullato' + (rest ? '.' : ' e il tuo indirizzo è stato cancellato.')) : E('This reminder has already been sent or cancelled.', 'Questo promemoria è già stato inviato o annullato.');
        if (/List-Unsubscribe=One-Click/i.test(await rawBody(req))) return send(req, res, 200, { ok: true });
      } else if (r) {
        msg = '<p>' + esc(loc(r.snap.title, lang)) + ' <small>' + esc(dateText(r.date, r.from, lang)) + '</small></p>';
        button = '<form method="post"><button type="submit">' + E('Cancel this reminder', 'Annulla questo promemoria') + '</button></form>'
          + (rest ? '<p><a href="' + esc(cancelUrl(d.secret, r.email, lang)) + '">' + E('See all ' + (rest + 1) + ' reminders for this address', 'Vedi tutti i ' + (rest + 1) + ' promemoria per questo indirizzo') + '</a></p>' : '');
      } else msg = E('This reminder has already been sent or cancelled.', 'Questo promemoria è già stato inviato o annullato.');
      return page(res, lang, msg, button);
    }
    const mine = t.length === 32 ? d.reminders.filter((r) => tokenFor(d.secret, r.email) === t) : [];
    if (req.method === 'POST') {
      if (mine.length) { d.reminders = d.reminders.filter((r) => !mine.includes(r)); d.stats.cancelled += mine.length; writeJson(FILE, d); }
      msg = mine.length ? E('Done. Your reminders are cancelled and your address is deleted from our list.', 'Fatto. I tuoi promemoria sono annullati e il tuo indirizzo è stato cancellato.') : E('There is nothing waiting for this address, so there is nothing more to cancel.', 'Non c\u2019è niente in attesa per questo indirizzo: non c\u2019è altro da annullare.');
      // One-click unsubscribe from a mail app (RFC 8058) gets a short answer.
      if (/List-Unsubscribe=One-Click/i.test(await rawBody(req))) return send(req, res, 200, { ok: true });
    } else if (mine.length) {
      msg = E(mine.length === 1 ? 'You have 1 reminder waiting:' : 'You have ' + mine.length + ' reminders waiting:', mine.length === 1 ? 'Hai 1 promemoria in attesa:' : 'Hai ' + mine.length + ' promemoria in attesa:');
      msg += '<ul>' + mine.slice(0, 20).map((r) => '<li>' + esc(loc(r.snap.title, lang)) + ' <small>' + esc(dateText(r.date, r.from, lang)) + '</small></li>').join('') + '</ul>';
      button = '<form method="post"><button type="submit">' + E('Cancel them all', 'Annullali tutti') + '</button></form>';
    } else msg = E('There are no reminders waiting for this address. Once a reminder is sent, we delete your address.', 'Non ci sono promemoria in attesa per questo indirizzo. Dopo l\u2019invio di un promemoria cancelliamo il tuo indirizzo.');
    return page(res, lang, msg, button);
  }
  function page(res, lang, msg, button) {
    const E = (en, it) => (lang === 'it' ? it : en);
    const html = '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' + E('Your reminders', 'I tuoi promemoria') + ' \u00b7 DanteKnows</title>'
      + '<style>body{margin:0;background:#121212;color:#fff;font:17px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}main{max-width:520px;margin:0 auto;padding:28px 18px}a{color:#fff}img{display:block;margin-bottom:10px}h1{font-family:Georgia,serif;font-weight:400;margin:0 0 14px}small{color:#a6a6a6}ul{padding-left:20px}li{margin:6px 0}button{width:100%;padding:14px;border:0;border-radius:12px;background:#e8322f;color:#fff;font:inherit;font-weight:700;cursor:pointer;margin-top:8px}p.f{color:#a6a6a6;font-size:14px;margin-top:24px}</style></head>'
      + '<body><main><a href="/"><img src="/logo-dante-128.png" width="56" height="56" alt="DanteKnows"></a><h1>' + E('Your reminders', 'I tuoi promemoria') + '</h1><div>' + msg + '</div>' + button
      + '<p class="f"><a href="/' + (lang === 'it' ? '?lang=it' : '') + '">DanteKnows</a></p></main></body></html>';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
    res.end(html);
  }
  async function rawBody(req) { const c = []; let n = 0; for await (const b of req) { n += b.length; if (n > 2048) break; c.push(b); } return Buffer.concat(c).toString('utf8'); }

  // ---------- the email ----------
  function dateText(date, time, lang) {
    const d = new Date(date + 'T12:00:00Z').toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    return time ? d + (lang === 'it' ? ', ore ' + time : ', ' + hm12(time)) : d;
  }
  const hm12 = (s) => { const [h, m] = s.split(':').map(Number); return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm'); };
  const LEAD_TEXT = {
    en: { '1h': 'It starts in about an hour.', '3h': 'It starts in about three hours.', morning: 'It is on today.', '1d': 'It is on tomorrow.', eve: 'It is on tomorrow.', '1w': 'It is one week away.' },
    it: { '1h': 'Inizia tra circa un\u2019ora.', '3h': 'Inizia tra circa tre ore.', morning: 'È oggi.', '1d': 'È domani.', eve: 'È domani.', '1w': 'Manca una settimana.' }
  };

  // kind 'reminder' (at the chosen time) or 'confirm' (right after it is set).
  function buildEmail(r, secret, kind) {
    const conf = kind === 'confirm';
    const lang = r.lang === 'it' ? 'it' : 'en', E = (en, it) => (lang === 'it' ? it : en), s = r.snap || {};
    const title = loc(s.title, lang) || 'DanteKnows';
    const when = dateText(r.date, r.from, lang) + (r.from && s.to ? '\u2013' + (lang === 'it' ? s.to : hm12(s.to)) : '');
    const page = site + '/?e=' + encodeURIComponent(r.listing) + (lang === 'it' ? '&lang=it' : '');
    const dir = s.q ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(s.q) : '';
    const cancel = cancelUrl(secret, r.email, lang);
    const lead = LEAD_TEXT[lang][r.lead] || '';
    const fire = Date.parse(r.fireAt), fl = new Date(fire + romeOffset(fire)).toISOString();
    const fireText = dateText(fl.slice(0, 10), fl.slice(11, 16), lang);
    const one = conf ? cancelOneUrl(secret, r) : '';
    const intro = conf
      ? E('Your reminder is set. We will email you on ' + fireText + '. Changed your mind? Cancel it with the button below.', 'Il tuo promemoria è impostato. Ti scriviamo ' + fireText + '. Hai cambiato idea? Annullalo con il pulsante qui sotto.')
      : E('You asked us to remind you about this.', 'Ci hai chiesto di ricordartelo.') + ' ' + lead;
    const hours = loc(s.text, lang);
    const subject = conf ? E('Reminder set: ', 'Promemoria impostato: ') + title : (r.lead === '1h' || r.lead === '3h' || r.lead === 'morning' ? E('Today: ', 'Oggi: ') : r.lead === '1d' || r.lead === 'eve' ? E('Tomorrow: ', 'Domani: ') : E('Coming up: ', 'In arrivo: ')) + title;
    const row = (label, value) => '<tr><td style="padding:6px 0;width:72px;vertical-align:top;color:#a6a6a6;font-size:14px">' + esc(label) + '</td><td style="padding:6px 0;color:#ffffff;font-size:16px;line-height:1.4">' + value + '</td></tr>';
    const btn = (href, text, solid) => '<a href="' + esc(href) + '" style="display:block;margin:0 0 10px;padding:14px 18px;border-radius:12px;text-align:center;text-decoration:none;font-size:16px;font-weight:700;' + (solid ? 'background:#e8322f;color:#ffffff' : 'border:1px solid #3a3a3a;color:#ffffff') + '">' + esc(text) + '</a>';
    const html = '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>' + esc(subject) + '</title></head>'
      + '<body style="margin:0;padding:0;background:#121212">'
      + '<div style="display:none;max-height:0;overflow:hidden">' + esc(when + (s.where ? ' \u00b7 ' + s.where : '')) + '</div>'
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#121212"><tr><td align="center" style="padding:24px 12px">'
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#ffffff">'
      + '<tr><td style="padding:0 4px 18px"><a href="' + esc(site + (lang === 'it' ? '/?lang=it' : '/')) + '" style="text-decoration:none;color:#ffffff"><img src="' + esc(site) + '/logo-dante-128.png" width="48" height="48" alt="" style="vertical-align:middle;border:0"> <span style="font-family:Georgia,\'Times New Roman\',serif;font-size:24px;vertical-align:middle;color:#ffffff">DanteKnows</span></a></td></tr>'
      + '<tr><td style="background:#1c1c1c;border:1px solid #2e2e2e;border-top:3px solid #e8322f;border-radius:16px;padding:22px 20px">'
      + '<p style="margin:0 0 6px;color:#ff6b5e;font-size:13px;letter-spacing:.06em;text-transform:uppercase">' + (conf ? E('Reminder set', 'Promemoria impostato') : E('Your reminder', 'Il tuo promemoria')) + '</p>'
      + '<h1 style="margin:0 0 12px;font-family:Georgia,\'Times New Roman\',serif;font-weight:400;font-size:26px;line-height:1.2;color:#ffffff">' + esc(title) + '</h1>'
      + '<p style="margin:0 0 16px;color:#d6d6d6;font-size:16px;line-height:1.5">' + esc(intro) + '</p>'
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 18px;border-top:1px solid #2e2e2e">'
      + row(E('When', 'Quando'), esc(when) + (hours && !r.from ? '<br><span style="color:#a6a6a6;font-size:14px">' + esc(hours) + '</span>' : ''))
      + (s.where ? row(E('Where', 'Dove'), esc(s.where)) : '')
      + '</table>'
      + btn(page, E('See it on DanteKnows', 'Vedi su DanteKnows'), true)
      + (conf ? btn(one, E('Cancel this reminder', 'Annulla questo promemoria'), false)
        : (dir ? btn(dir, E('Directions', 'Indicazioni'), false) : '')
        + (s.link ? btn(s.link, E('Official website', 'Sito ufficiale'), false) : '')
        + '<p style="margin:12px 0 0;color:#a6a6a6;font-size:13px;line-height:1.45">' + E('Times can change. Check the official website before you go.', 'Gli orari possono cambiare. Controlla il sito ufficiale prima di andare.') + '</p>')
      + '</td></tr>'
      + '<tr><td style="padding:18px 6px 0;color:#a6a6a6;font-size:13px;line-height:1.5">'
      + (conf
        ? E('You get this email because someone (we hope you) asked DanteKnows for a reminder at this address. If it wasn\u2019t you, cancel it and we will delete your address. We use it only for this reminder and delete it once it is sent.', 'Ricevi questa email perché qualcuno (speriamo tu) ha chiesto a DanteKnows un promemoria a questo indirizzo. Se non sei stato tu, annullalo e cancelleremo il tuo indirizzo. Lo usiamo solo per questo promemoria e lo cancelliamo dopo l\u2019invio.')
          + ' <a href="' + esc(cancel) + '" style="color:#ffffff">' + E('Cancel all reminders to this address', 'Annulla tutti i promemoria a questo indirizzo') + '</a>.'
        : E('You get this email because someone (we hope you) asked DanteKnows for a reminder at this address. We used your address only for this and have now deleted it, unless you have other reminders waiting.', 'Ricevi questa email perché qualcuno (speriamo tu) ha chiesto a DanteKnows un promemoria a questo indirizzo. Lo abbiamo usato solo per questo e ora lo abbiamo cancellato, a meno che tu non abbia altri promemoria in attesa.')
          + ' <a href="' + esc(cancel) + '" style="color:#ffffff">' + E('Cancel any other reminders', 'Annulla gli altri promemoria') + '</a>.')
      + '<br><br><span style="font-family:Georgia,serif;color:#ffffff">DanteKnows</span> \u00b7 ' + E('Florence, finally in one place.', 'Firenze, finalmente in un unico posto.')
      + '</td></tr></table></td></tr></table></body></html>';
    const text = [(conf ? E('Reminder set', 'Promemoria impostato') : E('Your reminder', 'Il tuo promemoria')) + ': ' + title, '', intro, '', E('When', 'Quando') + ': ' + when, s.where ? E('Where', 'Dove') + ': ' + s.where : '', '', E('Details', 'Dettagli') + ': ' + page,
      conf ? E('Cancel this reminder', 'Annulla questo promemoria') + ': ' + one : '', !conf && dir ? E('Directions', 'Indicazioni') + ': ' + dir : '', !conf && s.link ? E('Official website', 'Sito ufficiale') + ': ' + s.link : '', '', (conf ? E('Cancel all reminders to this address', 'Annulla tutti i promemoria a questo indirizzo') : E('Cancel any other reminders', 'Annulla gli altri promemoria')) + ': ' + cancel, '', 'DanteKnows \u00b7 ' + E('Florence, finally in one place.', 'Firenze, finalmente in un unico posto.')].filter((l, i, a) => l || a[i - 1]).join('\n');
    return { subject, html, text, cancel };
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

  // ---------- confirmation ----------
  // One email right after a reminder is set: what, when it will arrive, and a button to cancel it. Sent once per reminder
  // (Idempotency-Key dk-confirm-<id>, and r.confirmed once it went). Off without RESEND_API_KEY.
  async function confirm(id) {
    if (!apiKey) return;
    try {
      const d = read(), r = d.reminders.find((x) => x.id === id);
      if (!r || r.confirmed) return;
      const m = buildEmail(r, d.secret, 'confirm');
      await resend({ from, to: [r.email], subject: m.subject, html: m.html, text: m.text, headers: { 'List-Unsubscribe': '<' + m.cancel + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }, 'dk-confirm-' + r.id);
      const cur = read(), x = cur.reminders.find((y) => y.id === id);
      if (x) { x.confirmed = new Date().toISOString(); writeJson(FILE, cur); }
    } catch (e) { lastError = 'confirmation: ' + String(e.message || e).slice(0, 220); log.warn('Reminder confirmation ' + id + ' not sent: ' + lastError); }
  }

  // ---------- scheduler ----------
  let busy = false;
  async function tick() {
    if (busy) return; busy = true;
    try {
      const now = Date.now(), d = read();
      let changed = false;
      // Missed: the server was down (or email off) until after the thing started. Drop them, so nobody gets a late reminder.
      const missed = d.reminders.filter((r) => Date.parse(r.start) <= now);
      if (missed.length) { d.reminders = d.reminders.filter((r) => !missed.includes(r)); d.stats.missed += missed.length; changed = true; }
      if (changed) writeJson(FILE, d);
      if (!apiKey) return;
      const due = d.reminders.filter((r) => Date.parse(r.fireAt) <= now && !(r.nextTry && Date.parse(r.nextTry) > now)).slice(0, 20);
      for (const r of due) {
        const fresh = findListing(r.listing);
        if (fresh) { const sc = (fresh.schedules || []).find((s) => s && schedMatches(s, r.date)); r.snap = { ...r.snap, ...snapOf(fresh, sc) }; }
        const m = buildEmail(r, d.secret);
        let err = null;
        try {
          await resend({ from, to: [r.email], subject: m.subject, html: m.html, text: m.text, headers: { 'List-Unsubscribe': '<' + m.cancel + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }, 'dk-remind-' + r.id);
        } catch (e) { err = e; }
        const cur = read(), i = cur.reminders.findIndex((y) => y.id === r.id);
        if (!err) {
          if (i >= 0) cur.reminders.splice(i, 1);   // sent: the address goes with it
          cur.stats.sent += 1; lastSent = new Date().toISOString();
          writeJson(FILE, cur);
          continue;
        }
        lastError = String(err.message || err).slice(0, 240);
        log.warn('Reminder ' + r.id + ' not sent: ' + lastError);
        if (i < 0) continue;
        const x = cur.reminders[i];
        x.tries = (x.tries || 0) + 1;
        const permanent = err.status === 400 || err.status === 422;   // a bad address: retrying won't help
        if (permanent || x.tries >= MAX_TRIES) {
          cur.reminders.splice(i, 1); cur.stats.failed += 1;
          if (adminTo) resend({ from, to: [adminTo], subject: 'DanteKnows: a reminder could not be sent', text: 'A reminder for "' + loc(x.snap && x.snap.title, 'en') + '" (' + x.date + ') was dropped after ' + x.tries + ' tries.\nLast error: ' + lastError + '\n\nPending reminders: ' + cur.reminders.length }).catch(() => {});
        } else x.nextTry = new Date(Date.now() + Math.min(60, 2 ** x.tries) * 60e3).toISOString();   // 2, 4, 8 … minutes
        writeJson(FILE, cur);
      }
    } catch (e) { log.warn('Reminder check failed: ' + (e && e.message)); } finally { busy = false; }
  }
  function start() {
    if (!apiKey) log.log('  Reminders: email off (set RESEND_API_KEY); reminders are stored and wait');
    setTimeout(tick, 5000);
    setInterval(tick, CHECK_MS).unref();
  }

  // What the admin page shows.
  function status() {
    const d = read(), now = Date.now();
    return {
      on: !!apiKey, from, pending: d.reminders.length, due: d.reminders.filter((r) => Date.parse(r.fireAt) <= now).length,
      next: d.reminders[0] ? d.reminders[0].fireAt : '', ...d.stats, lastError, lastSent
    };
  }

  return { add, cancelPage, start, tick, status, buildEmail, _read: read };
}

module.exports = { create, fireTime, romeToUtc, schedMatches, LEADS };
