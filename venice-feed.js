// Venice event sources: one reader per site, used by syncAll in florence-feed.js (which passes its helpers in `h`).
// Each returns events in the feed's shape: { uid, title, date, endDate, from, to, where, url, desc, category, image? }.
// Sources checked on 2026-12-19/20: pages fetch without a bot check and robots.txt allows them.
// Not used: the City of Venice's own sites (veneziaunica.it, comune.venezia.it, and with them the Circuito Cinema programme) sit behind
// an Incapsula bot check; Fondazione Cini behind Cloudflare; Teatro Stabile del Veneto (Goldoni) draws its programme from a private API
// (its Venice shows reach us through mentelocale.it).

const MONTHS_IT = { gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12,
  gen: 1, feb: 2, mar: 3, apr: 4, mag: 5, giu: 6, lug: 7, ago: 8, set: 9, ott: 10, nov: 11, dic: 12 };
const iso = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
const hhmm = (h, m) => String(h).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// ---- Teatro La Fenice (/calendario/): the whole season in one page, one block per performance with data-* attributes
// (start "2027-01-23T19:00:00", title, link), a category line ("Opera 2026/27", "Musikàmera", "Danza 2026/27", "conferenze") and the hall
// (Teatro La Fenice, Teatro Malibran, Sale Apollinee).
const FENICE_PLACES = { 'teatro la fenice': 'Teatro La Fenice, Campo San Fantin 1965 (San Marco)', 'teatro malibran': 'Teatro Malibran, Cannaregio 5873 (near Rialto)',
  'sale apollinee': 'Sale Apollinee, Teatro La Fenice, Campo San Fantin 1965 (San Marco)' };
function feniceCategory(label) {
  const l = String(label || '').toLowerCase();
  if (/danza|balletto/.test(l)) return 'theatre';
  if (/conferenz|incontr|lezion/.test(l)) return 'talks';
  return 'music';   // opera, symphonic concerts, Musikàmera chamber music, jazz
}
function feniceListing(html, h) {
  const out = [];
  for (const b of String(html).split('class="sn_calendar_block_list_row_group_i"').slice(1)) {
    const start = /data-sn-calendar-event-start="(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(b), title = /data-sn-calendar-event-title="([^"]*)"/.exec(b), link = /data-sn-calendar-event-link="([^"]*)"/.exec(b);
    if (!start || !title) continue;
    const cat = /class="category">([\s\S]*?)<\/div>/.exec(b), place = /class="place">([\s\S]*?)<\/div>/.exec(b), img = /<figure><img src="([^"]+)"/.exec(b);
    const label = cat ? h.decode(cat[1]).replace(/\s+/g, ' ').trim() : '', hall = place ? h.decode(place[1]).replace(/\s+/g, ' ').trim() : '';
    if (/^altri$/i.test(label) && !hall) continue;
    const date = start[1], from = start[2] + ':' + start[3], url = link ? h.decode(link[1]) : 'https://www.teatrolafenice.it/calendario/';
    out.push({ uid: ('fenice|' + url + '|' + date + '|' + from).slice(0, 200), title: h.decode(title[1]).slice(0, 120), date, endDate: date, from, to: '',
      where: FENICE_PLACES[hall.toLowerCase()] || hall || 'Teatro La Fenice', url, desc: label.replace(/\s*\d{4}\/\s*\d{2}\s*$/, '').trim(), category: feniceCategory(label), ...(img ? { image: img[1] } : {}) });
  }
  return out;
}
async function feniceEvents(src, now, h) {
  const today = h.today(now);
  return feniceListing(await h.fetchText(src.url), h).filter((e) => e.date >= today);
}

