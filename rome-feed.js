// Rome event sources: one reader per site, used by syncAll in florence-feed.js (which passes its helpers in `h`).
// Each returns events in the feed's shape: { uid, title, date, endDate, from, to, where, url, desc, category, image? }.
// Sources checked on 2026-12-19: pages fetch without a bot check and robots.txt allows them.

const MONTHS_IT = { gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12,
  gen: 1, feb: 2, mar: 3, apr: 4, mag: 5, giu: 6, lug: 7, ago: 8, set: 9, ott: 10, nov: 11, dic: 12 };
const MONTHS_EN = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const iso = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
const hhmm = (h, m) => String(h).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Auditorium Parco della Musica (/it/eventi/page/N/): 8 cards a page in date order, each with genres, title, "Sabato 19 Dicembre 2026", "h. 18:00", hall.
// Also lists Accademia di Santa Cecilia's concerts (their links go to santacecilia.it).
const AUD_PLACE = 'Auditorium Parco della Musica, Viale Pietro de Coubertin 30';
function audCategory(label) {
  const l = String(label || '').toLowerCase();
  if (/teatro|danza|circo|magia/.test(l)) return 'theatre';
  if (/cinema/.test(l)) return 'film';
  if (/incontri|lezioni|visite guidate/.test(l)) return 'talks';
  if (/mostre/.test(l)) return 'exhibition';
  if (/classica|jazz|pop|rock|autore|world|gospel|elettronica|rap|crossover|colonne sonore|contemporanea/.test(l)) return 'music';
  return '';
}
function audListing(html, h) {
  const out = [];
  for (const b of String(html).split(/<div class="event-card\b/).slice(1)) {
    const link = /<a class="apm-card-link" href="([^"]+)"/.exec(b), title = /class="text-card-title">([\s\S]*?)<\/span>/.exec(b), day = /class="text-subtitle">([\s\S]*?)<\/span>/.exec(b);
    if (!link || !title || !day) continue;
    const d = /(\d{1,2})\s+([a-zà-ù]+)\s+(\d{4})/i.exec(h.decode(day[1])); if (!d || !MONTHS_IT[d[2].toLowerCase()]) continue;
    const date = iso(d[3], MONTHS_IT[d[2].toLowerCase()], d[1]);
    const time = /class="text-intro">\s*h\.\s*(\d{1,2})[:.](\d{2})/.exec(b), hall = /class="text-body-small">([\s\S]*?)<\/span>/.exec(b);
    const label = /class="text-label">([\s\S]*?)<\/span>/.exec(b), series = /event-card-descr-label[^>]*>([\s\S]*?)<\/span>/.exec(b), img = /data-srcset="([^"\s]+)/.exec(b);
    const name = h.decode(title[1]).slice(0, 120), cat = audCategory(label && h.decode(label[1]));
    if (!cat) continue;   // family workshops, schools and other things with no public genre
    const room = hall ? h.decode(hall[1]) : '';
    out.push({ uid: ('aud|' + link[1] + '|' + date).slice(0, 200), title: name, date, endDate: date, from: time ? hhmm(time[1], time[2]) : '', to: '',
      where: room && !/auditorium/i.test(room) ? room + ', ' + AUD_PLACE : AUD_PLACE, url: h.decode(link[1]),
      desc: [series ? h.decode(series[1]) : '', label ? h.decode(label[1]) : ''].filter(Boolean).join(' · '), category: cat, ...(img ? { image: img[1] } : {}) });
  }
  return out;
}
async function auditoriumEvents(src, now, h) {
  const base = src.url.replace(/\/?$/, '/'), out = [], last = h.addDays(h.today(now), src.days || 45);
  for (let n = 1; n <= (src.pages || 40); n++) {
    let page;
    try { page = audListing(await h.fetchText(n === 1 ? base : base + 'page/' + n + '/'), h); } catch (e) { if (n === 1) throw e; break; }
    if (!page.length) break;
    out.push(...page);
    if (page[page.length - 1].date > last) break;
    await sleep(300);
  }
  return out;
}

