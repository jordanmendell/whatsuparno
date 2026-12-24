// "Today in Florence": a few short paragraphs at the top of the home page about what is on today (and tomorrow, behind a
// switch), in Dante's voice, in English and Italian. Also the weekly letter: a day-by-day note on the week ahead (Monday to
// Sunday), sent by updates.js to weekly subscribers on Monday morning.
// Both are built here from the day's listings with fixed sentences: no AI call, nothing to pay for, nothing that can fail
// when an outside service is down. They are rebuilt whenever the listings change, so they always match the page.
// The shapes are unchanged: a note is { day, en: [paragraphs], it: [paragraphs], refs }, a letter is
// { week, en/it: { intro, days[7], also }, refs }. Names are written [name](k3); refs maps each key to a listing id.
const { schedMatches, romeToday } = require('./meta');

const MAX_EVENTS = 400;     // events looked at per day (the earliest-starting ones)
const MEMO_MS = 60e3;       // a note is rebuilt at most once a minute per day (listings change only at a feed refresh)

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const clean = (s) => String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const titles = (t) => (t && typeof t === 'object' ? { en: clean(t.en || t.it), it: clean(t.it || t.en) } : { en: clean(t), it: clean(t) });
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const pickOf = (arr, seed) => arr[seed % arr.length];
// Brackets would break the [name](key) links: a part in brackets is left out ("San Lorenzo Market (stalls)" -> "San Lorenzo Market").
const safe = (s) => { const c = clean(s), t = c.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/[[\]()]/g, ' ').replace(/\s+/g, ' ').trim(); return t || c.replace(/[[\]()]/g, ' ').replace(/\s+/g, ' ').trim(); };

// Today's listings: events with time, place and kind; markets; long exhibitions by name; museums only when entry is free today.
// `ctx` shares the keys between calls (the weekly letter collects seven days with one set of keys).
function collect(listings, ms, ctx = { keyOf: new Map(), byKey: new Map() }, maxEvents = MAX_EVENTS) {
  const { keyOf, byKey } = ctx, events = [], exhibitions = [], markets = [], free = [];
  const key = (it) => { if (!keyOf.has(it.id)) { const k = 'k' + (keyOf.size + 1); keyOf.set(it.id, k); byKey.set(k, it.id); } return keyOf.get(it.id); };
  for (const it of listings) {
    if (!it || !it.id || it.href) continue;
    const sc = (it.schedules || []).find((s) => schedMatches(s, ms));
    if (it.cat === 'eat') continue;   // places to eat stay under the Eat button
    if (it.cat === 'museum') { if (sc && (it.freeDays || []).some((s) => schedMatches(s, ms))) free.push({ id: it.id, ...titles(it.title) }); continue; }
    if (!sc) continue;
    const t = titles(it.title);
    if (it.kind === 'market' || it.kind === 'christmas') { markets.push({ id: it.id, ...t, from: sc.from || '', to: sc.to || '' }); continue; }
    const long = Array.isArray(sc.range) && Date.parse(sc.range[1]) - Date.parse(sc.range[0]) > 14 * 864e5;
    if (it.cat === 'exhibition' && long) { exhibitions.push({ id: it.id, ...t, until: sc.range[1] }); continue; }
    if (it.kind === 'bar') continue;   // Surf Ventura's own nights show on the page; the note sticks to the city's listings
    events.push({ id: it.id, en: t.en, it: t.it, from: /^\d{1,2}:\d{2}$/.test(sc.from || '') ? sc.from.padStart(5, '0') : '', cat: it.cat || 'event', where: clean(it.where), free: it.price === 0, about: !!clean(it.desc_en || it.desc), multi: !!long });
  }
  events.sort((a, b) => (a.from || '99').localeCompare(b.from || '99') || a.en.localeCompare(b.en));
  const kept = events.slice(0, maxEvents);
  for (const x of [...kept, ...exhibitions, ...markets, ...free]) x.key = key(x);
  return { events: kept, exhibitions, markets, free_museums: free, eventIds: events.map((e) => e.id), byKey, more: Math.max(0, events.length - maxEvents) };
}

// Names stay written [name](k3); refs maps each key used to its listing id. Unknown keys lose their link.
function tidy(paras, byKey, refs) {
  if (!Array.isArray(paras)) return [];
  return paras.map((p) => String(p || '').replace(/\[([^\]]{1,160})\]\(([^)]{1,40})\)/g, (m, text, k) => { k = k.trim(); if (!byKey.has(k)) return text; refs[k] = byKey.get(k); return '[' + text + '](' + k + ')'; })
    .replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// ---------- the words ----------
