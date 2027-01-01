// Amsterdam event sources: one reader per site, used by syncAll in florence-feed.js (which passes its helpers in `h`).
// Each returns events in the feed's shape: { uid, title, date, endDate, from, to, where, url, desc, category, image? }.
// Sources checked on 2026-12-22: pages fetch without a bot check and robots.txt allows them.
// - I amsterdam (iamsterdam.com, the city's official agenda): the English calendar lists "language no problem" events in start-date order,
//   10 to a page; robots.txt allows ?page=N explicitly. Each event's own page has schema.org Event data and its full list of dates.
//   It already covers Paradiso, Melkweg, the Stadsschouwburg (ITA), the Opera & Ballet, Muziekgebouw, Carré and De Balie.
// - The Concertgebouw and BIMHUIS are read directly (complete programmes, halls, prices); they come first in the sources list so the
//   same concert from I amsterdam is dropped as a duplicate (fuzzyDedupe on the I amsterdam source).
// Not used: amsterdam.nl (403 for servers), Muziekgebouw and Kriterion (bot checks); The Movies, Filmhallen and SPUI25 block AI crawlers in robots.txt. Not yet read: Rialto, FC Hyena, LAB111, Pakhuis de Zwijger.
// Amsterdam keeps the same clock as Rome (CET/CEST, same summer-time dates), so the feed's Rome-time helpers give the right days.

const TZ = 'Europe/Amsterdam';
const MONTHS_NL = { januari: 1, februari: 2, maart: 3, april: 4, mei: 5, juni: 6, juli: 7, augustus: 8, september: 9, oktober: 10, november: 11, december: 12 };
const MONTHS_EN = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const iso = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (h, s) => h.decode(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
// Date and time in Amsterdam of an instant ("2026-12-22T19:15:00.000Z" → { date: '2026-12-22', time: '20:15' }).
function local(ms) {
  const p = {}; for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms))) p[x.type] = x.value;
  return { date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute };
}
// "/_next/image?url=https%3A%2F%2F...&w=1920" → the picture's own address.
function nextImage(h, src) {
  const s = h.decode(String(src || '')); const m = /[?&]url=([^&]+)/.exec(s);
  try { return m ? decodeURIComponent(m[1]) : /^https?:/.test(s) ? s : ''; } catch { return ''; }
}

// ---- The Concertgebouw (/en/concerts-and-tickets?page=N): 15 concerts a page in date order. Each card has a link, the title (h3), a
// <time datetime> in UTC with "8.15–10.15pm" as its text, the hall, "from €30" and a few composers and works ("including").
const CG_PLACE = 'Concertgebouw, Concertgebouwplein 10';
function cgEnd(text) {
  const m = /[–-]\s*(\d{1,2})(?:\.(\d{2}))?\s*(am|pm)\s*$/i.exec(String(text || '').trim()); if (!m) return '';
  let hr = +m[1] % 12; if (/pm/i.test(m[3])) hr += 12;
  return String(hr).padStart(2, '0') + ':' + (m[2] || '00');
}
function cgListing(html, h, origin) {
  const out = [];
  for (const b of String(html).split('data-component="CardEventAndSeries"').slice(1)) {
    const link = /<a href="([^"]+)"/.exec(b), title = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(b), when = /<time datetime="([^"]+)"[^>]*>([\s\S]*?)<\/time>/.exec(b);
    if (!link || !title || !when) continue;
    const ms = Date.parse(when[1]); if (!Number.isFinite(ms)) continue;
    const { date, time } = local(ms), spans = [...b.split('</time>')[1].split('</ul>')[0].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((x) => clean(h, x[1]));
    const hall = spans.find((s) => /hall|zaal|room|foyer/i.test(s)) || '', price = spans.find((s) => /€/.test(s)) || '';
    const works = [...(b.split('including')[1] || '').split('</ul>')[0].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((x) => clean(h, x[1])).filter(Boolean).slice(0, 3);
    const p = /€\s*(\d+(?:[.,]\d{1,2})?)/.exec(price), url = new URL(h.decode(link[1]), origin).href;
    const img = /<img[^>]+src="([^"]+)"/.exec(b);
    out.push({ uid: ('cg|' + url + '|' + date).slice(0, 200), title: clean(h, title[1]).slice(0, 120), date, endDate: date, from: time, to: cgEnd(clean(h, when[2])),
      where: hall ? hall + ', ' + CG_PLACE : CG_PLACE, url, desc: works.length ? 'Including ' + works.join('; ') + '.' : '', category: 'music',
      ...(p ? { priceMin: Math.round(parseFloat(p[1].replace(',', '.')) * 100) } : /free/i.test(title[1]) ? { priceMin: 0, priceMax: 0 } : {}),
      ...(img && /^https?:/.test(img[1]) ? { image: h.decode(img[1]) } : {}) });
  }
  return out;
}
async function concertgebouwEvents(src, now, h) {
  const out = [], last = h.addDays(h.today(now), src.days || 60), origin = new URL(src.url).origin, base = src.url.split('?')[0];
  for (let n = 1; n <= (src.pages || 25); n++) {
    let page;
    try { page = cgListing(await h.fetchText(n === 1 ? base : base + '?page=' + n), h, origin); } catch (e) { if (n === 1) throw e; break; }
    if (!page.length) break;
    out.push(...page);
    if (page[page.length - 1].date > last) break;
    await sleep(400);
  }
  return out;
}

