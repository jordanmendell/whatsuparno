// Milan event sources: one reader per site, used by syncAll in florence-feed.js (which passes its helpers in `h`).
// Each returns events in the feed's shape: { uid, title, date, endDate, from, to, where, url, desc, category, image? }.
// Sources checked on 2026-12-21: pages fetch without a bot check and robots.txt allows them. mentelocale.it/milano has its own reader
// (mentelocale-feed.js, shared with Venice); arte.it uses the arte.it reader in florence-feed.js.
// Not used: the City of Milan's own sites (comune.milano.it, yesmilano.it) and Fondazione Prada sit behind bot checks; Teatro Franco
// Parenti and Triennale draw their calendars with JavaScript (their shows reach us through mentelocale.it).

const MONTHS_IT = { gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12 };
const iso = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
const hhmm = (h, m) => String(h).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (h, s) => h.decode(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const ogImage = (html) => (/<meta property="og:image" content="([^"]+)"/.exec(String(html)) || [])[1] || '';
// A day named without its year ("giovedì 14 Gennaio"): this year, or next year when that month is already well past.
function yearFor(month, today) {
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  return month < m - 1 ? y + 1 : y;
}

// ---- Teatro alla Scala (/it/calendario.html): the whole calendar, every month of several seasons, in one page. Each performance is a link
// with a type class (mcl-type-opera, -balletto, -concerti, -incontri_spazio_scala, -grandi_spettacoli_per_piccoli), a datetime, the title and
// one or two "author" lines (composer or choreographer, then the subscription series). Days of the next and previous month are repeated in
// each month's grid, so the same performance shows up twice; the uid keeps one.
const SCALA_PLACE = 'Teatro alla Scala, Piazza della Scala';
function scalaCategory(type, url) {
  if (/balletto/.test(type)) return 'theatre';
  if (/incontri/.test(type) || /museoscala\.org/.test(url)) return 'talks';
  if (/fuori_sede/.test(type)) return '';   // performances away from Milan
  return 'music';   // opera, concerts, the children's opera series, the Filarmonica's concerts
}
function scalaListing(html, h, origin) {
  const out = [], seen = new Set();
  for (const m of String(html).matchAll(/<a id="evt-\d+" class="mcl-evt-a ([^"]*)" href="([^"]+)"[\s\S]*?<\/article>/g)) {
    const b = m[0], when = /datetime="(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(b), title = /mcl-evt-title">([\s\S]*?)<\/h2>/.exec(b);
    if (!when || !title) continue;
    const url = new URL(h.decode(m[2]), origin).href, date = when[1], from = when[2] + ':' + when[3], category = scalaCategory(m[1], url);
    const uid = ('scala|' + url + '|' + date + '|' + from).slice(0, 200);
    if (!category || seen.has(uid)) continue; seen.add(uid);
    const authors = [...b.matchAll(/mcl-evt-author">([\s\S]*?)<\/address>/g)].map((a) => clean(h, a[1])).filter((a) => a && !/^(turno|fuori abb|stagione sinfonica)/i.test(a));
    const img = /<img class="[^"]*" src="([^"]+)"/.exec(b);
    out.push({ uid, title: clean(h, title[1]).slice(0, 120), date, endDate: date, from, to: '', where: /museoscala\.org/.test(url) ? 'Museo Teatrale alla Scala, Largo Ghiringhelli 1' : SCALA_PLACE,
      url, desc: authors.join(' · '), category, ...(img ? { image: new URL(img[1], origin).href } : {}) });
  }
  return out;
}
async function scalaEvents(src, now, h) {
  const today = h.today(now);
  return scalaListing(await h.fetchText(src.url), h, new URL(src.url).origin).filter((e) => e.date >= today);
}

// ---- Piccolo Teatro (/it/calendar): a month grid, each day a list of performances with title, time and stage. Later months are read with
// ?calendar_timestamp=<the 1st of the month, midnight in Milan, as Unix seconds>.
const PICCOLO_PLACES = { 'teatro strehler': 'Piccolo Teatro Strehler, Largo Greppi 1', 'teatro grassi': 'Piccolo Teatro Grassi, Via Rovello 2',
  'teatro studio melato': 'Teatro Studio Melato, Via Rivoli 6' };
function piccoloMonth(html, h, origin) {
  const out = [];
  for (const td of String(html).split('<td data-calendar-view-day').slice(1)) {
    const day = /timestamp\s*=\s*"(\d{4}-\d{2}-\d{2})/.exec(td); if (!day) continue;
    for (const li of td.split('class="calendar-view-day__row"').slice(1)) {
      const title = /title-item"><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(li), time = /time-item"><a[^>]*>\s*(\d{1,2})[:.](\d{2})/.exec(li);
      if (!title) continue;
      const stage = clean(h, (/theatre-item">([\s\S]*?)<\/span>/.exec(li) || [])[1]), img = /<img[^>]+src="([^"]+)"/.exec(li);
      const url = new URL(h.decode(title[1]), origin).href, from = time ? hhmm(time[1], time[2]) : '';
      out.push({ uid: ('piccolo|' + url + '|' + day[1] + '|' + from).slice(0, 200), title: clean(h, title[2]).slice(0, 120), date: day[1], endDate: day[1], from, to: '',
        where: PICCOLO_PLACES[stage.toLowerCase()] || (stage ? stage + ', Piccolo Teatro di Milano' : 'Piccolo Teatro di Milano'), url, desc: '', category: 'theatre',
        ...(img ? { image: new URL(img[1], origin).href } : {}) });
    }
  }
  return out;
}
async function piccoloEvents(src, now, h) {
  const today = h.today(now), origin = new URL(src.url).origin, seen = new Set(), out = [];
  let y = +today.slice(0, 4), m = +today.slice(5, 7);
  for (let i = 0; i < (src.months || 3); i++) {
    const offset = m >= 4 && m <= 10 ? 2 : 1;   // Milan is UTC+2 from April to October on the 1st of the month, UTC+1 otherwise
    const url = i ? src.url + (src.url.includes('?') ? '&' : '?') + 'calendar_timestamp=' + (Date.UTC(y, m - 1, 1) / 1000 - offset * 3600) : src.url;
    if (i) await sleep(400);
    let html;
    try { html = await h.fetchText(url); } catch (e) { if (!i) throw e; break; }   // a later month that fails is left for the next run
    for (const e of piccoloMonth(html, h, origin)) if (e.date >= today && !seen.has(e.uid)) { seen.add(e.uid); out.push(e); }
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

// ---- Cineteca Milano (Arlecchino in the centre, MIC in Bicocca; Metropolis is outside the city, in Paderno Dugnano, and left out): the film list (/film/) and each cinema's page (/luogo/<cinema>/) name the films on now; each film's page lists
// every screening (day, time, cinema and its address, and the language: "Versione originale con sottotitoli in italiano" or "Italiano").
// Film pages are read on every run, because screenings are added through the week.
function cinetecaFilms(html, origin) {
  return [...new Set([...String(html).matchAll(/href="((?:https?:\/\/www\.cinetecamilano\.it)?\/film\/[^"/?#]+\/)"/g)].map((m) => new URL(m[1], origin).href))];
}
function cinetecaFilm(html, h, url) {
  const s = String(html), out = [];
  const title = clean(h, (/<meta property="og:title" content="([^"]+)"/.exec(s) || /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(s) || [])[1]).replace(/\s*[-|–]\s*Cineteca Milano.*$/i, '');
  const img = ogImage(s);
  const block = s.slice(s.indexOf('dkrcma-schedulation-container'));
  for (const part of block.split('class="dkrcma-schedulation-day"').slice(1)) {
    const d = /(\d{1,2})\s+([A-Za-zàèéìòù]+)\s+(\d{4})/.exec(clean(h, part.slice(0, 200)));
    if (!d || !MONTHS_IT[d[2].toLowerCase()]) continue;
    const date = iso(d[3], MONTHS_IT[d[2].toLowerCase()], d[1]);
    for (const sc of part.split('class="dkrcma-schedulation-time"').slice(1)) {
      const t = /^\s*>\s*(\d{1,2})[:.](\d{2})/.exec(sc); if (!t) continue;
      const place = clean(h, (/schedulation-place-name">([\s\S]*?)<\/div>/.exec(sc) || [])[1]), addr = clean(h, (/schedulation-place-address">([\s\S]*?)<\/div>/.exec(sc) || [])[1]);
      const lang = clean(h, (/schedulation-place-language">([\s\S]*?)<\/div>/.exec(sc) || [])[1]).replace(/^Lingua:\s*/i, '');
      if (addr && !/\bMilano\b/i.test(addr)) continue;   // Metropolis is in Paderno Dugnano, outside the city
      const ov = /originale/i.test(lang), inIt = /^italiano$/i.test(lang), from = hhmm(t[1], t[2]);
      out.push({ uid: ('cineteca|' + url + '|' + date + '|' + from + '|' + place).slice(0, 200), title: title.slice(0, 120), date, endDate: date, from, to: '',
        where: [place || 'Cineteca Milano', addr.replace(/,?\s*\d{5}\s+Milano\s+MI$/i, '')].filter(Boolean).join(', '), url,
        desc: ov ? 'Versione originale con sottotitoli in italiano.' : inIt ? 'In italiano.' : lang, category: 'film', ...(ov ? { ov: true } : inIt ? { in_it: true } : {}), ...(img ? { image: img } : {}) });
    }
  }
  return out;
}
async function cinetecaEvents(src, now, h) {
  const today = h.today(now), origin = new URL(src.url).origin, films = new Set(), out = [];
  // The film list, and each cinema's page (which also names films that are only on there).
  const lists = [origin + '/film/', ...(src.cinemas || ['cineteca-milano-arlecchino', 'cineteca-milano-mic']).map((c) => origin + '/luogo/' + c + '/')];
  for (const [i, u] of lists.entries()) {
    if (i) await sleep(400);
    try { for (const f of cinetecaFilms(await h.fetchText(u), origin)) films.add(f); } catch (e) { if (!i) throw e; }
  }
  let n = 0;
  for (const f of films) {
    if (n >= (src.maxPages || 50)) break;
    if (n++) await sleep(400);
    try { for (const e of cinetecaFilm(await h.fetchText(f), h, f)) if (e.date >= today) out.push(e); } catch { /* the film is read again next run */ }
  }
  return out;
}

// ---- Blue Note Milano (/category/show/): the coming shows, each with its own page listing every set ("giovedì 14 Gennaio" and "20:30").
const BLUENOTE_PLACE = 'Blue Note Milano, Via Pietro Borsieri 37 (Isola)';
function bluenoteShows(html) { return [...new Set([...String(html).matchAll(/href="(https:\/\/bluenotemilano\.com\/show\/[^"#?]+)"/g)].map((m) => m[1]))]; }
function bluenoteShow(html, h, url, today) {
  const s = String(html), out = [];
  const title = clean(h, (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(s) || [])[1]) || clean(h, (/<title>([\s\S]*?)<\/title>/.exec(s) || [])[1]).replace(/\s+-\s+.*$/, '');
  const desc = clean(h, (/<meta property="og:description" content="([^"]*)"/.exec(s) || [])[1]), img = ogImage(s);
  const panel = s.slice(s.indexOf('show-tickets-panel'), s.indexOf('Dinner Voucher') > 0 ? s.indexOf('Dinner Voucher') : undefined);
  for (const m of panel.matchAll(/text-blue-950">\s*[a-zàì]+\s+(\d{1,2})\s+([A-Za-z]+)\s*<\/span>[\s\S]*?(\d{1,2})[:.](\d{2})\s*<\/span>/g)) {
    const mo = MONTHS_IT[m[2].toLowerCase()]; if (!mo) continue;
    const date = iso(yearFor(mo, today), mo, m[1]), from = hhmm(m[3], m[4]);
    out.push({ uid: ('bluenote|' + url + '|' + date + '|' + from).slice(0, 200), title: title.slice(0, 120), date, endDate: date, from, to: '', where: BLUENOTE_PLACE, url,
      desc: desc.replace(/\s*Acquista i biglietti[\s\S]*$/i, '').slice(0, 200), category: 'music', ...(img ? { image: img } : {}) });
  }
  return out;
}
async function bluenoteEvents(src, now, h) {
  const today = h.today(now), out = [];
  let n = 0;
  for (const u of bluenoteShows(await h.fetchText(src.url))) {
    if (n >= (src.maxPages || 40)) break;
    if (n++) await sleep(400);
    try { for (const e of bluenoteShow(await h.fetchText(u), h, u, today)) if (e.date >= today) out.push(e); } catch { /* read again next run */ }
  }
  return out;
}

const READERS = { scala: scalaEvents, piccolo: piccoloEvents, cineteca: cinetecaEvents, bluenote: bluenoteEvents };
module.exports = { READERS, scalaListing, piccoloMonth, cinetecaFilms, cinetecaFilm, bluenoteShows, bluenoteShow };