const CAT = {
  en: { music: 'music', theatre: 'theatre', film: 'film', talks: 'talks', church: 'church events', festival: 'festivals', exhibition: 'exhibitions', event: 'other events' },
  it: { music: 'musica', theatre: 'teatro', film: 'cinema', talks: 'incontri', church: 'eventi nelle chiese', festival: 'feste', exhibition: 'mostre', event: 'altri eventi' }
};
const WEIGHT = { music: 3, theatre: 3, talks: 2, church: 2, festival: 2, film: 1, exhibition: 1 };
const NUM = { en: ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'], it: ['nessun', 'un', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci'] };
const num = (n, lang) => (n <= 10 ? NUM[lang][n] : String(n));
const join = (arr, lang) => (arr.length <= 1 ? arr.join('') : arr.slice(0, -1).join(', ') + (lang === 'it' ? ' e ' : ' and ') + arr[arr.length - 1]);
const timeEn = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number), hh = h % 12 || 12; return hh + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm'); };
const timeOf = (t, lang) => (lang === 'it' ? t : timeEn(t));
const place = (w) => safe(String(w || '').split(/,|\s[-–]\s/)[0]).slice(0, 60);
const link = (x, lang) => '[' + (safe(x[lang] || x.en) || '?') + '](' + x.key + ')';
// "[Name](k1) (Teatro Verdi, 9pm)" / "[Nome](k1) (Teatro Verdi, 21:00)"
const withWhen = (x, lang) => { const bits = [place(x.where), timeOf(x.from, lang)].filter(Boolean); return link(x, lang) + (bits.length ? ' (' + bits.join(', ') + ')' : ''); };

// Italian public holidays (and Easter Sunday/Monday): a note on those days says to check opening times.
function easter(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1; return Date.UTC(y, mo - 1, da); }
const FIXED = { '01-01': ['New Year’s Day', 'Capodanno'], '01-06': ['Epiphany', 'l’Epifania'], '04-25': ['Liberation Day', 'la Festa della Liberazione'], '05-01': ['Labour Day', 'il Primo maggio'], '06-02': ['Republic Day', 'la Festa della Repubblica'], '06-24': ['the feast of San Giovanni, Florence’s patron saint', 'San Giovanni, patrono di Firenze'], '08-15': ['Ferragosto', 'Ferragosto'], '11-01': ['All Saints’ Day', 'Ognissanti'], '12-08': ['the Immaculate Conception holiday', 'l’Immacolata'], '12-25': ['Christmas Day', 'Natale'], '12-26': ['Santo Stefano', 'Santo Stefano'], '12-31': ['New Year’s Eve', 'San Silvestro'] };
function holiday(ms, cityId) {
  const md = isoDay(ms).slice(5), e = easter(new Date(ms).getUTCFullYear());
  if (ms === e) return ['Easter Sunday', 'Pasqua'];
  if (ms === e + 864e5) return ['Easter Monday', 'Pasquetta'];
  if (md === '06-24' && cityId && cityId !== 'florence') return null;   // San Giovanni is Florence's own holiday
  return FIXED[md] || null;
}

// The day's pick: the best-weighted event with a time, evenings first; ties are broken by the date so it changes day to day.
function choosePick(events, ms) {
  let best = null, bestScore = -1;
  for (const e of events) {
    if (!e.from || e.multi) continue;
    const h = Number(e.from.slice(0, 2)), s = (WEIGHT[e.cat] || 1) * 10 + (h >= 17 && h <= 22 ? 5 : 0) + (e.about ? 2 : 0) + (e.where ? 1 : 0) + (hash(isoDay(ms) + e.id) % 7) / 10;
    if (s > bestScore) { best = e; bestScore = s; }
  }
  return best;
}

// The categories with the most events, as words: "music, theatre and film".
function topCats(events, lang, n = 3) {
  const c = new Map(); for (const e of events) if (e.cat !== 'event') c.set(e.cat, (c.get(e.cat) || 0) + 1);
  return join([...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => CAT[lang][k] || k), lang);
}