// ---- Peggy Guggenheim Collection (/it/mostre-eventi/eventi/): the next few days, each with time, type and title. Most entries are the
// daily 10-minute "Peggy Talk"/"Art Talk" included in the ticket and online courses; those are left out, the rest (Kids Days, screenings,
// special evenings) kept.
function guggListing(html, h, origin) {
  const out = [];
  for (const day of String(html).split('class="EventList-dayList').slice(1)) {
    const ts = /datetime="(\d{9,11})"/.exec(day); if (!ts) continue;
    const date = new Date(+ts[1] * 1000 + 12 * 3600e3).toISOString().slice(0, 10);   // the day's midnight in Venice; noon UTC lands on the same day
    for (const a of day.split('<article class="EventList-event').slice(1)) {
      const title = /EventList-event-title-inner">([\s\S]*?)<\/span>/.exec(a), link = /href="([^"]+)"/.exec(a);
      if (!title || !link) continue;
      const name = h.decode(title[1]).replace(/\s+/g, ' ').trim(), type = h.decode((/EventList-event-type">([\s\S]*?)<\/p>/.exec(a) || [])[1] || '').trim();
      if (/^(peggy talk|art talk)/i.test(name) || /online/i.test(type) || /membership|soci\b/i.test(a.slice(0, 400))) continue;
      const t = /EventList-event-time">\s*(\d{1,2})[:.](\d{2})(?:\s*-\s*(\d{1,2})[:.](\d{2}))?/.exec(a), abs = /EventList-event-abstract">([\s\S]*?)<\/p>/.exec(a);
      const img = /data-srcset="([^"\s]+)/.exec(a), url = new URL(h.decode(link[1]), origin).href;
      out.push({ uid: ('pgc|' + url + '|' + date).slice(0, 200), title: name.slice(0, 120), date, endDate: date, from: t ? hhmm(t[1], t[2]) : '', to: t && t[3] ? hhmm(t[3], t[4]) : '',
        where: 'Peggy Guggenheim Collection, Dorsoduro 701', url, desc: [type, abs ? h.shortText(abs[1]) : ''].filter(Boolean).join(' · '),
        category: /proiezion/i.test(type) ? 'film' : 'talks', ...(img ? { image: new URL(img[1], origin).href } : {}) });
    }
  }
  return out;
}
async function guggenheimEvents(src, now, h) { return guggListing(await h.fetchText(src.url), h, new URL(src.url).origin); }

// ---- Ca' Foscari University agenda (/data/agenda/): "20 Dic 2026", hour, a type and the room. Seminars and lessons are for students;
// public talks, book presentations, shows and ceremonies are kept. Cancelled ones ("ANNULLATA:") are dropped.
const UNIVE_KEEP = /conferenza|presentazione|dibattito|spettacolo|esposizione|cerimonia|manifestazione|concerto|proiezione/i;
function univeListing(html, h, origin) {
  const out = [];
  for (const c of String(html).split('<div class="card evento">').slice(1)) {
    const day = /<strong>(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})<\/strong>/.exec(c), title = /card-title">\s*<a href="([^"]+)">([\s\S]*?)<\/a>/.exec(c);
    const type = h.decode((/text-muted">([^<]+)/.exec(c) || [])[1] || '');
    if (!day || !title || !MONTHS_IT[day[2].toLowerCase()] || !UNIVE_KEEP.test(type)) continue;
    const name = h.decode(title[2]).replace(/\s+/g, ' ').trim(); if (/^annullat/i.test(name)) continue;
    const time = /bi-clock"><\/i>\s*(\d{1,2})[:.](\d{2})/.exec(c), room = /<p class="card-text">([\s\S]*?)<\/p>/.exec(c), img = /<img src="([^"]+)"/.exec(c);
    const date = iso(day[3], MONTHS_IT[day[2].toLowerCase()], day[1]), url = new URL(h.decode(title[1]), origin).href, where = room ? h.decode(room[1]).replace(/\s+/g, ' ').trim() : '';
    if (/^online$|zoom|teams/i.test(where)) continue;   // online only
    out.push({ uid: ('unive|' + url + '|' + date).slice(0, 200), title: name.slice(0, 120), date, endDate: date, from: time ? hhmm(time[1], time[2]) : '', to: '',
      where: (where ? where + ', ' : '') + 'Università Ca\' Foscari', url, desc: type, category: /spettacolo|concerto/i.test(type) ? 'music' : /esposizione/i.test(type) ? 'exhibition' : /cerimonia|manifestazione/i.test(type) ? 'festival' : 'talks',
      ...(img ? { image: new URL(img[1], 'https:' + '//apps.unive.it').href.replace(/^http:/, 'https:') } : {}) });
  }
  return out;
}
async function univeEvents(src, now, h) { return univeListing(await h.fetchText(src.url), h, new URL(src.url).origin); }

// ---- mentelocale.it (/venezia/): the next ~4 weeks of events across the province, ~120 cards (title, first date, place, "(Dolo)" when
// outside Venice). Each event's own page has schema.org Event data (dates, place, town) and a section tag ("Musica", "Teatro", "Mostre"…);
// it is read once and remembered (e.page), so later runs only read the new ones. Kept: the city of Venice, which includes the islands
// and the mainland (Mestre, Marghera). Mestre ones say so in the place line.
const ML_TOWNS = /^(venezia|venice|mestre|marghera|lido|lido di venezia|murano|burano|torcello|giudecca|pellestrina|malamocco|favaro veneto|zelarino|chirignago|campalto|tessera|venezia[- ]mestre|venezia lido|venezia[- ]marghera)$/i;
const ML_MAINLAND = /mestre|marghera|favaro|zelarino|chirignago|campalto|tessera|bissuola|teatro del parco|toniolo|teatro corso|candiani|\bm9\b/i;   // the mainland, and its theatres
// mentelocale gives the province ("Venezia") as the town for most venues, so the other towns of the province, and theatres there that are
// often named without their town, are spotted in the place and description.
const ML_PROVINCE = /\b(annone veneto|campagna lupia|campolongo|camponogara|caorle|cavallino|treporti|cavarzere|ceggia|chioggia|sottomarina|cinto caomaggiore|cona|concordia sagittaria|dolo|eraclea|fiesso d.artico|fossalta|fossò|gruaro|jesolo|marcon|martellago|meolo|mira|mirano|musile|noale|noventa di piave|pianiga|portogruaro|pramaggiore|quarto d.altino|salzano|san don[aà]|san michele al tagliamento|bibione|san stino|santa maria di sala|scorz[eè]|spinea|stra|teglio veneto|torre di mosto|vigonovo|oriago|gambarare)\b/i;
const ML_PROVINCE_VENUES = /pascutto|russolo|tullio serafin|metropolitano astra|villa dei leoni|auditorium a\.? ?vivaldi|teatro mirano|teatro italia/i;
function mlCategory(tag, text) {
  const t = String(tag || '').toLowerCase();
  if (/musica|concert|jazz|opera|lirica/.test(t)) return 'music';
  if (/teatro|danza|spettacol|cabaret|musical|comic/.test(t)) return 'theatre';
  if (/mostr|arte|fotograf/.test(t)) return 'exhibition';
  if (/cinema|film/.test(t)) return 'film';
  if (/incontr|libri|conferenz|visit|tour|cultura|letteratur/.test(t)) return 'talks';
  if (/feste|festa|sagr|carneval|natale|tradizion|manifestazion|fier|festival/.test(t)) return 'festival';
  if (/bambin|famigl/.test(t)) return /teatro|spettacolo|fiaba/i.test(text) ? 'theatre' : /concerto|musica/i.test(text) ? 'music' : '';
  return '';   // museums (covered by our own list), food, sport, nightlife, courses
}
function mlListing(html, origin) {
  const out = [], seen = new Set();
  for (const m of String(html).matchAll(/<a class="lab-(?:cc|lead)[^"]*" href="(\/venezia\/\d{4,}-[^"#?]+\.htm)"([\s\S]*?)<\/a>/g)) {
    if (seen.has(m[1])) continue; seen.add(m[1]);
    const place = /lab-(?:cc|lead)-place">([\s\S]*?)<\/div>/.exec(m[2]);
    out.push({ url: new URL(m[1], origin).href, place: place ? place[1] : '' });
  }
  return out;
}
// "ore 21", "alle 20.30", "dalle 18:00 alle 20:00": the hour, when the page names exactly one.
function mlHour(text) {
  const hs = [...String(text || '').matchAll(/\b(?:ore|alle|dalle|h\.?)\s*(\d{1,2})(?:[:.](\d{2}))?(?!\s*(?:euro|€|anni|minuti|%))/gi)].map((x) => (+x[1] < 24 && +x[1] >= 7 ? hhmm(x[1], x[2]) : '')).filter(Boolean);
  const u = [...new Set(hs)];
  return u.length === 1 ? u[0] : u.length === 2 && /dalle/i.test(text) ? u[0] : '';
}
function mlDetail(html, h, url) {
  let ev = null;
  for (const m of String(html).matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { for (const n of [].concat(JSON.parse(m[1].trim()))) if (n && n['@type'] === 'Event') ev = n; } catch { /* skipped */ }
  }
  if (!ev) return { src: url, skip: 'no event data' };
  const s = String(html), tag = h.decode((/<span class="tagpill">([\s\S]*?)<\/span>/.exec(s) || [])[1] || '').trim();
  const loc = ev.location || {}, addr = loc.address || {}, town = h.decode(typeof addr === 'string' ? addr : addr.addressLocality || '').trim();
  const when = h.decode((/>Quando<\/div>\s*<div class="val">([\s\S]*?)<\/div>/.exec(s) || [])[1] || '').replace(/<[^>]+>/g, ' ');
  const map = h.decode((/class="ev-mappa" href="[^"]*query=([^"&]*)/.exec(s) || [])[1] || '');
  const desc = h.decode(ev.description || '');
  return { src: url, title: h.decode(ev.name).slice(0, 120), date: String(ev.startDate || '').slice(0, 10), endDate: String(ev.endDate || ev.startDate || '').slice(0, 10),
    from: mlHour(when + ' ' + desc), mapQ: decodeURIComponent(map.replace(/\+/g, ' ')).slice(0, 120), place: h.decode(loc.name || '').trim(), street: h.decode(typeof addr === 'string' ? '' : addr.streetAddress || '').trim(), town, tag,
    desc: h.shortText(desc.length > 140 ? desc.replace(/\s+\S*$/, '…') : desc), image: [].concat(ev.image || [])[0] || '' };
}
// Pages read and left out (another town, no category, no Event data): not read again until the server restarts.
const mlSkipped = new Set();
async function mentelocaleEvents(src, now, h) {
  const origin = new URL(src.url).origin, today = h.today(now), out = [];
  const items = mlListing(await h.fetchText(src.url), origin);
  let fetched = 0;
  for (const it of items) {
    if (/\(([^)]+)\)\s*$/.test(it.place) && !ML_TOWNS.test(/\(([^)]+)\)\s*$/.exec(it.place)[1].trim())) continue;   // "(Dolo)": another town, no need to read it
    if (mlSkipped.has(it.url)) continue;
    let p = h.pageKnown.get(it.url);
    if (!p) {
      if (fetched >= (src.maxPages || 60)) continue;   // the rest are read on the next runs
      if (fetched) await sleep(400);
      fetched++;
      try { p = mlDetail(await h.fetchText(it.url), h, it.url); } catch { continue; }
    }
    const placeText = [p.place, p.street, p.mapQ, it.place].join(' ');
    if (p.skip || !p.date || !ML_TOWNS.test(p.town || 'venezia') || ML_PROVINCE.test(placeText) || ML_PROVINCE_VENUES.test(placeText)
      || ML_PROVINCE.test((/\b(?:a|di|in)\s+([A-Z][\wàèéìòù'.]+(?:\s+(?:di|d'|al)?\s*[A-Z][\wàèéìòù']+)?)/.exec(p.desc) || [])[1] || '')) { mlSkipped.add(it.url); continue; }
    const category = mlCategory(p.tag, p.title + ' ' + p.desc);
    const long = category === 'exhibition', endDate = p.endDate && p.endDate >= p.date ? p.endDate : p.date;
    // Museums listed as year-long "exhibitions" (our own museum list covers them) and season-long runs are left out.
    if (!category || (!long && dayDiff(p.date, endDate) > 14) || (long && (dayDiff(p.date, endDate) > 300 || /^(museo|muse[io]|visita)/i.test(p.title)))) { mlSkipped.add(it.url); continue; }
    if (endDate < today) continue;
    const mainland = ML_MAINLAND.test(p.town) || ML_MAINLAND.test(p.street) || ML_MAINLAND.test(p.place);
    const place = (p.place || p.town).replace(/\s+-\s+venezia(\s+-\s+[\d\s]+)?$/i, '').replace(/,\s*venezia$/i, '').trim();
    const where = [place, p.street && !place.includes(p.street) ? p.street : '', mainland && !/mestre/i.test(place) ? 'Mestre' : ''].filter(Boolean).join(', ');
    out.push({ uid: ('ml|' + it.url).slice(0, 200), title: p.title, date: p.date, endDate, from: endDate === p.date ? p.from : '', to: '', where: where.slice(0, 160), url: it.url,
      desc: p.desc, category, ...(long ? { long: true } : {}), ...(p.image ? { image: p.image } : {}), page: p });
  }
  return out;
}

const READERS = { fenice: feniceEvents, guggenheim: guggenheimEvents, unive: univeEvents, mentelocale: mentelocaleEvents };
module.exports = { READERS, feniceListing, guggListing, univeListing, mlListing, mlDetail, mlHour, mlCategory };