// ---- BIMHUIS (/en/agenda/): one tile per concert, with <time dateTime="2026-12-27">Sun 27 December 2026<span>14:00</span></time>, the
// link and title, a one-line description and the genre tags.
const BIM_PLACE = 'BIMHUIS, Piet Heinkade 3';
function bimListing(html, h) {
  const out = [];
  for (const b of String(html).split('class="agenda-tile-overview__item"').slice(1)) {
    const day = /<time[^>]*dateTime="(\d{4}-\d{2}-\d{2})"[^>]*>[\s\S]*?<span>(\d{1,2}):(\d{2})<\/span>/.exec(b);
    const link = /class="agenda-tile__link" href="([^"]+)"/.exec(b), title = /class="agenda-tile__link"[^>]*>\s*<h3[^>]*>([\s\S]*?)<\/h3>/.exec(b);
    if (!day || !link || !title) continue;
    const desc = /<\/h3><\/a>\s*<p[^>]*>([\s\S]*?)<\/p>/.exec(b), img = /<img[^>]+src="([^"]+)"/.exec(b);
    const tags = [...(b.split('agenda-tile__tags"')[1] || '').split('</ul>')[0].matchAll(/<div[^>]*>([\s\S]*?)<\/div>/g)].map((x) => clean(h, x[1])).filter(Boolean);
    const url = h.decode(link[1]), from = String(day[2]).padStart(2, '0') + ':' + day[3];
    out.push({ uid: ('bim|' + url + '|' + day[1]).slice(0, 200), title: clean(h, title[1]).slice(0, 120), date: day[1], endDate: day[1], from, to: '', where: BIM_PLACE, url,
      desc: [desc ? clean(h, desc[1]) : '', tags.length ? tags.join(' · ') : ''].filter(Boolean).join(' '), category: 'music', ...(img ? { image: nextImage(h, img[1]) } : {}) });
  }
  return out;
}
async function bimhuisEvents(src, now, h) {
  const today = h.today(now);
  return bimListing(await h.fetchText(src.url), h).filter((e) => e.date >= today);
}

