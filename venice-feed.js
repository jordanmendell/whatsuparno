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

// mentelocale.it (the province-wide listings site) has its own reader, shared with Milan: mentelocale-feed.js.
const READERS = { fenice: feniceEvents, guggenheim: guggenheimEvents, unive: univeEvents };
module.exports = { READERS, feniceListing, guggListing, univeListing };
