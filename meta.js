// Page metadata for link previews and search engines. Link-preview bots (WhatsApp, iMessage, Slack, Facebook, mail apps)
// don't run the page's script, so the server writes each listing's own title, description, picture and schema.org data
// into the <head> of /?e=<id> (and plainer titles for day, month, category, Markets and About views).
// Listing text comes from feeds, so every value is escaped. Rendered heads are kept until the data changes (invalidate()).
const SITE = 'DanteKnows', TAGLINE0 = { en: 'Florence, finally in one place', it: 'Firenze, finalmente in un unico posto' };
const SITE_DESC = { en: 'Markets, events, theater, music - everything in one place, day by day.', it: 'Mercati, eventi, teatro, musica: tutto in un unico posto, giorno per giorno.' };
const ICON_KEYS = ['food', 'eat', 'leather', 'flowers', 'antiques', 'xmas', 'farm', 'event', 'music', 'theatre', 'exhibition', 'museum', 'film', 'talks', 'church', 'festival'];
const CAT_LABEL = {
  music: ['Music', 'Musica'], theatre: ['Theatre', 'Teatro'], exhibition: ['Exhibitions', 'Mostre'], museum: ['Museums', 'Musei'], eat: ['Places to eat', 'Dove mangiare'], film: ['Films', 'Cinema'],
  talks: ['Talks', 'Incontri'], church: ['Churches', 'Chiese'], festival: ['Festivals', 'Festival'], m: ['Markets', 'Mercati'], market: ['Markets', 'Mercati'], x: ['Christmas markets', 'Mercatini di Natale'],
  christmas: ['Christmas markets', 'Mercatini di Natale'], e: ['Events', 'Eventi'], event: ['Events', 'Eventi']
};
// Category pages (?cat=music…) that stand on their own for search: the title says what people search for, {c} becomes the city.
const CAT_PAGE = {
  music: { en: ['Concerts and live music in {c}', 'Concerts, classical music, jazz, opera and gigs in {c}, with dates, times and venues.'], it: ['Concerti e musica dal vivo a {c}', 'Concerti, musica classica, jazz, opera e live a {c}, con date, orari e luoghi.'] },
  theatre: { en: ['Theatre in {c}: plays and shows', 'Plays, dance, opera and shows on stage in {c}, with dates, times and theatres.'], it: ['Teatro a {c}: spettacoli in scena', 'Prosa, danza, opera e spettacoli in scena a {c}, con date, orari e teatri.'] },
  exhibition: { en: ['Exhibitions in {c} now', 'Art and photography exhibitions on now in {c}, with dates and venues.'], it: ['Mostre a {c} in corso', 'Mostre d\u2019arte e fotografia in corso a {c}, con date e luoghi.'] },
  museum: { en: ['Museums in {c}: opening hours', 'Museums in {c} with their opening hours and closing days.'], it: ['Musei a {c}: orari di apertura', 'I musei di {c} con orari di apertura e giorni di chiusura.'] },
  eat: { en: ['Where to eat in {c}: trattorias, pizza, coffee', 'Hand-picked trattorias, pizzerias, lampredotto, coffee and wine bars in {c}, with opening hours and closing days.'], it: ['Dove mangiare a {c}: trattorie, pizza, caff\u00e8', 'Trattorie, pizzerie, lampredotto, caff\u00e8 ed enoteche scelti a {c}, con orari di apertura e giorni di chiusura.'] },
  film: { en: ['Films and cinema in {c}', 'Film screenings, festivals and original-language cinema in {c}, with dates and times.'], it: ['Cinema e film a {c}', 'Proiezioni, rassegne e film in lingua originale a {c}, con date e orari.'] },
  talks: { en: ['Talks and lectures in {c}', 'Talks, lectures, book presentations and readings in {c}, with dates and venues.'], it: ['Incontri e conferenze a {c}', 'Incontri, conferenze, presentazioni di libri e letture a {c}, con date e luoghi.'] },
  church: { en: ['Church concerts and events in {c}', 'Concerts, organ recitals, sung services and talks in the churches of {c}, with dates and times.'], it: ['Concerti ed eventi nelle chiese di {c}', 'Concerti, organo, celebrazioni in musica e incontri nelle chiese di {c}, con date e orari.'] },
  festival: { en: ['Festivals in {c}', 'Festivals in {c}, with dates and places.'], it: ['Festival a {c}', 'I festival a {c}, con date e luoghi.'] },
  christmas: { en: ['Christmas markets in {c}', 'Christmas markets in {c} with their dates, days and hours.'], it: ['Mercatini di Natale a {c}', 'I mercatini di Natale di {c} con date, giorni e orari.'] }
};
const HOME_TITLE0 = { en: 'What\u2019s on in Florence: events, markets, museums', it: 'Cosa fare a Firenze: eventi, mercati, musei' };
const HOME_DESC0 = { en: 'Every market, museum, concert, play, exhibition, film and talk in Florence, day by day. See what\u2019s on today, this weekend and this month.', it: 'Tutti i mercati, musei, concerti, spettacoli, mostre, film e incontri a Firenze, giorno per giorno. Scopri cosa c\u2019\u00e8 oggi, questo fine settimana e questo mese.' };
// The About page's text, read from the page itself so the two never differ ({event}, {edit} and {mail} become plain words).
let ABOUT = null;
function aboutText(lang) {
  if (!ABOUT) {
    try { const src = require('fs').readFileSync(require('path').join(__dirname, 'public', 'florence.html'), 'utf8'), m = /const ABOUT = (\{[\s\S]*?\n\});/.exec(src); ABOUT = m ? new Function('return ' + m[1])() : {}; } catch { ABOUT = {}; }
  }
  const words = lang === 'it' ? { event: 'Segnala un evento', edit: 'Segnala un errore', mail: 'jordan@danteknows.com' } : { event: 'Suggest an event', edit: 'Suggest an edit', mail: 'jordan@danteknows.com' };
  return (ABOUT[lang] || ABOUT.en || []).map((p) => String(p).replace(/\{(\w+)\}/g, (x, k) => words[k] || ''));
}
// Saturday and Sunday of this weekend (today and tomorrow when it is already Saturday; just today on a Sunday).
function weekendDays() { const t0 = romeToday(), dow = new Date(t0).getUTCDay(); return dow === 0 ? [t0] : dow === 6 ? [t0, t0 + 864e5] : [t0 + (6 - dow) * 864e5, t0 + (7 - dow) * 864e5]; }
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const jsonLd = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const clean = (s) => String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
const cut = (s, n) => { s = clean(s); if (s.length <= n) return s; const c = s.slice(0, n - 1); return c.replace(/\s+\S*$/, '') + '\u2026'; };
const pick = (v, lang) => v && typeof v === 'object' ? (v[lang] || v.en || v.it || '') : (v || '');
const LOC = (lang) => lang === 'it' ? 'it-IT' : 'en-GB';
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function romeToday() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return Date.parse(p + 'T00:00:00Z');
}
// "+01:00" or "+02:00": Florence's offset from UTC at that local date and time.
function romeOffset(day, time) {
  const guess = new Date(day + 'T' + (time || '12:00') + ':00Z');
  const s = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Rome', timeZoneName: 'longOffset' }).formatToParts(guess).find((p) => p.type === 'timeZoneName');
  const m = s && /GMT([+-]\d{2}:\d{2})/.exec(s.value);
  return m ? m[1] : '+01:00';
}
const isoAt = (day, time) => time && /^\d{1,2}:\d{2}$/.test(time) ? day + 'T' + time.padStart(5, '0') + ':00' + romeOffset(day, time) : day;