// One day's note: { en: [..], it: [..] } with [name](key) links. `which` is 'today' or 'tomorrow'.
function writeDay(input, ms, which, city) {
  const out = { en: [], it: [] }, seed = hash(isoDay(ms)), ev = input.events, n = ev.length + input.more;
  const pick = choosePick(ev, ms), rest = ev.filter((e) => e !== pick && e.cat !== 'film' && e.cat !== 'exhibition');
  const films = ev.filter((e) => e !== pick && e.cat === 'film'), shows = ev.filter((e) => e !== pick && e.cat === 'exhibition');
  const hol = holiday(ms, city.id), cityEn = city.name.en, cityIt = city.name.it || city.name.en;
  for (const lang of ['en', 'it']) {
    const E = (en, it) => (lang === 'it' ? it : en), day = which === 'today' ? E('today', 'oggi') : E('tomorrow', 'domani'), Day = day[0].toUpperCase() + day.slice(1);
    // 1. The day in one line, and my pick (shown alone until "Read more": kept short)
    const p1 = [];
    if (hol) p1.push(E(Day + ' is ' + hol[0] + ', so check opening times before you go.', (which === 'today' ? 'Oggi è ' : 'Domani è ') + hol[1] + ': controlla gli orari prima di uscire.'));
    const cats = topCats(ev, lang);
    if (n >= 15) p1.push(pickOf([E('A full day in ' + cityEn + ': ' + n + ' things on ' + day + (cats ? ', mostly ' + cats : '') + '.', 'Giornata piena a ' + cityIt + ': ' + n + ' appuntamenti ' + day + (cats ? ', soprattutto ' + cats : '') + '.'), E('Plenty on ' + day + ': ' + n + ' listings' + (cats ? ', with ' + cats + ' leading' : '') + '.', 'C’è molto ' + day + ': ' + n + ' appuntamenti' + (cats ? ', in testa ' + cats : '') + '.')], seed));
    else if (n >= 5) p1.push(E(Day + ' there are ' + num(n, 'en') + ' things on' + (cats ? ', including ' + cats : '') + '.', Day + ' ci sono ' + num(n, 'it') + ' appuntamenti' + (cats ? ', tra ' + cats : '') + '.'));
    else if (n >= 1) p1.push(E('A quiet day, with ' + num(n, 'en') + (n === 1 ? ' event' : ' events') + ' listed for ' + day + '.', 'Una giornata tranquilla: ' + (n === 1 ? 'un solo appuntamento' : num(n, 'it') + ' appuntamenti') + ' in programma ' + day + '.'));
    else p1.push(E('Not much is listed for ' + day + ', so the markets and museums are your best bet.', 'Poco in programma ' + day + ': mercati e musei sono la scelta migliore.'));
    if (pick) p1.push(pickOf([E('My pick: ', 'Il mio consiglio: '), E('I’d start with ', 'Io comincerei da ')], seed >> 3) + link(pick, lang) + (place(pick.where) ? E(' at ', ' a ') + place(pick.where) : '') + (pick.from ? (lang === 'it' ? ', alle ' : ', ') + timeOf(pick.from, lang) : '') + '.');
    out[lang].push(p1.join(' '));
    // 2. The rest of the day by time: a few names for the morning, afternoon and evening; then film
    const p2 = [], timed = rest.filter((e) => e.from), allDay = rest.filter((e) => !e.from);
    const parts = [
      [E('In the morning', 'In mattinata'), timed.filter((e) => e.from < '12:00')],
      [E('In the afternoon', 'Nel pomeriggio'), timed.filter((e) => e.from >= '12:00' && e.from < '17:00')],
      [E('In the evening', 'In serata'), timed.filter((e) => e.from >= '17:00')]
    ];
    for (const [label, list] of parts) if (list.length) p2.push(label + ', ' + join(list.slice(0, 3).map((x) => withWhen(x, lang)), lang) + (list.length > 3 ? E(', among others', ', e non solo') : '') + '.');
    if (allDay.length) p2.push(E('Running all day: ', 'Per tutta la giornata: ') + join(allDay.slice(0, 2).map((x) => link(x, lang) + (place(x.where) ? ' (' + place(x.where) + ')' : '')), lang) + '.');
    if (films.length) p2.push(films.length === 1 ? E('For film, ', 'Al cinema, ') + withWhen(films[0], lang) + '.' : E('For film, ' + num(films.length, 'en') + ' screenings, among them ', 'Al cinema, ' + num(films.length, 'it') + ' proiezioni, tra cui ') + join(films.slice(0, 2).map((x) => withWhen(x, lang)), lang) + '.');
    if (p2.length) out[lang].push(p2.join(' '));
    // 3. Markets, free museums and the long exhibitions: one sentence each at most
    const p3 = [], mk = input.markets;
    if (mk.length) p3.push(mk.length === 1 ? E('For markets, there is ', 'Per i mercati c’è ') + link(mk[0], lang) + (mk[0].from ? (lang === 'it' ? ' (dalle ' + mk[0].from + ')' : ' (from ' + timeEn(mk[0].from) + ')') : '') + '.' : E('Markets ' + day + ' include ', 'Tra i mercati di ' + day + ': ') + join(mk.slice(0, 3).map((x) => link(x, lang)), lang) + (mk.length > 3 ? E(', and ' + (mk.length - 3) + ' more', ' e altri ' + (mk.length - 3)) : '') + '.');
    if (input.free_museums.length) p3.push(E('Entry is free ' + day + ' at ', 'Ingresso gratuito ' + day + ' a ') + join(input.free_museums.slice(0, 3).map((x) => link(x, lang)), lang) + '.');
    const ex = [...shows, ...input.exhibitions].slice(0, 2);
    if (ex.length) p3.push(E('And if you have an hour to spare, ' + (ex.length === 1 ? 'there is still ' : 'there are still '), 'E se hai un’ora libera, ' + (ex.length === 1 ? 'c’è ancora ' : 'ci sono ancora ')) + join(ex.map((x) => link(x, lang)), lang) + '.');
    if (p3.length) out[lang].push(p3.join(' '));
  }
  return out;
}