// ---- I amsterdam (/en/whats-on/calendar?page=N). Each card: a link whose path gives the kind (/calendar/concerts-and-music/concerts/<slug>),
// the picture, "Event date: woensdag 23 december 2026" or "Event date range: from … to …" (Dutch day names), the title, the time
// ("19:00 - 23:30", "At various times") and the place's name. Cards are in start-date order; later pages list places without dates.
// Each event's own page is read (at most `src.details` new ones a run, again after three days) for its address, description,
// picture, price and its full list of dates ("eventDates":[{"from","until"}], local times written with +00:00).
// Commercial filler the agenda also carries (shop pop-ups, set menus, trampoline parks, workshops, sauna rituals): left out.
const IAMS_JUNK = /\bpop-?up\b|\bmenu\b|trampolin|sip\s*(&|and)\s*paint|\bworkshops?\b|\bsauna\b|hotel\s*night|hotelnacht|\bbrunch\b/i;
const IAMS_KINDS = { exhibitions: 'exhibition', 'concerts-and-music': 'music', 'theatre-and-stage': 'theatre', festivals: 'festival' };   // tours, sights, nightlife, food, shops: left out
const OTHER_TOWNS = /\b(haarlem|laren|zaandam|zaanse schans|amstelveen|hoofddorp|muiden|muiderslot|naarden|edam|volendam|marken|utrecht|leiden|rotterdam|den haag|the hague|hilversum|almere|purmerend|lisse|keukenhof|schiphol|ijmuiden|zandvoort|bussum|weesp\s+castle)\b/i;
function nlDate(s) {
  const m = /(\d{1,2})\s+([a-z]+)\s+(\d{4})/i.exec(String(s || '')); if (!m || !MONTHS_NL[m[2].toLowerCase()]) return '';
  return iso(m[3], MONTHS_NL[m[2].toLowerCase()], m[1]);
}
function iamsTimes(text) {
  const m = /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/.exec(String(text || ''));
  if (!m) return { from: '', to: '' };
  const from = m[1].padStart(2, '0') + ':' + m[2], to = m[3].padStart(2, '0') + ':' + m[4];
  if (from === '00:00') return { from: '', to: '' };   // "00:00 - 23:59" / "00:00 - 00:00": no time given
  return { from, to: to === from ? '' : to };
}
function iamsListing(html, h, origin) {
  const out = [];
  for (const m of String(html).matchAll(/<a[^>]*href="(\/en\/whats-on\/calendar\/([a-z-]+)\/[a-z-]+\/[^"]+)"[^>]*>\s*<article[\s\S]*?<\/article>/g)) {
    const b = m[0], aria = /aria-label="Event date(?: range)?: ([^"]+)"/.exec(b), title = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(b);
    if (!aria || !title) continue;
    const parts = h.decode(aria[1]).split(/\s+to\s+/), date = nlDate(parts[0]), endDate = parts[1] ? nlDate(parts[1]) : date;
    if (!date || !endDate) continue;
    const time = /Date<\/span><\/span>([^<]*)</.exec(b), place = /Location<\/span><\/span>([^<]*)</.exec(b), img = /<img[^>]+src="([^"]+)"/.exec(b);
    const tags = (/data-testid="card-tags"[^>]*>([^<]*)</.exec(b) || [])[1] || '';
    out.push({ url: new URL(h.decode(m[1]), origin).href, kind: m[2], title: clean(h, title[1]).slice(0, 120), date, endDate, time: time ? h.decode(time[1]).trim() : '',
      place: place ? clean(h, place[1]) : '', image: img ? nextImage(h, img[1]) : '', tags: h.decode(tags) });
  }
  return out;
}
function iamsDetail(html, h) {
  const s = String(html), out = { dates: [] };
  for (const m of s.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let j; try { j = JSON.parse(m[1]); } catch { continue; }
    if (!j || j['@type'] !== 'Event') continue;
    const loc = j.location || {}, a = loc.address || {};
    out.place = String(loc.name || '').trim();
    out.street = String(a.streetAddress || '').trim();
    out.town = String(a.addressLocality || '').trim();
    out.desc = h.shortText ? h.shortText(String(j.description || '')) : String(j.description || '').slice(0, 400);
    if (Array.isArray(j.image) && j.image[0]) out.image = String(j.image[0]);
    if (j.startDate) out.start = String(j.startDate).slice(0, 16);
  }
  // The page's data: "eventDates":[{"from":"2026-12-27T14:00:00+00:00","until":"…"}] (escaped inside a script), wall-clock times.
  const list = /\\?"eventDates\\?":\[([^\]]*)\]/.exec(s);
  if (list) for (const d of list[1].matchAll(/\\?"from\\?":\\?"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})[^"\\]*\\?",\\?"until\\?":\\?"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/g))
    out.dates.push({ date: d[1], from: d[2], endDate: d[3], to: d[4] });
  // Its price sits just before the dates ("pricing":[{"rateFrom":5,…,"freeEntrance":false}]); other events on the page have their own.
  const near = list ? s.slice(Math.max(0, list.index - 800), list.index) : '';
  const price = /\\?"rateFrom\\?":([\d.]+)/.exec(near), free = /\\?"freeEntrance\\?":true/.test(near);
  if (free) out.free = true; else if (price && +price[1] > 0) out.price = Math.round(+price[1] * 100);
  return out;
}
const iamsMemo = new Map();   // event pages read while the server runs, including ones dropped (another town), so they aren't read again each run
async function iamsterdamEvents(src, now, h) {
  const today = h.today(now), last = h.addDays(today, src.days || 45), origin = new URL(src.url).origin, base = src.url.split('?')[0];
  const cards = [], seenUrl = new Set();
  for (let n = 1; n <= (src.pages || 80); n++) {
    let page;
    try { page = iamsListing(await h.fetchText(n === 1 ? base : base + '?page=' + n), h, origin); } catch (e) { if (n === 1) throw e; break; }
    if (!page.length) break;   // past the dated events: the rest of the list is places
    for (const c of page) if (!seenUrl.has(c.url)) { seenUrl.add(c.url); cards.push(c); }
    if (page[page.length - 1].date > last) break;
    await sleep(700);
  }
  const out = [], stale = now.getTime() - 3 * 864e5;
  let fetched = 0;
  for (const c of cards) {
    const cat = IAMS_KINDS[c.kind];
    if (!cat || c.endDate < today || c.date > last) continue;
    if (OTHER_TOWNS.test(c.place) || IAMS_JUNK.test(c.title)) continue;
    let d = h.pageKnown.get(c.url) || iamsMemo.get(c.url);
    if ((!d || !(Date.parse(d.at) > stale)) && fetched < (src.details || 150)) {
      fetched++;
      try { d = { src: c.url, at: now.toISOString(), ...iamsDetail(await h.fetchText(c.url), h) }; d.dates = d.dates.filter((x) => x.date >= today).slice(0, 60); iamsMemo.set(c.url, d); } catch { /* keep the last read, if any */ }
      await sleep(400);
    }
    if (d && d.town && !/amsterdam|weesp/i.test(d.town)) continue;
    const where = d && d.place ? [d.place, d.street].filter(Boolean).join(', ') : c.place;
    const extra = { ...(d && d.free ? { priceMin: 0, priceMax: 0 } : d && d.price ? { priceMin: d.price } : {}), ...((d && d.image) || c.image ? { image: (d && d.image) || c.image } : {}) };
    const desc = d ? d.desc || '' : '';
    const multi = c.endDate > c.date;
    if (cat === 'exhibition' || (cat === 'festival' && multi && c.endDate <= h.addDays(c.date, 75) && (!d || d.dates.length > 6))) {
      // Exhibitions, and festivals that run every day for a few weeks (the Light Festival, the Museumplein ice rink): one listing for the whole run.
      const t = iamsTimes(c.time);
      out.push({ uid: ('iams|' + c.url).slice(0, 200), title: c.title, date: c.date, endDate: c.endDate, from: t.from, to: t.to, where, url: c.url, desc, category: cat, long: true, ...extra, ...(d ? { page: d } : {}) });
      continue;
    }
    if (!multi) {
      const t = d && d.dates.length === 1 ? { from: d.dates[0].from === '00:00' ? '' : d.dates[0].from, to: d.dates[0].to !== d.dates[0].from ? d.dates[0].to : '' } : iamsTimes(c.time);
      out.push({ uid: ('iams|' + c.url + '|' + c.date).slice(0, 200), title: c.title, date: c.date, endDate: c.date, from: t.from, to: t.to, where, url: c.url, desc, category: cat, ...extra, ...(d ? { page: d } : {}) });
      continue;
    }
    // A run of separate dates (a show playing several nights, a monthly dance): one listing per date in the window, from its page.
    if (!d || !d.dates.length) continue;
    let first = true;
    for (const x of d.dates) {
      if (x.date < today || x.date > last) continue;
      out.push({ uid: ('iams|' + c.url + '|' + x.date + '|' + x.from).slice(0, 200), title: c.title, date: x.date, endDate: x.date, from: x.from === '00:00' ? '' : x.from, to: x.to !== x.from && x.from !== '00:00' ? x.to : '',
        where, url: c.url, desc, category: cat, ...extra, ...(first ? { page: d } : {}) });
      first = false;
    }
  }
  return out;
}

