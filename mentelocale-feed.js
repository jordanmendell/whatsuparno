// mentelocale.it reader, shared by the cities it covers (Venice, Milan, Rome): used by syncAll in florence-feed.js (which passes its helpers in `h`).
// mentelocale has a section per city (/venezia/, /milano/, /roma/); the source's address says which, and CITY_RULES below which towns count.
// robots.txt allows these pages and the site carries no no-scraping notice (checked 2026-12-19 and 2026-12-21).

const hhmm = (h, m) => String(h).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
// ---- mentelocale.it (/venezia/, /milano/eventi/): the next ~4 weeks of events across the province, ~80-120 cards (title, first date, place,
// "(Dolo)" when outside the city). Each event's own page has schema.org Event data (dates, place, town) and a section tag ("Musica",
// "Teatro", "Mostre"…); it is read once and remembered (e.page), so later runs only read the new ones.
// mentelocale gives the province ("Venezia", "Milano") as the town for most venues, so the other towns of the province, and venues there
// that are often named without their town, are spotted in the place and description.
const CITY_RULES = {
  // Venice: the city, which includes the islands and the mainland (Mestre, Marghera). Mestre ones say so in the place line.
  venezia: {
    towns: /^(venezia|venice|mestre|marghera|lido|lido di venezia|murano|burano|torcello|giudecca|pellestrina|malamocco|favaro veneto|zelarino|chirignago|campalto|tessera|venezia[- ]mestre|venezia lido|venezia[- ]marghera)$/i,
    province: /\b(annone veneto|campagna lupia|campolongo|camponogara|caorle|cavallino|treporti|cavarzere|ceggia|chioggia|sottomarina|cinto caomaggiore|cona|concordia sagittaria|dolo|eraclea|fiesso d.artico|fossalta|fossò|gruaro|jesolo|marcon|martellago|meolo|mira|mirano|musile|noale|noventa di piave|pianiga|portogruaro|pramaggiore|quarto d.altino|salzano|san don[aà]|san michele al tagliamento|bibione|san stino|santa maria di sala|scorz[eè]|spinea|stra|teglio veneto|torre di mosto|vigonovo|oriago|gambarare)\b/i,
    provinceVenues: /pascutto|russolo|tullio serafin|metropolitano astra|villa dei leoni|auditorium a\.? ?vivaldi|teatro mirano|teatro italia/i,
    mainland: /mestre|marghera|favaro|zelarino|chirignago|campalto|tessera|bissuola|teatro del parco|toniolo|teatro corso|candiani|\bm9\b/i,   // the mainland, and its theatres
    mainlandName: 'Mestre',
  },
  // Milan: the city. Assago's Unipol Forum and Fiera Milano at Rho are kept (on the metro, and everyone calls them Milan); other towns
  // of the metropolitan area, Monza and Brianza, and the airports are left out.
  milano: {
    towns: /^(milano|milan|assago|rho)$/i,
    province: /\b(sesto san giovanni|milano ?sesto|cinisello|cologno monzese|segrate|pioltello|san donato milanese|san giuliano milanese|rozzano|corsico|buccinasco|trezzano|cesano boscone|lainate|arese|garbagnate|bollate|novate milanese|paderno dugnano|cormano|bresso|legnano|magenta|abbiategrasso|melzo|gorgonzola|vimercate|monza|brianza|malpensa|linate|orio al serio|bergamo|varese|lodi|pavia|vigevano|saronno|cernusco|peschiera borromeo|binasco|parabiago|cassano d.adda|lissone|desio|seregno|novegro|settimo milanese|cusano milanino|senago|limbiate|canegrate|cesate|trezzo)\b/i,
    provinceVenues: /sistina chapiteau|villa litta|villa reale di monza|autodromo/i,
  },
  // Rome: the city, which includes Ostia and the rest of Municipio X by the sea. The other towns of the metropolitan area (the Castelli,
  // Tivoli, Fiumicino, the coast north and south) and the rest of Lazio are left out.
  roma: {
    towns: /^(roma|rome|ostia|lido di ostia|ostia lido|ostia antica|acilia|casal palocco|roma capitale)$/i,
    province: /\b(fiumicino|tivoli|frascati|grottaferrata|marino|albano|ariccia|genzano|nemi|rocca di papa|rocca priora|castel gandolfo|monte porzio|montecompatri|colonna|velletri|lanuvio|ciampino|pomezia|ardea|anzio|nettuno|ladispoli|cerveteri|santa marinella|civitavecchia|bracciano|anguillara|trevignano|guidonia|monterotondo|mentana|fonte nuova|palestrina|zagarolo|valmontone|colleferro|subiaco|artena|segni|formello|campagnano|sacrofano|castelnuovo di porto|morlupo|rignano flaminio|fiano romano|capena|viterbo|latina|rieti|frosinone|sabaudia|terracina|gaeta|sperlonga|fondi|formia|cassino|anagni|fiuggi|alatri|tarquinia|tuscania|bagnoregio|orvieto)\b/i,
    provinceVenues: /castelli romani|villa d.este|villa adriana|villa gregoriana|tuscolo/i,
    home: 'roma',
  },
};
const rulesFor = (url) => CITY_RULES[new URL(url).pathname.split('/')[1]] || CITY_RULES.venezia;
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
  for (const m of String(html).matchAll(/<a class="lab-(?:cc|lead)[^"]*" href="(\/[a-z-]+\/\d{4,}-[^"#?]+\.htm)"([\s\S]*?)<\/a>/g)) {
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
  const s = String(html), tag = h.decode((/class="tagpill"[^>]*>([\s\S]*?)<\/(?:span|a)>/.exec(s) || [])[1] || '').trim();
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
  const origin = new URL(src.url).origin, today = h.today(now), out = [], R = rulesFor(src.url);
  const items = mlListing(await h.fetchText(src.url), origin);
  let fetched = 0;
  for (const it of items) {
    if (/\(([^)]+)\)\s*$/.test(it.place) && !R.towns.test(/\(([^)]+)\)\s*$/.exec(it.place)[1].trim())) continue;   // "(Dolo)": another town, no need to read it
    if (mlSkipped.has(it.url)) continue;
    let p = h.pageKnown.get(it.url);
    if (!p) {
      if (fetched >= (src.maxPages || 60)) continue;   // the rest are read on the next runs
      if (fetched) await sleep(400);
      fetched++;
      try { p = mlDetail(await h.fetchText(it.url), h, it.url); } catch { continue; }
    }
    const placeText = [p.place, p.street, p.mapQ, it.place].join(' ');
    if (p.skip || !p.date || !R.towns.test(p.town || R.home || 'milano') || R.province.test(placeText) || R.provinceVenues.test(placeText)
      || R.province.test((/\b(?:a|di|in)\s+([A-Z][\wàèéìòù'.]+(?:\s+(?:di|d'|al)?\s*[A-Z][\wàèéìòù']+)?)/.exec(p.desc) || [])[1] || '')) { mlSkipped.add(it.url); continue; }
    const category = mlCategory(p.tag, p.title + ' ' + p.desc);
    const long = category === 'exhibition', endDate = p.endDate && p.endDate >= p.date ? p.endDate : p.date;
    // Museums listed as year-long "exhibitions" (our own museum list covers them) and season-long runs are left out.
    if (!category || (!long && dayDiff(p.date, endDate) > 14) || (long && (dayDiff(p.date, endDate) > 300 || /^(museo|muse[io]|visita)/i.test(p.title)))) { mlSkipped.add(it.url); continue; }
    if (endDate < today) continue;
    const mainland = R.mainland && (R.mainland.test(p.town) || R.mainland.test(p.street) || R.mainland.test(p.place));
    const place = (p.place || p.town).replace(/\s+-\s+(venezia|milano|roma)(\s+-\s+[\d\s]+)?$/i, '').replace(/,\s*(venezia|milano|roma)$/i, '').trim();
    const where = [place, p.street && !place.includes(p.street) ? p.street : '', mainland && !new RegExp(R.mainlandName, 'i').test(place) ? R.mainlandName : ''].filter(Boolean).join(', ');
    out.push({ uid: ('ml|' + it.url).slice(0, 200), title: p.title, date: p.date, endDate, from: endDate === p.date ? p.from : '', to: '', where: where.slice(0, 160), url: it.url,
      desc: p.desc, category, ...(long ? { long: true } : {}), ...(p.image ? { image: p.image } : {}), page: p });
  }
  return out;
}


const READERS = { mentelocale: mentelocaleEvents };
module.exports = { READERS, mlListing, mlDetail, mlHour, mlCategory };
