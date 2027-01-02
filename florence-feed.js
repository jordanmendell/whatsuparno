// Pulls Florence events from iCal (.ics) feeds, RSS/Atom feeds with event dates, and web pages that embed schema.org Event data (JSON-LD),
// on a timer, and saves them to data/florence-feed.json. No dependencies. Sources live in data/florence-sources.json (see florence-sources.default.json).
// A source is { name, url, type: 'auto' | 'ics' | 'rss' | 'jsonld', kind?: 'event', category?, months? }; 'auto' (the default) looks at what the address returns.
// A source URL may contain {YYYY-MM}; it is fetched for this month and the months after, enough to cover HORIZON_DAYS (or `months` if that is more, up to 7).
const TZ = 'Europe/Rome';
// Readers for the other cities' sites, by source type (mentelocale.it serves Venice and Milan; amsterdam-feed.js has Amsterdam's).
const CITY_READERS = { ...require('./rome-feed').READERS, ...require('./venice-feed').READERS, ...require('./milan-feed').READERS, ...require('./mentelocale-feed').READERS, ...require('./amsterdam-feed').READERS };

function romeParts(ms) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms))) p[x.type] = x.value;
  return { date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute };
}
// How far ahead events are kept: about six months, so the month view has something to show past the next few weeks.
const HORIZON_DAYS = 180;
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const unesc = (s) => String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

// "20261212T190000Z" (UTC), "20261212T190000" (local wall time) or "20261212" (all day).
function icsWhen(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(value || '').trim());
  if (!m) return null;
  if (m[4] === undefined || /VALUE=DATE(?!-)/i.test(params || '')) return { date: m[1] + '-' + m[2] + '-' + m[3], time: '', allDay: true };
  if (m[7]) return { ...romeParts(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])), allDay: false };
  return { date: m[1] + '-' + m[2] + '-' + m[3], time: m[4] + ':' + m[5], allDay: false };
}