// The weekly letter for the seven days starting at `t0`: { en/it: { intro, days[7], also } }.
// `rolling` (the home page's "This week"): the seven days from today, so the intro says "the next seven days".
function writeWeek(days, exhibitions, markets, city, rolling = false) {
  const out = { en: {}, it: {} }, total = days.reduce((s, d) => s + d.events.length + d.more, 0), all = days.flatMap((d) => d.events);
  const busiest = days.reduce((b, d, i) => (d.events.length > days[b].events.length ? i : b), 0);
  const DAYS = { en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], it: ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'] };
  const bd = new Date(days[busiest].ms).getUTCDay(), bus = rolling && busiest === 0 ? { en: 'Today', it: 'oggi' } : rolling && busiest === 1 ? { en: 'Tomorrow', it: 'domani' } : { en: DAYS.en[bd], it: DAYS.it[bd] };
  for (const lang of ['en', 'it']) {
    const E = (en, it) => (lang === 'it' ? it : en), cats = topCats(all, lang);
    out[lang].intro = total
      ? E(total + ' things on in ' + city.name.en + (rolling ? ' over the next seven days' : ' this week') + (cats ? ', mostly ' + cats : '') + '. ' + bus.en + ' is the busiest day.', (city.name.it || city.name.en) + (rolling ? ' nei prossimi sette giorni: ' : ' questa settimana: ') + total + ' appuntamenti' + (cats ? ', soprattutto ' + cats : '') + '. Il giorno più pieno è ' + bus.it + '.')
      : E('A quiet week for events, so it is a good one for markets and museums.', 'Settimana tranquilla per gli eventi: buona per mercati e musei.');
    out[lang].days = days.map((d) => {
      const hol = holiday(d.ms, city.id), pick = choosePick(d.events, d.ms), others = d.events.filter((e) => e !== pick && e.from && !e.multi && e.cat !== 'exhibition');
      const bits = [];
      if (hol) bits.push(E('It’s ' + hol[0] + ': check opening times.', 'È ' + hol[1] + ': controlla gli orari.'));
      if (pick) bits.push(E('My pick: ', 'Il mio consiglio: ') + withWhen(pick, lang) + '.');
      if (others.length) bits.push(E('Also ', 'Poi ') + join(others.slice(0, 2).map((x) => withWhen(x, lang)), lang) + '.');
      if (!pick && !others.length) bits.push(d.events.length ? E('Not much with a set time; ', 'Poco con un orario fisso; ') + link(d.events[0], lang) + E(' runs all day.', ' dura tutto il giorno.') : E('Little listed: a day for markets and museums.', 'Poco in programma: giornata da mercati e musei.'));
      if (d.free_museums.length) bits.push(E('Free entry at ', 'Ingresso gratuito a ') + join(d.free_museums.slice(0, 2).map((x) => link(x, lang)), lang) + '.');
      return bits.join(' ');
    });
    const also = [];
    if (exhibitions.length) also.push(E('All week: ', 'Tutta la settimana: ') + join(exhibitions.slice(0, 3).map((x) => link(x, lang)), lang) + '.');
    if (markets.length) also.push(E('Markets on most days include ', 'Tra i mercati aperti quasi ogni giorno: ') + join(markets.slice(0, 2).map((x) => link(x, lang)), lang) + '.');
    out[lang].also = also.join(' ');
  }
  return out;
}

