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
const cities = require('./cities');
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
  if (Array.isArray(s.exceptDays) && s.exceptDays.includes(key)) return false;   // closed on these dates only, as "2026-12-24"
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

// findListing(id, cityId): reminders from every city share this list; each remembers its city (none = Florence).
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
    if (!(Number(x.elapsed) >= 2000)) return send(req, res, 400, { error: E('That was quick, even for me. Please check the form and send it again.', 'Troppo veloce, persino per me. Controlla il modulo e invialo di nuovo.') });
    const email = str(x.email, 200).toLowerCase();
    if (!EMAIL.test(email) || email.length > 120) return send(req, res, 400, { error: E('Please check your email address.', 'Controlla il tuo indirizzo email.') });
    const id = str(x.id, 220), date = str(x.date, 10), lead = str(x.lead, 10);
    if (!DATE.test(date) || !LEADS.includes(lead)) return send(req, res, 400, { error: E('Please pick a day and when to remind you.', 'Scegli un giorno e quando ricevere il promemoria.') });
    const city = cities.city(x.city).id;
    const item = findListing(id, city);
    if (!item) return send(req, res, 404, { error: E('That listing is gone.', 'Questa scheda non esiste più.') });
    const today = romeToday();
    if (date < today || date > addDays(today, 400)) return send(req, res, 400, { error: E('Please pick a day that is coming up.', 'Scegli un giorno in arrivo.') });
    const sc = (item.schedules || []).find((s) => s && schedMatches(s, date));
    if (!sc) return send(req, res, 400, { error: E('It is not on that day. Please pick another.', 'Quel giorno non c\u2019è. Scegline un altro.') });
    const start = sc.from && TIME.test(sc.from) ? sc.from : '';
    const fire = fireTime(date, start, lead);
    if (fire == null || fire < now + 60e3) return send(req, res, 400, { error: E('That moment has passed, and even I can\u2019t go back. Please pick a later reminder.', 'Quel momento è passato, e nemmeno io torno indietro. Scegli un promemoria più tardi.') });

    const d = read();
    const pending = d.reminders;
    if (pending.length >= MAX_PENDING) return send(req, res, 503, { error: E('My list is full right now. Please try again in a few days.', 'La mia lista è piena. Riprova tra qualche giorno.') });
    if (pending.some((r) => r.email === email && r.listing === id && r.date === date && r.lead === lead)) return send(req, res, 200, { ...ok, fireAt: new Date(fire).toISOString() });   // the same one twice
    // Each new reminder sends a confirmation to the typed address, so one address gets at most PER_EMAIL_HOUR of them an hour.
    if (pending.filter((r) => r.email === email && Date.parse(r.created) > now - 3600e3).length >= PER_EMAIL_HOUR) return send(req, res, 429, { error: E('That address has had several reminders set in the last hour. Please try again later.', 'Per questo indirizzo sono stati impostati diversi promemoria nell\u2019ultima ora. Riprova più tardi.') });
    if (pending.filter((r) => r.email === email).length >= PER_EMAIL) return send(req, res, 429, { error: E('That address already has a lot of reminders waiting.', 'Questo indirizzo ha già molti promemoria in attesa.') });
    const r = {
      id: 'r' + now.toString(36) + crypto.randomBytes(4).toString('hex'), email, lang, listing: id, ...(city !== 'florence' ? { city } : {}), date, from: start, lead,
      fireAt: new Date(fire).toISOString(), start: new Date(start ? romeToUtc(date, start) : romeToUtc(addDays(date, 1), '00:00')).toISOString(),
      snap: snapOf(item, sc), created: new Date(now).toISOString(), tries: 0
    };
    pending.push(r);
    pending.sort((a, b) => a.fireAt.localeCompare(b.fireAt));
    writeJson(FILE, d);
    recent.push(now); posts.set(ip, recent);
    confirm(r.id);   // in the background; the visitor doesn't wait for the email provider
    return send(req, res, 200, { ...ok, fireAt: r.fireAt, confirm: !!apiKey, rid: r.id, rt: oneToken(d.secret, r.id) });   // this browser keeps id + token for the My reminders page
  }

  // What the email needs, kept with the reminder in case the listing has gone from the feed by then.
  function snapOf(item, sc) {
    const where = (sc && sc.where) || item.where || '';
    return { title: item.title || '', where, q: (sc && sc.q) || item.q || where, link: item.link || '', to: (sc && sc.to) || '', text: item.text || '', until: sc && Array.isArray(sc.range) ? sc.range[1] : '' };
  }

  // ---------- cancel page ----------
  // ---------- "My reminders" page: /reminders ----------
  // No accounts, so the page only lists reminders behind a signed link:
  //   ?t=<address token>          every reminder waiting for that address, each with Remove, and Remove all (link in every email)
  //   ?r=<id>&t=<reminder token>  one reminder (the confirmation's "Cancel this reminder")
  //   no token                    the reminders set from this browser (their own tokens, kept in localStorage), and a form
  //                               that emails the address link; it answers the same whatever the address, so it reveals nothing.
  const fireText = (r, lang) => { const f = Date.parse(r.fireAt), fl = new Date(f + romeOffset(f)).toISOString(); return dateText(fl.slice(0, 10), fl.slice(11, 16), lang); };
  const T = {
    en: { h: 'What I’ll remind you about', none: 'Nothing waiting for this address. Once I’ve sent a reminder, I delete your address.', gone: 'This reminder has already been sent or cancelled.',
      emailOn: 'Email on {w}', remove: 'Remove', removeAll: 'Remove all', removed: 'Removed.', allGone: 'Done. Your reminders are removed and I’ve deleted your address.',
      count1: 'You have 1 reminder waiting.', countN: 'You have {n} reminders waiting.', seeAll: 'See all {n} reminders for this address',
      device: 'Set on this device', deviceNone: 'No reminders set from this device are waiting.', linkH: 'All reminders for your email',
      linkP: 'Enter your email and I’ll send you a private link to see and remove every reminder for it.', email: 'Your email', send: 'Email me my link',
      sent: 'If there are reminders for that address, I’ve emailed it a link. It can take a minute to arrive.', fail: 'Could not send. Please try again.', sending: 'Sending…', home: 'Back to DanteKnows' },
    it: { h: 'Cosa ti ricorderò', none: 'Nessun promemoria in attesa per questo indirizzo. Dopo l’invio, cancello il tuo indirizzo.', gone: 'Questo promemoria è già stato inviato o annullato.',
      emailOn: 'Email {w}', remove: 'Rimuovi', removeAll: 'Rimuovi tutti', removed: 'Rimosso.', allGone: 'Fatto. I tuoi promemoria sono rimossi e ho cancellato il tuo indirizzo.',
      count1: 'Hai 1 promemoria in attesa.', countN: 'Hai {n} promemoria in attesa.', seeAll: 'Vedi tutti i {n} promemoria per questo indirizzo',
      device: 'Impostati su questo dispositivo', deviceNone: 'Nessun promemoria impostato da questo dispositivo è in attesa.', linkH: 'Tutti i promemoria della tua email',
      linkP: 'Inserisci la tua email e ti mando un link privato per vedere e rimuovere tutti i suoi promemoria.', email: 'La tua email', send: 'Mandami il link',
      sent: 'Se ci sono promemoria per quell’indirizzo, gli ho mandato un link. Può volerci un minuto.', fail: 'Invio non riuscito. Riprova.', sending: 'Invio…', home: 'Torna a DanteKnows' }
  };
  const ok1 = (secret, id, t) => t.length === 32 && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(oneToken(secret, id)));
  const okAddr = (secret, email, t) => t.length === 32 && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(tokenFor(secret, email)));
  function row(r, lang, form) {
    const L = T[lang], href = cities.link(cities.city(r.city), 'e=' + encodeURIComponent(r.listing) + (lang === 'it' ? '&lang=it' : ''));
    return '<li><div><a href="' + esc(href) + '">' + esc(loc(r.snap && r.snap.title, lang)) + '</a><small>' + esc(dateText(r.date, r.from, lang)) + '</small><small class="e">' + esc(L.emailOn.replace('{w}', fireText(r, lang))) + '</small></div>' + form + '</li>';
  }
  async function cancelPage(req, res, url) {
    const d = read(), t = String(url.searchParams.get('t') || '').slice(0, 64);
    const lang = url.searchParams.get('lang') === 'it' ? 'it' : 'en', L = T[lang];
    const rid = String(url.searchParams.get('r') || '').slice(0, 40);
    const form = req.method === 'POST' ? new URLSearchParams(await rawBody(req)) : null;
    const oneClick = form && form.get('List-Unsubscribe') === 'One-Click';   // a mail app's one-click unsubscribe (RFC 8058)
    const qs = (o) => '?' + new URLSearchParams({ ...o, ...(lang === 'it' ? { lang: 'it' } : {}) }).toString();
    let body = '';
    if (rid) {   // one reminder
      const r = ok1(d.secret, rid, t) ? d.reminders.find((x) => x.id === rid) : null;
      const rest = r ? d.reminders.filter((x) => x !== r && x.email === r.email).length : 0;
      if (form) {
        if (r) { d.reminders = d.reminders.filter((x) => x !== r); d.stats.cancelled += 1; writeJson(FILE, d); }
        if (oneClick) return send(req, res, 200, { ok: true });
        body = '<p>' + (r ? L.removed + (rest ? '' : ' ' + L.allGone.split('. ')[1]) : L.gone) + '</p>';
      } else if (r) body = '<ul>' + row(r, lang, '<form method="post"><button type="submit">' + L.remove + '</button></form>') + '</ul>';
      else body = '<p>' + L.gone + '</p>';
      if (r && rest) body += '<p><a href="' + esc(qs({ t: tokenFor(d.secret, r.email) })) + '">' + esc(L.seeAll.replace('{n}', rest + (form ? 0 : 1))) + '</a></p>';
      return page(res, lang, body);
    }
    if (t) {   // every reminder for one address
      let mine = d.reminders.filter((r) => okAddr(d.secret, r.email, t));
      let note = '';
      if (form) {
        const which = oneClick ? 'all' : String(form.get('remove') || '');
        const gone = which === 'all' ? mine : mine.filter((r) => r.id === which);
        if (gone.length) { d.reminders = d.reminders.filter((r) => !gone.includes(r)); d.stats.cancelled += gone.length; writeJson(FILE, d); mine = mine.filter((r) => !gone.includes(r)); }
        if (oneClick) return send(req, res, 200, { ok: true });
        note = '<p class="ok">' + (mine.length ? L.removed : L.allGone) + '</p>';
        if (!mine.length) return page(res, lang, note);
      }
      if (!mine.length) return page(res, lang, '<p>' + L.none + '</p>');
      body = note + '<p>' + (mine.length === 1 ? L.count1 : L.countN.replace('{n}', mine.length)) + '</p><ul>'
        + mine.map((r) => row(r, lang, '<form method="post"><input type="hidden" name="remove" value="' + esc(r.id) + '"><button type="submit">' + L.remove + '</button></form>')).join('') + '</ul>'
        + (mine.length > 1 ? '<form method="post"><input type="hidden" name="remove" value="all"><button type="submit" class="all">' + L.removeAll + '</button></form>' : '');
      return page(res, lang, body);
    }
    // No token: this browser's reminders, and the form for the address link.
    body = '<h2>' + L.device + '</h2><div id="dev"><p class="m">…</p></div>'
      + '<h2>' + L.linkH + '</h2><p class="m">' + L.linkP + '</p>'
      + '<form id="lf"><label>' + L.email + '<input id="em" type="email" autocomplete="email" required maxlength="120"></label><input id="hp" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true"><button type="submit">' + L.send + '</button><p id="lm" role="status"></p></form>'
      + '<script>(function(){var L=' + JSON.stringify({ remove: L.remove, none: L.deviceNone, sent: L.sent, fail: L.fail, sending: L.sending, removed: L.removed }) + ',lang=' + JSON.stringify(lang) + ',t0=Date.now(),list=[];'
      + 'try{list=JSON.parse(localStorage.getItem("dkRem")||"[]")}catch(e){}try{document.getElementById("em").value=localStorage.getItem("dkEmail")||""}catch(e){}'
      + 'var dev=document.getElementById("dev");function h(t,p,k){var e=document.createElement(t);for(var x in p||{})e[x]=p[x];(k||[]).forEach(function(c){e.append(c)});return e}'
      + 'function draw(rows){dev.textContent="";if(!rows.length){dev.append(h("p",{className:"m",textContent:L.none}));return}var ul=h("ul");rows.forEach(function(r){var b=h("button",{type:"button",textContent:L.remove});'
      + 'b.onclick=function(){b.disabled=true;fetch("/api/reminders/remove",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:r.id,t:r.t})}).then(function(){li.remove();list=list.filter(function(x){return x.id!==r.id});try{localStorage.setItem("dkRem",JSON.stringify(list))}catch(e){}if(!ul.children.length)draw([])}).catch(function(){b.disabled=false})};'
      + 'var li=h("li",{},[h("div",{},[h("a",{href:r.href+(lang==="it"?"&lang=it":""),textContent:r.title}),h("small",{textContent:r.when}),h("small",{className:"e",textContent:r.fire})]),b]);ul.append(li)});dev.append(ul)}'
      + 'fetch("/api/reminders/mine",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({lang:lang,items:list.slice(-50)})}).then(function(r){return r.json()}).then(function(j){var keep=(j.rows||[]).map(function(r){return r.id});list=list.filter(function(x){return keep.indexOf(x.id)>=0});try{localStorage.setItem("dkRem",JSON.stringify(list))}catch(e){}draw(j.rows||[])}).catch(function(){draw([])});'
      + 'document.getElementById("lf").onsubmit=function(e){e.preventDefault();var m=document.getElementById("lm");m.textContent=L.sending;fetch("/api/reminders/link",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:document.getElementById("em").value.trim(),lang:lang,website:document.getElementById("hp").value,elapsed:Date.now()-t0})}).then(function(r){return r.json().then(function(j){m.textContent=r.ok?L.sent:(j.error||L.fail)})}).catch(function(){m.textContent=L.fail})}'
      + '})()</script>';
    return page(res, lang, body);
  }
  function page(res, lang, body) {
    const L = T[lang];
    const html = '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="dark"><title>' + L.h + ' · DanteKnows</title>'
      + '<style>body{margin:0;background:#121212;color:#fff;font:17px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere}main{max-width:560px;margin:0 auto;padding:24px 16px 40px}a{color:#fff;text-underline-offset:3px;text-decoration-color:#e8322f}'
      + 'img.hero{display:block;width:100%;height:auto;margin:6px 0 0}.top{display:flex;align-items:center;gap:10px;text-decoration:none;margin-bottom:6px}.top span{font-family:Georgia,serif;font-size:22px}h1{font-family:Georgia,serif;font-weight:400;font-size:30px;margin:8px 0 14px}h2{font-size:15px;font-weight:600;color:#a6a6a6;margin:26px 0 8px}'
      + 'ul{list-style:none;padding:0;margin:0}li{display:flex;align-items:center;gap:12px;padding:12px 14px;margin:0 0 8px;background:#1c1c1c;border:1px solid #2e2e2e;border-radius:12px}li>div{flex:1;min-width:0}li a{font-weight:600;text-decoration:none}li small{display:block;color:#a6a6a6;font-size:14px}li small.e{color:#ff6b5e}'
      + 'li button{flex:none;width:auto;margin:0;padding:9px 14px;background:none;border:1px solid #3a3a3a;font-weight:500;font-size:15px}button{width:100%;padding:14px;border:0;border-radius:12px;background:#e8322f;color:#fff;font:inherit;font-weight:700;cursor:pointer;margin-top:8px}button:disabled{opacity:.6}'
      + 'button.all{background:none;border:1px solid #3a3a3a}.m{color:#a6a6a6;font-size:15px}.ok{color:#9bbf8f}label{display:block;font-size:14px;color:#a6a6a6}input{display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:10px 12px;font:inherit;font-size:16px;color:#fff;background:#121212;border:1px solid #2e2e2e;border-radius:10px}.hp{position:absolute;left:-9999px;width:1px;height:1px}#lm{font-size:15px}'
      + 'p.f{color:#a6a6a6;font-size:14px;margin-top:28px}</style></head>'
      + '<body><main><a class="top" href="/' + (lang === 'it' ? '?lang=it' : '') + '"><img src="/logo-dante-128.png" width="44" height="44" alt=""><span>DanteKnows</span></a><img class="hero" src="/dante-remind.jpg?v=1" width="900" height="595" alt="' + esc(lang === 'it' ? 'Dante: \u00abMi hai chiesto di ricordartelo\u00bb' : 'Dante: \u201cYou asked me to remind you about this\u201d') + '"><h1>' + L.h + '</h1>' + body
      + '<p class="f"><a href="/' + (lang === 'it' ? '?lang=it' : '') + '">' + L.home + '</a> · <a href="/privacy">Privacy</a></p></main></body></html>';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
    res.end(html);
  }

  // This browser's reminders: the page sends the ids and tokens it kept when each was set; only those with a valid token come back.
  async function mine(req, res, body) {
    const x = await body(req, 8192), lang = x.lang === 'it' ? 'it' : 'en', d = read();
    const items = Array.isArray(x.items) ? x.items.slice(-50) : [];
    const rows = [];
    for (const it of items) {
      const id = String(it && it.id || '').slice(0, 40), t = String(it && it.t || '').slice(0, 64);
      const r = ok1(d.secret, id, t) ? d.reminders.find((y) => y.id === id) : null;
      if (r) rows.push({ id, t, listing: r.listing, href: cities.link(cities.city(r.city), 'e=' + encodeURIComponent(r.listing)), date: r.date, fireAt: r.fireAt, lead: r.lead, title: loc(r.snap && r.snap.title, lang), when: dateText(r.date, r.from, lang), fire: T[lang].emailOn.replace('{w}', fireText(r, lang)) + ' \u00b7 ' + r.email });
    }
    return send(req, res, 200, { rows });
  }
  async function removeOne(req, res, body) {
    const x = await body(req, 1024), d = read(), id = String(x.id || '').slice(0, 40), t = String(x.t || '').slice(0, 64);
    const r = ok1(d.secret, id, t) ? d.reminders.find((y) => y.id === id) : null;
    if (r) { d.reminders = d.reminders.filter((y) => y !== r); d.stats.cancelled += 1; writeJson(FILE, d); }
    return send(req, res, 200, { ok: true, removed: !!r });
  }
  // "Email me my link": the same answer for every address, so it tells nobody which addresses have reminders.
  const linkIps = new Map(), linkSent = new Map();
  async function sendLink(req, res, body) {
    const ip = ipOf(req), now = Date.now(), recent = (linkIps.get(ip) || []).filter((v) => v > now - 3600e3);
    if (recent.length >= 5) return send(req, res, 429, { error: 'Too many tries from here. Please try again later.' });
    recent.push(now); linkIps.set(ip, recent);
    const x = await body(req, 2048), ok = { ok: true }, lang = x.lang === 'it' ? 'it' : 'en';
    const email = str(x.email, 200).toLowerCase();
    if (str(x.website, 200) || !(Number(x.elapsed) >= 1500) || !EMAIL.test(email)) return send(req, res, 200, ok);
    for (const [k, v] of linkSent) if (v < now - 15 * 60e3) linkSent.delete(k);
    const d = read(), key = tokenFor(d.secret, email);
    if (!apiKey || linkSent.has(key) || !d.reminders.some((r) => r.email === email)) return send(req, res, 200, ok);   // at most one link per address every 15 minutes
    linkSent.set(key, now);
    const m = linkEmail(email, lang, d.secret);
    resend({ from, to: [email], subject: m.subject, html: m.html, text: m.text }).catch((e) => { lastError = 'link: ' + String(e.message || e).slice(0, 220); });
    return send(req, res, 200, ok);
  }
  function linkEmail(email, lang, secret) {
    const E = (en, it) => (lang === 'it' ? it : en), url = cancelUrl(secret, email, lang);
    const subject = E('Your link to the reminders I’m keeping', 'Il link ai promemoria che custodisco per te');
    const html = shell(lang, subject, E('My reminders', 'I miei promemoria'), E('Here’s your link', 'Ecco il tuo link'),
      '<p style="margin:0 0 16px;color:#d6d6d6;font-size:16px;line-height:1.5">' + E('Here is your private link to see the reminders waiting for this address and remove any of them.', 'Ecco il tuo link privato per vedere i promemoria in attesa per questo indirizzo e rimuoverli.') + '</p>'
      + '<a href="' + esc(url) + '" style="display:block;padding:14px 18px;border-radius:12px;text-align:center;text-decoration:none;font-size:16px;font-weight:700;background:#e8322f;color:#ffffff">' + E('See my reminders', 'Vedi i miei promemoria') + '</a>',
      E('You get this email because someone asked for a link to the DanteKnows reminders of this address. If it wasn’t you, you can ignore it.', 'Ricevi questa email perché qualcuno ha chiesto il link ai promemoria DanteKnows di questo indirizzo. Se non sei stato tu, puoi ignorarla.'));
    return { subject, html, text: subject + '\n\n' + E('See and remove your reminders', 'Vedi e rimuovi i tuoi promemoria') + ': ' + url + '\n\nDanteKnows' };
  }
  // The branded frame shared by the short emails.
  function shell(lang, title, kicker, h1, inner, foot) {
    const E = (en, it) => (lang === 'it' ? it : en);
    return '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>' + esc(title) + '</title></head><body style="margin:0;padding:0;background:#121212">'
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#121212"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#ffffff">'
      + '<tr><td style="padding:0 4px 18px"><img src="' + esc(site) + '/logo-dante-128.png" width="48" height="48" alt="" style="vertical-align:middle;border:0"> <span style="font-family:Georgia,\'Times New Roman\',serif;font-size:24px;vertical-align:middle;color:#ffffff">DanteKnows</span></td></tr>'
      + '<tr><td style="background:#1c1c1c;border:1px solid #2e2e2e;border-top:3px solid #e8322f;border-radius:16px;padding:22px 20px"><p style="margin:0 0 6px;color:#ff6b5e;font-size:13px;letter-spacing:.06em;text-transform:uppercase">' + esc(kicker) + '</p>'
      + '<h1 style="margin:0 0 12px;font-family:Georgia,\'Times New Roman\',serif;font-weight:400;font-size:26px;line-height:1.2;color:#ffffff">' + esc(h1) + '</h1>' + inner + '</td></tr>'
      + '<tr><td style="padding:18px 6px 0;color:#a6a6a6;font-size:13px;line-height:1.5">' + esc(foot) + '<br><br><span style="font-family:Georgia,serif;color:#ffffff">DanteKnows</span> · ' + E('Florence, finally in one place.', 'Firenze, finalmente in un unico posto.') + '</td></tr></table></td></tr></table></body></html>';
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
    const C = cities.city(r.city), page = site + cities.link(C, 'e=' + encodeURIComponent(r.listing) + (lang === 'it' ? '&lang=it' : ''));
    const dir = s.q ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(s.q) : '';
    const cancel = cancelUrl(secret, r.email, lang);
    const lead = LEAD_TEXT[lang][r.lead] || '';
    const fire = Date.parse(r.fireAt), fl = Number.isFinite(fire) ? new Date(fire + romeOffset(fire)).toISOString() : '';
    const fireText = fl ? dateText(fl.slice(0, 10), fl.slice(11, 16), lang) : '';
    const one = conf ? cancelOneUrl(secret, r) : '';
    const intro = conf
      ? E('Noted. I\u2019ll write to you on ' + fireText + '. Changed your mind? Cancel it with the button below.', 'Segnato. Ti scrivo ' + fireText + '. Hai cambiato idea? Annullalo con il pulsante qui sotto.')
      : E('You asked me to remind you, so here I am.', 'Mi hai chiesto di ricordartelo, ed eccomi qui.') + ' ' + lead;
    const hours = loc(s.text, lang);
    const subject = conf ? E('I’ll remind you: ', 'Te lo ricorderò: ') + title : title + (r.lead === '1h' || r.lead === '3h' || r.lead === 'morning' ? E(' is today, as promised', ' è oggi, come promesso') : r.lead === '1d' || r.lead === 'eve' ? E(' is tomorrow, as promised', ' è domani, come promesso') : E(' is a week away, as promised', ' è tra una settimana, come promesso'));
    const row = (label, value) => '<tr><td style="padding:6px 0;width:72px;vertical-align:top;color:#a6a6a6;font-size:14px">' + esc(label) + '</td><td style="padding:6px 0;color:#ffffff;font-size:16px;line-height:1.4">' + value + '</td></tr>';
    const btn = (href, text, solid) => '<a href="' + esc(href) + '" style="display:block;margin:0 0 10px;padding:14px 18px;border-radius:12px;text-align:center;text-decoration:none;font-size:16px;font-weight:700;' + (solid ? 'background:#e8322f;color:#ffffff' : 'border:1px solid #3a3a3a;color:#ffffff') + '">' + esc(text) + '</a>';
    const html = '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>' + esc(subject) + '</title></head>'
      + '<body style="margin:0;padding:0;background:#121212">'
      + '<div style="display:none;max-height:0;overflow:hidden">' + esc(when + (s.where ? ' \u00b7 ' + s.where : '')) + '</div>'
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#121212"><tr><td align="center" style="padding:24px 12px">'
      + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#ffffff">'
      + '<tr><td style="padding:0 4px 18px"><a href="' + esc(site + cities.link(C, lang === 'it' ? 'lang=it' : '')) + '" style="text-decoration:none;color:#ffffff"><img src="' + esc(site) + '/logo-dante-128.png" width="48" height="48" alt="" style="vertical-align:middle;border:0"> <span style="font-family:Georgia,\'Times New Roman\',serif;font-size:24px;vertical-align:middle;color:#ffffff">DanteKnows</span></a></td></tr>'
      // Jordan's Dante with the speech bubble "You asked me to remind you about this" (transparent background flattened onto #121212). Reminder emails only; the text below says the same for anyone with images off.
      + (conf ? '' : '<tr><td style="padding:0 0 14px"><img src="' + esc(site) + '/dante-remind.jpg" width="520" alt="' + esc(E('Dante: \u201cYou asked me to remind you about this\u201d', 'Dante: \u00abMi hai chiesto di ricordartelo\u00bb')) + '" style="display:block;width:100%;max-width:520px;height:auto;border:0;border-radius:16px;color:#a6a6a6;font-size:14px"></td></tr>')
      + '<tr><td style="background:#1c1c1c;border:1px solid #2e2e2e;border-top:3px solid #e8322f;border-radius:16px;padding:22px 20px">'
      + '<p style="margin:0 0 6px;color:#ff6b5e;font-size:13px;letter-spacing:.06em;text-transform:uppercase">' + (conf ? E('I’ll remind you', 'Te lo ricorderò') : E('As promised', 'Come promesso')) + '</p>'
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
        ? E('You get this email because someone (I hope you) asked me for a reminder at this address. If it wasn\u2019t you, cancel it and I will delete your address. I use it only for this reminder and delete it once it is sent.', 'Ricevi questa email perché qualcuno (spero tu) mi ha chiesto un promemoria a questo indirizzo. Se non sei stato tu, annullalo e cancellerò il tuo indirizzo. Lo uso solo per questo promemoria e lo cancello dopo l\u2019invio.')
          + ' <a href="' + esc(cancel) + '" style="color:#ffffff">' + E('See or remove all your reminders', 'Vedi o rimuovi tutti i tuoi promemoria') + '</a>.'
        : E('You get this because someone (I hope you) asked me for a reminder at this address. I used it only for this and have now deleted it, unless you have other reminders waiting.', 'Ricevi questa email perché qualcuno (spero tu) mi ha chiesto un promemoria a questo indirizzo. L\u2019ho usato solo per questo e ora l\u2019ho cancellato, a meno che tu non abbia altri promemoria in attesa.')
          + ' <a href="' + esc(cancel) + '" style="color:#ffffff">' + E('See or remove your other reminders', 'Vedi o rimuovi gli altri promemoria') + '</a>.')
      + '<br><br><span style="font-family:Georgia,serif;color:#ffffff">DanteKnows</span> \u00b7 ' + E(C.name.en + ', finally in one place.', C.name.it + ', finalmente in un unico posto.')
      + '</td></tr></table></td></tr></table></body></html>';
    const text = [(conf ? E('I’ll remind you', 'Te lo ricorderò') : E('As promised', 'Come promesso')) + ': ' + title, '', intro, '', E('When', 'Quando') + ': ' + when, s.where ? E('Where', 'Dove') + ': ' + s.where : '', '', E('Details', 'Dettagli') + ': ' + page,
      conf ? E('Cancel this reminder', 'Annulla questo promemoria') + ': ' + one : '', !conf && dir ? E('Directions', 'Indicazioni') + ': ' + dir : '', !conf && s.link ? E('Official website', 'Sito ufficiale') + ': ' + s.link : '', '', (conf ? E('See or remove all your reminders', 'Vedi o rimuovi tutti i tuoi promemoria') : E('See or remove your other reminders', 'Vedi o rimuovi gli altri promemoria')) + ': ' + cancel, '', 'DanteKnows \u00b7 ' + E('Florence, finally in one place.', 'Firenze, finalmente in un unico posto.')].filter((l, i, a) => l || a[i - 1]).join('\n');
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
        const fresh = findListing(r.listing, r.city);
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

  // ---------- admin: the Subscribers tab ----------
  // Reminders still waiting (a sent one is deleted with its address, so sent and cancelled are counts only).
  function adminList() {
    const d = read();
    return {
      reminders: d.reminders.map((r) => ({ id: r.id, email: r.email, lang: r.lang, listing: r.listing, title: loc(r.snap && r.snap.title, 'en'), date: r.date, from: r.from || '', lead: r.lead,
        fireAt: r.fireAt, created: r.created || '', confirmed: r.confirmed || '', tries: r.tries || 0 })),
      stats: d.stats, on: !!apiKey
    };
  }
  function adminRemove(id) {
    const d = read(), r = d.reminders.find((x) => x.id === id);
    if (!r) return false;
    d.reminders = d.reminders.filter((x) => x !== r); d.stats.cancelled += 1; writeJson(FILE, d);
    return true;
  }

  return { add, cancelPage, mine, removeOne, sendLink, start, tick, status, buildEmail, adminList, adminRemove, _read: read };
}

module.exports = { create, fireTime, romeToUtc, schedMatches, LEADS };