// ---- Churches (added 2027-01-01). Westerkerk, Zuiderkerk and De Krijtberg run The Events Calendar and use the shared "tribe" reader.
// Not used: Oude Kerk (robots.txt disallows ClaudeBot), Noorderkerkconcerten (SiteGround captcha), Nieuwe Kerk (exhibitions, already via I amsterdam).
// ---- Orgelpark (orgelpark.nl/en/agenda): organ concerts in the former Parkkerk. One page lists the season: <article class="listitem"> with a link,
// <time datetime="2027-01-22T20:15"> and the title (h2). No description on the event pages, so none is kept.
const OP_PLACE = 'Orgelpark (former Parkkerk), Gerard Brandtstraat 26';
function orgelparkListing(html, h, todayIso) {
  const out = [];
  for (const b of String(html).split('<article class="listitem"').slice(1)) {
    const link = /<a href="([^"]+)"/.exec(b), when = /<time[^>]+datetime="(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})"/.exec(b), title = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(b);
    if (!link || !when || !title || when[1] < todayIso) continue;
    const img = /data-srcset="([^\s"]+)/.exec(b);
    out.push({ uid: ('orgelpark|' + link[1] + '|' + when[1]).slice(0, 200), title: clean(h, title[1]).slice(0, 120), date: when[1], endDate: when[1], from: when[2], to: '',
      where: OP_PLACE, url: h.decode(link[1]), desc: '', category: 'music', ...(img ? { image: h.decode(img[1]) } : {}) });
  }
  return out;
}
async function orgelparkEvents(src, now, h) {
  const skip = src.skip ? new RegExp(src.skip, 'i') : null;
  return orgelparkListing(await h.fetchText(src.url), h, h.today(now)).filter((e) => !skip || !skip.test(e.title));
}