function create({ listings, city = { id: 'florence', prefix: 'florence', name: { en: 'Florence', it: 'Firenze' } }, log = console, now = () => Date.now() }) {
  const memo = new Map();   // 'today:YYYY-MM-DD' / 'week:YYYY-MM-DD' -> { at, value }
  let lastError = '', lastErrorAt = '', lastWritten = '';   // for the admin page
  const cached = (key, build) => {
    const m = memo.get(key);
    if (m && now() - m.at < MEMO_MS) return m.value;
    let value = null;
    try { value = build(); lastWritten = new Date(now()).toISOString(); lastError = ''; }
    catch (err) { lastError = String(err && err.message || err).slice(0, 300); lastErrorAt = new Date(now()).toISOString(); log.warn('Daily note for ' + city.name.en + ' failed: ' + lastError); }
    if (memo.size > 20) memo.clear();
    memo.set(key, { at: now(), value });
    return value;
  };

  function note(list, ms, which) {
    const input = collect(list, ms);
    if (!input.events.length && !input.markets.length) return null;
    const refs = {}, w = writeDay(input, ms, which, city), en = tidy(w.en, input.byKey, refs), it = tidy(w.it, input.byKey, refs);
    return en.length && it.length ? { day: isoDay(ms), which, en, it, refs } : null;
  }

  // Seven days from `t0`, written as a letter: { en/it: { intro, days[7], also }, refs }, or null when there are no listings.
  function week(t0, rolling) {
    const list = listings() || [];
    if (!list.length) return null;
    const ctx = { keyOf: new Map(), byKey: new Map() }, days = [];
    let exhibitions = [], markets = [];
    for (let i = 0; i < 7; i++) {
      const ms = t0 + i * 864e5, c = collect(list, ms, ctx);
      days.push({ ms, events: c.events, more: c.more, free_museums: c.free_museums });
      if (i === 0) exhibitions = c.exhibitions;
      if (i === 0) markets = c.markets.filter((m) => list.some((x) => x.id === m.id && (x.schedules || []).some((s) => Array.isArray(s.days) && s.days.length >= 5)));   // the everyday ones
    }
    const w = writeWeek(days, exhibitions, markets, city, rolling), refs = {}, one = (v) => tidy([v], ctx.byKey, refs)[0] || '';
    const side = (x) => ({ intro: one(x.intro), days: x.days.map(one), also: one(x.also) });
    return { en: side(w.en), it: side(w.it), refs };
  }

  // Today's note for the page, or null, with tomorrow's as .tomorrow and the seven days from today as .week
  // ({ from, en/it: { intro, days[7], also }, refs }; days[0] is today).
  function today() {
    const t0 = romeToday();
    return cached('today:' + isoDay(t0), () => {
      const list = listings() || [];
      if (!list.length) return null;
      const t = note(list, t0, 'today'), tm = note(list, t0 + 864e5, 'tomorrow'), w = week(t0, true), wk = w && w.en.intro ? { from: isoDay(t0), ...w } : null;
      if (!t && !tm && !wk) return null;
      const base = t || { day: isoDay(t0), en: [], it: [], refs: {} };
      return { ...base, ...(tm ? { tomorrow: tm } : {}), ...(wk ? { week: wk } : {}) };
    });
  }

  // This week's letter (Monday to Sunday of the current week), or null when there are no listings.
  const mondayOf = (ms) => ms - ((new Date(ms).getUTCDay() + 6) % 7) * 864e5;
  function weekLetter() {
    const t0 = mondayOf(romeToday()), wk = isoDay(t0);
    return cached('week:' + wk, () => { const w = week(t0, false); return w && { week: wk, at: new Date(now()).toISOString(), ...w }; });
  }

  // Called after each feed refresh: the next request builds the notes from the new listings.
  async function ensure() { memo.clear(); return { rebuilt: true }; }

  // For the admin page.
  function status() {
    const t = today();
    return { enabled: true, builtIn: true, today: !!(t && t.en.length), tomorrow: !!(t && t.tomorrow), lastWritten, lastError, lastErrorAt: lastError ? lastErrorAt : '' };
  }

  return { enabled: true, ensure, today, status, weekLetter };
}

module.exports = { create, collect, tidy, writeDay, writeWeek, holiday };