// The same rules the page uses to decide whether a schedule runs on a day.
function schedMatches(s, ms) {
  const d = new Date(ms), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, dom = d.getUTCDate(), dow = d.getUTCDay(), key = isoDay(ms);
  if (Array.isArray(s.months) && !s.months.includes(m)) return false;
  if (Array.isArray(s.exceptMonths) && s.exceptMonths.includes(m)) return false;
  if (Array.isArray(s.exceptDates) && s.exceptDates.includes(key.slice(5))) return false;
  if (Array.isArray(s.exceptDays) && s.exceptDays.includes(key)) return false;   // closed on these dates only, as "2026-12-24"
  if (Array.isArray(s.season)) { const md = key.slice(5), [a, b] = s.season; if (a <= b ? md < a || md > b : md < a && md > b) return false; }
  if (Array.isArray(s.exceptNth) && s.exceptNth.some(([wd, n]) => wd === dow && (n > 0 ? Math.ceil(dom / 7) === n : dom + 7 > daysIn(y, m)))) return false;
  if (Array.isArray(s.dates)) return s.dates.includes(key);
  if (Array.isArray(s.range) && (key < s.range[0] || key > s.range[1])) return false;
  if (Array.isArray(s.days) && !s.days.includes(dow)) return false;
  if (s.nth) { if (s.nth > 0 ? Math.ceil(dom / 7) !== s.nth : dom + 7 <= daysIn(y, m)) return false; }
  return Array.isArray(s.dates) || Array.isArray(s.range) || Array.isArray(s.days) || !!s.nth;
}
function nextDate(it) {
  const t0 = romeToday();
  for (let i = 0; i < 370; i++) { const ms = t0 + i * 864e5; for (const s of it.schedules || []) if (schedMatches(s, ms)) return { ms, s }; }
  return null;
}
const weeklyOnly = (s) => Array.isArray(s.days) && !s.nth && !s.dates && !s.range && !s.months && !s.season;