// ---- Teatro di Roma (/calendario/): cards of shows (Argentina, India, Torlonia, Valle) with a date range; each show's own page has
// "Le date" boxes (data-id="09/01/2027") and a time slot list per day ("Spettacolo ore 20:00"). A show page is read again once a day at most.
function tdrListing(html, h) {
  const out = [], seen = new Set();
  for (const b of String(html).split(/<div class="w-full max-w-sm\s*">/).slice(1)) {
    const link = /<a href="(https:\/\/www\.teatrodiroma\.net\/spettacoli\/[^"]+)"/.exec(b), title = /<h5 role="heading"[^>]*>([\s\S]*?)<\/h5>/.exec(b);
    if (!link || !title || seen.has(link[1])) continue;
    seen.add(link[1]);
    const venue = /<h5 class="text-sm[^"]*">([\s\S]*?)<\/h5>/.exec(b), img = /<img[^>]+src="([^"]+)"/.exec(b);
    out.push({ url: link[1], title: h.decode(title[1]).slice(0, 120), venue: venue ? h.decode(venue[1]) : '', image: img ? img[1] : '' });
  }
  return out;
}
const TDR_PLACES = { 'Teatro Argentina': 'Teatro Argentina, Largo di Torre Argentina 52', 'Teatro India': 'Teatro India, Lungotevere Vittorio Gassman 1', 'Teatro Torlonia': 'Teatro Torlonia, Via Lazzaro Spallanzani 1A', 'Teatro Valle': 'Teatro Valle, Via del Teatro Valle 21' };
function tdrShow(html, h) {
  const s = String(html), slots = [];
  for (const m of s.matchAll(/<div class="timeslots[^"]*" data-day-id="(\d{2})\/(\d{2})\/(\d{4})"[^>]*>([\s\S]*?)(?=<div class="timeslots|<\/section>|$)/g)) {
    const date = iso(m[3], m[2], m[1]), times = [...m[4].matchAll(/Spettacolo ore\s*<strong>(\d{1,2})[:.](\d{2})<\/strong>/g)].map((t) => hhmm(t[1], t[2]));
    for (const from of times.length ? [...new Set(times)] : ['']) slots.push({ date, from });
  }
  const og = /<meta property="og:description" content="([^"]*)"/.exec(s);
  const body = /Lo spettacolo<\/h\d>([\s\S]*?)<h\d/.exec(s);
  return { slots, desc: h.shortText(body ? body[1] : og ? og[1] : '') };
}
async function teatroDiRomaEvents(src, now, h) {
  const shows = tdrListing(await h.fetchText(src.url), h), out = [], dayAgo = now.getTime() - 20 * 3600e3;
  for (const sh of shows.slice(0, 40)) {
    let page = h.pageKnown.get(sh.url);
    if (!page || !(Date.parse(page.at) > dayAgo)) {
      try { page = { src: sh.url, at: now.toISOString(), ...tdrShow(await h.fetchText(sh.url), h) }; } catch { if (!page) continue; }
      await sleep(300);
    }
    const where = TDR_PLACES[sh.venue] || (sh.venue ? sh.venue + ', Roma' : 'Teatro di Roma');
    const cat = /concert|orchestra|musica/i.test(sh.title) ? 'music' : 'theatre';
    // The page read is kept on the show's first performance only (the next run reuses it from there).
    page.slots.forEach((sl, i) => out.push({ uid: ('tdr|' + sh.url + '|' + sl.date + '|' + sl.from).slice(0, 200), title: sh.title, date: sl.date, endDate: sl.date, from: sl.from, to: '', where, url: sh.url, desc: page.desc, category: cat, ...(i ? {} : { page }), ...(sh.image ? { image: sh.image } : {}) }));
  }
  return out;
}

// ---- Teatro Quirino: its events calendar exports every performance as iCal (/events.ics), at midnight (no time given).
async function quirinoEvents(src, now, h) {
  return h.parseIcs(await h.fetchText(src.url)).map((e) => ({ ...e, uid: 'quirino|' + e.uid, from: e.from === '00:00' ? '' : e.from, to: e.to === '00:00' ? '' : e.to, where: 'Teatro Quirino, Via delle Vergini 7', category: 'theatre' }));
}

// ---- Cinema Farnese (home page): the week's programme, a block per film per day (class "movie 2026-12-19"), each showing "19:30 vos ita" or "15:00 ita".
function farneseProgramme(html, h) {
  const out = [];
  for (const m of String(html).matchAll(/<div class="movie\s+(\d{4}-\d{2}-\d{2})[^"]*"[^>]*>([\s\S]*?)(?=<div class="movie\s+\d{4}|<\/section>|$)/g)) {
    const date = m[1], b = m[2], title = /class="titolo_movie">([\s\S]*?)<\/span>/.exec(b), link = /href="(https:\/\/www\.cinemafarnese\.it\/movie\/[^"]+)"/.exec(b), img = /<img src="([^"]+)"/.exec(b);
    if (!title) continue;
    for (const t of b.matchAll(/class='movie_orari[^']*'[^>]*>(\d{1,2})[:.](\d{2})\s*([^<]*)</g)) {
      const vos = /\bvos\b|\bv\.o\./i.test(t[3]), from = hhmm(t[1], t[2]), name = h.decode(title[1]).slice(0, 120);
      out.push({ uid: ('farnese|' + date + '|' + from + '|' + name).slice(0, 200), title: name, date, endDate: date, from, to: '', where: 'Cinema Farnese, Piazza Campo de\u2019 Fiori 56',
        url: link ? link[1] : 'https://www.cinemafarnese.it/', desc: vos ? 'Versione originale con sottotitoli in italiano.' : 'In italiano.', category: 'film', ...(vos ? { ov: true } : { in_it: true }), ...(img ? { image: img[1] } : {}) });
    }
  }
  return out;
}
async function farneseEvents(src, now, h) { return farneseProgramme(await h.fetchText(src.url), h); }