// ---- Eye Filmmuseum (eyefilm.nl/en/whats-on; robots.txt allows ClaudeBot by name). The page's data (escaped JSON in the Next.js payload) lists
// every production on the programme: productionType "1" is a film ("2" workshops and kids' shows, "3" free activities and closing notices).
// Each film's own page has "shows":[{url, startDateTime "2027-01-03 16:30" (Amsterdam time), endDateTime, cinemaRoom}] and a description.
// Film pages are read at most `src.details` a run and again after a day (shows are added week by week). No language flags are set: the
// page's labels say "Italian subtitles", and Eye's subtitles are Dutch or English.
const EYE_PLACE = 'Eye Filmmuseum, IJpromenade 1';
function eyeFilms(html) {
  const s = String(html).replace(/\\"/g, '"'), out = new Map();
  const uris = new Map([...s.matchAll(/"uri":"(whats-on\/([a-z0-9-]+)\/(\d+))"/g)].map((m) => [m[2], m[1]]));
  for (const m of s.matchAll(/"typeHandle":"production","productionType":"(\d)".{0,6000}?"title":"([^"]*)","slug":"([^"]+)"/g))
    if (m[1] === '1' && uris.has(m[3]) && !out.has(m[3])) out.set(m[3], { uri: uris.get(m[3]), title: m[2] });
  return [...out.values()];
}
function eyeShows(html, h, uri) {
  const s = String(html).replace(/\\"/g, '"'), id = (/\/(\d+)$/.exec(uri) || [])[1], out = { shows: [] };
  const og = /<meta property="og:title" content="([^"]*)"/.exec(s), ds = /<meta name="description" content="([^"]*)"/.exec(s), img = /<meta property="og:image" content="([^"]*)"/.exec(s);
  if (og) out.title = h.decode(og[1]).replace(/\s*\|\s*Eye Filmmuseum\s*$/, '').trim();
  if (ds) out.desc = h.shortText(h.decode(ds[1]).replace(/\u00a0/g, ' '));
  if (img) out.image = h.decode(img[1]);
  for (const m of s.matchAll(/"url":"[^"]*\/(\d+)\/(\d+)","uri":"[^"]*","slug":[^,]*,"title":"[^"]*","label":"[^"]*","startDateTime":"(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})","endDateTime":"(?:\d{4}-\d{2}-\d{2} (\d{2}:\d{2}))?"[^}]*?"cinemaRoom":"([^"]*)"/g))
    if (m[1] === id) out.shows.push({ date: m[3], from: m[4], to: m[5] || '', room: m[6], url: 'https://www.eyefilm.nl/en/' + uri + '/' + m[2] });
  return out;
}
const eyeMemo = new Map();
async function eyeEvents(src, now, h) {
  const today = h.today(now), last = h.addDays(today, src.days || 30), stale = now.getTime() - 864e5, out = [];
  let fetched = 0;
  for (const f of eyeFilms(await h.fetchText(src.url))) {
    const url = 'https://www.eyefilm.nl/en/' + f.uri;
    let d = h.pageKnown.get(url) || eyeMemo.get(url);
    if ((!d || !(Date.parse(d.at) > stale)) && fetched < (src.details || 120)) {
      fetched++;
      try { d = { src: url, at: now.toISOString(), ...eyeShows(await h.fetchText(url), h, f.uri) }; eyeMemo.set(url, d); } catch { /* keep the last read */ }
      await sleep(400);
    }
    if (!d) continue;
    let first = true;
    for (const x of d.shows || []) {
      if (x.date < today || x.date > last) continue;
      out.push({ uid: ('eye|' + x.url).slice(0, 200), title: (d.title || f.title).slice(0, 120), date: x.date, endDate: x.date, from: x.from, to: x.to > x.from ? x.to : '',
        where: x.room ? x.room + ', ' + EYE_PLACE : EYE_PLACE, url, desc: d.desc || '', category: 'film', noLang: true, ...(d.image ? { image: d.image } : {}), ...(first ? { page: d } : {}) });
      first = false;
    }
  }
  return out;
}