function create({ origin: fixedOrigin, listings, summary = () => null, guide = () => null, localTips = () => ({}), city = { base: '/', name: { en: 'Florence', it: 'Firenze' }, locality: 'Firenze', region: 'FI' } }) {
  // This city's name in the titles and text below, and its home address ("/" for Florence, "/rome" for Rome).
  const CEN = city.name.en, CIT = city.name.it, P = city.base === '/' ? '/' : city.base;
  const inCity = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.replace(/Florence/g, CEN).replace(/Firenze/g, CIT)]));
  const TAGLINE = inCity(TAGLINE0), HOME_TITLE = inCity(HOME_TITLE0), HOME_DESC = inCity(HOME_DESC0);
  // A listing's name with the city after it ("Basilica di San Lorenzo · Florence"), so searches for places in the city match;
  // left as it is when the name already says the city ("Florence Cocktail Week").
  const cityName = (lang) => lang === 'it' ? CIT : CEN;
  const saysCity = (s) => [CEN, CIT, city.locality].some((n) => n && new RegExp('(^|[^\\p{L}])' + n + '($|[^\\p{L}])', 'iu').test(s));
  const withCity = (s, lang) => saysCity(s) ? s : s + ' \u00b7 ' + cityName(lang);
  let index = null;
  const heads = new Map(), bodies = new Map();
  function getIndex() {
    if (index) return index;
    index = new Map();
    for (const it of listings()) if (it && it.id && !it.href && !index.has(it.id)) { index.set(it.id, it); if (it.slug && !index.has(it.slug)) index.set(it.slug, it); }
    return index;
  }
  function invalidate() { index = null; heads.clear(); bodies.clear(); }

  const hhmm = (s, lang) => { if (!s) return ''; const [h, m] = s.split(':').map(Number); return lang === 'it' ? String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') : (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm'); };
  const shortDay = (ms, lang) => new Date(ms).toLocaleDateString(LOC(lang), { weekday: 'short', day: 'numeric', month: 'short', year: new Date(ms).getUTCFullYear() !== new Date(romeToday()).getUTCFullYear() ? 'numeric' : undefined, timeZone: 'UTC' });
  function whenText(it, lang) {
    if (it.text) return pick(it.text, lang);
    const nd = nextDate(it), s = nd ? nd.s : (it.schedules || [])[0];
    if (!s) return '';
    if (Array.isArray(s.range) && s.range[1] > s.range[0] && !s.from) {
      const a = Date.parse(s.range[0]), b = Date.parse(s.range[1]), f = (ms) => new Date(ms).toLocaleDateString(LOC(lang), { day: 'numeric', month: 'short', timeZone: 'UTC' });
      return f(a) + ' \u2013 ' + f(b);
    }
    const ms = nd ? nd.ms : Date.parse((s.dates && s.dates[0]) || (s.range && s.range[0]) || '');
    if (!Number.isFinite(ms)) return '';
    return shortDay(ms, lang) + (s.from ? ', ' + hhmm(s.from, lang) + (s.to ? '\u2013' + hhmm(s.to, lang) : '') : '');
  }
  const descOf = (it, lang) => it.blurb ? pick(it.blurb, lang) : lang === 'en' && it.desc_en ? it.desc_en : (it.desc || '');
  const imageOf = (it, origin) => {
    if (it.image && /^https:\/\//.test(it.image)) return { url: it.image, own: true };
    if (it.image && /^\//.test(it.image)) return { url: origin + it.image, own: true };
    if (it.image) return { url: origin + '/uploads/' + encodeURIComponent(it.image), own: true };
    const k = ICON_KEYS.includes(it.icon) ? it.icon : 'event';
    return { url: origin + '/share/' + k + '.png', w: 1200, h: 630, own: false };
  };
  const placeOf = (it) => {
    const where = clean(it.where);
    const addr = { '@type': 'PostalAddress', streetAddress: where || undefined, addressLocality: city.locality, addressRegion: city.region, addressCountry: city.country || 'IT' };
    return { '@type': 'Place', name: where ? where.split(',')[0].trim() : city.locality, address: addr };
  };
  function schemaOf(it, lang, url, img, desc) {
    const name = clean(pick(it.title, lang)), base = { '@context': 'https://schema.org', name, url, image: img.url, description: desc || undefined, inLanguage: lang };
    if (it.link && /^https?:\/\//.test(it.link)) base.sameAs = it.link;
    const weekly = (it.schedules || []).filter(weeklyOnly);
    const hours = () => weekly.filter((s) => s.from && s.to).map((s) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: s.days.map((d) => 'https://schema.org/' + DAY_NAMES[d]), opens: s.from, closes: s.to }));
    if (it.cat === 'eat') {
      const o = { ...base, '@type': { coffee: 'CafeOrCoffeeShop', wine: 'BarOrPub', gelato: 'IceCreamShop', sandwiches: 'FastFoodRestaurant', lampredotto: 'FastFoodRestaurant' }[it.type] || 'Restaurant', address: placeOf(it).address };
      const h = hours(); if (h.length) o.openingHoursSpecification = h;
      return o;
    }
    if (it.cat === 'museum' || it.kind === 'market') {
      const o = { ...base, '@type': it.cat === 'museum' ? 'Museum' : ['TouristAttraction', 'LocalBusiness'], address: placeOf(it).address };
      const h = hours(); if (h.length) o.openingHoursSpecification = h;
      if (typeof it.price === 'number') o.isAccessibleForFree = it.price === 0;
      if (it.kind === 'market' && !h.length) o['@type'] = 'TouristAttraction';
      return o;
    }
    const type = it.kind === 'christmas' ? 'Event' : { music: 'MusicEvent', theatre: 'TheaterEvent', film: 'ScreeningEvent', exhibition: 'ExhibitionEvent', festival: 'Festival', talks: 'EducationEvent', church: 'MusicEvent' }[it.cat] || 'Event';
    const nd = nextDate(it), sc = nd ? nd.s : (it.schedules || [])[0] || {};
    const o = { ...base, '@type': type, eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', location: placeOf(it) };
    if (Array.isArray(sc.range) && (!sc.days || it.kind === 'christmas' || it.cat === 'exhibition')) {   // a run of days: first and last day
      o.startDate = isoAt(sc.range[0], sc.from); o.endDate = isoAt(sc.range[1], sc.to);
    } else {
      const day = nd ? isoDay(nd.ms) : (sc.dates && sc.dates[0]) || (sc.range && sc.range[0]);
      if (day) { o.startDate = isoAt(day, sc.from); if (sc.to) o.endDate = isoAt(day, sc.to); }
    }
    if (typeof it.price === 'number' && it.price >= 0) {
      o.isAccessibleForFree = it.price === 0;
      o.offers = { '@type': 'Offer', price: (it.price / 100).toFixed(2), priceCurrency: 'EUR', url: it.link || url, availability: 'https://schema.org/InStock' };
    } else if (it.link && /^https?:\/\//.test(it.link)) o.offers = { '@type': 'Offer', url: it.link };   // where to get tickets or sign up; no price is made up
    if (it.organizer) o.organizer = { '@type': 'Organization', name: clean(pick(it.organizer, lang)) };
    return o;
  }

  function render(m, origin, lang) {
    const L = [];
    const robots = m.noindex || city.listed === false ? '<meta name="robots" content="noindex, follow">' : '';
    L.push('<title>' + esc(m.title) + '</title>', '<meta name="description" content="' + esc(m.desc) + '">');
    if (robots) L.push(robots);
    L.push('<link rel="canonical" href="' + esc(m.url) + '">');
    if (m.alt) for (const [hl, u] of m.alt) L.push('<link rel="alternate" hreflang="' + hl + '" href="' + esc(u) + '">');
    L.push('<meta property="og:site_name" content="' + SITE + '">', '<meta property="og:type" content="' + (m.type || 'website') + '">',
      '<meta property="og:locale" content="' + (lang === 'it' ? 'it_IT' : 'en_GB') + '">',
      '<meta property="og:title" content="' + esc(m.ogTitle || m.title) + '">', '<meta property="og:description" content="' + esc(m.desc) + '">',
      '<meta property="og:url" content="' + esc(m.url) + '">', '<meta property="og:image" content="' + esc(m.img.url) + '">');
    if (/^https:/.test(m.img.url)) L.push('<meta property="og:image:secure_url" content="' + esc(m.img.url) + '">');
    if (m.img.w) L.push('<meta property="og:image:type" content="image/png">', '<meta property="og:image:width" content="' + m.img.w + '">', '<meta property="og:image:height" content="' + m.img.h + '">');
    L.push('<meta property="og:image:alt" content="' + esc(m.imgAlt || SITE) + '">',
      '<meta name="twitter:card" content="summary_large_image">', '<meta name="twitter:title" content="' + esc(m.ogTitle || m.title) + '">',
      '<meta name="twitter:description" content="' + esc(m.desc) + '">', '<meta name="twitter:image" content="' + esc(m.img.url) + '">', '<meta name="twitter:image:alt" content="' + esc(m.imgAlt || SITE) + '">');
    if (m.ld) L.push('<script type="application/ld+json">' + jsonLd(m.ld) + '</script>');
    return L.join('\n');
  }

  function listingHead(it, origin, lang) {
    const key = (it.slug || it.id) + '|' + lang + '|' + origin;
    if (heads.has(key)) return heads.get(key);
    const name = cut(pick(it.title, lang), 110), q = '?e=' + encodeURIComponent(it.slug || it.id);
    const url = origin + P + q + (lang === 'it' ? '&lang=it' : '');
    const where = clean(it.where), place = where ? (saysCity(where) ? where : where + ', ' + cityName(lang)) : cityName(lang);
    const when = cut(whenText(it, lang), 90), desc = cut([when, place, cut(descOf(it, lang), 200)].filter(Boolean).join(' \u00b7 '), 300);
    const img = imageOf(it, origin);
    const catName = CAT_LABEL[it.kind === 'market' || it.kind === 'christmas' ? it.kind : it.cat || 'event'];
    const g1 = (guideOf(it, lang)[0] || [])[1] || '', ld = schemaOf(it, lang, url, img, cut([descOf(it, lang), g1, ...tipsOf(it, lang).map((x) => x.t)].filter(Boolean).join(' '), 700) || undefined);
    const out = render({
      title: withCity(name, lang) + ' \u00b7 ' + SITE, ogTitle: withCity(name, lang), desc: desc || SITE_DESC[lang], url, img, type: 'website',
      imgAlt: img.own ? name : (catName ? catName[lang === 'it' ? 1 : 0] : SITE) + ' \u00b7 ' + SITE,
      alt: [['en', origin + P + q], ['it', origin + P + q + '&lang=it'], ['x-default', origin + P + q]], ld
    }, origin, lang);
    if (heads.size > 2000) heads.clear();
    heads.set(key, out);
    return out;
  }

  // The <head> tags for a page URL. origin is "https://host" (from the request) unless a fixed one is set.
  function head(url, reqOrigin) {
    const origin = fixedOrigin || reqOrigin || '', u = url.searchParams, lang = u.get('lang') === 'it' ? 'it' : 'en', li = lang === 'it' ? 1 : 0;
    const id = u.get('e');
    if (id) { const it = getIndex().get(id); if (it) return { lang, html: listingHead(it, origin, lang) }; }
    const img = { url: origin + '/share/share.png', w: 1200, h: 630 }, imgAlt = SITE + ' \u00b7 ' + TAGLINE[lang];
    const keep = new URLSearchParams(), p = u.get('p');
    const qs = (k) => k.toString() ? '?' + k.toString().replace(/%2C/g, ',') : '';
    const alts = () => { const en = new URLSearchParams(keep), it = new URLSearchParams(keep); en.delete('lang'); it.set('lang', 'it'); it.sort(); return [['en', origin + P + qs(en)], ['it', origin + P + qs(it)], ['x-default', origin + P + qs(en)]]; };
    const page = (title, desc, extra) => ({ lang, html: render(Object.assign({ title, desc, img, imgAlt, url: origin + P + qs(keep), alt: alts() }, extra || {}), origin, lang) });
    if (lang === 'it') keep.set('lang', 'it');
    if (p === 'markets') { keep.set('p', 'markets'); keep.sort(); return page((li ? 'Mercati a ' + CIT + '' : 'Markets in ' + CEN + '') + ' \u00b7 ' + SITE, li ? 'I mercati di ' + CIT + ', con giorni e orari: alimentari, antiquariato, artigianato e mercatini di Natale.' : '' + CEN + '\u2019s markets with their days and hours: food, antiques, crafts and Christmas markets.'); }
    if (p === 'about') { keep.set('p', 'about'); keep.sort(); return page((li ? 'Chi siamo' : 'About') + ' \u00b7 ' + SITE, cut(aboutText(lang).slice(0, 2).join(' '), 300) || SITE_DESC[lang]); }
    if (p === 'weekend') {
      keep.set('p', 'weekend'); keep.sort();
      const wd = weekendDays(), f = (ms, o) => new Date(ms).toLocaleDateString(LOC(lang), Object.assign({ day: 'numeric', timeZone: 'UTC' }, o)), span = wd.length > 1 ? f(wd[0]) + '\u2013' + f(wd[1], { month: 'long' }) : f(wd[0], { month: 'long' });
      return page((li ? 'Cosa fare a ' + CIT + ' questo fine settimana' : 'What\u2019s on in ' + CEN + ' this weekend') + ' (' + span + ') \u00b7 ' + SITE,
        li ? 'Concerti, spettacoli, mostre, film, mercati e incontri a ' + CIT + ' questo fine settimana, ' + span + '.' : 'Concerts, plays, exhibitions, films, markets and talks in ' + CEN + ' this weekend, ' + span + '.');
    }
    const cat = u.get('cat'), catL = cat && CAT_LABEL[cat] ? CAT_LABEL[cat][li] : '';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(u.get('d') || '') && Number.isFinite(Date.parse(u.get('d'))) ? u.get('d') : '';
    const mo = u.get('view') === 'month' && !d && /^\d{4}-\d{2}$/.test(u.get('m') || '') ? u.get('m') : '';
    const what = catL ? (li ? catL + ' a ' + CIT + '' : catL + ' in ' + CEN + '') : (li ? 'Cosa fare a ' + CIT + '' : 'What\u2019s on in ' + CEN + '');
    let when = '';
    if (d) { when = new Date(Date.parse(d)).toLocaleDateString(LOC(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); keep.set('d', d); }
    else if (mo) { when = new Date(Date.parse(mo + '-01')).toLocaleDateString(LOC(lang), { month: 'long', year: 'numeric', timeZone: 'UTC' }); keep.set('view', 'month'); keep.set('m', mo); }
    if (catL) keep.set('cat', cat);
    keep.sort();
    const past = d && !(Date.parse(d) >= romeToday() && Date.parse(d) < romeToday() + 366 * 864e5);   // a day that is over (or more than a year away): nothing to go to
    const noindex = !!u.get('q') || !!(id) || !!past;   // searches, links to a listing that no longer exists, and days that are over
    if (!when && !catL) {
      const ld = noindex ? undefined : [
        { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE, alternateName: 'Dante Knows', url: origin + P, inLanguage: ['en', 'it'], description: HOME_DESC[lang],
          potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: origin + P + '?q={search_term_string}' }, 'query-input': 'required name=search_term_string' } },
        { '@context': 'https://schema.org', '@type': 'Organization', name: SITE, url: origin + P, logo: origin + '/icon-512.png', email: 'jordan@danteknows.com', areaServed: { '@type': 'City', name: '' + CEN + '' } }
      ];
      return page(HOME_TITLE[lang] + ' \u00b7 ' + SITE, HOME_DESC[lang], { noindex, ld, ogTitle: SITE + ' \u00b7 ' + TAGLINE[lang] });
    }
    const cp = !when && !noindex && CAT_PAGE[cat];
    if (cp) { const [t, ds] = cp[lang].map((x) => x.replace(/\{c\}/g, li ? CIT : CEN)); return page(t + ' \u00b7 ' + SITE, ds); }
    const title = what + (when ? (li ? ', ' : mo ? ' in ' : ' on ') + when : '');
    return page(title + ' \u00b7 ' + SITE, (li ? 'Tutto quello che succede a ' + CIT + '' : 'Everything happening in ' + CEN + '') + (when ? ', ' + when : '') + (li ? ': mercati, eventi, teatro, musica e mostre.' : ': markets, events, theatre, music and exhibitions.'), { noindex });
  }

  // Listings that still have a date ahead (markets and museums always do; a past event drops out).
  const upcoming = () => [...new Set(getIndex().values())].map((it) => ({ it, nd: nextDate(it) })).filter((x) => x.nd);
  const isMarket = (it) => it.kind === 'market' || it.kind === 'christmas';

  // The page's text as plain HTML in the <body>, for search engines that read the page before (or without) running its script.
  // The script removes it as soon as it runs, and then draws the same things itself.
  // A market's longer write-up (guides/<prefix>-markets.json): [heading, paragraph, ...] sections in each language.
  const guideOf = (it, lang) => { const g = it && it.id ? guide(it.id) : null, s = g && (g[lang] || g.en); return Array.isArray(s) ? s.filter((x) => Array.isArray(x) && x.length > 1) : []; };
  const guideHtml = (it, lang) => guideOf(it, lang).map(([h, ...ps]) => '<section><h2>' + esc(h) + '</h2>' + ps.map((x) => '<p>' + esc(x) + '</p>').join('') + '</section>').join('');
  // Dante's own tips on a place (admin, tips/<prefix>.json): first-hand ones first, then plain facts ("Good to know"). Falls back to the other language.
  const tipsOf = (it, lang) => { const l = it && it.id ? localTips()[it.id] : null; return (Array.isArray(l) ? l : []).map((x) => ({ t: clean(x[lang] || x.en || x.it || ''), fact: x.kind === 'fact' })).filter((x) => x.t).sort((a, b) => a.fact - b.fact); };
  const tipsHtml = (it, lang) => { const l = tipsOf(it, lang), li = lang === 'it'; if (!l.length) return '';
    const part = (arr, h) => arr.length ? '<section><h2>' + h + '</h2><ul>' + arr.map((x) => '<li>' + esc(x.t) + '</li>').join('') + '</ul></section>' : '';
    return part(l.filter((x) => !x.fact), li ? 'I consigli di Dante' : 'Dante\u2019s tips') + part(l.filter((x) => x.fact), li ? 'Buono a sapersi' : 'Good to know'); };
  function body(url, reqOrigin) {
    const origin = fixedOrigin || reqOrigin || '', u = url.searchParams, lang = u.get('lang') === 'it' ? 'it' : 'en', li = lang === 'it' ? 1 : 0;
    const id = u.get('e'), p = id ? '' : u.get('p') || '', key = (id ? 'e:' + id : 'p:' + p) + '|' + (CAT_PAGE[u.get('cat')] ? 'c:' + u.get('cat') : '') + '|' + lang;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(u.get('d') || '') ? Date.parse(u.get('d') + 'T00:00:00Z') : NaN;
    const cat = CAT_PAGE[u.get('cat')] && !id && !p && !u.get('d') ? u.get('cat') : '';
    if (u.get('q') || u.get('m') || (u.get('cat') && !cat) || u.get('view') === 'month' || (u.get('d') && !(day >= romeToday() && day < romeToday() + 366 * 864e5))) return '';   // searches, month and category views: the script draws them
    const dkey = key + '|' + (Number.isFinite(day) ? 'd:' + u.get('d') : romeToday());   // home and weekend lists move on each day
    if (bodies.has(dkey)) return bodies.get(dkey);
    const ql = lang === 'it' ? '&lang=it' : '', home = P + (lang === 'it' ? '?lang=it' : ''), pq = (x) => P + (lang === 'it' ? '?lang=it&p=' : '?p=') + x;   // ?p= pages: the same order as their canonical address
    const link = (it) => '<a href="' + P + '?e=' + esc(encodeURIComponent(it.slug || it.id)) + ql + '">' + esc(cut(pick(it.title, lang), 110)) + '</a>';
    const row = (it) => { const w = cut(whenText(it, lang), 90), where = clean(it.where); return '<li>' + link(it) + (w || where ? ' <span>' + esc([w, where].filter(Boolean).join(' \u00b7 ')) + '</span>' : '') + '</li>'; };
    const list = (title, arr) => arr.length ? '<h2>' + esc(title) + '</h2><ul>' + arr.map(row).join('') + '</ul>' : '';
    const byName = (a, b) => clean(pick(a.title, lang)).localeCompare(clean(pick(b.title, lang)));
    // Links to the other category pages that have something listed, so every one is reachable from the home page.
    const catLinks = () => { const up = upcoming(), has = (c) => up.some((x) => c === 'christmas' ? x.it.kind === 'christmas' : x.it.cat === c && !isMarket(x.it));
      const l = Object.keys(CAT_PAGE).filter(has).map((c) => '<a href="' + P + '?cat=' + c + ql + '">' + esc(CAT_PAGE[c][lang][0].replace(/\{c\}/g, li ? CIT : CEN)) + '</a>');
      return '<p><a href="' + home + '">' + (li ? 'Tutto quello che succede a ' + CIT : 'Everything on in ' + CEN) + '</a> \u00b7 <a href="' + pq('markets') + '">' + (li ? 'Mercati' : 'Markets') + '</a>' + (l.length ? ' \u00b7 ' + l.join(' \u00b7 ') : '') + '</p>'; };
    let out = '';
    if (id) {
      const it = getIndex().get(id);
      if (!it) return '';
      const w = whenText(it, lang), where = clean(it.where), d = clean(descOf(it, lang));
      out = '<article><h1>' + esc(clean(pick(it.title, lang))) + '</h1>' + (w ? '<p>' + esc(w) + '</p>' : '') + (where ? '<p>' + esc(saysCity(where) ? where : where + ', ' + cityName(lang)) + '</p>' : '') + (d ? '<p>' + esc(cut(d, 1200)) + '</p>' : '') + tipsHtml(it, lang) + guideHtml(it, lang) +
        (it.link && /^https?:\/\//.test(it.link) ? '<p><a href="' + esc(it.link) + '" rel="noopener">' + (li ? 'Sito ufficiale' : 'Official page') + '</a></p>' : '') + '</article>' +
        '<p><a href="' + home + '">' + (li ? 'Tutto quello che succede a ' + CIT + '' : 'Everything on in ' + CEN + '') + '</a> \u00b7 <a href="' + pq('markets') + '">' + (li ? 'Mercati' : 'Markets') + '</a></p>';
    } else if (cat) {
      // A category on its own: everything of that kind that still has a date ahead, soonest first (museums and Christmas markets by name).
      const [t, ds] = CAT_PAGE[cat][lang].map((x) => x.replace(/\{c\}/g, li ? CIT : CEN)), of = (it) => cat === 'christmas' ? it.kind === 'christmas' : it.cat === cat && !isMarket(it);
      const up = upcoming().filter((x) => of(x.it)), byDate = cat === 'museum' || cat === 'eat' || cat === 'christmas' || cat === 'exhibition';
      out = '<h1>' + esc(t) + '</h1><p>' + esc(ds) + '</p>' + (up.length ? '<ul>' + (byDate ? up.map((x) => x.it).sort(byName) : up.sort((a, b) => a.nd.ms - b.nd.ms).map((x) => x.it)).slice(0, 300).map(row).join('') + '</ul>' : '<p>' + (li ? 'Niente in elenco per ora.' : 'Nothing listed right now.') + '</p>') + catLinks();
    } else if (p === 'markets') {
      out = '<h1>' + (li ? 'Mercati a ' + CIT + '' : 'Markets in ' + CEN + '') + '</h1>' + list(li ? 'Mercati' : 'Markets', upcoming().map((x) => x.it).filter(isMarket).sort(byName));
    } else if (p === 'about') {
      out = '<h1>' + (li ? 'Chi siamo' : 'About') + '</h1>' + aboutText(lang).map((x) => '<p>' + esc(x) + '</p>').join('') + '<p><a href="' + home + '">DanteKnows</a> \u00b7 <a href="/privacy">' + (li ? 'Privacy' : 'Privacy policy') + '</a></p>';
    } else if (p === 'weekend' || Number.isFinite(day)) {
      // A day (or the weekend's two days): what is on, events first by time, then markets; museums are left to their own pages.
      const days = p === 'weekend' && !Number.isFinite(day) ? weekendDays() : [day], all = [...new Set(getIndex().values())];
      const dayName = (ms) => new Date(ms).toLocaleDateString(LOC(lang), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
      const on = (ms) => all.filter((it) => it.cat !== 'museum' && it.cat !== 'eat' && (it.schedules || []).some((sc) => schedMatches(sc, ms)));
      const rowAt = (ms) => (it) => { const sc = (it.schedules || []).find((x) => schedMatches(x, ms)) || {}, w = sc.from ? hhmm(sc.from, lang) + (sc.to ? '\u2013' + hhmm(sc.to, lang) : '') : '', where = clean(it.where); return '<li>' + link(it) + (w || where ? ' <span>' + esc([w, where].filter(Boolean).join(' \u00b7 ')) + '</span>' : '') + '</li>'; };
      const byTime = (ms) => (a, b) => String(((a.schedules || []).find((x) => schedMatches(x, ms)) || {}).from || '99').localeCompare(String(((b.schedules || []).find((x) => schedMatches(x, ms)) || {}).from || '99'));
      out = '<h1>' + esc(p === 'weekend' && !Number.isFinite(day) ? (li ? 'Questo fine settimana a ' + CIT + '' : 'This weekend in ' + CEN + '') : (li ? 'Cosa fare a ' + CIT + ', ' : 'What\u2019s on in ' + CEN + ', ') + dayName(day)) + '</h1>';
      for (const ms of days) {
        const its = on(ms), ev = its.filter((it) => !isMarket(it)).sort(byTime(ms)).slice(0, 200), mk = its.filter(isMarket).sort(byName);
        out += '<h2>' + esc(dayName(ms)) + '</h2>' + (ev.length ? '<ul>' + ev.map(rowAt(ms)).join('') + '</ul>' : '') + (mk.length ? '<h3>' + (li ? 'Mercati' : 'Markets') + '</h3><ul>' + mk.map(rowAt(ms)).join('') + '</ul>' : '');
        if (!ev.length && !mk.length) out += '<p>' + (li ? 'Niente in elenco per questo giorno.' : 'Nothing listed for this day.') + '</p>';
      }
      out += '<p><a href="' + home + '">' + (li ? 'Tutto quello che succede a ' + CIT + '' : 'Everything on in ' + CEN + '') + '</a></p>';
    } else if (!p) {
      const up = upcoming(), today = romeToday(), ev = up.filter((x) => !isMarket(x.it) && x.it.cat !== 'museum' && x.it.cat !== 'eat' && x.nd.ms <= today + 21 * 864e5).sort((a, b) => a.nd.ms - b.nd.ms);
      const t0 = romeToday(), dl = (n) => '<a href="' + P + '?d=' + isoDay(t0 + n * 864e5) + ql + '">' + esc(new Date(t0 + n * 864e5).toLocaleDateString(LOC(lang), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })) + '</a>';
      // Today's note ("Today in Florence"), when there is one: its [name](id) links become links to those listings.
      const sum = summary(), paras = sum && (sum[lang] || sum.en) || [];
      const sumHtml = paras.length ? '<h2>' + (li ? 'Oggi a ' + CIT + '' : 'Today in ' + CEN + '') + '</h2>' + paras.map((x) => '<p>' + String(x).split(/(\[[^\]]+\]\([^)]+\))/).map((part) => {
        const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part), it = m && getIndex().get(sum.refs && sum.refs[m[2]]);
        return m ? (it ? '<a href="' + P + '?e=' + esc(encodeURIComponent(it.slug || it.id)) + ql + '">' + esc(m[1]) + '</a>' : esc(m[1])) : esc(part);
      }).join('') + '</p>').join('') + '<p>\u2013 Dante</p>' : '';
      out = '<h1>' + esc(HOME_TITLE[lang]) + '</h1><p>' + esc(HOME_DESC[lang]) + '</p>' + sumHtml +
        '<p><a href="' + pq('weekend') + '">' + (li ? 'Questo fine settimana a ' + CIT + '' : 'This weekend in ' + CEN + '') + '</a> \u00b7 ' + [1, 2, 3, 4, 5, 6].map(dl).join(' \u00b7 ') + '</p>' + catLinks() +
        list(li ? 'Prossimi eventi a ' + CIT + '' : 'Coming up in ' + CEN + '', ev.filter((x) => x.it.cat !== 'exhibition').slice(0, 150).map((x) => x.it)) +
        list(li ? 'Mostre in corso' : 'Exhibitions on now', ev.filter((x) => x.it.cat === 'exhibition').map((x) => x.it).sort(byName)) +
        list(li ? 'Mercati' : 'Markets', up.map((x) => x.it).filter(isMarket).sort(byName)) +
        list(li ? 'Musei' : 'Museums', up.map((x) => x.it).filter((it) => it.cat === 'museum').sort(byName)) +
        list(li ? 'Dove mangiare' : 'Places to eat', up.map((x) => x.it).filter((it) => it.cat === 'eat').sort(byName));
    } else return '';
    out = '<div id="ssr" class="ssr">' + out + '</div>';
    if (bodies.size > 2000) bodies.clear();
    bodies.set(dkey, out);
    return out;
  }

  // Every page with a future date, in English and Italian; the Italian address is listed as the English page's alternate.
  // A city that isn't listed yet (cities.js) has no entries. `entriesOnly` gives just the <url> lines, for one sitemap of every city.
  function sitemap(reqOrigin, entriesOnly) {
    if (city.listed === false) return entriesOnly ? '' : SITEMAP_HEAD + '</urlset>\n';
    const origin = fixedOrigin || reqOrigin || '', paths = [P, P + '?p=weekend', P + '?p=markets', P + '?p=about'];
    const up = upcoming();
    for (const c of Object.keys(CAT_PAGE)) if (up.some((x) => c === 'christmas' ? x.it.kind === 'christmas' : x.it.cat === c && !isMarket(x.it))) paths.push(P + '?cat=' + c);
    for (let i = 1; i <= 14; i++) paths.push(P + '?d=' + isoDay(romeToday() + i * 864e5));
    for (const { it } of up) paths.push(P + '?e=' + encodeURIComponent(it.slug || it.id));
    const itOf = (pth) => pth === P ? P + '?lang=it' : pth.startsWith(P + '?d=') ? pth + '&lang=it' : pth.startsWith(P + '?p=') ? P + '?lang=it&' + pth.slice(P.length + 1) : pth + '&lang=it';   // the same address as that page's canonical link
    const entry = (loc, pth) => '<url><loc>' + esc(loc) + '</loc>' + ['en', 'it', 'x-default'].map((hl) => '<xhtml:link rel="alternate" hreflang="' + hl + '" href="' + esc(origin + (hl === 'it' ? itOf(pth) : pth)) + '"/>').join('') + '</url>';
    const lines = paths.map((pth) => entry(origin + pth, pth) + '\n' + entry(origin + itOf(pth), pth)).join('\n');
    return entriesOnly ? lines : SITEMAP_HEAD + lines + '\n</urlset>\n';
  }
  return { head, body, sitemap, invalidate };
}

const SITEMAP_HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n';
module.exports = { SITEMAP_HEAD, create, esc, jsonLd, schedMatches, romeToday };
