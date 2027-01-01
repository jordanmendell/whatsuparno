// The cities DanteKnows covers. Each has its own listings, data files (named <prefix>-*.json), home address and
// "Today in …" note; everything else (the page, the admin, the emails) is shared and reads the city from here.
// Florence is the original city: it keeps the home address "/" and the data file names it always had.
// `eat` (optional): the city's hand-checked places to eat (the Eat button), in the same shape as the museums file.
// `fresh: true` puts a "New" tag on the city in the picker and the switcher.
// `alias` is the city's Italian address (/venezia), which moves to its home address.
// `listed: false` keeps a city off the city picker, the switcher and the sitemap, and out of search engines, while it is
// being checked; its pages still work at its own address.
const CITIES = [
  { id: 'florence', base: '/', prefix: 'florence', name: { en: 'Florence', it: 'Firenze' }, locality: 'Firenze', region: 'FI', tz: 'Europe/Rome', listed: true,
    defaults: 'florence.default.json', museums: 'florence-museums.json', eat: 'florence-eat.json', sources: 'florence-sources.default.json', areas: true },
  { id: 'rome', base: '/rome', prefix: 'rome', name: { en: 'Rome', it: 'Roma' }, locality: 'Roma', region: 'RM', tz: 'Europe/Rome', listed: true, fresh: true,
    defaults: 'rome.default.json', museums: 'rome-museums.json', sources: 'rome-sources.default.json', areas: false },
  { id: 'venice', base: '/venice', alias: '/venezia', prefix: 'venice', name: { en: 'Venice', it: 'Venezia' }, locality: 'Venezia', region: 'VE', tz: 'Europe/Rome', listed: true, fresh: true,
    defaults: 'venice.default.json', museums: 'venice-museums.json', sources: 'venice-sources.default.json', areas: false },
  { id: 'milan', base: '/milan', alias: '/milano', prefix: 'milan', name: { en: 'Milan', it: 'Milano' }, locality: 'Milano', region: 'MI', tz: 'Europe/Rome', listed: true, fresh: true,
    defaults: 'milan.default.json', museums: 'milan-museums.json', eat: 'milan-eat.json', sources: 'milan-sources.default.json', areas: false },
  // Amsterdam: the first city outside Italy. Europe/Amsterdam keeps the same clock as Europe/Rome all year, so the Rome-time helpers still fit.
  { id: 'amsterdam', base: '/amsterdam', prefix: 'amsterdam', name: { en: 'Amsterdam', it: 'Amsterdam' }, locality: 'Amsterdam', region: 'NH', country: 'NL', tz: 'Europe/Amsterdam', listed: false, fresh: true,
    defaults: 'amsterdam.default.json', museums: 'amsterdam-museums.json', sources: 'amsterdam-sources.default.json', areas: false },
];
const byId = new Map(CITIES.map((c) => [c.id, c]));
const city = (id) => byId.get(String(id || '').toLowerCase()) || CITIES[0];
// "/" for Florence, "/rome" for Rome: where a city's page lives, and the start of every link to one of its listings.
const home = (c) => (c.base === '/' ? '/' : c.base);
// A link to a listing or view in that city: q is the query string without "?" ("e=slug&lang=it").
const link = (c, q) => (c.base === '/' ? '/' : c.base) + (q ? '?' + q : '');
module.exports = { CITIES, city, home, link };