// ---- De Balie (debalie.nl): talks, debates and films at the Leidseplein. WordPress post type "vo-programme"; each programme's address ends in its
// date ("…-12-01-2027/"), and its page gives "di 12 januari / 20:00 / Grote Zaal" and a description. Mostly in Dutch. Category 45 is Cinema.
const BALIE_PLACE = 'De Balie, Kleine-Gartmanplantsoen 10';
function balieWhen(html, h) {
  const t = clean(h, String(html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')), m = /\b\d{1,2}\s+[a-z]+\s*\/\s*(\d{1,2}):(\d{2})\s*\/\s*([^/]{2,40}?)\s+(?:Tickets|Uitverkocht|Gratis|Aanmelden|Wachtlijst)/i.exec(t);
  const ds = /<meta name="description" content="([^"]*)"/.exec(String(html));
  return { from: m ? m[1].padStart(2, '0') + ':' + m[2] : '', room: m ? m[3].trim() : '', desc: ds ? h.shortText(h.decode(ds[1])) : '', sold: /\bUitverkocht\b/.test(t) };
}
const balieMemo = new Map();
async function balieEvents(src, now, h) {
  const today = h.today(now), last = h.addDays(today, src.days || 60), origin = new URL(src.url).origin, stale = now.getTime() - 2 * 864e5, out = [];
  const list = JSON.parse(await h.fetchText(origin + '/wp-json/wp/v2/vo-programme?per_page=60&_fields=link,title,vo-programme-category'));
  let fetched = 0;
  for (const p of Array.isArray(list) ? list : []) {
    const m = /-(\d{2})-(\d{2})-(\d{4})\/?$/.exec(String(p.link || '')); if (!m) continue;
    const date = m[3] + '-' + m[2] + '-' + m[1]; if (date < today || date > last) continue;
    let d = h.pageKnown.get(p.link) || balieMemo.get(p.link);
    if ((!d || !(Date.parse(d.at) > stale)) && fetched < (src.details || 40)) {
      fetched++;
      try { d = { src: p.link, at: now.toISOString(), ...balieWhen(await h.fetchText(p.link), h) }; balieMemo.set(p.link, d); } catch { /* keep the last read */ }
      await sleep(400);
    }
    const film = (p['vo-programme-category'] || []).includes(45);
    out.push({ uid: ('balie|' + p.link).slice(0, 200), title: clean(h, (p.title || {}).rendered).slice(0, 120), date, endDate: date, from: d ? d.from : '', to: '',
      where: d && d.room ? d.room + ', ' + BALIE_PLACE : BALIE_PLACE, url: p.link, desc: d ? d.desc : '', category: film ? 'film' : 'talks', ...(film ? { noLang: true } : {}), ...(d ? { page: d } : {}) });
  }
  return out;
}

const READERS = { concertgebouw: concertgebouwEvents, bimhuis: bimhuisEvents, iamsterdam: iamsterdamEvents, orgelpark: orgelparkEvents, eye: eyeEvents, balie: balieEvents };
module.exports = { READERS, cgListing, cgEnd, bimListing, iamsListing, iamsDetail, iamsTimes, nlDate, orgelparkListing, eyeFilms, eyeShows, balieWhen };
