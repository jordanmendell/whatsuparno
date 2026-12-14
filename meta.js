// Page metadata for link previews and search engines. Link-preview bots (WhatsApp, iMessage, Slack, Facebook, mail apps)
// don't run the page's script, so the server writes each listing's own title, description, picture and schema.org data
// into the <head> of /?e=<id> (and plainer titles for day, month, category, Markets and About views).
// Listing text comes from feeds, so every value is escaped. Rendered heads are kept until the data changes (invalidate()).
const SITE = 'DanteKnows', TAGLINE = { en: 'Florence, finally in one place', it: 'Firenze, finalmente in un unico posto' };
const SITE_DESC = { en: 'Markets, events, theater, music - everything in one place, day by day.', it: 'Mercati, eventi, teatro, musica: tutto in un unico posto, giorno per giorno.' };
const ICON_KEYS = ['food', 'leather', 'flowers', 'antiques', 'xmas', 'farm', 'event', 'music', 'theatre', 'exhibition', 'museum', 'film', 'talks', 'festival'];
const CAT_LABEL = {
  music: ['Music', 'Musica'], theatre: ['Theatre', 'Teatro'], exhibition: ['Exhibitions', 'Mostre'], museum: ['Museums', 'Musei'], film: ['Films', 'Cinema'],
  talks: ['Talks', 'Incontri'], festival: ['Festivals', 'Festival'], m: ['Markets', 'Mercati'], market: ['Markets', 'Mercati'], x: ['Christmas markets', 'Mercatini di Natale'],
  christmas: ['Christmas markets', 'Mercatini di Natale'], e: ['Events', 'Eventi'], event: ['Events', 'Eventi']
};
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

