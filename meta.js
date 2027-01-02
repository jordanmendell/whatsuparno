// Page metadata for link previews and search engines. Link-preview bots (WhatsApp, iMessage, Slack, Facebook, mail apps)
// don't run the page's script, so the server writes each listing's own title, description, picture and schema.org data
// into the <head> of /?e=<id> (and plainer titles for day, month, category, Markets and About views).
// Listing text comes from feeds, so every value is escaped. Rendered heads are kept until the data changes (invalidate()).
const SITE = 'DanteKnows', TAGLINE0 = { en: 'Florence, finally in one place', it: 'Firenze, finalmente in un unico posto' };
// The site as a whole (About page, listings with no text of their own): every city that is listed.
const LISTED = require('./cities').CITIES.filter((c) => c.listed !== false);
const andList = (a, w) => a.length > 1 ? a.slice(0, -1).join(', ') + ' ' + w + ' ' + a[a.length - 1] : a.join('');
const SITE_DESC = {
  en: 'Events, concerts, exhibitions, markets and museums in ' + andList(LISTED.map((c) => c.name.en), 'and') + ', day by day.',
  it: 'Eventi, concerti, mostre, mercati e musei a ' + andList(LISTED.map((c) => c.name.it), 'e') + ', giorno per giorno.'
};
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
// The home page's title and description, as people search ("what's on in Florence", "cosa fare a Firenze"). Florence has
// places to eat and church concerts; the other cities say concerts and films instead. {c} becomes the city.
// Title under ~55 characters before " · DanteKnows", description under ~160.
const HOME_TEXT = {
  eat: {
    title: { en: 'What\u2019s on in {c}: events, museums, markets, food', it: 'Cosa fare a {c}: eventi, musei, mercati, dove mangiare' },
    desc: { en: 'Concerts, exhibitions, plays, church concerts, markets, museum hours and where to eat in {c}, day by day. What\u2019s on today and this weekend.',
      it: 'Concerti, mostre, spettacoli, musica nelle chiese, mercati, orari dei musei e dove mangiare a {c}, giorno per giorno. Cosa fare oggi e nel weekend.' }
  },
  plain: {
    title: { en: 'What\u2019s on in {c}: events, concerts, museums, markets', it: 'Cosa fare a {c}: eventi, concerti, musei, mercati' },
    desc: { en: 'Concerts, exhibitions, plays, films, markets and museum hours in {c}, day by day. What\u2019s on today, this weekend and this month, plus top things to do.',
      it: 'Concerti, mostre, spettacoli, film, mercati e orari dei musei a {c}, giorno per giorno. Cosa fare oggi, nel weekend e questo mese, e le cose da non perdere.' }
  }
};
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
// Tours of Florence's great people (trail pages): a theme whose entry has stops renders as a tour (meta.js theme()). In order of birth,
// which is the order of the tours page (?t=tours) and the "More tours" cards. The home Guides row has one "Tours" link to that page.
const TOUR_KEYS = ['dante', 'giotto', 'brunelleschi', 'donatello', 'botticelli', 'lorenzo', 'leonardo', 'machiavelli', 'michelangelo', 'vasari', 'galileo'];
const THEME_KEYS = ['rainy-day', 'sunday', 'monday', 'night', 'tours', ...TOUR_KEYS];
const MONTH_SLUGS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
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