function parseIcs(text) {
  const lines = String(text || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const out = []; let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.title && cur.start) {
        let endDate = cur.start.date, to = '';
        if (cur.end) {
          endDate = cur.end.allDay ? addDays(cur.end.date, -1) : cur.end.date;
          if (endDate < cur.start.date) endDate = cur.start.date;
          if (!cur.end.allDay && cur.end.date === cur.start.date) to = cur.end.time;
        }
        out.push({ uid: cur.uid || (cur.title + cur.start.date), title: cur.title, date: cur.start.date, endDate, from: cur.start.time, to, where: cur.where || '', url: cur.url || '' });
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const head = line.slice(0, i), val = line.slice(i + 1), semi = head.indexOf(';');
    const name = (semi < 0 ? head : head.slice(0, semi)).toUpperCase(), params = semi < 0 ? '' : head.slice(semi + 1);
    if (name === 'SUMMARY') cur.title = unesc(val).slice(0, 120);
    else if (name === 'UID') cur.uid = val.trim().slice(0, 200);
    else if (name === 'LOCATION') cur.where = unesc(val).replace(/\s*\n\s*/g, ', ').slice(0, 160);
    else if (name === 'URL') { const u = val.trim(); if (/^https?:\/\//i.test(u)) cur.url = u.slice(0, 500); }
    else if (name === 'DTSTART') cur.start = icsWhen(val, params);
    else if (name === 'DTEND') cur.end = icsWhen(val, params);
  }
  return out;
}

// ---- web pages with schema.org Event data -------------------------------------------------------------------------------------------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
// Same entity table as decode0 below, so &rsquo; &lsquo; and the accented letters come out right in feed titles and venues too.
const decode = (v) => decode0(v == null ? '' : v).replace(/\s+/g, ' ').trim();
const CATEGORY = [[/Theat|Play|Opera|Ballet|Dance/i, 'theatre'], [/Music|Concert/i, 'music'], [/Exhibition|Visual|Museum/i, 'exhibition'], [/Screening|Film|Movie/i, 'film'], [/Festival/i, 'festival']];
const typesOf = (n) => [].concat(n && n['@type'] || []).map(String);
const isEvent = (n) => typesOf(n).some((t) => /(^|[:/])(\w*Event|Festival)$/.test(t));
// An ISO date-time: with an offset or Z it is converted to Florence time, without one the wall time is taken as it is.
function isoWhen(v) {
  const t = String(v || '').trim();
  let m = /^(\d{4}-\d{2}-\d{2})$/.exec(t); if (m) return { date: m[1], time: '', allDay: true };
  m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(t); if (!m) return null;
  if (m[4]) { const ms = Date.parse(t.length > 16 && !/Z|[+-]\d{2}:\d{2}$/.test(t) ? t.replace(/([+-]\d{2})(\d{2})$/, '$1:$2') : t); return Number.isFinite(ms) ? { ...romeParts(ms), allDay: false } : null; }
  return { date: m[1], time: m[2] + ':' + m[3], allDay: false };
}
function placeOf(loc) {
  const l = [].concat(loc || [])[0]; if (!l) return '';
  if (typeof l === 'string') return decode(l).slice(0, 160);
  const a = l.address, street = typeof a === 'string' ? a : a && [a.streetAddress, a.addressLocality].filter(Boolean).join(', ');
  return decode([l.name, street].filter(Boolean).join(', ')).slice(0, 160);
}
function jsonLdEvents(html) {
  const out = [], re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi; let m;
  const walk = (n, depth) => {
    if (!n || depth > 6 || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (const x of n.slice(0, 400)) walk(x, depth + 1); return; }
    if (isEvent(n)) {
      const start = isoWhen(n.startDate), title = decode(n.name).slice(0, 120);
      if (title && start) {
        const end = isoWhen(n.endDate); let endDate = start.date, to = '';
        if (end) { endDate = end.date; if (endDate < start.date) endDate = start.date; if (!end.allDay && end.date === start.date) to = end.time; }
        const url = typeof n.url === 'string' && /^https?:\/\//i.test(n.url) ? n.url.slice(0, 500) : '';
        const category = (CATEGORY.find(([r]) => typesOf(n).some((t) => r.test(t))) || [])[1] || '';
        out.push({ uid: String(n['@id'] || url || title + start.date).slice(0, 200), title, date: start.date, endDate, from: start.time, to, where: placeOf(n.location), url, category });
      }
    }
    for (const k of ['@graph', 'itemListElement', 'item', 'subEvent', 'event', 'events', 'mainEntity']) if (n[k]) walk(n[k], depth + 1);
  };
  while ((m = re.exec(html))) { try { walk(JSON.parse(m[1].trim()), 0); } catch { /* a broken block is skipped */ } }
  return out;
}

// ---- RSS / Atom: only items that carry an event date of their own (a publication date is not when the event happens) ------------------
function rssEvents(xml) {
  const out = [], items = String(xml).match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || [];
  const tag = (blk, names) => { for (const n of names) { const m = new RegExp('<' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + n + '>', 'i').exec(blk); if (m) return decode(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')); } return ''; };
  for (const it of items.slice(0, 400)) {
    const title = tag(it, ['title']).slice(0, 120), when = isoWhen(tag(it, ['ev:startdate', 'event:startdate', 'xcal:dtstart', 'startDate', 'dtstart']));
    if (!title || !when) continue;
    const end = isoWhen(tag(it, ['ev:enddate', 'event:enddate', 'xcal:dtend', 'endDate', 'dtend']));
    let link = tag(it, ['link']); if (!link) { const m = /<link[^>]+href=(["'])(.*?)\1/i.exec(it); link = m ? decode(m[2]) : ''; }
    out.push({ uid: (link || title + when.date).slice(0, 200), title, date: when.date, endDate: end && end.date >= when.date ? end.date : when.date, from: when.time, to: end && end.date === when.date && !end.allDay ? end.time : '', where: tag(it, ['ev:location', 'event:location', 'xcal:location', 'location']).slice(0, 160), url: /^https?:\/\//i.test(link) ? link.slice(0, 500) : '', category: '' });
  }
  return out;
}


// A short plain-text description from page markup: tags removed, entities decoded, cut at a sentence or word to about 400 characters.
function shortText(markup, max = 400) {
  let t = decode0(decode0(String(markup || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|div|li|h\d)>/gi, ' ').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ''))).replace(/\*/g, '').replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
  if (t.length < 90 && /visit the website|please visit|to be defin|programma da definire|per informazioni/i.test(t)) return '';   // filler, not a description
  if (t.length <= max) return t;
  const cut = t.slice(0, max), dot = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return dot > max * 0.5 ? cut.slice(0, dot + 1) : cut.replace(/\s+\S*$/, '') + '…';
}

// Which neighbourhood chip a venue belongs to, by name. Venues not listed stay untagged (they still show, just not under an area chip).
const AREA_BY_VENUE = [
  [/niccolini|ricasoli|strozzi|palazzo vecchio|signoria|repubblica|duomo|uffizi|accademia|san marco|san carlo dei lombardi|orsanmichele|bargello/i, 'centro'],
  [/medici riccardi|san lorenzo|mercato centrale|cappelle medicee/i, 'lorenzo'],
  [/pergola|san filippo neri|gherardesca|four seasons|innocenti|santissima annunziata|sant'?\s*ambrogio|borgo pinti/i, 'ambrogio'],
  [/santa croce|teatro verdi|le murate|murate|ghibellina|museo horne|bardini/i, 'croce'],
  [/santo spirito|pitti|boboli|goldoni|cestello|carmine|brancacci|oltrarno|lungarno guicciardini|lanfredini/i, 'spirito'],
  [/ognissanti|french institute|institut fran|lungarno vespucci/i, 'ognissanti'],
  [/cascine|manifattura tabacchi|teatro del maggio|vittorio gui|teatro dell.opera|teatro puccini|novoli|porta al prato/i, 'cascine'],
  [/fortezza da basso/i, 'fortezza']
];
// Curly apostrophes and accents match the plain ones, so a venue written Sant’Ambrogio still lands in Sant'Ambrogio.
const areaOf = (where) => { const w = String(where || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'"); const m = AREA_BY_VENUE.find(([r]) => r.test(w)); return m ? m[1] : ''; };

// "from € 5.25 to € 28.00", "€ 20.00", "€13,00", "Free admission", "Ingresso libero": the first price line, in cents. Nothing when no price is stated.
function parsePrice(lines) {
  const cents = (v) => Math.round(parseFloat(String(v).replace(/\./g, '').replace(',', '.').replace(/^(\d+)$/, '$1')) * 100);
  const num = (str) => { const m = []; for (const x of String(str).matchAll(/€\s*(\d{1,3}(?:[.,]\d{1,2})?|\d+)/g)) { const raw = x[1], v = /[.,]\d{1,2}$/.test(raw) ? parseFloat(raw.replace(',', '.')) : parseFloat(raw); if (Number.isFinite(v)) m.push(Math.round(v * 100)); } return m; };
  for (const l of lines) {
    const n = num(l);
    if (n.length) return n.length > 1 && /\b(to|a|fino)\b/i.test(l) ? { priceMin: Math.min(...n.slice(0, 2)), priceMax: Math.max(...n.slice(0, 2)) } : { priceMin: n[0], priceMax: n[0] };
    if (/free|libero|gratuit|gratis/i.test(l)) return { priceMin: 0, priceMax: 0 };
  }
  return {};
}

// ---- Destination Florence (the city's tourism site): no feed or markup, so read its event list and each event's "When / Where" blocks --------
const isDF = (src) => src.type === 'destinationflorence' || (!src.type || src.type === 'auto') && /^https?:\/\/(www\.)?destinationflorence\.com\//i.test(src.url || '');
const dmy = (v) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(v || '').trim()); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
const pageLines = (h) => decode0(decode0(String(h).replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '\n'))).split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
const decode0 = (v) => String(v).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => { if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return m; } } return ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : /^[a-z](acute|grave|tilde|circ|uml|cedil)$/i.test(e) ? e[0].normalize('NFC') && ({ acute: '\u0301', grave: '\u0300', tilde: '\u0303', circ: '\u0302', uml: '\u0308', cedil: '\u0327' }[e.slice(1).toLowerCase()] ? (e[0] + { acute: '\u0301', grave: '\u0300', tilde: '\u0303', circ: '\u0302', uml: '\u0308', cedil: '\u0327' }[e.slice(1).toLowerCase()]).normalize('NFC') : m) : ({ agrave: 'à', egrave: 'è', eacute: 'é', igrave: 'ì', ograve: 'ò', ugrave: 'ù', rsquo: '’', bull: '·', middot: '·', laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', hellip: '…', lsquo: '‘', ndash: '–', mdash: '—', euro: '€' }[e.toLowerCase()] || m); });
const DF_CAT = [[/classical|opera|ballet|rock|jazz|pop|music|dance/i, 'music'], [/theatre|theater/i, 'theatre'], [/exhibition/i, 'exhibition'], [/film/i, 'film'], [/reading|conference|opening|tour|workshop/i, 'talks'], [/festival|fair|market|folk/i, 'festival']];
function dfCategory(label) { const m = DF_CAT.find(([r]) => r.test(label || '')); return m ? m[1] : ''; }
function dfListing(html) {
  const out = [];
  for (const m of String(html).matchAll(/<article class="list-teaser[\s\S]*?<\/article>/g)) {
    const a = m[0], u = /href="(\/[a-z]{2}\/(?:events|eventi)\/[^"#?]+)"/.exec(a); if (!u) continue;
    const label = decode0((/field__item">([^<]+)</.exec(a) || [])[1] || '');
    out.push({ path: u[1], start: dmy(((/event-date"><strong>(?:From|Dal|Du|Desde|Ab)\s*([^<]*)/i.exec(a)) || [])[1]), label });
  }
  return out;
}
function dfDetail(html, fallback) {
  const lines = pageLines(html), h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html), pageTitle = h1 ? decode0(decode0(h1[1].replace(/<[^>]+>/g, ' '))).replace(/\s+/g, ' ').trim() : fallback.title || '';
  const cats = new Set([fallback.label, 'Other events', 'Special Openings, tours and workshops', 'Exhibitions', 'Theatre', 'Markets, fairs', 'Folk traditions', 'Film festival', 'Readings, Conferences, Meetings', 'Classical music, opera and ballet', 'Rock, jazz, pop, ethnic music, Modern dance'].filter(Boolean));
  const out = [], di = String(html).indexOf('field--name-field-description'), pageDesc = di < 0 ? '' : shortText(String(html).slice(di, di + 6000).split('field--name-field-photo-credit')[0].replace(/^[^>]*>/, ''));
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== 'When' || !lines[i + 1]) continue;
    const [a, b] = lines[i + 1].split(/\s+-\s+/), date = dmy(a), endDate = b ? dmy(b) : date; if (!date || !endDate) continue;
    let from = '', to = '', where = '', j = i + 2;
    for (; j < lines.length && j < i + 8 && lines[j] !== 'Where'; j++) { const t = /(\d{1,2}[:.]\d{2})\s*-\s*(\d{1,2}[:.]\d{2})/.exec(lines[j]) || /^(?:from|dalle|alle|ore)?\s*(\d{1,2}[:.]\d{2})$/i.exec(lines[j]); if (t) { from = t[1].replace('.', ':').padStart(5, '0'); to = (t[2] || '').replace('.', ':').padStart(t[2] ? 5 : 0, '0'); break; } }
    let pr = {};
    for (let k = i + 2; k < lines.length && k < i + 14; k++) if (lines[k] === 'Where') { where = (lines[k + 1] || '').slice(0, 160); const pi = lines.slice(i + 2, k).indexOf('Prices'); if (pi >= 0) pr = parsePrice(lines.slice(i + 3 + pi, k).slice(0, 1)); break; }
    let title = pageTitle, category = dfCategory(fallback.label), k = i - 1, subDesc = '';
    while (k > 0 && i - k < 6 && cats.has(lines[k])) k--;
    if (k < i - 1 && lines[k].length < 160 && !cats.has(lines[k])) { title = lines[k]; category = dfCategory(lines[i - 1]) || dfCategory(lines[k + 1]) || category; }
    else for (let q = i - 1; q > Math.max(1, i - 40); q--) if (cats.has(lines[q]) && !cats.has(lines[q - 1]) && lines[q - 1].length < 140) { title = lines[q - 1]; category = dfCategory(lines[q]) || category; subDesc = lines.slice(q + 1, i).filter((l) => !cats.has(l)).join(' '); break; }
    out.push({ title: title.slice(0, 120), date, endDate: endDate < date ? date : endDate, from, to, where, category, desc: subDesc ? shortText(subDesc) : pageDesc, ...pr, ...(/market|fair/i.test(fallback.label || '') || /market|fair/i.test(title) ? { kind: 'market' } : {}) });
  }
  return out;
}
async function dfEvents(src, now) {
  const origin = new URL(src.url).origin, listUrl = /\/events/.test(src.url) ? src.url.split('?')[0] : origin + '/en/events', seen = new Map();
  for (let p = 0; p < 30; p++) {
    // Only the first page has to load: a later page that fails (a 404 past the last page, a slow reply) ends the list there instead of losing the whole source.
    let html; try { html = await fetchText(listUrl + '?page=' + p); } catch (e) { if (!p) throw e; break; }
    const items = dfListing(html); let fresh = 0;
    for (const it of items) if (!seen.has(it.path)) { seen.set(it.path, it); fresh++; }
    if (!fresh) break;
  }
  const todayIso = romeParts(now.getTime()).date, list = [...seen.values()].filter((x) => !x.start || x.start <= addDays(todayIso, HORIZON_DAYS + 10)), out = [];
  for (let i = 0; i < list.length; i += 4) {
    await Promise.all(list.slice(i, i + 4).map(async (it) => {
      try { for (const e of dfDetail(await fetchText(origin + it.path), it)) out.push({ ...e, uid: (origin + it.path + '|' + e.title + e.date).slice(0, 200), url: origin + it.path }); } catch { /* one broken page does not stop the rest */ }
    }));
  }
  return out;
}

// ---- FirenzeOnStage (Teatro Niccolini's season page): cards with "11 DICEMBRE ore 21:00", no year; a card marked "E ALTRE REPLICHE" lists its other dates on its own page ----
const isFOS = (src) => src.type === 'firenzeonstage' || (!src.type || src.type === 'auto') && /^https?:\/\/(www\.)?firenzeonstage\.com\//i.test(src.url || '');
const IT_MONTHS = { gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12 };
// Cards give no year: take the first year in which the date is not more than 60 days in the past.
function itDate(day, month, year, todayIso) {
  const mo = IT_MONTHS[String(month || '').toLowerCase()]; if (!mo) return '';
  const pad = (n) => String(n).padStart(2, '0'), y0 = +String(todayIso).slice(0, 4);
  if (year) return year + '-' + pad(mo) + '-' + pad(+day);
  for (const y of [y0, y0 + 1]) { const d = y + '-' + pad(mo) + '-' + pad(+day); if (d >= addDays(todayIso, -60)) return d; }
  return '';
}
const fosCategory = (title) => /concert|violoncell|pianofort|violin|quartett|cuarteto|quartet|trio\b|duo\b|orchestra|music|jazz|singalong|canto|recital|ballet|danza|opera/i.test(title) ? 'music' : 'theatre';
function fosCards(html, todayIso) {
  const out = [];
  for (const chunk of String(html).split('data-elementor-type="loop-item"').slice(1)) {
    const when = /elementor-shortcode">\s*(\d{1,2})\s+([A-Za-zÀ-ÿ]+)\s+ore\s+(\d{1,2}[:.]\d{2})([^<]*)</i.exec(chunk), h2 = /<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(chunk), link = /href="(https:\/\/[^"]*\/evento\/[^"]+)"/i.exec(chunk);
    if (!when || !h2) continue;
    const date = itDate(when[1], when[2], '', todayIso); if (!date) continue;
    const venue = /fos-card-venue[\s\S]*?elementor-shortcode">\s*([^<]+?)\s*</i.exec(chunk), title = decode0(decode0(h2[1].replace(/<[^>]+>/g, ' '))).replace(/\s+/g, ' ').trim();
    out.push({ title: title.slice(0, 120), date, endDate: date, from: when[3].replace('.', ':').padStart(5, '0'), to: '', where: venue ? decode0(venue[1]).slice(0, 160) : '', url: link ? link[1] : '', category: fosCategory(title + ' ' + (link ? link[1] : '')), more: /repliche/i.test(when[4]) });
  }
  return out;
}
// "Lo Spettacolo": the paragraphs under that heading, up to the next heading (STORIA and so on).
function fosDesc(html) {
  const i = String(html).search(/>\s*Lo Spettacolo\s*</i); if (i < 0) return '';
  const rest = String(html).slice(i).replace(/^[^>]*>[^<]*<\/h\d>/i, ''), end = rest.search(/<h[1-6][\s>]/i);
  return shortText(end < 0 ? rest.slice(0, 5000) : rest.slice(0, end));
}
// "Prossime Repliche" on an event page: date lines ("31 DICEMBRE 2026") each followed by a time line.
function fosReplicas(html) {
  const lines = pageLines(html), i = lines.findIndex((l) => /^Prossime Repliche$/i.test(l)), out = [];
  if (i < 0) return out;
  for (let k = i + 1; k < lines.length - 1 && k < i + 40; k++) {
    if (/^Prossimi Spettacoli$/i.test(lines[k])) break;
    const d = /^(\d{1,2})\s+([A-Za-zÀ-ÿ]+)\s+(\d{4})$/.exec(lines[k]), t = /^(\d{1,2}[:.]\d{2})$/.exec(lines[k + 1] || '');
    if (d && t) { const date = itDate(d[1], d[2], d[3], ''); if (date) out.push({ date, from: t[1].replace('.', ':').padStart(5, '0') }); }
  }
  return out;
}
async function fosEvents(src, now) {
  const base = src.url.split('?')[0], todayIso = romeParts(now.getTime()).date, out = [], seen = new Set();
  for (let p = 1; p <= 25; p++) {
    let html; try { html = await fetchText(p === 1 ? base : base + '?e-page-328950d=' + p); } catch (e) { if (p === 1) throw e; break; }   // as above: only page 1 must load
    const cards = fosCards(html, todayIso); let fresh = 0;
    for (const c of cards) { const key = c.url + c.date + c.from; if (seen.has(key)) continue; seen.add(key); fresh++; out.push(c); }
    if (!fresh) break;
  }
  const last = addDays(todayIso, HORIZON_DAYS + 10), pages = new Map();   // one fetch per show page: its description, and its other dates
  for (const url of [...new Set(out.filter((x) => x.url && x.date <= last).map((x) => x.url))].slice(0, 200)) { try { pages.set(url, await fetchText(url)); } catch { /* the card still shows */ } }
  for (const c of out.slice()) {
    const pg = pages.get(c.url); if (!pg) continue;
    c.desc = fosDesc(pg);
    if (!c.more) continue;
    for (const r of fosReplicas(pg)) if (!seen.has(c.url + r.date + r.from)) { seen.add(c.url + r.date + r.from); out.push({ ...c, date: r.date, endDate: r.date, from: r.from, more: false }); }
  }
  return out.map((e) => ({ ...e, uid: (e.url + '|' + e.date + e.from).slice(0, 200) }));
}

// Surf Ventura's own events, read from the bar site's public list (/api/upcoming). Each one links back to its sign-up page there.
// A weekly event comes with its next date and the week after; both are listed.
const isSV = (src) => src.type === 'surfventura';
const svText = (v) => (v && typeof v === 'object') ? (v.en || Object.values(v)[0] || '') : String(v || '');
async function svEvents(src) {
  const origin = new URL(src.url).origin, list = JSON.parse(await fetchText(src.url));
  if (!Array.isArray(list)) throw new Error('not an event list');
  return list.filter((e) => e && e.id && /^\d{4}-\d{2}-\d{2}$/.test(e.nextDate || '') && !e.tbd).map((e) => ({
    uid: 'sv-' + e.id + '-' + e.nextDate, kind: 'bar', title: svText(e.title).slice(0, 120), date: e.nextDate, endDate: e.nextDate,
    from: /^\d{2}:\d{2}$/.test(e.time || '') ? e.time : '', to: '', where: svText(e.location) || 'Surf Ventura, Via Ser Ventura Monachi 21',
    url: origin + '/e/' + encodeURIComponent(e.id), desc: shortText(svText(e.description)),
    ...(e.image ? { image: origin + '/uploads/' + encodeURIComponent(e.image) } : {}),
    ...(e.price > 0 ? { priceMin: Math.round(e.price), priceMax: Math.round(e.price) } : {})
  }));
}

// The bar's "Coming soon" events (/api/upcoming/soon): announced, no date yet, only a rough time ("Mid January"). They can't go on a day,
// so they are kept apart (feed.soon) and shown in their own box; once the bar gives one a date it moves to /api/upcoming and onto its day.
async function svSoon(src) {
  const origin = new URL(src.url).origin, list = JSON.parse(await fetchText(src.soonUrl || src.url.replace(/\/?$/, '/soon')));
  if (!Array.isArray(list)) throw new Error('not an event list');
  return list.filter((e) => e && e.id && svText(e.title)).slice(0, 12).map((e) => ({
    uid: 'sv-soon-' + e.id, title: svText(e.title).slice(0, 120), note: svText(e.note).slice(0, 40),
    where: svText(e.location) || 'Surf Ventura, Via Ser Ventura Monachi 21', url: origin + '/e/' + encodeURIComponent(e.id), desc: shortText(svText(e.description)),
    ...(e.image ? { image: origin + '/uploads/' + encodeURIComponent(e.image) } : {})
  }));
}

// ---- arte.it (calendario-arte/<city>): the city's current art exhibitions, "Dal 24 Novembre 2026 al 28 Febbraio 2027", venue after "Firenze |" ----
const isArte = (src) => src.type === 'artecalendario' || (!src.type || src.type === 'auto') && /^https?:\/\/(www\.)?arte\.it\/calendario-arte\//i.test(src.url || '');
function arteListing(html, origin, todayIso) {
  const body = String(html), at = body.indexOf('id="tutte-le-mostre"'), out = [];
  for (const m of (at < 0 ? '' : body.slice(at)).matchAll(/<li class="clearfix">([\s\S]*?)<\/li>/g)) {
    const a = m[1], href = /href="([^"]+)"/.exec(a), title = /<h2>([\s\S]*?)<\/h2>/.exec(a);
    const when = /class="data">\s*(?:Dal\s+)?(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s+al\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i.exec(a);
    if (!href || !title || !when) continue;
    const date = itDate(when[1], when[2], when[3], todayIso), endDate = itDate(when[4], when[5], when[6], todayIso); if (!date || !endDate) continue;
    const occ = /class="occhiello">([\s\S]*?)<\/span>\s*<span class="title/.exec(a), where = occ ? decode0(occ[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').replace(/^\s*[^|]*\|\s*/, '').trim() : '';
    const sum = /class="sommario">([\s\S]*?)<\/span>/.exec(a), url = new URL(href[1], origin).href;
    out.push({ uid: url.slice(0, 200), title: decode0(title[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 120), date, endDate, from: '', to: '', where: where.slice(0, 160), url, category: 'exhibition', long: true, desc: sum ? shortText(decode0(decode0(sum[1].replace(/<[^>]+>/g, ' ')))) : '' });
  }
  return out;
}
// Each show's own page carries the press text (the list often has no summary at all, e.g. Palazzo Strozzi's shows).
function arteDetail(html) {
  const s = String(html), at = s.search(/<!--\s*<span class="lato">Comunicato Stampa:<\/span>\s*-->/i); if (at < 0) return '';
  const end = s.slice(at).search(/<\/div>/i);
  return end < 0 ? '' : shortText(s.slice(at, at + end).replace(/<!--[\s\S]*?-->/g, ''));
}
// `known` maps a show's page to the text already read from it on an earlier run, so each page is fetched once, not on every refresh.
async function arteEvents(src, now, known = new Map()) {
  const out = arteListing(await fetchText(src.url), new URL(src.url).origin, romeParts(now.getTime()).date);
  let fetched = 0;
  for (const e of out) {
    if (known.has(e.url)) { const d = known.get(e.url); if (d) e.desc = d; e.pageDesc = true; continue; }
    if (fetched >= 40) continue;
    fetched++;
    try { const d = arteDetail(await fetchText(e.url)); if (d) e.desc = d; e.pageDesc = true; } catch { /* the list's own summary, if any, still shows; tried again next run */ }
  }
  return out;
}

// ---- Cinema La Compagnia (/programma/?date=YYYYMMDD): a week per page, a tab per day ("13/12/2026"), each screening with its hour, title and notes ----
const isCLC = (src) => src.type === 'lacompagnia' || (!src.type || src.type === 'auto') && /^https?:\/\/(www\.)?cinemalacompagnia\.it\//i.test(src.url || '');
function clcProgramme(html, origin) {
  const s = String(html), day = new Map(), out = [], seen = new Set();
  for (const m of s.matchAll(/data-id="#(\d+)"[^>]*>\s*<h4[^>]*>[^<]*<\/h4>\s*<h3 class="date">(\d{2})\/(\d{2})\/(\d{4})</g)) day.set(m[1], m[4] + '-' + m[3] + '-' + m[2]);
  const parts = s.split(/<div class="tab\s+w-100" id="(\d+)">/);
  for (let k = 1; k < parts.length; k += 2) {
    const date = day.get(parts[k]); if (!date) continue;
    for (const b of parts[k + 1].split(/<div class="hour">/).slice(1)) {
      const hour = /^(\d{1,2})[:.](\d{2})</.exec(b), title = /class="film_titolo">([\s\S]*?)<\/h3>/.exec(b); if (!hour || !title) continue;
      const from = hour[1].padStart(2, '0') + ':' + hour[2], name = decode0(title[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(); if (!name) continue;
      const key = date + from + name; if (seen.has(key)) continue; seen.add(key);
      const credits = /class="film-credits">([\s\S]*?)<\/p>/.exec(b), syn = /film_sinossi">([\s\S]*?)<\/div>/.exec(b), link = /href="(https?:\/\/(?:www\.)?cinemalacompagnia\.it\/evento\/[^"]+)"/.exec(b);
      const synText = syn ? syn[1].replace(/<p><strong>INGRESSO:[\s\S]*?<\/p>/i, ' ') : '', price = /INGRESSO:\s*<\/strong>\s*€\s*(\d+(?:[.,]\d+)?)/i.exec(b);
      const desc = shortText(decode0((credits ? credits[1] + '. ' : '') + synText).replace(/<[^>]+>/g, ' '));
      const url = link ? link[1].replace(/^http:/, 'https:').replace('//cinemalacompagnia', '//www.cinemalacompagnia') : origin + '/programma/';
      const p = price ? Math.round(parseFloat(price[1].replace(',', '.')) * 100) : undefined;
      out.push({ ...(/concert|filarmonic|orchestra|live (symphony|simphony)/i.test(name) ? { category: 'music' } : {}), uid: ('clc|' + date + '|' + from + '|' + name).slice(0, 200), title: name.slice(0, 120), date, endDate: date, from, to: '', where: 'Cinema La Compagnia, Via Cavour 50r', url, desc, ...(credits && /\bv\.\s?o\.|versione originale|lingua originale|sottotitol/i.test(credits[1]) ? { ov: true } : {}), ...(p ? { priceMin: p, priceMax: p } : {}) });
    }
  }
  return out;
}
async function clcEvents(src, now) {
  const origin = new URL(src.url).origin, out = [];
  for (let w = 0; w < 3; w++) {   // this week and the next two; only the first has to load
    const d = romeParts(now.getTime() + w * 7 * 864e5).date.replace(/-/g, '');
    try { out.push(...clcProgramme(await fetchText(origin + '/programma/?date=' + d), origin)); } catch (e) { if (!w) throw e; }
  }
  return out;
}

// ---- Spazio Alfieri: one WordPress post per day in the Cinema category, dated that day, titled "Fjord, 14.15 (ita) e 21.15 (vos); Radio Praga, 16.45 (ita)" ----
const isAlfieri = (src) => src.type === 'spazioalfieri';
// The post body has a block per screening, headed "CINEMA 15.30 (ita)" (or "16.15 (ita) e 21.00 (vos)"), then the film's credits and plot: keyed by each time it lists.
function alfieriBlurbs(html) {
  const by = new Map(), parts = String(html || '').split(/CINEMA\s+/i).slice(1);
  for (const part of parts) {
    const head = part.slice(0, 80), times = [...head.matchAll(/(\d{1,2})[.:](\d{2})/g)].map((m) => m[1].padStart(2, '0') + ':' + m[2]); if (!times.length) continue;
    const body = part.split(/ACQUISTA BIGLIETTO|<div style="background/i)[0].replace(/^[^<]*<\/strong>/, '');
    const text = shortText(decode0(body.replace(/<br\s*\/?>/gi, '. ').replace(/<\/p>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/^[\s\/()a-z]*?\)\s*/i, ''));
    if (text) for (const t of times) if (!by.has(t)) by.set(t, text);
  }
  return by;
}
// Drops what the card already shows from the start of a plot: stray dots, the time, and the title in capitals.
const alfieriClean = (text, name) => { let t = String(text || '').replace(/^[\s.|]+/, '').replace(/^\d{1,2}[.:]\d{2}\s*(\(\w+\))?\s*/, ''); const up = name.toUpperCase().replace(/[“”"]/g, ''); if (t.replace(/[“”"]/g, '').toUpperCase().startsWith(up)) t = t.slice(t.length - t.replace(/[“”"]/g, '').length + up.length).replace(/^[\s.,|]+/, ''); return t.length > 3 ? t[0].toUpperCase() + t.slice(1) : ''; };
function alfieriPosts(posts, url) {
  const out = [];
  for (const p of Array.isArray(posts) ? posts : []) {
    const date = String(p && p.date || '').slice(0, 10), link = (p && p.link) || url; if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const blurbs = alfieriBlurbs(p.content && p.content.rendered);
    for (const part of decode0(decode0(String(p.title && p.title.rendered || ''))).split(';')) {
      const at = part.search(/,\s*\d{1,2}[.:]\d{2}/); if (at < 1) continue;
      const name = part.slice(0, at).replace(/\s+/g, ' ').trim();
      for (const m of part.slice(at).matchAll(/(\d{1,2})[.:](\d{2})\s*(?:\((\w+)\))?/g)) {
        const from = m[1].padStart(2, '0') + ':' + m[2], ov = /vos|vo|eng|orig/i.test(m[3] || '');
        out.push({ uid: ('alfieri|' + date + '|' + from + '|' + name).slice(0, 200), title: name.slice(0, 120), date, endDate: date, from, to: '', where: 'Spazio Alfieri, Via dell\'Ulivo 6', url: link, desc: alfieriClean(blurbs.get(from), name) || (m[3] ? (ov ? 'Original language with Italian subtitles.' : 'In Italian.') : ''), ...(ov ? { ov: true } : /^ita/i.test(m[3] || '') ? { in_it: true } : {}) });
      }
    }
  }
  return out;
}
async function alfieriEvents(src, now) {
  const origin = new URL(src.url).origin, since = romeParts(now.getTime() - 864e5).date;
  const cats = JSON.parse(await fetchText(origin + '/wp-json/wp/v2/categories?search=cinema&_fields=id,slug')), cat = (Array.isArray(cats) && (cats.find((c) => c.slug === 'cinema') || cats[0]) || {}).id;
  return alfieriPosts(JSON.parse(await fetchText(origin + '/wp-json/wp/v2/posts?per_page=30&_fields=date,link,title,content' + (cat ? '&categories=' + cat : '') + '&after=' + since + 'T00:00:00')), src.url);
}

// ---- Giunti Odeon (/it/cinema): "Programmazione completa", each film with its run "16/12/2026 - 20/12/2026" and one show a night at the time the page gives ----
const isOdeon = (src) => src.type === 'giuntiodeon' || (!src.type || src.type === 'auto') && /^https?:\/\/(www\.)?giuntiodeon\.com\//i.test(src.url || '');
function odeonProgramme(html, origin) {
  const s = String(html).replace(/<script[\s\S]*?<\/script>/gi, ''), at = s.indexOf('Programmazione completa'), body = at < 0 ? s : s.slice(at), out = [], seen = new Set();
  const hm = /inizieranno alle ore\s*(\d{1,2})[.:](\d{2})/i.exec(body), from = hm ? hm[1].padStart(2, '0') + ':' + hm[2] : '21:00';
  const iso = (d) => d.slice(6, 10) + '-' + d.slice(3, 5) + '-' + d.slice(0, 2);
  for (const m of body.matchAll(/(\d{2}\/\d{2}\/\d{4})(?:<!-- -->)?\s*-\s*(?:<!-- -->)?(\d{2}\/\d{2}\/\d{4})[\s\S]{0,300}?<a href="(\/[a-z/]*cinema\/\d+)"><h3[^>]*>([\s\S]*?)<\/h3>/g)) {
    let title = decode0(m[4].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(); const ov = /versione originale/i.test(title);
    title = title.replace(/\s*\((?:versione[^)]*)\)\s*$/i, '').trim(); if (!title) continue;
    const start = iso(m[1]), end = iso(m[2]), url = origin + m[3].replace(/^\/(?!it\/|en\/)/, '/it/');
    for (let d = start, n = 0; d <= end && n < 31; d = addDays(d, 1), n++) {
      const key = d + title; if (seen.has(key)) continue; seen.add(key);
      out.push({ uid: ('odeon|' + d + '|' + title).slice(0, 200), title: title.slice(0, 120), date: d, endDate: d, from, to: '', where: 'Giunti Odeon, Piazza degli Strozzi 2', url, desc: ov ? 'Original language with Italian subtitles.' : /versione italiana/i.test(m[4]) ? 'In Italian.' : '', ...(ov ? { ov: true } : /versione italiana/i.test(m[4]) ? { in_it: true } : {}) });
    }
  }
  return out;
}
// Each film's own page has the plot under the ticket button.
function odeonSynopsis(html) {
  const s = String(html).replace(/<script[\s\S]*?<\/script>/gi, ''), at = s.search(/BIGLIETTI<\/button>/i); if (at < 0) return '';
  const m = /<div class="text-xs md:text-base">([\s\S]*?)<\/div>/.exec(s.slice(at));
  return m ? shortText(decode0(m[1].replace(/<\/p>/gi, ' ').replace(/<[^>]+>/g, ' '))) : '';
}
async function odeonEvents(src) {
  const origin = new URL(src.url).origin, out = odeonProgramme(await fetchText(origin + '/it/cinema'), origin), plot = new Map();
  for (const u of [...new Set(out.map((e) => e.url))].slice(0, 30)) { try { plot.set(u, odeonSynopsis(await fetchText(u))); } catch { /* the listing still shows */ } }
  for (const e of out) if (plot.get(e.url)) e.desc = plot.get(e.url);
  return out;
}

// ---- WordPress sites with Modern Events Calendar (Palazzo Strozzi): the event list from the WordPress API, then each event's own iCal file ----
const isMEC = (src) => src.type === 'mec';
async function mecEvents(src) {
  const origin = new URL(src.url).origin, list = JSON.parse(await fetchText(origin + '/wp-json/wp/v2/mec-events?per_page=100&_fields=id,link,excerpt&orderby=date'));
  if (!Array.isArray(list)) throw new Error('not an event list');
  const out = [];
  for (let i = 0; i < Math.min(list.length, 100); i += 4) {
    await Promise.all(list.slice(i, i + 4).map(async (p) => {
      try {
        const desc = p.excerpt && p.excerpt.rendered ? shortText(decode0(p.excerpt.rendered.replace(/<[^>]+>/g, ' '))) : '';
        for (const e of parseIcs(await fetchText(origin + '/?method=ical&id=' + encodeURIComponent(p.id)))) out.push({ ...e, url: e.url || p.link, desc: e.desc || desc, where: e.where || src.where || '' });
      } catch { /* one broken event does not stop the rest */ }
    }));
  }
  return out;
}

// ---- Villa I Tatti (Harvard, itatti.harvard.edu, a Drupal/OpenScholar site): event lists (upcoming, concerts, Rinascimenti), then each event's own page ----
// The lists give date, hours and place; the event's page gives the text, the full date (multi-day conferences) and whether it is on Zoom or needs sign-up.
// Events that are only online (Zoom, no room) are left out.
const isTatti = (src) => src.type === 'itatti';
const EN_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const ampm = (t) => { const m = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(t || ''); if (!m) return ''; let h = +m[1] % 12; if (/pm/i.test(m[3])) h += 12; return String(h).padStart(2, '0') + ':' + (m[2] || '00'); };
const cleanText = (h) => decode0(decode0(String(h || '').replace(/<[^>]+>/g, ' '))).replace(/\s+/g, ' ').trim();
const TATTI_ADDRESS = 'Villa I Tatti, Via di Vincigliata 26';
// Events closed to the public (students, fellows or staff only) are left out.
const closedEvent = (text) => /\b(students|fellows|appointees|staff|community members)\s+only\b|only (open )?(to|for) (nyu|harvard|i tatti) |not open to the public|riservat[oa] agli studenti/i.test(text);
function tattiListing(html, origin) {
  const out = [];
  for (const m of String(html).matchAll(/<article\b[^>]*class="[^"]*node-event[^"]*"[\s\S]*?<\/article>/g)) {
    const a = m[0], y = /event-year">(\d{4})</.exec(a), mo = /event-start-month">([A-Za-z]{3})/.exec(a), d = /event-start-day">(\d{1,2})</.exec(a);
    const link = /<h1 class="node-title"[\s\S]*?<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(a);
    if (!y || !mo || !d || !link || !EN_MONTHS[mo[1].toLowerCase()]) continue;
    const from = /date-display-start">([^<]+)</.exec(a) || /date-display-single">\s*([^<]*\d(?:am|pm))\s*</i.exec(a), to = /date-display-end">([^<]+)</.exec(a);
    const loc = /field-name-field-event-location[\s\S]*?field-item even">([\s\S]*?)<\/div>/.exec(a);
    const date = y[1] + '-' + String(EN_MONTHS[mo[1].toLowerCase()]).padStart(2, '0') + '-' + d[1].padStart(2, '0');
    out.push({ url: new URL(link[2] && link[1], origin).href, title: cleanText(link[2]).replace(/[:,–-]\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+[a-z]+\s+\d{1,2},\s*\d{4}\s*$/i, '').slice(0, 160), date, endDate: date, from: ampm(from && from[1]), to: ampm(to && to[1]), place: loc ? cleanText(loc[1]) : '' });
  }
  return out;
}
const onlineOnly = (place) => /zoom|online|webinar|livestream|streaming/i.test(place) && !/tatti|villa|hall|via |piazza|chiesa|church|limonaia|istituto|palazzo|firenze|florence|room|sala/i.test(place.replace(/i tatti \/ zoom/i, 'I Tatti'));
function tattiWhere(place) {
  const p = String(place || '').replace(/\s*\/\s*zoom\s*$/i, '').replace(/\s*\(?\s*(and|&|\+)\s*(on\s*)?zoom\s*\)?\s*$/i, '').trim();
  if (!p || /^(villa\s+)?i\s*tatti$/i.test(p)) return TATTI_ADDRESS;
  if (/gould hall|berenson|limonaia|i tatti/i.test(p) && !/via |piazza|istituto|palazzo|kunsthist/i.test(p)) return (p.replace(/,?\s*(villa\s+)?i\s*tatti\s*$/i, '') + ', ' + TATTI_ADDRESS).replace(/^,\s*/, '');
  return p;
}
// The event page: the text (without the image, calendar buttons and image credits), the full date range, and the sign-up / Zoom buttons.
function tattiDetail(html) {
  const s = String(html), body = /field-name-body[\s\S]*?field-item even">([\s\S]*?)(?:<p[^>]*>\s*Add event to calendar|<div class="field field-name-og-vocabulary|<\/article>)/i.exec(s);
  const dateField = /field-name-field-date[\s\S]*?field-items">([\s\S]*?)<\/section>/.exec(s), dates = [];
  for (const m of cleanText(dateField ? dateField[1] : '').matchAll(/([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{4})/g)) { const n = EN_MONTHS[m[1].slice(0, 3).toLowerCase()]; if (n) dates.push(m[3] + '-' + String(n).padStart(2, '0') + '-' + m[2].padStart(2, '0')); }
  let text = body ? body[1].replace(/<div class="event-grid-image-div">[\s\S]*?<\/div>/gi, '').replace(/<div class="same-line">[\s\S]*$/i, '').replace(/<p[^>]*>\s*Image(s)?\s*:[\s\S]*?<\/p>/gi, '').replace(/<!--[\s\S]*?-->/g, '') : '';
  const all = cleanText(body ? body[1] : '');
  return {
    desc: shortText(text.replace(/<\/p>/gi, ' </p>').replace(/<br\s*\/?>/gi, ' · ').replace(/<strong>\s*(\d{1,2}[:.]\d{2})\s*[-–]\s*(\d{1,2}[:.]\d{2})\s*<\/strong>/gi, '$1–$2 ')),
    endDate: dates.length > 1 ? dates[dates.length - 1] : '',
    signUp: /sign[\s-]*up to attend|registration (is )?required|register to attend|registrati|prenotazione/i.test(all),
    invite: /by invitation|invitation only|su invito/i.test(all),
    zoom: /zoom/i.test(all),
    closed: closedEvent(all)
  };
}
async function tattiEvents(src, now, known = new Map()) {
  const origin = new URL(src.url).origin, today = romeParts(now.getTime()).date, byUrl = new Map();
  // Concerts first, so a concert that is also on the general calendar is filed under Music.
  const lists = [...(Array.isArray(src.pages) ? src.pages : []), { url: src.url, category: src.category || 'talks' }];
  let firstErr = null, anyOk = false;
  for (const l of lists) {
    try { for (const e of tattiListing(await fetchText(new URL(l.url, origin).href), origin)) if (e.date >= today && !byUrl.has(e.url)) byUrl.set(e.url, { ...e, category: l.category || 'talks' }); anyOk = true; }
    catch (err) { firstErr = firstErr || err; }
  }
  if (!anyOk) throw firstErr || new Error('no event lists');
  const out = [];
  let fetched = 0;
  for (const e of byUrl.values()) {
    if (onlineOnly(e.place)) continue;
    let d = known.get(e.url);   // what an earlier run read from this event's page
    if (!d && fetched < 30) { fetched++; try { d = tattiDetail(await fetchText(e.url)); } catch { d = null; } }
    if (d && d.closed) continue;
    const notes = [];
    if (d && d.invite) notes.push('By invitation.');
    else if (d && d.signUp) notes.push('In person with sign-up (on I Tatti\'s page).');
    if (/zoom/i.test(e.place) || (d && d.zoom)) notes.push('Also on Zoom.');
    const where = tattiWhere(e.place);
    out.push({ uid: e.url.slice(0, 200), title: e.title, date: e.date, endDate: d && d.endDate > e.date ? d.endDate : e.date, from: e.from, to: e.to, where: where.slice(0, 160), url: e.url, category: /concert|recital/i.test(e.title) ? 'music' : e.category,
      desc: [d && d.desc || '', notes.join(' ')].filter(Boolean).join(' '), ...(d ? { page: d } : {}) });
  }
  return out;
}

// ---- Villa La Pietra (NYU Florence, lapietra.nyu.edu, WordPress): upcoming events from the site's own JSON API, the same query its events page makes ----
// Each event has its text, date, hours, place and an RSVP link, so no page is fetched.
const isLaPietra = (src) => src.type === 'lapietra';
const titleCase = (s) => String(s || '').toLowerCase().replace(/(^|[\s'(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
function laPietraPosts(posts, today) {
  const out = [];
  for (const p of Array.isArray(posts) ? posts : []) {
    const cf = p && p.custom_fields || {}, sd = /^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),\s*(\d{4})$/.exec(String(cf.start_date || '').trim());
    if (!sd || !EN_MONTHS[sd[1].toLowerCase()] || !p.link) continue;
    const date = sd[3] + '-' + String(EN_MONTHS[sd[1].toLowerCase()]).padStart(2, '0') + '-' + sd[2].padStart(2, '0');
    const ed = /^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),\s*(\d{4})$/.exec(String(cf.end_date || '').trim()), endDate = ed && EN_MONTHS[ed[1].toLowerCase()] ? ed[3] + '-' + String(EN_MONTHS[ed[1].toLowerCase()]).padStart(2, '0') + '-' + ed[2].padStart(2, '0') : date;
    if (endDate < today) continue;
    const place = cleanText(cf.location || ''), addr = String(cf.address || '').split(/<br\s*\/?>/i).map(cleanText).filter(Boolean);
    if (onlineOnly(place) && !addr.length || closedEvent(cleanText(p.content))) continue;
    const venue = place ? titleCase(place) : '', street = addr.find((x) => /\d/.test(x) && !/^\d{5}/.test(x)) || '';
    const where = [venue, venue && !/la pietra/i.test(venue) && !addr.some((x) => /la pietra/i.test(x)) && /bolognese,?\s*120/i.test(street) ? 'Villa La Pietra' : '', street].filter(Boolean).join(', ');
    const tags = Object.values(p.terms || {}).flat().map((t) => t && t.name || '').join(' ');
    const text = shortText(p.content || p.excerpt || ''), notes = [];
    if (/by invitation|invitation only|su invito/i.test(cleanText(p.content))) notes.push('By invitation.');
    else if (cf.rsvp_link) notes.push('RSVP required (on NYU\'s events page).');
    if (/zoom|livestream|streaming/i.test(place)) notes.push('Also online.');
    const tm = (t) => /^\d{1,2}[:.]\d{2}$/.test(String(t || '').trim()) ? String(t).trim().replace('.', ':').padStart(5, '0') : ampm(t);
    out.push({ uid: p.link.slice(0, 200), title: cleanText(p.title).slice(0, 160), date, endDate: endDate > date ? endDate : date, from: tm(cf.start_time), to: tm(cf.end_time), where: where.slice(0, 160), url: p.link,
      category: /concert|recital|music|jazz|choir|coro/i.test(p.title + ' ' + tags) ? 'music' : 'talks', desc: [text, notes.join(' ')].filter(Boolean).join(' ') });
  }
  return out;
}
async function laPietraEvents(src, now) {
  const origin = new URL(src.url).origin, since = Math.floor(now.getTime() / 1000) - 86400;
  const q = '/wp-json/posts/?filter[posts_per_page]=100&type=event&filter[orderby]=meta_value_num&filter[meta_key]=start_date&filter[order]=ASC&filter[meta_query][relation]=AND&filter[meta_query][key2]=start_date&filter[meta_query][compare2]=%3E%3D&filter[meta_query][value2]=' + since;
  const posts = JSON.parse(await fetchText(origin + q));
  if (!Array.isArray(posts)) throw new Error('not an event list');
  return laPietraPosts(posts, romeParts(now.getTime()).date);
}

// ---- Florence Literary Society (florenceliterarysociety.com, WordPress): the "Events YYYY" page, one block per event (date heading, title, text, Eventbrite button) ----
// The page gives no time or place, so each event's Eventbrite page (schema.org data) is read once and kept. Events with no Eventbrite page are left out,
// as are online ones. Most workshops are for members only, with membership payable at the door: that is said on the event, not hidden.
const isFLS = (src) => src.type === 'literarysociety';
const flsLines = (html) => decode0(decode0(String(html || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d|span|a)>/gi, '\n').replace(/<[^>]+>/g, ' '))).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
// "Thursday, January 22", "October 3rd", "February 27th-March 1st" → first and last day, in the page's year.
function flsDates(heading, year) {
  const ds = [];
  for (const m of String(heading).matchAll(/\b([A-Z][a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/g)) { const n = EN_MONTHS[m[1].slice(0, 3).toLowerCase()]; if (n) ds.push(year + '-' + String(n).padStart(2, '0') + '-' + m[2].padStart(2, '0')); }
  return ds.length ? { date: ds[0], endDate: ds[ds.length - 1] >= ds[0] ? ds[ds.length - 1] : ds[0] } : null;
}
function flsListing(html, pageUrl) {
  const s = String(html), year = (/<h1 class="entry-title">\s*Events\s+(\d{4})/i.exec(s) || /<title>\s*Events\s+(\d{4})/i.exec(s) || [])[1];
  if (!year) return [];
  const parts = s.split(/<h1 class="wp-block-heading"[^>]*>/i).slice(1), out = [];
  for (const p of parts) {
    const head = cleanText((/^([\s\S]*?)<\/h1>/.exec(p) || [])[1] || ''), when = flsDates(head, year), t = /<h[2-4][^>]*>([\s\S]*?)<\/h[2-4]>/i.exec(p);
    if (!when || !t) continue;
    const body = p.slice(t.index + t[0].length).replace(/<footer[\s\S]*$/i, '').replace(/<\/main>[\s\S]*$/i, '');
    const links = [...body.matchAll(/<a\b[^>]*href="(https:\/\/www\.eventbrite\.[a-z.]+\/e\/[^"?#]+)[^"]*"/gi)].map((m) => m[1]);
    const all = cleanText(body);
    // The text: paragraphs up to the membership / ticket notes and the button.
    const paras = [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => m[1]), keep = [];
    for (const x of paras) { const c = cleanText(x); if (/open only to members|^free ticketed|ticketed event:|^this (first )?fls event|^click (below|here)/i.test(c)) break; if (c) keep.push(x); }
    out.push({ title: cleanText(t[1].replace(/<br\s*\/?>/gi, ' ')).slice(0, 160), ...when, heading: head, ticket: links[0] || '', pageUrl,
      desc: shortText(keep.join(' </p> ')), membersOnly: /open only to members/i.test(all), freeTicket: /free ticket|ticketed event/i.test(all), extraCost: /additional cost/i.test(all), full: /\(full\)|sold out|esaurit/i.test(all) && !links.length });
  }
  return out;
}
// The Eventbrite page: start and end (Florence time), venue, and whether it is online.
function flsTicketPage(html) {
  const e = jsonLdEvents(html)[0];
  if (!e) return null;
  const where = e.where.replace(/,\s*(Firenze|Florence)$/i, (m, c, i, str) => new RegExp(c, 'i').test(str.slice(0, i)) ? '' : m);   // "…, 50123 Firenze, Firenze"
  return { src: '', date: e.date, endDate: e.endDate, from: e.from, to: e.to, where, online: /OnlineEventAttendanceMode/i.test(html) && !/MixedEventAttendanceMode|OfflineEventAttendanceMode/i.test(html) };
}
async function flsEvents(src, now, known = new Map()) {
  const today = romeParts(now.getTime()).date, year = +today.slice(0, 4);
  const first = await fetchText(src.url), pages = [[src.url, first]];
  // The menu has one "Events YYYY" page a year: also read this year's and next year's when they are not the one configured.
  for (const m of first.matchAll(/<a href="([^"]+)"[^>]*>\s*Events\s+(\d{4})\s*<\/a>/gi)) {
    const u = decode0(m[1]);
    if (+m[2] >= year && !pages.some(([x]) => x === u) && pages.length < 3) { try { pages.push([u, await fetchText(u)]); } catch { /* a missing year page is skipped */ } }
  }
  const out = [], seen = new Set();
  let fetched = 0;
  for (const [pageUrl, html] of pages) {
    for (const e of flsListing(html, pageUrl)) {
      if (e.endDate < today || !e.ticket || seen.has(e.ticket)) continue;
      seen.add(e.ticket);
      let d = known.get(e.ticket);
      if (!d && fetched < 15) { fetched++; try { d = flsTicketPage(await fetchText(e.ticket)); if (d) d.src = e.ticket; } catch { d = null; } }
      if (!d || d.online || !d.from) continue;   // no time or place to show, or online only
      const notes = [];
      if (e.membersOnly) notes.push('Members only: free for Florence Literary Society members; membership (€40) can be paid at the event. Sign-up on Eventbrite.');
      else if (e.freeTicket) notes.push('Free, ticket required (on Eventbrite).');
      if (e.extraCost) notes.push('Extra cost on top of membership.');
      out.push({ uid: e.ticket.slice(0, 200), title: e.title, date: d.date || e.date, endDate: d.endDate > (d.date || e.date) ? d.endDate : d.date || e.date, from: d.from, to: d.to, where: (d.where || '').slice(0, 160), url: e.ticket, category: src.category || 'talks',
        desc: [e.desc, notes.join(' ')].filter(Boolean).join(' '), page: d });
    }
  }
  return out;
}

// ---- Florence Leadership Academy (florenceleadershipacademy.com, WordPress/Elementor): event cards on /events/, then each event's own page ----
// The card gives the date and hours; the event's page gives the venue, ages, fee and registration, read once and kept. "Coming soon" dates have no page and are left out.
const isFLA = (src) => src.type === 'leadershipacademy';
// "November 18, 2026 from 6:30 pm to 9:45 pm", "May 21st, 2025 from 6:30 PM - 10:30 PM", "October 4th, 2024 from 6:30pm-10:30pm"
function flaWhen(text) {
  const m = /([A-Z][a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,\s*(\d{4})(.*)$/i.exec(String(text || '').trim()), n = m && EN_MONTHS[m[1].slice(0, 3).toLowerCase()];
  if (!n) return null;
  const times = [...m[4].matchAll(/\d{1,2}(?::\d{2})?\s*(?:am|pm)/gi)].map((x) => ampm(x[0]));
  return { date: m[3] + '-' + String(n).padStart(2, '0') + '-' + m[2].padStart(2, '0'), from: times[0] || '', to: times[1] || '' };
}
function flaListing(html) {
  const out = [];
  for (const m of String(html).matchAll(/<h4 class="elementor-heading-title[^"]*">([^<]+)<\/h4>[\s\S]{0,600}?<h2 class="elementor-heading-title[^"]*"><a href="([^"]+)">([\s\S]*?)<\/a><\/h2>([\s\S]{0,1500}?)View Event/g)) {
    const w = flaWhen(decode0(m[1])), sum = /<p>([\s\S]*?)(?:<\/p>|<\/span>)/i.exec(m[4]);
    if (w) out.push({ url: decode0(m[2]), title: cleanText(m[3]).slice(0, 160), ...w, desc: sum ? shortText(sum[1]) : '' });
  }
  return out;
}
// The "Upcoming events" strip: month, "day(s), year" and a title for each date of the season, linked when the event has a page.
// Dates still marked "Coming soon", and ones with a title but no page yet (the Summit), are shown as placeholders: speaker to be announced, no time or place.
function flaStrip(html) {
  const out = [], seen = new Set();
  for (const m of String(html).matchAll(/<a class="elementor-element[^"]*e-con-full[^"]*"([^>]*)>([\s\S]*?)<\/a>/g)) {
    const h = [...m[2].matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g)].map((x) => cleanText(x[1]));
    const mo = EN_MONTHS[String(h[0] || '').slice(0, 3).toLowerCase()], dy = /^(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?,\s*(\d{4})$/.exec(h[1] || '');
    if (h.length < 3 || !mo || !dy) continue;
    const ym = dy[3] + '-' + String(mo).padStart(2, '0') + '-', date = ym + dy[1].padStart(2, '0'), href = /href="([^"]+)"/.exec(m[1]);
    if (seen.has(date)) continue; seen.add(date);
    out.push({ date, endDate: dy[2] && +dy[2] > +dy[1] ? ym + dy[2].padStart(2, '0') : date, title: h[2], url: href ? decode0(href[1]) : '', soon: /^coming soon$/i.test(h[2]) });
  }
  return out;
}
function flaDetail(html) {
  const l = flsLines(html), after = (re) => { const i = l.findIndex((x) => re.test(x)); return i >= 0 ? l[i + 1] || '' : ''; };
  const fee = after(/^Attendance fee$/i), ages = l.find((x) => /^Ages?\s+\d{1,2}\s*[-–]\s*\d{1,2}/i.test(x)) || '';
  return { where: after(/^The event will be held at$/i) || after(/^Where$/i), when: after(/^The event starts on$/i) || after(/^When$/i), fee, ages: (/\d{1,2}\s*[-–]\s*\d{1,2}/.exec(ages) || [''])[0].replace('-', '–'),
    register: l.some((x) => /^Register online$/i.test(x)), online: /\bzoom\b|online event|webinar/i.test(l.join(' ')) && !after(/^Where$/i), closed: closedEvent(l.join(' ')) || /members only|invitation only|by invitation/i.test(l.join(' ')) };
}
async function flaEvents(src, now, known = new Map()) {
  const today = romeParts(now.getTime()).date, out = [];
  let fetched = 0;
  const html = await fetchText(src.url), cards = flaListing(html);
  // Placeholders for season dates with no event page yet; a date that already has a real event is not repeated.
  for (const p of flaStrip(html)) {
    if (p.endDate < today || (!p.soon && p.url) || cards.some((c) => c.date === p.date)) continue;
    out.push({ uid: 'fla-' + p.date, title: p.soon ? 'Florence Leadership Academy evening (speaker TBD)' : p.title + ' (speakers TBD)', date: p.date, endDate: p.endDate, from: '', to: '', where: '', url: src.url, category: src.category || 'talks', placeholder: true,
      desc: 'Date set by the Florence Leadership Academy; speaker, theme and place are announced about a month before.' });
  }
  for (const e of cards) {
    if (e.date < today) continue;
    let d = known.get(e.url);
    if (!d && fetched < 15) { fetched++; try { d = flaDetail(await fetchText(e.url)); d.src = e.url; } catch { d = null; } }
    if (d && (d.online || d.closed)) continue;
    const w = d && flaWhen(d.when), notes = [];
    if (d && d.ages) notes.push('For ages ' + d.ages + '.');
    if (d && d.fee) notes.push(/^free$/i.test(d.fee) ? 'Free.' : 'Fee: ' + d.fee + '.');
    if (d && d.register) notes.push('Registration required (on the Academy\'s page).');
    out.push({ uid: e.url.slice(0, 200), title: e.title, date: w && w.date === e.date ? w.date : e.date, endDate: e.date, from: (w && w.date === e.date && w.from) || e.from, to: (w && w.date === e.date && w.to) || e.to, where: (d && d.where || '').replace(/\s+[–-]\s+(?=Florence|Firenze)/g, ' ').replace(/\s+[–-]\s+/g, ', ').slice(0, 160), url: e.url, category: src.category || 'talks',
      desc: [e.desc, notes.join(' ')].filter(Boolean).join(' '), ...(d ? { page: d } : {}) });
  }
  return out;
}

// ---- British Institute of Florence (britishinstitute.it): "What's on" pages (Wednesday Lectures, Music al British, Special Events), then each event's own page ----
// Cards give "13 January - 18.00", "16 December - 18:30" or "17 dicembre - 15:30-19:30", with no year. The event page gives the text, registration, fee and Zoom.
// Events are in the Institute's Library (Palazzo Lanfredini) unless the page names another place; online-only events and ones with no time ("Until 16 December") are left out.
const isBIF = (src) => src.type === 'britishinstitute';
const BIF_PLACE = 'British Institute Library, Palazzo Lanfredini, Lungarno Guicciardini 9';
const ANY_MONTH = (m) => EN_MONTHS[String(m || '').slice(0, 3).toLowerCase()] || IT_MONTHS[String(m || '').toLowerCase()] || 0;
// No year on the site: the first year in which the date is not more than a week past; a weekday on the event's page ("Wednesday 13th January") settles it.
function bifWhen(text, todayIso, weekday) {
  const m = /^\s*(\d{1,2})\s+([A-Za-zàèéìòù]+)\s*(\d{4})?\s*[-–]\s*(\d{1,2})[.:](\d{2})(?:\s*[-–]\s*(\d{1,2})[.:](\d{2}))?/.exec(String(text || '')), mo = m && ANY_MONTH(m[2]);
  if (!mo) return null;
  const pad = (n) => String(n).padStart(2, '0'), y0 = +String(todayIso).slice(0, 4), md = '-' + pad(mo) + '-' + pad(+m[1]);
  const years = m[3] ? [+m[3]] : [y0, y0 + 1].filter((y) => y + md >= addDays(todayIso, -7));
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], wd = days.indexOf(String(weekday || '').toLowerCase());
  const y = (wd >= 0 && years.find((yy) => new Date(yy + md + 'T12:00:00Z').getUTCDay() === wd)) || years[0];
  if (!y) return null;
  return { date: y + md, from: pad(+m[4]) + ':' + m[5], to: m[6] ? pad(+m[6]) + ':' + m[7] : '' };
}
function bifListing(html, origin) {
  const out = [];
  for (const m of String(html).matchAll(/<a href="([^"]*\/events\/[^"]+)"[^>]*class="[^"]*event__item[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
    const t = /<time[^>]*>([\s\S]*?)<\/time>/.exec(m[2]), h = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(m[2]), sub = /<\/h3>([\s\S]*?)(?:<!--|$)/.exec(m[2]);
    // The lines under the title: a subtitle ("A lecture by …") and sometimes a place ("SOTTO AL BRITISH, Lungarno Guicciardini n.15").
    const lines = String(sub ? sub[1] : '').split(/<\/?p[^>]*>|<br\s*\/?>/i).map(cleanText).filter(Boolean);
    const addr = lines.find((x) => /\b(lungarno|via|piazza|borgo|viale|piazzale)\s+[^,]*\d/i.test(x));
    const place = addr ? addr.replace(/\b[A-Z]{2,}\b/g, (w) => /^(AL|DI|DEL|DELLA|DA|LA|IL|E)$/.test(w) ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase()).replace(/\b(n\.|n°)\s*(\d)/gi, '$2').replace(/\s+/g, ' ').trim() : '';
    if (t && h) out.push({ url: new URL(decode0(m[1]), origin).href, when: cleanText(t[1]), title: cleanText(h[1]).slice(0, 160), sub: (lines.find((x) => x !== addr && !/^at the british ins\w*tute/i.test(x)) || '').slice(0, 200), place: place.slice(0, 160) });
  }
  return out;
}
// The event page: its text up to the practical part (how to attend), plus what that part says about registration, fee, Zoom and the place.
function bifDetail(html) {
  const s = String(html), w = [...s.matchAll(/<div class="strip__widget">([\s\S]*?)<\/div>\s*<\/div>\s*<!-- \/ \.strip__text/g)].map((x) => x[1]);
  const i = w.findIndex((x) => /<time/.test(x)), body = (i >= 0 ? w.slice(i + 1) : w).join(' ');
  const all = cleanText(body.replace(/<\/p>/gi, ' </p>')).replace(/\S+@\S+\.[a-z]{2,}/gi, 'email');
  const cut = body.search(/<p[^>]*>\s*(?:<[^>]+>\s*)*(?:If you (?:are in Florence|would like to (?:attend|join))|To join this (?:lecture|event|talk) online|Registration fee|Per partecipare|Se desideri)/i);
  const text = (cut > 0 ? body.slice(0, cut) : body).replace(/<p[^>]*font-size:\s*7pt[^>]*>[\s\S]*?<\/p>/gi, '').replace(/<a [^>]*href="https?:\/\/(?:www\.)?youtube[^>]*>[\s\S]*?<\/a>/gi, '').replace(/<p>\s*Here's a clip[\s\S]*?<\/p>/gi, '')
    .replace(/<h4[^>]*>\s*(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+\d[^<]*<\/h4>/gi, '')   // "Thursday 17 December, 15:30-19:30": the date is shown anyway
    .replace(/<p[^>]*>\s*(?:<[^>]+>\s*)*(?:Programme|Program|Programma)\s*(?:<[^>]+>\s*)*<\/p>[\s\S]*$/i, '');   // a concert's programme list reads badly as running text
  const wd = /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+\d{1,2}(?:st|nd|rd|th)?\s+[A-Z][a-z]+/.exec(all);
  // The fee sentence, as the page words it ("The registration fee is 15 Euro per person.", "Suggested donation €20.", "Admission is free if you buy a raffle ticket.")
  const feeRe = /registration fee|suggested donation|admission is free|free (?:entry|admission)|ingresso (?:libero|gratuito)|€\s*\d+[^.!]*per (?:head|person)/i;
  const feePara = body.split(/<\/p>|<\/h\d>|<br\s*\/?>/i).map(cleanText).find((x) => feeRe.test(x)) || '';
  const fee = feePara && /[^.!]*$/.exec(feePara.slice(0, feePara.search(feeRe)))[0] + feePara.slice(feePara.search(feeRe)).replace(/([.!]).*$/, '$1');
  const zoom = /\bzoom\b|join this (?:lecture|event|talk) online/i.test(all);
  return {
    desc: shortText(text.replace(/<\/p>/gi, ' </p>').replace(/<\/h4>/gi, '. </h4>').replace(/\.\.\s/g, '. ')),
    weekday: wd ? wd[1] : '',
    fee: fee ? fee.replace(/\s+([.,;!])/g, '$1').replace(/\s+/g, ' ').trim().replace(/[^.!]$/, '$&.').slice(0, 140) : '',
    register: /register\s*here|registration (?:is )?required|book(?:ing)? (?:is )?required|prenotazione/i.test(all),
    zoom, online: zoom && !/in person|at the british institute|in our (?:beautiful )?library|library desk|in sede|in presenza/i.test(all),
    closed: closedEvent(all) || /members only|riservato ai soci/i.test(all)
  };
}
const bifCategory = (title, fallback) => fallback === 'music' || /concert|recital|music|choir|carols?\b|quartet|trio\b|sonata/i.test(title) ? 'music' : 'talks';
async function bifEvents(src, now, known = new Map()) {
  const origin = new URL(src.url).origin, today = romeParts(now.getTime()).date, byUrl = new Map();
  // Music first, so a concert also listed under Special Events is filed under Music.
  const lists = [...(Array.isArray(src.pages) ? src.pages : []), { url: src.url, category: src.category || 'talks' }].sort((a, b) => (b.category === 'music') - (a.category === 'music'));
  let firstErr = null, anyOk = false;
  for (const l of lists) {
    try { for (const e of bifListing(await fetchText(new URL(l.url, origin).href), origin)) if (!byUrl.has(e.url)) byUrl.set(e.url, { ...e, category: l.category || '' }); anyOk = true; }
    catch (err) { firstErr = firstErr || err; }
  }
  if (!anyOk) throw firstErr || new Error('no event lists');
  const out = [];
  let fetched = 0;
  for (const e of byUrl.values()) {
    if (!bifWhen(e.when, today)) continue;   // no time given: a raffle or a deadline, not an event to go to
    let d = known.get(e.url);
    if (!d && fetched < 25) { fetched++; try { d = bifDetail(await fetchText(e.url)); d.src = e.url; } catch { d = null; } }
    if (d && (d.online || d.closed)) continue;
    const w = bifWhen(e.when, today, d && d.weekday);
    if (w.date < today) continue;
    const notes = [];
    if (d && d.register) notes.push('Registration required to attend in person (on the Institute\'s page).');
    if (d && d.fee) notes.push(d.fee);
    if (d && d.zoom) notes.push('Also on Zoom.');
    const lead = e.sub && !(d && d.desc.toLowerCase().includes(e.sub.toLowerCase().slice(0, 30))) ? e.sub.replace(/[.!]?$/, '. ') : '';
    out.push({ uid: e.url.slice(0, 200), title: e.title, date: w.date, endDate: w.date, from: w.from, to: w.to, where: e.place || BIF_PLACE, url: e.url,
      category: bifCategory(e.title, e.category), desc: [lead + (d && d.desc || ''), notes.join(' ')].map((x) => x.trim()).filter(Boolean).join(' '), ...(d ? { page: d } : {}) });
  }
  return out;
}

// ---- Churches: concerts and talks that Florence's churches post on their own sites (often only there, and often only days ahead) ----
// What a church event is: a concert (music) or a talk, reading, film or presentation (talks). Masses, blessings, feasts and prayers are left out.
const CHURCH_SKIP = /\b(messa|messe|benedizion|celebrazion|liturgi|solennit|vespri|lodi\b|novena|adorazione|preghiera|veglia|rosario|commemorazione|processione|giochi|orari)/i;
// Big sung services are kept (Jordan, 2026-12-23: "masses with music"): the great feasts (Christmas, Easter, Epiphany, the year-end Te Deum…) and services
// named for their singing (sung Mass or Vespers, Gregorian chant). They go under music. Novenas, rosaries and the like stay out, and a feast word alone
// is not enough ("Bazar di Natale"): the text must also name a service.
const CHURCH_FEAST = /\b(natale|notte santa|epifania|te deum|pasqua|veglia pasquale|venerd[iì] santo|domenica delle palme|pentecoste|immacolata|assunzione|ognissanti)|messa cantata|messa solenne|vespri (cantati|in canto)|canto gregoriano|gregorian/i;
const CHURCH_SERVICE = /\b(mess[ae]|culto|vespri|lodi|liturgi|celebrazion|solennit|vigilia|notte|te deum|veglia|ufficio)/i;
const churchFeast = (text) => CHURCH_FEAST.test(text) && CHURCH_SERVICE.test(text) && !/novena|triduo|rosario|adorazione/i.test(text);
const churchCategory = (text) => /concert/i.test(text) || !/presentazion|conferenz|libro|convegn|incontro|dialogo/i.test(text) && /music|coro\b|choir|gospel|organo|orchestra|quartet|quartett|cello|chitarr|pianofort|violin|recital|cantat|madrigal|ensemble|requiem|magnificat/i.test(text) ? 'music' : /proiezion|film\b|documentari/i.test(text) ? 'film' : 'talks';
const firstImg = (html) => { const m = /<img[^>]+src="(https?:\/\/[^"]+\.(?:jpe?g|png|webp))"/i.exec(String(html || '')); return m ? m[1] : ''; };
const clockOf = (h, m) => String(+h).padStart(2, '0') + ':' + String(m || '00').padStart(2, '0');

// San Miniato al Monte (sanminiatoalmonte.it): WordPress posts in the "Eventi" category, each titled with its day and hour:
// "Domenica 20 dicembre 2026, ore 16: «Accendi la tua luce». Concerto del Light Gospel Choir …" (also "alle ore 19", "dalle ore 9.30", two days joined by "e").
const isSanMiniato = (src) => src.type === 'sanminiato';
function sanMiniatoPosts(posts, todayIso) {
  const out = [];
  for (const p of Array.isArray(posts) ? posts : []) {
    const full = decode0(decode0(String(p && p.title && p.title.rendered || ''))).replace(/\s+/g, ' ').trim();
    const m = /^(?:\S+\s+)?(\d{1,2})\s+([a-zà]+)\s+(\d{4})(?:\s+e\s+\S+\s+\d{1,2}\s+[a-zà]+\s+\d{4})?\s*,?\s*(?:(?:dalle\s+|alle\s+)?ore\s+(\d{1,2})(?:[.:](\d{2}))?)?[^:]*?:\s*(.+)$/i.exec(full);
    if (!m) continue;
    const date = itDate(m[1], m[2], m[3], todayIso); if (!date || date < todayIso) continue;
    const rest = m[6].trim(), feast = churchFeast(rest); if (CHURCH_SKIP.test(rest) && !/concert/i.test(rest) && !feast) continue;
    // «Title». Description → title from the quotes, the rest is the description; otherwise the whole line is the title.
    const q = /^«([^»]+)»\.?\s*(.*)$/.exec(rest);
    let title = q ? q[1].replace(/^[“"]|[”"]$/g, '') : rest, lead = q ? q[2] : '';
    if (!q && title.length > 110) { const cut = title.search(/\.\s|,\s/); if (cut > 20 && cut < 110) { lead = title.slice(cut + 1).trim(); title = title.slice(0, cut); } }
    title = title.charAt(0).toUpperCase() + title.slice(1);
    const body = shortText(decode0(String(p.excerpt && p.excerpt.rendered || '').replace(/<[^>]+>/g, ' ')).replace(/^[^:]{0,60}\d{4}[^:]{0,30}:\s*/, ''));
    const desc = [lead && lead.charAt(0).toUpperCase() + lead.slice(1).replace(/\.?$/, '.'), body].filter(Boolean).join(' ').slice(0, 600);
    const image = firstImg(p.content && p.content.rendered);
    out.push({ uid: ('sanminiato|' + p.link).slice(0, 200), title: title.slice(0, 120), date, endDate: date, from: m[4] ? clockOf(m[4], m[5]) : '', to: '',
      where: 'Basilica di San Miniato al Monte, Via delle Porte Sante 34', url: p.link, category: feast ? 'music' : churchCategory(rest), desc, ...(image ? { image } : {}) });
  }
  return out;
}
async function sanMiniatoEvents(src, now) {
  const origin = new URL(src.url).origin, since = romeParts(now.getTime() - 120 * 864e5).date;
  const cats = JSON.parse(await fetchText(origin + '/wp-json/wp/v2/categories?search=eventi&_fields=id,slug')), cat = (Array.isArray(cats) && (cats.find((c) => c.slug === 'eventi') || cats[0]) || {}).id;
  return sanMiniatoPosts(JSON.parse(await fetchText(origin + '/wp-json/wp/v2/posts?per_page=40&_fields=date,link,title,excerpt,content' + (cat ? '&categories=' + cat : '') + '&after=' + since + 'T00:00:00')), romeParts(now.getTime()).date);
}

// Santo Spirito (basilicasantospirito.it): its own event type in WordPress (ssp_event) with start, end, kind and place:
// kind "musica" (music) and "incontri" (talks) are kept, "religiosi" (celebrations) and the rest are left out.
const isSantoSpirito = (src) => src.type === 'santospirito';
function santoSpiritoEvents0(list, todayIso) {
  const out = [];
  for (const e of Array.isArray(list) ? list : []) {
    const mt = (e && e.meta) || {}, kind = String(mt._ssp_kind || '');
    const feastText = decode0(String(e && e.title && e.title.rendered || '') + ' ' + String(e && e.excerpt && e.excerpt.rendered || '').replace(/<[^>]+>/g, ' '));
    const category = kind === 'musica' ? 'music' : kind === 'incontri' ? 'talks' : kind === 'religiosi' && churchFeast(feastText) ? 'music' : '';
    if (!category) continue;
    const s = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/.exec(String(mt._ssp_start || '')), en = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/.exec(String(mt._ssp_end || ''));
    if (!s) continue;
    const date = s[1], endDate = en && en[1] > date && en[1] <= addDays(date, 30) ? en[1] : date; if (endDate < todayIso) continue;
    const allDay = String(mt._ssp_all_day) === 'true' || mt._ssp_all_day === true || mt._ssp_time_mode !== 'time';
    // A feast day's programme ("… Messa della Vigilia di Natale alle 18:00"): the hour of its main service, when the text names one.
    const main = allDay && category === 'music' && kind === 'religiosi' ? /(te deum|messa della vigilia|messa solenne|messa cantata|veglia pasquale)[^;.]*?\balle\s+(\d{1,2})[:.](\d{2})/i.exec(decode0(String(e.excerpt && e.excerpt.rendered || '').replace(/<[^>]+>/g, ' '))) : null;
    const to = !allDay && en && String(mt._ssp_end_known) === 'true' && en[1] === date && en[2] !== '23:59' ? en[2] : '';
    const title = decode0(decode0(String(e.title && e.title.rendered || ''))).replace(/\s+/g, ' ').trim(); if (!title) continue;
    const place = decode0(String(mt._ssp_location || '')).replace(/,\s*Firenze$/i, '').trim() || 'Basilica di Santo Spirito';
    if (/\b(prato|pistoia|siena|arezzo|empoli|fiesole|roma|pisa)\b/i.test(place)) continue;   // held in another town
    const cost = String(mt._ssp_cost || '').trim();
    out.push({ uid: ('santospirito|' + e.link).slice(0, 200), title: title.slice(0, 120), date, endDate, from: allDay ? (main ? clockOf(main[2], main[3]) : '') : s[2], to,
      where: (/santo spirito/i.test(place) ? 'Basilica di Santo Spirito, Piazza Santo Spirito 30' : place).slice(0, 160), url: e.link, category,
      desc: shortText(decode0(String(e.excerpt && e.excerpt.rendered || '').replace(/<[^>]+>/g, ' '))), ...(/^0([.,]0+)?$/.test(cost) ? { priceMin: 0, priceMax: 0 } : {}) });
  }
  return out;
}
async function santoSpiritoEvents(src, now) {
  const origin = new URL(src.url).origin, today = romeParts(now.getTime()).date, all = [];
  for (let page = 1; page <= 3; page++) {   // newest posts first; an event is usually posted a few weeks ahead
    let list; try { list = JSON.parse(await fetchText(origin + '/wp-json/wp/v2/ssp_event?per_page=50&page=' + page + '&_fields=link,title,excerpt,meta')); } catch (e) { if (page === 1) throw e; break; }
    if (!Array.isArray(list) || !list.length) break;
    all.push(...list); if (list.length < 50) break;
  }
  return santoSpiritoEvents0(all, today);
}

// Santa Croce (santacroceopera.it/news-eventi/categorie/eventi/): cards with a title and a line like "Mercoledì 16 dicembre ore 18.30 Cenacolo di Santa Croce" (no year).
// A card whose line gives no day is read from its own page (cached as e.page); a card still without a day is left out.
const isSantaCroce = (src) => src.type === 'santacroce';
function santaCroceCards(html, origin) {
  const out = [];
  for (const m of String(html || '').matchAll(/<a href="(\/news-eventi\/[^"]+)" class="card[^>]*>[\s\S]*?card__header__title">([\s\S]*?)<\/h2>[\s\S]*?card__body">([\s\S]*?)<\/div>/g)) {
    if (/\/categorie\//.test(m[1])) continue;
    out.push({ url: origin + m[1], title: decode0(decode0(m[2].replace(/<[^>]+>/g, ''))).replace(/\s+/g, ' ').trim(), line: decode0(decode0(m[3].replace(/<[^>]+>/g, ' '))).replace(/\s+/g, ' ').trim() });
  }
  return out;
}
// "Venerdì 4 dicembre alle 21.00", "sabato 12 settembre", "Dal 24 al 27 settembre" (a run: first and last day), "13 giugno 2026".
function santaCroceWhen(text, todayIso) {
  const t = String(text || '');
  const run = /\bdal\s+(\d{1,2})(?:\s+([a-zà]+))?\s+al\s+(\d{1,2})\s+([a-zà]+)(?:\s+(\d{4}))?/i.exec(t);
  const one = /\b(\d{1,2})\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)(?:\s+(\d{4}))?/i.exec(t);
  const hour = /\b(?:ore|alle|alle ore)\s+(\d{1,2})(?:[.:](\d{2}))?/i.exec(t);
  if (run && IT_MONTHS[run[4].toLowerCase()]) {
    const date = itDate(run[1], run[2] || run[4], run[5], todayIso), endDate = itDate(run[3], run[4], run[5], todayIso);
    if (date && endDate) return { date, endDate: endDate >= date ? endDate : date, from: '' };
  }
  if (!one) return null;
  const date = itDate(one[1], one[2], one[3], todayIso); if (!date) return null;
  return { date, endDate: date, from: hour ? clockOf(hour[1], hour[2]) : '' };
}
function santaCroceDetail(html) {
  const main = String(html || '').replace(/[\s\S]*?<main[^>]*>/i, '').replace(/<footer[\s\S]*$/i, '');
  const text = decode0(decode0(main.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))).replace(/\s+/g, ' ').trim();
  const desc = /<meta\s+name="description"\s+content="([^"]*)"/i.exec(String(html || ''));
  return { text: text.slice(0, 3000), desc: desc ? shortText(decode0(decode0(desc[1]))) : '' };
}
async function santaCroceEvents(src, now, known = new Map()) {
  const origin = new URL(src.url).origin, today = romeParts(now.getTime()).date, out = [];
  const cards = santaCroceCards(await fetchText(src.url), origin);
  let fetched = 0;
  for (const c of cards) {
    const feast = churchFeast(c.title + ' ' + c.line);
    if (CHURCH_SKIP.test(c.title) && !/concert/i.test(c.title) && !feast) continue;
    let d = known.get(c.url);
    if (!d && fetched < 12) {
      fetched++; await new Promise((r) => setTimeout(r, 400));
      try { d = { ...santaCroceDetail(await fetchText(c.url)), src: c.url }; } catch { d = null; }
    }
    // The card's own line first (it is written for the date); the page's text only when the card gives no day.
    const lineWhen = santaCroceWhen(c.line, today);
    const pageWhen = d && santaCroceWhen(d.text, today);
    const when = lineWhen ? { ...lineWhen, from: lineWhen.from || (pageWhen && pageWhen.date === lineWhen.date ? pageWhen.from : '') } : pageWhen;
    if (!when || when.endDate < today || when.date > addDays(today, HORIZON_DAYS)) continue;
    const place = /cenacolo/i.test(c.line + ' ' + c.title) ? 'Cenacolo di Santa Croce, Piazza Santa Croce 16' : 'Basilica di Santa Croce, Piazza Santa Croce 16';
    out.push({ uid: ('santacroce|' + c.url).slice(0, 200), title: c.title.slice(0, 120), date: when.date, endDate: when.endDate, from: when.from, to: '',
      where: place, url: c.url, category: feast ? 'music' : churchCategory(c.title + ' ' + c.line), desc: (d && d.desc) || shortText(c.line), ...(d ? { page: d } : {}) });
  }
  return out;
}

// Lutheran church (chiesaluterana.it): the national church's WordPress "evento" type, filtered to the Florence & Emilia-Romagna community (citta 50).
// acf.data gives the day ("13 Dicembre 2026"), the text gives the hour ("ore 17", "alle ore 10,45"). Kept: music (organ vespers, concerts, choirs) and
// the big services (Christmas). Events held in Bologna or elsewhere are left out.
const isLutheran = (src) => src.type === 'luterana';
const LUTHERAN_PLACE = 'Chiesa Luterana, Lungarno Torrigiani 11';
// Other communities of the same church (Milan: citta 54) use the same reader with their own place and their own list of other towns.
const LUTHERAN_AWAY = /\b(bologna|ferrara|parma|modena|reggio|rimini|ravenna|futa|siena|pisa|lucca|prato)\b/i;
function lutheranEvents0(list, todayIso, place = LUTHERAN_PLACE, away = LUTHERAN_AWAY) {
  const out = [];
  for (const e of Array.isArray(list) ? list : []) {
    const title = decode0(decode0(String(e && e.title && e.title.rendered || ''))).replace(/\s+/g, ' ').trim();
    const text = decode0(decode0(String(e && e.content && e.content.rendered || '').replace(/<[^>]+>/g, ' '))).replace(/\s+/g, ' ').replace(/^.*?\bShare\b\s*(-->)?\s*/i, '').replace(/\s*Precedente\s+Successivo\s*$/i, '').trim();
    const d = /^(\d{1,2})\s+([a-zà]+)\s+(\d{4})$/i.exec(String(e && e.acf && e.acf.data || '').trim()); if (!title || !d) continue;
    const date = itDate(d[1], d[2].toLowerCase(), d[3], todayIso); if (!date || date < todayIso) continue;
    if (away.test(title + ' ' + text)) continue;   // the community's other towns, or a trip out of town
    const all = title + ' ' + text, music = /vespro|concert|organo|orgel|coro\b|chor|musica|cantata|recital/i.test(all), feast = churchFeast(all);
    if (!music && !feast || /mercatin|bambini|bazar/i.test(title) && !/concert/i.test(title)) continue;
    const h = /\b(?:ore|um)\s+(\d{1,2})(?:[.,:](\d{2}))?/i.exec(text) || /\balle\s+(\d{1,2})[.:](\d{2})\b/i.exec(text);
    out.push({ uid: ('luterana|' + e.link).slice(0, 200), title: title.replace(/\s+a (Firenze|Milano|Roma|Venezia)$/i, '').slice(0, 120), date, endDate: date, from: h && +h[1] < 24 ? clockOf(h[1], h[2]) : '', to: '',
      where: place, url: e.link, category: 'music', desc: shortText(text.split(/\s+(?=Zum |Am \d|Weihnachts)/)[0]) });
  }
  return out;
}
async function lutheranEvents(src, now) {
  const origin = new URL(src.url).origin, citta = src.citta || 50;
  return lutheranEvents0(JSON.parse(await fetchText(origin + '/wp-json/wp/v2/evento?per_page=30&citta=' + citta + '&_fields=link,title,content,acf')), romeParts(now.getTime()).date,
    src.place || LUTHERAN_PLACE, src.away ? new RegExp(src.away, 'i') : LUTHERAN_AWAY);
}

// The Events Calendar (WordPress plugin "tribe"): /wp-json/tribe/events/v1/events gives each event's start, end, venue (name, address, city) and cost.
// Used by the Orchestra da Camera Fiorentina, which plays mostly in Florence churches (Santo Stefano al Ponte, Santa Felicita, San Jacopino…).
// Any other site on this plugin can be added the same way: { type: "tribe", url: "<site>", category: "music" }. Events outside Florence are left out.
const isTribe = (src) => src.type === 'tribe';
// Options from the source: city (a pattern for the venue's town, default Florence), skip (a pattern for titles to leave out, e.g. services),
// where (the place when an event names no venue: a church site's own events are all in that church).
function tribeEvents0(list, todayIso, category = 'music', opts = {}) {
  const out = [], cityRe = new RegExp(opts.city || '^(firenze|florence)$', 'i'), skipRe = opts.skip ? new RegExp(opts.skip, 'i') : null;
  for (const e of Array.isArray(list) ? list : []) {
    if (!e || e.status && e.status !== 'publish' || e.hide_from_listings === true || e.is_virtual === true) continue;
    const s = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/.exec(String(e.start_date || '')), en = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/.exec(String(e.end_date || ''));
    if (!s) continue;
    const date = s[1], endDate = en && en[1] > date ? en[1] : date; if (endDate < todayIso) continue;
    const v = e.venue && typeof e.venue === 'object' && !Array.isArray(e.venue) ? e.venue : {};
    const city = decode0(String(v.city || '')).trim();
    if (city && !cityRe.test(city)) continue;
    const title = decode0(decode0(String(e.title || ''))).replace(/\s+/g, ' ').trim(); if (!title || (skipRe && skipRe.test(title))) continue;
    let venue = decode0(decode0(String(v.venue || ''))).trim(), addr = decode0(String(v.address || '')).trim();
    if (opts.where && (!venue || String(opts.where).toLowerCase().startsWith(venue.toLowerCase()))) { venue = String(opts.where); addr = ''; }
    const allDay = e.all_day === true || e.all_day === 'true';
    const cents = (((e.cost_details || {}).values) || []).map((x) => Math.round(parseFloat(String(x).replace(',', '.')) * 100)).filter(Number.isFinite);
    const image = e.image && e.image.url ? String(e.image.url) : '';
    out.push({ uid: ('tribe|' + e.url).slice(0, 200), title: title.slice(0, 120), date, endDate, from: allDay ? '' : s[2], to: !allDay && en && en[1] === date && en[2] > s[2] ? en[2] : '',
      where: [venue, addr && !venue.toLowerCase().includes(addr.toLowerCase()) ? addr : ''].filter(Boolean).join(', ').slice(0, 160), url: e.url, category,
      desc: shortText(decode0(String(e.description || '').replace(/<[^>]+>/g, ' ')).replace(/^\s*ORCHESTRA DA CAMERA FIORENTINA\s*/i, '')),
      ...(/^(gratis|gratuito|free|ingresso libero)/i.test(String(e.cost || '').trim()) ? { priceMin: 0, priceMax: 0 } : cents.length ? { priceMin: Math.min(...cents), priceMax: Math.max(...cents) } : {}),
      ...(image ? { image } : {}) });
  }
  return out;
}
async function tribeEvents(src, now) {
  const origin = new URL(src.url).origin, today = romeParts(now.getTime()).date, all = [];
  for (let page = 1; page <= 4; page++) {
    let d; try { d = JSON.parse(await fetchText(origin + (src.path || '') + '/wp-json/tribe/events/v1/events?per_page=50&page=' + page + '&start_date=' + today + '&end_date=' + addDays(today, HORIZON_DAYS))); }
    catch (e) { if (page === 1) { if (/\b404\b/.test(String(e && e.message))) return []; throw e; } break; }   // the plugin answers 404 when nothing is upcoming
    const list = d && Array.isArray(d.events) ? d.events : []; all.push(...list);
    if (!d || !d.next_rest_url || !list.length) break;
    await new Promise((r) => setTimeout(r, 400));
  }
  return tribeEvents0(all, today, src.category || 'music', { city: src.city, skip: src.skip, where: src.where });
}

// ---- Hand-picked (guides/<prefix>-handpicked.json): events added by hand in the repository, e.g. shows the other sources miss.
// Each entry: id, title (title_en, desc_en optional: kept as they are, the translator only fills in what is missing), date, endDate, where, url, category, desc.
const isHandpicked = (src) => src.type === 'handpicked';
// A weekly event can carry repeat: { days: [0], until: "2027-12-31", except: ["2027-07-05"], exceptMonths: [7] } instead of a date:
// it is listed on each of those weekdays in the next `ahead` days (60), as separate dated events.
function handpickedRepeat(list, now) {
  if (!Array.isArray(list)) return list;
  const out = [], today = romeParts(now.getTime()).date;
  for (const e of list) {
    const r = e && e.repeat;
    if (!r || !Array.isArray(r.days)) { out.push(e); continue; }
    for (let i = 0; i < (r.ahead || 60); i++) {
      const d = addDays(today, i), wd = new Date(d + 'T12:00:00Z').getUTCDay();
      if (!r.days.includes(wd) || (r.from && d < r.from) || (r.until && d > r.until) || (r.except || []).includes(d) || (r.exceptMonths || []).includes(+d.slice(5, 7))) continue;
      out.push({ ...e, id: e.id + '-' + d, date: d, endDate: d, repeat: undefined });
    }
  }
  return out;
}
function handpickedEvents(src, now = new Date()) {
  const list = handpickedRepeat(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, String(src.file || '').replace(/\.\.+/g, '')), 'utf8')), now);
  if (!Array.isArray(list)) throw new Error('not an event list');
  return list.filter((e) => e && e.id && e.title && /^\d{4}-\d{2}-\d{2}$/.test(e.date || '')).map((e) => ({
    uid: 'hp-' + e.id, title: String(e.title).slice(0, 120), date: e.date, endDate: /^\d{4}-\d{2}-\d{2}$/.test(e.endDate || '') ? e.endDate : e.date,
    from: e.from || '', to: e.to || '', where: String(e.where || '').slice(0, 160), url: e.url || '', desc: shortText(e.desc || ''), ...(e.endDate && e.endDate > e.date ? { long: true } : {}),
    ...(e.title_en ? { title_en: String(e.title_en).slice(0, 120) } : {}), ...(e.desc_en ? { desc_en: e.desc_en } : {}),
    ...(e.category ? { category: e.category } : {}), ...(e.image ? { image: e.image } : {})
  }));
}

// Santa Maria Novella (smn.it/it/eventi): cards with a day and hour ("21 Dicembre 2026 11:45") and a title; each upcoming card's page gives the description
// (cached as e.page). Concerts go under music, talks and the solstice and equinox light on the meridian under talks; liturgy is left out except the big feasts.
const isSMN = (src) => src.type === 'smn';
function smnCards(html, origin) {
  const out = [];
  for (const m of String(html || '').matchAll(/<a href="(\/it\/eventi\/[^"]+)" class=card[^>]*>[\s\S]*?(?:<img src="([^"]+)")?[\s\S]*?card__pre-title>\s*(\d{1,2})\s+([A-Za-zà]+)\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}))?\s*<\/div>\s*<h3 class=card__title>([\s\S]*?)<\/h3>/g)) {
    out.push({ url: origin + m[1], image: m[2] ? decode0(m[2]).replace(/\?.*$/, '?w=800&h=560&fit=crop') : '', day: m[3], month: m[4].toLowerCase(), year: m[5], from: m[6] && !(m[6] === '0' || m[6] === '00') ? clockOf(m[6], m[7]) : '',
      title: decode0(decode0(m[8].replace(/<[^>]+>/g, ''))).replace(/\s+/g, ' ').trim() });
  }
  return out;
}
async function smnEvents(src, now, known = new Map()) {
  const origin = new URL(src.url).origin, today = romeParts(now.getTime()).date, out = [];
  for (const c of smnCards(await fetchText(src.url), origin)) {
    const date = itDate(c.day, c.month, c.year, today); if (!date || date < today || date > addDays(today, HORIZON_DAYS)) continue;
    const feast = churchFeast(c.title);
    if ((CHURCH_SKIP.test(c.title) || /\bfesta d|commemora|ora di guardia|\bconclus/i.test(c.title)) && !/concert/i.test(c.title) && !feast) continue;
    let d = known.get(c.url);
    if (!d) { try { d = { ...santaCroceDetail(await fetchText(c.url)), src: c.url }; } catch { d = null; } await new Promise((r) => setTimeout(r, 400)); }
    out.push({ uid: ('smn|' + c.url).slice(0, 200), title: c.title.slice(0, 120), date, endDate: date, from: c.from, to: '', where: 'Basilica di Santa Maria Novella, Piazza di Santa Maria Novella 18',
      url: c.url, category: feast ? 'music' : churchCategory(c.title + ' ' + (d && d.desc || '')), desc: (d && d.desc) || '', ...(c.image ? { image: c.image } : {}), ...(d ? { page: d } : {}) });
  }
  return out;
}

// ---- FirenzeToday (firenzetoday.it/eventi/): a local news site's event listings, pages /eventi/pag/N/. Cards give a type ("Concerti", "Mostre") and a link;
// each event's page has schema.org Event data (headline, dates, place with its town) and a "Quando" block with the hour. Jordan asked for it on 2026-12-14
// knowing the site's notice says its content may not be scraped without Citynews' permission: so only the facts are kept (title, date, hour, place, price)
// plus the site's own short teaser, no pictures, and each listing links back to the article. Events outside Florence itself are left out.
const isFT = (src) => src.type === 'firenzetoday';
// Card type → category. Since 2027-01-01 (Jordan: "add these") every type is kept: markets ("mercatini") show as one-off markets unless the curated
// list already has a market there that day; food and wine as festivals; parties, sport, courses, hobby, fashion, motoring, fitness, promotions and
// untyped listings as general events with no category (the Events filter, no category button).
const FT_CATS = { concerti: 'music', teatri: 'theatre', mostre: 'exhibition', cinema: 'film', incontri: 'talks', escursioni: 'talks', turismo: 'talks', manifestazioni: 'festival', sagre: 'festival', fiere: 'festival', 'cibo e vino': 'festival', mercatini: 'market' };
const FT_EXTRA_TYPES = ['mercatini', 'cibo-e-vino', 'disco-feste', 'sport', 'corsi', 'hobby', 'fitness', 'moda', 'auto-e-moto', 'promozioni', 'sagre', 'incontri', 'concerti'];
const ftCategory = (type) => Object.prototype.hasOwnProperty.call(FT_CATS, type) ? FT_CATS[type] : '';
// Does a curated market (florence.default.json) run at this place on this day? Then FirenzeToday's listing of it is a duplicate.
let curatedMarkets = null;
function marketOn(m, day) {
  const d = new Date(day + 'T12:00:00Z'), wd = d.getUTCDay(), mo = d.getUTCMonth() + 1, dom = d.getUTCDate(), dim = new Date(Date.UTC(d.getUTCFullYear(), mo, 0)).getUTCDate();
  return (m.schedules || []).some((s) => {
    if (Array.isArray(s.dates)) return s.dates.includes(day);
    if (Array.isArray(s.range) && (day < s.range[0] || day > s.range[1])) return false;
    if (Array.isArray(s.months) && !s.months.includes(mo)) return false;
    if (Array.isArray(s.exceptMonths) && s.exceptMonths.includes(mo)) return false;
    if (Array.isArray(s.season)) { const md = day.slice(5); if (md < s.season[0] || md > s.season[1]) return false; }
    if (Array.isArray(s.days) && !s.days.includes(wd)) return false;
    if (s.nth > 0 && Math.ceil(dom / 7) !== s.nth) return false;
    if (s.nth < 0 && dom + 7 <= dim) return false;
    return true;
  });
}
function curatedMarketThere(where, date, endDate) {
  if (!curatedMarkets) { try { curatedMarkets = require('./florence.default.json').filter((m) => m && (m.kind === 'market' || m.kind === 'christmas')); } catch { curatedMarkets = []; } }
  const ww = fuzzWords(where);
  for (const m of curatedMarkets) {
    if (![...fuzzWords(m.where)].some((w) => ww.has(w))) continue;
    for (let day = date; day <= endDate && day <= addDays(date, 14); day = addDays(day, 1)) if (marketOn(m, day)) return m.id;
  }
  return '';
}
function ftListing(html, origin) {
  const out = [];
  for (const a of decode0(String(html)).split('<article class="c-card').slice(1)) {
    const href = /href="(\/eventi\/[^"#?]+\.html)"/.exec(a); if (!href) continue;
    const kicker = /c-card__kicker[^>]*>([^<]*)</.exec(a), type = kicker ? kicker[1].trim().toLowerCase() : '';
    out.push({ url: new URL(href[1], origin).href, type });
  }
  return out;
}
const ftDay = (v) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(v || '').trim()); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
// The event page: its Event data, the "Quando" dates and hour ("20:45", "21", "ore 18:30", "10:00-13:00"; free text such as opening hours gives no hour), and the price line.
function ftDetail(html) {
  let ev = null;
  for (const m of String(html).matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { for (const n of [].concat(JSON.parse(m[1].trim()))) if (n && n['@type'] === 'Event') ev = n; } catch { /* skipped */ }
  }
  if (!ev) return null;
  const s = String(html), qi = s.indexOf('>Quando<'), pi = s.indexOf('>Prezzo<', qi);
  const when = qi < 0 ? '' : s.slice(qi, pi > qi ? pi : qi + 3000);
  const days = [...when.matchAll(/(\d{2}\/\d{2}\/\d{4})/g)].map((x) => ftDay(x[1]));
  const hourTxt = (/<span class="u-label-011[^"]*">([\s\S]*?)<\/span>/.exec(when) || [])[1];
  const h = /^(?:ore\s*)?(\d{1,2})(?:\s*[:.]\s*(\d{2}))?(?:\s*[-–]\s*(\d{1,2})\s*[:.]\s*(\d{2}))?$/i.exec(cleanText(hourTxt));
  const pad = (n) => String(n).padStart(2, '0');
  const priceTxt = pi < 0 ? '' : cleanText((/<span class="u-label-011[^"]*">([\s\S]*?)<\/span>/.exec(s.slice(pi, pi + 1500)) || [])[1]);
  const euros = [...priceTxt.matchAll(/(\d+(?:[.,]\d{1,2})?)\s*(?:euro|€)|€\s*(\d+(?:[.,]\d{1,2})?)/gi)].map((x) => Math.round(parseFloat((x[1] || x[2]).replace(',', '.')) * 100));
  const loc = ev.location || {}, addr = decode(typeof loc.address === 'string' ? loc.address : loc.address && [loc.address.streetAddress, loc.address.addressLocality].filter(Boolean).join(', '));
  const city = /,\s*([^,]+?)(?:,\s*[^,]*)?$/.exec(addr), street = addr.replace(/,\s*Firenze\b.*$/i, '').trim();
  return {
    title: decode(ev.name).slice(0, 120), date: days[0] || (isoWhen(ev.startDate) || {}).date || '', endDate: days[1] || (isoWhen(ev.endDate) || {}).date || '',
    from: h && +h[1] < 24 ? pad(+h[1]) + ':' + (h[2] || '00') : '', to: h && h[3] ? pad(+h[3]) + ':' + h[4] : '',
    place: decode(loc.name), street: /firenze/i.test(street) ? '' : street, inFlorence: /(^|,)\s*Firenze\b/i.test(addr) || /^firenze$/i.test(decode(loc.name)),
    city: city ? city[1] : '', desc: shortText(decode(ev.description).replace(/\.{3}$/, '…')),
    ...(/^gratis|ingresso (libero|gratuito)|^gratuito/i.test(priceTxt) ? { priceMin: 0, priceMax: 0 } : euros.length ? { priceMin: Math.min(...euros), priceMax: Math.max(...euros) } : {})
  };
}
// Pages that were read and left out (outside Florence, no Event data): not read again until the server restarts.
const ftSkipped = new Set();
async function ftEvents(src, now, known = new Map()) {
  const origin = new URL(src.url).origin, base = src.url.replace(/\/?$/, '/'), today = romeParts(now.getTime()).date, items = new Map();
  for (let p = 1; p <= 8; p++) {
    let html; try { html = await fetchText(p === 1 ? base : base + 'pag/' + p + '/'); } catch (e) { if (p === 1) throw e; break; }   // past the last page the site redirects to the first
    let fresh = 0;
    for (const it of ftListing(html, origin)) if (!items.has(it.url)) { items.set(it.url, it); fresh++; }
    if (!fresh) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  // The smaller types sink past the pages above among the many exhibitions and fairs, so their own type pages are read too (first two pages each).
  for (const t of FT_EXTRA_TYPES) {
    for (let p = 1; p <= 2; p++) {
      let html; try { html = await fetchText(base + 'tipo/' + t + '/' + (p > 1 ? 'pag/' + p + '/' : '')); } catch { break; }
      let fresh = 0;
      for (const it of ftListing(html, origin)) if (!items.has(it.url)) { items.set(it.url, it); fresh++; }
      await new Promise((r) => setTimeout(r, 500));
      if (fresh < 10) break;
    }
  }
  const out = [];
  let fetched = 0;
  for (const it of items.values()) {
    let category = ftCategory(it.type); if (ftSkipped.has(it.url)) continue;
    let d = known.get(it.url);
    if (!d) {
      if (fetched >= 100) continue;   // the rest are read on the next run
      fetched++;
      await new Promise((r) => setTimeout(r, 400));
      try { d = ftDetail(await fetchText(it.url)); } catch { continue; }
      if (!d) { ftSkipped.add(it.url); continue; }
      d.src = it.url;
    }
    if (!d.inFlorence || !d.place || /^(vari[ea]|firenze)$/i.test(d.place)) { ftSkipped.add(it.url); continue; }   // another town, or a round-up of many places across the city
    if (category === 'talks' && /aperitiv|single|speed.?dat|\bcena\b/i.test(d.title)) category = '';   // social evenings filed under "Incontri": general events
    if (!d.date || (d.endDate || d.date) < today) continue;
    const endDate = d.endDate && d.endDate >= d.date ? d.endDate : d.date;
    let kind = '', icon = '';
    if (category === 'market') {
      category = '';
      const where = [d.place, d.street].filter(Boolean).join(', ');
      if (curatedMarketThere(where, d.date, endDate)) continue;   // the Markets section already lists it
      if (endDate > addDays(d.date, 14)) continue;   // a season-long Christmas village, not a market day
      kind = 'market'; icon = /natal|christmas/i.test(d.title) ? 'xmas' : /antiquariat|vintage|collezion|modernariato|pulci/i.test(d.title) ? 'antiques' : /fiori|piante/i.test(d.title) ? 'flowers' : /contadin|agricol|biologic|km ?0|prodotti/i.test(d.title) ? 'farm' : 'food';
    }
    if (category === 'theatre' && /concert|\brock\b|jazz|gospel|orchestra|recital/i.test(d.title)) category = 'music';   // a concert in a theatre
    const hour = category !== 'exhibition' || endDate === d.date;   // an exhibition's hour is its opening or opening times, not when to go
    out.push({ uid: ('ft|' + it.url).slice(0, 200), title: d.title, date: d.date, endDate, from: hour ? d.from : '', to: hour && endDate === d.date ? d.to : '',
      where: [d.place, d.street].filter(Boolean).join(', ').slice(0, 160), url: it.url, category, desc: d.desc, ...(kind ? { kind } : {}), ...(icon ? { icon } : {}),
      ...(Number.isFinite(d.priceMin) ? { priceMin: d.priceMin, priceMax: d.priceMax } : {}), ...(category === 'exhibition' ? { long: true } : {}), page: d });
  }
  return out;
}
// The same event already listed by another source (or twice on FirenzeToday): dates overlap, the place shares a name word,
// and either the hour is the same or a name word of one title is in the other's title or web address ("Broken", "Stimmung", "Capossela").
const FUZZ_STOP = new Set('della delle dello degli dell teatro palazzo museo chiesa basilica galleria centro cinema piazza firenze florence via viale lungarno spazio sala nuovo nuova concerto concert mostra show spettacolo natale christmas eventi event evento with from alla allo agli nella nelle presso the and per con dal dalla mostra mostre arriva torna tornano grande anni html eventi gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre january february march april june july august september october november december'.split(' '));
const fuzzWords = (s) => new Set(String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !FUZZ_STOP.has(w)));
function sameEvent(a, b) {
  if (a.date > (b.endDate || b.date) || b.date > (a.endDate || a.date)) return false;
  if (a.category && b.category && (a.category === 'exhibition') !== (b.category === 'exhibition')) return false;   // a talk about a show isn't the show
  const wa = fuzzWords(a.where), wb = fuzzWords(b.where);
  if (![...wa].some((w) => wb.has(w))) return false;
  if (a.from && a.from === b.from && a.date === b.date) return true;
  const ta = fuzzWords(a.title + ' ' + String(a.url || '').replace(/^.*\//, '')), tb = fuzzWords(b.title + ' ' + String(b.url || '').replace(/^.*\//, ''));
  const [small, big] = ta.size <= tb.size ? [ta, tb] : [tb, ta];
  const hits = [...small].filter((w) => big.has(w) && !wa.has(w) && !wb.has(w)).length;   // words that are only the place's name don't count
  return hits > 0;
}

// Reads whatever the address returns: iCal, RSS/Atom or a web page.
function parseAny(text, type) {
  const t = String(text || '');
  const kind = type && type !== 'auto' ? type : /BEGIN:VCALENDAR/i.test(t) ? 'ics' : /^\s*(<\?xml|<rss|<feed)/i.test(t) ? 'rss' : 'jsonld';
  if (kind === 'ics') { if (!/BEGIN:VCALENDAR/i.test(t)) throw new Error('not an iCal feed'); return parseIcs(t); }
  return kind === 'rss' ? rssEvents(t) : jsonLdEvents(t);
}

function sourceUrls(src, now = new Date()) {
  if (!/\{YYYY-MM\}/.test(src.url)) return [src.url];
  const urls = [];
  for (let i = 0; i < Math.min(7, Math.max(src.months || 0, Math.ceil(HORIZON_DAYS / 30) + 1)); i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    urls.push(src.url.replace('{YYYY-MM}', d.toISOString().slice(0, 7)));
  }
  return urls;
}

async function fetchText(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'DanteKnows/1.0 (+Florence events page)', accept: 'text/calendar, application/rss+xml, application/xml, text/html, */*', 'accept-language': 'en,it;q=0.8' }, signal: AbortSignal.timeout(45000), redirect: 'follow' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const text = await r.text();
  if (text.length > 3e6) throw new Error('feed too large');
  return text;
}

// The Churches category (Jordan, 2026-12-23): a concert, talk, show or service held in a church, from any source, is listed under "church" instead of
// music or talks. Exhibitions and films keep their own category; museums inside a church complex (Cappelle Medicee, Museo dell'Opera…) are not churches.
// Dutch church names end in "kerk" (Westerkerk, Noorderkerk, Amstelkerk, Posthoornkerk) or are named for a basilica, chapel or order (De Krijtberg);
// the Orgelpark is the former Parkkerk, still an organ church.
const CHURCH_PLACE = /\b(chiesa|chiese|basilica|basiliek|church|kirche|\w*kerk|cattedrale|cathedral|duomo|badia|pieve|oratorio|cappella|santuario|abbazia|tempio valdese|battistero|baptistery|orsanmichele|santo stefano al ponte|begijnhofkapel|krijtberg|orgelpark|frari)\b/i;
// Churches usually named without "chiesa" or "basilica" (mentelocale writes "San Maurizio al Monastero Maggiore").
const CHURCH_NAMED = /\b(monastero maggiore|san satiro|sant'?\s?ambrogio|sant'?\s?eustorgio|san simpliciano|san lorenzo maggiore|san nazaro|santa maria delle grazie|santa maria della passione|santa maria presso san celso|san bernardino alle ossa|santa maria incoronata|san vittore al corpo|san pietro in gessate|sant'?\s?alessandro)\b/i;
const churchCat = (category, where) => {   // the place's name only: "Piazza del Duomo" or "Via della Chiesa" is a street, not a church
  const name = String(where || '').split(',')[0].replace(/\b(piazza|piazzale|via|viale|borgo|lungarno|vicolo|sagrato)\b.*$/i, '');
  return ['music', 'talks', 'theatre', 'festival', 'event', '', undefined].includes(category) && (CHURCH_PLACE.test(name) || CHURCH_NAMED.test(name) && !/\b(galleria|auditorium|piazza|corso|scuola|liceo|conservatorio|hotel|spazio|centro)\b/i.test(name)) && !/\b(museo|museum|cappelle medicee|cenacolo|teatro|cinema|libreria)\b/i.test(name);
};
// Returns { updated, sources: [{name, ok, count, error}], events }. Events outside the window, over 14 days long, or duplicated are dropped.
// ---- A film's language, from what its own listing says (credits, notes, plot). Only explicit wording counts: nothing is guessed from the country. ----
const LANGS = { inglese: ['English', 'inglese'], francese: ['French', 'francese'], spagnolo: ['Spanish', 'spagnolo'], spagnola: ['Spanish', 'spagnolo'], tedesco: ['German', 'tedesco'], tedesca: ['German', 'tedesco'], giapponese: ['Japanese', 'giapponese'], coreano: ['Korean', 'coreano'], cinese: ['Chinese', 'cinese'], mandarino: ['Mandarin', 'mandarino'], portoghese: ['Portuguese', 'portoghese'], russo: ['Russian', 'russo'], rumeno: ['Romanian', 'rumeno'], romeno: ['Romanian', 'rumeno'], polacco: ['Polish', 'polacco'], arabo: ['Arabic', 'arabo'], persiano: ['Persian', 'persiano'], farsi: ['Persian', 'persiano'], danese: ['Danish', 'danese'], svedese: ['Swedish', 'svedese'], norvegese: ['Norwegian', 'norvegese'], olandese: ['Dutch', 'olandese'], greco: ['Greek', 'greco'], turco: ['Turkish', 'turco'], ceco: ['Czech', 'ceco'], ungherese: ['Hungarian', 'ungherese'], ebraico: ['Hebrew', 'ebraico'], hindi: ['Hindi', 'hindi'], ucraino: ['Ukrainian', 'ucraino'], finlandese: ['Finnish', 'finlandese'] };
const EN_LANGS = Object.fromEntries(Object.values(LANGS).map(([en, it]) => [en.toLowerCase(), [en, it]]));
const LANG_IT = Object.keys(LANGS).join('|'), LANG_EN = Object.keys(EN_LANGS).join('|');
function filmLanguage(text) {
  const s = String(text || '').replace(/\s+/g, ' ');
  // "v.o. inglese", "versione originale in inglese", "in lingua francese", "lingua originale: giapponese", "in English", "original English version"
  const named = new RegExp('(?:\\bv\\.\\s?o\\.?|\\bversione originale|\\blingua originale|\\bin lingua)\\s*(?:[:\\-–]\\s*)?(?:in\\s+)?(' + LANG_IT + ')\\b', 'i').exec(s)
    || new RegExp('\\b(?:in|original)\\s+(' + LANG_EN + ')\\b(?!\\s+subtitles)', 'i').exec(s);
  if (named) { const k = named[1].toLowerCase(), l = LANGS[k] || EN_LANGS[k]; if (l) return { ov: true, lang: l[0], lang_it: l[1] }; }
  if (/\bv\.\s?o\.|\bv\.o\.s\b|\bversione originale\b|\blingua originale\b|\boriginal (?:language|version)\b|\(vos\)|\bvos\b|\bsottotitoli in italiano\b|\bsott\.\s?ita\b/i.test(s)) return { ov: true };
  // Dubbed: "– in italiano.", "versione italiana", "doppiato in italiano" (but not the subtitles' "sottotitoli in italiano");
  // only in the credits' notes ("132' – in italiano."), not in a plot that mentions the word
  if (/(?:^|[–\-,(|]\s*)in italiano\s*(?:[.)|,]|$)|\bdoppiato in italiano\b|\bversione italiana\b|^in italian\.?$/i.test(s.replace(/sott(?:otitol\w*|\.)\s*(?:in\s+)?italiano/gi, ''))) return { it: true };
  return null;
}
// Marks films whose listing says the language: ov (original version) with the language when it is named, or in_it when shown in Italian.
function markFilmLanguages(events) {
  let n = 0;
  for (const e of events) {
    if (!e || e.category !== 'film' || e.noLang) continue;   // noLang: a source whose subtitles aren't Italian (Amsterdam's Eye)
    const f = filmLanguage(e.desc);
    if (!f) continue;
    if (f.ov) { if (!e.ov) { e.ov = true; n++; } if (f.lang && !e.ov_lang && !/^ital/i.test(f.lang)) { e.ov_lang = f.lang; e.ov_lang_it = f.lang_it; e.lang_from = 'listing'; } }
    else if (f.it && !e.ov && !e.in_it) { e.in_it = true; n++; }
  }
  return n;
}

// `previous`: last run's events; descriptions already read from a source's own detail pages are reused from it.
async function syncAll(sources, { maxDays = HORIZON_DAYS, log = console, now = new Date(), previous = [], areas = true } = {}) {   // areas: tag Florence neighbourhoods (off for other cities)
  const known = new Map((Array.isArray(previous) ? previous : []).filter((e) => e && e.pageDesc && e.url).map((e) => [e.url, (e.src_desc != null ? e.src_desc : e.desc) || '']));   // the page's own text, not our rewrite of it
  const tattiKnown = new Map((Array.isArray(previous) ? previous : []).filter((e) => e && e.page && e.url).map((e) => [e.url, e.page]));
  // Literary Society / Leadership Academy: what an earlier run read from each event's own page (Eventbrite or the Academy's), by that page's address.
  const pageKnown = new Map((Array.isArray(previous) ? previous : []).filter((e) => e && e.page && e.page.src).map((e) => [e.page.src, e.page]));
  const today = romeParts(now.getTime()).date, last = addDays(today, maxDays);
  const events = [], status = [], seen = new Set(), soon = []; let soonFailed = false;
  for (const src of (Array.isArray(sources) ? sources : []).slice(0, 40)) {
    if (!src || !/^https?:\/\//i.test(src.url || '') && !isHandpicked(src)) continue;
    const st = { name: String(src.name || src.url).slice(0, 60), ok: true, count: 0 };
    try {
      const batches = CITY_READERS[src.type] ? [await CITY_READERS[src.type](src, now, { fetchText, decode, shortText, parseIcs, addDays, today: (d) => romeParts(d.getTime()).date, pageKnown })] : isDF(src) ? [await dfEvents(src, now)] : isFOS(src) ? [await fosEvents(src, now)] : isSV(src) ? [await svEvents(src)] : isArte(src) ? [await arteEvents(src, now, known)] : isMEC(src) ? [await mecEvents(src)] : isCLC(src) ? [await clcEvents(src, now)] : isAlfieri(src) ? [await alfieriEvents(src, now)] : isOdeon(src) ? [await odeonEvents(src)] : isTatti(src) ? [await tattiEvents(src, now, tattiKnown)] : isLaPietra(src) ? [await laPietraEvents(src, now)] : isFLS(src) ? [await flsEvents(src, now, pageKnown)] : isFLA(src) ? [await flaEvents(src, now, pageKnown)] : isBIF(src) ? [await bifEvents(src, now, pageKnown)] : isFT(src) ? [await ftEvents(src, now, pageKnown)] : isSanMiniato(src) ? [await sanMiniatoEvents(src, now)] : isSantoSpirito(src) ? [await santoSpiritoEvents(src, now)] : isSantaCroce(src) ? [await santaCroceEvents(src, now, pageKnown)] : isLutheran(src) ? [await lutheranEvents(src, now)] : isTribe(src) ? [await tribeEvents(src, now)] : isSMN(src) ? [await smnEvents(src, now, pageKnown)] : isHandpicked(src) ? [handpickedEvents(src, now)] : [];
      if (!batches.length) {
        // A monthly feed ({YYYY-MM}) is read month by month. A later month that fails (no events published yet, a 404, a busy server)
        // is skipped instead of failing the whole source; only the current month has to work.
        const urls = sourceUrls(src, now), skipped = [];
        for (let i = 0; i < urls.length; i++) {
          if (i) await new Promise((r) => setTimeout(r, 400));   // a short pause so a small site isn't hit with seven requests at once
          try { batches.push(parseAny(await fetchText(urls[i]), src.type)); }
          catch (e) { if (i === 0) throw e; skipped.push(urls[i].match(/\d{4}-\d{2}/) ? urls[i].match(/\d{4}-\d{2}/)[0] : String(i)); }
        }
        if (skipped.length) st.skipped = skipped.join(', ');
      }
      for (const evs of batches) {
        for (const e of evs) {
          if (e.endDate < today || e.date > last) continue;
          if (e.endDate > addDays(e.date, e.long || src.long ? 400 : 14)) continue;   // exhibitions (long) can run for months; other long ranges are usually season passes
          const key = e.title.toLowerCase().replace(/\W+/g, ' ').trim() + '|' + e.date;
          const slot = e.from && e.where ? 'at|' + e.where.toLowerCase().replace(/\W+/g, ' ').trim() + '|' + e.date + '|' + e.from : '';   // the same show listed by two sites under different titles
          if (seen.has(key) || (slot && seen.has(slot))) continue;
          if ((src.fuzzyDedupe || isFT(src)) && events.some((x) => sameEvent(e, x))) { st.dupes = (st.dupes || 0) + 1; continue; }   // a news site lists the same show under a headline
          seen.add(key); if (slot) seen.add(slot); st.count++;
          const { long, ...ev } = e; events.push({ ...ev, feed: st.name, ...(areas && (e.area || areaOf(e.where)) ? { area: e.area || areaOf(e.where) } : {}), ...(src.hideSource || isDF(src) || isFOS(src) || isSV(src) || isArte(src) || isCLC(src) || isAlfieri(src) || isOdeon(src) ? {} : { source: st.name }), ...(src.kind ? { kind: String(src.kind) } : {}), ...(e.category || src.category ? { category: String(e.category || src.category) } : {}), ...(churchCat(e.category || src.category, e.where) ? { category: 'church' } : {}) });
        }
      }
      if (isSV(src)) { try { soon.push(...await svSoon(src)); } catch (err) { soonFailed = true; log.warn('Florence feed "' + st.name + '" coming soon: ' + String(err && err.message || err).slice(0, 120)); } }
      if (!st.count) st.note = 'no events found';
    } catch (err) { st.ok = false; st.error = String(err && err.message || err).slice(0, 120); log.warn('Florence feed "' + st.name + '": ' + st.error); }
    status.push(st);
  }
  markFilmLanguages(events);
  events.sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from));
  return { updated: now.toISOString(), sources: status, events: events.slice(0, 2000), soon, ...(soonFailed ? { soonFailed } : {}) };
}

module.exports = { churchCat, sanMiniatoPosts, santoSpiritoEvents0, lutheranEvents0, tribeEvents0, smnCards, churchFeast, santaCroceCards, santaCroceWhen, ftListing, ftDetail, sameEvent, bifWhen, bifListing, bifDetail, flaStrip, flsListing, flsTicketPage, flaListing, flaDetail, flaWhen, tattiListing, tattiDetail, tattiWhere, laPietraPosts, arteDetail, filmLanguage, markFilmLanguages, odeonSynopsis, alfieriBlurbs, odeonProgramme, alfieriPosts, clcProgramme, arteListing, parsePrice, areaOf, shortText, fosDesc, fosCards, fosReplicas, dfListing, dfDetail, parseIcs, parseAny, jsonLdEvents, rssEvents, syncAll, sourceUrls };