function create({ origin: fixedOrigin, listings }) {
  let index = null;
  const heads = new Map();
  function getIndex() {
    if (index) return index;
    index = new Map();
    for (const it of listings()) if (it && it.id && !it.href && !index.has(it.id)) index.set(it.id, it);
    return index;
  }
  function invalidate() { index = null; heads.clear(); }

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
    const addr = { '@type': 'PostalAddress', streetAddress: where || undefined, addressLocality: 'Firenze', addressRegion: 'FI', addressCountry: 'IT' };
    return { '@type': 'Place', name: where ? where.split(',')[0].trim() : 'Firenze', address: addr };
  };
  function schemaOf(it, lang, url, img, desc) {
    const name = clean(pick(it.title, lang)), base = { '@context': 'https://schema.org', name, url, image: img.url, description: desc || undefined, inLanguage: lang };
    if (it.link && /^https?:\/\//.test(it.link)) base.sameAs = it.link;
    const weekly = (it.schedules || []).filter(weeklyOnly);
    const hours = () => weekly.filter((s) => s.from && s.to).map((s) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: s.days.map((d) => 'https://schema.org/' + DAY_NAMES[d]), opens: s.from, closes: s.to }));
    if (it.cat === 'museum' || it.kind === 'market') {
      const o = { ...base, '@type': it.cat === 'museum' ? 'Museum' : ['TouristAttraction', 'LocalBusiness'], address: placeOf(it).address };
      const h = hours(); if (h.length) o.openingHoursSpecification = h;
      if (typeof it.price === 'number') o.isAccessibleForFree = it.price === 0;
      if (it.kind === 'market' && !h.length) o['@type'] = 'TouristAttraction';
      return o;
    }
    const type = it.kind === 'christmas' ? 'Event' : { music: 'MusicEvent', theatre: 'TheaterEvent', film: 'ScreeningEvent', exhibition: 'ExhibitionEvent', festival: 'Festival', talks: 'EducationEvent' }[it.cat] || 'Event';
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
    }
    if (it.organizer) o.organizer = { '@type': 'Organization', name: clean(pick(it.organizer, lang)) };
    return o;
  }

  function render(m, origin, lang) {
    const L = [];
    const robots = m.noindex ? '<meta name="robots" content="noindex, follow">' : '';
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
    const key = it.id + '|' + lang + '|' + origin;
    if (heads.has(key)) return heads.get(key);
    const name = cut(pick(it.title, lang), 110), q = '?e=' + encodeURIComponent(it.id);
    const url = origin + '/' + q + (lang === 'it' ? '&lang=it' : '');
    const when = cut(whenText(it, lang), 90), desc = cut([when, clean(it.where), cut(descOf(it, lang), 200)].filter(Boolean).join(' \u00b7 '), 300);
    const img = imageOf(it, origin);
    const catName = CAT_LABEL[it.kind === 'market' || it.kind === 'christmas' ? it.kind : it.cat || 'event'];
    const ld = schemaOf(it, lang, url, img, cut(descOf(it, lang), 500) || undefined);
    const out = render({
      title: name + ' \u00b7 ' + SITE, ogTitle: name, desc: desc || SITE_DESC[lang], url, img, type: 'website',
      imgAlt: img.own ? name : (catName ? catName[lang === 'it' ? 1 : 0] : SITE) + ' \u00b7 ' + SITE,
      alt: [['en', origin + '/' + q], ['it', origin + '/' + q + '&lang=it'], ['x-default', origin + '/' + q]], ld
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
    const page = (title, desc, extra) => ({ lang, html: render(Object.assign({ title, desc, img, imgAlt, url: origin + '/' + (keep.toString() ? '?' + keep.toString().replace(/%2C/g, ',') : '') }, extra || {}), origin, lang) });
    if (lang === 'it') keep.set('lang', 'it');
    if (p === 'markets') { keep.set('p', 'markets'); keep.sort(); return page((li ? 'Mercati a Firenze' : 'Markets in Florence') + ' \u00b7 ' + SITE, li ? 'I mercati di Firenze, con giorni e orari: alimentari, antiquariato, artigianato e mercatini di Natale.' : 'Florence\u2019s markets with their days and hours: food, antiques, crafts and Christmas markets.'); }
    if (p === 'about') { keep.set('p', 'about'); keep.sort(); return page((li ? 'Chi siamo' : 'About') + ' \u00b7 ' + SITE, SITE_DESC[lang]); }
    const cat = u.get('cat'), catL = cat && CAT_LABEL[cat] ? CAT_LABEL[cat][li] : '';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(u.get('d') || '') && Number.isFinite(Date.parse(u.get('d'))) ? u.get('d') : '';
    const mo = u.get('view') === 'month' && !d && /^\d{4}-\d{2}$/.test(u.get('m') || '') ? u.get('m') : '';
    const what = catL ? (li ? catL + ' a Firenze' : catL + ' in Florence') : (li ? 'Cosa fare a Firenze' : 'What\u2019s on in Florence');
    let when = '';
    if (d) { when = new Date(Date.parse(d)).toLocaleDateString(LOC(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); keep.set('d', d); }
    else if (mo) { when = new Date(Date.parse(mo + '-01')).toLocaleDateString(LOC(lang), { month: 'long', year: 'numeric', timeZone: 'UTC' }); keep.set('view', 'month'); keep.set('m', mo); }
    if (catL) keep.set('cat', cat);
    keep.sort();
    const noindex = !!u.get('q') || !!(id);   // searches, and links to a listing that no longer exists
    if (!when && !catL) return page(SITE + ' \u00b7 ' + TAGLINE[lang], SITE_DESC[lang], { noindex });
    const title = what + (when ? (li ? ', ' : mo ? ' in ' : ' on ') + when : '');
    return page(title + ' \u00b7 ' + SITE, (li ? 'Tutto quello che succede a Firenze' : 'Everything happening in Florence') + (when ? ', ' + when : '') + (li ? ': mercati, eventi, teatro, musica e mostre.' : ': markets, events, theatre, music and exhibitions.'), { noindex });
  }

  function sitemap(reqOrigin) {
    const origin = fixedOrigin || reqOrigin || '', urls = [origin + '/', origin + '/?p=markets', origin + '/?p=about'];
    for (const id of getIndex().keys()) urls.push(origin + '/?e=' + encodeURIComponent(id));
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.map((u) => '<url><loc>' + esc(u) + '</loc></url>').join('\n') + '\n</urlset>\n';
  }
  return { head, sitemap, invalidate };
}

module.exports = { create, esc, jsonLd };