function create({ origin: fixedOrigin, listings, summary = () => null, guide = () => null, good = () => null, localTips = () => ({}), themes = {}, top = null, food = null, others = () => [], city = { base: '/', name: { en: 'Florence', it: 'Firenze' }, locality: 'Firenze', region: 'FI' } }) {
  // This city's name in the titles and text below, and its home address ("/" for Florence, "/rome" for Rome).
  const CEN = city.name.en, CIT = city.name.it, P = city.base === '/' ? '/' : city.base;
  const inCity = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.replace(/Florence/g, CEN).replace(/Firenze/g, CIT)]));
  const catText = (c, lang) => (c === 'eat' && city.eatText && city.eatText[lang]) || CAT_PAGE[c][lang];   // a city's own Eat wording (Amsterdam has no trattorias)
  const HT = HOME_TEXT[city.eat ? 'eat' : 'plain'], inC = (o) => ({ en: o.en.replace(/\{c\}/g, CEN), it: o.it.replace(/\{c\}/g, CIT) });
  const TAGLINE = inCity(TAGLINE0), HOME_TITLE = inC(HT.title), HOME_DESC = inC(HT.desc);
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
      const o = { ...base, '@type': { coffee: 'CafeOrCoffeeShop', wine: 'BarOrPub', brown: 'BarOrPub', gelato: 'IceCreamShop', bakery: 'Bakery', sandwiches: 'FastFoodRestaurant', lampredotto: 'FastFoodRestaurant', fries: 'FastFoodRestaurant', pastry: 'Bakery', aperitivo: 'BarOrPub', streetfood: 'FastFoodRestaurant' }[it.type] || 'Restaurant', address: placeOf(it).address };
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
    if (url.pathname === topPath && topOk()) return { lang, html: topHead(lang, origin) };
    const vk = visitorKey(url.pathname); if (vk) return { lang, html: visitorHead(vk, lang, origin) };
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
    const th = u.get('t');
    if (th && themeOk(th)) { keep.set('t', th); keep.sort(); const tm = themeMeta(th, lang), ti = themes[th] && themes[th].image; return page(tm.title + ' \u00b7 ' + SITE, tm.desc, Object.assign({ ogTitle: tm.title, type: ti ? 'article' : undefined }, ti && ti.share ? { img: { url: origin + ti.share, own: true }, imgAlt: pick(ti.alt, lang) } : {})); }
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
    if (cp) { const [t, ds] = catText(cat, lang).map((x) => x.replace(/\{c\}/g, li ? CIT : CEN)); return page(t + ' \u00b7 ' + SITE, ds); }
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
  // "Before you go" (good.js): short practical lines (booking, last entry, bags, closures, free days) as a list under the write-up.
  const goodHtml = (it, lang) => { const g = it && it.id ? good(it.id) : null, l = g && Array.isArray(g[lang]) ? g[lang] : []; return l.length ? '<section><h2>' + (lang === 'it' ? 'Prima di andare' : 'Before you go') + '</h2><ul>' + l.map(([k, v]) => '<li><b>' + esc(k) + ':</b> ' + esc(v) + '</li>').join('') + '</ul></section>' : ''; };
  function body(url, reqOrigin) {
    const origin = fixedOrigin || reqOrigin || '', u = url.searchParams, lang = u.get('lang') === 'it' ? 'it' : 'en', li = lang === 'it' ? 1 : 0;
    const id = u.get('e'), p = id ? '' : u.get('p') || '', key = (id ? 'e:' + id : 'p:' + p) + '|' + (CAT_PAGE[u.get('cat')] ? 'c:' + u.get('cat') : '') + '|' + lang;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(u.get('d') || '') ? Date.parse(u.get('d') + 'T00:00:00Z') : NaN;
    const cat = CAT_PAGE[u.get('cat')] && !id && !p && !u.get('d') ? u.get('cat') : '';
    if (url.pathname === topPath && topOk()) {
      const tk = 'top|' + lang + '|' + romeToday();
      if (!bodies.has(tk)) bodies.set(tk, '<div id="ssr" class="ssr">' + topList(lang).html + '</div>');
      return bodies.get(tk);
    }
    const vk = visitorKey(url.pathname);
    if (vk) { const k = 'v:' + vk + '|' + lang + '|' + romeToday(); if (!bodies.has(k)) bodies.set(k, '<div id="ssr" class="ssr">' + visitorBody(vk, lang) + '</div>'); return bodies.get(k); }
    const th = !id && !p && u.get('t');
    if (th && themeOk(th)) {
      const dk = 't:' + th + '|' + lang + '|' + romeToday();
      if (bodies.has(dk)) return bodies.get(dk);
      const r = theme(th, lang), o = '<div id="ssr" class="ssr">' + r.html + '</div>';
      bodies.set(dk, o); return o;
    }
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
      const l = Object.keys(CAT_PAGE).filter(has).map((c) => '<a href="' + P + '?cat=' + c + ql + '">' + esc(catText(c, lang)[0].replace(/\{c\}/g, li ? CIT : CEN)) + '</a>');
      return '<p><a href="' + home + '">' + (li ? 'Tutto quello che succede a ' + CIT : 'Everything on in ' + CEN) + '</a> \u00b7 <a href="' + pq('markets') + '">' + (li ? 'Mercati' : 'Markets') + '</a>' + (l.length ? ' \u00b7 ' + l.join(' \u00b7 ') : '') + '</p>'; };
    const themeLinks = () => { const l = themeSlugs(); return l.length || topOk() ? '<p>' + (li ? 'Guide: ' : 'Guides: ') + (topOk() ? '<a href="' + esc(topUrl(lang)) + '">' + esc(topMeta(lang).h1) + '</a>' + (l.length ? ' \u00b7 ' : '') : '') + l.map((x) => '<a href="' + P + '?t=' + x + ql + '">' + esc(themeLabel(x, lang)) + '</a>').join(' \u00b7 ') + (visitorOn() ? ' \u00b7 ' + ['food', 'plan'].map((k) => '<a href="' + esc(visitorUrl(k, lang)) + '">' + esc(visitorMeta(k, lang).h1) + '</a>').join(' \u00b7 ') : '') + '</p>' : ''; };
    let out = '';
    if (id) {
      const it = getIndex().get(id);
      if (!it) return '';
      const w = whenText(it, lang), where = clean(it.where), d = clean(descOf(it, lang));
      const tp = topPos(it.id);
      out = '<article><h1>' + esc(clean(pick(it.title, lang))) + '</h1>' + (tp ? '<p><a href="' + esc(topUrl(lang)) + '#n' + tp + '">' + esc(topTag(tp, lang)) + '</a></p>' : '') + trailTag(it.id, lang) + (w ? '<p>' + esc(w) + '</p>' : '') + (where ? '<p>' + esc(saysCity(where) ? where : where + ', ' + cityName(lang)) + '</p>' : '') + (d ? '<p>' + esc(cut(d, 1200)) + '</p>' : '') + tipsHtml(it, lang) + guideHtml(it, lang) + goodHtml(it, lang) +
        (it.link && /^https?:\/\//.test(it.link) ? '<p><a href="' + esc(it.link) + '" rel="noopener">' + (li ? 'Sito ufficiale' : 'Official page') + '</a></p>' : '') + '</article>' +
        '<p><a href="' + home + '">' + (li ? 'Tutto quello che succede a ' + CIT + '' : 'Everything on in ' + CEN + '') + '</a> \u00b7 <a href="' + pq('markets') + '">' + (li ? 'Mercati' : 'Markets') + '</a></p>';
    } else if (cat) {
      // A category on its own: everything of that kind that still has a date ahead, soonest first (museums and Christmas markets by name).
      const [t, ds] = catText(cat, lang).map((x) => x.replace(/\{c\}/g, li ? CIT : CEN)), of = (it) => cat === 'christmas' ? it.kind === 'christmas' : it.cat === cat && !isMarket(it);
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
      const linked = (x, refs) => String(x).split(/(\[[^\]]+\]\([^)]+\))/).map((part) => {
        const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part), it = m && getIndex().get(refs && refs[m[2]]);
        return m ? (it ? '<a href="' + P + '?e=' + esc(encodeURIComponent(it.slug || it.id)) + ql + '">' + esc(m[1]) + '</a>' : esc(m[1])) : esc(part);
      }).join('');
      // "This week": the seven days from today (daily-summary.js .week), a line per day.
      const wk = sum && sum.week && sum.week.from === isoDay(t0) && (sum.week[lang] || sum.week.en);
      const wkHtml = wk && wk.intro ? '<h2>' + (li ? 'Questa settimana a ' + CIT : 'This week in ' + CEN) + '</h2><p>' + linked(wk.intro, sum.week.refs) + '</p>' + (wk.days || []).map((x, i) => x ? '<p><b>' + esc(i === 0 ? (li ? 'Oggi' : 'Today') : i === 1 ? (li ? 'Domani' : 'Tomorrow') : new Date(t0 + i * 864e5).toLocaleDateString(LOC(lang), { weekday: 'long', timeZone: 'UTC' })) + '</b> ' + linked(x, sum.week.refs) + '</p>' : '').join('') + (wk.also ? '<p>' + linked(wk.also, sum.week.refs) + '</p>' : '') : '';
      const sumHtml = (paras.length ? '<h2>' + (li ? 'Oggi a ' + CIT + '' : 'Today in ' + CEN + '') + '</h2>' + paras.map((x) => '<p>' + linked(x, sum.refs) + '</p>').join('') : '') + wkHtml + (paras.length || wkHtml ? '<p>\u2013 Dante</p>' : '');
      out = '<h1>' + esc(HOME_TITLE[lang]) + '</h1><p>' + esc(HOME_DESC[lang]) + '</p><p>' + esc(homeIntro(lang)) + '</p>' + sumHtml +
        '<p><a href="' + pq('weekend') + '">' + (li ? 'Questo fine settimana a ' + CIT + '' : 'This weekend in ' + CEN + '') + '</a> \u00b7 ' + [1, 2, 3, 4, 5, 6].map(dl).join(' \u00b7 ') + '</p>' + catLinks() + themeLinks() +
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

  // The home page's longer introduction (search engines and the plain-HTML copy): what is here, in Dante's voice.
  function homeIntro(lang) {
    const li = lang === 'it', guides = themeSlugs().length > 0, months = themeSlugs().some((t) => MONTH_SLUGS.includes(t)), top = topOk(), fl = !!city.eat;
    if (li) return 'Tutto quello che succede a ' + CIT + ', in un unico posto: concerti, opera, teatro, mostre, ' + (fl ? (city.base === '/' ? 'film in lingua originale, ' : '') + 'incontri, musica nelle chiese' : 'film, incontri') +
      ' e festival, letti ogni giorno da teatri, sale da concerto, ' + (fl ? (city.base === '/' ? 'cinema e chiese' : 'e chiese') : 'e cinema') + ' della citt\u00e0. Accanto: ogni mercato con giorni e orari, gli orari dei musei e i giorni gratuiti' +
      (fl ? ', i posti dove mangiare scelti uno per uno' : '') + (top ? ', le cose da fare' : '') + (guides ? ', guide per i giorni di pioggia, la domenica' + (months ? ' e ogni mese' : ' e la sera') : '') +
      ', e la mia nota su oggi e sulla settimana. In italiano e in inglese.';
    return 'Everything on in ' + CEN + ', in one place: concerts, opera, plays, exhibitions, ' + (fl ? (city.base === '/' ? 'original-language films, ' : '') + 'talks, church concerts' : 'films, talks') +
      ' and festivals, read every day from the city\u2019s theatres, concert halls' + (fl ? (city.base === '/' ? ', cinemas and churches' : ' and churches') : ' and cinemas') + '. Next to them: every market with its days and hours, museum opening hours and free days' +
      (fl ? ', hand-picked places to eat' : '') + (top ? ', the top things to do' : '') + (guides ? ', guides for rainy days, Sundays' + (months ? ' and every month' : ' and evenings') : '') +
      ', and my own note on today and the week ahead. In English and Italian.';
  }
  const homeInfo = () => ({ title: HOME_TITLE, desc: HOME_DESC });

  // ---------- theme pages (?t=rainy-day, ?t=sunday, ?t=monday, ?t=night, ?t=january … ?t=december) ----------
  // Landing pages for what people search for ("rainy day in Florence", "Florence in March"): a written introduction from
  // guides/<prefix>-themes.json (English and Italian) and lists built from the live listings, so they move on each day.
  // A city has only the pages its texts file has words for.
  const themeOk = (t) => THEME_KEYS.includes(t) ? !!(themes[t] && themes[t].en) : MONTH_SLUGS.includes(t) ? !!(themes.months && themes.months[MONTH_SLUGS.indexOf(t) + 1]) : false;
  const themeSlugs = () => THEME_KEYS.concat(MONTH_SLUGS).filter(themeOk);
  // The month's next run: this month from today, otherwise that month this year or next.
  function monthWindow(t) {
    const mi = MONTH_SLUGS.indexOf(t) + 1, t0 = romeToday(), d0 = new Date(t0), cm = d0.getUTCMonth() + 1, y = d0.getUTCFullYear() + (mi < cm ? 1 : 0);
    return { mi, y, start: mi === cm ? t0 : Date.UTC(y, mi - 1, 1), end: Date.UTC(y, mi, 1) };
  }
  const monthName = (mi, lang) => new Date(Date.UTC(2000, mi - 1, 1)).toLocaleDateString(LOC(lang), { month: 'long', timeZone: 'UTC' });
  const aMonth = (mi) => (/^a/.test(monthName(mi, 'it')) ? 'ad ' : 'a ') + monthName(mi, 'it');   // "a gennaio", "ad aprile"
  // Short name for links: "Rainy day", "Florence in January".
  function themeLabel(t, lang) {
    if (MONTH_SLUGS.includes(t)) { const mi = MONTH_SLUGS.indexOf(t) + 1; return lang === 'it' ? CIT + ' ' + aMonth(mi) : CEN + ' in ' + monthName(mi, 'en'); }
    const x = themes[t] || {}; return (x[lang] && x[lang].label) || (x.en && x.en.label) || t;
  }
  function themeMeta(t, lang) {
    if (MONTH_SLUGS.includes(t)) {
      const { mi, y } = monthWindow(t), mn = monthName(mi, lang);
      return lang === 'it'
        ? { title: CIT + ' ' + aMonth(mi) + ' ' + y + ': eventi, mostre e cosa fare', h1: CIT + ' ' + aMonth(mi) + ' ' + y, desc: 'Cosa fare a ' + CIT + ' ' + aMonth(mi) + ' ' + y + ': concerti, teatro, mostre, mercati e le feste e tradizioni del mese, con date e luoghi.' }
        : { title: CEN + ' in ' + mn + ' ' + y + ': events, exhibitions and what\u2019s on', h1: CEN + ' in ' + mn + ' ' + y, desc: 'What\u2019s on in ' + CEN + ' in ' + mn + ' ' + y + ': concerts, theatre, exhibitions, markets and the month\u2019s festivals and traditions, with dates and places.' };
    }
    const x = themes[t][lang] || themes[t].en;
    return { title: x.title, h1: x.h1 || x.title, desc: x.desc };
  }
  // Easter Sunday (Gregorian, anonymous algorithm), as a UTC midnight.
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return Date.UTC(y, mo - 1, da);
  }
  // The artist tours' shared "how their lives overlapped" chart (themes.overlap): one lifetime bar each on a shared axis, the
  // years all of them were alive shaded, numbered lines at the moments their lives touched. The page's own artist is in gold;
  // the others link to their tours. Drawn with plain positioned boxes, so it needs no script and the server's copy is the page.
  // The same drawing serves themes.minds, every tour's person on one long axis ("Florence's great minds"): there only the page's own
  // pairs are counted, and on the tours page (t 'tours') nobody is picked out.
  function overlap(t, lang, o = themes.overlap) {
    const ppl = o && Array.isArray(o.people) ? o.people.filter((x) => themeOk(x.key)) : [];
    const all = t === 'tours';
    if ((!all && !ppl.some((x) => x.key === t)) || ppl.length < 2) return '';
    const li = lang === 'it', ql = li ? '&lang=it' : '', say = (en, it) => li ? it : en;
    const a0 = (o.axis || [])[0] || Math.min(...ppl.map((x) => x.b)), a1 = (o.axis || [])[1] || Math.max(...ppl.map((x) => x.d));
    const pos = (y) => ((y - a0) / (a1 - a0) * 100).toFixed(2), wid = (f, u) => (pos(u) - pos(f)).toFixed(2);
    const ms = (o.moments || []).filter((m) => m.y >= a0 && m.y <= a1);
    let h = '<section class="tovl' + (ppl.length > 5 ? ' many' : '') + '" aria-label="' + esc(pick(o.head, lang)) + '"><h2>' + esc(pick(o.head, lang)) + '</h2><div class="ovg">';
    h += '<div class="ovlay" aria-hidden="true">' + (o.band ? '<span class="ovband" style="left:' + pos(o.band.from) + '%;width:' + wid(o.band.from, o.band.to) + '%"></span>' : '') +
      ms.map((m, i) => '<span class="ovln" style="left:' + pos(m.y) + '%"><b>' + (i + 1) + '</b></span>').join('') + '</div>';
    for (const x of ppl) {
      const me = x.key === t, inner = '<span class="ovn"><span class="ovnm">' + esc(pick(x.name, lang)) + '</span><small>' + x.b + '\u2013' + x.d + '</small></span><span class="ovt"><i class="ovbar" style="left:' + pos(x.b) + '%;width:' + wid(x.b, x.d) + '%"></i></span>';
      h += me ? '<div class="ovrow me">' + inner + '</div>' : '<a class="ovrow" href="' + P + '?t=' + esc(x.key) + ql + '" aria-label="' + esc(themeLabel(x.key, lang)) + '">' + inner + '</a>';
    }
    const step = a1 - a0 > 200 ? 50 : 25, ticks = []; for (let y = Math.ceil(a0 / step) * step; y <= a1; y += step) ticks.push(y);
    h += '<div class="ovrow ovax" aria-hidden="true"><span class="ovn"></span><span class="ovt">' + ticks.map((y) => '<span' + (y % (2 * step) ? ' class="mn"' : '') + ' style="left:' + pos(y) + '%">' + y + '</span>').join('') + '</span></div></div>';
    // How long each pair were alive at the same time, worked out from the dates above (on a long chart, only the page's own person's pairs).
    const pairs = []; for (let i = 0; i < ppl.length; i++) for (let j = i + 1; j < ppl.length; j++) { const n = Math.min(ppl[i].d, ppl[j].d) - Math.max(ppl[i].b, ppl[j].b); if (n > 0 && (ppl.length <= 5 || ppl[i].key === t || ppl[j].key === t)) pairs.push([ppl[i], ppl[j], n]); }
    if (pairs.length || o.band) h += '<p class="ovsum"><em>' + esc(say('Years alive at the same time', 'Anni vissuti in contemporanea')) + '</em>' + pairs.map(([p1, p2, n]) => '<span>' + esc(pick(p1.name, lang) + ' & ' + pick(p2.name, lang)) + ' <b>' + n + '</b></span>').join('') +
      (o.band ? '<span class="ovbk"><i></i>' + esc(pick(o.band.t, lang)) + ' ' + o.band.from + '\u2013' + o.band.to + '</span>' : '') + '</p>';
    h += '<ol class="ovm">' + ms.map((m, i) => '<li><b>' + (i + 1) + '</b><span><strong>' + m.y + '</strong> ' + esc(pick(m.t, lang)) + '</span></li>').join('') + '</ol>';
    const others = ppl.filter((x) => x.key !== t);
    if (ppl.length > 5) return h + '</section>';   // the long chart: every name is already a link
    return h + '<p class="ovgo">' + others.map((x) => '<a href="' + P + '?t=' + esc(x.key) + ql + '">' + esc(themeLabel(x.key, lang)) + ' \u203a</a>').join('') + '</p></section>';
  }
  // On a person's tour, a row of cards to every other tour (portrait, name, life years, stops). Driven by TOUR_KEYS and the
  // themes file alone, so a new tour shows up here on all the others once it is added there.
  function moreTours(t, lang) {
    if (!TOUR_KEYS.includes(t)) return '';
    const ql = lang === 'it' ? '&lang=it' : '', l = TOUR_KEYS.filter((k) => k !== t && themeOk(k) && themes[k].stops);
    if (!l.length) return '';
    return '<section class="tmt"><h2 class="sh">' + esc(lang === 'it' ? 'Altri itinerari' : 'More tours') + '</h2><div class="tmtl">' + tourCards(l, lang) + '</div>' +
      (themeOk('tours') ? '<p class="tmtall"><a href="' + P + '?t=tours' + ql + '">' + esc(lang === 'it' ? 'Tutti gli itinerari, con le loro vite a confronto' : 'All the tours, with their lives side by side') + ' \u203a</a></p>' : '') + '</section>';
  }
  function tourCards(l, lang) {
    const ql = lang === 'it' ? '&lang=it' : '';
    return l.map((k) => {
      const x = themes[k], im = x.image || {}, facts = [].concat(pick(x.facts, lang) || []), yrs = facts.find((f) => /^\d{4}\s*[\u2013-]\s*\d{4}$/.test(f)) || '', n = facts.find((f) => /^\d+\s/.test(f)) || '';
      return '<a class="tmtc" href="' + P + '?t=' + esc(k) + ql + '">' + (im.src ? '<img src="' + esc(im.src) + '" alt="" width="64" height="80" loading="lazy" decoding="async">' : '') +
        '<span><b>' + esc(themeLabel(k, lang)) + '</b>' + (yrs || n ? '<small>' + esc([yrs, n].filter(Boolean).join(' \u00b7 ')) + '</small>' : '') + (x.sub ? '<i>' + esc(pick(x.sub, lang)) + '</i>' : '') + '</span></a>';
    }).join('');
  }
  // The page's text and lists (no wrapper): used for the server's copy of the page and by the page itself (/api/<city>/theme).
  function theme(t, lang) {
    if (!themeOk(t)) return null;
    const li = lang === 'it' ? 1 : 0, ql = li ? '&lang=it' : '', tm = themeMeta(t, lang), all = [...new Set(getIndex().values())], t0 = romeToday();
    const say = (en, it) => li ? it : en;
    const dayName = (ms) => { const x = new Date(ms).toLocaleDateString(LOC(lang), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); return x.charAt(0).toUpperCase() + x.slice(1); };
    const sched = (it, ms) => (it.schedules || []).find((s) => schedMatches(s, ms));
    const span = (s) => s && s.from ? hhmm(s.from, lang) + (s.to ? '\u2013' + hhmm(s.to, lang) : '') : '';
    const link = (it) => '<a href="' + P + '?e=' + esc(encodeURIComponent(it.slug || it.id)) + ql + '">' + esc(cut(pick(it.title, lang), 110)) + '</a>';
    const li_ = (it, bits) => { bits = bits.filter(Boolean); return '<li>' + link(it) + (bits.length ? ' <span>' + esc(bits.join(' \u00b7 ')) + '</span>' : '') + '</li>'; };
    const rowAt = (ms) => (it) => li_(it, [span(sched(it, ms)), clean(it.where)]);
    const ul = (rows) => rows.length ? '<ul>' + rows.join('') + '</ul>' : '';
    const byName = (a, b) => clean(pick(a.title, lang)).localeCompare(clean(pick(b.title, lang)));
    const byTime = (ms) => (a, b) => String((sched(a, ms) || {}).from || '99').localeCompare(String((sched(b, ms) || {}).from || '99'));
    const isEvent = (it) => !isMarket(it) && it.cat !== 'museum' && it.cat !== 'eat';
    const museums = all.filter((it) => it.cat === 'museum');
    const markets = all.filter(isMarket);
    const weekly = (it) => (it.schedules || []).some(weeklyOnly);
    const para = (s) => '<p>' + esc(s) + '</p>';
    const shortD = (ms) => new Date(ms).toLocaleDateString(LOC(lang), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    const fill = (s, ms) => String(s || '').replace('{date}', new Date(ms).toLocaleDateString(LOC(lang), { day: 'numeric', month: 'long', timeZone: 'UTC' }));
    const isFirstSun = (ms) => new Date(ms).getUTCDay() === 0 && new Date(ms).getUTCDate() <= 7;
    const freeSun = (ms) => themes.freeSunday && themes.freeSunday[lang] ? para(fill(themes.freeSunday[lang], ms)) : '';
    let out = '<h1>' + esc(tm.h1) + '</h1>';
    const hx = themes[t] && themes[t].timeline ? themes[t] : null;   // a trail page with a hero (portrait, big title) and a timeline of the artist's life
    if (hx) {
      const im = hx.image, bnd = Array.isArray(hx.bounds) && hx.bounds.length === 3 ? hx.bounds : [1501, 1516, 1534], per = (y) => (y < bnd[0] ? 1 : y < bnd[1] ? 2 : y < bnd[2] ? 3 : 4);   // bounds: the years periods 2, 3 and 4 start on the bar (default: Michelangelo's)
      out = '<header class="thero">' + (im && im.src ? '<figure class="thimg"><img src="' + esc(im.src) + '" alt="' + esc(pick(im.alt, lang)) + '"' + (im.w ? ' width="' + (+im.w) + '" height="' + (+im.h) + '"' : '') + ' decoding="async"><figcaption>' + (im.href ? '<a href="' + esc(im.href) + '" target="_blank" rel="noopener">' + esc(pick(im.credit, lang)) + '</a>' : esc(pick(im.credit, lang))) + '</figcaption></figure>' : '') +
        '<div class="thtxt">' + (hx.kicker ? '<p class="thk">' + esc(pick(hx.kicker, lang)) + '</p>' : '') + '<h1>' + esc(tm.h1) + '</h1>' + (hx.sub ? '<p class="thsub">' + esc(pick(hx.sub, lang)) + '</p>' : '') +
        (hx.facts ? '<p class="thf">' + [].concat(pick(hx.facts, lang) || []).map((f) => '<span>' + esc(f) + '</span>').join('') + '</p>' : '') + '</div></header>';
      const y0 = hx.timeline[0].y, y1 = hx.timeline[hx.timeline.length - 1].y, pos = (y) => ((y - y0) / (y1 - y0) * 100).toFixed(2);
      const bounds = [y0, bnd[0], bnd[1], bnd[2], y1];
      out += '<section class="tline" aria-label="' + esc(say('Timeline', 'Cronologia')) + '"><h2>' + esc(pick(hx.tlHead, lang) || say('His life in Florence, at a glance', 'La sua vita a Firenze, in breve')) + '</h2>';
      out += '<div class="tlbar">' + [1, 2, 3, 4].map((k) => '<a class="tlseg p' + k + '" href="#p' + k + '" style="left:' + pos(bounds[k - 1]) + '%;width:' + (pos(bounds[k]) - pos(bounds[k - 1])).toFixed(2) + '%" aria-label="' + esc(pick((hx.periods || [])[k - 1], lang) || '') + '"></a>').join('') +
        hx.timeline.map((e) => '<span class="tldot" style="left:' + pos(e.y) + '%"></span>').join('') + '<span class="tly l">' + y0 + '</span><span class="tly r">' + y1 + '</span></div>';
      out += '<p class="tlleg">' + (hx.periods || []).map((pd, i) => '<a class="p' + (i + 1) + '" href="#p' + (i + 1) + '">' + esc(String(pick(pd, lang)).split(' \u00b7 ').pop()) + '</a>').join('') + '</p>';
      out += '<ol class="tlrow">' + hx.timeline.map((e) => { const inner = '<b>' + e.y + '</b><span>' + esc(pick(e.t, lang)) + '</span>'; return '<li class="p' + per(e.y) + '">' + (e.key ? '<a href="#' + esc(e.key) + '">' + inner + '<i>' + say('See it', 'Vedila') + ' \u2193</i></a>' : '<div>' + inner + '</div>') + '</li>'; }).join('') + '</ol></section>';
      out += overlap(t, lang);
    }
    const intro = MONTH_SLUGS.includes(t) ? themes.months[MONTH_SLUGS.indexOf(t) + 1][lang] || themes.months[MONTH_SLUGS.indexOf(t) + 1].en : (themes[t][lang] || themes[t].en).intro;
    out += '<div class="tintro">' + (intro || []).map(para).join('');
    // Museums open on a day, with that day's hours, and the ones that are closed.
    const museumLists = (ms, openH, closedH) => {
      const open = museums.filter((it) => sched(it, ms)).sort(byName), shut = museums.filter((it) => !sched(it, ms)).sort(byName);
      return (open.length ? '<h3>' + esc(openH) + '</h3>' + ul(open.map(rowAt(ms))) : '<p>' + esc(say('No museums listed as open that day.', 'Nessun museo in elenco risulta aperto quel giorno.')) + '</p>') +
        (shut.length ? '<p class="tshut"><strong>' + esc(closedH) + ':</strong> ' + shut.map(link).join(', ') + '</p>' : '');
    };
    const eventsOn = (ms, keep) => all.filter((it) => isEvent(it) && (!keep || keep(it)) && sched(it, ms)).sort(byTime(ms));
    if (t === 'tours') {
      // The tours page: a card for every tour this city has, in order of birth, then everyone's lives on one timeline.
      const l = TOUR_KEYS.filter((k) => themeOk(k) && themes[k].stops);
      out = out.replace('<h1>' + esc(tm.h1) + '</h1>', '<header class="thero"><div class="thtxt"><p class="thk">' + esc(say('Self-guided tours', 'Itinerari fai da te')) + '</p><h1>' + esc(tm.h1) + '</h1><p class="thf"><span>' + esc(l.length + say(' tours', ' itinerari')) + '</span><span>' + esc(say('EN and IT', 'IT e EN')) + '</span><span>' + esc(say('Live hours', 'Orari aggiornati')) + '</span></p></div></header>' + overlap(t, lang, themes.minds));   // everyone's lives first, then the cards
      out += '</div><div class="tmtl tall">' + tourCards(l, lang) + '</div>';
    } else if (themes[t] && Array.isArray(themes[t].stops)) {
      // A trail through one artist's work (themes.michelangelo, .vasari, …): stops grouped by period of his life, each a listing (live hours,
      // price, "Before you go") or a place with no listing (Directions), then the same stops as walking days with a map link.
      const x = themes[t], ix = getIndex(), money = (c) => c === 0 ? say('Free', 'Gratis') : '\u20ac' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
      const stops = (x.stops || []).filter((s) => s && s.title && s.text && (s.place || ix.get(s.id)));
      const keyOf = (s) => s.key || s.id, byKey = new Map(stops.map((s) => [keyOf(s), s]));
      const words = (x.match || []).map((w) => String(w).toLowerCase());
      const shows = words.length ? all.filter((it) => isEvent(it) && words.some((w) => clean(pick(it.title, 'it') + ' ' + pick(it.title, 'en')).toLowerCase().includes(w))).map((it) => ({ it, nd: nextDate(it) })).filter((y) => y.nd).sort((a, b) => a.nd.ms - b.nd.ms) : [];
      const checked = /^\d{4}-\d{2}$/.test(x.checked || '') ? new Date(Date.parse(x.checked + '-01')).toLocaleDateString(LOC(lang), { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
      out += '</div><p class="tupd">' + esc(say('Checked by Dante', 'Controllato da Dante') + (checked ? ' \u00b7 ' + checked : '')) + '<span id="topnow"></span></p>';
      if (shows.length) out += '<h2 class="sh">' + esc(pick(x.showsHead, lang) || say('Exhibitions, now and coming up', 'Mostre in corso e in arrivo')) + '</h2>' + ul(shows.map(({ it }) => li_(it, [cut(whenText(it, lang), 60), clean(it.where)])));
      const card = (s, num) => {
        const it = s.id ? ix.get(s.id) : null, title = clean(pick(s.title, lang)), where = clean(it ? it.where : s.place.where), meta = [];
        if (it) {
          const today = (it.schedules || []).filter((y) => y.from && schedMatches(y, t0)).sort((a, b) => String(a.from).localeCompare(String(b.from)));
          meta.push('<span class="tst"></span><span class="hrs">' + esc(today.length ? say('Today ', 'Oggi ') + span(today[0]) : (it.schedules || []).length ? say('Closed today', 'Chiuso oggi') : cut(whenText(it, lang), 60)) + '</span>');
          if (typeof it.price === 'number' && it.price >= 0) meta.push(esc(money(it.price)));
        } else if (s.free) meta.push('<span class="hrs">' + say('Always open', 'Sempre aperto') + '</span>', say('Free', 'Gratis'));
        if (where) meta.push(esc(where));
        let h = '<article class="tt" id="' + esc(keyOf(s)) + '"' + (it ? ' data-id="' + esc(it.id) + '"' : '') + '>';
        h += '<h2><span class="n">' + num + '</span>' + esc(title) + '</h2><p class="tm">' + (s.year ? '<span class="yr">' + esc(s.year) + '</span><span class="dot"> \u00b7 </span>' : '') + meta.join('<span class="dot"> \u00b7 </span>') + '</p>';
        h += '<p>' + esc(pick(s.text, lang)) + '</p>';
        if (s.see) h += '<p class="also"><b>' + say('What to look for: ', 'Cosa cercare: ') + '</b>' + esc(pick(s.see, lang)) + '</p>';
        const g = it ? good(it.id) : null, gl = g && Array.isArray(g[lang]) ? g[lang].slice(0, 3) : [];
        if (gl.length) h += '<div class="gtk"><b>' + say('Before you go', 'Prima di andare') + '</b>' + gl.map(([k, v]) => esc(k) + ': ' + esc(v)).join('<br>') + '</div>';
        if (it && clean(it.where)) for (const { it: e } of shows.filter((y) => clean(y.it.where).toLowerCase().includes(clean(it.where).toLowerCase())).slice(0, 2))
          h += '<a class="onh" href="' + esc(P + '?e=' + encodeURIComponent(e.slug || e.id) + ql) + '"><span>' + say('On here: ', 'Qui: ') + esc(cut(pick(e.title, lang), 80)) + ', ' + esc(cut(whenText(e, lang), 50)) + '</span></a>';
        h += '<p class="acts">';
        if (it) h += '<a class="go" href="' + esc(P + '?e=' + encodeURIComponent(it.slug || it.id) + ql) + '">' + say('Hours, tickets and directions', 'Orari, biglietti e indicazioni') + ' \u203a</a>';
        else h += '<a class="go" href="https://www.google.com/maps/dir/?api=1&amp;destination=' + esc(encodeURIComponent(s.place.q || s.place.where)) + '" target="_blank" rel="noopener">' + say('Directions', 'Indicazioni') + ' \u2197</a>';
        return h + '</p></article>';
      };
      const num = new Map(stops.map((s, i) => [keyOf(s), i + 1]));
      (x.periods || []).forEach((pd, i) => {
        const here = stops.filter((s) => s.period === i + 1); if (!here.length) return;
        out += '<h2 class="sh" id="p' + (i + 1) + '">' + esc(pick(pd, lang)) + '</h2>' + (x.periodText && x.periodText[i] ? '<p class="tper">' + esc(pick(x.periodText[i], lang)) + '</p>' : '') + here.map((s) => card(s, num.get(keyOf(s)))).join('');
      });
      const days = (x.days || []).map((dy) => ({ dy, l: (dy.stops || []).map((k) => byKey.get(k)).filter(Boolean) })).filter((y) => y.l.length);
      if (days.length) {
        out += '<h2 class="sh">' + esc(pick(x.daysHead, lang) || (days.length === 1 ? say('Walk it in a day', 'Il percorso a piedi in un giorno') : say('Walk it in ' + days.length + ' days', 'Il percorso a piedi in ' + days.length + ' giorni'))) + '</h2>';
        for (const { dy, l } of days) {
          const q = (s) => { const it = s.id ? ix.get(s.id) : null; return it ? clean(pick(it.title, 'it')) + ', ' + clean(it.where) + ', Firenze' : s.place.q || s.place.where; };
          const map = 'https://www.google.com/maps/dir/?api=1&travelmode=walking&origin=' + encodeURIComponent(q(l[0])) + '&destination=' + encodeURIComponent(q(l[l.length - 1])) + (l.length > 2 ? '&waypoints=' + encodeURIComponent(l.slice(1, -1).map(q).join('|')) : '');
          out += '<div class="tday"><h3>' + esc(pick(dy.name, lang)) + '</h3><p>' + esc(pick(dy.text, lang)) + '</p><ol>' + l.map((s) => '<li><a href="#' + esc(keyOf(s)) + '">' + num.get(keyOf(s)) + '. ' + esc(clean(pick(s.title, lang)).split(':')[0]) + '</a></li>').join('') + '</ol><p class="acts"><a class="sec" href="' + esc(map) + '" target="_blank" rel="noopener">' + say('Walking route on the map', 'Percorso a piedi sulla mappa') + ' \u2197</a></p></div>';
        }
      }
    } else if (t === 'rainy-day') {
      out += '</div>';
      const tom = t0 + 864e5, indoor = (it) => ['music', 'theatre', 'film', 'talks', 'church'].includes(it.cat) || it.kind === 'bar';
      out += '<h2>' + esc(say('Museums open today', 'Musei aperti oggi')) + ' (' + esc(dayName(t0)) + ')</h2>' + museumLists(t0, say('Open today', 'Aperti oggi'), say('Closed today', 'Chiusi oggi'));
      const ex = all.filter((it) => it.cat === 'exhibition' && isEvent(it) && sched(it, t0)).sort(byName);
      if (ex.length) out += '<h2>' + esc(say('Exhibitions on now', 'Mostre in corso')) + '</h2>' + ul(ex.map((it) => li_(it, [cut(whenText(it, lang), 60), clean(it.where)])));
      for (const [ms, h] of [[t0, say('Indoors today: concerts, theatre, films and talks', 'Al chiuso oggi: concerti, teatro, film e incontri')], [tom, say('Indoors tomorrow', 'Al chiuso domani') + ' (' + dayName(tom) + ')']]) {
        const ev = eventsOn(ms, indoor).slice(0, 120);
        if (ev.length) out += '<h2>' + esc(h) + '</h2>' + ul(ev.map(rowAt(ms)));
      }
      const cov = (themes[t].covered || []).map((id) => getIndex().get(id)).filter(Boolean);
      if (cov.length) out += '<h2>' + esc(say('Covered markets', 'Mercati coperti')) + '</h2>' + ul(cov.map((it) => li_(it, [cut(whenText(it, lang), 80), clean(it.where)])));
    } else if (t === 'sunday' || t === 'monday') {
      const want = t === 'sunday' ? 0 : 1, dow = new Date(t0).getUTCDay(), day = t0 + ((want - dow + 7) % 7) * 864e5;
      if (t === 'sunday' && isFirstSun(day)) out += freeSun(day);
      out += '</div><h2>' + esc(dayName(day)) + '</h2>';
      if (t === 'monday') out += museumLists(day, say('Museums open on Monday', 'Musei aperti il lunedì'), say('Closed on Monday', 'Chiusi il lunedì'));
      const ev = eventsOn(day).slice(0, 150), mk = markets.filter((it) => sched(it, day)).sort(byName);
      if (ev.length) out += '<h3>' + esc(say('Events', 'Eventi')) + '</h3>' + ul(ev.map(rowAt(day)));
      if (mk.length) out += '<h3>' + esc(say('Markets', 'Mercati')) + '</h3>' + ul(mk.map(rowAt(day)));
      if (t === 'sunday') {
        out += museumLists(day, say('Museums open on Sunday', 'Musei aperti la domenica'), say('Closed that Sunday', 'Chiusi quella domenica'));
        // The markets that only come round on some Sundays (antiques, crafts, organic…), for the next four.
        const every = (it) => [1, 2, 3, 4, 5].every((k) => sched(it, day + k * 7 * 864e5));
        let more = '';
        for (let k = 1; k <= 4; k++) {
          const ms = day + k * 7 * 864e5, mks = markets.filter((it) => sched(it, ms) && !every(it)).sort(byName);
          if (mks.length) more += '<h3>' + esc(dayName(ms)) + '</h3>' + ul(mks.map(rowAt(ms)));
        }
        if (more) out += '<h2>' + esc(say('Markets on the next Sundays', 'I mercati delle prossime domeniche')) + '</h2>' + more;
      }
    } else if (t === 'night') {
      out += '</div>';
      for (let k = 0; k < 7; k++) {
        const ms = t0 + k * 864e5, ev = eventsOn(ms, (it) => { const s = sched(it, ms); return s && s.from && s.from >= '18:00'; }).slice(0, 80);
        if (ev.length) out += '<h2>' + esc(k === 0 ? say('Tonight', 'Stasera') + ', ' + dayName(ms) : dayName(ms)) + '</h2>' + ul(ev.map(rowAt(ms)));
      }
      const late = museums.map((it) => ({ it, days: [0, 1, 2, 3, 4, 5, 6].map((k) => t0 + k * 864e5).filter((ms) => { const s = sched(it, ms); return s && s.to && s.to >= '20:00'; }) })).filter((x) => x.days.length).sort((a, b) => byName(a.it, b.it));
      if (late.length) out += '<h2>' + esc(say('Museums open in the evening', 'Musei aperti la sera')) + '</h2>' + ul(late.map(({ it, days }) => li_(it, [days.map((ms) => shortD(ms) + ' ' + say('until', 'fino alle') + ' ' + hhmm(sched(it, ms).to, lang)).join(', '), clean(it.where)])));
    } else {
      // A month: the month's traditions, then everything listed for it (venues publish a few weeks ahead, so far months are thin).
      const w = monthWindow(t), days = []; for (let ms = w.start; ms < w.end; ms += 864e5) days.push(ms);
      const eas = easter(w.y);
      if (themes.easter && themes.easter[lang] && eas >= w.start && eas < w.end) out += para(fill(themes.easter[lang], eas));
      const fs = days.find(isFirstSun); if (fs) out += freeSun(fs);
      out += '</div>';
      const first = (it) => days.find((ms) => sched(it, ms));
      const evs = all.filter(isEvent).map((it) => ({ it, ms: first(it) })).filter((x) => x.ms !== undefined);
      const order = ['music', 'theatre', 'exhibition', 'film', 'talks', 'church', 'festival', ''];
      const group = (it) => order.includes(it.cat) ? it.cat : '';
      let any = false;
      for (const g of order) {
        const rows = evs.filter((x) => group(x.it) === g);
        if (!rows.length) continue;
        any = true;
        const name = g ? CAT_LABEL[g][li] : say('Other events', 'Altri eventi');
        if (g === 'exhibition') out += '<h2>' + esc(say('Exhibitions', 'Mostre')) + '</h2>' + ul(rows.map((x) => x.it).sort(byName).slice(0, 80).map((it) => li_(it, [cut(whenText(it, lang), 60), clean(it.where)])));
        else out += '<h2>' + esc(name) + '</h2>' + ul(rows.sort((a, b) => a.ms - b.ms || byTime(a.ms)(a.it, b.it)).slice(0, 80).map(({ it, ms }) => li_(it, [shortD(ms) + (span(sched(it, ms)) ? ', ' + span(sched(it, ms)) : ''), clean(it.where)])));
      }
      if (!any) out += para(say('Venues publish their programmes a few weeks ahead, so nothing is listed for ' + monthName(w.mi, lang) + ' yet. The markets and museums below are on as usual; check back nearer the time for concerts, plays and exhibitions.',
        'I luoghi pubblicano i programmi poche settimane prima, quindi per ' + monthName(w.mi, lang) + ' non c\u2019è ancora niente in elenco. I mercati e i musei qui sotto ci sono come sempre; ripassa più avanti per concerti, spettacoli e mostre.'));
      const special = markets.filter((it) => !weekly(it) || it.kind === 'christmas').map((it) => ({ it, dates: days.filter((ms) => sched(it, ms)) })).filter((x) => x.dates.length).sort((a, b) => a.dates[0] - b.dates[0]);
      if (special.length) out += '<h2>' + esc((li ? 'Mercati e fiere ' + aMonth(w.mi) : 'Markets and fairs in ' + monthName(w.mi, lang))) + '</h2>' + ul(special.map(({ it, dates }) => li_(it, [dates.length > 4 ? shortD(dates[0]) + ' \u2013 ' + shortD(dates[dates.length - 1]) : dates.map(shortD).join(', '), clean(it.where)])));
      const wk = markets.filter((it) => weekly(it) && it.kind !== 'christmas' && days.some((ms) => sched(it, ms))).sort(byName);
      if (wk.length) out += '<h3>' + esc(say('Weekly markets', 'Mercati settimanali')) + '</h3><p>' + wk.map(link).join(' \u00b7 ') + '</p>';
      if (museums.length) out += '<p><a href="' + P + '?cat=museum' + ql + '">' + esc(CAT_PAGE.museum[lang][0].replace(/\{c\}/g, li ? CIT : CEN)) + '</a></p>';
      out += '<p><a href="' + P + '?view=month&amp;m=' + isoDay(Date.UTC(w.y, w.mi - 1, 1)).slice(0, 7) + ql + '">' + esc(say('Day-by-day calendar for ', 'Calendario giorno per giorno di ') + monthName(w.mi, lang) + ' ' + w.y) + '</a></p>';
    }
    if (hx && TOUR_KEYS.includes(t) && !overlap(t, lang)) out += overlap(t, lang, themes.minds);   // everyone's lives on one line, for the tours without a close-up chart of their own
    out += moreTours(t, lang);
    // Every other theme page, so each is reachable from the others.
    const others = themeSlugs().filter((x) => x !== t && !(themeOk('tours') && TOUR_KEYS.includes(x)));
    if (others.length || topOk()) out += '<h2>' + esc(say('More guides to ', 'Altre guide di ') + (li ? CIT : CEN)) + '</h2><p class="tmore">' + (topOk() ? '<a href="' + esc(topUrl(lang)) + '">' + esc(topMeta(lang).h1) + '</a>' + (others.length ? ' \u00b7 ' : '') : '') + others.map((x) => '<a href="' + P + '?t=' + x + ql + '">' + esc(themeLabel(x, lang)) + '</a>').join(' \u00b7 ') + '</p>';
    return { title: tm.title + ' \u00b7 ' + SITE, h1: tm.h1, html: out };
  }
  // ---------- top things to do (/things-to-do, /rome/things-to-do …) ----------
  // Dante's ordered list of the best things to do in the city (guides/<prefix>-top.json). Items with an id are listings, so
  // their hours, price and tips come from the live data; items with a place have no listing and get a Directions link.
  // Events coming up at an item's place (its "match" words in the event's place) show under it as "On here".
  const topItems = () => top && Array.isArray(top.items) ? top.items.filter((x) => x && x.title && x.text) : [];
  const topOk = () => topItems().length > 0;
  const topPath = (P === '/' ? '' : P) + '/things-to-do';
  const topUrl = (lang) => topPath + (lang === 'it' ? '?lang=it' : '');
  const topLabel = () => 'Top ' + topItems().length;
  function topMeta(lang) {
    const n = topItems().length, y = new Date(romeToday()).getUTCFullYear();
    const names = topItems().slice(0, 4).map((x) => clean(pick(x.title, lang)));
    return lang === 'it'
      ? { title: 'Le ' + n + ' cose da fare a ' + CIT + ' (' + y + ')', h1: 'Le ' + n + ' cose da fare a ' + CIT, desc: cut('Le ' + n + ' cose da fare a ' + CIT + ' secondo Dante, in ordine: ' + names.join(', ') + '\u2026 con orari aggiornati, prezzi e consigli.', 300) }
      : { title: 'Top ' + n + ' things to do in ' + CEN + ' (' + y + ')', h1: 'Top ' + n + ' things to do in ' + CEN, desc: cut('Dante\u2019s ' + n + ' best things to do in ' + CEN + ', in order: ' + names.join(', ') + '\u2026 with live opening hours, prices and tips.', 300) };
  }
  // Where an item sits in the list (1-based), for the "No. 3 on Dante's top 20" tag on its listing's page; 0 when it isn't on it.
  const topPos = (id) => { const i = topItems().findIndex((x) => x.id && (x.id === id || (getIndex().get(x.id) || {}).slug === id)); return i + 1; };
  const topTag = (pos, lang) => lang === 'it' ? 'N. ' + pos + ' nella top ' + topItems().length + ' di Dante' : 'No. ' + pos + ' on Dante\u2019s top ' + topItems().length;
  function topList(lang) {
    if (!topOk()) return null;
    const li = lang === 'it', ql = li ? '&lang=it' : '', say = (en, it) => li ? it : en, t0 = romeToday(), tm = topMeta(lang), ix = getIndex();
    const all = [...new Set(ix.values())], evs = all.filter((it) => /^feed-/.test(it.id) && it.cat !== 'museum' && it.cat !== 'eat');
    const shortD = (ms) => new Date(ms).toLocaleDateString(LOC(lang), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    const money = (c) => c === 0 ? say('Free', 'Gratis') : '\u20ac' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
    const listingUrl = (it) => P + '?e=' + encodeURIComponent(it.slug || it.id) + ql;
    const n = topItems().length, nTop = Math.min(Math.max(+top.top || 10, 1), n);
    const card = (x, i) => {
      const it = x.id ? ix.get(x.id) : null, num = i + 1, title = clean(pick(x.title, lang));
      const where = clean(it ? it.where : x.place && x.place.where), meta = [];
      if (it) {
        const today = (it.schedules || []).filter((s) => s.from && schedMatches(s, t0)).sort((a, b) => String(a.from).localeCompare(String(b.from)));
        const span = (s) => hhmm(s.from, lang) + (s.to ? '\u2013' + hhmm(s.to, lang) : '');
        meta.push('<span class="tst"></span><span class="hrs">' + esc(today.length ? say('Today ', 'Oggi ') + (it.cat === 'eat' ? today : today.slice(0, 1)).map(span).join(', ') : (it.schedules || []).length ? say('Closed today', 'Chiuso oggi') : cut(whenText(it, lang), 60)) + '</span>');
        if (typeof it.price === 'number' && it.price >= 0) meta.push(esc(money(it.price)));
      } else {
        meta.push('<span class="hrs">' + say('Always open', 'Sempre aperto') + '</span>');
        if (x.free) meta.push(say('Free', 'Gratis'));
      }
      if (where) meta.push(esc(where));
      const free = it ? it.price === 0 || !!x.free : !!x.free, rain = x.rain != null ? !!x.rain : !!(it && it.cat === 'museum');
      let h = '<article class="tt" id="n' + num + '"' + (it ? ' data-id="' + esc(it.id) + '"' : '') + ' data-free="' + (free ? 1 : 0) + '" data-rain="' + (rain ? 1 : 0) + '">';
      if (x.image && x.image.src) h += '<img class="tph" src="' + esc(x.image.src) + '" alt="' + esc(pick(x.image.alt, lang) || title) + '"' + (x.image.w ? ' width="' + (+x.image.w) + '" height="' + (+x.image.h) + '"' : '') + (i > 1 ? ' loading="lazy"' : '') + ' decoding="async">';
      h += '<h2><span class="n">' + num + '</span>' + esc(title) + '</h2><p class="tm">' + meta.join('<span class="dot"> \u00b7 </span>') + '</p><p>' + esc(pick(x.text, lang)) + '</p>';
      if (x.also) h += '<p class="also">' + esc(pick(x.also, lang)) + '</p>';
      const tip = it ? tipsOf(it, lang)[0] : null;
      if (tip) h += '<div class="gtk"><b>' + (tip.fact ? say('Good to know', 'Buono a sapersi') : say('Dante\u2019s tip', 'Il consiglio di Dante')) + '</b> ' + esc(tip.t) + '</div>';
      const words = (Array.isArray(x.match) ? x.match : []).map((w) => String(w).toLowerCase()).filter(Boolean);
      if (words.length) {
        const on = evs.filter((e) => words.some((w) => (clean(e.where) + ' ' + clean(pick(e.title, 'it'))).toLowerCase().includes(w))).map((e) => ({ e, nd: nextDate(e) })).filter((y) => y.nd && y.nd.s.from && y.nd.ms <= t0 + 14 * 864e5).sort((a, b) => a.nd.ms - b.nd.ms || String(a.nd.s.from || '').localeCompare(String(b.nd.s.from || ''))).slice(0, 2);
        for (const { e, nd } of on) h += '<a class="onh" href="' + esc(listingUrl(e)) + '"><span>' + say('On here: ', 'Qui: ') + esc(cut(pick(e.title, lang), 80)) + ', ' + esc((nd.ms === t0 ? say('today', 'oggi') : shortD(nd.ms)) + (nd.s.from ? ' ' + hhmm(nd.s.from, lang) : '')) + '</span></a>';
      }
      h += '<p class="acts">';
      if (it) h += '<a class="go" href="' + esc(listingUrl(it)) + '">' + (it.kind === 'market' ? say('Hours, stalls and the full story', 'Orari, banchi e la storia') : it.cat === 'eat' ? say('Hours and details', 'Orari e dettagli') : say('Hours, tickets and directions', 'Orari, biglietti e indicazioni')) + ' \u203a</a>';
      else if (x.place && (x.place.q || x.place.where)) h += '<a class="go" href="https://www.google.com/maps/dir/?api=1&amp;destination=' + esc(encodeURIComponent(x.place.q || x.place.where)) + '" target="_blank" rel="noopener">' + say('Directions', 'Indicazioni') + ' \u2197</a>';
      if (x.rel) { const r = x.rel.id ? ix.get(x.rel.id) : null, href = r ? listingUrl(r) : x.rel.href ? P + '?' + String(x.rel.href).replace(/^\?/, '') + ql : ''; if (href) h += '<a class="sec" href="' + esc(href) + '">' + esc(pick(x.rel, lang)) + '</a>'; }
      return h + '</p></article>';
    };
    const items = topItems();
    const checked = /^\d{4}-\d{2}$/.test(top.checked || '') ? new Date(Date.parse(top.checked + '-01')).toLocaleDateString(LOC(lang), { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
    let out = '<h1>' + esc(tm.h1) + '</h1><div class="tintro">' + [].concat(pick(top.intro, lang) || []).map((x) => '<p>' + esc(x) + '</p>').join('') + '</div>';
    out += '<p class="tupd">' + esc(say('Checked by Dante', 'Controllato da Dante') + (checked ? ' \u00b7 ' + checked : '')) + '<span id="topnow"></span></p><div class="tchips" id="tchips"></div>';
    out += '<h2 class="sh">' + esc(say('The top ' + nTop, 'Le prime ' + nTop)) + '</h2>' + items.slice(0, nTop).map(card).join('');
    if (n > nTop) out += '<h2 class="sh">' + esc(say((n - nTop) + ' more, when you have time', 'Altre ' + (n - nTop) + ', se hai tempo')) + '</h2>' + items.slice(nTop).map((x, i) => card(x, i + nTop)).join('');
    const more = [[P + (li ? '?lang=it&p=markets' : '?p=markets'), say('Every market and when it runs', 'Tutti i mercati e quando ci sono')]];
    if (all.some((it) => it.cat === 'museum')) more.push([P + '?cat=museum' + ql, say('All museums, with opening hours', 'Tutti i musei, con gli orari')]);
    if (all.some((it) => it.cat === 'eat')) more.push([P + '?cat=eat' + ql, say('Places to eat', 'Dove mangiare')]);
    for (const t of ['rainy-day', 'sunday', 'night']) if (themeOk(t)) more.push([P + (li ? '?lang=it&t=' : '?t=') + t, themeLabel(t, lang)]);
    more.push([P + (li ? '?lang=it&p=weekend' : '?p=weekend'), say('What\u2019s on this weekend', 'Cosa c\u2019\u00e8 questo fine settimana')]);
    out += '<h2 class="sh">' + say('Keep exploring', 'Continua a esplorare') + '</h2><ul class="tends">' + more.map(([u, l]) => '<li><a href="' + esc(u) + '">' + esc(l) + '</a></li>').join('') + '</ul>';
    const oth = others().filter((o) => o && o.path);
    if (oth.length) out += '<p class="tmore">' + say('Also: ', 'Anche: ') + oth.map((o) => '<a href="' + esc(o.path + (li ? '?lang=it' : '')) + '">' + esc(li ? 'Cose da fare a ' + o.name.it : 'Things to do in ' + o.name.en) + '</a>').join(' \u00b7 ') + '</p>';
    return { title: tm.title + ' \u00b7 ' + SITE, h1: tm.h1, html: out };
  }
  function topHead(lang, origin) {
    const tm = topMeta(lang), ix = getIndex(), url = origin + topUrl(lang);
    const ld = { '@context': 'https://schema.org', '@type': 'ItemList', name: tm.h1, description: tm.desc, url, inLanguage: lang, numberOfItems: topItems().length, itemListOrder: 'https://schema.org/ItemListOrderAscending',
      itemListElement: topItems().map((x, i) => {
        const it = x.id ? ix.get(x.id) : null, o = { '@type': 'ListItem', position: i + 1, name: clean(pick(x.title, lang)), url: it ? origin + P + '?e=' + encodeURIComponent(it.slug || it.id) + (lang === 'it' ? '&lang=it' : '') : url + '#n' + (i + 1) };
        if (x.image && x.image.src) o.image = /^https:/.test(x.image.src) ? x.image.src : origin + x.image.src;
        return o;
      }) };
    const first = topItems().find((x) => x.image && x.image.src), img = first ? { url: /^https:/.test(first.image.src) ? first.image.src : origin + first.image.src, own: true } : { url: origin + '/share/share.png', w: 1200, h: 630 };
    return render({ title: tm.title + ' \u00b7 ' + SITE, ogTitle: tm.title, desc: tm.desc, url, img, imgAlt: first ? clean(pick(first.title, lang)) : SITE + ' \u00b7 ' + TAGLINE[lang], type: 'article',
      alt: [['en', origin + topUrl('en')], ['it', origin + topUrl('it')], ['x-default', origin + topUrl('en')]], ld }, origin, lang);
  }
  // The Michelangelo tour's stops in order (listing ids or place keys), for the "Stop 5 on Dante's Michelangelo tour" tag on a place's page.
  const trailStops = () => { const x = themeOk('michelangelo') ? themes.michelangelo : null, ix = getIndex(); return x && Array.isArray(x.stops) ? x.stops.filter((s) => s && s.title && s.text && (s.place || ix.get(s.id))).map((s) => s.key || s.id) : []; };
  const trailInfo = () => { const l = trailStops(); return l.length ? { t: 'michelangelo', stops: l, label: { en: themeLabel('michelangelo', 'en'), it: themeLabel('michelangelo', 'it') } } : null; };
  const trailTag = (id, lang) => { const n = trailStops().indexOf(id) + 1; return n ? '<p><a href="' + P + (lang === 'it' ? '?lang=it&amp;t=' : '?t=') + 'michelangelo#' + esc(id) + '">' + esc(lang === 'it' ? 'Tappa ' + n + ' del tour di Michelangelo di Dante' : 'Stop ' + n + ' on Dante\u2019s Michelangelo tour') + '</a></p>' : ''; };
  const topInfo = () => topOk() ? { n: topItems().length, path: topPath, ids: topItems().map((x) => x.id || '') } : null;

  // ---------- visitor helper: /food ("Florence for food lovers") and /plan ("Plan my free time") ----------
  // Texts in guides/<prefix>-food.json (Florence only, at the site root). The page draws both from the live listings (public/visitor.js);
  // here only the <head> tags and a plain-HTML copy for search engines.
  const visitorOn = () => !!(food && Array.isArray(food.dishes) && P === '/');
  const visitorKey = (path) => visitorOn() && (path === '/food' || path === '/plan') ? path.slice(1) : '';
  const visitorUrl = (k, lang) => '/' + k + (lang === 'it' ? '?lang=it' : '');
  const visitorInfo = () => visitorOn() ? { food: '/food', plan: '/plan', label: { food: { en: 'Food lovers', it: 'Per chi ama mangiare' }, plan: { en: 'Plan my days', it: 'Organizza i giorni' } } } : null;
  function visitorMeta(k, lang) {
    const li = lang === 'it';
    if (k === 'food') return li ? { h1: 'Firenze per chi ama mangiare', title: 'Dove mangiare a Firenze: piatti tipici, mercati e botteghe artigiane', desc: 'Lampredotto, schiacciata, bistecca, ribollita: dove mangiarli a Firenze secondo Dante, con orari aggiornati e chiusure festive. E i mercati alimentari, l\u2019aperitivo e le botteghe artigiane.' }
      : { h1: 'Florence for food lovers', title: 'Where to eat in Florence: dishes, food markets and artisan workshops', desc: 'Lampredotto, schiacciata, bistecca, ribollita: where to eat them in Florence, with live opening hours and public-holiday closures. Plus food markets, aperitivo and artisan workshops.' };
    return li ? { h1: 'Organizza il tempo libero a Firenze', title: 'Organizza i tuoi giorni a Firenze: cosa è aperto, giorno per giorno', desc: 'Scegli le date e cosa ti piace: per ogni giorno, dove mangiare, mercati, botteghe, musei e cosa c\u2019\u00e8 la sera, con i posti davvero aperti e le chiusure festive.' }
      : { h1: 'Plan my free time in Florence', title: 'Plan your days in Florence: what\u2019s open, day by day', desc: 'Pick your dates and what you love: for each day, where to eat, markets, workshops, museums and what\u2019s on in the evening, with the places that are actually open and public-holiday closures.' };
  }
  function visitorHead(k, lang, origin) {
    const m = visitorMeta(k, lang), url = origin + visitorUrl(k, lang), img = { url: origin + '/share/share.png', w: 1200, h: 630 };
    return render({ title: m.title + ' \u00b7 ' + SITE, ogTitle: m.h1, desc: m.desc, url, img, imgAlt: SITE + ' \u00b7 ' + TAGLINE[lang], type: 'article',
      alt: [['en', origin + visitorUrl(k, 'en')], ['it', origin + visitorUrl(k, 'it')], ['x-default', origin + visitorUrl(k, 'en')]] }, origin, lang);
  }
  function visitorBody(k, lang) {
    const m = visitorMeta(k, lang), ix = getIndex(), ql = lang === 'it' ? '&lang=it' : '';
    const a = (id, text) => { const it = ix.get(id); return it ? '<a href="' + P + '?e=' + esc(encodeURIComponent(it.slug || it.id)) + ql + '">' + esc(text || pick(it.title, lang)) + '</a>' : esc(text || id); };
    let out = '<h1>' + esc(m.h1) + '</h1>';
    if (k === 'plan') return out + '<p>' + esc(m.desc) + '</p><p><a href="' + esc(visitorUrl('food', lang)) + '">' + esc(visitorMeta('food', lang).h1) + '</a></p>';
    out += '<p>' + esc(pick(food.intro, lang)) + '</p><h2>' + (lang === 'it' ? 'Mangia come un fiorentino' : 'Eat what Florentines eat') + '</h2><ul>';
    for (const d of food.dishes) out += '<li><b>' + esc(pick(d.dish, lang)) + '</b>: ' + a(d.id) + '. ' + esc(pick(d.text, lang)) + '</li>';
    out += '</ul><h2>' + (lang === 'it' ? 'Altri posti' : 'More places') + '</h2><ul>' + [].concat(food.more || [], food.places || []).map((x) => '<li>' + a(x.id) + ': ' + esc(pick(x.text, lang)) + '</li>').join('') + '</ul>';
    out += '<h2>' + (lang === 'it' ? 'Botteghe artigiane' : 'Artisan workshops') + '</h2><p>' + esc(pick(food.shopsIntro, lang)) + '</p><ul>' + (food.shops || []).map((x) => '<li>' + (x.id ? a(x.id) : esc(x.title)) + ' (' + esc(pick(x.type, lang)) + ', ' + esc(x.area || '') + '): ' + esc(pick(x.text, lang)) + '</li>').join('') + '</ul>';
    return out + '<p><a href="' + esc(visitorUrl('plan', lang)) + '">' + esc(visitorMeta('plan', lang).h1) + '</a></p>';
  }

  // The theme pages for links (the home page's "Guides" row): their address and short name in each language.
  const themeList = () => themeSlugs().map((t) => ({ t, label: { en: themeLabel(t, 'en'), it: themeLabel(t, 'it') }, ...(TOUR_KEYS.includes(t) ? { tour: true } : {}) }));   // tour: one person's tour (the home Guides row shows the tours page instead, when there is one)

  // Every page with a future date, in English and Italian; the Italian address is listed as the English page's alternate.
  // A city that isn't listed yet (cities.js) has no entries. `entriesOnly` gives just the <url> lines, for one sitemap of every city.
  function sitemap(reqOrigin, entriesOnly) {
    if (city.listed === false) return entriesOnly ? '' : SITEMAP_HEAD + '</urlset>\n';
    const origin = fixedOrigin || reqOrigin || '', paths = [P, P + '?p=weekend', P + '?p=markets', P + '?p=about'];
    const up = upcoming();
    for (const c of Object.keys(CAT_PAGE)) if (up.some((x) => c === 'christmas' ? x.it.kind === 'christmas' : x.it.cat === c && !isMarket(x.it))) paths.push(P + '?cat=' + c);
    if (topOk()) paths.push(topPath);
    if (visitorOn()) paths.push('/food', '/plan');
    for (const t of themeSlugs()) paths.push(P + '?t=' + t);
    for (let i = 1; i <= 14; i++) paths.push(P + '?d=' + isoDay(romeToday() + i * 864e5));
    for (const { it } of up) paths.push(P + '?e=' + encodeURIComponent(it.slug || it.id));
    const itOf = (pth) => pth === P || pth === topPath || pth === '/food' || pth === '/plan' ? pth + '?lang=it' : pth.startsWith(P + '?d=') ? pth + '&lang=it' : pth.startsWith(P + '?p=') || pth.startsWith(P + '?t=') ? P + '?lang=it&' + pth.slice(P.length + 1) : pth + '&lang=it';   // the same address as that page's canonical link
    const entry = (loc, pth) => '<url><loc>' + esc(loc) + '</loc>' + ['en', 'it', 'x-default'].map((hl) => '<xhtml:link rel="alternate" hreflang="' + hl + '" href="' + esc(origin + (hl === 'it' ? itOf(pth) : pth)) + '"/>').join('') + '</url>';
    const lines = paths.map((pth) => entry(origin + pth, pth) + '\n' + entry(origin + itOf(pth), pth)).join('\n');
    return entriesOnly ? lines : SITEMAP_HEAD + lines + '\n</urlset>\n';
  }
  return { head, body, sitemap, invalidate, theme, themeList, trailInfo, topList, topInfo, homeInfo, visitorInfo };
}

const SITEMAP_HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n';
module.exports = { SITEMAP_HEAD, create, esc, jsonLd, schedMatches, romeToday };