// ---- Casa del Cinema (home page): the next screenings, each card with a title, "21 Dicembre 2026" and "20:00". Titles carry "(v.o.s.)" for subtitled films.
function cdcHome(html, h) {
  const out = [], seen = new Set();
  for (const b of String(html).split(/<div class="gt-event-style-1"/).slice(1)) {
    const link = /<div class="gt-title"><a href="([^"]+)">([\s\S]*?)<\/a>/.exec(b), day = /gt-start-date[\s\S]*?<span>([^<]+)<\/span>/.exec(b), time = /gt-start-time[\s\S]*?<span>(\d{1,2})[:.](\d{2})/.exec(b), img = /<img[^>]+src="([^"]+)"/.exec(b);
    if (!link || !day) continue;
    const d = /(\d{1,2})\s+([a-zà-ù]+)\s+(\d{4})/i.exec(h.decode(day[1])); if (!d || !MONTHS_IT[d[2].toLowerCase()]) continue;
    const date = iso(d[3], MONTHS_IT[d[2].toLowerCase()], d[1]), name = h.decode(link[2]).slice(0, 120), from = time ? hhmm(time[1], time[2]) : '';
    const key = name + date + from; if (seen.has(key)) continue; seen.add(key);
    const vos = /\(v\.?o\.?s?\.?\)/i.test(name);
    out.push({ uid: ('cdc|' + link[1] + '|' + date + '|' + from).slice(0, 200), title: name.replace(/\s*\(v\.?o\.?s?\.?\)\s*/i, ' ').trim(), date, endDate: date, from, to: '', where: 'Casa del Cinema, Largo Marcello Mastroianni 1 (Villa Borghese)',
      url: link[1], desc: vos ? 'Versione originale con sottotitoli in italiano.' : '', category: 'film', ...(vos ? { ov: true } : {}), ...(img ? { image: img[1] } : {}) });
  }
  return out;
}
async function casaDelCinemaEvents(src, now, h) { return cdcHome(await h.fetchText(src.url), h); }

// ---- American Academy in Rome (/events): lectures and conversations, "Thursday, January 14, 2027", "6:00 PM–7:30 PM", place "Rome" (New York ones skipped).
function aarListing(html, h, origin) {
  const out = [];
  for (const b of String(html).split(/<article class="ac">/).slice(1)) {
    const day = /class="event-date">([^<]+)</.exec(b), title = /<h2 class="title[^"]*"><span>([\s\S]*?)<\/span>/.exec(b), link = /<a href=["']?([^"'\s>]+)/.exec(b.slice(b.indexOf('ac-panel')));
    const place = /field-events-rel-places[^>]*>([\s\S]*?)<\/div>/.exec(b), type = /class="event-term"[^>]*>([^<]+)</.exec(b);
    if (!day || !title || (place && !/rome|roma/i.test(h.decode(place[1]))) || (type && /benefit|gala/i.test(type[1]))) continue;
    const d = /([a-z]+)\s+(\d{1,2}),\s*(\d{4})/i.exec(day[1]); if (!d || !MONTHS_EN[d[1].toLowerCase()]) continue;
    const t = /class="event-time">\s*(\d{1,2}):(\d{2})\s*(AM|PM)(?:\s*[–-]\s*(\d{1,2}):(\d{2})\s*(AM|PM))?/i.exec(b);
    const to24 = (hh, mm, ap) => hhmm((+hh % 12) + (/pm/i.test(ap) ? 12 : 0), mm);
    const date = iso(d[3], MONTHS_EN[d[1].toLowerCase()], d[2]), url = link ? new URL(link[1], origin).href : origin + '/events';
    const desc = /<div class="field field-events-summary[^>]*>([\s\S]*?)<\/div>/.exec(b) || /<p>([\s\S]*?)<\/p>/.exec(b);
    out.push({ uid: ('aar|' + url + '|' + date).slice(0, 200), title: h.decode(title[1]).slice(0, 120), date, endDate: date, from: t ? to24(t[1], t[2], t[3]) : '', to: t && t[4] ? to24(t[4], t[5], t[6]) : '',
      where: 'American Academy in Rome, Via Angelo Masina 5', url, desc: h.shortText(desc ? desc[1] : ''), category: 'talks', lang: 'en' });
  }
  return out;
}
async function aarEvents(src, now, h) { return aarListing(await h.fetchText(src.url), h, new URL(src.url).origin); }

const READERS = { auditorium: auditoriumEvents, teatrodiroma: teatroDiRomaEvents, quirino: quirinoEvents, farnese: farneseEvents, casadelcinema: casaDelCinemaEvents, aarome: aarEvents };
module.exports = { READERS, audListing, tdrListing, tdrShow, farneseProgramme, cdcHome, aarListing };
