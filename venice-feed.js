// Venice event sources: one reader per site, used by syncAll in florence-feed.js (which passes its helpers in `h`).
// Each returns events in the feed's shape: { uid, title, date, endDate, from, to, where, url, desc, category, image? }.
// Sources checked on 2026-12-19/20: pages fetch without a bot check and robots.txt allows them.
// Not used: the City of Venice's own sites (veneziaunica.it, comune.venezia.it incl. its events calendar, and with them the Circuito Cinema programme) sit behind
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

// ---- Interpreti Veneziani (interpretiveneziani.com): the ensemble's near-nightly concerts in Venice churches (San Vidal, the Pietà…).
// The calendar's JSON feed (/en/concerts/json-availability-feed?start=&end=) names the days with a concert; each day's own page
// (/en/concerts/2027/01/02) lists that day's concerts with hour, title and church. robots.txt allows everything (checked 2027-01-01).
const IV_PLACES = [
  [/piet[aà]/i, 'Chiesa della Pietà, Riva degli Schiavoni (Castello)'],
  [/vidal/i, 'Chiesa di San Vidal, Campo San Vidal (San Marco)'],
  [/maurizio|museo della musica/i, 'Chiesa di San Maurizio, Campo San Maurizio (San Marco)'],
  [/giovanni evangelista/i, 'Scuola Grande di San Giovanni Evangelista (San Polo)'],
  [/zaguri/i, 'Palazzo Zaguri, Campo San Maurizio (San Marco)']
];
const titleCase = (t) => /[a-z]/.test(t) ? t : t.toLowerCase().replace(/(^|[\s\-–'(])([a-zàèéìòù])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(In|The|Of|By|And|For|A|Di|Del|Della|E)\b(?!$)/g, (w, x, i) => i ? w.toLowerCase() : w);
function ivDay(html, h, dateIso, pageUrl) {
  const out = [];
  for (const b of String(html).split('class="next-stage').slice(1)) {
    const t = /Hour\s*<span[^>]*>\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(b); if (!t) continue;
    const divs = [...b.matchAll(/<div class="mt-2">([\s\S]*?)<\/div>/g)].map((m) => h.decode(m[1]).replace(/\s+/g, ' ').trim());
    if (!divs[0]) continue;
    let hr = +t[1]; if (/pm/i.test(t[3] || '') && hr < 12) hr += 12; if (/am/i.test(t[3] || '') && hr === 12) hr = 0;
    const church = divs[1] || '', place = (IV_PLACES.find(([re]) => re.test(church)) || [])[1] || titleCase(church) || 'Venezia';
    const from = hhmm(hr, t[2]), title = divs[0].split(/\s+-\s+/).map(titleCase).join(' – ').slice(0, 120);
    out.push({ uid: ('iv|' + dateIso + '|' + from + '|' + divs[0]).slice(0, 200), title, date: dateIso, endDate: dateIso, from, to: '', where: place, url: pageUrl,
      desc: 'Interpreti Veneziani concert' + (/vivaldi/i.test(title) ? ' (Vivaldi and the Venetian Baroque)' : '') + '. Tickets at the door or on the ensemble\'s site.', category: 'music' });
  }
  return out;
}
async function interpretiEvents(src, now, h) {
  const origin = new URL(src.url).origin, today = h.today(now), end = h.addDays(today, src.days || 40);
  const days = JSON.parse(await h.fetchText(origin + '/en/concerts/json-availability-feed?start=' + today + '&end=' + end));
  const dates = [...new Set((Array.isArray(days) ? days : []).map((d) => String(d && d.start || '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today && d <= end))].sort();
  const out = [];
  for (const [i, d] of dates.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 300));
    const url = origin + '/en/concerts/' + d.replace(/-/g, '/');
    try { out.push(...ivDay(await h.fetchText(url), h, d, url)); } catch (e) { if (!i) throw e; }
  }
  return out;
}

// ---- Palazzetto Bru Zane (bru-zane.com): French Romantic music centre in San Polo; concerts, family concerts, cine-concerts in its own hall
// and at the Scuola Grande San Giovanni Evangelista. The programme page asks admin-ajax for a month's event ids (action filtro_programmazione,
// evento-mese = the month's timestamp) and their cards (get_template_for_posts); cards carry data-venue-city (21 = Venezia, 884 = Mestre).
// Each Venice event's own page gives every date, hour, hall and the description; it is read once and kept (page). robots.txt allows all.
const BZ_PLACES = { 'palazzetto bru zane': 'Palazzetto Bru Zane, San Polo 2368', 'scuola grande san giovanni evangelista': 'Scuola Grande di San Giovanni Evangelista, San Polo 2454' };
function bzCards(html, h) {
  const out = [];
  for (const c of String(html).split('single-evento').slice(1)) {
    const city = /data-venue-city="(\d+)"/.exec(c), link = /class="event-title"><a href="([^"]+)">([\s\S]*?)<\/a>/.exec(c);
    if (!city || !link) continue;
    out.push({ city: city[1], url: link[1], title: h.decode(link[2].replace(/<br\s*\/?>/gi, ' ')).replace(/\s+/g, ' ').trim(), types: [...c.matchAll(/class="tipologia-evento">([^<]+)/g)].map((m) => h.decode(m[1]).trim()), image: (/<img src="([^"]+)"/.exec(c) || [])[1] || '' });
  }
  return out;
}
function bzDetail(html, h, url) {
  const s = String(html), dates = [];
  for (const m of s.matchAll(/event-data">\s*[a-zì]+\s+(\d{1,2})\s+([a-z]+)\s+(\d{4})\s*<br\s*\/?>\s*(\d{1,2})[.:](\d{2})[\s\S]*?event-venue">([\s\S]*?)<\/div>/gi)) {
    const mo = MONTHS_IT[m[2].toLowerCase()]; if (!mo) continue;
    dates.push({ date: iso(m[3], mo, m[1]), from: hhmm(m[4], m[5]), hall: h.decode(m[6].replace(/<[^>]*>[\s\S]*$/, '')).replace(/\s+/g, ' ').trim() });
  }
  const desc = h.decode(((/event-descrizione">([\s\S]*?)<\/div>/.exec(s) || [])[1] || '').replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  return { src: url, dates, desc: h.shortText(desc.length > 320 ? desc.slice(0, 320).replace(/\s+\S*$/, '…') : desc) };
}
async function bruZaneEvents(src, now, h) {
  const origin = new URL(src.url).origin, ajax = origin + '/wp-admin/admin-ajax.php', today = h.today(now), out = [], cards = new Map();
  const [y, m] = today.split('-').map(Number);
  for (let k = 0; k < (src.months || 4); k++) {
    const stamp = Date.UTC(y, m - 1 + k, 1) / 1000;   // the site's month keys are midnight UTC on the 1st (gennaio 2027 = 1798761600)
    let ids; try { ids = JSON.parse(await h.fetchText(ajax + '?action=filtro_programmazione&evento-mese=' + stamp)); } catch (e) { if (!k) throw e; continue; }
    const list = Array.isArray(ids) && Array.isArray(ids[0]) ? ids[0].filter((x) => Number.isInteger(x)) : [];
    if (!list.length) continue;
    const html = JSON.parse(await h.fetchText(ajax + '?action=get_template_for_posts&start-period=' + stamp + list.map((x) => '&post_ids%5B%5D=' + x).join('')));
    for (const c of bzCards(html, h)) if (c.city === '21' || c.city === '884') cards.set(c.url, c);
    await new Promise((r) => setTimeout(r, 300));
  }
  for (const c of cards.values()) {
    let p = h.pageKnown.get(c.url);
    if (!p) { try { p = bzDetail(await h.fetchText(c.url), h, c.url); } catch { continue; } await new Promise((r) => setTimeout(r, 300)); }
    const type = c.types.join(', '), cat = /cine-concerto/i.test(type) ? 'film' : /conferenz|convegn|presentazione|giornata di studio/i.test(type) ? 'talks' : 'music';
    for (const d of p.dates) {
      if (d.date < today) continue;
      const hallKey = d.hall.replace(/,\s*(venezia|mestre)\s*$/i, '').toLowerCase();
      if (!BZ_PLACES[hallKey]) continue;   // co-productions elsewhere in town (La Fenice's Carmen…) come from that venue's own source
      out.push({ uid: ('bz|' + c.url + '|' + d.date + '|' + d.from).slice(0, 200), title: c.title.slice(0, 120), date: d.date, endDate: d.date, from: d.from, to: '',
        where: BZ_PLACES[hallKey], url: c.url, desc: [type, p.desc].filter(Boolean).join(' · '), category: cat, ...(c.image ? { image: c.image } : {}), page: p });
    }
  }
  return out;
}

// ---- venezia.net (/eventi/): a Venice city guide's hand-written event posts (WordPress type "eventi", ACF fields: start and end as YYYYMMDD,
// location, short description). ~40 posts at a time, a handful upcoming; covers Mestre theatres and one-off city events. robots.txt allows /wp-json.
function vnetPosts(list, h, today) {
  const out = [];
  for (const p of Array.isArray(list) ? list : []) {
    const a = p && p.acf || {}, s = /^(\d{4})(\d{2})(\d{2})$/.exec(String(a.event_start_date || '')), e = /^(\d{4})(\d{2})(\d{2})$/.exec(String(a.event_end_date || ''));
    if (!s) continue;
    const date = s[1] + '-' + s[2] + '-' + s[3], endDate = e ? e[1] + '-' + e[2] + '-' + e[3] : date; if (endDate < today) continue;
    const title = h.decode(h.decode(String(p.title && p.title.rendered || ''))).replace(/\s+/g, ' ').trim().replace(/:\s+[^:]*\b(\d{1,2}|dal|il|fino)\b[^:]*$/i, ''); if (!title) continue;
    const loc = h.decode(String(a.event_location || '')).trim(), text = h.decode(String(a.event_short_desc || '')).trim();
    if (/^(venezia, mestre e territorio|natale a venezia)/i.test(loc + ' ' + title)) continue;   // round-up posts
    const long = dayDiff(date, endDate) > 14, t = /\b(?:alle|ore)\s+(\d{1,2})(?:[.:](\d{2}))?/i.exec(text);
    const all = title + ' ' + text + ' ' + loc;
    const category = /mostra|esposizion/i.test(all) ? 'exhibition' : /concert|musica|orchestra|coro\b|piano|jazz|opera\b/i.test(all) ? 'music' : /teatro|spettacolo|commedia|danza|balletto/i.test(all) ? 'theatre' : /film|cinema|proiezion/i.test(all) ? 'film' : /festa|regata|carnevale|sagra|fuochi|corteo|palio/i.test(all) ? 'festival' : 'talks';
    if (long && category !== 'exhibition') continue;
    out.push({ uid: ('vnet|' + p.link).slice(0, 200), title: title.slice(0, 120), date, endDate, from: !long && date === endDate && t && +t[1] < 24 ? hhmm(t[1], t[2]) : '', to: '',
      where: loc.replace(/,\s*Venezia$/i, '').slice(0, 160), url: p.link, desc: h.shortText(text), category, ...(long ? { long: true } : {}) });
  }
  return out;
}
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
async function vnetEvents(src, now, h) {
  const origin = new URL(src.url).origin;
  return vnetPosts(JSON.parse(await h.fetchText(origin + '/wp-json/wp/v2/eventi?per_page=100&_fields=link,title,acf')), h, h.today(now));
}

// ---- IMG Cinemas (imgcinemas.it): Mestre's two cinemas, Multisala Candiani and Cinema Palazzo. The home page carries today's shows as buttons
// (data-title, data-ora, data-day "Venerdì 1 Gennaio", data-vo "1" for original language, data-link with localId 5385/5401 = which cinema).
// Only today is in the page, so each refresh adds the day's shows. The city's own art-house cinemas (Circuito Cinema: Rossini, Giorgione,
// Casa del Cinema) publish only on comune.venezia.it / culturavenezia.it, which sit behind a bot check or don't resolve from our server.
const IMG_PLACES = { 5385: 'Multisala IMG Candiani, Piazzale Candiani 7, Mestre', 5401: 'IMG Cinema Palazzo, Via Palazzo 29, Mestre' };
function imgShows(html, h, today) {
  const out = [], year = +today.slice(0, 4);
  for (const m of String(html).matchAll(/<a[^>]*btn-orario[^>]*>/g)) {
    const a = m[0], at = (k) => h.decode((new RegExp('data-' + k + '="([^"]*)"').exec(a) || [])[1] || '').trim();
    const day = /(\d{1,2})\s+([A-Za-z]+)/.exec(at('day')), ora = /^(\d{1,2}):(\d{2})$/.exec(at('ora')), title = at('title');
    if (!day || !ora || !title) continue;
    const mo = MONTHS_IT[day[2].toLowerCase()]; if (!mo) continue;
    let date = iso(year, mo, day[1]); if (date < today && mo === 1) date = iso(year + 1, mo, day[1]);
    if (date < today) continue;
    const local = (/localId=(\d+)/.exec(at('link')) || [])[1], vo = at('vo') === '1' || /\bv\.\s?o\.?/i.test(title);
    const name = title.replace(/\s*[–-]\s*(anteprima\s*)?v\.\s?o\.?\s*$/i, '').trim();
    out.push({ uid: ('img|' + date + '|' + ora[0] + '|' + local + '|' + title).slice(0, 200), title: name.slice(0, 120), date, endDate: date, from: hhmm(ora[1], ora[2]), to: '',
      where: IMG_PLACES[local] || 'IMG Cinemas, Mestre', url: 'https://imgcinemas.it/programmazione/', category: 'film',
      desc: [at('director') ? 'Di ' + at('director') : '', at('genre'), at('duration')].filter(Boolean).join(' · ') + (vo ? '. Original language with Italian subtitles.' : ''),
      ...(vo ? { ov: true } : {}), ...(at('poster') ? { image: at('poster') } : {}) });
  }
  return out;
}
async function imgEvents(src, now, h) { return imgShows(await h.fetchText(src.url), h, h.today(now)); }

// ---- Cappella Marciana (cappellamarciana.it): the choir of St Mark's Basilica posts each month's sung services ("Programma Cappella Marciana –
// Gennaio 2027"): "3 Gennaio 2027 2ª Domenica dopo Natale S. Messa capitolare solenne. Ore 10 [ T. L. De Victoria, A. Gabrieli, patriarchino ]".
// Sung Masses with named composers, so they go in as music in a church (Jordan, 2026-12-23: "masses with music"). robots.txt allows all.
function marcianaProgramme(text, h, url, today) {
  const out = [], s = h.decode(String(text).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
  const re = /(\d{1,2})\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s+(\d{4})\s+(.*?)\s*Ore\s+(\d{1,2})(?:[.:](\d{2}))?\s*(?:\[\s*([^\]]*)\])?/gi;
  for (const m of s.matchAll(re)) {
    const date = iso(m[3], MONTHS_IT[m[2].toLowerCase()], m[1]); if (date < today) continue;
    const what = m[4].trim().replace(/\.$/, ''), comp = (m[7] || '').split(',').map((x) => x.trim()).filter((x) => x && !/^(gregoriano|patriarchino)$/i.test(x));
    const service = (/(Pontificale solenne|S\. Messa capitolare solenne|S\. Messa solenne|Vespri solenni|Messa solenne)$/i.exec(what) || [])[1] || '';
    const feast = service ? what.slice(0, -service.length).replace(/[.\s—–-]+$/, '').trim() : what;
    const title = (service ? service.replace(/^S\. /, 'Santa ').replace(/capitolare /i, '') : 'Messa solenne') + ' con la Cappella Marciana';
    out.push({ uid: ('marciana|' + date + '|' + m[5]).slice(0, 200), title: title.slice(0, 120), date, endDate: date, from: hhmm(m[5], m[6]), to: '',
      where: 'Basilica di San Marco, Piazza San Marco', url, category: 'music',
      desc: [feast, 'Cantata dalla Cappella Marciana, il coro della Basilica' + (comp.length ? ', con musiche di ' + comp.join(', ') : '') + '. È una celebrazione, non un concerto: si entra gratis per la messa dalla Porta dei Fiori (Piazzetta dei Leoncini).'].filter(Boolean).join('. ') });
  }
  return out;
}
async function marcianaEvents(src, now, h) {
  const origin = new URL(src.url).origin, today = h.today(now);
  const posts = JSON.parse(await h.fetchText(origin + '/wp-json/wp/v2/posts?per_page=6&search=programma&_fields=link,title,content'));
  const out = [];
  for (const p of Array.isArray(posts) ? posts : []) if (/programma/i.test(p.title && p.title.rendered || '')) out.push(...marcianaProgramme(p.content && p.content.rendered || '', h, p.link, today));
  return out;
}

// mentelocale.it (the province-wide listings site) has its own reader, shared with Milan: mentelocale-feed.js.
// ---- MUVE, Fondazione Musei Civici di Venezia (2027-01-02): each civic museum has its own WordPress site (<museo>.visitmuve.it) with
// /mostre/ and /eventi/ pages of cards: museum, state ("In corso"/"In programma"), a date range "12/12/26 - 7/02/27" and the title.
// These are most of the exhibitions in the City of Venice's own calendar (comune.venezia.it/eventi-calendario), which sits behind an
// Imperva bot check and can't be read. robots.txt allows everything. The description is the page's own summary (og:description), read once.
// Events that run for months are displays in the museum ("Ospiti a Palazzo") and are listed like exhibitions; talk series, labs and
// courses spread over months give no single date and are left out.
const MUVE_SITES = {
  palazzoducale: "Palazzo Ducale, Piazza San Marco 1", correr: "Museo Correr, Piazza San Marco 52", carezzonico: "Ca' Rezzonico, Dorsoduro 3136 (Ca' Rezzonico stop)",
  capesaro: "Ca' Pesaro, Santa Croce 2076 (San Stae stop)", mocenigo: "Palazzo Mocenigo, Santa Croce 1992 (San Stae stop)",
  fortuny: "Palazzo Fortuny, Campo San Beneto, San Marco 3958", carlogoldoni: "Casa di Carlo Goldoni, San Polo 2794",
  museovetro: "Museo del Vetro, Fondamenta Giustinian 8, Murano (Museo stop)", museomerletto: "Museo del Merletto, Piazza Galuppi 187, Burano",
  msn: "Museo di Storia Naturale, Fontego dei Turchi, Santa Croce 1730", muvemestre: "Forte Marghera, Via Forte Marghera 30, Mestre", torcello: "Museo di Torcello, Torcello" };
const MUVE_SKIP = /conferenz|ciclo|incontri|living lab|\blab\b|laborator|corso|corsi|workshop|visite guidate/i;
function muveCards(html, h, kind) {
  const out = [], dmy = (x) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(x.trim()); return m ? iso(2000 + +m[3], +m[2], +m[1]) : ''; };
  for (const c of String(html).split('<div class="thumb">').slice(1)) {
    const t = /class="title">\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(c), d = /class="d-md-none">([\s\S]*?)<\/div>/.exec(c);
    if (!t || !d) continue;
    const [a, b] = h.decode(d[1]).trim().split(/\s+-\s+/), date = dmy(a || ''), endDate = b ? dmy(b) : date;
    if (!date || !endDate) continue;
    const img = /<img src="([^"]+)"/.exec(c), museum = h.decode((/label site-name">([\s\S]*?)<\/div>/.exec(c) || [])[1] || '').replace(/\s+/g, ' ').trim();
    out.push({ url: h.decode(t[1]), title: h.decode(t[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(), date, endDate: endDate < date ? date : endDate, museum, kind, ...(img ? { image: img[1] } : {}) });
  }
  return out;
}
function muveDetail(html, h, url) {
  const og = /<meta property="og:description" content="([^"]*)"/.exec(html), side = /class="details[^"]*">([\s\S]*?)<div class="mt-4">/.exec(html);
  const lines = side ? h.decode(side[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')).split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
  const rest = lines.filter((x) => !/^(dal|al|il)\s/i.test(x));
  return { src: url, desc: og ? h.shortText(h.decode(og[1])) : '', venue: (rest[0] || '').slice(0, 80), room: rest.slice(1).join(', ').slice(0, 80) };
}
async function muveEvents(src, now, h) {
  const today = h.today(now), out = [], seen = new Set();
  const sites = Array.isArray(src.sites) && src.sites.length ? src.sites : Object.keys(MUVE_SITES);
  let okPages = 0, lastErr = null;
  for (const site of sites) {
    if (!MUVE_SITES[site]) continue;
    for (const kind of ['mostre', 'eventi']) {
      let cards; try { cards = muveCards(await h.fetchText('https://' + site + '.visitmuve.it/' + kind + '/'), h, kind); okPages++; } catch (e) { lastErr = e; continue; }
      await new Promise((r) => setTimeout(r, 1500));   // the museum sites refuse quick bursts
      for (const c of cards) {
        if (c.endDate < today || seen.has(c.url)) continue;
        const long = dayDiff(c.date, c.endDate) > 14;
        if (kind === 'eventi' && long && MUVE_SKIP.test(c.title)) continue;
        seen.add(c.url);
        let p = h.pageKnown.get(c.url);
        if (!p) { try { p = muveDetail(await h.fetchText(c.url), h, c.url); } catch { p = { src: c.url, desc: '', room: '' }; } await new Promise((r) => setTimeout(r, 1500)); }
        // MUVE Mestre shows are held in several places (MUVEC in Mestre, Forte Marghera): the page names which.
        const place = site === 'muvemestre' && p.venue && !/forte marghera/i.test(p.venue) ? p.venue : MUVE_SITES[site];
        out.push({ uid: ('muve|' + c.url).slice(0, 200), title: titleCase(c.title).slice(0, 120), date: c.date, endDate: c.endDate, from: '', to: '',
          where: place, url: c.url, desc: p.desc || '', category: kind === 'mostre' || long ? 'exhibition' : MUVE_SKIP.test(c.title) ? 'talks' : 'exhibition', long: true,
          ...(c.image ? { image: c.image } : {}), page: p });
      }
    }
  }
  if (!okPages && lastErr) throw lastErr;
  return out;
}

// ---- Basilica della Salute (basilicasalutevenezia.it, WordPress + Modern Events Calendar, 2027-01-02): the organ programme of the titular
// organist (Vespri d'organo on weekday afternoons, a themed Sunday series such as "Sonate Bibliche", Advent and Christmas music). The event list
// comes from the WordPress API (/wp/v2/mec-events), each event's times from its own iCal file (?method=ical&id=). Weekday vespers are one
// event repeated by an RRULE (BYDAY over the whole month): a series with many dates in the window is listed once, as a run of dates with
// its days and hour, so it doesn't fill the feed; a one-off or weekly series is listed per date. robots.txt allows everything.
const WD_IT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
function mecIcsSeries(text) {
  const ev = (String(text).replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT')[1] || '').split('END:VEVENT')[0];
  const get = (k) => { const m = new RegExp('^' + k + '[^:\\n]*:(.*)$', 'm').exec(ev); return m ? m[1].trim() : ''; };
  const st = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/.exec(get('DTSTART')), en = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/.exec(get('DTEND'));
  if (!st) return null;
  const rr = get('RRULE'), rule = {};
  for (const kv of rr.split(';')) { const [k, v] = kv.split('='); if (k && v) rule[k] = v; }
  const until = /^(\d{4})(\d{2})(\d{2})/.exec(rule.UNTIL || '');
  const DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  return { date: iso(st[1], st[2], st[3]), from: st[4] ? st[4] + ':' + st[5] : '', to: en && en[4] ? en[4] + ':' + en[5] : '', freq: rule.FREQ || '',
    until: until ? iso(until[1], until[2], until[3]) : '', interval: +rule.INTERVAL || 1,
    days: rule.BYDAY ? [...new Set(rule.BYDAY.split(',').map((d) => DAYS[d.replace(/^[-+\d]+/, '')]).filter((d) => d >= 0))] : [] };
}
// The dates of a series between `today` and `today + ahead` days. Series without an end date stop at the window.
function seriesDates(s, today, ahead, addDays) {
  if (!s.freq) return s.date >= today ? [s.date] : [];
  const end = addDays(today, ahead), stop = s.until && s.until < end ? s.until : end, out = [];
  const startWd = new Date(s.date + 'T12:00:00Z').getUTCDay();
  for (let d = s.date < today ? today : s.date; d <= stop; d = addDays(d, 1)) {
    const wd = new Date(d + 'T12:00:00Z').getUTCDay(), diff = dayDiff(s.date, d);
    if (s.freq === 'DAILY' ? diff % s.interval === 0 && (!s.days.length || s.days.includes(wd))
      : s.freq === 'WEEKLY' ? (s.days.length ? s.days.includes(wd) : wd === startWd) && Math.floor(diff / 7) % s.interval === 0
      : s.freq === 'MONTHLY' ? (s.days.length ? s.days.includes(wd) : +d.slice(8) === +s.date.slice(8)) : false) out.push(d);
  }
  return out;
}
const dayList = (dates) => { const w = [...new Set(dates.map((d) => new Date(d + 'T12:00:00Z').getUTCDay()))].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const run = w.length > 2 && w.every((x, i) => !i || (x + 6) % 7 === (w[i - 1] + 6) % 7 + 1); return run ? WD_IT[w[0]] + '–' + WD_IT[w[w.length - 1]] : w.map((x) => WD_IT[x]).join(', '); };
async function mecSeriesEvents(src, now, h) {
  const origin = new URL(src.url).origin, today = h.today(now), ahead = src.ahead || 60, out = [];
  const list = JSON.parse(await h.fetchText(origin + '/wp-json/wp/v2/mec-events?per_page=' + (src.max || 40) + '&orderby=date&_fields=id,link,title,content'));
  if (!Array.isArray(list)) throw new Error('not an event list');
  for (const p of list) {
    let s; try { s = mecIcsSeries(await h.fetchText(origin + '/?method=ical&id=' + encodeURIComponent(p.id))); } catch { continue; }
    if (!s) continue;
    const dates = seriesDates(s, today, ahead, h.addDays); if (!dates.length) continue;
    const title = h.decode(p.title && p.title.rendered || '').replace(/\s+/g, ' ').trim(); if (!title) continue;
    const desc = h.shortText(h.decode(String(p.content && p.content.rendered || '').replace(/<\/(p|li|h\d)>/gi, '. ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').replace(/(\.\s*){2,}/g, '. ').trim());
    const base = { title: title.slice(0, 120), from: s.from, to: s.to, where: src.place, url: p.link, category: src.category || 'music' };
    if (dates.length > (src.collapse || 6)) {   // weekday vespers and the like: one listing for the run, with its days and hour
      out.push({ ...base, uid: ('mecs|' + p.id + '|' + dates[0]).slice(0, 200), date: dates[0], endDate: dates[dates.length - 1], long: true,
        desc: ['Ogni ' + dayList(dates) + (s.from ? ' alle ' + s.from.replace(':', '.') : ''), desc].filter(Boolean).join('. ') });
    } else for (const d of dates) out.push({ ...base, uid: ('mecs|' + p.id + '|' + d).slice(0, 200), date: d, endDate: d, desc });
  }
  return out;
}

// ---- Festival Callido Nacchini (Associazione Alessandro Marcello, alessandromarcellovenezia.org, 2027-01-02): free organ concerts on the
// historic Callido and Nacchini organs of Venetian churches (San Giorgio Maggiore, San Rocco, Santi Apostoli, San Trovaso, Carmini, Frari…),
// in three seasons a year: May, September and Advent. The site has no calendar: each concert, or each month's programme, is a WordPress
// post written in prose ("domenica 13 dicembre 2026 alle ore 16 la Chiesa di San Rocco ospiterà…") or as a list ("Chiesa di San Trovaso
// Venerdì 4 settembre, ore 21 – performers"). We read the date, hour and church out of the text: the church named right after the date
// ("nella Chiesa di…") or else the last one named before it. A concert found in its own post wins over the month's list. robots.txt allows all.
const CN_PLACES = [[/giorgio maggiore/i, 'Basilica di San Giorgio Maggiore, Isola di San Giorgio (San Giorgio stop)'], [/san rocco/i, 'Chiesa di San Rocco, Campo San Rocco (San Polo)'],
  [/santi apostoli/i, 'Chiesa dei Santi Apostoli, Campo Santi Apostoli (Cannaregio)'], [/trovaso/i, 'Chiesa di San Trovaso, Campo San Trovaso (Dorsoduro)'],
  [/carmini/i, 'Chiesa dei Carmini, Campo Santa Margherita (Dorsoduro)'], [/frari/i, 'Basilica dei Frari, Campo dei Frari (San Polo)'],
  [/nicol[oò] dei mendicoli/i, 'Chiesa di San Nicolò dei Mendicoli, Campo San Nicolò (Dorsoduro)'], [/canciano/i, 'Chiesa di San Canciano, Campo San Canciano (Cannaregio)'],
  [/cassiano/i, 'Chiesa di San Cassiano, Campo San Cassiano (Santa Croce)'], [/san servolo/i, 'Chiesa di San Servolo, Isola di San Servolo'], [/san polo/i, 'Chiesa di San Polo, Campo San Polo']];
const CN_DATE = /\b(luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica)\s+(\d{1,2})\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)(?:\s+(\d{4}))?/gi;
const CN_CHURCH = /\b(Chiesa|Basilica)\s+(?:Cattedrale\s+)?(?:di|dei|della|del|dell['’]|degli)?\s*((?:Santi|Santa|Santo|San|S\.)\s+[A-ZÀ-Ý][\wàèéìòù'’]*(?:\s+(?:dei|degli|di|del|della|de['’])\s+[A-ZÀ-Ý][\wàèéìòù'’]*|\s+[A-ZÀ-Ý][\wàèéìòù'’]*)?|Frari|Carmini|Isola di San Servolo|Salute|Pietà)|\bIsola di San Servolo|\bChiese di [^–.]{5,80}?(?=\s+(?:[Ll]uned|[Mm]arted|[Mm]ercoled|[Gg]ioved|[Vv]enerd|[Ss]abato|[Dd]omenica))/g;
function callidoConcerts(text, postDate, h) {
  const s = h.decode(String(text).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' '), out = [];
  const churches = [...s.matchAll(CN_CHURCH)].map((m) => ({ i: m.index, e: m.index + m[0].length, name: m[0] }));
  const dates = [...s.matchAll(CN_DATE)], py = +postDate.slice(0, 4), pm = +postDate.slice(5, 7);
  dates.forEach((m, k) => {
    const endI = m.index + m[0].length, next = k + 1 < dates.length ? dates[k + 1].index : s.length, win = s.slice(endI, Math.min(next, endI + 160));
    const t = /\bore,?\s+(\d{1,2})(?:[.:](\d{2}))?/.exec(win) || /\bore,?\s+(\d{1,2})(?:[.:](\d{2}))?/.exec(s.slice(endI, endI + 260));
    if (!t) return;
    // "…nella Basilica di San Giorgio Maggiore sabato 9 maggio": a church right before the date is its place; else one named soon after it
    // ("alle ore 16 la Chiesa di San Rocco", not across a "–", which starts a list line's performers); else the last one named before.
    const near = churches.find((c) => c.i >= endI && c.i < next && /^\s*(\d{4})?\s*,?\s*(alle\s+ore\s+\d{1,2}(?:[.:]\d{2})?\s*,?\s*)?(nella|la|presso la|alla|nel|all['’]organo \S+ della)\s*$/i.test(s.slice(endI, c.i)));
    const right = churches.find((c) => c.e <= m.index && m.index - c.e <= 12 && !/[–.]/.test(s.slice(c.e, m.index)));
    const after = churches.find((c) => c.i >= endI && c.i - endI <= 100 && c.i < next && !/[–]/.test(s.slice(endI, c.i)));
    const before = [...churches].reverse().find((c) => c.i < m.index);
    const church = (near || right || after || before || {}).name; if (!church) return;
    const mo = MONTHS_IT[m[3].toLowerCase()], y = m[4] ? +m[4] : mo < pm - 2 ? py + 1 : py;
    const perf = /^[,\s]*ore,?\s+\d{1,2}(?:[.:]\d{2})?\s*[–-]\s*([^–]{3,120}?)(?=\s+(?:Chiesa|Basilica)\b|\s+(?:luned|marted|mercoled|gioved|venerd|sabato|domenica)|$)/i.exec(s.slice(endI, next));
    out.push({ date: iso(y, mo, m[2]), from: hhmm(t[1], t[2]), church, weak: !(near || right || after), performers: perf ? perf[1].trim() : '' });
  });
  return out;
}
async function callidoEvents(src, now, h) {
  const origin = new URL(src.url).origin, today = h.today(now), out = [], seen = new Set();
  const posts = JSON.parse(await h.fetchText(origin + '/wp-json/wp/v2/posts?per_page=20&_fields=date,link,title,content,excerpt,categories'));
  if (!Array.isArray(posts)) throw new Error('not a post list');
  // A concert whose church was read right beside its date wins over one that only took the last church named before it; then single-concert
  // posts win over the month's list, so their title and text are used.
  const all = [];
  for (const p of posts) {
    const c = callidoConcerts(p.content && p.content.rendered || '', p.date || '', h);
    const postTitle = h.decode(p.title && p.title.rendered || '').replace(/\s+/g, ' ').trim(), few = new Set(c.map((x) => x.date)).size <= 2;
    const desc = h.shortText(h.decode(String(p.excerpt && p.excerpt.rendered || p.content && p.content.rendered || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').replace(/\s*Leggi tutto.*$/i, '').trim());
    for (const x of c) all.push({ ...x, n: c.length, p, postTitle, few, desc });
  }
  all.sort((a, b) => (a.weak - b.weak) || (a.n - b.n));
  for (const x of all) {
    if (x.date < today) continue;
    const place = (CN_PLACES.find(([re]) => re.test(x.church)) || [])[1] || x.church + ', Venezia', key = x.date + '|' + x.from;   // one festival concert at a time
    if (seen.has(key)) continue; seen.add(key);
    const title = x.few && !/^XV+I* Festival/i.test(x.postTitle) ? x.postTitle : 'Festival Callido Nacchini' + (x.performers ? ': ' + x.performers : ' – concerto d\'organo');
    out.push({ uid: ('callido|' + key).slice(0, 200), title: title.slice(0, 120), date: x.date, endDate: x.date, from: x.from, to: '', where: place, url: x.p.link,
      desc: [x.desc, 'Concerto del Festival Callido Nacchini, ingresso libero.'].filter(Boolean).join(' '), category: 'music' });
  }
  return out;
}

const READERS = { fenice: feniceEvents, guggenheim: guggenheimEvents, unive: univeEvents, interpreti: interpretiEvents, bruzane: bruZaneEvents, venezianet: vnetEvents, imgcinemas: imgEvents, marciana: marcianaEvents, muve: muveEvents, mecseries: mecSeriesEvents, callido: callidoEvents };
module.exports = { READERS, feniceListing, guggListing, univeListing, ivDay, bzCards, bzDetail, vnetPosts, imgShows, marcianaProgramme, muveCards, muveDetail, mecIcsSeries, seriesDates, callidoConcerts };
