// Bar ordering server. No dependencies: needs only Node 18+.
// Run:  BAR_PIN=1234 node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '3000', 10);
const PIN = process.env.BAR_PIN || '';
const OWNER_PIN = process.env.OWNER_PIN || '';     // empty = Costs tab stays locked for everyone              // empty = bartender screen is open
// Customer pages and ordering only work for people who opened the link from the QR code in the bar:
// https://your-site/?k=<VENUE_KEY>. Event pages (/e/<id>) stay public. Empty VENUE_KEY = no restriction.
const VENUE_KEY = String(process.env.VENUE_KEY || '').trim();
const keyHash = (v) => crypto.createHash('sha256').update(String(v)).digest();
const venueOk = (req, url) => {
  if (!VENUE_KEY) return true;
  const given = req.headers['x-venue-key'] || (url && url.searchParams.get('k')) || '';
  return crypto.timingSafeEqual(keyHash(given), keyHash(VENUE_KEY));
};
const CUSTOMER_ONLY_API = new Set(['/api/table', '/api/cheers', '/api/pay/start']);   // the page, menu, popular, tally and ordering info are public (browse-only without the key)   // /api/pay/confirm checks the key itself: event pages are public
const CURRENCY = process.env.CURRENCY || 'EUR'; // ISO code (EUR) or a symbol
const cleanName = (v) => String(v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 30);
const BARTENDER_NAME = cleanName(process.env.BARTENDER_NAME === undefined ? 'Hannah' : process.env.BARTENDER_NAME); // makes the drinks (light-hearted touches)
const RUNNER_NAME = cleanName(process.env.RUNNER_NAME === undefined ? 'Edo' : process.env.RUNNER_NAME);          // brings them to the customer

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const MENU_FILE = path.join(DATA_DIR, 'menu.json');
const PROFILES_FILE = path.join(DATA_DIR, 'profiles.json');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const COSTS_FILE = path.join(DATA_DIR, 'costs.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

fs.mkdirSync(DATA_DIR, { recursive: true });
const storage = require('./storage').create(process.env, DATA_DIR);

// ---------- persistence ----------
const DEFAULT_MENU_FILE = path.join(__dirname, 'menu.default.json');
const RECIPES = readJsonSafe(path.join(__dirname, 'recipes.json'));   // default bar specs by menu item id; an item's own `recipe` overrides
function readJsonSafe(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } }
const withRecipe = (i) => { const r = i.recipe || RECIPES[i.id]; return r ? { ...i, recipe: r } : i; };
// New-order sounds a menu item can use (files in public/sounds). To add one: drop the MP3 there and add a line here.
// `cut`: a new one stops the same sound if it is still playing (for long sounds).
const SOUNDS = [
  { id: 'chime', label: 'New order chime', file: 'neworder.mp3' },
  { id: 'small-bell', label: 'Small bell (quiet)', file: 'small-bell.mp3' },
  { id: 'gong', label: 'Gong', file: 'gong.mp3' },
  { id: 'homewrecker', label: 'Homewrecker', file: 'homewrecker.mp3', cut: true },
  { id: 'dexter-meme', label: "Dexter meme", file: 'dexter-meme.mp3' },
  { id: 'patrick-jane', label: "Patrick Jane edit", file: 'patrick-jane.mp3' },
  { id: 'john-cena', label: "Hello, it's John Cena", file: 'john-cena.mp3' },
  { id: 'metal-pipe', label: "Metal pipe clang", file: 'metal-pipe.mp3' },
  { id: 'spongebob-fail', label: "SpongeBob fail", file: 'spongebob-fail.mp3' },
  { id: 'rizz', label: "Rizz", file: 'rizz.mp3' },
  { id: 'sixty-seven', label: "67", file: 'sixty-seven.mp3' },
  { id: 'vine-boom', label: "Vine boom", file: 'vine-boom.mp3' },
  { id: 'bomboclat', label: "Bomboclat (phonk)", file: 'bomboclat.mp3' },
  { id: 'wrong-buzzer', label: "Wrong answer buzzer", file: 'wrong-buzzer.mp3' },
  { id: 'stardust', label: "Stardust – Music Sounds Better With You", file: 'stardust.mp3' },
  { id: 'slip-fart', label: "Slip fart", file: 'slip-fart.mp3' },
  { id: 'drip-goku', label: "Drip (Goku)", file: 'drip-goku.mp3' },
  { id: 'credits-meme', label: "Credits meme", file: 'credits-meme.mp3' },
  { id: 'piuw', label: "Piuw", file: 'piuw.mp3' },
  { id: 'michael-jackson', label: "Michael Jackson hee-hee", file: 'michael-jackson.mp3' },
  { id: 'mlg-airhorn', label: "MLG airhorn", file: 'mlg-airhorn.mp3' },
  { id: 'fart-funk', label: "Fart funk", file: 'fart-funk.mp3' },
  { id: 'explosion', label: "Explosion", file: 'explosion.mp3' },
  { id: 'du-bist-gut-genug', label: "Du bist gut genug", file: 'du-bist-gut-genug.mp3' },
  { id: 'rapapa-pew', label: "Rapapa pew", file: 'rapapa-pew.mp3' },
  { id: 'indian-christmas', label: "Indian Christmas music", file: 'indian-christmas.mp3' },
  { id: 'bad-to-the-bone', label: "Bad to the bone", file: 'bad-to-the-bone.mp3' },
  { id: 'happy-happy-happy', label: "Happy happy happy song", file: 'happy-happy-happy.mp3' },
  { id: 'omg-bruh', label: "OMG bruh, oh hell nah", file: 'omg-bruh.mp3' },
  { id: 'elevator-music', label: "Elevator music", file: 'elevator-music.mp3' },
  { id: 'napoleon', label: "Napoleon song", file: 'napoleon.mp3' },
  { id: 'hello-darkness', label: "Hello darkness, my old friend", file: 'hello-darkness.mp3' },
  { id: 'hello-darkness-pipe', label: "Hello darkness worst day", file: 'hello-darkness-pipe.mp3' },
  { id: 'eyuptaner-fart', label: "Eyuptaner fart", file: 'eyuptaner-fart.mp3' },
  { id: 'champagne-toast', label: "Champagne toast clink", file: 'champagne-toast.mp3' },
  { id: 'clink-fart', label: "Clink fart", file: 'clink-fart.mp3' },
  { id: 'rick-roll', label: "Rick roll", file: 'rick-roll.mp3' },
  { id: 'funniest-sound', label: "Funniest sound effect", file: 'funniest-sound.mp3' },
  { id: 'john-cena-intro', label: "And his name is John Cena", file: 'john-cena-intro.mp3' },
  { id: 'tiki-tiki', label: "Tiki tiki", file: 'tiki-tiki.mp3' },
  { id: 'applause', label: "Applause", file: 'applause.mp3' },
  { id: 'classical-music', label: "Classical music", file: 'classical-music.mp3' },
  { id: 'tecnologia', label: "Tecnologia", file: 'tecnologia.mp3' },
  { id: 'emotional-damage', label: "Emotional damage", file: 'emotional-damage.mp3' },
  { id: 'bagpipe-victory', label: "Bagpipe victory", file: 'bagpipe-victory.mp3' },
  { id: 'pirates', label: "Pirates of the Caribbean theme", file: 'pirates.mp3' },
  { id: 'wo-men-jin', label: "Wo men jin (Chinese song)", file: 'wo-men-jin.mp3' },
];
// An item with no sound of its own keeps the old behaviour: the Homewrecker has its own, snacks get the gong, everything else the chime.
const defaultSoundOf = (i) => i.id === 'special-homewrecker' ? 'homewrecker' : /^snacks?$/i.test(String((i.category && (i.category.en || i.category.it)) || i.category || '')) ? 'gong' : 'chime';
const soundOf = (i) => SOUNDS.some((x) => x.id === i.sound) ? i.sound : defaultSoundOf(i);

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file); // atomic, so a crash never leaves half a file
  storage.queue(path.basename(file), fs.readFileSync(file, 'utf8')); // no-op unless Spaces is configured
}

let menu = readJson(MENU_FILE, null);
if (!menu) { menu = readJson(DEFAULT_MENU_FILE, []); writeJson(MENU_FILE, menu); }
let state = readJson(STATE_FILE, { nextId: 1, orders: [], closedTabs: [] });
if (!state.payChecks || typeof state.payChecks !== 'object') state.payChecks = {};
if (!Array.isArray(state.payAlerts)) state.payAlerts = [];
if (!Array.isArray(state.owedTabs)) state.owedTabs = [];   // tabs closed as card at the bar but never paid: dormant until the person comes back
if (!state.voyage || typeof state.voyage !== 'object') state.voyage = { km: 0, orders: {}, startedAt: Date.now() };   // the long game: every served drink or snack sails the ship further
if (state.voyage.route !== 'sd-flo') { state.voyage.route = 'sd-flo'; state.voyage.startedAt = Date.now(); }   // Vinny's trip from San Diego starts the day this version goes live; km sailed so far carry over
if (!state.voyage.headStart) { state.voyage.headStart = 1500; state.voyage.km = (state.voyage.km || 0) + 1500; state.voyage.startedAt = Date.now() - 6 * 86400e3; }   // one-time demo head start: Vinny begins a little past Cabo, six days out of San Diego (real orders add to it)
delete state.game;   // the retired Port vs Starboard game
if (!state.paint || typeof state.paint !== 'object') state.paint = { on: false, image: '', drinks: 0 };
if (!Array.isArray(state.paintings)) state.paintings = [];   // the gallery: one finished painting per night and mode, saved from the big screen
if (!state.paint.standardDefault) { state.paint.standardDefault = true; state.paint.on = true; state.paint.collective = true; }   // Standard night is Collective color and it is always on; Paint night (photo) is the other choice, and Standard night is what it goes back to
if (!Array.isArray(state.palDiary)) state.palDiary = [];   // Pal's diary: the things that happened to him tonight (shown on /pal)   // Paint night mode: the wall shows the reference photo
if (!state.crew || typeof state.crew !== 'object') state.crew = { on: false };   // tonight's crew requests (bingo-style), see roomOrder
if (!state.voyage.days) { state.voyage.days = {}; for (const t of state.timings || []) { const k = (state.voyage.orders || {})[t.id]; if (k && t.day) state.voyage.days[t.day] = (state.voyage.days[t.day] || 0) + k; } }   // km sailed per calendar day, for the arrival estimates
if (!Array.isArray(state.timings)) state.timings = [];   // how long each served order took: [{ id, at, day, kind, bar, wait, make, total }] (ms), kept 120 days
if (!state.sumupAcks || typeof state.sumupAcks !== 'object') state.sumupAcks = {};   // reader payments the bar has acknowledged (code -> time)
// Ordering hours (bar time). Defaults: Wed-Sat, 18:00 until 01:00 the next morning; closed Sun, Mon, Tue.
// Override with ORDER_DAYS="3,4,5,6" (0=Sun..6=Sat), ORDER_FROM="18:00", ORDER_TO="01:00", BAR_TZ="Europe/Rome".
// ORDER_DAYS="" or ORDER_FROM="" turns the schedule off (always open unless closed by hand).
// lastSeen is kept exact in memory on every visit; the file is only rewritten at most every 10 minutes per member (any other save writes the latest value too).
const seenSaved = new Map();
function touchSeen(p) {
  const now = Date.now();
  p.lastSeen = now;
  if (now - (seenSaved.get(p.id) || 0) > 10 * 60 * 1000) { seenSaved.set(p.id, now); saveProfiles(); }
}
const BAR_TZ = process.env.BAR_TZ || 'Europe/Rome';
const hm = (s, d) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s == null ? d : s).trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const ORDER_DAYS = (process.env.ORDER_DAYS == null ? '3,4,5,6' : process.env.ORDER_DAYS).split(',').map((x) => x.trim()).filter((x) => x !== '').map(Number).filter((n) => n >= 0 && n <= 6);
const ORDER_FROM = hm(process.env.ORDER_FROM, '18:00'), ORDER_TO = hm(process.env.ORDER_TO, '01:00');
const scheduleOn = () => ORDER_DAYS.length > 0 && ORDER_FROM !== null && ORDER_TO !== null;
function barNow() {
  const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: BAR_TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date())) p[x.type] = x.value;
  return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), min: Number(p.hour) * 60 + Number(p.minute) };
}
function inSchedule() {
  if (!scheduleOn()) return true;
  const { day, min } = barNow();
  const end = ORDER_TO > ORDER_FROM ? ORDER_TO : ORDER_TO + 1440;           // a window can run past midnight
  if (ORDER_DAYS.includes(day) && min >= ORDER_FROM && min < end) return true;
  if (end > 1440 && ORDER_DAYS.includes((day + 6) % 7) && min < end - 1440) return true;   // the tail of yesterday's window
  return false;
}
const orderingMode = () => (state.ordering && ['open', 'closed'].includes(state.ordering.mode) ? state.ordering.mode : 'auto');
const orderingOpen = () => { const m = orderingMode(); return m === 'open' ? true : m === 'closed' ? false : inSchedule(); };
const MAX_PER_ITEM = Math.max(1, Number(process.env.MAX_PER_ITEM) || 8), MAX_PER_ORDER = Math.max(1, Number(process.env.MAX_PER_ORDER) || 12);   // limits per single order
const orderingInfo = () => ({ emailOn: emailOn(), maxItem: MAX_PER_ITEM, maxOrder: MAX_PER_ORDER, open: orderingOpen(), mode: orderingMode(), scheduled: inSchedule(), schedule: scheduleOn() ? { days: ORDER_DAYS, from: ORDER_FROM, to: ORDER_TO } : null });
const funOn = () => !(state.fun && state.fun.on === false);   // "Fun mode" switch (bartender screen); on by default
const funInfo = () => ({ on: funOn(), name: BARTENDER_NAME, runner: RUNNER_NAME });
// ----- cheers: a customer taps "Cheers!", the bar can cheer back (kept in memory, only the daily count is saved) -----
const cheers = [];                    // { id, table, at, back, from, backAt }
const cheerLast = new Map();          // name key -> last cheers time (30 s limit per customer)
const cheerIp = new Map();            // ip -> recent times (light brake on spam)
const CHEER_GAP = 30 * 1000;
function pruneCheers() { const cut = Date.now() - 10 * 60 * 1000; while (cheers.length && cheers[0].at < cut) cheers.shift(); }
function cheersToday() { const d = dayKey(Date.now()); return state.cheersCount && state.cheersCount.day === d ? state.cheersCount.n : 0; }
const save = () => { writeJson(MENU_FILE, menu); writeJson(STATE_FILE, state); };

// ---------- event registrations (RSVPs): data/rsvps.json, keyed by event id + date ----------
const RSVP_FILE = path.join(DATA_DIR, 'rsvps.json');
let rsvps = readJson(RSVP_FILE, {});
if (!rsvps || typeof rsvps !== 'object' || Array.isArray(rsvps)) rsvps = {};
const saveRsvps = () => writeJson(RSVP_FILE, rsvps);
const rsvpKey = (id, date) => id + '|' + date;
// "Interested" sign-ups for events that have no date yet: data/interest.json, { eventId: [{ email, name, lang, at }] }
const INTEREST_FILE = path.join(DATA_DIR, 'interest.json');
let interest = readJson(INTEREST_FILE, {});
if (!interest || typeof interest !== 'object' || Array.isArray(interest)) interest = {};
const saveInterest = () => writeJson(INTEREST_FILE, interest);
// Series mailing lists ("Beers & Brains"): data/mailing.json, { seriesId: [{ email, name, lang, at, token }] }
// Photo gallery ("Pictures from Surf"): data/photos.json, [{ id, file, thumb, caption, w, h, at }], newest first
const PHOTOS_FILE = path.join(DATA_DIR, 'photos.json');
let photos = readJson(PHOTOS_FILE, []);
if (!Array.isArray(photos)) photos = [];
const savePhotos = () => writeJson(PHOTOS_FILE, photos);
const photoView = (p) => ({ id: p.id, file: '/uploads/' + p.file, thumb: '/uploads/' + (p.thumb || p.file), caption: p.caption || '', w: p.w || 0, h: p.h || 0, at: p.at || 0 });
const dropUpload = (name) => { if (!name) return; try { fs.unlinkSync(path.join(UPLOAD_DIR, name)); } catch {} storage.deleteFile('uploads/' + name).catch(() => {}); };
const MAILING_FILE = path.join(DATA_DIR, 'mailing.json');

// "Who's going tonight": guests say yes and roughly when. One list per opening night, kept only until that night is over.
// Anonymous tap counters: which buttons guests press, counted per bar night. No names, no profile ids, no addresses are kept.
const TRACK_FILE = path.join(DATA_DIR, 'track.json');
const TRACK_EVENTS = ['reorder_seen', 'reorder_tap', 'pop_add', 'profile_open', 'tab_open', 'pay_tap', 'feed_open', 'florence_link', 'going_link', 'games_open', 'spot_play', 'event_open', 'lang_en', 'lang_it', 'nav_menu', 'nav_order', 'nav_going', 'nav_events', 'nav_photos', 'nav_bb', 'nav_gallery', 'nav_florence', 'nav_press', 'nav_find'];
let track = readJson(TRACK_FILE, { days: {} });
if (!track || typeof track.days !== 'object') track = { days: {} };
let trackT = null;
const saveTrackSoon = () => { if (trackT) return; trackT = setTimeout(() => { trackT = null; writeJson(TRACK_FILE, track); }, 10000); };
const trackHits = new Map();
const trackNight = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms - 6 * 3600e3));
const usageIn = (date) => {   // that night's taps, and the seven nights up to it
  const day = track.days[date] || {}, week = {}, end = new Date(date + 'T12:00:00Z').getTime();
  for (let i = 0; i < 7; i++) { const d = track.days[new Date(end - i * 86400e3).toISOString().slice(0, 10)]; if (d) for (const [k, n] of Object.entries(d)) week[k] = (week[k] || 0) + n; }
  return { day, week };
};
const GOING_FILE = path.join(DATA_DIR, 'going.json');
const GOING_SLOTS = ['19', '20', '21', '22', '23', '?'];   // around 7, 8, 9, 10, 11 or later, not sure yet
const GOING_MIN_SHOWN = 1;                           // the public list shows from the first person (raise this to hide names until a few have joined)
let going = readJson(GOING_FILE, { entries: [] });
if (!going || !Array.isArray(going.entries)) going = { entries: [] };
const saveGoing = () => writeJson(GOING_FILE, going);
function barDate(ms) { return new Intl.DateTimeFormat('en-CA', { timeZone: BAR_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
// The night in play: until 6am it is still last night. When the bar is shut that day, it is the next opening night.
function goingNight() {
  let ms = Date.now() - 6 * 3600e3;
  for (let i = 0; i < 8; i++, ms += 86400e3) {
    const d = barDate(ms), wd = new Date(d + 'T12:00:00Z').getUTCDay();
    if (!scheduleOn() || ORDER_DAYS.includes(wd)) return { night: d, tonight: i === 0 };
  }
  return { night: barDate(Date.now() - 6 * 3600e3), tonight: true };
}
function goingEntries() {
  const { night } = goingNight();
  const keep = going.entries.filter((e) => e.night >= night);
  if (keep.length !== going.entries.length) { going.entries = keep; saveGoing(); }
  return keep.filter((e) => e.night === night);
}
function goingSummary() {
  const g = goingNight(), list = goingEntries();
  const slots = GOING_SLOTS.map((k) => ({ slot: k, n: list.filter((e) => e.slot === k).length, anon: list.filter((e) => e.slot === k && e.anon).length }));
  return { night: g.night, tonight: g.tonight, total: list.length, anon: list.filter((e) => e.anon).length, slots };
}

let mailing = readJson(MAILING_FILE, {});
if (!mailing || typeof mailing !== 'object' || Array.isArray(mailing)) mailing = {};
const saveMailing = () => writeJson(MAILING_FILE, mailing);
const headcount = (list) => (list || []).reduce((n, r) => n + 1 + (r.guests || 0), 0);
const slugify = (v) => String(v).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'event';

// Light brake on sign-up spam: 10 attempts per 10 minutes per device.
const rsvpAttempts = new Map();
const payMakes = new Map();   // ip -> recent pay-first checkouts started without the QR key
const owedPays = new Map();   // ip -> recent unpaid-tab checkouts
function payMakeLimited(req) {
  const ip = clientIp(req), now = Date.now(), recent = (owedPays.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 6) return true;
  recent.push(now); owedPays.set(ip, recent); return false;
}
const profileMakes = new Map();   // ip -> recent profile creations (profiles can be made without the QR key, so a light brake)
function profileMakeLimited(ip) {
  const now = Date.now(), recent = (profileMakes.get(ip) || []).filter((t) => now - t < 3600 * 1000);
  recent.push(now); profileMakes.set(ip, recent);
  return recent.length > 10;
}
function rsvpRateLimited(ip) {
  const now = Date.now();
  const recent = (rsvpAttempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  recent.push(now);
  rsvpAttempts.set(ip, recent);
  return recent.length > 10;
}

// ---------- Luma sync (read-only): pulls approved guests of linked Luma events ----------
// The API key is read from the LUMA_API_KEY environment variable only. It is never written to a file.
const LUMA_KEY = process.env.LUMA_API_KEY || '';
const LUMA_BASE = (process.env.LUMA_API_BASE || 'https://public-api.luma.com').replace(/\/+$/, '');
const LUMA_FILE = path.join(DATA_DIR, 'luma.json');
let lumaCache = readJson(LUMA_FILE, {});
if (!lumaCache || typeof lumaCache !== 'object' || Array.isArray(lumaCache)) lumaCache = {};
const lumaUrlOk = (u) => typeof u === 'string' && /^https:\/\/(www\.)?(luma\.com|lu\.ma)\/[A-Za-z0-9._\/-]+$/.test(u.trim());
async function lumaGet(p, params) {
  const url = new URL(LUMA_BASE + p);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
  const r = await fetch(url, { headers: { 'x-luma-api-key': LUMA_KEY }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'Luma rejected the API key (' + r.status + ')' : 'Luma error ' + r.status);
  return r.json();
}
async function lumaSyncOne(link) {
  const c = (lumaCache[link] ||= {});
  try {
    if (!LUMA_KEY) throw new Error('LUMA_API_KEY is not set on the server');
    if (!c.eventId) {
      const j = await lumaGet('/v1/entities/lookup', { slug: link });
      const id = j && j.entity && j.entity.type === 'event' && j.entity.event && j.entity.event.id;
      if (!id) throw new Error('Luma event not found for this link (is the key for the same calendar?)');
      c.eventId = id;
    }
    const guests = [];
    let cursor;
    for (let page = 0; page < 40; page++) {
      const j = await lumaGet('/v1/events/guests/list', { event_id: c.eventId, approval_status: 'approved', pagination_limit: '100', pagination_cursor: cursor });
      for (const g of (j.entries || [])) {
        const email = String(g.user_email || '').trim().toLowerCase();
        if (!email) continue;
        guests.push({ name: String(g.user_name || [g.user_first_name, g.user_last_name].filter(Boolean).join(' ') || email).slice(0, 80), email, tickets: Math.max(1, Array.isArray(g.event_tickets) ? g.event_tickets.length : 1), registeredAt: g.registered_at || null });
      }
      if (!j.has_more || !j.next_cursor) break;
      cursor = j.next_cursor;
    }
    const changed = JSON.stringify(c.guests) !== JSON.stringify(guests);
    c.guests = guests; c.at = Date.now(); c.error = '';
    return changed;
  } catch (e) {
    c.error = String(e.message || e).slice(0, 200); c.at = c.at || 0; c.failedAt = Date.now();
    return false;
  }
}
let lumaBusy = false;
async function lumaSyncAll() {
  if (lumaBusy) return;
  lumaBusy = true;
  try {
    const links = [...new Set(upcomingEvents().map((e) => e.lumaUrl).filter(Boolean))];
    let changed = false;
    for (const l of links) if (await lumaSyncOne(l)) changed = true;
    for (const k of Object.keys(lumaCache)) if (!links.includes(k)) delete lumaCache[k];
    writeJson(LUMA_FILE, lumaCache);
    if (changed) broadcast();
  } finally { lumaBusy = false; }
}
// Luma guests not already registered here (same email counts once, on this site).
function lumaGuestsFor(ev, localList) {
  const c = ev.lumaUrl && lumaCache[ev.lumaUrl];
  if (!c || !Array.isArray(c.guests)) return [];
  const have = new Set((localList || []).map((r) => r.email));
  return c.guests.filter((g) => !have.has(g.email));
}
const totalCount = (ev, localList) => headcount(localList) + lumaGuestsFor(ev, localList).reduce((n, g) => n + g.tickets, 0);

// ---------- events (edit data/events.json; changes show up without a restart) ----------
const HOST_NAME = (process.env.HOST_NAME || 'Jordan').trim().slice(0, 40) || 'Jordan';
const EVENTS_FILE = path.join(DATA_DIR, 'events.json');
const DEFAULT_EVENTS = [
  {
    id: 'paint-night',
    title: 'Paint Night',
    description: "Welcome to a new series of painting classes at Surf Ventura Speakeasy, hosted by fine artist Tatiana (www.popovatatiana.com).\n\nThese classes are designed as a relaxed and creative space to explore painting in different styles and subjects each week, while enjoying good wine.\n\nThe series is beginner friendly and open to anyone interested in painting, whether you have experience or are trying it for the first time.\n\nThis week's class will feature painting ocean waves in acrylic on canvas.\n\nClasses begin every Thursday at 7:30pm and last approximately 2–3 hours.\n\nAll supplies are provided and you get to keep your masterpiece.",
    weekday: 'thursday', time: '19:30', maxAttendees: 20,
    link: 'https://www.popovatatiana.com', linkLabel: { en: 'About the artist', it: "Sull'artista" },
  },
  {
    id: 'da-vinci-lost-mural',
    title: "Leonardo da Vinci's Lost Mural?",
    description: 'One of the most important cultural mysteries of all time. Join National Geographic Explorer Dave Yoder and Historian Stefano Corazzini as they present details on the historic 2011 search for the lost da Vinci painting presumed to be behind the Vasari in the Great Hall in Palazzo Vecchio.',
    date: '2026-12-04', time: '19:00',
  },
  {
    id: 'consciousness-discussion',
    title: 'some science and some philosophy of consciousness',
    description: 'This interactive discussion on consciousness will explore topics such as why subjective experience exists, thought experiments such p-zombies and the observer problem, and theories ranging from functionalism and panpsychism to AI consciousness. No prior background is needed, just curiosity.',
    date: '2026-12-09', time: '19:00',
  },
];
if (!fs.existsSync(EVENTS_FILE)) writeJson(EVENTS_FILE, DEFAULT_EVENTS);

// Florence markets and events for the /florence page. Edit data/florence.json (or the default in florence.default.json); changes show up without a restart.
const FLORENCE_FILE = path.join(DATA_DIR, 'florence.json');
if (!fs.existsSync(FLORENCE_FILE)) writeJson(FLORENCE_FILE, readJson(path.join(__dirname, 'florence.default.json'), []));
const FLORENCE_FEED_FILE = path.join(DATA_DIR, 'florence-feed.json'), FLORENCE_SOURCES_FILE = path.join(DATA_DIR, 'florence-sources.json');
if (!fs.existsSync(FLORENCE_SOURCES_FILE)) writeJson(FLORENCE_SOURCES_FILE, readJson(path.join(__dirname, 'florence-sources.default.json'), []));
{ // a source added to the defaults in a later release is offered to the saved list once; if the bar removes it, it stays removed
  const seenFile = path.join(DATA_DIR, 'florence-sources-seen.json'), defs = readJson(path.join(__dirname, 'florence-sources.default.json'), []);
  const saved = readJson(FLORENCE_SOURCES_FILE, []), seen = new Set(readJson(seenFile, saved.map((x) => x.url)));
  const add = defs.filter((d) => d && d.url && !seen.has(d.url) && !saved.some((x) => x.url === d.url));
  if (add.length) writeJson(FLORENCE_SOURCES_FILE, saved.concat(add));
  writeJson(seenFile, [...new Set([...seen, ...defs.map((d) => d.url)])]);
}
const florenceFeed = require('./florence-feed');
let florenceSyncing = false;
async function florenceSync() {   // keeps the last good list when a source is down: a failed run never empties the page
  if (florenceSyncing) return; florenceSyncing = true;
  try {
    const prev = readJson(FLORENCE_FEED_FILE, { events: [] });
    const next = await florenceFeed.syncAll(readJson(FLORENCE_SOURCES_FILE, []));
    const anyOk = next.sources.some((x) => x.ok);
    writeJson(FLORENCE_FEED_FILE, anyOk ? next : { ...prev, sources: next.sources, checked: next.updated });
  } catch (e) { console.warn('Florence sync failed:', e && e.message); } finally { florenceSyncing = false; }
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function nextOccurrence(ev, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const wd = typeof ev.weekday === 'string' ? WEEKDAYS.indexOf(ev.weekday.trim().toLowerCase()) : ev.weekday;
  if (Number.isInteger(wd) && wd >= 0 && wd <= 6) {
    return new Date(today.getFullYear(), today.getMonth(), today.getDate() + ((wd - today.getDay() + 7) % 7));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(ev.date || '')) {
    const [y, m, d] = ev.date.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt >= today ? dt : null; // one-off events disappear after their day
  }
  return null;
}
// Text fields may be a plain string or { "en": "...", "it": "..." }.
function bilingual(v, max) {
  if (typeof v === 'string') return v.trim().slice(0, max);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of ['en', 'it']) if (typeof v[k] === 'string' && v[k].trim()) out[k] = v[k].trim().slice(0, max);
    return Object.keys(out).length ? out : '';
  }
  return '';
}
// Start time of an event in the bar's own timezone, as epoch ms (null when the event has no time).
function zonedStartMs(dateStr, timeStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{1,2}:\d{2}$/.test(timeStr || '')) return null;
  const [y, m, d] = dateStr.split('-').map(Number), [h, mi] = timeStr.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off = (ms) => { const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: BAR_TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms))) p[x.type] = x.value; return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms; };
  let t = guess - off(guess);
  t = guess - off(t);
  return t;
}
// Weekly events also list the following week (same id, a later date), so people can sign up while this week's is still on.
// The Luma guest list belongs to the first one only. Everything that looks an event up by its date uses this list.
function eventsAhead() {
  const out = [];
  for (const e of upcomingEvents()) {
    out.push(e);
    if (!e.recurring) continue;
    const nd = addDays(e.nextDate, 7);
    out.push({ ...e, nextDate: nd, later: true, lumaUrl: '', startsAt: zonedStartMs(nd, e.time) });
  }
  return out;
}
function upcomingEvents() {
  const list = readJson(EVENTS_FILE, []);
  if (!Array.isArray(list)) return [];
  const out = [], usedIds = new Set();
  for (const ev of list.slice(0, 30)) {
    const title = ev && bilingual(ev.title, 80);
    if (!title) continue;
    const next = nextOccurrence(ev);
    if (!next) continue;
    const link = typeof ev.link === 'string' && /^https?:\/\//i.test(ev.link.trim()) ? ev.link.trim() : '';
    const base = slugify(ev.id || (typeof title === 'string' ? title : (title.en || title.it)));
    let id = base, n = 2;
    while (usedIds.has(id)) id = base + '-' + n++;
    usedIds.add(id);
    const max = Math.floor(Number(ev.maxAttendees));
    out.push({
      id,
      short: cleanShort(ev.short),
      title,
      description: bilingual(ev.description, 1000),
      time: /^\d{1,2}:\d{2}$/.test(ev.time || '') ? ev.time : '',
      recurring: ev.weekday !== undefined && ev.weekday !== '',
      nextDate: dayKey(next.getTime()),
      startsAt: zonedStartMs(dayKey(next.getTime()), /^\d{1,2}:\d{2}$/.test(ev.time || '') ? ev.time : ''),
      link,
      linkLabel: bilingual(ev.linkLabel, 30),
      rsvp: ev.rsvp !== false,
      series: SERIES_IDS.includes(ev.series) ? ev.series : '',
      image: typeof ev.image === 'string' && IMAGE_NAME.test(ev.image) ? ev.image : '',
      theme: normTheme(ev.theme),
      accent: typeof ev.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(ev.accent) ? ev.accent.toLowerCase() : '',
      fx: FX_IDS.includes(ev.fx) ? ev.fx : '',
      fxFull: FX_IDS.includes(ev.fx) && ev.fxFull === true,
      host: typeof ev.host === 'string' && ev.host.trim() ? ev.host.trim().slice(0, 40) : HOST_NAME,
      showGuests: ev.showGuests !== false,
      location: typeof ev.location === 'string' ? ev.location.trim().slice(0, 120) : '',
      lumaUrl: lumaUrlOk(ev.lumaUrl) ? ev.lumaUrl.trim() : '',
      max: max > 0 ? max : 0,
      price: Math.max(0, Math.min(50000, Math.round(Number(ev.price)) || 0)),   // cents per person; 0 = free
    });
  }
  return out.sort((a, b) => a.nextDate.localeCompare(b.nextDate));
}
// Events that are going ahead on a date still to be announced (stored with tbd: true). No dates, no registration: people leave their email to say they are interested.
function tbdEvents() {
  const list = readJson(EVENTS_FILE, []);
  if (!Array.isArray(list)) return [];
  const out = [], used = new Set();
  for (const ev of list.slice(0, 30)) {
    if (!ev || ev.tbd !== true) continue;
    const title = bilingual(ev.title, 80); if (!title) continue;
    let id = slugify(ev.id || (typeof title === 'string' ? title : (title.en || title.it))), base = id, n = 2;
    while (used.has(id)) id = base + '-' + n++;
    used.add(id);
    out.push({
      id, tbd: true, series: SERIES_IDS.includes(ev.series) ? ev.series : '', short: cleanShort(ev.short), title, description: bilingual(ev.description, 1000), note: bilingual(ev.tbdNote, 40),
      time: '', nextDate: '', recurring: false, rsvp: false, link: '', linkLabel: '', luma: false,
      image: typeof ev.image === 'string' && IMAGE_NAME.test(ev.image) ? ev.image : '',
      theme: normTheme(ev.theme), accent: typeof ev.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(ev.accent) ? ev.accent.toLowerCase() : '',
      fx: FX_IDS.includes(ev.fx) ? ev.fx : '', fxFull: FX_IDS.includes(ev.fx) && ev.fxFull === true,
      host: typeof ev.host === 'string' && ev.host.trim() ? ev.host.trim().slice(0, 40) : HOST_NAME,
      location: typeof ev.location === 'string' ? ev.location.trim().slice(0, 120) : '',
      max: 0, price: 0, count: (interest[id] || []).length,
    });
  }
  return out;
}

// ---------- helpers ----------
const sub = (items) => items.reduce((s, i) => s + i.price * i.qty, 0);
// Tabs are keyed by the customer's name (kept as first typed; matching ignores case and accents' composition).
const nameKey = (v) => String(v).normalize('NFC').toLowerCase();
// Keeps rude or hateful words out of names (profiles, tabs, event sign-ups). English + Italian, tolerant of
// accents, spacing, repeated letters and number/symbol swaps (f*ck, sh1t, cazzzo). Long words match anywhere,
// short ones only as a whole word, so real names (Dickens, Cockburn, Negroni) are not caught.
const BAD_SUB = ['fuck', 'shit', 'bitch', 'nigger', 'nigga', 'faggot', 'whore', 'slut', 'wank', 'twat', 'bollock', 'cocksuck', 'motherfuck', 'retard', 'cazzo', 'merda', 'puttana', 'troia', 'stronz', 'vaffanc', 'minchia', 'pompin', 'bastard', 'coglion', 'fregna', 'zoccola', 'frocio', 'ricchion', 'sborra', 'mignotta', 'figlio di puttana', 'hitler', 'heil'];
const BAD_WORD = ['cunt', 'cunts', 'fck', 'fuk', 'fuq', 'sht', 'ass', 'arse', 'cock', 'dick', 'prick', 'piss', 'tit', 'tits', 'boobs', 'cum', 'anal', 'anus', 'penis', 'vagina', 'porn', 'sex', 'rape', 'nazi', 'negro', 'fag', 'dyke', 'spic', 'kike', 'paki', 'culo', 'figa', 'fica', 'checca', 'negra', 'bocchino', 'scopare', 'puttane', 'idiota', 'cretino', 'deficiente'];
const squash = (x) => x.replace(/(.)\1+/g, '$1');
const leet = (x) => x.replace(/[@4]/g, 'a').replace(/[3]/g, 'e').replace(/[10!|]/g, (c) => (c === '0' ? 'o' : 'i')).replace(/[$5]/g, 's').replace(/7/g, 't').replace(/[*#+_.\-]/g, '');
const normBad = (x) => squash(leet(String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')).replace(/[^a-z]/g, ''));
const normRaw = (x) => leet(String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')).replace(/[^a-z]/g, '');
const BAD_SUB_N = BAD_SUB.map(normBad), BAD_WORD_N = new Set(BAD_WORD.map(normRaw)), BAD_WORD_SQ = new Set(BAD_WORD.map(normBad).filter((w) => w.length >= 4));
function badName(name) {
  const full = normBad(name);
  if (!full) return false;
  if (BAD_SUB_N.some((w) => full.includes(w))) return true;
  return String(name).toLowerCase().split(/[\s,;/]+/).some((tok) => BAD_WORD_N.has(normRaw(tok)) || BAD_WORD_SQ.has(normBad(tok)));
}
const cleanTable = (t) => {
  const typed = String(t || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
  if (!typed) return '';
  const hit = state.orders.find((o) => nameKey(o.table) === nameKey(typed));
  return hit ? hit.table : typed;
};

// Closed tabs are identified by id (new ones) or name@time (older ones saved before ids existed).
const closedRef = (t) => t.id || (t.table + '@' + t.closedAt);
const newTabId = () => 'c' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

// Food (the Snacks category) takes longer than drinks, so an order is split into a drinks card and a food card; each is served on its own.
const FOOD_CAT = /snack|food|bite|cibo|spuntin/i;   // the category name decides what is food: "Snacks", "Food", "Bar bites", ...
const isFoodItem = (id) => { const m = menu.find((x) => x.id === id); if (!m) return false; const c = m.category; return FOOD_CAT.test(String(c && typeof c === 'object' ? (c.en || '') + ' ' + (c.it || '') : c || '')); };
// Loyalty: every LOYALTY_EVERY-th drink is free. Drinks count when an order is marked served, for people with a profile.
const LOYALTY_EVERY = Math.max(2, Math.floor(Number(process.env.LOYALTY_EVERY)) || 10);
const SPOT_GAMES_PER_STAMP = Math.max(2, Math.floor(Number(process.env.SPOT_GAMES_PER_STAMP)) || 50);   // won live Spot the difference rounds (taking part, at the bar, with a profile) for one bonus stamp
const LOYALTY_MAX = Math.max(0, Math.floor(Number(process.env.LOYALTY_MAX_PRICE)) || 1000);   // price cap of the free drink, in cents
const loyal = (p) => (p.loyalty = p.loyalty || { drinks: 0, redeemed: 0, orders: {} });
const drinksIn = (o) => (o.kind === 'food' ? 0 : o.items.filter((i) => !i.free && i.price > 0 && !isFoodItem(i.id)).reduce((n, i) => n + i.qty, 0));
const loyaltyView = (p) => {
  const l = p.loyalty || { drinks: 0, redeemed: 0 };
  const progress = l.drinks % LOYALTY_EVERY, earned = Math.max(0, Math.floor(l.drinks / LOYALTY_EVERY) - l.redeemed);
  // the day each stamp on the shown card was earned (oldest first; 0 where it is not known, e.g. drinks counted before dates were kept)
  const seq = []; for (const [id, n] of Object.entries(l.orders || {}).map((e) => [e[0], e[1]]).filter((e) => (l.at || {})[e[0]]).sort((a, b) => l.at[a[0]] - l.at[b[0]])) for (let k = 0; k < n; k++) seq.push(l.at[id]);
  const shown = earned > 0 ? LOYALTY_EVERY : progress, end = earned > 0 ? l.drinks - progress : l.drinks, dates = [];
  for (let k = 0; k < shown; k++) { const gi = end - shown + k, ti = seq.length - (l.drinks - gi); dates.push(ti >= 0 && ti < seq.length ? seq[ti] : 0); }
  const sg = Math.max(0, Math.floor(Number((p.spot || {}).games) || 0));
  return { every: LOYALTY_EVERY, drinks: l.drinks, progress, earned, max: LOYALTY_MAX, dates, spot: { games: sg, every: SPOT_GAMES_PER_STAMP, progress: sg % SPOT_GAMES_PER_STAMP } };
};
// ----- Doodles: guests draw on Pal's painting with a finger (Standard night). Each drink earns one doodle (up to 3 per order); it lands on the wall when they send it.
const DOODLE_COLORS = ['#e0662a', '#e0a526', '#c8323c', '#2f7f86', '#6b3f9a', '#2c2c2a'], DOODLE_W = 480, DOODLE_H = 345, DOODLE_MAX = 120;
const doodleOn = () => !!(state.paint && state.paint.on && state.paint.collective);
function grantDoodle(dk, table, drinks) {
  if (!doodleOn() || !/^[0-9a-f]{10}$/.test(String(dk))) return;
  const n = Math.min(3, Math.floor(Number(drinks) || 0)); if (n < 1) return;
  const d = state.paint.dk = state.paint.dk || {}, ks = Object.keys(d); if (ks.length > 400) for (const k of ks.slice(0, ks.length - 400)) delete d[k];
  d[dk] = { n, used: 0, name: String(table || '').trim().split(/\s+/)[0].slice(0, 20), at: Date.now() };
}
const doodleKeys = (s) => String(s || '').split(',').map((x) => x.trim()).filter((x) => /^[0-9a-f]{10}$/.test(x)).slice(0, 12);
const doodleCredits = (keys) => { const d = (state.paint && state.paint.dk) || {}; let n = 0, name = ''; for (const k of keys) { const g = d[k]; if (g && g.n > g.used) { n += g.n - g.used; name = name || g.name; } else if (g && !name) name = g.name; } return { n, name }; };
const doodleView = () => ({ seq: Number(state.paint && state.paint.doodleSeq) || 0, rm: Number(state.paint && state.paint.doodleRm) || 0 });
const doodleClear = () => { state.paint.doodles = []; state.paint.doodleRm = (Number(state.paint.doodleRm) || 0) + 1; palSplashReset(); };
// Collective painting: the server owns the picture. Every drink is one splash with a fixed random seed, so every screen (the wall, /pal, phones) draws exactly the same painting from the same list, and a refreshed screen just replays it.
const palSplashReset = () => { state.paint.splashes = []; state.paint.splashSeq = 0; state.paint.splashRm = (Number(state.paint.splashRm) || 0) + 1; };
const palSplashAdd = (k, q, lv) => { const P = state.paint; if (!Array.isArray(P.splashes)) P.splashes = []; P.splashSeq = (Number(P.splashSeq) || 0) + 1; P.splashes.push({ i: P.splashSeq, k, q: Math.max(1, Math.floor(Number(q)) || 1), s: crypto.randomInt(1, 2147483646), ...(lv !== undefined ? { lv } : {}) }); if (P.splashes.length > 200) P.splashes.shift(); };
const palSplashesInit = () => { const P = state.paint; if (!P || Array.isArray(P.splashes)) return; P.splashes = []; P.splashSeq = 0; if (!P.on) return; for (const [k, n] of Object.entries(P.colors || {})) for (let i = 0; i < Math.min(60, Number(n) || 0); i++) palSplashAdd(k, 1); };   // a night already under way when this came in: one splash per drink counted so far
const splashView = (after) => ({ seq: Number(state.paint && state.paint.splashSeq) || 0, rm: Number(state.paint && state.paint.splashRm) || 0, splashes: ((state.paint && state.paint.splashes) || []).filter((x) => x.i > after) });
function pushOrder(order) {
  if (order.dk) grantDoodle(order.dk, order.table, drinksIn({ items: order.items }));   // Standard night: each drink earns a doodle on Pal's painting
  const food = order.items.filter((i) => isFoodItem(i.id)), drinks = order.items.filter((i) => !isFoodItem(i.id));
  if (!food.length) { state.orders.push(order); roomOrder(order); return order; }
  if (!drinks.length) { order.kind = 'food'; state.orders.push(order); roomOrder(order); return order; }
  order.items = drinks; state.orders.push(order);
  const f = { ...order, id: state.nextId++, items: food, kind: 'food' }; delete f.loyaltyFree;
  state.orders.push(f);
  roomOrder(order); roomOrder(f);   // km count and the sail animation fire when the order is received, not when it is served
  return order;
}
// Service rating: after an open tab is paid (online or at the bar) the guest is asked once, for 30 minutes, how the service was.
// 3 = great, 2 = fine, 1 = poor. Stored on the closed tab itself as { score, note, at }.
function rateableTab(table) {
  const t = [...state.closedTabs].reverse().find((x) => x.table === table && Date.now() - x.closedAt < 30 * 60e3);
  return t && !t.rating && !t.voidedAt && !t.remote && !t.owedFrom && t.items.length && (!t.online || t.tabPay) ? { id: t.id } : null;
}
function serviceIn(day) {
  const rated = state.closedTabs.filter((t) => t.rating && !t.voidedAt && dayKey(t.closedAt) === day);
  const c = { great: 0, ok: 0, poor: 0 };
  for (const t of rated) c[t.rating.score === 3 ? 'great' : t.rating.score === 2 ? 'ok' : 'poor']++;
  const n = rated.length;
  return { n, counts: c, pct: n ? Math.round(rated.reduce((a, t) => a + (t.rating.score === 3 ? 100 : t.rating.score === 2 ? 60 : 0), 0) / n) : null,
    notes: rated.filter((t) => t.rating.note).map((t) => ({ score: t.rating.score, note: t.rating.note, table: t.table, at: t.rating.at })).sort((a, b) => a.score - b.score || b.at - a.at).slice(0, 20) };
}
function tabFor(table) {
  const orders = state.orders.filter((o) => o.table === table && o.status !== 'cancelled' && !o.paid);   // paid-online orders are already in a closed tab
  const lines = new Map();
  for (const o of orders) {
    for (const i of o.items) {
      const lk = i.free ? i.id + ':free' : i.id;
      const l = lines.get(lk) || { id: i.id, name: i.name, price: i.price, qty: 0, ...(i.free ? { free: true } : {}) };
      l.qty += i.qty;
      if (o.movedFrom) { l.moved = l.moved || []; if (!l.moved.includes(o.movedFrom)) l.moved.push(o.movedFrom); }
      lines.set(lk, l);
    }
  }
  const items = [...lines.values()];
  const openedAt = orders.reduce((m, o) => (o.createdAt && (!m || o.createdAt < m) ? o.createdAt : m), 0) || null;
  return { table, items, total: sub(items), openedAt }; // prices are final; no tax is added
}

// "What's being ordered" feed: orders stay visible for FEED_HOURS after they were placed, even once the tab is closed.
// Closing a tab keeps a slim copy of its orders in state.feedKeep until they age out.
const FEED_HOURS = Math.max(1, Number(process.env.FEED_HOURS) || 18);
const TALLY_HOURS = Math.max(1, Math.min(FEED_HOURS, Number(process.env.TALLY_HOURS) || 18));
const feedCutoff = () => Date.now() - FEED_HOURS * 3600 * 1000;
const pruneFeedKeep = () => { const c = feedCutoff(); state.feedKeep = (state.feedKeep || []).filter((o) => o.createdAt >= c); };
const keepForFeed = (orders) => { pruneFeedKeep(); for (const o of orders) if (o.status !== 'cancelled') state.feedKeep.push({ id: o.id, table: o.table, createdAt: o.createdAt, profile: o.profile, status: o.status, items: o.items }); };

// Local calendar day (server clock) as YYYY-MM-DD, used by the day report.
const dayKey = (ts) => {
  const d = new Date(ts);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};

// Everything sold on one day: tabs already paid and closed, plus (for today) tabs still open. Deleted tabs are left out.
// How often each recipe was opened on the bar screen: state.recipeLooks = { 'YYYY-MM-DD': { itemId: taps } }.
function recipeLooksIn(from, to) {
  const tot = {};
  for (const [k, day] of Object.entries(state.recipeLooks || {})) if (k >= from && k <= to) for (const [id, n] of Object.entries(day)) tot[id] = (tot[id] || 0) + n;
  return Object.entries(tot).map(([id, n]) => { const m = menu.find((x) => x.id === id); return { id, name: m ? m.name : id, n }; }).sort((a, b) => b.n - a.n).slice(0, 15);
}
// Online-paid event tickets (money goes straight to SumUp); counted by the day the payment was confirmed.
function paidTickets(from, to) {
  const out = [];
  for (const [k, list] of Object.entries(rsvps)) for (const r of list) {
    if (!r.paid || !r.paidAmount) continue;
    const day = dayKey(r.at); if (day < from || day > to) continue;
    const ev = k.split('|')[0];
    out.push({ name: r.name, event: (r.title && (r.title.en || r.title.it)) || ev, people: 1 + (r.guests || 0), amount: r.paidAmount, at: r.at, payRef: r.payRef || '', day });
  }
  return out.sort((a, b) => a.at - b.at);
}
// Speed of service for one day: only orders marked served that day. Orders keyed in at the bar (byBar) are left out of the averages.
function speedIn(day) {
  const list = (state.timings || []).filter((t) => t.day === day && !t.bar);
  const avg = (a) => (a.length ? Math.round(a.reduce((n, x) => n + x, 0) / a.length) : null);
  const sum = (rows) => ({ n: rows.length, total: avg(rows.map((r) => r.total)), wait: avg(rows.filter((r) => r.wait != null).map((r) => r.wait)), make: avg(rows.filter((r) => r.make != null).map((r) => r.make)), slowest: rows.reduce((m, r) => Math.max(m, r.total), 0), slow: (() => { const s = rows.reduce((m, r) => (!m || r.total > m.total ? r : m), null); if (!s) return null; const o = state.orders.find((x) => x.id === s.id); return { id: s.id, table: s.table || (o ? o.table : ''), placed: s.placed }; })() });
  const hours = {};
  for (const r of list) { const h = new Date(r.placed).getHours(); (hours[h] = hours[h] || []).push(r.total); }
  return { drinks: sum(list.filter((r) => r.kind !== 'food')), food: sum(list.filter((r) => r.kind === 'food')), byHour: Object.entries(hours).map(([h, a]) => ({ h: Number(h), n: a.length, total: avg(a) })).sort((a, b) => a.h - b.h) };
}
function buildReport(asked) {
  const today = dayKey(Date.now());
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today;
  const onDay = state.closedTabs
    .filter((t) => t.items.length && dayKey(t.closedAt) === date)
    .sort((a, b) => a.closedAt - b.closedAt)
    .map((t) => ({ ...t, ref: closedRef(t), orders: undefined }));
  const closed = onDay.filter((t) => !t.voidedAt);   // deleted tabs are left out of every total
  const deleted = onDay.filter((t) => t.voidedAt);
  const open = date === today
    ? [...new Set(state.orders.filter((o) => o.status !== 'cancelled').map((o) => o.table))].map(tabFor).filter((t) => t.items.length)
    : [];
  const counts = new Map();
  for (const t of [...closed, ...open]) {
    for (const i of t.items) {
      const c = counts.get(i.id) || { id: i.id, name: i.name, qty: 0, revenue: 0 };
      c.qty += i.qty; c.revenue += i.price * i.qty;
      if (t.rating && !c.seen) c.seen = new Set();
      if (t.rating && !c.seen.has(t.id)) { c.seen.add(t.id); c.rn = (c.rn || 0) + 1; c.rs = (c.rs || 0) + (t.rating.score === 3 ? 100 : t.rating.score === 2 ? 60 : 0); }   // the tab's rating counts once toward each drink on it
      counts.set(i.id, c);
    }
  }
  const paid = closed.reduce((s, t) => s + t.total, 0);
  const card = closed.filter((t) => t.payMethod === 'card' && !t.online).reduce((s, t) => s + t.total, 0), online = closed.filter((t) => t.payMethod === 'card' && t.online).reduce((s, t) => s + t.total, 0), cash = closed.filter((t) => t.payMethod === 'cash').reduce((s, t) => s + t.total, 0), remote = closed.filter((t) => t.remote).reduce((s, t) => s + t.total, 0);
  const unpaid = open.reduce((s, t) => s + t.total, 0);
  const owed = state.owedTabs.filter((t) => dayKey(t.closedAt) === date).map((t) => ({ ...t, ref: 'o:' + t.id, orders: undefined })), owedTotal = owed.reduce((n, t) => n + t.total, 0);
  return {
    date, today, closed, open, deleted, owed, owedTotal, paid, card, online, remote, cash, unpaid, total: paid + unpaid,
    tickets: paidTickets(date, date), needed: goalNeeded(),
    peak: state.peak && state.peak.day === date ? { n: state.peak.n, at: state.peak.at } : null,
    items: [...counts.values()].map((c) => ({ id: c.id, name: c.name, qty: c.qty, revenue: c.revenue, rated: c.rn || 0, happy: c.rn ? Math.round(c.rs / c.rn) : null })).sort((a, b) => b.qty - a.qty),
    recipes: recipeLooksIn(date, date),
    speed: speedIn(date), service: serviceIn(date), usage: usageIn(date), going: goingNight().night === date ? goingSummary() : null,
  };
}

// Week (Monday to Sunday) or month report: sales per day, totals against the previous period, busiest day, top drinks.
// Uses the same tabs and the same day boundaries as the day report; deleted tabs are left out, open tabs count towards today.
const dayAt = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (key, n) => { const d = dayAt(key); d.setDate(d.getDate() + n); return dayKey(d.getTime()); };
// Revenue projection for the month in progress: the average per opening day for each weekday over the last 6 weeks
// (food, drink and event tickets), times the weekdays still to come. The range is one standard deviation either side.
function projectMonth(from, to, today, soldSoFar, openDaysSoFar) {
  const WEEKS = 6, histFrom = addDays(today, -WEEKS * 7), histTo = addDays(today, -1);
  const byDay = new Map();
  for (const t of state.closedTabs) if (!t.voidedAt && t.items.length) { const k = dayKey(t.closedAt); if (k >= histFrom && k <= histTo) byDay.set(k, (byDay.get(k) || 0) + t.total); }
  for (const x of paidTickets(histFrom, histTo)) byDay.set(x.day, (byDay.get(x.day) || 0) + x.amount);
  const dow = Array.from({ length: 7 }, () => []);
  for (const [k, v] of byDay) if (v > 0) dow[dayAt(k).getDay()].push(v);
  if (dow.reduce((n, l) => n + l.length, 0) < 4) return null;   // not enough opening days yet to say anything
  const stat = dow.map((l) => { const n = l.length; if (!n) return { n: 0, avg: 0, sd: 0 }; const avg = l.reduce((a, b) => a + b, 0) / n; return { n, avg, sd: n > 1 ? Math.sqrt(l.reduce((a, b) => a + (b - avg) ** 2, 0) / (n - 1)) : 0 }; });
  let rest = 0, varSum = 0, daysLeft = 0;
  for (let k = addDays(today, 1); k <= to; k = addDays(k, 1)) {
    const d = stat[dayAt(k).getDay()];
    if (d.n >= 2) { rest += d.avg; varSum += d.sd * d.sd; daysLeft++; }   // a weekday counts as an opening day if it had sales on at least 2 of the last 6
  }
  const sd = Math.sqrt(varSum), needed = goalNeeded(), eur = (c) => Math.round(c / 100) * 100;   // whole euros, in cents
  return { weeks: WEEKS, sold: eur(soldSoFar), rest: eur(rest), expected: eur(soldSoFar + rest), low: eur(Math.max(soldSoFar, soldSoFar + rest - sd)), high: eur(soldSoFar + rest + sd), daysLeft,
    needed: needed ? eur(needed * (openDaysSoFar + daysLeft)) : 0, weekdays: [1, 2, 3, 4, 5, 6, 0].map((d) => ({ dow: d, n: stat[d].n, avg: eur(stat[d].avg) })).filter((x) => x.n >= 2) };
}
function buildRangeReport(range, asked) {
  const today = dayKey(Date.now());
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today;
  const a = dayAt(anchor);
  let from, to, prevFrom, prevTo;
  if (range === 'month') {
    from = dayKey(new Date(a.getFullYear(), a.getMonth(), 1, 12).getTime()); to = dayKey(new Date(a.getFullYear(), a.getMonth() + 1, 0, 12).getTime());
    prevFrom = dayKey(new Date(a.getFullYear(), a.getMonth() - 1, 1, 12).getTime()); prevTo = dayKey(new Date(a.getFullYear(), a.getMonth(), 0, 12).getTime());
  } else {
    from = addDays(anchor, -((a.getDay() + 6) % 7)); to = addDays(from, 6); prevFrom = addDays(from, -7); prevTo = addDays(from, -1);
  }
  const open = [...new Set(state.orders.filter((o) => o.status !== 'cancelled').map((o) => o.table))].map(tabFor).filter((t) => t.items.length);
  const sumRange = (f, t) => { let n = 0; for (const x of state.closedTabs) if (!x.voidedAt && x.items.length) { const k = dayKey(x.closedAt); if (k >= f && k <= t) n += x.total; } if (today >= f && today <= t) n += open.reduce((q, x) => q + x.total, 0); return n; };
  const days = [], byDay = new Map();
  for (let k = from; k <= to; k = addDays(k, 1)) { const d = { date: k, tabs: 0, total: 0, paid: 0, card: 0, online: 0, remote: 0, cash: 0 }; days.push(d); byDay.set(k, d); }
  const counts = new Map();
  const add = (t, k, isOpen) => {
    const d = byDay.get(k); if (!d) return;
    d.tabs++; d.total += t.total; if (!isOpen) { d.paid += t.total; if (t.payMethod === 'card') { if (t.online) d.online += t.total; else d.card += t.total; if (t.remote) d.remote += t.total; } else if (t.payMethod === 'cash') d.cash += t.total; }
    for (const i of t.items) { const c = counts.get(i.id) || { id: i.id, name: i.name, qty: 0, revenue: 0 }; c.qty += i.qty; c.revenue += i.price * i.qty; counts.set(i.id, c); }
  };
  for (const t of state.closedTabs) if (!t.voidedAt && t.items.length) add(t, dayKey(t.closedAt), false);
  if (byDay.has(today)) for (const t of open) add(t, today, true);
  const total = days.reduce((n, d) => n + d.total, 0), paid = days.reduce((n, d) => n + d.paid, 0), tabs = days.reduce((n, d) => n + d.tabs, 0), card = days.reduce((n, d) => n + d.card, 0), online = days.reduce((n, d) => n + d.online, 0), remote = days.reduce((n, d) => n + d.remote, 0), cash = days.reduce((n, d) => n + d.cash, 0);
  const tix = paidTickets(from, to);
  for (const x of tix) { const d = byDay.get(x.day); if (d) d.tickets = (d.tickets || 0) + x.amount; }
  const busiest = days.reduce((b, d) => (d.total > (b ? b.total : 0) ? d : b), null);
  const weeks = [];
  if (range === 'month') for (const d of days) { const mon = addDays(d.date, -((dayAt(d.date).getDay() + 6) % 7)); let w = weeks[weeks.length - 1]; if (!w || w.mon !== mon) weeks.push(w = { mon, from: d.date, to: d.date, total: 0, tabs: 0 }); w.to = d.date; w.total += d.total; w.tabs += d.tabs; }
  const openDays = days.filter((d) => d.total + (d.tickets || 0) > 0).length;
  const projection = range === 'month' && today >= from && today <= to ? projectMonth(from, to, today, total + tix.reduce((n, x) => n + x.amount, 0), openDays) : null;   // days with any sales, for the break-even comparison
  return { range, date: anchor, today, from, to, days, weeks, needed: goalNeeded(), openDays, projection, ticketTotal: tix.reduce((n, x) => n + x.amount, 0), ticketCount: tix.length, total, paid, card, online, remote, cash, unpaid: total - paid, tabs, average: tabs ? total / tabs : 0, busiest: busiest && busiest.total ? { date: busiest.date, total: busiest.total } : null,
    prev: { from: prevFrom, to: prevTo, total: sumRange(prevFrom, prevTo) }, items: [...counts.values()].sort((x, y) => y.qty - x.qty).slice(0, 15), recipes: recipeLooksIn(from, to) };
}

// ---------- live updates (server-sent events; clients refetch on "changed") ----------
const clients = new Set();
// Tell open pages something changed. Changes that arrive within a quarter of a second go out as one message, and the message says
// what kind of change it was (menu, orders or events; no scope means everything) so customer phones refetch only that part.
let pendingScopes = new Set(), broadcastTimer = null;
function broadcast(scope) {
  pendingScopes.add(scope || 'all');
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    const s = pendingScopes; pendingScopes = new Set();
    const data = s.has('all') ? '1' : [...s].join(',');
    for (const res of clients) res.write('event: changed\ndata: ' + data + '\n\n');
  }, 250);
}
// ----- customers online: every open customer page holds one live connection (bartender screens say role=bar and event pages say role=event; neither is counted) -----
const onlineCount = () => { let n = 0; for (const c of clients) if (!c.noCount) n++; return n; };
let onlineTimer = null;
let barSeenAt = 0;   // last moment a bartender screen was connected or polling
const barOnline = () => { for (const c of clients) if (c.isBar) return true; return Date.now() - barSeenAt < 30000; };   // 30 s grace for reconnects
function onlineChanged() {
  const n = onlineCount(), now = Date.now(), d = dayKey(now);
  if (!state.peak || state.peak.day !== d || n > state.peak.n) { if (n > 0) { state.peak = { day: d, n, at: now }; save(); } }
  clearTimeout(onlineTimer);   // tell the bartender screens, a moment later so a burst of arrivals is one update
  onlineTimer = setTimeout(() => { for (const c of clients) if (c.isBar) c.write('event: online\ndata: ' + onlineCount() + '\n\n'); }, 700);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000).unref();
// When the opening hours start or end, tell every open screen right away.
let lastOpen = null;
setInterval(() => { const o = orderingOpen(); if (lastOpen !== null && o !== lastOpen) { broadcast('menu'); palLog(o ? PAL_PLACES.work.diary : 'Clocked out. Easel covered, brushes down.'); } lastOpen = o; }, 20000).unref();

// ---------- http ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg' };

const zlib = require('zlib');
const acceptsGzip = (req) => !!req && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
// Text over ~1 KB goes out gzipped when the browser accepts it (pages and JSON shrink to about a quarter).
function sendText(req, res, code, headers, data, pre) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (buf.length > 1024 && acceptsGzip(req)) {
    const gz = pre || zlib.gzipSync(buf, { level: 5 });
    res.writeHead(code, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': gz.length });
    return res.end(gz);
  }
  res.writeHead(code, { ...headers, Vary: 'Accept-Encoding', 'Content-Length': buf.length });
  res.end(buf);
}
// A page that rarely changes: the browser keeps an ETag and gets an empty 304 reply when nothing changed.
const etagOf = (buf) => '"' + crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 22) + '"';
function sendCacheable(req, res, code, type, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data), tag = etagOf(buf);
  const h = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: tag };
  if (code === 200 && req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' }); return res.end(); }
  sendText(req, res, code, h, buf);
}
const pageCache = new Map();   // static page -> processed body and gzipped body, rebuilt when the file or the host changes
function sendStatic(req, res, full, origin) {
  const st = fs.statSync(full), ext = path.extname(full), type = MIME[ext] || 'application/octet-stream';
  const key = full + '|' + (ext === '.html' ? origin : '');
  let c = pageCache.get(key);
  if (!c || c.mtime !== st.mtimeMs || c.size !== st.size) {
    let body = fs.readFileSync(full);
    if (ext === '.html') body = Buffer.from(body.toString('utf8').replace(/%BUILD%/g, BUILD_ID).replace(/%ORIGIN%/g, origin).replace(/%OG_TITLE%/g, 'Surf Ventura').replace(/%OG_DESC%/g, 'Events at Surf Ventura, Florence.').replace(/%OG_URL%/g, '').replace(/%OG_IMAGE%/g, '').replace(/%THEME%/g, ''));
    c = { mtime: st.mtimeMs, size: st.size, body, etag: etagOf(body), gz: body.length > 1024 && ['.html', '.js', '.css', '.json', '.svg'].includes(ext) ? zlib.gzipSync(body, { level: 9 }) : null };
    if (pageCache.size > 40) pageCache.clear();   // the Host header varies by visitor, so never let this grow without limit
    pageCache.set(key, c);
  }
  const h = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: c.etag };
  if (req.headers['if-none-match'] === c.etag) { res.writeHead(304, { ETag: c.etag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' }); return res.end(); }
  if (c.gz) return sendText(req, res, 200, h, c.body, c.gz);
  res.writeHead(200, { ...h, 'Content-Length': c.body.length }); res.end(c.body);
}

function send(res, code, body) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  sendText(res.req, res, code, { 'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json', 'Cache-Control': 'no-store' }, data);
}
function readBuffer(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    let over = false;
    req.on('data', (c) => { n += c.length; if (over) return; if (n > limit) { over = true; chunks.length = 0; reject(new Error('too large')); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const THEME_IDS = ['sunset', 'ocean', 'obsidian', 'velvet', 'charcoal', 'garden', 'paper', 'gamenight'];
const LEGACY_THEMES = { midnight: 'obsidian', terracotta: 'sunset' };   // retired themes map to the closest current one
const normTheme = (t) => { t = LEGACY_THEMES[t] || t; return THEME_IDS.includes(t) ? t : 'sunset'; };
const FX_IDS = ['binary', 'glow', 'waves', 'stars', 'neon', 'constellations', 'aurora', 'bubbles', 'rain', 'paint', 'dice'];
const IMAGE_NAME = /^[a-f0-9]{16,40}\.(jpg|png|webp)$/;
const IMAGE_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
// First start after the gallery shipped: import the pictures bundled in seed/photos once (flag file keeps it from running again).
(function seedPhotos() {
  try {
    const flag = path.join(DATA_DIR, 'photos-seeded.json'), dir = path.join(__dirname, 'seed', 'photos');
    if (fs.existsSync(flag)) return;
    const idx = readJson(path.join(dir, 'index.json'), null);
    if (!Array.isArray(idx) || !idx.length) return;
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const put = (src) => { const buf = fs.readFileSync(src), name = crypto.randomBytes(12).toString('hex') + '.jpg'; fs.writeFileSync(path.join(UPLOAD_DIR, name), buf); storage.queueFile('uploads/' + name, buf, 'image/jpeg'); return name; };
    const add = [];
    for (const it of idx) {
      if (!/^sv\d+$/.test(it.name)) continue;
      add.push({ id: crypto.randomBytes(6).toString('hex'), file: put(path.join(dir, 'full', it.name + '.jpg')), thumb: put(path.join(dir, 'thumb', it.name + '.jpg')), caption: '', w: it.w | 0, h: it.h | 0, at: Number(it.at) || Date.now() });
    }
    photos = photos.concat(add).sort((x, y) => (y.at || 0) - (x.at || 0)); savePhotos();
    writeJson(flag, { at: Date.now(), count: add.length });
  } catch (e) { console.error('photo seed failed:', e && e.message); }
})();
const readEvents = () => { const l = readJson(EVENTS_FILE, []); return Array.isArray(l) ? l : []; };
// First name + last initial, e.g. "Bryan V." (full names and emails are never shown publicly).
function publicName(n) {
  const p = String(n || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '';
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  const first = p[0].length > 18 ? p[0].slice(0, 18) : p[0];
  return p.length > 1 ? cap(first) + ' ' + p[p.length - 1].charAt(0).toUpperCase() + '.' : cap(first);
}
// ----- short links: /s/<slug> redirects to an event page -----
const SHORT_RE = /^[a-z0-9][a-z0-9-]{1,29}$/;
const cleanShort = (s) => (typeof s === 'string' && SHORT_RE.test(s.trim().toLowerCase()) ? s.trim().toLowerCase() : '');
const SHORT_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';   // no look-alike characters (0/o, 1/l/i)
const randomShort = () => Array.from(crypto.randomBytes(5), (b) => SHORT_CHARS[b % SHORT_CHARS.length]).join('');
const VENUE_FULL = 'Surf Ventura, Via Ser Ventura Monachi, 21, 50125 Firenze FI';   // default place in emails and calendar files when an event has no location of its own
const mapsUrl = (q) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
const SERIES_IDS = ['beers-brains'];
const SERIES_MAIL = { 'beers-brains': { name: 'Beers & Brains', logo: '/beers-brains.png', tag: { en: 'Monthly talks \u00b7 Good people \u00b7 Cold drinks', it: 'Incontri mensili \u00b7 Bella gente \u00b7 Drink freddi' } } };   // event series (the page content for each lives in event.html and events.html)
function cleanEvent(ev, label) {
    const title = bilingual(ev.title, 80);
    if (!title) return { error: label + ': a title is required' };
    const out = { title };
    const weekday = typeof ev.weekday === 'string' ? ev.weekday.trim().toLowerCase() : '';
    if (ev.tbd === true) {   // the event is happening but the date is not fixed yet: people can say they are interested instead of registering
      out.tbd = true;
      const tn = bilingual(ev.tbdNote, 40); if (tn) out.tbdNote = tn;
    } else if (weekday) {
      if (!WEEKDAYS.includes(weekday)) return { error: label + ': invalid weekday' };
      out.weekday = weekday;
    } else {
      const date = String(ev.date || '');
      const dt = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T12:00:00') : null;
      if (!dt || isNaN(dt) || dayKey(dt.getTime()) !== date) return { error: label + ': choose a weekday or a valid date' };
      out.date = date;
    }
    const time = String(ev.time || '').trim();
    if (time) {
      const mt = time.match(/^(\d{1,2}):(\d{2})$/);
      if (!mt || +mt[1] > 23 || +mt[2] > 59) return { error: label + ': invalid time' };
      out.time = (mt[1].padStart(2, '0')) + ':' + mt[2];
    }
    const desc = bilingual(ev.description, 1000); if (desc) out.description = desc;
    const link = String(ev.link || '').trim();
    if (link) {
      if (!/^https?:\/\//i.test(link)) return { error: label + ': the link must start with http:// or https://' };
      out.link = link.slice(0, 500);
      const ll = bilingual(ev.linkLabel, 30); if (ll) out.linkLabel = ll;
    }
    const max = Math.floor(Number(ev.maxAttendees)) || 0;
    if (max < 0 || max > 5000) return { error: label + ': invalid capacity' };
    if (max > 0) out.maxAttendees = max;
    const price = Math.round(Number(ev.price) || 0);
    if (price < 0 || price > 50000) return { error: label + ': the price must be between 0 and 500 euros' };
    if (price > 0) out.price = price;
    if (ev.rsvp === false) out.rsvp = false;
    if (SERIES_IDS.includes(ev.series)) out.series = ev.series;
    if (ev.showGuests === false) out.showGuests = false;
    const loc = typeof ev.location === 'string' ? ev.location.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
    if (loc) out.location = loc;
    const host = typeof ev.host === 'string' ? ev.host.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
    if (host && host !== HOST_NAME) out.host = host;
    if (typeof ev.image === 'string' && IMAGE_NAME.test(ev.image)) out.image = ev.image;
    if (normTheme(ev.theme) !== 'sunset') out.theme = normTheme(ev.theme);
    if (typeof ev.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(ev.accent)) out.accent = ev.accent.toLowerCase();
    if (FX_IDS.includes(ev.fx)) { out.fx = ev.fx; if (ev.fxFull === true) out.fxFull = true; }
    const lu = String(ev.lumaUrl || '').trim();
    if (lu) {
      if (!lumaUrlOk(lu)) return { error: label + ': the Luma link must look like https://luma.com/xxxx' };
      out.lumaUrl = lu;
    }
  return { out };
}

function sniffImage(b) {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 12 && b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length > 12 && b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return 'webp';
  return '';
}
// ----- SumUp online payment helpers -----
const SUMUP_KEY = String(process.env.SUMUP_API_KEY || '').trim();
const SUMUP_MERCHANT = String(process.env.SUMUP_MERCHANT_CODE || '').trim();
const SUMUP_BASE = String(process.env.SUMUP_API_BASE || 'https://api.sumup.com').replace(/\/+$/, '');
const PUBLIC_URL = String(process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
const PAY_CUR = /^[A-Za-z]{3}$/.test(CURRENCY) ? CURRENCY.toUpperCase() : 'EUR';
const sumupOn = () => !!(SUMUP_KEY && SUMUP_MERCHANT);
// ----- email (Resend). Off unless RESEND_API_KEY and EMAIL_FROM are set; every send is best-effort and never blocks a request. -----
const RESEND_KEY = process.env.RESEND_API_KEY || '', EMAIL_FROM = process.env.EMAIL_FROM || '';
const RESEND_BASE = (process.env.RESEND_API_BASE || 'https://api.resend.com').replace(/\/$/, '');
const emailOn = () => !!(RESEND_KEY && EMAIL_FROM);
const escH = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function sendEmail({ to, subject, text, html }) {
  if (!emailOn() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to || ''))) return false;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(RESEND_BASE + '/emails', { method: 'POST', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + RESEND_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text, html }) });
      if (r.ok) return true;
      if (r.status < 500 && r.status !== 429) { console.warn('Email refused:', r.status, (await r.text().catch(() => '')).slice(0, 200)); return false; }
    } catch (e) { console.warn('Email error:', e && e.message); }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  return false;
}
const MAILT = {
  en: {
    hi: 'Hi {name},', link: 'Event page', foot: 'Surf Ventura',
    confirm: { s: "You're in: {t}", b: "You're registered for {t}." }, people: 'People: {n}', paidLine: 'Paid online: {amt}. To cancel or change, please contact the bar.',
    reminder: { s: 'Reminder: {t} is {day}', b: 'A quick reminder that {t} is coming up. We look forward to seeing you.' },
    receipt: { s: 'Your receipt: {t}', b: 'Thank you! Here is your receipt for {t}.' },
    changed: { s: 'Update: {t}', b: 'The details of {t} have changed. Here is the latest:' },
    interested: { s: "You're on the list: {t}", b: 'Thanks for your interest in {t}. We have not set the date yet. We will email you as soon as we do. No payment, no commitment.' },
    announced: { s: 'The date is set: {t}', b: 'Good news! You told us you were interested in {t}, and the date is now set. We would love to see you there.' },
    cancelled: { s: 'Cancelled: {t}', b: 'We are sorry, {t} on {day} has been cancelled.' }, refund: 'The bar will refund your payment of {amt}.',
    recovery: { s: 'Your Surf Ventura recovery code', b: 'You added this email to your Surf Ventura profile. Your recovery code is:', n: 'Keep it somewhere safe. With it you can get your profile back on a new phone. You can also sign in with a code sent to this email. If this was not you, you can ignore this message.' },
    code: { s: 'Your Surf Ventura sign-in code', b: 'Your sign-in code is:', n: 'It works for 10 minutes. If you did not ask for it, you can ignore this email.' },
  },
  it: {
    hi: 'Ciao {name},', link: "Pagina dell'evento", foot: 'Surf Ventura',
    confirm: { s: 'Sei iscritto: {t}', b: 'Sei iscritto a {t}.' }, people: 'Persone: {n}', paidLine: 'Pagato online: {amt}. Per annullare o modificare, contatta il bar.',
    reminder: { s: 'Promemoria: {t} è {day}', b: 'Un promemoria: {t} è in arrivo. Ti aspettiamo.' },
    receipt: { s: 'La tua ricevuta: {t}', b: 'Grazie! Ecco la ricevuta per {t}.' },
    changed: { s: 'Aggiornamento: {t}', b: 'I dettagli di {t} sono cambiati. Ecco gli ultimi:' },
    interested: { s: 'Sei in lista: {t}', b: 'Grazie per l\'interesse per {t}. Non abbiamo ancora fissato la data. Ti scriveremo appena sarà confermata. Nessun pagamento, nessun impegno.' },
    announced: { s: 'Data confermata: {t}', b: 'Buone notizie! Ci avevi detto che {t} ti interessava, e ora la data è fissata. Ti aspettiamo.' },
    cancelled: { s: 'Annullato: {t}', b: 'Ci dispiace, {t} del {day} è stato annullato.' }, refund: 'Il bar ti rimborserà il pagamento di {amt}.',
    recovery: { s: 'Il tuo codice di recupero Surf Ventura', b: 'Hai aggiunto questa email al tuo profilo Surf Ventura. Il tuo codice di recupero è:', n: 'Conservalo in un posto sicuro. Con questo codice ritrovi il profilo su un nuovo telefono. Puoi anche accedere con un codice inviato a questa email. Se non sei stato tu, ignora questo messaggio.' },
    code: { s: 'Il tuo codice di accesso a Surf Ventura', b: 'Il tuo codice di accesso è:', n: 'Vale 10 minuti. Se non l\'hai richiesto, puoi ignorare questa email.' },
  },
};
const fillT = (str, v) => String(str).replace(/\{(\w+)\}/g, (_, k) => (v[k] !== undefined ? v[k] : ''));
const eurTxt = (c) => '€' + (c / 100).toFixed(2).replace(/\.00$/, '');
const pickL = (v, lang) => (v && typeof v === 'object' ? (v[lang] || v.en || v.it || '') : String(v || ''));
const mailShell = (lang, lines, cta, big) => {
  const T = MAILT[lang] || MAILT.en;
  const text = lines.join('\n') + (big ? '\n\n' + big : '') + (cta ? '\n\n' + T.link + ': ' + cta : '') + '\n\n' + T.foot;
  const html = '<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1d2b27;line-height:1.5">' + lines.map((l) => '<p style="margin:0 0 12px">' + escH(l) + '</p>').join('')
    + (big ? '<p style="font-size:32px;letter-spacing:6px;font-weight:600;margin:16px 0">' + escH(big) + '</p>' : '')
    + (cta ? '<p><a href="' + escH(cta) + '" style="display:inline-block;background:#e41c54;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px">' + escH(T.link) + '</a></p>' : '')
    + '<p style="color:#556b63;font-size:13px;margin-top:24px">' + escH(T.foot) + '</p></div>';
  return { text, html };
};
const whenTxt = (date, time, lang) => { try { return new Date(date + 'T12:00:00').toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + (time ? (lang === 'it' ? ' alle ' : ' at ') + time : ''); } catch { return date + (time ? ' ' + time : ''); } };
// kind: confirm | reminder | changed | cancelled. ev is a public event object, who the registration entry.
const MAILX = {
  en: { label: { receipt: 'Receipt', confirm: "You're in", reminder: 'Reminder', changed: 'Update', announced: 'The date is set', interested: "You're on the list", cancelled: 'Cancelled' }, tbd: 'Date to be announced', map: 'Open in Maps', reg: 'See details and register', when: 'When', where: 'Where', people: 'People', paid: 'Paid', ref: 'Reference', view: 'View event', cal: 'Add to calendar', hi: 'Hi {name},' },
  it: { label: { receipt: 'Ricevuta', confirm: 'Sei dentro', reminder: 'Promemoria', changed: 'Aggiornamento', announced: 'Data confermata', interested: 'Sei in lista', cancelled: 'Annullato' }, tbd: 'Data da annunciare', map: 'Apri su Maps', reg: 'Vedi i dettagli e iscriviti', when: 'Quando', where: 'Dove', people: 'Persone', paid: 'Pagato', ref: 'Riferimento', view: 'Vedi evento', cal: 'Aggiungi al calendario', hi: 'Ciao {name},' },
};
function eventMail(kind, ev, date, who, base) {
  if (!emailOn() || !who || !who.email) return;
  const lang = who.lang === 'it' ? 'it' : 'en', T = MAILT[lang], X = MAILX[lang], title = pickL(ev.title, lang) || ev.id, when = kind === 'interested' ? (pickL(ev.note, lang) || X.tbd) : whenTxt(date, ev.time, lang);
  const first = String(who.name || '').split(' ')[0] || '';
  const v = { name: first, t: title, day: whenTxt(date, '', lang) };
  const greet = first ? fillT(X.hi, v) : fillT(X.hi, v).replace(/ ,$/, ',');   // no name on the list: just "Hi,"
  const msg = fillT(T[kind].b, v), viewLbl = kind === 'announced' && ev.rsvp !== false ? X.reg : X.view;
  const accent = kind === 'cancelled' ? '#6b7280' : (/^#[0-9a-f]{6}$/i.test(ev.accent || '') ? ev.accent : '#e41c54');
  const rows = [];
  if (kind !== 'cancelled') { rows.push([X.when, when]); rows.push([X.where, ev.location || VENUE_FULL]); }
  if (kind === 'confirm' || kind === 'receipt') rows.push([X.people, String(1 + (who.guests || 0))]);
  if (kind === 'receipt') { rows.push([X.paid, eurTxt(who.paidAmount || 0)]); if (who.payRef) rows.push([X.ref, String(who.payRef)]); }
  const SM = SERIES_MAIL[ev.series], serTag = SM ? SM.tag[lang] || SM.tag.en : '';
  const serHtml = SM ? '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 14px"><tr>' + (base ? '<td style="padding:0 12px 0 0"><img src="' + escH(base + SM.logo) + '" alt="" width="44" height="44" style="display:block;width:44px;height:44px;border-radius:10px;border:0"></td>' : '') + '<td style="font-size:14px;line-height:1.35;color:#46564f"><b style="color:#1d2b27;font-size:15px">' + escH(SM.name) + '</b><br>' + escH(serTag) + '</td></tr></table>' : '';
  const descTxt = kind === 'announced' || kind === 'interested' ? pickL(ev.description, lang).trim().slice(0, 1000) : '';
  const note = kind === 'confirm' && who.paid ? fillT(T.paidLine, { amt: eurTxt(who.paidAmount || 0) }) : kind === 'cancelled' && who.paid ? fillT(T.refund, { amt: eurTxt(who.paidAmount || 0) }) : '';
  const evUrl = base && kind !== 'cancelled' ? base + '/e/' + encodeURIComponent(ev.id) + (ev.later ? '?date=' + ev.nextDate : '') : '';
  const icsUrl = base && kind !== 'cancelled' && kind !== 'interested' ? base + '/api/event.ics?id=' + encodeURIComponent(ev.id) + '&date=' + date : '';
  const img = base && ev.image ? base + '/uploads/' + encodeURIComponent(ev.image) : '';
  const hero = img ? '<img src="' + escH(img) + '" alt="" width="480" style="display:block;width:100%;max-width:480px;height:auto;border:0">' : '<div style="height:14px;background:' + accent + '"></div>';
  const tr = (l, val) => '<tr><td style="padding:11px 14px;border-top:1px solid #e6ece9;color:#6b7b75;font-size:14px;width:70px;vertical-align:top">' + escH(l) + '</td><td style="padding:11px 14px;border-top:1px solid #e6ece9;font-size:14px;font-weight:600;color:#1d2b27">' + escH(val) + '</td></tr>';
  const html = '<!doctype html><html><body style="margin:0;padding:0;background:#eef3f1"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f1"><tr><td align="center" style="padding:20px 12px">'
    + '<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="width:100%;max-width:480px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d2b27"><tr><td>' + hero + '</td></tr>'
    + '<tr><td style="padding:22px 24px 8px">' + serHtml + '<div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:' + accent + ';font-weight:700;margin:0 0 6px">' + escH(X.label[kind]) + '</div>'
    + '<div style="font-size:24px;font-weight:700;line-height:1.25;margin:0 0 8px">' + escH(title) + '</div><div style="font-size:15px;line-height:1.5;color:#46564f;margin:0 0 18px">' + escH(greet) + '<br>' + escH(msg) + '</div>'
    + (descTxt ? '<div style="font-size:15px;line-height:1.55;color:#1d2b27;margin:0 0 18px;white-space:pre-line">' + escH(descTxt) + '</div>' : '')
    + (rows.length ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e6ece9;border-radius:12px;margin:0 0 18px;border-collapse:separate;overflow:hidden">' + rows.map(([l, val], i) => i === 0 ? tr(l, val).replace(/border-top:1px solid #e6ece9;/g, '') : tr(l, val)).join('') + '</table>' : '')
    + (rows.length && kind !== 'cancelled' ? '<div style="margin:-10px 0 18px;font-size:14px"><a href="' + escH(mapsUrl(ev.location || VENUE_FULL)) + '" style="color:#46564f;text-decoration:underline">' + escH(X.map) + '</a></div>' : '')
    + (note ? '<div style="background:#e8f5ec;color:#1f6b3a;font-size:13px;line-height:1.5;padding:10px 14px;border-radius:8px;margin:0 0 18px">' + escH(note) + '</div>' : '')
    + (evUrl ? '<a href="' + escH(evUrl) + '" style="display:block;text-align:center;background:' + accent + ';color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px;border-radius:999px;margin:0 0 12px">' + escH(viewLbl) + '</a>' : '')
    + (icsUrl ? '<a href="' + escH(icsUrl) + '" style="display:block;text-align:center;color:#46564f;font-size:14px;text-decoration:underline;margin:0 0 10px">' + escH(X.cal) + '</a>' : '')
    + '</td></tr><tr><td style="border-top:1px solid #e6ece9;padding:14px 24px;font-size:12px;color:#6b7b75;text-align:center">' + escH(T.foot) + (base ? ' · ' + escH(base.replace(/^https?:\/\//, '')) : '') + '</td></tr></table></td></tr></table></body></html>';
  const text = [X.label[kind].toUpperCase(), title, ...(SM ? [SM.name + ' \u00b7 ' + serTag] : []), '', greet, msg, '', ...(descTxt ? ['', descTxt] : []), '', ...rows.map(([l, val]) => l + ': ' + val), ...(kind !== 'cancelled' ? [X.map + ': ' + mapsUrl(ev.location || VENUE_FULL)] : []), ...(note ? ['', note] : []), ...(evUrl ? ['', viewLbl + ': ' + evUrl] : []), ...(icsUrl ? [X.cal + ': ' + icsUrl] : []), '', T.foot].join('\n');
  sendEmail({ to: who.email, subject: fillT(T[kind].s, v), text, html }).catch(() => {});
}
const MAILING_T = {
  en: { s: 'Welcome to {n}', h: "You're on the {n} list", b: 'Thanks for joining. We will email you when the next talk is announced, and only about {n}. No spam.', v: 'See upcoming events', u: 'Unsubscribe' },
  it: { s: 'Benvenuto in {n}', h: 'Sei nella lista {n}', b: 'Grazie per esserti iscritto. Ti scriveremo quando verrà annunciato il prossimo incontro, e solo per {n}. Niente spam.', v: 'Vedi i prossimi eventi', u: 'Annulla iscrizione' },
};
function mailingMail(series, who, base) {   // welcome email for the series mailing list, with a one-click-confirm unsubscribe link
  const SM = SERIES_MAIL[series]; if (!SM || !who || !who.email) return;
  const lang = who.lang === 'it' ? 'it' : 'en', T = MAILING_T[lang], fill = (x) => x.replace(/\{n\}/g, SM.name);
  const tag = SM.tag[lang] || SM.tag.en, hi = who.name ? MAILT[lang].hi.replace('{name}', who.name) : MAILT[lang].hi.replace(' {name}', '');
  const evUrl = base ? base + '/events' : '', unUrl = base ? base + '/api/series/unsub?s=' + encodeURIComponent(series) + '&t=' + encodeURIComponent(who.token || '') : '';
  const logo = base ? '<img src="' + escH(base + SM.logo) + '" alt="" width="64" height="64" style="display:block;width:64px;height:64px;border-radius:14px;border:0;margin:0 0 14px">' : '';
  const html = '<!doctype html><html><body style="margin:0;padding:0;background:#eef3f1"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f1"><tr><td align="center" style="padding:20px 12px">'
    + '<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="width:100%;max-width:480px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d2b27"><tr><td style="height:14px;background:#e8b86d;font-size:0;line-height:0">&nbsp;</td></tr>'
    + '<tr><td style="padding:24px 24px 10px">' + logo + '<div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#b9822a;font-weight:700;margin:0 0 6px">' + escH(SM.name) + '</div>'
    + '<div style="font-size:24px;font-weight:700;line-height:1.25;margin:0 0 8px">' + escH(fill(T.h)) + '</div><div style="font-size:14px;color:#6b7b75;margin:0 0 14px">' + escH(tag) + '</div>'
    + '<div style="font-size:15px;line-height:1.5;color:#46564f;margin:0 0 20px">' + escH(hi) + '<br>' + escH(fill(T.b)) + '</div>'
    + (evUrl ? '<a href="' + escH(evUrl) + '" style="display:block;text-align:center;background:#e41c54;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px;border-radius:999px;margin:0 0 14px">' + escH(T.v) + '</a>' : '')
    + '</td></tr><tr><td style="border-top:1px solid #e6ece9;padding:14px 24px;font-size:12px;color:#6b7b75;text-align:center">Surf Ventura' + (unUrl ? ' · <a href="' + escH(unUrl) + '" style="color:#6b7b75">' + escH(T.u) + '</a>' : '') + '</td></tr></table></td></tr></table></body></html>';
  const text = [SM.name.toUpperCase(), fill(T.h), tag, '', hi, fill(T.b), ...(evUrl ? ['', T.v + ': ' + evUrl] : []), '', 'Surf Ventura', ...(unUrl ? [T.u + ': ' + unUrl] : [])].join('\n');
  sendEmail({ to: who.email, subject: fill(T.s), text, html }).catch(() => {});
}
function codeMail(to, code, lang, kind) {   // kind: 'code' (sign-in) or 'recovery'
  const k = kind === 'recovery' ? 'recovery' : 'code', l = lang === 'it' ? 'it' : 'en', T = MAILT[l];
  const m = mailShell(l, [T[k].b], '', code);
  m.text += '\n' + T[k].n; m.html = m.html.replace('<p style="color:#556b63', '<p style="margin:0 0 12px">' + escH(T[k].n) + '</p><p style="color:#556b63');
  return sendEmail({ to, subject: T[k].s, text: m.text, html: m.html });
}
// Reminder sweep: once per registration, when the event starts within 24 hours (not for people who signed up inside that window).
async function sendReminders() {
  if (!emailOn()) return;
  const now = Date.now(); let changed = false;
  for (const ev of eventsAhead()) {
    if (!ev.startsAt || ev.startsAt <= now || ev.startsAt - now > 24 * 3600 * 1000) continue;
    for (const r of rsvps[rsvpKey(ev.id, ev.nextDate)] || []) {
      if (r.reminded || r.walkin || !r.email || (r.at || 0) > ev.startsAt - 24 * 3600 * 1000) continue;
      r.reminded = true; changed = true;
      eventMail('reminder', ev, ev.nextDate, r, PUBLIC_URL);
    }
  }
  if (changed) saveRsvps();
}
const publicBase = (req) => PUBLIC_URL || ((String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http') + '://' + (req.headers['x-forwarded-host'] || req.headers.host));
const sumupFetch = (p, opts) => fetch(SUMUP_BASE + p, Object.assign({ headers: { Authorization: 'Bearer ' + SUMUP_KEY, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000) }, opts || {}));
// ----- unpaid ("dormant") tabs: closed as card at the bar but SumUp never got the payment -----
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
// Which open tab (if any) belongs to the person who owes this? Profile first, then the exact name.
function owedOpenMatch(o) {
  const names = [...new Set(state.orders.filter((x) => x.status !== 'cancelled' && !x.paid).map((x) => x.table))].filter((t) => tabFor(t).items.length);
  for (const t of names) if (o.profile && state.orders.some((x) => x.table === t && !x.paid && x.status !== 'cancelled' && x.profile === o.profile)) return t;
  for (const t of names) if (sameName(t, o.table)) return t;
  return null;
}
const owedView = () => state.owedTabs.map((o) => ({ ...o, orders: undefined, openMatch: owedOpenMatch(o) }));
function settleOwed(o, method, extra) {
  state.owedTabs = state.owedTabs.filter((x) => x !== o);
  const { owedAt, ...rest } = o;
  state.closedTabs.push({ ...rest, ...(extra || {}), closedAt: Date.now(), payMethod: method, owedFrom: { closedAt: o.closedAt, owedAt } });
  save(); broadcast('orders');
}
// ----- SumUp card-reader lookup (for the card check): list, then match to tabs closed as "Card (bar)" -----
// A reader payment can belong to a tab only if it was taken at most an hour before the tab was marked paid (or a few minutes after).
const CARD_BEFORE_MS = 60 * 60e3, CARD_AFTER_MS = 15 * 60e3;
const isBarCardTab = (t) => !t.voidedAt && t.items.length && t.payMethod === 'card' && !t.online && !t.remote;
async function sumupReaders(from, to) {
  const txns = [];
  try {
    let q = 'limit=100&order=ascending&oldest_time=' + encodeURIComponent(from.toISOString()) + '&newest_time=' + encodeURIComponent(to.toISOString());
    for (let page = 0; q && page < 20; page++) {
      const r = await sumupFetch('/v2.1/merchants/' + encodeURIComponent(SUMUP_MERCHANT) + '/transactions/history?' + q);
      if (r.status === 401 || r.status === 403) return { error: 'SumUp refused the request. The API key needs the "transactions.history" permission.', code: 'scope' };
      if (!r.ok) return { error: 'SumUp answered ' + r.status + '. Please try again.', code: 'sumup' };
      const j = await r.json();
      for (const t of j.items || []) txns.push(t);
      const nx = (j.links || []).find((l) => l.rel === 'next');
      q = nx && nx.href ? String(nx.href).replace(/^[^?]*\?/, '') : '';
    }
  } catch { return { error: 'Could not reach SumUp. Please try again.', code: 'sumup' }; }
  const readers = txns.filter((t) => t.type === 'PAYMENT' && t.payment_type === 'POS' && (t.status === 'SUCCESSFUL' || t.status === 'REFUNDED') && t.currency === PAY_CUR)
    .map((t) => ({ code: t.transaction_code, cents: Math.round(Number(t.amount) * 100), at: Date.parse(t.timestamp), status: t.status, mode: t.entry_mode || '', desc: String(t.product_summary || '').slice(0, 120), used: false }))
    .filter((t) => Number.isFinite(t.at) && Number.isFinite(t.cents));
  return { readers };
}
// The one rule for taking card payments at the bar (closing a tab, settling an unpaid tab): SumUp must show a card-reader payment of exactly this amount,
// not already used by another tab. If SumUp cannot be asked at all (offline, key without permission) the payment goes through and the bar is told.
async function sumupGate(total, table) {
  if (!(total > 0) || !sumupOn()) return { sumup: null, code: '' };
  const got = await sumupReaders(new Date(Date.now() - CARD_BEFORE_MS - 3600e3), new Date(Date.now() + 3600e3));
  if (got.error) return { sumup: { result: 'error', error: got.error }, code: '' };
  const probe = { id: '_closing', table, total, closedAt: Date.now() };
  const prior = state.closedTabs.filter((t) => isBarCardTab(t) && t.closedAt >= probe.closedAt - CARD_BEFORE_MS - 3600e3).sort((a, b) => a.closedAt - b.closedAt);
  const mm = matchCardTabs([...prior, probe], got.readers).get(probe);
  if (!mm) return { blocked: true };
  return { sumup: { result: 'found', code: mm.code }, code: mm.code };
}
// Tabs already confirmed keep their payment; the rest are matched in closing order by same amount and nearest time
// (the card is usually taken just before the tab is marked paid, up to a day earlier if the tab is closed next morning).
const nameIn = (text, name) => { const n = (v) => String(v).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); const a = n(text), b = n(name); return !!b && (' ' + a + ' ').includes(' ' + b + ' '); };
function matchCardTabs(tabs, readers) {
  const hit = new Map();
  let changed = false;
  for (const t of tabs) {
    if (!t.sumupCode) continue;
    const x = readers.find((r) => r.code === t.sumupCode);   // one card payment can cover several tabs (open tab plus unpaid ones paid together)
    if (x) { x.used = true; hit.set(t, x); }
  }
  for (const t of tabs) {
    if (hit.has(t)) continue;
    const cents = Math.round(t.total);
    let best = null;
    for (const x of readers) {
      if (x.used || x.cents !== cents) continue;
      const dt = t.closedAt - x.at;
      if (dt < -CARD_AFTER_MS || dt > CARD_BEFORE_MS) continue;
      // Same amount and time window: a payment whose SumUp description names this tab wins; otherwise the nearest in time.
      const named = (r) => !!(r.desc && t.table && nameIn(r.desc, t.table));
      if (!best || (named(x) && !named(best)) || (named(x) === named(best) && Math.abs(dt) < Math.abs(t.closedAt - best.at))) best = x;
    }
    if (best) { best.used = true; hit.set(t, best); if (t.sumupCode !== best.code) { t.sumupCode = best.code; changed = true; } }
  }
  if (changed) save();
  return hit;
}
function prunePayChecks() {
  const now = Date.now();
  for (const [k, v] of Object.entries(state.payChecks)) if ((v.done && now - v.createdAt > 3 * 86400e3) || (!v.done && now - v.createdAt > 24 * 3600e3)) delete state.payChecks[k];
}
// Ask SumUp for the real status and, only if it is PAID for exactly the tab total, close the tab as Card.
// Anything odd (tab changed, drinks added, tab already closed) is NOT closed: it raises an alert for the bar instead.
// Paid event registration: confirm with SumUp, then (and only then) add the person to the guest list.
async function finalizeEventPay(p) {
  if (payBusy.has(p.ref)) return 'pending';
  payBusy.add(p.ref);
  try {
    const r = await sumupFetch('/v0.1/checkouts/' + encodeURIComponent(p.id));
    if (!r.ok) return 'pending';
    const c = await r.json();
    if (c.status === 'FAILED') return 'failed';
    if (c.status !== 'PAID') return 'pending';
    if (p.done) return p.result;
    const tx = (c.transactions || []).find((t) => t && (t.status === 'SUCCESSFUL' || t.transaction_code));
    const code = tx && tx.transaction_code ? String(tx.transaction_code) : '';
    const paid = Math.round(Number(c.amount) * 100);
    const ev = eventsAhead().find((e) => e.id === p.eventId && e.nextDate === p.date);
    const k = rsvpKey(p.eventId, p.date), list = (rsvps[k] ||= []);
    let why = '';
    if (c.checkout_reference !== p.ref || paid !== p.amount) why = 'The paid amount did not match the checkout.';
    else if (!ev) why = 'The event is no longer open.';
    else if (list.some((x) => x.email === p.email || (p.profile && x.profile === p.profile))) why = 'This person was already registered.';
    else if (ev.max && totalCount(ev, list) + 1 + p.guests > ev.max) why = 'The event filled up before the payment completed.';
    p.done = true;
    if (!why) {
      const entry = { name: p.name, email: p.email, guests: p.guests, token: p.token, at: Date.now(), title: ev.title, time: ev.time, paid: true, paidAmount: paid, payRef: code, lang: p.lang || 'en' };
      if (p.profile) entry.profile = p.profile;
      list.push(entry); saveRsvps(); p.result = 'paid';
      eventMail('confirm', ev, p.date, entry, p.base || PUBLIC_URL);
    } else {
      state.payAlerts.push({ id: newTabId(), table: p.name + ' \u00b7 ' + ((ev && ev.title && (ev.title.en || ev.title.it)) || p.eventId), amount: paid, at: Date.now(), tx: code, why: why + ' Refund it in the SumUp app.' });
      p.result = 'review';
    }
    save(); broadcast('events'); broadcast('orders');
    return p.result;
  } finally { payBusy.delete(p.ref); }
}
// Pay for tonight's event (QR page /tonight): confirm with SumUp, then mark the person paid on the guest list.
// A guest who registered earlier without paying (same name) is marked paid; anyone else is added as a new paid guest.
const normPerson = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
async function finalizeDoorPay(p) {
  if (payBusy.has(p.ref)) return 'pending';
  payBusy.add(p.ref);
  try {
    const r = await sumupFetch('/v0.1/checkouts/' + encodeURIComponent(p.id));
    if (!r.ok) return 'pending';
    const c = await r.json();
    if (c.status === 'FAILED') return 'failed';
    if (c.status !== 'PAID') return 'pending';
    if (p.done) return p.result;
    const tx = (c.transactions || []).find((t) => t && (t.status === 'SUCCESSFUL' || t.transaction_code));
    const code = tx && tx.transaction_code ? String(tx.transaction_code) : '';
    const paid = Math.round(Number(c.amount) * 100);
    const ev = eventsAhead().find((e) => e.id === p.eventId && e.nextDate === p.date);
    const k = rsvpKey(p.eventId, p.date), list = (rsvps[k] ||= []);
    const same = list.filter((x) => normPerson(x.name) === normPerson(p.name));
    const open = same.find((x) => !x.paid);
    let why = '';
    if (c.checkout_reference !== p.ref || paid !== p.amount) why = 'The paid amount did not match the checkout.';
    else if (!ev) why = 'The event is no longer open.';
    else if (!open && same.length) why = 'This name was already paid.';
    else if (!open && ev.max && totalCount(ev, list) + p.people > ev.max) why = 'The event filled up before the payment completed.';
    p.done = true;
    if (!why) {
      if (open) { open.paid = true; open.paidAmount = paid; open.payRef = code; open.door = true; open.guests = Math.max(open.guests || 0, p.people - 1); if (p.email && !open.email) open.email = p.email; if (p.profile && !open.profile) open.profile = p.profile; }
      else list.push({ name: p.name, email: p.email || '', ...(p.profile ? { profile: p.profile } : {}), guests: p.people - 1, token: crypto.randomBytes(12).toString('hex'), at: Date.now(), title: ev.title, time: ev.time, paid: true, paidAmount: paid, payRef: code, door: true, lang: p.lang || 'en' });
      saveRsvps(); p.result = 'paid';
      if (p.email) eventMail('receipt', ev, p.date, { name: p.name, email: p.email, lang: p.lang, guests: p.people - 1, paid: true, paidAmount: paid, payRef: code }, PUBLIC_URL);
      // a signed-in customer who gave an email: keep it on their profile (never overwrite one, never reuse another profile's address)
      if (!p.profile && p.email && !profiles[p.profile]) {
        const np = profileFromPay(p);
        if (np) { p.profile = np.id; p.newProfile = { id: np.id, token: np.token, name: np.name, init: np.init }; for (const x of rsvps[k] || []) if (x.payRef === code && !x.profile) x.profile = np.id; saveRsvps(); }
      }
      const pr = p.profile && profiles[p.profile];
      if (pr && p.email && !pr.email && !Object.values(profiles).some((x) => x.id !== pr.id && x.email === p.email && !x.pendingDeletion)) { pr.email = p.email; saveProfiles(); }
    } else {
      state.payAlerts.push({ id: newTabId(), table: p.name + ' \u00b7 ' + ((ev && ev.title && (ev.title.en || ev.title.it)) || p.eventId), amount: paid, at: Date.now(), tx: code, why: why + ' Refund it in the SumUp app.' });
      p.result = 'review';
    }
    save(); broadcast('events'); broadcast('orders');
    return p.result;
  } finally { payBusy.delete(p.ref); }
}
// A guest who paid at /tonight with an email and no profile gets one (first word = first name, last word's first letter = initial).
function profileFromPay(p) {
  const words = cleanName(p.name).replace(/\s+/g, ' ').split(' ').filter(Boolean);
  const first = (words[0] || '').slice(0, 25), m = words.length > 1 ? words[words.length - 1].match(/\p{L}/u) : null;
  if (!first || !m || badName(first) || Object.keys(profiles).length >= 20000) return null;
  if (Object.values(profiles).some((x) => x.email === p.email && !x.pendingDeletion)) return null;
  let id; do { id = crypto.randomBytes(8).toString('hex'); } while (profiles[id]);
  const pr = { id, token: crypto.randomBytes(24).toString('base64url'), code: newCode(), name: first, init: m[0].toLocaleUpperCase(), email: p.email, avatar: '', createdAt: Date.now(), lastSeen: Date.now(), orders: [], lang: p.lang === 'it' ? 'it' : 'en' };
  profiles[id] = pr; saveProfiles();
  if (emailOn()) { pr.codeMails = [Date.now()]; codeMail(pr.email, pr.code, pr.lang, 'recovery').catch(() => {}); }
  return pr;
}
const payBusy = new Set();   // in-memory only, so a restart never leaves a payment stuck
// Pay-first order (customer without the QR key): the order only reaches the bar screen once SumUp says it is paid.
async function finalizeOrderPay(p) {
  if (payBusy.has(p.ref)) return 'pending';
  payBusy.add(p.ref);
  try {
    const r = await sumupFetch('/v0.1/checkouts/' + encodeURIComponent(p.id));
    if (!r.ok) return 'pending';
    const c = await r.json();
    if (c.status === 'FAILED') return 'failed';
    if (c.status !== 'PAID') return 'pending';
    if (p.done) return p.result;
    const tx = (c.transactions || []).find((t) => t && (t.status === 'SUCCESSFUL' || t.transaction_code));
    const code = tx && tx.transaction_code ? String(tx.transaction_code) : '';
    const paid = Math.round(Number(c.amount) * 100);
    p.done = true;
    if (c.checkout_reference !== p.ref || paid !== p.amount) {
      state.payAlerts.push({ id: newTabId(), table: p.table, amount: paid, at: Date.now(), tx: code, why: 'The paid amount did not match the order. Refund it in the SumUp app.' });
      p.result = 'review';
    } else {
      const before = state.orders.length;
      const order = { id: state.nextId++, table: p.table, items: p.items.map((i) => ({ ...i })), note: p.note || '', status: 'new', createdAt: Date.now(), paid: true, payRef: code, remote: !p.inVenue };
      if (p.profile && profiles[p.profile]) order.profile = p.profile;
      if (p.dk) order.dk = p.dk;
      pushOrder(order);
      for (const o of state.orders.slice(before)) { o.paid = true; o.payRef = code; o.remote = !p.inVenue; }
      const lines = new Map();
      for (const i of p.items) { const l = lines.get(i.id) || { id: i.id, name: i.name, price: i.price, qty: 0 }; l.qty += i.qty; lines.set(i.id, l); }
      state.closedTabs.push({ table: p.table, items: [...lines.values()], total: p.amount, openedAt: p.createdAt, id: newTabId(), closedAt: Date.now(), payMethod: 'card', online: true, remote: !p.inVenue, payRef: code });
      p.result = 'paid';
    }
    save(); broadcast('orders');
    return p.result;
  } finally { payBusy.delete(p.ref); }
}
async function finalizeOwedPay(p) {
  if (payBusy.has(p.ref)) return 'pending';
  payBusy.add(p.ref);
  try {
    const r = await sumupFetch('/v0.1/checkouts/' + encodeURIComponent(p.id));
    if (!r.ok) return 'pending';
    const c = await r.json();
    if (c.status === 'FAILED') return 'failed';
    if (c.status !== 'PAID') return 'pending';
    if (p.done) return p.result;
    const tx = (c.transactions || []).find((t) => t && (t.status === 'SUCCESSFUL' || t.transaction_code));
    const code = tx && tx.transaction_code ? String(tx.transaction_code) : '';
    const paid = Math.round(Number(c.amount) * 100);
    const o = state.owedTabs.find((x) => x.id === p.owedId);
    p.done = true;
    if (o && c.checkout_reference === p.ref && paid === Math.round(o.total) && paid === p.amount) { settleOwed(o, 'card', { online: true, payRef: code }); p.result = 'paid'; }
    else {
      state.payAlerts.push({ id: newTabId(), table: p.name, amount: paid, at: Date.now(), tx: code, why: (o ? 'The paid amount did not match the unpaid tab.' : 'This unpaid tab was already settled.') + ' Refund it in the SumUp app if needed.' });
      p.result = 'review';
    }
    save(); broadcast('orders');
    return p.result;
  } finally { payBusy.delete(p.ref); }
}
async function finalizePay(p) {
  if (p.done) return p.result || 'paid';
  if (p.kind === 'event') return finalizeEventPay(p);
  if (p.kind === 'door') return finalizeDoorPay(p);
  if (p.kind === 'order') return finalizeOrderPay(p);
  if (p.kind === 'owed') return finalizeOwedPay(p);
  if (payBusy.has(p.ref)) return 'pending';
  payBusy.add(p.ref);
  try {
    const r = await sumupFetch('/v0.1/checkouts/' + encodeURIComponent(p.id));
    if (!r.ok) return 'pending';
    const c = await r.json();
    if (c.status === 'FAILED') return 'failed';
    if (c.status !== 'PAID') return 'pending';
    if (p.done) return p.result;
    const tx = (c.transactions || []).find((t) => t && (t.status === 'SUCCESSFUL' || t.transaction_code));
    const code = tx && tx.transaction_code ? String(tx.transaction_code) : '';
    const paid = Math.round(Number(c.amount) * 100);
    const open = state.orders.filter((o) => o.table === p.table && !o.paid);
    const tab = tabFor(p.table);
    const drinksWaiting = open.some((o) => o.status === 'new' || o.status === 'making');
    let why = '';
    if (c.checkout_reference !== p.ref || paid !== p.amount) why = 'The paid amount did not match the checkout.';
    else if (!open.length) why = 'The tab was already closed.';
    else if (tab.total !== (p.tabAmount != null ? p.tabAmount : p.amount)) why = 'The tab changed while the customer was paying.';
    const owedNow = (p.owedIds || []).map((id) => state.owedTabs.find((o) => o.id === id)).filter(Boolean);
    if (!why && p.owedIds && (owedNow.length !== p.owedIds.length || owedNow.reduce((n, o) => n + Math.round(o.total), 0) !== p.owedAmount)) why = 'The unpaid tabs changed while the customer was paying.';
    p.done = true;
    if (!why) {
      for (const o of owedNow) settleOwed(o, 'card', { online: true, payRef: code });
      keepForFeed(open);
      state.closedTabs.push({ ...tab, id: newTabId(), closedAt: Date.now(), payMethod: 'card', online: true, tabPay: true, payRef: code });
      if (drinksWaiting) { for (const o of open) { o.paid = true; if (code) o.payRef = code; } }   // still in the queue: keep them there (marked PAID) so the drinks get made
      else state.orders = state.orders.filter((o) => o.table !== p.table);
      p.result = 'paid';
    } else {
      state.payAlerts.push({ id: newTabId(), table: p.table, amount: paid, at: Date.now(), tx: code, why });
      p.result = 'review';
    }
    save(); broadcast('orders');
    return p.result;
  } finally { payBusy.delete(p.ref); }
}
function prunePaidOrders() {
  const before = state.orders.length;
  const gone = state.orders.filter((o) => o.paid && o.status === 'served' && Date.now() - o.createdAt > 3 * 3600e3);
  if (gone.length) keepForFeed(gone);   // the tally still counts them
  state.orders = state.orders.filter((o) => !gone.includes(o));
  if (state.orders.length !== before) save();
}
prunePaidOrders();
if (emailOn()) { setTimeout(() => sendReminders().catch(() => {}), 20000).unref(); setInterval(() => sendReminders().catch(() => {}), 10 * 60 * 1000).unref(); }
if (sumupOn()) setInterval(() => { prunePaidOrders(); for (const p of Object.values(state.payChecks)) if (!p.done && Date.now() - p.createdAt < 2 * 3600e3) finalizePay(p).catch(() => {}); }, 60000).unref();
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 50_000) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); } });
  });
}
// Behind a hosting proxy (DigitalOcean etc.) set TRUST_PROXY=1 so limits apply per visitor, not per proxy.
const clientIp = (req) => {
  if (process.env.TRUST_PROXY) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1];
  }
  return req.socket.remoteAddress || '';
};
const pinFails = new Map();
const pinLocked = (ip) => (pinFails.get(ip) || []).filter((t) => Date.now() - t < 10 * 60 * 1000).length >= 10;
const pinOk = (given) => {
  const a = Buffer.from(String(given || '')), b = Buffer.from(PIN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const isBar = (req) => {
  if (!PIN) return true;
  const ip = clientIp(req);
  if (pinLocked(ip)) return false;
  if (pinOk(req.headers['x-bar-pin'])) return true;
  const recent = (pinFails.get(ip) || []).filter((t) => Date.now() - t < 10 * 60 * 1000);
  recent.push(Date.now()); pinFails.set(ip, recent);
  return false;
};

// ----- owner-only costs and margins (needs OWNER_PIN; bar PIN alone never opens it) -----
const ownerFails = new Map();
const ownerLocked = (ip) => (ownerFails.get(ip) || []).filter((t) => Date.now() - t < 10 * 60 * 1000).length >= 5;
function ownerOk(req) {
  if (!OWNER_PIN) return false;
  const ip = clientIp(req);
  if (ownerLocked(ip)) return false;
  const a = Buffer.from(String(req.headers['x-owner-pin'] || '')), b = Buffer.from(OWNER_PIN);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  const recent = (ownerFails.get(ip) || []).filter((t) => Date.now() - t < 10 * 60 * 1000);
  recent.push(Date.now()); ownerFails.set(ip, recent);
  return false;
}
let costs = readJson(COSTS_FILE, {});
if (!costs || typeof costs !== 'object' || Array.isArray(costs)) costs = {};
if (!Array.isArray(costs.ingredients)) costs.ingredients = [];
if (!costs.itemCosts || typeof costs.itemCosts !== 'object') costs.itemCosts = {};
costs.settings = Object.assign({ vat: 10, spill: 5, topMl: 100, daysPerWeek: 6, neatMl: 40, rocksMl: 40 }, costs.settings || {});
if (!Array.isArray(costs.running)) costs.running = [];
const FREQ_PER_MONTH = { weekly: 52 / 12, monthly: 1, bimonthly: 0.5, quarterly: 1 / 3, yearly: 1 / 12 };
const RUN_CATS = ['People', 'Premises', 'Admin and licences', 'Other'];
const r2 = (n) => Math.round(n * 100) / 100;
function runningReport() {
  const items = costs.running.map((c) => Object.assign({}, c, { month: r2(c.amount * (FREQ_PER_MONTH[c.freq] || 1)) }));
  const total = items.reduce((a, c) => a + c.month, 0), days = costs.settings.daysPerWeek || 6;
  const groups = RUN_CATS.map((cat) => { const list = items.filter((c) => c.category === cat); return { category: cat, month: r2(list.reduce((a, c) => a + c.month, 0)), items: list }; }).filter((g) => g.items.length);
  return { items, groups, month: r2(total), day: r2(total * 12 / (52 * days)), daysPerWeek: days, categories: RUN_CATS };
}
const saveCosts = () => writeJson(COSTS_FILE, costs);
const ING_ALIAS = { 'dry prosecco': 'prosecco', 'tonic water': 'tonic', 'mint leaves on a sprig': 'mint leaves', 'sugar cube': 'sugar cube', 'brown sugar cube': 'sugar cube' };
const ingKey = (n) => { const k = String(n || '').toLowerCase().replace(/\(.*$/, '').replace(/\s+/g, ' ').trim(); return ING_ALIAS[k] || k; };
const num = (v, lo, hi) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
// Turn a recipe line quantity into { amount, unit } or null (skip). "Top" uses the top-up setting.
function lineAmount(l) {
  const q = String(l.q || '').toLowerCase().trim(), n = String(l.n || '').toLowerCase();
  if (!q || q === 'optional' || /optional/.test(n)) return null;
  if (q === 'top') return { amount: costs.settings.topMl, unit: 'ml' };
  if (q === 'rinse') return { amount: 3, unit: 'ml' };
  let m = q.match(/^([\d.]+)\s*ml$/); if (m) return { amount: +m[1], unit: 'ml' };
  m = q.match(/^([\d.]+)\s*dash/); if (m) return { amount: +m[1], unit: 'ml' };
  m = q.match(/^([\d.]+)\s*drops?/); if (m) return { amount: +m[1] * 0.05, unit: 'ml' };
  if (/pinch/.test(q)) return null;
  m = q.match(/^([\d.]+)(?:\s*-\s*([\d.]+))?$/); if (m) return { amount: m[2] ? (+m[1] + +m[2]) / 2 : +m[1], unit: 'pc' };
  return null;
}
// Starting estimates (Italian wholesale, mid-range, ex-IVA). Used only until the owner saves a real price for an ingredient.
const EST = {
  'vodka': [1000, 13], 'gin': [1000, 23.7, 'Metro 5 Dec'], 'basil-infused gin': [1000, 20], 'pepper-infused vodka': [1000, 14], 'lemon vodka': [1000, 14], 'vodka or gin': [1000, 14],
  'rum': [700, 15], 'tequila': [700, 20], 'reposado tequila': [700, 26], 'mezcal': [700, 35], 'bourbon': [1000, 19.5, 'Metro 5 Dec'], 'rye': [700, 27], 'scotch': [700, 20], 'cognac': [700, 30], 'cachaça': [700, 12],
  'aperol': [1000, 13], 'campari': [1000, 16], 'sweet vermouth': [1000, 11], 'red vermouth': [1000, 11], 'bianco vermouth': [1000, 10], 'dry vermouth': [1000, 10], 'carpano dry': [1000, 13],
  'triple sec': [700, 10], 'luxardo': [700, 26], 'amaretto': [700, 14], 'st. germain': [700, 30], 'amaro nonino': [700, 30], 'absinthe': [700, 25], 'prosecco': [750, 6],
  'angostura': [200, 15], "peychaud's bitters": [148, 16], 'bittermens grapefruit bitters': [150, 18], 'bitters': [200, 15],
  'lemon juice': [1000, 5], 'lime juice': [1000, 5], 'pineapple juice': [1000, 2.5], 'grapefruit juice': [1000, 2.5], 'simple syrup': [1000, 1],
  'coconut syrup': [700, 10], 'papaya or strawberry syrup': [700, 10], 'honey syrup': [700, 10], 'demerara syrup': [700, 10], 'agave syrup': [250, 4.5],
  'ginger beer': [4800, 22], 'tonic': [4800, 16], 'club soda': [4800, 12], 'soda': [4800, 12], 'cola': [4800, 14], 'lemon soda': [4800, 14],
  'jim beam rye': [700, 20], 'bulleit bourbon': [700, 28], 'jameson': [700, 20], 'akashi': [700, 35], 'nobushi': [700, 38], 'tenjaku': [700, 40], 'yamazakura': [700, 40],
  'michel couvreur': [700, 65], 'caol ila moch': [700, 40], 'smokey joe': [700, 30], 'laphroaig': [700, 38], 'havana club esp.': [700, 16], 'courvoisier vs': [700, 28], 'stravecchio': [700, 15],
  'casamigos': [700, 45], 'espolon reposada': [700, 28], 'patron silver': [700, 45], 'belvedere': [700, 35], 'grey goose': [700, 38],
  'egg white': [30, 0.3], 'lime wedges': [100, 4], 'mint leaves': [40, 1], 'sugar cube': [1000, 2.5],
};
// Starting estimates for items without a recipe: what you pay and how many servings it makes. Replaced when the owner saves a real cost.
const PURCHASE_EST = {
  'wine-red': [5.5, 5], 'wine-white': [1.65, 5], 'wine-prosecco': [3.99, 6],
  'draft-guinness': [120, 75], 'draft-pilsner-lager-large': [32.4, 50], 'draft-pilsner-lager-small': [32.4, 100], 'draft-lagunitas-ipa-large': [70, 50], 'draft-lagunitas-ipa-small': [70, 100],
  'bottled-imported-beers-various': [1.6, 1],
  'soda-coca-cola': [0.6, 1], 'soda-coca-cola-zero': [0.55, 1], 'soda-limonata': [0.6, 1], 'soda-limonata-zero': [0.6, 1], 'soda-ginger-beer': [0.9, 1],
  'soda-still-water': [0.25, 1], 'soda-sparkling-water': [0.25, 1], 'soda-tea': [0.15, 1], 'soda-coffee': [0.25, 1],
  'snack-french-fries': [6.99, 16], 'snack-onion-rings': [1, 1], 'snack-chicken-wings': [6.75, 4], 'snack-chicken-nuggets-8-pcs': [1.1, 1], 'snack-extra-sauce': [0.08, 1],
};
// Neat and rocks items cost one pour of the named spirit; the spirit's bottle price lives in Ingredient prices.
const withDerived = (it) => {
  const w = withRecipe(it); if (w.recipe) return w;
  const nm = typeof it.name === 'string' ? it.name : (it.name && (it.name.en || it.name.it)) || '';
  const m = nm.match(/^(.*?)\s*\((neat|rocks)\)\s*$/i);
  if (!m) return w;
  const ml = m[2].toLowerCase() === 'neat' ? costs.settings.neatMl : costs.settings.rocksMl;
  return { ...w, recipe: { lines: [{ n: m[1].trim(), q: ml + ' ml' }] } };
};
function ingredientList() {
  const have = new Map(costs.ingredients.map((i) => [i.key, i]));
  const seen = new Map();
  for (const it of menu.map(withDerived)) for (const l of (it.recipe && it.recipe.lines) || []) {
    const a = lineAmount(l); if (!a) continue;
    const k = ingKey(l.n); if (!k) continue;
    if (!seen.has(k)) seen.set(k, { key: k, name: String(l.n).replace(/\s*\(.*$/, '').trim(), unit: a.unit, used: 0 });
    seen.get(k).used++;
  }
  const out = [];
  for (const [k, d] of seen) { const e = EST[k], base = { key: k, name: d.name, unit: d.unit, size: null, price: null, used: d.used };
    if (e && !have.has(k)) { base.size = e[0]; base.price = e[1]; base.est = true; if (e[2]) base.src = e[2]; }
    out.push(Object.assign(base, have.get(k) || {}, { used: d.used, hasEst: !!e })); }
  for (const [k, i] of have) if (!seen.has(k)) out.push(Object.assign({ used: 0 }, i));
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
// The bartenders' daily goal: break-even sales per opening day (from the owner's costs; only this one figure and today's progress leave the owner area).
let goalCache = { at: 0, needed: 0 };
function goalNeeded() {   // break-even sales per opening day, in cents (0 when no costs are set up)
  if (Date.now() - goalCache.at > 60000) { let n = 0; try { const be = costReport().breakEven; n = be ? Math.round(be.needed * 100) : 0; } catch {} goalCache = { at: Date.now(), needed: n }; }
  return goalCache.needed;
}
function dayGoal() {
  if (!goalNeeded()) return null;
  const today = dayKey(Date.now());
  let sold = 0;
  // Orders paid online sit in a closed tab; if the bar cancels them (refund), take them back out of the goal.
  const cancelledPaid = new Map();
  for (const o of state.orders) if (o.paid && o.payRef && o.status === 'cancelled') cancelledPaid.set(o.payRef, (cancelledPaid.get(o.payRef) || 0) + sub(o.items));
  for (const t of state.closedTabs) if (!t.voidedAt && t.items.length && dayKey(t.closedAt) === today) sold += Math.max(0, t.total - (t.payRef ? cancelledPaid.get(t.payRef) || 0 : 0));
  for (const t of [...new Set(state.orders.filter((o) => o.status !== 'cancelled').map((o) => o.table))].map(tabFor)) if (t.items.length) sold += t.total;
  const tickets = paidTickets(today, today).reduce((n, x) => n + x.amount, 0);
  return { needed: goalCache.needed, sold, tickets };
}
function costReport() {
  const st = costs.settings, ings = new Map(ingredientList().map((i) => [i.key, i]));
  const net = (c) => c / 100 / (1 + st.vat / 100);
  const items = menu.map(withDerived).map((it) => {
    let raw = costs.itemCosts[it.id], pe = null;
    if (raw === undefined && PURCHASE_EST[it.id] && !(it.recipe && it.recipe.lines && it.recipe.lines.length)) { raw = { price: PURCHASE_EST[it.id][0], portions: PURCHASE_EST[it.id][1] }; pe = true; }
    const pack = raw && typeof raw === 'object' && raw.portions > 0 ? raw : null;
    const manual = pack ? pack.price / pack.portions : raw;
    let cost = null, parts = [], missing = [], source = 'none';
    if (Number.isFinite(manual)) { cost = manual; source = 'manual'; }
    else if (it.recipe && it.recipe.lines && it.recipe.lines.length) {
      source = 'recipe'; cost = 0;
      for (const l of it.recipe.lines) {
        const a = lineAmount(l); if (!a) continue;
        const ing = ings.get(ingKey(l.n));
        if (!ing || !(ing.price > 0) || !(ing.size > 0)) { missing.push(String(l.n).replace(/\s*\(.*$/, '').trim()); continue; }
        const c = ing.price / ing.size * a.amount; cost += c;
        parts.push({ est: !!ing.est, n: String(l.n).replace(/\s*\(.*$/, '').trim(), q: a.unit === 'ml' ? Math.round(a.amount * 10) / 10 + ' ml' : a.amount + ' pc', c: Math.round(c * 100) / 100 });
      }
      if (missing.length) cost = null;
    }
    const price = it.price / 100, nt = net(it.price);
    const withSpill = cost == null ? null : cost * (1 + st.spill / 100);
    return { id: it.id, name: typeof it.name === 'string' ? it.name : ((it.name && (it.name.en || it.name.it)) || it.id), category: it.category, price, net: Math.round(nt * 100) / 100, cost: withSpill == null ? null : Math.round(withSpill * 100) / 100,
      profit: withSpill == null ? null : Math.round((nt - withSpill) * 100) / 100, margin: withSpill == null || nt <= 0 ? null : Math.round((nt - withSpill) / nt * 1000) / 10,
      source, estimated: parts.some((p) => p.est), manual: Number.isFinite(manual) ? r2(manual) : null, pack: pack ? { price: pack.price, portions: pack.portions, est: !!pe } : null, hasRecipe: !!(it.recipe && it.recipe.lines && it.recipe.lines.length), parts, missing };
  });
  const running = runningReport();
  // Break-even: opening-day running costs ÷ gross margin. The margin is weighted by what was really sold in the last 60 days
  // (closed tabs); without usable sales it is the plain average of the menu margins.
  const byId = new Map(items.map((i) => [i.id, i])), qty = new Map(), since = Date.now() - 60 * 86400000;
  for (const t of state.closedTabs) if (!t.voidedAt && t.closedAt >= since) for (const i of t.items || []) qty.set(i.id, (qty.get(i.id) || 0) + (i.qty || 0));
  let wNet = 0, wProfit = 0, covered = 0;
  for (const [id, q] of qty) { const it = byId.get(id); if (it && it.margin != null && it.net > 0) { wNet += it.net * q; wProfit += it.profit * q; covered++; } }
  let margin = null, basis = 'sales';
  if (wNet > 0) margin = wProfit / wNet;
  else { const m = items.filter((i) => i.margin != null); if (m.length) { margin = m.reduce((n, i) => n + i.margin, 0) / m.length / 100; basis = 'menu'; } }
  const breakEven = margin > 0 && running.day > 0 ? { margin: Math.round(margin * 1000) / 10, basis, covered, net: r2(running.day / margin), needed: r2(running.day / margin * (1 + st.vat / 100)) } : null;
  return { settings: st, ingredients: ingredientList(), items, running, breakEven };
}

// ----- customer profiles (optional): name, picture, recovery code and order history; no password, no email -----
let profiles = readJson(PROFILES_FILE, {});
if (!profiles || typeof profiles !== 'object' || Array.isArray(profiles)) profiles = {};
const saveProfiles = () => writeJson(PROFILES_FILE, profiles);
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no I, O, 0 or 1
const newCode = () => {   // 6 digits; falls back to the long form if the short ones run out
  const short = Object.keys(profiles).length < 900000;
  for (;;) {
    let shown;
    if (short) shown = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    else { let c = ''; const b = crypto.randomBytes(8); for (let i = 0; i < 8; i++) c += CODE_ALPHABET[b[i] % 32]; shown = 'SURF-' + c.slice(0, 4) + '-' + c.slice(4); }
    if (!Object.values(profiles).some((p) => p.code === shown)) return shown;
  }
};
const normCode = (v) => {
  const raw = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^\d{6}$/.test(raw)) return raw;
  let c = raw.startsWith('SURF') ? raw.slice(4) : raw;
  return c.length === 8 ? 'SURF-' + c.slice(0, 4) + '-' + c.slice(4) : '';
};
// A member counts as having a history if any order (open, served or logged) is linked to them.
const hasOrders = (p) => (p.orders || []).length > 0 || state.orders.some((o) => o.profile === p.id);
const profileFrom = (req) => {
  const h = String(req.headers['x-profile'] || '');
  const i = h.indexOf('.');
  if (i < 1) return null;
  const p = profiles[h.slice(0, i)];
  if (!p || p.pendingDeletion) return null; // pending deletion: the phone no longer has access
  const a = keyHash(h.slice(i + 1)), b = keyHash(p.token);
  return crypto.timingSafeEqual(a, b) ? p : null;
};
const profileView = (p) => ({ name: p.name, init: p.init, email: p.email || '', lang: p.lang === 'it' ? 'it' : p.lang === 'en' ? 'en' : '', avatar: p.avatar ? '/uploads/' + p.avatar : '', code: p.code, share: p.share === true, createdAt: p.createdAt, orders: (p.orders || []).slice().reverse(), loyalty: loyaltyView(p) });
const codeFails = new Map(), mailAsks = new Map(), mailCodes = new Map();   // email sign-in: asks per address/ip, and the pending one-time codes
setInterval(() => { const n = Date.now(); for (const [k, v] of mailCodes) if (v.exp < n) mailCodes.delete(k); for (const [k, v] of mailAsks) if (!v.some((t) => n - t < 15 * 60 * 1000)) mailAsks.delete(k); }, 5 * 60 * 1000).unref();
const codeLocked = (ip) => (codeFails.get(ip) || []).filter((t) => Date.now() - t < 15 * 60 * 1000).length >= 5;
const dropAvatar = (p) => {
  if (!p.avatar) return;
  try { fs.unlinkSync(path.join(UPLOAD_DIR, p.avatar)); } catch {}
  storage.deleteFile('uploads/' + p.avatar).catch(() => {});
  p.avatar = '';
};
// Event registrations that belong to a profile. Kept per registration (rsvps.json), so past events stay listed.
const unlinkRsvps = (id) => { let n = 0; for (const list of Object.values(rsvps)) for (const r of list) if (r.profile === id) { delete r.profile; n++; } if (n) saveRsvps(); };
const profileRegistrations = (id, liveMap) => {
  const today = dayKey(Date.now()), live = liveMap || new Map(upcomingEvents().map((e) => [e.id, e]));
  const out = [];
  for (const [k, list] of Object.entries(rsvps)) {
    const i = k.lastIndexOf('|'); const eventId = k.slice(0, i), date = k.slice(i + 1);
    for (const r of list) if (r.profile === id) {
      const ev = live.get(eventId);
      out.push({ eventId, date, title: (ev && ev.title) || r.title || eventId, time: (ev && ev.time) || r.time || '', location: (ev && ev.location) || '', guests: r.guests || 0, at: r.at || 0, past: date < today });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
};
const purgeProfiles = () => {   // privacy: profiles nobody has used for a year are deleted
  const cutoff = Date.now() - 365 * 24 * 3600 * 1000;
  let n = 0;
  for (const [id, p] of Object.entries(profiles)) if ((p.lastSeen || p.createdAt || 0) < cutoff) { dropAvatar(p); unlinkRsvps(id); delete profiles[id]; n++; }
  if (n) saveProfiles();
};
purgeProfiles();
setInterval(purgeProfiles, 24 * 3600 * 1000).unref();
// ----- Voyage to Surf Ventura (the long game) and the crew's requests (tonight's game). Every served paid item adds VOYAGE_KM to the voyage; a night's crew
// is fed by the whole room: every served drink or snack counts, one crew member is fed per eighth of tonight's target, and reaching the target gives everyone who ordered tonight, with a profile, one bonus loyalty stamp.
const VOYAGE_KM = Math.max(1, Number(process.env.VOYAGE_KM_PER_ITEM) || 4);
const VOYAGE_PORTS = [['San Diego', 0], ['Cabo', 1300], ['Panama Canal', 4800], ['Havana', 6400], ['Barbados', 9000], ['Tenerife', 13800], ['Barcelona', 16000], ['Surf Ventura', 16800]];   // Captain Josh's cousin Vinny sails from San Diego to the bar in Florence (rough straight-line km)
const PAL_LEVELS = [3, 8, 15, 25];   // drinks ordered tonight that bring Pal's four merrier looks (changeable in the admin)
const paintLevels = () => { const l = state.paint && state.paint.levels; return Array.isArray(l) && l.length === 4 && l.every((n, i) => Number.isInteger(n) && n >= 1 && (!i || n > l[i - 1])) ? l : PAL_LEVELS; };
const nightKey = (ts) => { const o = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ts - 5 * 3600e3)).forEach((p) => { o[p.type] = p.value; }); return o.year + '-' + o.month + '-' + o.day; };   // a night runs until 5 am, so a late painting stays on the date the evening started
const paintingsView = () => state.paintings.slice().sort((a, b) => b.at - a.at).map((p) => ({ id: p.id, date: p.date, mode: p.mode, drinks: p.drinks, level: p.level, at: p.at, sealed: !!p.sealed, prog: p.prog || 0, photo: p.photo || '', colors: p.colors || null, url: '/uploads/' + p.file }));
const paintView = () => ({ levels: paintLevels(), on: !!(state.paint && state.paint.on && !state.paint.spot), spot: !!(state.paint && state.paint.spot), saveReq: Number(state.paint && state.paint.saveReq) || 0, resetReq: Number(state.paint && state.paint.resetReq) || 0, glasses: !(state.paint && state.paint.glasses === false), image: state.paint && state.paint.image ? '/uploads/' + state.paint.image : '', drinks: Math.max(0, Math.floor(Number(state.paint && state.paint.drinks) || 0)), collective: !!(state.paint && state.paint.on && state.paint.collective), colors: (state.paint && state.paint.colors) || {}, last: state.paint && state.paint.last ? state.paint.last : null, recent: (state.paint && state.paint.recent) || [], doodleSeq: Number(state.paint && state.paint.doodleSeq) || 0, doodleRm: Number(state.paint && state.paint.doodleRm) || 0, splashSeq: Number(state.paint && state.paint.splashSeq) || 0, splashRm: Number(state.paint && state.paint.splashRm) || 0 });   // drinks ordered since Paint night was switched on: Pal gets merrier with every one
// ----- Pal's life: where he is (a daily routine on bar time, or the studio whenever Paint night is on), what he says, and his diary (/pal)
const PAL_MOODS = ['Sober', 'Rosy', 'Tipsy', 'Merry', 'Legless'];
const palLevelOf = (drinks) => paintLevels().filter((n) => drinks >= n).length;
const PAL_SCHEDULE = [[0, 'back'], [9, 'cafe'], [11, 'ponte'], [14, 'back'], [17, 'bar'], [19, 'studio'], [23, 'roof']];   // [hour the stop starts (bar time), place]
const PAL_PLACES = {
  studio: { name: 'The Studio', doing: 'Painting at his easel', diary: 'Opened the studio. Beret on, brush in hand.', say: ['Hic! That Spritz orange is my favorite orange.', 'Every drink is a color. Order something bold!', 'I paint what you drink. No pressure.'] },
  work: { name: 'At Work', doing: 'At work, painting what you order', diary: 'Clocked in at the bar. Beret on, brush in hand, judging the room.', say: ['I am at work. Unlike some of you, apparently.', 'Order something. I need the paint.', 'The painting does not paint itself. I do. You order.', 'Clocked in. Bruised, bandaged, and still the best artist here.'] },
  bar: { name: 'The Bar', doing: 'Watching the orders come in', diary: 'Took a stool at the bar to watch the orders come in.', say: ['An order! I felt that.', 'Someone is about to be very happy with a Spritz.', 'I am not working. I am supervising.'] },
  back: { name: 'The Back Room', doing: 'Napping in the hammock', diary: 'Back to the hammock. Beret over his eyes. Do not disturb.', say: ['Five more minutes. Zzz.', 'Zzz... orange... Zzz...', 'Shh. Genius is recharging.'] },
  cafe: { name: 'The Café', doing: 'Espresso, standing at the counter', diary: 'Espresso at the counter, standing like a local.', say: ['Cappuccino after 11? Scandalous.', 'One espresso. Then art.', 'The first coffee is a primer coat.'] },
  ponte: { name: 'Ponte Vecchio', doing: 'Painting the river', diary: 'Set up his easel on Ponte Vecchio. Tourists asked if he is a real painter.', say: ['Tourists keep asking if I am a real painter.', 'Is that a Monet? No. It is a pigeon.', 'The Arno is just blue that learned to move.'] },
  roof: { name: 'The Roof Terrace', doing: 'Stargazing with a spritz', diary: 'Climbed up to the roof terrace for a spritz and some thinking.', say: ['If a painting is painted and nobody orders... hic.', 'Is the sky a canvas? Asking for me.', 'Look at all those little dots of paint.'] }
};
const PAL_DRINK_LINE = { spz: 'A Spritz arrives. Pal splashes orange.', redwine: 'Red wine ordered. Deep red splash.', whitewine: 'White wine ordered. Straw yellow splash.', prosecco: 'Prosecco pops. Pale green splash.', beer: 'A beer. Golden splash.', cocktail: 'A cocktail. Pink splash.', rocks: 'Something on the rocks. Amber splash.', soft: 'A soft drink. Fresh green splash.', coffee: 'A coffee. Espresso brown splash.' };
const PAL_LEVEL_LINE = ['', 'Cheeks are getting rosy.', 'Drew a very wobbly stick figure.', 'Dropped his brush. Picked it up. Dropped it again.', 'Has lost the ability to stand. Keeps painting.'];
const palLog = (text) => { const last = state.palDiary[state.palDiary.length - 1]; if (last && last.text === text && Date.now() - last.at < 20 * 60e3) { last.n = (last.n || 1) + 1; last.at = Date.now(); } else state.palDiary.push({ at: Date.now(), text }); if (state.palDiary.length > 80) state.palDiary.splice(0, state.palDiary.length - 80); };
const barClock = (ms) => { const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: BAR_TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms))) p[x.type] = +x.value; return p; };
const palPlaceAt = (hour) => { let r = 'back'; for (const [h, p] of PAL_SCHEDULE) if (hour >= h) r = p; return r; };
const palView = () => {
  const now = Date.now(), c = barClock(now), pv = paintView();
  const on = pv.on, open = orderingOpen() && !pv.spot, place = open ? 'work' : on ? 'studio' : palPlaceAt(c.hour);
  const lv = on ? palLevelOf(pv.drinks) : 0;
  const next = on ? paintLevels()[lv] : null;
  const info = PAL_PLACES[place];
  const sayList = info.say; const say = sayList[(c.hour + new Date(now).getUTCDate()) % sayList.length];
  const doing = place === 'work' ? (pv.collective ? 'At work, painting Collective Color' : 'At work, hosting Paint Night') : place === 'studio' ? (on ? (pv.collective ? 'Painting Collective Color' : 'Painting on Paint Night') : 'Practicing by himself') : info.doing;
  const midnight = now - ((c.hour * 60 + c.minute) * 60 + c.second) * 1000;
  const entries = state.palDiary.filter((e) => now - e.at < 20 * 3600e3).map((e) => ({ at: e.at, text: e.n > 1 ? e.text + ' \u00d7' + e.n : e.text }));
  for (const [h, p] of PAL_SCHEDULE) if (h <= c.hour && !(p === 'studio' && on) && !(open && (p === 'studio' || p === 'bar'))) entries.push({ at: midnight + h * 3600e3, text: PAL_PLACES[p].diary });
  entries.sort((a, b) => b.at - a.at);
  const diary = entries.slice(0, 14).map((e) => { const t = barClock(e.at); return { time: String(t.hour).padStart(2, '0') + ':' + String(t.minute).padStart(2, '0'), text: e.text }; });
  return { hour: c.hour, minute: c.minute, work: open, place, name: info.name, doing, say, schedule: PAL_SCHEDULE, places: Object.fromEntries(Object.entries(PAL_PLACES).map(([k, v]) => [k, { name: v.name, doing: v.doing }])), paint: { on, collective: on && pv.collective, drinks: on ? pv.drinks : 0, level: lv, mood: PAL_MOODS[lv], next: next ? Math.max(0, next - pv.drinks) : null, colors: on ? pv.colors : {} }, diary };
};
const VOYAGE_ON = process.env.VOYAGE_ON === '1';   // Vinny's voyage, the map and Crew night are switched off for now (set VOYAGE_ON=1 to bring them back); the km keep adding up quietly underneath
const crewLive = () => !!(state.crew && state.crew.on && !state.crew.ended && Date.now() - state.crew.startedAt < 16 * 3600e3);
const CREW_TARGET = Math.max(8, Math.floor(Number(process.env.CREW_TARGET)) || 55);   // orders the room serves tonight to sail Vinny the goal distance
const crewCount = (c) => Object.values((c && c.served) || {}).reduce((t, r) => t + (r.k || 0), 0);
const crewView = () => {
  if (!VOYAGE_ON) return { on: false };
  const c = state.crew;
  if (!c || !c.on) return { on: false };
  const target = Math.max(8, Math.floor(c.target) || CREW_TARGET), count = crewCount(c);
  return { on: true, live: crewLive(), ended: !!c.ended || !crewLive(), target, count, km: count * VOYAGE_KM, goalKm: target * VOYAGE_KM, left: Math.max(0, target - count), cleared: !!c.cleared, stamps: Object.keys(c.stamped || {}).length, last: c.last || null };
};
const voyageEta = (v) => {   // pace over the last 28 days: km per night the bar sails, and how many nights a day it sails
  const today = dayKey(Date.now()), from = dayKey(Date.now() - 27 * 86400e3);
  const ks = Object.keys(v.days || {}).filter((k) => k >= from && k <= today && v.days[k] > 0).sort();
  if (ks.length < 3) return null;   // not enough nights yet to estimate
  const first = new Date(ks[0] + 'T12:00:00'), span = Math.round((new Date(today + 'T12:00:00') - first) / 86400e3) + 1;
  const total = ks.reduce((t, k) => t + v.days[k], 0);
  return { perNight: total / ks.length, rate: ks.length / Math.max(span, ks.length) };
};
let voyageDemo = null;   // set by the bar's test button so the wall plays the sailing animation once (not saved)
const voyagePlan = (v, eta) => {   // how long the whole trip takes at the pace so far, or at the crew-night goal until there are three real nights
  const end = VOYAGE_PORTS[VOYAGE_PORTS.length - 1][1], left = Math.max(0, end - v.km);
  const perNight = eta ? eta.perNight : CREW_TARGET * VOYAGE_KM, rate = eta ? eta.rate : 4.5 / 7;   // assumed: about 4 or 5 open nights a week
  const nightsLeft = Math.ceil(left / perNight), daysLeft = nightsLeft / rate;
  const done = Object.values(v.days || {}).filter((x) => x > 0).length;
  return { nightsLeft, nightsTotal: done + nightsLeft, arriveAt: left > 0 ? Math.round(Date.now() + daysLeft * 86400e3) : null, daysLeft: Math.round(daysLeft), assumed: !eta, perNight: Math.round(perNight) };
};
const voyageNights = (v) => {   // km reached at the end of each night that sailed, oldest first (anything before the first sailed night, like the head start, is the base)
  const ks = Object.keys(v.days || {}).filter((k) => v.days[k] > 0).sort(), sum = ks.reduce((t, k) => t + v.days[k], 0);
  let run = Math.max(0, v.km - sum); return ks.map((k) => Math.round((run += v.days[k])));
};
const voyageView = () => {
  if (!VOYAGE_ON) return null;
  const v = state.voyage, km = Math.floor(v.km), end = VOYAGE_PORTS[VOYAGE_PORTS.length - 1][1];
  const next = VOYAGE_PORTS.find((p) => p[1] > km) || null, prev = [...VOYAGE_PORTS].reverse().find((p) => p[1] <= km);
  const eta = voyageEta(v);
  return { km, total: end, per: VOYAGE_KM, since: v.startedAt || Date.now(), last: v.last || null, demo: voyageDemo, days: Math.max(0, Math.floor((Date.now() - (v.startedAt || Date.now())) / 86400e3)), tonight: Math.round((v.days || {})[dayKey(Date.now())] || 0), pace: eta ? { perNight: Math.round(eta.perNight), nightsPerWeek: Math.round(eta.rate * 70) / 10 } : null, plan: voyagePlan(v, eta), nights: voyageNights(v), goal: (() => { const items = state.crew && state.crew.on && !state.crew.ended ? (Math.floor(state.crew.target) || CREW_TARGET) : CREW_TARGET; return { items, km: items * VOYAGE_KM, pct: Math.round((items * VOYAGE_KM * 1000) / end) / 10 }; })(), ports: VOYAGE_PORTS.map(([name, at]) => ({ name, km: at, eta: eta && at > km ? Math.round(Date.now() + ((at - v.km) / eta.perNight / eta.rate) * 86400e3) : null })), prev: prev ? prev[0] : '', next: next ? { name: next[0], left: next[1] - km } : null, arrived: km >= end, };
};
const drinkKind = (i) => {   // what Pal holds for an item: read from the menu item's category and name (ids can be anything once the menu is edited)
  const t = (v) => (v && typeof v === 'object' ? (v.en || '') + ' ' + (v.it || '') : String(v || '')).toLowerCase();
  const m = menu.find((x) => x.id === i.id) || {}, cat = t(m.category), name = (t(m.name) + ' ' + t(i.name)).trim(), id = String(i.id || '').toLowerCase(), all = cat + ' ' + name + ' ' + id;
  if (/spritz/.test(all)) return 'spz';
  if (/soft|soda|coffee|caff|analcol|non-alc/.test(cat) || /^soft-/.test(id)) return /coffee|caff|espresso|cappuccino|\btea\b|\btè\b|\bte\b/.test(name) ? 'coffee' : 'soft';
  if (/prosecco|champagne|spumante|franciacorta|bollicine|sparkling|cava/.test(all)) return 'prosecco';
  if (/beer|birra/.test(cat) || /^beer-/.test(id)) return 'beer';
  if (/wine|vino/.test(cat) || /^wine-/.test(id)) {
    if (/white|bianco|vermentino|grigio|chardonnay|sauvignon|vernaccia|trebbiano|verdicchio|riesling|ros[eéa]|rosato|falanghina|pecorino|gavi/.test(name)) return 'whitewine';
    return 'redwine';
  }
  if (/spirit|whisk|whiskey|bourbon|\brye\b|\bshot\b|neat|on the rocks/.test(cat + ' ' + name) && !/cocktail/.test(cat)) return 'rocks';
  if (/\b(beer|birra|lager|pils|ipa|stout|ichnusa|peroni|moretti)\b/.test(name)) return 'beer';
  if (/\b(wine|vino|chianti|merlot|rosso|bianco)\b/.test(name)) return /white|bianco/.test(name) ? 'whitewine' : 'redwine';
  if (/coffee|caff|espresso|cappuccino/.test(name)) return 'coffee';
  return 'cocktail';
};
const foodKind = (i) => {   // what Pal holds for a food item
  const t = (v) => (v && typeof v === 'object' ? (v.en || '') + ' ' + (v.it || '') : String(v || '')).toLowerCase();
  const m = menu.find((x) => x.id === i.id) || {}, all = t(m.name) + ' ' + t(i.name) + ' ' + String(i.id || '').toLowerCase();
  if (/fries|patat|fritt/.test(all)) return 'fries'; if (/onion|cipoll|anelli|rings/.test(all)) return 'rings'; if (/nugget/.test(all)) return 'nuggets'; if (/wing|\bali\b/.test(all)) return 'wings';
  return 'snack';
};
const roomOrder = (o) => {
  const who = String((o.profile && profiles[o.profile] && profiles[o.profile].name) || '').trim().split(/\s+/)[0].slice(0, 20);   // first name of the profile that ordered, for Captain Josh's thanks   // keep the voyage and the crew board in step with a served order (called whenever an order's status changes)
  const v = state.voyage; v.orders = v.orders || {};
  let dirty = false;
  const paid = o.items.filter((i) => !i.free && i.price > 0);
  const n = paid.reduce((t, i) => t + i.qty, 0);
  const live = crewLive();
  if (o.status !== 'cancelled' && v.orders[o.id] === undefined && n > 0) {
    const km = n * VOYAGE_KM;
    v.orders[o.id] = km; v.km += km; dirty = true; v.last = { who, km, at: Date.now() };
    if (state.paint && state.paint.on) {   // Paint night: counts the drinks (not the food) for Pal's mood, and remembers what he should hold (drinks and food)
      const dl = paid.filter((i) => !isFoodItem(i.id));
      palSplashesInit();
      const palD0 = Number(state.paint.drinks) || 0;
      state.paint.drinks = (Number(state.paint.drinks) || 0) + dl.reduce((t, i) => t + i.qty, 0);
      { const d1 = Number(state.paint.drinks) || 0, l0 = palLevelOf(palD0), l1 = palLevelOf(d1); if (dl.length) { palLog(PAL_DRINK_LINE[drinkKind(dl[dl.length - 1])] || 'Another drink. Another splash.'); if (l1 > l0) palLog('Level up: ' + PAL_MOODS[l1] + '. ' + PAL_LEVEL_LINE[l1]); } }
      state.paint.colors = state.paint.colors || {}; for (const i of dl) { const k = drinkKind(i); state.paint.colors[k] = (state.paint.colors[k] || 0) + i.qty; }   // collective color: what the room drinks decides what Pal paints with
      { const l1 = palLevelOf(Number(state.paint.drinks) || 0); for (const [k, q] of Object.entries(dl.reduce((m, i) => { const k = drinkKind(i); m[k] = (m[k] || 0) + (Number(i.qty) || 1); return m; }, {}))) palSplashAdd(k, q); if (dl.length && l1 > palLevelOf(palD0) && l1 >= 3) palSplashAdd('sign', 1, l1); }   // one splash per kind in the order, and Pal signs his work when he reaches Merry
      const ks = paid.map((i) => (isFoodItem(i.id) ? foodKind(i) : drinkKind(i))); const its = {}; for (const i of dl) { const k = drinkKind(i); its[k] = (its[k] || 0) + (Number(i.qty) || 1); } state.paint.last = { at: Date.now(), kind: ks[ks.length - 1], items: Object.entries(its).map(([kind, qty]) => ({ kind, qty })) };   // items: how many of each drink, so a big order paints a lot state.paint.recent = (state.paint.recent || []).concat(ks).slice(-12);
    }
    v.days = v.days || {}; v.days[dayKey(Date.now())] = (v.days[dayKey(Date.now())] || 0) + km;
    const ks = Object.keys(v.orders); if (ks.length > 1500) for (const k of ks.slice(0, ks.length - 1500)) delete v.orders[k];
    if (live) state.crew.km = (state.crew.km || 0) + km;
  } else if (o.status === 'cancelled' && v.orders[o.id] !== undefined) {
    { const dk = dayKey(Date.now()); v.days = v.days || {}; if (v.days[dk]) v.days[dk] = Math.max(0, v.days[dk] - v.orders[o.id]); }
    v.km = Math.max(0, v.km - v.orders[o.id]); if (live) state.crew.km = Math.max(0, (state.crew.km || 0) - v.orders[o.id]); delete v.orders[o.id]; dirty = true;
  }
  if (live) {
    const c = state.crew; c.served = c.served || {};
    if (o.status !== 'cancelled' && !c.served[o.id] && n > 0) { c.served[o.id] = { k: n, pr: o.profile || '' }; dirty = true; c.last = { type: 'order', at: Date.now(), ...(who ? { who } : {}) }; }
    else if (o.status === 'cancelled' && c.served[o.id]) { delete c.served[o.id]; dirty = true; }
    if (dirty) {
      if (!c.cleared && crewCount(c) >= Math.max(8, Math.floor(c.target) || CREW_TARGET)) {   // the target is reached: a bonus stamp for everyone who ordered tonight
        c.cleared = true; c.last = { type: 'allclear', at: Date.now(), ...(who ? { who } : {}) };
      }
      if (c.cleared) {
        c.stamped = c.stamped || {};
        for (const e of Object.values(c.served)) if (e.pr && profiles[e.pr] && !c.stamped[e.pr]) { const lp = loyal(profiles[e.pr]); lp.drinks += 1; lp.orders['bonus-' + Date.now()] = 1; (lp.at = lp.at || {})[Object.keys(lp.orders).pop()] = Date.now(); c.stamped[e.pr] = 1; saveProfiles(); }   // latecomers get theirs when their order is served
      }
    }
  }
  if (dirty) { save(); broadcast('game'); }
};

// ---- Spot the difference, live on the wall: one shared co-op round. Phones join, the wall shows the round, the whole bar finds the differences together. Not saved (a restart just starts afresh).
const SPOT_SCENES = {
  harbor: ['moon', 'gull', 'stars', 'lamp', 'stripe', 'buoy', 'fish', 'bottle', 'sail', 'cloud', 'porthole', 'rope'],
  bar: ['neon', 'clock', 'lampL', 'plant', 'board', 'taps', 'cocktail', 'cat', 'greenBottle', 'stool', 'candle', 'frame'],
  florence: ['sun', 'birds', 'cross', 'windows', 'boat', 'clockT', 'cypress', 'cloudF', 'lampF', 'balloon', 'flagT', 'ribs']
};
try {   // the Florence pictures live in public/spot-florence.js (shared with the browser); read their prop ids here
  const sb = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, 'public', 'spot-florence.js'), 'utf8'), sb);
  for (const sc of sb.window.EXTRA_SCENES || []) SPOT_SCENES[sc.id] = sc.props.map((q) => q.id);
} catch (e) { console.error('spot scenes', e.message); }
const SPOT = { n: 6, lobbyMs: 12000, playMs: 100000, resultMs: 14000, kmPerPlayer: 1, kmPerDay: 3 };
let spotLive = { phase: 'idle', round: null, players: {}, result: null, lastScene: '', kmToday: { day: '', n: 0 } };
const spotActive = (now) => Object.values(spotLive.players).filter((p) => now - p.last < 9000);
// ----- Spot the Difference Night: a tournament on top of the live game. Guests join a table; every difference scores for that table; six rounds, a break halfway, double points in the last one.
const tourNew = (o) => ({ on: true, id: crypto.randomBytes(4).toString('hex'), tables: {}, round: 0, total: Math.max(1, Math.min(12, Math.floor(Number(o && o.total)) || 6)), breakAfter: Math.max(0, Math.min(11, o && o.breakAfter !== undefined ? Math.floor(Number(o.breakAfter)) : 3)), breakMin: Math.max(1, Math.min(30, Math.floor(Number(o && o.breakMin)) || 5)), breakDone: false, breakUntil: 0, final: null, startedAt: Date.now() });
const tour = () => state.spotTour && state.spotTour.on ? state.spotTour : null;
const tourKey = (n) => String(n || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 24);
const tourStandings = (now) => { const T = tour(); if (!T) return []; const act = spotActive(now || Date.now()); return Object.entries(T.tables).map(([k, t]) => ({ key: k, name: t.name, pts: t.pts, players: act.filter((p) => p.table === k).length })).sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name)); };
const tourView = (pid, now) => {
  const T = tour(); if (!T) return null; const st = tourStandings(now), pl = pid && spotLive.players[pid], mine = pl && pl.table ? st.findIndex((x) => x.key === pl.table) : -1;
  return { id: T.id, total: T.total, done: T.round, round: Math.min(T.total, T.round + 1), breakUntil: spotLive.phase === 'break' ? T.breakUntil : 0, registering: spotLive.phase === 'register', tables: (spotLive.phase === 'register' ? st.filter((x) => x.players > 0) : st).slice(0, 12), nPlayers: st.reduce((n, x) => n + x.players, 0), final: T.final, me: mine >= 0 ? { name: st[mine].name, pts: st[mine].pts, rank: mine + 1, of: st.length } : null, last: T.round + 1 >= T.total };
};
function tourFinishNight(now) { const T = tour(); if (!T) return; T.final = tourStandings(now).slice(0, 5).map((x) => ({ name: x.name, pts: x.pts })); spotLive.phase = 'winners'; spotLive.round = null; spotLive.result = null; if (T.final[0]) palLog('Spot the Difference Night: ' + T.final[0].name + ' won with ' + T.final[0].pts + ' points. Pal demanded a portrait.'); save(); }
function spotNewRound(now) {
  const names = Object.keys(SPOT_SCENES).filter((k) => k !== spotLive.lastScene), scene = names[Math.floor(Math.random() * names.length)];
  const ids = [...SPOT_SCENES[scene]].sort(() => Math.random() - .5).slice(0, SPOT.n);
  spotLive.lastScene = scene; spotLive.phase = 'lobby'; spotLive.result = null;
  spotLive.round = { no: tour() ? tour().round + 1 : 0, id: now.toString(36), scene, ids, n: SPOT.n, startsAt: now + SPOT.lobbyMs, endsAt: now + SPOT.lobbyMs + SPOT.playMs, found: {} };
  for (const p of Object.values(spotLive.players)) p.found = 0;
}
function spotFinish(now, win) {
  const r = spotLive.round, res = { win, at: now, until: now + SPOT.resultMs, found: Object.keys(r.found).length, n: r.n, stamped: {}, km: 0, who: {} };
  for (const f of Object.values(r.found)) res.who[f.name] = (res.who[f.name] || 0) + 1;
  if (win) {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: BAR_TZ }).format(new Date());
    for (const [pid, pl] of Object.entries(spotLive.players)) {   // every won round a player takes part in (found something, at the bar, has a profile) counts as one game; every SPOT_GAMES_PER_STAMP games earn a bonus stamp
      if (!pl.found || !pl.inVenue || !pl.profile || !profiles[pl.profile]) continue;
      const me = profiles[pl.profile]; me.spot = me.spot || { games: 0 }; me.spot.games = (me.spot.games || 0) + 1; res.games = res.games || {}; res.games[pid] = me.spot.games; saveProfiles();
      if (me.spot.games % SPOT_GAMES_PER_STAMP === 0) { const lp = loyal(me); lp.drinks += 1; lp.orders['bonus-spot-' + now + pid.slice(0, 4)] = 1; (lp.at = lp.at || {})[Object.keys(lp.orders).pop()] = now; res.stamped[pid] = 1; }
    }
    if (Object.keys(res.stamped).length) saveProfiles();
    if (spotLive.kmToday.day !== day) spotLive.kmToday = { day, n: 0 };
    if (spotLive.kmToday.n < SPOT.kmPerDay) {   // a won round sails Vinny a little further, once like a served order (a few times a night at most)
      spotLive.kmToday.n++;
      if (VOYAGE_ON) {
      const km = Math.max(1, spotActive(now).length) * SPOT.kmPerPlayer; res.km = km;   // 1 km per person who played the round, straight onto the voyage
      const v = state.voyage; v.km += km; const nm = Object.keys(res.who), names = nm.slice(0, 3).join(', ') + (nm.length > 3 ? ' +' + (nm.length - 3) : '');
      v.last = { who: names, km, at: now, game: 'spot' }; v.days = v.days || {}; v.days[dayKey(now)] = (v.days[dayKey(now)] || 0) + km;
      if (crewLive()) state.crew.km = (state.crew.km || 0) + km;
      }
      save(); broadcast('game');
    }
  }
  if (tour()) { tour().round++; res.round = tour().round; save(); }
  spotLive.phase = 'result'; spotLive.result = res;
}
setInterval(() => {
  const now = Date.now(), r = spotLive.round;
  for (const [k, p] of Object.entries(spotLive.players)) if (now - p.last > 120000) delete spotLive.players[k];
  if (spotLive.phase === 'lobby') { if (!spotActive(now).length) { spotLive.phase = 'idle'; spotLive.round = null; } else if (now >= r.startsAt) spotLive.phase = 'play'; }
  else if (spotLive.phase === 'play') { if (Object.keys(r.found).length >= r.n) spotFinish(now, true); else if (now >= r.endsAt) spotFinish(now, false); }
  else if (spotLive.phase === 'result' && now >= spotLive.result.until) {
    const T = tour();
    if (T && T.round >= T.total) tourFinishNight(now);   // the last round is over: winners
    else if (T && T.breakAfter > 0 && T.round >= T.breakAfter && !T.breakDone) { T.breakDone = true; T.breakUntil = now + T.breakMin * 60000; spotLive.phase = 'break'; spotLive.round = null; spotLive.result = null; save(); }
    else if (spotActive(now).length) spotNewRound(now); else { spotLive.phase = 'idle'; spotLive.round = null; spotLive.result = null; }
  }
  else if (spotLive.phase === 'break' && now >= (tour() ? tour().breakUntil : 0)) { if (spotActive(now).length) spotNewRound(now); else { spotLive.phase = 'idle'; spotLive.round = null; spotLive.result = null; } }
}, 500).unref();
const spotView = (pid) => {
  const now = Date.now(), r = spotLive.round, res = spotLive.result;
  return { phase: spotLive.phase, now, round: r ? { no: r.no || 0, id: r.id, scene: r.scene, ids: r.ids, n: r.n, startsAt: r.startsAt, endsAt: r.endsAt, found: r.found } : null,
    players: spotActive(now).map((p) => ({ name: p.name, found: p.found, ci: p.ci || 0, table: (tour() && tour().tables[p.table] || {}).name || '' })),
    tour: tourView(pid, now),
    me: pid && spotLive.players[pid] ? spotLive.players[pid].ci || 0 : -1,
    result: res ? { win: res.win, until: res.until, found: res.found, n: res.n, km: res.km, who: res.who, stamps: Object.keys(res.stamped).length, mine: !!(pid && res.stamped[pid]), games: (pid && res.games && res.games[pid]) || 0, every: SPOT_GAMES_PER_STAMP } : null };
};
const voyageIdsOf = (t) => t.oids || (state.feedKeep || []).filter((f) => f.table === t.table && f.createdAt >= (t.openedAt || 0) - 1000 && f.createdAt <= (t.closedAt || Date.now())).map((f) => f.id);   // the orders a closed tab was made of (older tabs: matched through the kept order feed)
const voyageTakeOff = (t) => {   // a deleted closed tab: its drinks leave the voyage, remembered so Restore can put them back
  const ids = voyageIdsOf(t), v = state.voyage; t.voyKm = {};
  for (const id of ids) if (v.orders && v.orders[id] !== undefined) { t.voyKm[id] = v.orders[id]; roomOrder({ id, table: t.table, items: [], status: 'cancelled' }); }
  if (!Object.keys(t.voyKm).length) delete t.voyKm;
};
const voyagePutBack = (t) => {
  const v = state.voyage; if (!t.voyKm) return;
  for (const [id, km] of Object.entries(t.voyKm)) if (v.orders[id] === undefined) { v.orders[id] = km; v.km += km; const dk = dayKey(Date.now()); v.days = v.days || {}; v.days[dk] = (v.days[dk] || 0) + km; if (crewLive()) state.crew.km = (state.crew.km || 0) + km; }
  delete t.voyKm; save(); broadcast('game');
};
const profileEntryFor = (o) => ({ oid: o.id, at: Date.now(), items: o.items.map((i) => ({ id: i.id, name: i.name, qty: i.qty, price: i.price })), total: o.items.reduce((n, i) => n + i.price * i.qty, 0) });
const profileOrderStatus = (o) => {   // keep a profile's history in step with the order: logged when served, removed if that is undone
  const p = o.profile && profiles[o.profile];
  if (!p) return;
  p.orders = p.orders || [];
  let dirty = false;
  if (o.status === 'served' && !p.orders.some((e) => e.oid === o.id)) { p.orders.push(profileEntryFor(o)); if (p.orders.length > 100) p.orders = p.orders.slice(-100); dirty = true; }
  else if (o.status !== 'served' && p.orders.some((e) => e.oid === o.id)) { p.orders = p.orders.filter((e) => e.oid !== o.id); dirty = true; }
  const l = loyal(p);
  if (o.status === 'served' && l.orders[o.id] === undefined) {   // count the drinks once
    const n = drinksIn(o); l.orders[o.id] = n; l.drinks += n; dirty = true; (l.at = l.at || {})[o.id] = Date.now();
    const ks = Object.keys(l.orders); if (ks.length > 300) for (const k of ks.slice(0, ks.length - 300)) { delete l.orders[k]; if (l.at) delete l.at[k]; }
  } else if (o.status !== 'served' && l.orders[o.id] !== undefined) { l.drinks = Math.max(0, l.drinks - l.orders[o.id]); delete l.orders[o.id]; if (l.at) delete l.at[o.id]; dirty = true; }
  if (o.loyaltyFree && !o.freeRefunded && (o.status === 'cancelled' || !o.items.some((i) => i.free))) {   // the free drink was cancelled: give the reward back
    l.redeemed = Math.max(0, l.redeemed - 1); o.freeRefunded = true; dirty = true;
  }
  if (dirty) saveProfiles();
};

async function handleApi(req, res, url) {
  const { pathname } = url;
  if (CUSTOMER_ONLY_API.has(pathname) && !venueOk(req, url)) return send(res, 403, { error: 'Please scan the QR code at the bar to order.', code: 'no_key' });
  const method = req.method;

  // ----- public (customers) -----
  if (method === 'GET' && pathname === '/api/config') {
    return send(res, 200, { currency: CURRENCY, pinRequired: !!PIN });
  }
  if (method === 'GET' && pathname === '/api/feed') {
    // Anonymous tally of what was ordered in the last TALLY_HOURS: drink names and counts only. No names, photos, tabs or money.
    pruneFeedKeep();
    const cutoff = Date.now() - TALLY_HOURS * 3600 * 1000, seen = new Set(), by = new Map();
    for (const o of [...state.orders, ...state.feedKeep]) {
      if (o.status === 'cancelled' || o.createdAt < cutoff || seen.has(o.id)) continue;
      seen.add(o.id);
      for (const i of o.items || []) { const q = Math.max(0, Math.floor(Number(i.qty) || 0)); if (!q) continue; const r = by.get(i.id) || { id: i.id, name: i.name, qty: 0 }; r.qty += q; by.set(i.id, r); }
    }
    const items = [...by.values()].sort((x, y) => y.qty - x.qty).slice(0, 8);
    return send(res, 200, { hours: TALLY_HOURS, total: [...by.values()].reduce((n, r) => n + r.qty, 0), items });
  }
  if (method === 'GET' && pathname === '/api/popular') {
    // Tonight's most-ordered drink(s) for the customer menu. Names only: no counts or money are shown publicly.
    const items = buildReport('').items;
    const sold = items.reduce((n, i) => n + i.qty, 0);
    const top = items.length ? items[0].qty : 0;
    const MIN_TOTAL = 6, MIN_TOP = 3;   // stay quiet until there is something real to say
    if (sold < MIN_TOTAL || top < MIN_TOP) return send(res, 200, { items: [] });
    // The three best sellers (still on the menu), each ordered at least twice tonight; a tie for 3rd place does not add a fourth.
    const out = items.filter((i) => i.qty >= 2)
      .map((i) => menu.find((m) => m.id === i.id && m.available))
      .filter(Boolean).slice(0, 3).map((m) => ({ id: m.id, name: m.name }));
    return send(res, 200, { items: out });
  }
  if (method === 'POST' && pathname === '/api/rating') {
    const body = await readBody(req);
    const table = cleanTable(body.name || body.table), score = Math.floor(Number(body.score));
    if (!table || !(score >= 1 && score <= 3)) return send(res, 400, { error: 'Invalid rating.' });
    const t = state.closedTabs.find((x) => x.id === body.id && x.table === table);
    if (!t || t.voidedAt) return send(res, 404, { error: 'Not found' });
    if (t.rating) return send(res, 200, { ok: true });
    t.rating = { score, note: String(body.note || '').replace(/\s+/g, ' ').trim().slice(0, 300), at: Date.now() };
    save(); broadcast();
    return send(res, 200, { ok: true });
  }
  if (method === 'POST' && pathname === '/api/cheers') {
    if (!funOn()) return send(res, 403, { error: 'Not available' });
    const { name } = await readBody(req);
    const table = cleanTable(name);
    if (!table || !state.orders.some((o) => o.table === table && o.status !== 'cancelled')) return send(res, 400, { error: 'Order something first' });
    const now = Date.now(), key = nameKey(table), ip = clientIp(req);
    const wait = (cheerLast.get(key) || 0) + CHEER_GAP - now;
    if (wait > 0) return send(res, 429, { error: 'wait', retryIn: Math.ceil(wait / 1000) });
    const recent = (cheerIp.get(ip) || []).filter((x) => now - x < 10 * 60 * 1000);
    if (recent.length >= 30) return send(res, 429, { error: 'wait', retryIn: 60 });
    recent.push(now); cheerIp.set(ip, recent);
    cheerLast.set(key, now);
    pruneCheers();
    cheers.push({ id: now.toString(36) + crypto.randomBytes(2).toString('hex'), table, at: now, back: false, from: '', backAt: 0 });
    const d = dayKey(now);
    state.cheersCount = { day: d, n: cheersToday() + 1 };
    save(); broadcast();
    return send(res, 200, { ok: true });
  }
  if (method === 'GET' && pathname === '/api/florence/feed') { const f = readJson(FLORENCE_FEED_FILE, { events: [] }); return send(res, 200, { updated: f.updated || '', events: Array.isArray(f.events) ? f.events : [] }); }
  if (method === 'GET' && pathname === '/api/florence') {
    const l = readJson(FLORENCE_FILE, []);
    // Saved copies made before Directions links and areas existed get the address search text, area and icon from the default list (matched by id).
    const defs = new Map((readJson(path.join(__dirname, 'florence.default.json'), []) || []).map((d) => [d.id, d]));
    const out = (Array.isArray(l) ? l : []).map((it) => {
      const d = it && defs.get(it.id); if (!d) return it;
      const o = { ...it };
      if (o.q == null && d.q != null) o.q = d.q;
      if (o.area == null && d.area != null) o.area = d.area;
      if (o.icon == null && d.icon != null) o.icon = d.icon;
      if (Array.isArray(o.schedules) && Array.isArray(d.schedules)) o.schedules = o.schedules.map((sc, i) => (sc && sc.q == null && d.schedules[i] && d.schedules[i].q != null ? { ...sc, q: d.schedules[i].q } : sc));
      return o;
    });
    for (const d of defs.values()) if (d.sync && !out.some((o) => o && o.id === d.id)) out.push(d);   // new default entries marked sync reach saved lists too
    return send(res, 200, out);
  }
  if (method === 'GET' && pathname === '/api/upcoming') {
    const tokens = String(req.headers['x-rsvp-tokens'] || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 50);
    const prof = profileFrom(req);
    const byDate = eventsAhead().map((e, i) => ({ e, i })).sort((a, b) => a.e.nextDate.localeCompare(b.e.nextDate) || String(a.e.time || '99:99').localeCompare(String(b.e.time || '99:99')) || a.i - b.i).map((x) => x.e);   // soonest first, so a weekly event's next week sits after whatever comes before it
    return send(res, 200, byDate.map((e) => {
      const list = rsvps[rsvpKey(e.id, e.nextDate)] || [];
      const mine = list.find((r) => (r.token && tokens.includes(r.token)) || (prof && r.profile === prof.id)) || null;
      const { lumaUrl, ...pub } = e;
      const guests = e.showGuests
        ? [...list, ...lumaGuestsFor(e, list)].filter((r) => r.name && !r.walkin && !String(r.name).includes('@')).map((r) => ({ r, t: r.at || Date.parse(r.registeredAt) || 0 })).sort((x, y) => y.t - x.t).slice(0, 8).map(({ r }) => publicName(r.name))   // newest registration first
        : [];
      const { showGuests, ...pub2 } = pub;
      return { ...pub2, luma: !!lumaUrl, count: totalCount(e, list), mine: mine ? 1 + (mine.guests || 0) : 0, minePaid: mine && mine.paid ? 1 : 0, guests };
    }).concat(url && url.searchParams.get('soon') === '1' ? tbdEvents() : []));   // ?soon=1 adds the events with no date yet (the event page asks for them; the older callers do not)
  }
  if (method === 'GET' && pathname === '/api/upcoming/soon') return send(res, 200, tbdEvents());
  if (method === 'POST' && pathname === '/api/event/interest') {   // "Interested": an email for an event with no date yet
    if (rsvpRateLimited(clientIp(req))) return send(res, 429, { error: 'Too many attempts. Please wait a few minutes.', code: 'rsvp_rate' });
    const b = await readBody(req);
    if (b.website) return send(res, 200, { ok: true });   // hidden field only bots fill in
    const ev = tbdEvents().find((e) => e.id === String(b.eventId || ''));
    if (!ev) return send(res, 404, { error: 'This event is not taking interest sign-ups.', code: 'int_gone' });
    const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return send(res, 400, { error: 'Please enter a valid email address.', code: 'rsvp_email' });
    const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const list = (interest[ev.id] ||= []);
    const have = list.find((r) => r.email === email);
    if (have) { if (name && !have.name) { have.name = name; saveInterest(); } return send(res, 200, { ok: true, already: true, count: list.length }); }
    if (list.length >= 3000) return send(res, 409, { error: 'The list is full.', code: 'int_full' });
    const entry = { email, name, lang: b.lang === 'it' ? 'it' : 'en', at: Date.now() };
    list.push(entry);
    saveInterest(); broadcast('events');
    eventMail('interested', ev, '', entry, publicBase(req));   // a confirmation, with the picture and description
    return send(res, 200, { ok: true, count: list.length });
  }
  if (method === 'POST' && pathname === '/api/event/interest/leave') {   // someone changes their mind: they enter the same email again to be taken off
    if (rsvpRateLimited(clientIp(req))) return send(res, 429, { error: 'Too many attempts. Please wait a few minutes.', code: 'rsvp_rate' });
    const b = await readBody(req), id = String(b.eventId || ''), email = String(b.email || '').trim().toLowerCase();
    const list = interest[id] || [], next = list.filter((r) => r.email !== email);
    if (next.length !== list.length) { interest[id] = next; saveInterest(); broadcast('events'); }
    return send(res, 200, { ok: true });
  }
  if (method === 'GET' && pathname === '/api/going') {
    const g = goingNight(), list = goingEntries(), prof = profileFrom(req), me = prof ? list.find((e) => e.id === prof.id) : null;
    const show = list.length >= GOING_MIN_SHOWN;
    return send(res, 200, { night: g.night, tonight: g.tonight, open: orderingOpen(), show,
      total: show ? list.length : 0,
      slots: show ? GOING_SLOTS.map((k) => { const l = list.filter((e) => e.slot === k); return { slot: k, n: l.length, names: l.filter((e) => !e.anon).map((e) => e.name + (e.init ? ' ' + e.init + '.' : '')), anon: l.filter((e) => e.anon).length }; }).filter((x) => x.n) : [],
      mine: me ? { slot: me.slot, anon: !!me.anon } : null, profile: prof ? { name: prof.name, init: prof.init } : null });
  }
  if (method === 'POST' && (pathname === '/api/going/join' || pathname === '/api/going/leave')) {
    const prof = profileFrom(req);
    if (!prof) return send(res, 401, { error: 'Profile needed.' });
    const body = await readBody(req), g = goingNight();
    going.entries = going.entries.filter((e) => !(e.id === prof.id && e.night === g.night));
    if (pathname.endsWith('/join')) {
      const slot = String(body.slot || '');
      if (!GOING_SLOTS.includes(slot)) return send(res, 400, { error: 'Pick a time.' });
      if (going.entries.length >= 600) return send(res, 503, { error: 'The list is full.' });
      going.entries.push({ id: prof.id, night: g.night, name: prof.name, init: prof.init, anon: body.anon === true, slot, at: Date.now() });
    }
    saveGoing();
    return send(res, 200, { ok: true });
  }
  if (method === 'GET' && pathname === '/api/photos') {
    res.setHeader('cache-control', 'no-cache');
    return send(res, 200, photos.map(photoView));
  }
  if (method === 'POST' && pathname === '/api/series/join') {   // join a series mailing list ("Beers & Brains")
    if (rsvpRateLimited(clientIp(req))) return send(res, 429, { error: 'Too many attempts. Please wait a few minutes.', code: 'rsvp_rate' });
    const b = await readBody(req);
    if (b.website) return send(res, 200, { ok: true });   // hidden field only bots fill in
    const series = String(b.series || '');
    if (!SERIES_IDS.includes(series)) return send(res, 404, { error: 'No such list.', code: 'ml_gone' });
    const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return send(res, 400, { error: 'Please enter a valid email address.', code: 'rsvp_email' });
    const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const list = (mailing[series] ||= []);
    const have = list.find((r) => r.email === email);
    if (have) { if (name && !have.name) { have.name = name; saveMailing(); } return send(res, 200, { ok: true, already: true }); }   // no token for an existing address: it must not let a stranger unsubscribe someone
    if (list.length >= 5000) return send(res, 409, { error: 'The list is full.', code: 'ml_full' });
    const entry = { email, name, lang: b.lang === 'it' ? 'it' : 'en', at: Date.now(), token: crypto.randomBytes(12).toString('hex') };
    list.push(entry); saveMailing();
    mailingMail(series, entry, publicBase(req));
    return send(res, 200, { ok: true, token: entry.token });
  }
  if (method === 'POST' && pathname === '/api/series/leave') {   // needs the person's own token (from the page they signed up on, or their email's link)
    if (rsvpRateLimited(clientIp(req))) return send(res, 429, { error: 'Too many attempts. Please wait a few minutes.', code: 'rsvp_rate' });
    const b = await readBody(req), series = String(b.series || ''), tok = String(b.token || '');
    const list = mailing[series] || [], next = tok ? list.filter((r) => r.token !== tok) : list;
    if (next.length !== list.length) { mailing[series] = next; saveMailing(); }
    return send(res, 200, { ok: true });
  }
  if (method === 'GET' && pathname === '/api/series/unsub') {   // link in every list email; a button confirms, so mail scanners that open links do not unsubscribe anyone
    const s = String(url.searchParams.get('s') || ''), t = String(url.searchParams.get('t') || ''), SM = SERIES_MAIL[s];
    const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title></head><body style="margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#eef3f1;color:#1d2b27;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:20px"><div style="background:#fff;border-radius:16px;padding:28px;max-width:380px;text-align:center"><h1 style="font-size:20px;margin:0 0 10px" id="h"></h1><p style="color:#46564f;margin:0 0 18px" id="p"></p><button id="b" style="font:inherit;font-weight:600;background:#e41c54;color:#fff;border:0;border-radius:999px;padding:12px 22px;cursor:pointer"></button></div><script>'
      + 'var it=/^it/i.test(navigator.language||""),n=' + JSON.stringify(SM ? SM.name : '') + ',s=' + JSON.stringify(s) + ',t=' + JSON.stringify(t) + ',h=document.getElementById("h"),p=document.getElementById("p"),b=document.getElementById("b");'
      + 'h.textContent=it?"Annullare l’iscrizione a "+n+"?":"Unsubscribe from "+n+"?";p.textContent=it?"Non riceverai più le nostre email.":"You will not get these emails any more.";b.textContent=it?"Annulla iscrizione":"Unsubscribe";'
      + 'if(!n){h.textContent=it?"Link non valido":"This link is not valid";p.textContent="";b.style.display="none";}'
      + 'b.onclick=function(){b.disabled=true;fetch("/api/series/leave",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({series:s,token:t})}).then(function(){h.textContent=it?"Fatto":"Done";p.textContent=it?"Sei stato rimosso dalla lista.":"You have been removed from the list.";b.style.display="none";}).catch(function(){b.disabled=false;p.textContent=it?"Problema di connessione. Riprova.":"Connection problem. Please try again.";});};'
      + '</script></body></html>';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }); return res.end(html);
  }
  if (method === 'POST' && pathname === '/api/rsvp/cancel') {
    const body = await readBody(req);
    const k = rsvpKey(String(body.eventId), String(body.date));
    const list = rsvps[k] || [];
    const tok = String(body.token || '');
    const prof = profileFrom(req);
    const isMine = (r) => (tok && r.token === tok) || (prof && r.profile === prof.id);
    if (list.some((r) => isMine(r) && r.paid)) return send(res, 409, { error: 'This registration was paid online, so it cannot be cancelled here. Please contact the bar.', code: 'rsvp_paid' });
    const next = list.filter((r) => !isMine(r));
    if (next.length === list.length) return send(res, 404, { error: 'Registration not found.', code: 'rsvp_notfound' });
    rsvps[k] = next; saveRsvps(); broadcast('events');
    return send(res, 200, { ok: true });
  }
  if (method === 'POST' && pathname === '/api/rsvp') {
    if (rsvpRateLimited(clientIp(req))) return send(res, 429, { error: 'Too many attempts. Please wait a few minutes.', code: 'rsvp_rate' });
    const body = await readBody(req);
    const ev = eventsAhead().find((e) => e.id === body.eventId && e.nextDate === body.date && e.rsvp);
    if (!ev) return send(res, 404, { error: 'Registration for this event is closed.', code: 'rsvp_gone' });
    const name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
    if (!name) return send(res, 400, { error: 'Please enter your name.', code: 'rsvp_name' });
    if (badName(name)) return send(res, 400, { error: 'Please use your real name.', code: 'bad_name' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return send(res, 400, { error: 'Please enter a valid email address.', code: 'rsvp_email' });
    const list = (rsvps[rsvpKey(ev.id, ev.nextDate)] ||= []);
    const prof = profileFrom(req);
    if (list.some((r) => r.email === email || (prof && r.profile === prof.id))) return send(res, 409, { error: 'This email is already registered.', code: 'rsvp_dup' });
    const guests = Math.floor(Number(body.guests) || 0);
    if (guests < 0 || guests > 5) return send(res, 400, { error: 'You can add up to 5 more people.', code: 'rsvp_guests' });
    const used = totalCount(ev, list);
    if (ev.max && used >= ev.max) return send(res, 409, { error: 'Sorry, this event is full.', code: 'rsvp_full' });
    if (ev.max && used + 1 + guests > ev.max) return send(res, 409, { error: 'Not enough spots left.', code: 'rsvp_room', left: ev.max - used });
    const token = crypto.randomBytes(16).toString('hex');
    if (ev.price > 0) {   // paid event: nothing is registered until SumUp reports the payment
      if (!sumupOn()) return send(res, 503, { error: 'Online payment is not available right now. Please ask the bar.', code: 'rsvp_nopay' });
      prunePayChecks();
      const amount = ev.price * (1 + guests);
      const again = Object.values(state.payChecks).find((x) => x.kind === 'event' && !x.done && x.eventId === ev.id && x.date === ev.nextDate && x.email === email && x.guests === guests && Date.now() - x.createdAt < 10 * 60 * 1000);
      if (again) return send(res, 202, { pay: again.url });
      const ref = 'sv-' + crypto.randomBytes(8).toString('hex'), base = publicBase(req);
      try {
        const r = await sumupFetch('/v0.1/checkouts', { method: 'POST', body: JSON.stringify({
          checkout_reference: ref, amount: amount / 100, currency: PAY_CUR, merchant_code: SUMUP_MERCHANT,
          description: ('Event: ' + ((ev.title && (ev.title.en || ev.title.it)) || ev.id) + ' x' + (1 + guests)).slice(0, 100),
          redirect_url: base + '/e/' + encodeURIComponent(ev.id) + '?pay=' + ref + (ev.later ? '&date=' + ev.nextDate : ''), return_url: base + '/api/pay/webhook', hosted_checkout: { enabled: true } }) });
        const c = await r.json().catch(() => ({}));
        if (!r.ok || !c.id || !c.hosted_checkout_url) { console.warn('SumUp event checkout failed:', r.status, JSON.stringify(c).slice(0, 300)); return send(res, 502, { error: 'Could not start the payment. Please try again.', code: 'rsvp_paysrv' }); }
        state.payChecks[ref] = { ref, id: c.id, kind: 'event', eventId: ev.id, date: ev.nextDate, name, email, guests, profile: prof ? prof.id : '', lang: body.lang === 'it' ? 'it' : 'en', base, token, amount, url: c.hosted_checkout_url, createdAt: Date.now(), done: false };
        save();
        return send(res, 202, { pay: c.hosted_checkout_url });
      } catch (e) { console.warn('SumUp event checkout error:', e && e.message); return send(res, 502, { error: 'Could not start the payment. Please try again.', code: 'rsvp_paysrv' }); }
    }
    const entry = { name, email, guests, token, at: Date.now(), title: ev.title, time: ev.time, lang: body.lang === 'it' ? 'it' : 'en' };
    if (prof) { entry.profile = prof.id; if (!prof.email) { prof.email = email; saveProfiles(); } }
    list.push(entry);
    saveRsvps(); broadcast('events');
    eventMail('confirm', ev, ev.nextDate, entry, publicBase(req));
    return send(res, 201, { ok: true, count: used + 1 + guests, max: ev.max, token });
  }
  // ----- pay for tonight's event (QR code page /tonight) -----
  if (pathname === '/api/spot/live' && method === 'GET') return send(res, 200, spotView(''));
  if (pathname === '/api/spot/live/join' && method === 'POST') {   // join (and keep alive: phones call this every couple of seconds); the first player wakes the wall
    const b = await readBody(req), pid = String(b.pid || '').replace(/[^a-z0-9]/gi, '').slice(0, 24); if (pid.length < 8) return send(res, 400, { error: 'Bad id.' });
    const me = profileFrom(req), now = Date.now(); let pl = spotLive.players[pid];
    if (!pl) { const used = new Set(Object.values(spotLive.players).filter((q) => now - q.last < 9000).map((q) => q.ci)); let ci = 0; while (used.has(ci) && ci < 7) ci++; pl = spotLive.players[pid] = { name: '', found: 0, last: now, profile: '', inVenue: false, ci }; }
    pl.last = now; pl.profile = me ? me.id : ''; pl.inVenue = venueOk(req, url);
    { const T = tour(), tn = T ? cleanTable(b.table) : ''; if (T && tn && !badName(tn)) { const k = tourKey(tn); if (!T.tables[k] && Object.keys(T.tables).length < 24) { T.tables[k] = { name: tn.slice(0, 24), pts: 0 }; save(); } if (T.tables[k]) pl.table = k; } else if (!T) delete pl.table; }
    if (me && me.name) pl.name = String(me.name).split(/\s+/)[0].slice(0, 14);   // a profile that shows up later replaces the guest name
    else if (!pl.name) pl.name = ('Guest ' + Object.keys(spotLive.players).length).slice(0, 14);
    if (spotLive.phase === 'idle') spotNewRound(now);
    return send(res, 200, spotView(pid));
  }
  if (pathname === '/api/spot/live/found' && method === 'POST') {
    const b = await readBody(req), pid = String(b.pid || ''), pl = spotLive.players[pid], r = spotLive.round, id = String(b.id || '');
    if (pl && r && spotLive.phase === 'play' && r.ids.includes(id) && !r.found[id]) { r.found[id] = { name: pl.name, ci: pl.ci || 0 }; pl.found++; pl.last = Date.now(); { const T = tour(); if (T && pl.table && T.tables[pl.table]) { T.tables[pl.table].pts += 10 * (T.round + 1 >= T.total ? 2 : 1); save(); } } }
    return send(res, 200, spotView(pid));
  }
  if (method === 'POST' && pathname === '/api/spot/finish') {
    return send(res, 200, { stamp: false, why: 'off' });   // solo Spot the difference is switched off for now (the stamp code below is kept for a possible return)
    /* eslint-disable no-unreachable */   // spot-the-difference prize: one bonus loyalty stamp per customer per day, for a round finished at the bar inside the level's time limit
    const SPOT = { easy: [5000, 60000], medium: [8000, 90000], hard: [11000, 120000] }, b = await readBody(req), lim = SPOT[b.level], ms = Number(b.ms);
    if (!lim || !Number.isFinite(ms)) return send(res, 400, { error: 'Bad round.' });
    if (!venueOk(req, url)) return send(res, 200, { stamp: false, why: 'venue' });   // played away from the bar: no prize
    const me = profileFrom(req); if (!me) return send(res, 200, { stamp: false, why: 'profile' });
    if (ms < lim[0]) return send(res, 200, { stamp: false, why: 'fast' });
    if (ms > lim[1]) return send(res, 200, { stamp: false, why: 'slow', limit: lim[1] / 1000 });
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: BAR_TZ }).format(new Date());
    if (me.spotDay === day) return send(res, 200, { stamp: false, why: 'done' });
    me.spotDay = day; const lp = loyal(me); lp.drinks += 1; lp.orders['bonus-spot-' + Date.now()] = 1; (lp.at = lp.at || {})[Object.keys(lp.orders).pop()] = Date.now(); saveProfiles();
    return send(res, 200, { stamp: true, loyalty: loyaltyView(me) });
  }
  if (method === 'GET' && pathname === '/api/doodle/status') {   // how many doodles these order keys can still draw
    const c = doodleCredits(doodleKeys(url.searchParams.get('k')));
    return send(res, 200, { on: doodleOn(), credits: c.n, name: c.name, w: DOODLE_W, h: DOODLE_H, colors: DOODLE_COLORS });
  }
  if (method === 'POST' && pathname === '/api/track') {   // a guest pressed a button we count; the answer is always empty and quick
    const ip = clientIp(req), now = Date.now(), hits = (trackHits.get(ip) || []).filter((t) => now - t < 60000);
    if (hits.length >= 120) return send(res, 429, { error: 'Slow down' });
    hits.push(now); trackHits.set(ip, hits); if (trackHits.size > 5000) trackHits.clear();
    let b = {}; try { b = await readBody(req); } catch { return send(res, 400, { error: 'Bad request' }); }
    if (!TRACK_EVENTS.includes(b.e)) return send(res, 400, { error: 'Unknown event' });
    const day = trackNight(now); track.days[day] = track.days[day] || {}; track.days[day][b.e] = (track.days[day][b.e] || 0) + 1;
    const keys = Object.keys(track.days).sort(); if (keys.length > 120) for (const k of keys.slice(0, keys.length - 120)) delete track.days[k];
    saveTrackSoon(); return send(res, 200, { ok: true });
  }
  if (method === 'GET' && pathname === '/api/splashes') { palSplashesInit(); return send(res, 200, splashView(Number(url.searchParams.get('after')) || 0)); }
  if (method === 'GET' && pathname === '/api/doodles') {   // what the wall draws: everything after id N (or all of it, when N is 0)
    const after = Number(url.searchParams.get('after')) || 0, v = doodleView();
    return send(res, 200, { ...v, doodles: ((state.paint && state.paint.doodles) || []).filter((x) => x.id > after && !x.hidden).map((x) => ({ id: x.id, name: x.name, strokes: x.strokes })) });
  }
  if (method === 'POST' && pathname === '/api/doodle') {
    const body = await readBody(req);
    if (!doodleOn()) return send(res, 403, { error: 'Doodling is off right now.', code: 'off' });
    const ipk = 'dd' + clientIp(req), nowT = Date.now(), last = payMakes.get(ipk) || [];
    if (last.length && nowT - last[last.length - 1] < 4000) return send(res, 429, { error: 'Easy! One doodle at a time.', code: 'rate' });
    const keys = doodleKeys(Array.isArray(body.k) ? body.k.join(',') : body.k), d = (state.paint && state.paint.dk) || {};
    const key = keys.find((k) => d[k] && d[k].n > d[k].used);
    if (!key) return send(res, 403, { error: 'Order a drink to unlock a doodle.', code: 'no_credit' });
    const strokes = [];
    for (const st of (Array.isArray(body.strokes) ? body.strokes : []).slice(0, 40)) {
      if (!st || !DOODLE_COLORS.includes(st.c) || !Array.isArray(st.pts)) continue;
      const pts = st.pts.slice(0, 400).map((p) => [Math.max(0, Math.min(DOODLE_W, Math.round(Number(p && p[0]) * 10) / 10)), Math.max(0, Math.min(DOODLE_H, Math.round(Number(p && p[1]) * 10) / 10))]).filter((p) => p[0] === p[0] && p[1] === p[1]);
      if (pts.length) strokes.push({ c: st.c, pts });
    }
    if (!strokes.length) return send(res, 400, { error: 'Draw something first.', code: 'empty' });
    const list = state.paint.doodles = state.paint.doodles || [];
    if (list.filter((x) => !x.hidden).length >= DOODLE_MAX) return send(res, 409, { error: 'The painting is full. Pal needs a fresh canvas.', code: 'full' });
    d[key].used += 1; payMakes.set(ipk, [nowT]);
    state.paint.doodleSeq = (Number(state.paint.doodleSeq) || 0) + 1;
    list.push({ id: state.paint.doodleSeq, at: nowT, name: d[key].name, strokes });
    palLog((d[key].name || 'A guest') + ' doodled on the painting. Pal pretended not to mind.');
    save(); broadcast('game');
    return send(res, 201, { ok: true, credits: doodleCredits(keys).n, name: d[key].name });
  }
  if (method === 'GET' && pathname === '/api/pal') return send(res, 200, palView());
  if (method === 'GET' && pathname === '/api/paintings') return send(res, 200, { paintings: paintingsView() });
  if (method === 'POST' && pathname === '/api/wall/reset') {   // the big screen has saved the painting and now wipes it: tonight's saved pictures are sealed, the count starts over
    const sr = Number(url.searchParams.get('sr')) || 0, byBar = sr && sr === state.paint.resetReq && Date.now() - sr < 120000;
    if (!byBar && !venueOk(req, url)) return send(res, 403, { error: 'No key' });
    const d = nightKey(Date.now()); for (const p of state.paintings) if (p.date === d) p.sealed = true;
    state.paint.drinks = 0; state.paint.last = null; state.paint.recent = []; state.paint.colors = {}; doodleClear(); palLog('Wiped the canvas. A fresh painting, and Pal is sober again.');
    save(); broadcast('game'); return send(res, 200, { ok: true });
  }
  if (method === 'POST' && pathname === '/api/wall/painting') {   // the big screen saves tonight's painting (its picture only exists in that browser); needs the bar's key
    const sr = Number(url.searchParams.get('sr')) || 0, byBar = sr && (sr === state.paint.saveReq || sr === state.paint.resetReq) && Date.now() - sr < 120000;   // a save the bar panel just asked for carries its own request id
    if (!byBar && !venueOk(req, url)) return send(res, 403, { error: 'No key' });
    let buf;
    try { buf = await readBuffer(req, 4 * 1024 * 1024); } catch { res.setHeader('Connection', 'close'); res.on('finish', () => req.destroy()); return send(res, 413, { error: 'Too big' }); }
    if (sniffImage(buf) !== 'jpg') return send(res, 400, { error: 'JPEG only' });
    const now = Date.now(), mode = url.searchParams.get('mode') === 'paint' ? 'paint' : 'standard', date = nightKey(now), drinks = Math.max(0, Math.floor(Number(url.searchParams.get('drinks')) || 0)), force = url.searchParams.get('force') === '1', prog = Math.max(0, Number(url.searchParams.get('prog')) || 0);
    let colors = null;   // the colours of the drinks this picture already shows, so a screen opened late can paint only the missing ones
    try { const j = JSON.parse(url.searchParams.get('colors') || 'null'); if (j && typeof j === 'object') { colors = {}; for (const k of Object.keys(j).slice(0, 16)) if (/^[a-z]{2,12}$/.test(k)) colors[k] = Math.max(0, Math.min(9999, Math.floor(Number(j[k]) || 0))); } } catch {}
    let rec = state.paintings.find((p) => p.date === date && p.mode === mode && !p.sealed);
    if (rec && !force && now - rec.at < 60000) return send(res, 200, { ok: true, skipped: true });
    if (rec && !force && (drinks < (rec.drinks || 0) || prog < (rec.prog || 0))) return send(res, 200, { ok: true, skipped: true });   // a refreshed wall starts over: its fresher-looking but emptier picture must not replace tonight's fuller one
    const name = crypto.randomBytes(12).toString('hex') + '.jpg';
    fs.mkdirSync(UPLOAD_DIR, { recursive: true }); fs.writeFileSync(path.join(UPLOAD_DIR, name), buf); storage.queueFile('uploads/' + name, buf, 'image/jpeg');
    if (rec) { try { fs.unlinkSync(path.join(UPLOAD_DIR, rec.file)); } catch {} storage.deleteFile('uploads/' + rec.file).catch(() => {}); rec.file = name; rec.at = now; rec.drinks = drinks; rec.prog = prog; rec.colors = colors; rec.photo = (state.paint && state.paint.image) || ''; rec.level = palLevelOf(drinks); }
    else { rec = { id: crypto.randomBytes(6).toString('hex'), date, mode, drinks, prog, level: palLevelOf(drinks), at: now, file: name, colors, photo: (state.paint && state.paint.image) || '' }; state.paintings.push(rec); }
    while (state.paintings.length > 500) { const old = state.paintings.sort((a, b) => a.at - b.at).shift(); try { fs.unlinkSync(path.join(UPLOAD_DIR, old.file)); } catch {} storage.deleteFile('uploads/' + old.file).catch(() => {}); }
    save(); return send(res, 200, { ok: true, id: rec.id });
  }
  if (method === 'GET' && pathname === '/api/crew') return send(res, 200, { crew: crewView(), voyage: voyageView(), paint: paintView() });
  if (method === 'GET' && pathname === '/api/tonight') {
    const today = dayKey(Date.now());
    const prof = profileFrom(req);
    const tokens = String(req.headers['x-rsvp-tokens'] || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 50);
    const fn = prof ? normPerson(prof.name) : '', ini = prof ? normPerson(prof.init).slice(0, 1) : '';
    const isMe = (r) => (r.token && tokens.includes(r.token)) || (prof && r.profile === prof.id) || (prof && fn && ini && (() => { const w = normPerson(r.name).split(' '); return w[0] === fn && w.slice(1).some((x) => x[0] === ini); })());
    const evs = upcomingEvents().filter((e) => e.nextDate === today && e.price > 0).map((e) => ({ id: e.id, title: e.title, time: e.time, price: e.price, image: e.image, paid: (rsvps[rsvpKey(e.id, e.nextDate)] || []).some((r) => r.paid && isMe(r)) }));
    // Fill the form in for someone we recognise: this phone's registration for tonight (full name, email), else its profile
    let me = null;
    const tonightList = upcomingEvents().filter((e) => e.nextDate === today && e.price > 0).flatMap((e) => rsvps[rsvpKey(e.id, e.nextDate)] || []);
    const mine = tonightList.find((r) => !r.walkin && ((r.token && tokens.includes(r.token)) || (prof && r.profile === prof.id)));
    if (mine) me = { name: mine.name || '', email: mine.email || (prof && prof.email) || '' };
    else if (prof) me = { name: prof.name + ' ' + prof.init + '.', email: prof.email || '' };
    return send(res, 200, { events: evs, payOn: sumupOn(), bar: venueOk(req, url), me });
  }
  if (method === 'POST' && pathname === '/api/tonight/pay') {
    if (!sumupOn()) return send(res, 404, { error: 'Online payment is not available.', code: 'off' });
    const b = await readBody(req);
    const ev = upcomingEvents().find((e) => e.id === String(b.eventId || '') && e.nextDate === dayKey(Date.now()) && e.price > 0);
    if (!ev) return send(res, 404, { error: 'There is no paid event tonight.', code: 'noevent' });
    const name = cleanName(b.name || '');
    if (!name) return send(res, 400, { error: 'Please enter your name.', code: 'name' });
    const people = Math.floor(Number(b.people));
    if (!(people >= 1 && people <= 10)) return send(res, 400, { error: 'Choose 1 to 10 people.', code: 'people' });
    const list = rsvps[rsvpKey(ev.id, ev.nextDate)] || [];
    const same = list.filter((x) => normPerson(x.name) === normPerson(name));
    if (same.length && same.every((x) => x.paid)) return send(res, 409, { error: 'This name has already paid. Please ask the bar.', code: 'already' });
    if (!same.length && ev.max && totalCount(ev, list) + people > ev.max) return send(res, 409, { error: 'Sorry, this event is full.', code: 'full' });
    const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
    if (!email) return send(res, 400, { error: 'Please enter your email for your receipt.', code: 'email' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return send(res, 400, { error: 'Enter a valid email address.', code: 'bad_email' });
    let prof = profileFrom(req), made = null;
    // someone with no profile gets one now, before they go to the payment page (same name and email they just gave)
    if (!prof) { const np = profileFromPay({ name, email, lang: b.lang }); if (np) { prof = np; made = { id: np.id, token: np.token, name: np.name, init: np.init }; } }
    const amount = ev.price * people;
    prunePayChecks();
    const again = Object.values(state.payChecks).find((x) => x.kind === 'door' && !x.done && x.eventId === ev.id && x.date === ev.nextDate && normPerson(x.name) === normPerson(name) && x.people === people && Date.now() - x.createdAt < 10 * 60 * 1000);
    if (again) return send(res, 200, { url: again.url });
    const ref = 'sv-' + crypto.randomBytes(8).toString('hex'), base = publicBase(req);
    try {
      const r = await sumupFetch('/v0.1/checkouts', { method: 'POST', body: JSON.stringify({
        checkout_reference: ref, amount: amount / 100, currency: PAY_CUR, merchant_code: SUMUP_MERCHANT,
        description: ('Event: ' + ((ev.title && (ev.title.en || ev.title.it)) || ev.id) + ' x' + people + ' - ' + name).slice(0, 100),
        redirect_url: base + '/tonight?pay=' + ref + (VENUE_KEY && venueOk(req, url) ? '&k=' + encodeURIComponent(VENUE_KEY) : ''), return_url: base + '/api/pay/webhook', hosted_checkout: { enabled: true } }) });
      const c = await r.json().catch(() => ({}));
      if (!r.ok || !c.id || !c.hosted_checkout_url) { console.warn('SumUp tonight checkout failed:', r.status, JSON.stringify(c).slice(0, 300)); return send(res, 502, { error: 'Could not start the payment. Please pay at the bar.', code: 'sumup' }); }
      state.payChecks[ref] = { ref, id: c.id, kind: 'door', eventId: ev.id, date: ev.nextDate, name, email, profile: prof ? prof.id : '', people, lang: b.lang === 'it' ? 'it' : 'en', amount, url: c.hosted_checkout_url, createdAt: Date.now(), done: false };
      save();
      return send(res, 200, { url: c.hosted_checkout_url, ...(made ? { newProfile: made } : {}) });
    } catch (e) { console.warn('SumUp tonight checkout error:', e && e.message); return send(res, 502, { error: 'Could not start the payment. Please pay at the bar.', code: 'sumup' }); }
  }
  if (method === 'GET' && pathname === '/api/event.ics') {   // "Add to calendar" link used in emails (public, like the event page)
    const ev = eventsAhead().find((e) => e.id === url.searchParams.get('id') && e.nextDate === url.searchParams.get('date'));
    if (!ev) return send(res, 404, { error: 'Event not found' });
    const esc = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c), ymd = ev.nextDate.replace(/-/g, '');
    let start, end;
    if (ev.time) { const [h, mi] = ev.time.split(':').map(Number), e2 = new Date(Date.UTC(1970, 0, 1, h + 2, mi)), z = (n) => String(n).padStart(2, '0'); const nextDay = h + 2 >= 24; const d2 = nextDay ? addDays(ev.nextDate, 1).replace(/-/g, '') : ymd; start = 'DTSTART:' + ymd + 'T' + z(h) + z(mi) + '00'; end = 'DTEND:' + d2 + 'T' + z(e2.getUTCHours()) + z(e2.getUTCMinutes()) + '00'; }
    else { start = 'DTSTART;VALUE=DATE:' + ymd; end = 'DTEND;VALUE=DATE:' + addDays(ev.nextDate, 1).replace(/-/g, ''); }
    const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Surf Ventura//Events//EN', 'BEGIN:VEVENT', 'UID:' + ev.id + '-' + ev.nextDate + '@surfventura', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d{3}/g, ''), start, end,
      'SUMMARY:' + esc(pickL(ev.title, 'en')), 'LOCATION:' + esc(ev.location || VENUE_FULL), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + ev.id + '.ics"' });
    return res.end(body);
  }
  if (method === 'GET' && pathname === '/api/ordering') return send(res, 200, { ...orderingInfo(), canOrder: venueOk(req, url), payFirst: sumupOn() && (!venueOk(req, url) || !!state.payAll) });
  if (method === 'GET' && pathname === '/api/menu') {
    return send(res, 200, menu.filter((m) => m.available));
  }
  // ----- online card payment (optional): SumUp Hosted Checkout. Needs SUMUP_API_KEY and SUMUP_MERCHANT_CODE. -----
  if (method === 'POST' && pathname === '/api/pay/start') {
    if (!sumupOn()) return send(res, 404, { error: 'Online payment is not available.', code: 'off' });
    const b = await readBody(req);
    const table = cleanTable(b.name);
    if (!table) return send(res, 400, { error: 'Missing name' });
    const tab = tabFor(table);
    if (!(tab.total > 0)) return send(res, 404, { error: 'Nothing to pay.', code: 'empty' });
    // A customer with a profile can pay the open tab and their unpaid tabs in one go.
    const prof = b.withOwed ? profileFrom(req) : null;
    const owedList = prof ? state.owedTabs.filter((o) => o.profile === prof.id) : [];
    const owedSum = owedList.reduce((n, o) => n + Math.round(o.total), 0), grand = tab.total + owedSum, owedKey = owedList.map((o) => o.id).sort().join(',');
    prunePayChecks();
    const again = Object.values(state.payChecks).find((x) => !x.kind && x.table === table && !x.done && x.amount === grand && (x.owedKey || '') === owedKey && Date.now() - x.createdAt < 10 * 60 * 1000);
    if (again) return send(res, 200, { url: again.url });
    const ref = 'sv-' + crypto.randomBytes(8).toString('hex');
    const base = publicBase(req);
    try {
      const r = await sumupFetch('/v0.1/checkouts', { method: 'POST', body: JSON.stringify({
        checkout_reference: ref, amount: Math.round(grand) / 100, currency: PAY_CUR, merchant_code: SUMUP_MERCHANT,
        description: ('Surf Ventura tab - ' + table + (owedList.length ? ' + unpaid' : '')).slice(0, 100),
        redirect_url: base + '/?pay=' + ref + (VENUE_KEY ? '&k=' + encodeURIComponent(VENUE_KEY) : ''),
        return_url: base + '/api/pay/webhook', hosted_checkout: { enabled: true } }) });
      const c = await r.json().catch(() => ({}));
      if (!r.ok || !c.id || !c.hosted_checkout_url) { console.warn('SumUp checkout failed:', r.status, JSON.stringify(c).slice(0, 300)); return send(res, 502, { error: 'Could not start the payment. Please pay at the bar.', code: 'sumup' }); }
      state.payChecks[ref] = { ref, id: c.id, table, amount: grand, tabAmount: tab.total, ...(owedList.length ? { owedIds: owedList.map((o) => o.id), owedAmount: owedSum, owedKey } : {}), url: c.hosted_checkout_url, createdAt: Date.now(), done: false };
      save();
      return send(res, 200, { url: c.hosted_checkout_url });
    } catch (e) { console.warn('SumUp checkout error:', e && e.message); return send(res, 502, { error: 'Could not start the payment. Please pay at the bar.', code: 'sumup' }); }
  }
  // ----- an unpaid tab, seen and paid by the person who owes it (profile customers only) -----
  if (method === 'GET' && pathname === '/api/owed') {
    const prof = profileFrom(req);
    if (!prof) return send(res, 200, { owed: [] });
    return send(res, 200, { owed: state.owedTabs.filter((o) => o.profile === prof.id).map((o) => ({ id: o.id, total: Math.round(o.total), at: o.closedAt, lines: o.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price })) })), pay: sumupOn() });
  }
  if (method === 'POST' && pathname === '/api/owed/pay') {
    if (!sumupOn()) return send(res, 404, { error: 'Online payment is not available.', code: 'off' });
    const prof = profileFrom(req), b = await readBody(req);
    const o = prof && state.owedTabs.find((x) => x.id === String(b.id || '') && x.profile === prof.id);
    if (!o) return send(res, 404, { error: 'Nothing to pay.', code: 'empty' });
    if (payMakeLimited(req)) return send(res, 429, { error: 'Too many attempts. Please try again later.', code: 'rate' });
    prunePayChecks();
    const again = Object.values(state.payChecks).find((x) => x.kind === 'owed' && !x.done && x.owedId === o.id && Date.now() - x.createdAt < 10 * 60 * 1000);
    if (again) return send(res, 200, { url: again.url });
    const ref = 'sv-' + crypto.randomBytes(8).toString('hex'), base = publicBase(req);
    try {
      const r = await sumupFetch('/v0.1/checkouts', { method: 'POST', body: JSON.stringify({
        checkout_reference: ref, amount: Math.round(o.total) / 100, currency: PAY_CUR, merchant_code: SUMUP_MERCHANT,
        description: ('Surf Ventura unpaid tab - ' + o.table).slice(0, 100),
        redirect_url: base + '/?pay=' + ref, return_url: base + '/api/pay/webhook', hosted_checkout: { enabled: true } }) });
      const c = await r.json().catch(() => ({}));
      if (!r.ok || !c.id || !c.hosted_checkout_url) { console.warn('SumUp owed checkout failed:', r.status, JSON.stringify(c).slice(0, 300)); return send(res, 502, { error: 'Could not start the payment. Please pay at the bar.', code: 'sumup' }); }
      state.payChecks[ref] = { ref, id: c.id, kind: 'owed', owedId: o.id, name: o.table, amount: Math.round(o.total), profile: prof.id, url: c.hosted_checkout_url, createdAt: Date.now(), done: false };
      save();
      return send(res, 200, { url: c.hosted_checkout_url });
    } catch (e) { console.warn('SumUp owed checkout error:', e && e.message); return send(res, 502, { error: 'Could not start the payment. Please pay at the bar.', code: 'sumup' }); }
  }
  if (method === 'POST' && pathname === '/api/pay/confirm') {
    const b = await readBody(req);
    const p = state.payChecks[String(b.ref || '')];
    if (!p) return send(res, 404, { error: 'Unknown payment.', code: 'unknown' });
    if (p.kind !== 'event' && p.kind !== 'order' && p.kind !== 'owed' && p.kind !== 'door' && !venueOk(req, url)) return send(res, 403, { error: 'Please scan the QR code at the bar to order.', code: 'no_key' });
    const status = await finalizePay(p).catch(() => 'pending');
    if (p.kind === 'event') return send(res, 200, { status, event: p.eventId, date: p.date, token: status === 'paid' ? p.token : undefined });
    if (p.kind === 'owed') return send(res, 200, { status, kind: 'owed', name: p.name });
    if (p.kind === 'door') return send(res, 200, { status, kind: 'door', bar: venueOk(req, url), ...(status === 'paid' && p.newProfile ? { newProfile: p.newProfile } : {}), name: p.name, people: p.people, amount: p.amount, event: p.eventId, title: (upcomingEvents().find((e) => e.id === p.eventId) || {}).title });
    if (p.kind === 'order') return send(res, 200, { status, kind: 'order', name: p.table, lines: status === 'paid' ? p.items.map((i) => ({ name: i.name, qty: i.qty })) : undefined });
    return send(res, 200, { status, name: p.table });
  }
  if (method === 'POST' && pathname === '/api/pay/webhook') {
    // SumUp tells us a checkout changed. We never trust the body: we only use it to find our own pending checkout, then ask SumUp for the real status.
    let b = {}; try { b = await readBody(req); } catch (e) {}
    const id = String(b.id || b.checkout_id || (b.payload && (b.payload.checkout_id || b.payload.id)) || '');
    const p = id && Object.values(state.payChecks).find((x) => x.id === id);
    if (p) await finalizePay(p).catch(() => {});
    return send(res, 200, { ok: true });
  }
  if (method === 'GET' && pathname === '/api/table') {
    const table = cleanTable(url.searchParams.get('name') || url.searchParams.get('table'));
    if (!table) return send(res, 400, { error: 'Missing name' });
    const orders = state.orders
      .filter((o) => o.table === table)
      .map(({ id, items, status, createdAt }) => ({ id, items, status, createdAt }));
    return send(res, 200, { orders, tab: tabFor(table), rate: rateableTab(table), payOnline: sumupOn(), fun: funOn() && (BARTENDER_NAME || RUNNER_NAME) ? { name: BARTENDER_NAME, runner: RUNNER_NAME } : null,
      cheersBack: (() => { pruneCheers(); const c = [...cheers].reverse().find((x) => x.table === table && x.back && Date.now() - x.backAt < 5 * 60 * 1000); return c && funOn() ? { id: c.id, from: c.from } : null; })() });
  }
  if (method === 'POST' && pathname === '/api/orders') {
    const body = await readBody(req);
    if (!orderingOpen()) return send(res, 403, { error: 'Ordering is closed right now.', code: 'closed' });
    const table = cleanTable(body.name || body.table);
    if (!table) return send(res, 400, { error: 'Enter your name.', code: 'no_name' });
    if (badName(table)) return send(res, 400, { error: 'Please use your real name.', code: 'bad_name' });
    if (!Array.isArray(body.items) || (!body.items.length && !body.free)) return send(res, 400, { error: 'Your order is empty.', code: 'empty' });
    const items = [];
    for (const row of body.items.slice(0, 40)) {
      const m = menu.find((x) => x.id === row.id);
      const qty = Math.floor(Number(row.qty));
      if (!m || !m.available) return send(res, 400, { error: 'An item is no longer available. Please refresh.', code: 'unavailable' });
      if (!(qty >= 1 && qty <= 20)) return send(res, 400, { error: 'Invalid quantity.', code: 'bad_qty' });
      if (items.filter((x) => x.id === m.id).reduce((n, x) => n + x.qty, qty) > MAX_PER_ITEM) return send(res, 400, { error: `At most ${MAX_PER_ITEM} of one drink per order.`, code: 'too_many_item', n: MAX_PER_ITEM });
      items.push({ id: m.id, name: m.name, price: m.price, qty });
    }
    if (items.reduce((n, x) => n + x.qty, 0) > MAX_PER_ORDER) return send(res, 400, { error: `At most ${MAX_PER_ORDER} drinks per order.`, code: 'too_many_order', n: MAX_PER_ORDER });
    const inVenue = venueOk(req, url);
    // Pay first: always without the QR key; with the bar's "pay before ordering" setting also at the bar (not for free-drink rewards, and tabs carry on if SumUp is down).
    if (!inVenue || (state.payAll && sumupOn() && !body.free)) {
      if (!inVenue && body.free) return send(res, 403, { error: 'Free drinks can only be used at the bar.', code: 'free_at_bar' });
      // The order is paid online first, and only then sent to the bar (see finalizeOrderPay).
      if (!sumupOn()) return send(res, 403, { error: 'Please scan the QR code at the bar to order.', code: 'no_key' });
      const total = sub(items);
      if (!(total > 0)) return send(res, 400, { error: 'Your order is empty.', code: 'empty' });
      const ipk = clientIp(req), nowT = Date.now(), recentP = (payMakes.get(ipk) || []).filter((t) => nowT - t < 10 * 60 * 1000);
      if (recentP.length >= 6) return send(res, 429, { error: 'Too many attempts. Please wait a few minutes.', code: 'rsvp_rate' });
      recentP.push(nowT); payMakes.set(ipk, recentP);
      prunePayChecks();
      const ref = 'sv-' + crypto.randomBytes(8).toString('hex');
      const base = publicBase(req), noteTxt = String(body.note || '').slice(0, 140);
      try {
        const r = await sumupFetch('/v0.1/checkouts', { method: 'POST', body: JSON.stringify({
          checkout_reference: ref, amount: Math.round(total) / 100, currency: PAY_CUR, merchant_code: SUMUP_MERCHANT,
          description: ('Surf Ventura order - ' + table).slice(0, 100),
          redirect_url: base + '/?pay=' + ref + (VENUE_KEY && inVenue ? '&k=' + encodeURIComponent(VENUE_KEY) : ''), return_url: base + '/api/pay/webhook', hosted_checkout: { enabled: true } }) });
        const c = await r.json().catch(() => ({}));
        if (!r.ok || !c.id || !c.hosted_checkout_url) { console.warn('SumUp checkout failed:', r.status, JSON.stringify(c).slice(0, 300)); return send(res, 502, { error: 'Could not start the payment.', code: 'sumup' }); }
        const prof = profileFrom(req);
        state.payChecks[ref] = { ref, id: c.id, kind: 'order', inVenue, table, items, note: noteTxt, amount: total, profile: prof ? prof.id : '', url: c.hosted_checkout_url, createdAt: Date.now(), done: false, dk: crypto.randomBytes(5).toString("hex") };
        save();
        return send(res, 202, { pay: c.hosted_checkout_url, dk: state.payChecks[ref].dk });
      } catch (e) { console.warn('SumUp checkout error:', e && e.message); return send(res, 502, { error: 'Could not start the payment.', code: 'sumup' }); }
    }
    const order = {
      id: state.nextId++, table, items,
      note: String(body.note || '').slice(0, 140),
      status: 'new', createdAt: Date.now(), dk: crypto.randomBytes(5).toString('hex'),
    };
    const prof = profileFrom(req); if (prof) { order.profile = prof.id; touchSeen(prof); }
    if (body.free) {   // redeem a loyalty reward: one drink up to the price cap, at no charge
      const fm = menu.find((x) => x.id === String(body.free));
      if (!prof || loyaltyView(prof).earned < 1) return send(res, 409, { error: 'No free drink to use right now.', code: 'no_reward' });
      if (!fm || !fm.available || isFoodItem(fm.id) || fm.price > LOYALTY_MAX) return send(res, 400, { error: 'That drink cannot be the free one.', code: 'bad_free' });
      items.push({ id: fm.id, name: fm.name, price: 0, qty: 1, free: true });
      order.loyaltyFree = true; loyal(prof).redeemed += 1; saveProfiles();
    }
    pushOrder(order);
    save(); broadcast('orders');
    return send(res, 201, { id: order.id, barOffline: !barOnline(), dk: order.dk });
  }

  // ----- customer profile -----
  if (pathname.startsWith('/api/profile/')) {
    const ip = clientIp(req);
    const cleanFirst = (v) => cleanName(String(v || '').replace(/\s+/g, ' ')).slice(0, 25);
    const cleanInit = (v) => { const m = String(v || '').trim().match(/\p{L}/u); return m ? m[0].toLocaleUpperCase() : ''; };
    if (method === 'POST' && pathname === '/api/profile/create') {
      if (profileMakeLimited(ip)) return send(res, 429, { error: 'Too many attempts. Please wait a while.', code: 'rate' });
      const body = await readBody(req);
      const name = cleanFirst(body.name), init = cleanInit(body.init);
      if (!name || !init) return send(res, 400, { error: 'Enter your first name and last initial.' });
      if (badName(name)) return send(res, 400, { error: 'Please use your real name.', code: 'bad_name' });
      if (Object.keys(profiles).length >= 20000) return send(res, 503, { error: 'Profiles are full right now.' });
      const em = String(body.email || '').trim().toLowerCase().slice(0, 120);   // optional, for event updates
      if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return send(res, 400, { error: 'Enter a valid email address.', code: 'bad_email' });
      if (em && Object.values(profiles).some((x) => x.email === em && !x.pendingDeletion)) return send(res, 409, { error: 'That email is already used by another profile.', code: 'email_taken' });
      let id; do { id = crypto.randomBytes(8).toString('hex'); } while (profiles[id]);
      const token = crypto.randomBytes(24).toString('base64url');
      const p = { id, token, code: newCode(), name, init, avatar: '', createdAt: Date.now(), lastSeen: Date.now(), orders: [] };
      if (em) p.email = em;
      if (body.lang === 'it' || body.lang === 'en') p.lang = body.lang;
      if (em && emailOn()) { p.codeMails = [Date.now()]; codeMail(em, p.code, p.lang, 'recovery').catch(() => {}); }
      profiles[id] = p; saveProfiles();
      return send(res, 201, { id, token, profile: profileView(p) });
    }
    if (method === 'POST' && pathname === '/api/profile/restore') {
      if (codeLocked(ip)) return send(res, 429, { error: 'Too many tries. Please wait a few minutes.' });
      const code = normCode((await readBody(req)).code);
      const p = code && Object.values(profiles).find((x) => x.code === code);
      if (!p) {
        const recent = (codeFails.get(ip) || []).filter((t) => Date.now() - t < 15 * 60 * 1000); recent.push(Date.now()); codeFails.set(ip, recent);
        return send(res, 404, { error: "That code didn't match a profile." });
      }
      if (p.pendingDeletion) return send(res, 403, { error: 'This profile is pending deletion. Ask the bar if you want to keep it.' });
      p.lastSeen = Date.now(); saveProfiles();
      return send(res, 200, { id: p.id, token: p.token, profile: profileView(p) });
    }
    // Sign in with an emailed one-time code. Always answers the same way, so it cannot be used to find out who has a profile.
    if (method === 'POST' && pathname === '/api/profile/email-code') {
      if (!emailOn()) return send(res, 503, { error: 'Email sign-in is not available.', code: 'mail_off' });
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return send(res, 400, { error: 'Enter a valid email address.', code: 'bad_email' });
      const asks = (mailAsks.get(email) || []).filter((t) => Date.now() - t < 15 * 60 * 1000), ipAsks = (mailAsks.get('ip:' + ip) || []).filter((t) => Date.now() - t < 15 * 60 * 1000);
      if (asks.length >= 3 || ipAsks.length >= 10) return send(res, 429, { error: 'Too many tries. Please wait a few minutes.', code: 'rate' });
      asks.push(Date.now()); ipAsks.push(Date.now()); mailAsks.set(email, asks); mailAsks.set('ip:' + ip, ipAsks);
      const p = Object.values(profiles).filter((x) => x.email === email && !x.pendingDeletion).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0))[0];
      if (p) {
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        mailCodes.set(email, { hash: keyHash(code).toString('hex'), exp: Date.now() + 10 * 60 * 1000, tries: 0, id: p.id });
        codeMail(email, code, p.lang || body.lang).catch(() => {});
      }
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/profile/email-verify') {
      if (codeLocked(ip)) return send(res, 429, { error: 'Too many tries. Please wait a few minutes.' });
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase().slice(0, 120), code = String(body.code || '').replace(/\D/g, '');
      const c = mailCodes.get(email);
      const fail = () => { const recent = (codeFails.get(ip) || []).filter((t) => Date.now() - t < 15 * 60 * 1000); recent.push(Date.now()); codeFails.set(ip, recent); return send(res, 404, { error: "That code didn't work. Ask for a new one." }); };
      if (!c || c.exp < Date.now() || c.tries >= 5) { mailCodes.delete(email); return fail(); }
      c.tries++;
      if (!crypto.timingSafeEqual(keyHash(code), Buffer.from(c.hash, 'hex'))) return fail();
      mailCodes.delete(email);
      const p = profiles[c.id];
      if (!p || p.pendingDeletion) return fail();
      p.lastSeen = Date.now(); saveProfiles();
      return send(res, 200, { id: p.id, token: p.token, profile: profileView(p) });
    }
    const me = profileFrom(req);
    if (!me) return send(res, 401, { error: 'No profile on this phone.', code: 'no_profile' });
    if (method === 'GET' && pathname === '/api/profile/me') {
      touchSeen(me);
      return send(res, 200, { profile: profileView(me) });
    }
    if (method === 'POST' && pathname === '/api/profile/update') {
      const body = await readBody(req);
      const name = cleanFirst(body.name), init = cleanInit(body.init);
      if (!name || !init) return send(res, 400, { error: 'Enter your first name and last initial.' });
      if (badName(name)) return send(res, 400, { error: 'Please use your real name.', code: 'bad_name' });
      me.name = name; me.init = init;
      if (body.email !== undefined) {   // optional: the address for sign-in codes and event emails ('' removes it)
        const em = String(body.email || '').trim().toLowerCase().slice(0, 120);
        if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return send(res, 400, { error: 'Enter a valid email address.', code: 'bad_email' });
        if (em && Object.values(profiles).some((x) => x.id !== me.id && x.email === em && !x.pendingDeletion)) return send(res, 409, { error: 'That email is already used by another profile.', code: 'email_taken' });
        const changed = em && em !== me.email;
        me.email = em;
        // a newly added or changed address gets the recovery code (at most 3 a day per profile, so it cannot be used to spam someone)
        if (changed && emailOn()) {
          me.codeMails = (me.codeMails || []).filter((t) => Date.now() - t < 24 * 3600 * 1000);
          if (me.codeMails.length < 3) { me.codeMails.push(Date.now()); codeMail(em, me.code, me.lang || body.lang, 'recovery').catch(() => {}); }
        }
      }
      saveProfiles();
      return send(res, 200, { profile: profileView(me) });
    }
    if (method === 'GET' && pathname === '/api/profile/events') return send(res, 200, { events: profileRegistrations(me.id) });
    if (method === 'POST' && pathname === '/api/profile/events/cancel') {
      const body = await readBody(req);
      const k = rsvpKey(String(body.eventId), String(body.date));
      const list = rsvps[k] || [];
      if (list.some((r) => r.profile === me.id && r.paid)) return send(res, 409, { error: 'This registration was paid online, so it cannot be cancelled here. Please contact the bar.', code: 'rsvp_paid' });
      const next = list.filter((r) => r.profile !== me.id);
      if (next.length === list.length) return send(res, 404, { error: 'Registration not found.', code: 'rsvp_notfound' });
      rsvps[k] = next; saveRsvps(); broadcast('events');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/profile/lang') {
      const body = await readBody(req);
      if (body.lang !== 'it' && body.lang !== 'en') return send(res, 400, { error: 'Unknown language.' });
      me.lang = body.lang; saveProfiles();
      return send(res, 200, { profile: profileView(me) });
    }
    if (method === 'POST' && pathname === '/api/profile/new-code') {
      me.code = newCode(); saveProfiles();
      return send(res, 200, { profile: profileView(me) });
    }
    if (method === 'POST' && pathname === '/api/profile/avatar') {
      let buf;
      try { buf = await readBuffer(req, 600 * 1024); } catch { res.setHeader('Connection', 'close'); res.on('finish', () => req.destroy()); return send(res, 413, { error: 'That picture is too large.' }); }
      const ext = sniffImage(buf);
      if (!ext) return send(res, 400, { error: 'Please choose a JPG, PNG or WebP picture.' });
      const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
      storage.queueFile('uploads/' + name, buf, IMAGE_TYPES[ext]);
      dropAvatar(me);
      me.avatar = name; saveProfiles();
      return send(res, 200, { profile: profileView(me) });
    }
    if (method === 'POST' && pathname === '/api/profile/avatar-remove') {
      dropAvatar(me); saveProfiles();
      return send(res, 200, { profile: profileView(me) });
    }
    if (method === 'POST' && pathname === '/api/profile/delete') {
      if (hasOrders(me)) {
        // Orders must stay on the bar's records, so the profile is only marked. The phone loses access, sharing stops, the bar removes it later.
        me.pendingDeletion = Date.now(); me.token = crypto.randomBytes(24).toString('base64url');
        saveProfiles();
        return send(res, 200, { ok: true, pending: true });
      }
      dropAvatar(me); unlinkRsvps(me.id); delete profiles[me.id]; saveProfiles();
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'Not found' });
  }

  // ----- bartender (PIN) -----
  if (pathname.startsWith('/api/bar/')) {
    if (!isBar(req)) return send(res, pinLocked(clientIp(req)) ? 429 : 401, { error: pinLocked(clientIp(req)) ? 'Too many wrong PINs. Try again in 10 minutes.' : 'Wrong PIN' });

    if (method === 'POST' && pathname === '/api/bar/pay-alerts/resolve') {
      const { id } = await readBody(req);
      state.payAlerts = state.payAlerts.filter((a) => a.id !== String(id || ''));
      save(); broadcast('orders');
      return send(res, 200, { ok: true });
    }
    if (method === 'GET' && pathname === '/api/bar/doodles') return send(res, 200, { doodles: ((state.paint && state.paint.doodles) || []).slice(-40).reverse().map((x) => ({ id: x.id, at: x.at, name: x.name, hidden: !!x.hidden, strokes: x.strokes })) });
    if (method === 'POST' && pathname === '/api/bar/doodle') {   // hide (or bring back) one doodle on the big screen
      const b = await readBody(req), x = ((state.paint && state.paint.doodles) || []).find((d) => d.id === Number(b.id));
      if (!x) return send(res, 404, { error: 'No such doodle' });
      x.hidden = b.hidden !== false; state.paint.doodleRm = (Number(state.paint.doodleRm) || 0) + 1; save(); broadcast('game');
      return send(res, 200, { ok: true });
    }
    if (method === 'GET' && pathname === '/api/bar/spot-tour') return send(res, 200, { phase: spotLive.phase, now: Date.now(), tour: tourView('', Date.now()), cfg: state.spotTour ? { total: state.spotTour.total, breakAfter: state.spotTour.breakAfter, breakMin: state.spotTour.breakMin } : null });
    if (method === 'POST' && pathname === '/api/bar/spot-tour') {   // run Spot the Difference Night from the bar panel
      const b = await readBody(req), now = Date.now(), a = String(b.action || '');
      if (a === 'start') { state.spotTour = tourNew(b); spotLive.phase = 'register'; spotLive.round = null; spotLive.result = null; palLog('Spot the Difference Night begins. Pal will be judging.'); }
      else if (!tour()) return send(res, 409, { error: 'The tournament is not running.' });
      else if (a === 'begin') { if (spotLive.phase !== 'register') return send(res, 409, { error: 'Registration is not open.' }); if (tourStandings(now).filter((x) => x.players > 0).length < 2) return send(res, 409, { error: 'Need at least 2 tables.' }); spotNewRound(now); palLog('Spot the Difference Night: registration closed, round 1 is on.'); }
      else if (a === 'next') { const T = tour(); if (spotLive.phase === 'break') T.breakUntil = now; else if (spotLive.phase === 'result') spotLive.result.until = now; else if (spotLive.phase === 'idle') spotNewRound(now); }
      else if (a === 'break') { const T = tour(); if (['idle', 'result'].includes(spotLive.phase)) { T.breakDone = true; T.breakUntil = now + T.breakMin * 60000; spotLive.phase = 'break'; spotLive.round = null; spotLive.result = null; } else { T.breakAfter = T.round + 1; T.breakDone = false; } }
      else if (a === 'skip') { if (spotLive.phase === 'play') spotFinish(now, false); else if (spotLive.phase === 'lobby') spotLive.round.startsAt = now; }
      else if (a === 'winners') tourFinishNight(now);
      else if (a === 'end') { state.spotTour.on = false; spotLive.phase = 'idle'; spotLive.round = null; spotLive.result = null; }
      else return send(res, 400, { error: 'Unknown action' });
      save(); broadcast('game'); return send(res, 200, { phase: spotLive.phase, now: Date.now(), tour: tourView('', Date.now()) });
    }
    if (method === 'GET' && pathname === '/api/bar/venue-link') return send(res, 200, { required: !!VENUE_KEY, key: VENUE_KEY });
    if (method === 'POST' && pathname === '/api/bar/paint') {
      // Paint night mode on/off, or remove the reference photo
      const b = await readBody(req);
      if (b.mode !== undefined) { if (b.mode === 'standard') b.mode = 'collective'; if (!['off', 'paint', 'collective', 'spot'].includes(b.mode)) return send(res, 400, { error: 'Unknown mode' }); state.paint.spot = b.mode === 'spot'; if (b.mode !== 'spot') { b.on = b.mode !== 'off'; b.collective = b.mode === 'collective'; } }   // Game mode: Standard night, Paint night or Spot the Difference (the wall plays the game all night); one switch: standard night, Standard night (collective color, the default way Pal paints) or Paint night (photo); never both
      if (b.on !== undefined) { const on = !!b.on; if (on && !state.paint.on) { state.paint.drinks = 0; state.paint.last = null; state.paint.recent = []; state.paint.colors = {}; state.paint.dk = {}; doodleClear(); palLog(PAL_PLACES.studio.diary); } if (!on && state.paint.on) palLog('Closed the studio after ' + (Number(state.paint.drinks) || 0) + ' drinks. A bow, then bed.'); state.paint.on = on; }
      if (b.levels !== undefined) {
        const l = Array.isArray(b.levels) ? b.levels.map((n) => Math.round(Number(n))) : [];
        if (l.length !== 4 || l.some((n) => !Number.isFinite(n) || n < 1 || n > 999) || l.some((n, i) => i && n <= l[i - 1])) return send(res, 400, { error: 'Enter four numbers from 1 to 999, each higher than the one before' });
        state.paint.levels = l;
      }
      if (typeof b.glasses === 'boolean') state.paint.glasses = b.glasses;   // Standard night: draw each drink's glass, or only abstract splashes
      if (b.resetPaint) state.paint.resetReq = Date.now();   // the big screen saves the painting, then wipes the canvas and Pal starts sober again
      if (b.saveNow) state.paint.saveReq = Date.now();   // the big screen sees this and saves what is on the easel right now
      if (b.resetDrinks) { state.paint.drinks = 0; state.paint.last = null; state.paint.recent = []; state.paint.colors = {}; doodleClear(); }
      if (b.collective !== undefined) state.paint.collective = !!b.collective;
      if (b.removeImage && state.paint.image) { try { fs.unlinkSync(path.join(UPLOAD_DIR, state.paint.image)); } catch {} state.paint.image = ''; }
      save(); broadcast('game');
      return send(res, 200, { paint: paintView() });
    }
    if (method === 'GET' && pathname === '/api/bar/paintings') return send(res, 200, { paintings: paintingsView() });
    if (method === 'POST' && pathname === '/api/bar/paintings/delete') {
      const b = await readBody(req), i = state.paintings.findIndex((p) => p.id === String(b.id || ''));
      if (i < 0) return send(res, 404, { error: 'Not found' });
      const [old] = state.paintings.splice(i, 1); try { fs.unlinkSync(path.join(UPLOAD_DIR, old.file)); } catch {} storage.deleteFile('uploads/' + old.file).catch(() => {});
      save(); return send(res, 200, { paintings: paintingsView() });
    }
    if (method === 'POST' && pathname === '/api/bar/paint/image') {
      let buf;
      try { buf = await readBuffer(req, 12 * 1024 * 1024); } catch { res.setHeader('Connection', 'close'); res.on('finish', () => req.destroy()); return send(res, 413, { error: 'That picture is too big. Please use one under 12 MB.' }); }
      const ext = sniffImage(buf);
      if (!ext) return send(res, 400, { error: 'Please choose a JPG, PNG or WebP picture.' });
      const name = crypto.randomBytes(12).toString('hex') + '.' + ext;   // plain hex, as the /uploads route requires
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
      storage.queueFile('uploads/' + name, buf, IMAGE_TYPES[ext]);
      if (state.paint.image) { try { fs.unlinkSync(path.join(UPLOAD_DIR, state.paint.image)); } catch {} }
      state.paint.image = name;
      save(); broadcast('game');
      return send(res, 200, { paint: paintView() });
    }
    if (method === 'POST' && pathname === '/api/bar/crew') {
      const b = await readBody(req);
      if (!VOYAGE_ON) return send(res, 404, { error: 'Crew night is switched off' });
      if (b.action === 'start') {
        const t = Math.floor(Number(b.target)); const target = t >= 8 && t <= 400 ? t : CREW_TARGET;
        state.crew = { on: true, startedAt: Date.now(), target, served: {}, km: 0, cleared: false, stamped: {}, ended: false };
      } else if (b.action === 'target') {
        const t = Math.floor(Number(b.target)); if (!crewLive()) return send(res, 409, { error: 'No crew night running.' });
        if (!(t >= 8 && t <= 400)) return send(res, 400, { error: 'Pick a target between 8 and 400.' });
        state.crew.target = t;
        if (state.crew.cleared && crewCount(state.crew) < t) { state.crew.cleared = false; if (state.crew.last && state.crew.last.type === 'allclear') state.crew.last = { type: 'target', at: Date.now() }; }   // the goal was raised above where the night is: the flag is back and the stamp is earned again when it is reached (stamps already given are not repeated)
      } else if (b.action === 'demo') { voyageDemo = { at: Date.now() }; broadcast('game'); return send(res, 200, { crew: crewView(), voyage: voyageView() }); }
      else if (b.action === 'end') { if (state.crew && state.crew.on) state.crew.ended = true; }
      else if (b.action === 'off') state.crew = { on: false };
      else return send(res, 400, { error: 'Bad action' });
      save(); broadcast('game');
      return send(res, 200, { crew: crewView(), voyage: voyageView() });
    }
    if (method === 'GET' && pathname === '/api/bar/state') {
      barSeenAt = Date.now();
      const queue = state.orders.filter((o) => o.status === 'new' || o.status === 'making');
      const tables = [...new Set(state.orders.filter((o) => o.status !== 'cancelled').map((o) => o.table))];
      return send(res, 200, {
        queue,
        paint: paintView(),
        tabs: tables.map((t) => tabFor(t)).filter((tb) => tb.items.length).map((tb) => {
          const t = tb.table;
          const po = [...state.orders].reverse().find((o) => o.table === t && o.profile && profiles[o.profile]);
          const pr = po && profiles[po.profile];
          if (pr) { tb.member = true; tb.avatar = pr.avatar ? '/uploads/' + pr.avatar : ''; tb.initial = (pr.name[0] || '?').toUpperCase(); }
          return tb;
        }).sort((a, b) => a.table.localeCompare(b.table, undefined, { numeric: true })),
        menu: menu.map((i) => ({ ...withRecipe(i), sound: soundOf(i) })),
        sounds: SOUNDS,
        fun: funInfo(),
        soundsMuted: !!state.soundsMuted,
        announce: state.announce || 'off',
        tranquil: !!state.tranquil,
        payAll: !!state.payAll,
        ordering: orderingInfo(),
        cheers: (pruneCheers(), cheers.filter((c) => !c.back && Date.now() - c.at < 2 * 60 * 1000).map(({ id, table, at }) => ({ id, table, at }))),
        cheersToday: cheersToday(),
        online: onlineCount(),
        payAlerts: state.payAlerts,
        owed: owedView(),
        goal: dayGoal(),
        crew: crewView(),
        voyage: voyageView(),
        recentClosed: state.closedTabs.filter((t) => !t.voidedAt).slice(-10).reverse().map((t) => ({ ...t, ref: closedRef(t), orders: undefined })),
      });
    }
    if (method === 'GET' && pathname === '/api/bar/members') {
      const liveMap = new Map(upcomingEvents().map((e) => [e.id, e]));
      const list = Object.values(profiles).map((p) => {
        const orders = p.orders || [];
        return { id: p.id, name: p.name, init: p.init, avatar: p.avatar ? '/uploads/' + p.avatar : '', code: p.code, createdAt: p.createdAt || 0, lastSeen: p.lastSeen || p.createdAt || 0,
          email: p.email || '', pendingDeletion: p.pendingDeletion || 0, orderCount: orders.length, total: orders.reduce((n, o) => n + (o.total || 0), 0), recent: orders.slice(-10).reverse(), events: profileRegistrations(p.id, liveMap) };
      }).sort((x, y) => y.lastSeen - x.lastSeen);
      return send(res, 200, { members: list });
    }
    { const m = method === 'POST' && pathname.match(/^\/api\/bar\/members\/([a-f0-9]+)\/delete$/);
      if (m) { const p = profiles[m[1]]; if (!p) return send(res, 404, { error: 'Not found' }); dropAvatar(p); unlinkRsvps(m[1]); delete profiles[m[1]]; saveProfiles(); return send(res, 200, { ok: true }); } }
    { const m = method === 'POST' && pathname.match(/^\/api\/bar\/members\/([a-f0-9]+)\/keep$/);
      if (m) { const p = profiles[m[1]]; if (!p) return send(res, 404, { error: 'Not found' }); delete p.pendingDeletion; saveProfiles(); return send(res, 200, { ok: true }); } }
    if (pathname.startsWith('/api/bar/owner/')) {
      if (!OWNER_PIN) return send(res, 403, { error: 'Owner PIN is not set on the server (OWNER_PIN).', code: 'owner_unset' });
      if (!ownerOk(req)) return send(res, ownerLocked(clientIp(req)) ? 429 : 401, { error: ownerLocked(clientIp(req)) ? 'Too many wrong PINs. Try again in 10 minutes.' : 'Wrong owner PIN' });
      if (method === 'GET' && pathname === '/api/bar/owner/costs') return send(res, 200, costReport());
      if (method === 'POST' && pathname === '/api/bar/owner/costs/ingredient') {
        const b = await readBody(req), name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
        const key = ingKey(b.key || name), price = num(b.price, 0, 100000), size = num(b.size, 0.001, 1000000);
        if (!key || !name || price == null || size == null || size <= 0) return send(res, 400, { error: 'Enter a name, a price and a pack size.' });
        const rec = { key, name, unit: b.unit === 'pc' ? 'pc' : 'ml', price, size };
        const i = costs.ingredients.findIndex((x) => x.key === key);
        if (i >= 0) costs.ingredients[i] = rec; else costs.ingredients.push(rec);
        saveCosts(); return send(res, 200, costReport());
      }
      if (method === 'POST' && pathname === '/api/bar/owner/costs/ingredient/delete') {
        const b = await readBody(req); costs.ingredients = costs.ingredients.filter((x) => x.key !== String(b.key || ''));
        saveCosts(); return send(res, 200, costReport());
      }
      if (method === 'POST' && pathname === '/api/bar/owner/costs/item') {
        const b = await readBody(req), id = String(b.id || '');
        if (!menu.some((i) => i.id === id)) return send(res, 404, { error: 'Unknown item' });
        if (b.portions !== undefined) {
          const price = num(b.price, 0, 100000), portions = num(b.portions, 1, 100000);
          if (price == null || portions == null) return send(res, 400, { error: 'Enter what you pay and how many servings it makes.' });
          costs.itemCosts[id] = { price, portions };
        } else if (b.cost === null || b.cost === '') delete costs.itemCosts[id];
        else { const c = num(b.cost, 0, 10000); if (c == null) return send(res, 400, { error: 'Enter a cost in euros.' }); costs.itemCosts[id] = c; }
        saveCosts(); return send(res, 200, costReport());
      }
      if (method === 'POST' && pathname === '/api/bar/owner/costs/running') {
        const b = await readBody(req), name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60), amount = num(b.amount, 0, 10000000);
        const category = RUN_CATS.includes(b.category) ? b.category : 'Other', freq = FREQ_PER_MONTH[b.freq] ? b.freq : null;
        if (!name || amount == null || !freq) return send(res, 400, { error: 'Enter a name, an amount and how often.' });
        const id = String(b.id || ''), i = costs.running.findIndex((x) => x.id === id);
        if (id && i < 0) return send(res, 404, { error: 'Unknown cost' });
        const rec = { id: id || crypto.randomBytes(5).toString('hex'), name, category, amount, freq };
        if (i >= 0) costs.running[i] = rec; else costs.running.push(rec);
        saveCosts(); return send(res, 200, costReport());
      }
      if (method === 'POST' && pathname === '/api/bar/owner/costs/running/delete') {
        const b = await readBody(req); costs.running = costs.running.filter((x) => x.id !== String(b.id || ''));
        saveCosts(); return send(res, 200, costReport());
      }
      if (method === 'POST' && pathname === '/api/bar/owner/costs/settings') {
        const b = await readBody(req), vat = num(b.vat, 0, 50), spill = num(b.spill, 0, 50), topMl = num(b.topMl, 0, 500);
        const neatMl = b.neatMl === undefined ? costs.settings.neatMl : num(b.neatMl, 1, 500), rocksMl = b.rocksMl === undefined ? costs.settings.rocksMl : num(b.rocksMl, 1, 500);
        if (vat == null || spill == null || topMl == null || neatMl == null || rocksMl == null) return send(res, 400, { error: 'Check the numbers.' });
        const dpw = b.daysPerWeek === undefined ? costs.settings.daysPerWeek : num(b.daysPerWeek, 1, 7);
        if (dpw == null) return send(res, 400, { error: 'Days open per week must be 1 to 7.' });
        costs.settings = { vat, spill, topMl, daysPerWeek: dpw, neatMl, rocksMl }; saveCosts(); return send(res, 200, costReport());
      }
      return send(res, 404, { error: 'Not found' });
    }
    if (method === 'GET' && pathname === '/api/bar/report/sumup-check') {
      // Day check: does every tab closed as "Card (bar)" have a matching card-reader payment at SumUp (same amount, close in time)?
      // Also lists reader payments with no tab. Read-only except that a matched tab remembers its SumUp code.
      if (!sumupOn()) return send(res, 400, { error: 'SumUp is not set up on the server.', code: 'no_sumup' });
      const asked = url.searchParams.get('date') || '', day = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : dayKey(Date.now());
      // tabs closed just after midnight can still claim a payment from the evening before (an hour at most)
      const got = await sumupReaders(new Date(dayAt(day).getTime() - 12 * 3600e3 - 2 * 3600e3), new Date(dayAt(day).getTime() + 12 * 3600e3 + 2 * 3600e3));
      if (got.error) return send(res, 502, got);
      const readers = got.readers;
      const tabs = state.closedTabs.filter((t) => isBarCardTab(t) && dayKey(t.closedAt) >= day && dayKey(t.closedAt) <= addDays(day, 1)).sort((a, b) => a.closedAt - b.closedAt);
      const hit = matchCardTabs(tabs, readers);
      const out = tabs.filter((t) => dayKey(t.closedAt) === day).map((t) => { const m = hit.get(t); return { id: t.id, table: t.table, total: Math.round(t.total), at: t.closedAt, ack: !m && !!t.sumupAck, match: m ? { code: m.code, at: m.at, status: m.status, mode: m.mode, desc: m.desc } : null }; });
      const extra = readers.filter((x) => !x.used && dayKey(x.at) === day).map((x) => ({ code: x.code, total: x.cents, at: x.at, status: x.status, mode: x.mode, desc: x.desc, ack: !!state.sumupAcks[x.code] }));
      const cash = state.closedTabs.filter((t) => !t.voidedAt && t.items.length && t.payMethod === 'cash' && !t.online && !t.remote && dayKey(t.closedAt) === day).sort((x, y) => x.closedAt - y.closedAt).map((t) => ({ id: t.id, table: t.table, total: Math.round(t.total), at: t.closedAt }));   // tabs marked cash that may really have been card
      return send(res, 200, { date: day, tabs: out, extra, cash, checked: out.length, matched: out.filter((x) => x.match).length, readerTotal: readers.filter((x) => dayKey(x.at) === day).length });
    }
    { const m = method === 'POST' && pathname.match(/^\/api\/bar\/tabs\/([^/]+)\/owe$/);
      if (m) {
        // The tab was closed as card but SumUp never got the payment: take it back out of the paid sales and keep it as an unpaid tab.
        const t = state.closedTabs.find((x) => x.id === m[1]);
        if (!t || t.voidedAt || t.payMethod !== 'card' || t.online) return send(res, 404, { error: 'Not found' });
        let profile = t.profile && profiles[t.profile] ? t.profile : '';
        if (!profile) { const f = (state.feedKeep || []).find((o) => o.profile && profiles[o.profile] && sameName(o.table, t.table) && o.createdAt >= (t.openedAt || t.closedAt - 24 * 3600e3) - 60e3 && o.createdAt <= t.closedAt); if (f) profile = f.profile; }
        state.closedTabs = state.closedTabs.filter((x) => x !== t);
        const { payMethod, sumupCode, sumupAck, ...rest } = t;
        state.owedTabs.push({ ...rest, ...(profile ? { profile } : {}), owedAt: Date.now() });
        save(); broadcast('orders');
        return send(res, 200, { ok: true });
      } }
    { const m = method === 'POST' && pathname.match(/^\/api\/bar\/owed\/([^/]+)\/(settle|forgive)$/);
      if (m) {
        const o = state.owedTabs.find((x) => x.id === m[1]);
        if (!o) return send(res, 404, { error: 'Not found' });
        if (m[2] === 'forgive') { (state.writtenOff ||= []).push({ ...o, writtenOffAt: Date.now() }); state.owedTabs = state.owedTabs.filter((x) => x !== o); save(); broadcast('orders'); return send(res, 200, { ok: true }); }
        const b = await readBody(req);
        if (b.method !== 'card' && b.method !== 'cash') return send(res, 400, { error: 'Pick card or cash.' });
        let sumup = null, code = '';
        if (b.method === 'card') {
          const g = await sumupGate(Math.round(o.total), o.table);
          if (g.blocked) return send(res, 409, { error: 'No SumUp card payment of this amount found yet.', code: 'no_sumup_match', total: Math.round(o.total) });
          sumup = g.sumup; code = g.code;
        }
        if (!state.owedTabs.includes(o)) return send(res, 404, { error: 'Not found' });
        settleOwed(o, b.method, code ? { sumupCode: code } : {});
        return send(res, 200, { ok: true, sumup });
      } }
    if (method === 'POST' && pathname === '/api/bar/report/sumup-assign') {
      // Link a bar-card tab to a SumUp reader payment by hand (when the automatic match missed it, e.g. a different amount).
      const b = await readBody(req), code = String(b.code || '').slice(0, 40);
      const t = state.closedTabs.find((x) => x.id === String(b.id || ''));
      if (!t || t.voidedAt || !t.items.length || t.online || t.remote || (t.payMethod !== 'card' && t.payMethod !== 'cash')) return send(res, 404, { error: 'Not found' });
      if (b.undo) { delete t.sumupCode; delete t.sumupManual; save(); return send(res, 200, { ok: true }); }
      if (!code) return send(res, 400, { error: 'Pick a payment.' });
      if (!sumupOn()) return send(res, 400, { error: 'SumUp is not set up on the server.' });
      const got = await sumupReaders(new Date(t.closedAt - 36 * 3600e3), new Date(t.closedAt + 36 * 3600e3));
      if (got.error) return send(res, 502, got);
      if (!got.readers.some((x) => x.code === code)) return send(res, 404, { error: 'That payment was not found at SumUp.' });
      if (t.payMethod === 'cash') { t.payMethod = 'card'; t.wasCash = true; }   // it was really paid by card
      t.sumupCode = code; t.sumupManual = Date.now(); delete t.sumupAck;
      delete state.sumupAcks[code];
      save(); broadcast();
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/report/sumup-ack') {
      // Acknowledge (or undo) an item on the card check page, e.g. a tab that was never actually paid.
      const b = await readBody(req), undo = !!b.undo;
      if (b.kind === 'tab') {
        const t = state.closedTabs.find((x) => x.id === String(b.id || ''));
        if (!t) return send(res, 404, { error: 'Not found' });
        if (undo) delete t.sumupAck; else t.sumupAck = Date.now();
      } else if (b.kind === 'payment') {
        const code = String(b.code || '').slice(0, 40);
        if (!code) return send(res, 400, { error: 'Missing code' });
        if (undo) delete state.sumupAcks[code]; else state.sumupAcks[code] = Date.now();
      } else return send(res, 400, { error: 'Bad request' });
      save();
      return send(res, 200, { ok: true });
    }
    { const m = method === 'POST' && pathname.match(/^\/api\/bar\/tabs\/([^/]+)\/sumup-check$/);
      if (m) {
        // Right after "Mark paid · Card": is there a card-reader payment of exactly this amount at SumUp?
        if (!sumupOn()) return send(res, 200, { result: 'off' });
        const tab = state.closedTabs.find((t) => t.id === m[1]);
        if (!tab || !isBarCardTab(tab)) return send(res, 404, { error: 'Not found' });
        const got = await sumupReaders(new Date(tab.closedAt - CARD_BEFORE_MS - 3600e3), new Date(Date.now() + 3600e3));
        if (got.error) return send(res, 200, { result: 'error', code: got.code, error: got.error });
        const tabs = state.closedTabs.filter((t) => isBarCardTab(t) && t.closedAt >= tab.closedAt - CARD_BEFORE_MS - 3600e3 && t.closedAt <= Date.now() + 3600e3).sort((a, b) => a.closedAt - b.closedAt);
        const mm = matchCardTabs(tabs, got.readers).get(tab);
        return send(res, 200, mm ? { result: 'found', code: mm.code } : { result: 'missing', total: Math.round(tab.total) });
      } }
    if (method === 'GET' && pathname === '/api/bar/report.csv') {
      // One row per sale (tabs and event tickets) for the chosen day, week or month, to open in Excel or Google Sheets.
      const rg = url.searchParams.get('range'), asked = url.searchParams.get('date') || '';
      const today = dayKey(Date.now()), anchor = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today, an = dayAt(anchor);
      let from = anchor, to = anchor;
      if (rg === 'month') { from = dayKey(new Date(an.getFullYear(), an.getMonth(), 1, 12).getTime()); to = dayKey(new Date(an.getFullYear(), an.getMonth() + 1, 0, 12).getTime()); }
      else if (rg === 'week') { from = addDays(anchor, -((an.getDay() + 6) % 7)); to = addDays(from, 6); }
      const it = url.searchParams.get('fmt') !== 'us', sep = it ? ';' : ',';
      const num = (cents) => { const v = (cents / 100).toFixed(2); return it ? v.replace('.', ',') : v; };
      const cell = (v) => { let x = String(v == null ? '' : v); if (/^[=+@\t\r]/.test(x)) x = "'" + x; return /[";,\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
      const clock = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
      const lines = (items) => items.map((i) => i.qty + ' x ' + ((i.name && (i.name.en || i.name.it)) || i.name || i.id)).join(', ');
      const rows = [];
      for (const t of state.closedTabs) {
        if (t.voidedAt || !t.items.length) continue;
        const d = dayKey(t.closedAt); if (d < from || d > to) continue;
        const pay = t.payMethod === 'cash' ? 'Cash' : t.payMethod === 'card' ? (t.remote ? 'Remote order (card online)' : t.online ? 'Card (online)' : 'Card (bar)') : 'Paid (type not set)';
        rows.push({ at: t.closedAt, r: [d, clock(t.closedAt), t.table, lines(t.items), num(t.total), pay, t.payRef || t.sumupCode || '', 'Tab'] });
      }
      if (today >= from && today <= to) {
        const open = [...new Set(state.orders.filter((o) => o.status !== 'cancelled').map((o) => o.table))].map(tabFor).filter((t) => t.items.length);
        for (const t of open) rows.push({ at: t.openedAt || Date.now(), r: [today, t.openedAt ? clock(t.openedAt) : '', t.table, lines(t.items), num(t.total), 'Open (not paid)', '', 'Tab'] });
      }
      for (const x of paidTickets(from, to)) rows.push({ at: x.at, r: [x.day, clock(x.at), x.name, x.event + ' x ' + x.people, num(x.amount), 'Card (online)', x.payRef || '', 'Event ticket'] });
      rows.sort((p, q) => p.at - q.at);
      const head = ['Date', 'Time', 'Customer', 'Items', 'Total (EUR)', 'Payment', 'SumUp code', 'Type'];
      const body = '\uFEFF' + [head, ...rows.map((x) => x.r)].map((r) => r.map(cell).join(sep)).join('\r\n') + '\r\n';
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="surfventura-' + (rg === 'month' || rg === 'week' ? rg : 'day') + '-' + from + '.csv"', 'Cache-Control': 'no-store' });
      return res.end(body);
    }
    if (method === 'GET' && pathname === '/api/bar/report') {
      const rg = url.searchParams.get('range');
      if (rg === 'week' || rg === 'month') return send(res, 200, buildRangeReport(rg, url.searchParams.get('date') || ''));
      return send(res, 200, buildReport(url.searchParams.get('date') || ''));
    }
    if (method === 'GET' && pathname === '/api/bar/events/edit') {
      const list = readJson(EVENTS_FILE, []);
      const used = new Set(), out = [];
      for (const ev of (Array.isArray(list) ? list : []).slice(0, 30)) {
        if (!ev || typeof ev !== 'object') continue;
        const title = bilingual(ev.title, 80);
        let id = slugify(ev.id || (typeof title === 'string' ? title : (title && (title.en || title.it)) || 'event')), n = 2;
        const base = id;
        while (used.has(id)) id = base + '-' + n++;
        used.add(id);
        const wd = typeof ev.weekday === 'string' ? WEEKDAYS.indexOf(ev.weekday.trim().toLowerCase()) : ev.weekday;
        out.push({
          id, short: cleanShort(ev.short), title, description: bilingual(ev.description, 1000), time: /^\d{1,2}:\d{2}$/.test(ev.time || '') ? ev.time : '',
          weekday: Number.isInteger(wd) && wd >= 0 && wd <= 6 ? WEEKDAYS[wd] : '',
          date: /^\d{4}-\d{2}-\d{2}$/.test(ev.date || '') ? ev.date : '',
          maxAttendees: Math.max(0, Math.floor(Number(ev.maxAttendees)) || 0), price: Math.max(0, Math.round(Number(ev.price)) || 0), rsvp: ev.rsvp !== false,
          link: typeof ev.link === 'string' ? ev.link : '', linkLabel: bilingual(ev.linkLabel, 30),
          lumaUrl: lumaUrlOk(ev.lumaUrl) ? ev.lumaUrl.trim() : '',
          image: typeof ev.image === 'string' && IMAGE_NAME.test(ev.image) ? ev.image : '',
          theme: normTheme(ev.theme),
          accent: typeof ev.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(ev.accent) ? ev.accent.toLowerCase() : '',
          fx: FX_IDS.includes(ev.fx) ? ev.fx : '',
          fxFull: FX_IDS.includes(ev.fx) && ev.fxFull === true,
          host: typeof ev.host === 'string' ? ev.host.trim().slice(0, 40) : '',
          showGuests: ev.showGuests !== false,
          location: typeof ev.location === 'string' ? ev.location.trim().slice(0, 120) : '',
          tbd: ev.tbd === true, tbdNote: bilingual(ev.tbdNote, 40), series: SERIES_IDS.includes(ev.series) ? ev.series : '',
        });
      }
      return send(res, 200, { events: out, weekdays: WEEKDAYS });
    }
    if (method === 'POST' && pathname === '/api/bar/events/image') {
      let buf;
      try { buf = await readBuffer(req, 3 * 1024 * 1024); } catch { res.setHeader('Connection', 'close'); res.on('finish', () => req.destroy()); return send(res, 413, { error: 'That picture is too large (max 3 MB).' }); }
      const ext = sniffImage(buf);
      if (!ext) return send(res, 400, { error: 'Please choose a JPG, PNG or WebP picture.' });
      const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
      storage.queueFile('uploads/' + name, buf, IMAGE_TYPES[ext]);
      return send(res, 201, { ok: true, file: name });
    }
    if (method === 'POST' && pathname === '/api/bar/events/short') {
      // Make, change or remove an event's short link (/s/<slug>). Works on a saved event straight away.
      const body = await readBody(req);
      const list = readEvents();
      const idx = list.findIndex((x) => x && x.id === body.id);
      if (idx < 0) return send(res, 404, { error: 'Save the event first.' });
      if (body.remove === true) { delete list[idx].short; writeJson(EVENTS_FILE, list); return send(res, 200, { ok: true, short: '' }); }
      const taken = new Set(list.filter((x, i) => i !== idx).map((x) => x && cleanShort(x.short)).filter(Boolean));
      let slug = '';
      if (typeof body.slug === 'string' && body.slug.trim()) {
        slug = cleanShort(body.slug);
        if (!slug) return send(res, 400, { error: 'Use 2 to 30 letters, numbers or dashes.' });
        if (taken.has(slug)) return send(res, 409, { error: 'That short link is already used by another event.' });
      } else { for (let i = 0; i < 20 && (!slug || taken.has(slug)); i++) slug = randomShort(); }
      list[idx].short = slug; writeJson(EVENTS_FILE, list);
      return send(res, 200, { ok: true, short: slug });
    }
    if (method === 'POST' && pathname === '/api/bar/events/save-one') {
      const body = await readBody(req);
      const ev = body.event || {};
      const r = cleanEvent(ev, 'This event');
      if (r.error) return send(res, 400, { error: r.error });
      const out = r.out, title = out.title;
      const list = readEvents();
      const want = typeof ev.id === 'string' && ev.id ? ev.id : '';
      let idx = want ? list.findIndex((x) => x && x.id === want) : -1;
      if (idx < 0 && list.length >= 30) return send(res, 400, { error: 'Too many events (max 30)' });
      const beforeEv = want ? upcomingEvents().find((e) => e.id === want) : null;
      const wasTbd = idx >= 0 && list[idx] && list[idx].tbd === true;
      const taken = new Set(list.filter((x, i) => i !== idx).map((x) => x && x.id));
      const base = slugify(want || (typeof title === 'string' ? title : (title.en || title.it)));
      let id = base, n = 2;
      while (taken.has(id)) id = base + '-' + n++;
      out.id = id;
      if (idx >= 0 && cleanShort(list[idx].short)) out.short = cleanShort(list[idx].short);   // the editor form doesn't carry it, so keep it
      if (idx >= 0) list[idx] = out; else list.push(out);
      writeJson(EVENTS_FILE, list);
      broadcast('events');
      lumaSyncAll().catch(() => {});
      if (beforeEv && emailOn()) {   // tell registered guests when the date, time, place or name changed
        const afterEv = upcomingEvents().find((e) => e.id === id);
        const key = (e) => [e.nextDate, e.time, e.location, pickL(e.title, 'en'), pickL(e.title, 'it')].join('|');
        if (afterEv && key(beforeEv) !== key(afterEv)) for (const r of rsvps[rsvpKey(beforeEv.id, beforeEv.nextDate)] || []) if (!r.walkin) eventMail('changed', afterEv, afterEv.nextDate, r, PUBLIC_URL);
      }
      let announced = 0, announceSkipped = 0;
      if (wasTbd && !out.tbd) {   // the date has just been set: tell everyone who said they were interested
        const afterEv = upcomingEvents().find((e) => e.id === id), todo = (interest[id] || []).filter((r) => r.email && !r.notified);
        if (afterEv && todo.length) {
          if (!emailOn()) announceSkipped = todo.length;
          else {
            announced = todo.length; const base = publicBase(req);
            (async () => { for (const r of todo) { eventMail('announced', afterEv, afterEv.nextDate, r, base); r.notified = afterEv.nextDate; await new Promise((ok) => setTimeout(ok, 600)); } saveInterest(); })().catch(() => {});
          }
        }
      }
      return send(res, 200, { ok: true, id, announced, announceSkipped });
    }
    if (method === 'POST' && pathname === '/api/bar/events/delete') {
      const body = await readBody(req);
      const id = typeof body.id === 'string' ? body.id : '';
      const list = readEvents();
      const next = list.filter((x) => !(x && x.id === id));
      if (next.length === list.length) return send(res, 404, { error: 'Event not found' });
      const gone = upcomingEvents().find((e) => e.id === id);
      if (gone) {   // cancelled: email the guests and raise a refund alert for anyone who paid
        for (const r of rsvps[rsvpKey(gone.id, gone.nextDate)] || []) {
          if (r.walkin) continue;
          eventMail('cancelled', gone, gone.nextDate, r, PUBLIC_URL);
          if (r.paid && !r.cash) state.payAlerts.push({ id: newTabId(), table: r.name + ' \u00b7 ' + pickL(gone.title, 'en'), amount: r.paidAmount || 0, at: Date.now(), tx: r.payRef || '', why: 'The event was deleted. Refund this ticket in the SumUp app.' });
        }
        save();
      }
      writeJson(EVENTS_FILE, next);
      if (interest[id]) { delete interest[id]; saveInterest(); }
      broadcast('events');
      return send(res, 200, { ok: true });
    }
    if (pathname === '/api/bar/florence/sources') {   // the places the Florence page reads events from, and how the last read of each went
      if (method === 'POST') {
        const b = await readBody(req).catch(() => null), old = readJson(FLORENCE_SOURCES_FILE, []), out = [];
        for (const x of (b && Array.isArray(b.sources) ? b.sources : []).slice(0, 20)) {
          const url = String(x && x.url || '').trim().slice(0, 500);
          if (!/^https?:\/\/[^\s]+$/i.test(url)) continue;
          const prev = old.find((o) => o.url === url) || {};
          out.push({ ...prev, name: String(x.name || '').trim().slice(0, 60) || url.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0], type: prev.type || 'auto', url });
        }
        writeJson(FLORENCE_SOURCES_FILE, out); florenceSync();
        return send(res, 200, { ok: true, count: out.length });
      }
      if (method === 'GET') { const f = readJson(FLORENCE_FEED_FILE, {}); return send(res, 200, { sources: readJson(FLORENCE_SOURCES_FILE, []).map(({ name, url }) => ({ name, url })), status: Array.isArray(f.sources) ? f.sources : [], updated: f.updated || '', checked: f.checked || '', syncing: florenceSyncing }); }
    }
    if (method === 'GET' && pathname === '/api/bar/events') {
      return send(res, 200, upcomingEvents().map((e) => {
        const local = (rsvps[rsvpKey(e.id, e.nextDate)] || []).map(({ token, profile, ...a }) => ({ ...a, member: !!profile }));
        const fd = e.recurring ? addDays(e.nextDate, 7) : '', following = fd ? { date: fd, attendees: (rsvps[rsvpKey(e.id, fd)] || []).map(({ token, profile, ...a }) => ({ ...a, member: !!profile })) } : null;   // next week's sign-ups
        const c = e.lumaUrl && lumaCache[e.lumaUrl];
        return {
          ...e,
          interested: (interest[e.id] || []).map((r) => ({ ...r })),
          attendees: local,
          following,
          luma: e.lumaUrl ? { guests: lumaGuestsFor(e, local), at: c ? c.at || 0 : 0, error: c ? c.error || '' : '', configured: !!LUMA_KEY } : null,
        };
      }).concat(tbdEvents().map((e) => ({ ...e, attendees: [], following: null, luma: null, interested: (interest[e.id] || []).map((r) => ({ ...r })) }))));
    }
    if (method === 'GET' && pathname === '/api/bar/event-interest') {   // the emails behind an undated event, newest first
      const id = String(url.searchParams.get('id') || '');
      return send(res, 200, { list: (interest[id] || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0)) });
    }
    if (method === 'POST' && pathname === '/api/bar/event-interest/remove') {
      const b = await readBody(req), id = String(b.id || ''), email = String(b.email || '').trim().toLowerCase();
      const list = interest[id] || [], next = list.filter((r) => r.email !== email);
      if (next.length === list.length) return send(res, 404, { error: 'Not on the list' });
      interest[id] = next; saveInterest(); broadcast('events'); return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/photos/image') {   // one resized picture (full size or thumbnail); /api/bar/photos/add ties them together
      let buf;
      try { buf = await readBuffer(req, 3 * 1024 * 1024); } catch { res.setHeader('Connection', 'close'); res.on('finish', () => req.destroy()); return send(res, 413, { error: 'That picture is too large (max 3 MB).' }); }
      const ext = sniffImage(buf);
      if (!ext) return send(res, 400, { error: 'Please choose a JPG, PNG or WebP picture.' });
      const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
      storage.queueFile('uploads/' + name, buf, IMAGE_TYPES[ext]);
      return send(res, 201, { ok: true, file: name });
    }
    if (method === 'POST' && pathname === '/api/bar/photos/add') {
      const b = await readBody(req), ok = (f) => typeof f === 'string' && /^[a-f0-9]{16,40}\.(jpg|png|webp)$/.test(f) && fs.existsSync(path.join(UPLOAD_DIR, f));
      if (!ok(b.file)) return send(res, 400, { error: 'Upload the picture first.' });
      if (photos.length >= 400) return send(res, 400, { error: 'The gallery is full (max 400 pictures).' });
      const p = { id: crypto.randomBytes(6).toString('hex'), file: b.file, thumb: ok(b.thumb) ? b.thumb : '', caption: String(b.caption || '').trim().slice(0, 140), w: Math.max(0, Math.min(10000, Number(b.w) || 0)), h: Math.max(0, Math.min(10000, Number(b.h) || 0)), at: Date.now() };
      photos.unshift(p); savePhotos(); broadcast('photos');
      return send(res, 200, { ok: true, photo: photoView(p) });
    }
    if (method === 'POST' && pathname === '/api/bar/photos/edit') {
      const b = await readBody(req), p = photos.find((x) => x.id === b.id);
      if (!p) return send(res, 404, { error: 'No such picture' });
      if (typeof b.caption === 'string') p.caption = b.caption.trim().slice(0, 140);
      if (b.top === true) { photos = photos.filter((x) => x !== p); photos.unshift(p); }
      savePhotos(); broadcast('photos'); return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/photos/delete') {
      const b = await readBody(req), i = photos.findIndex((x) => x.id === b.id);
      if (i < 0) return send(res, 404, { error: 'No such picture' });
      const [p] = photos.splice(i, 1); savePhotos(); dropUpload(p.file); dropUpload(p.thumb); broadcast('photos');
      return send(res, 200, { ok: true });
    }
    if (method === 'GET' && pathname === '/api/bar/series-list') {   // everyone on a series mailing list, newest first (tokens are not sent)
      const id = String(url.searchParams.get('id') || '');
      return send(res, 200, { list: (mailing[id] || []).map(({ token, ...r }) => r).sort((a, b) => (b.at || 0) - (a.at || 0)) });
    }
    if (method === 'POST' && pathname === '/api/bar/series-list/remove') {
      const b = await readBody(req), id = String(b.id || ''), email = String(b.email || '').trim().toLowerCase();
      const list = mailing[id] || [], next = list.filter((r) => r.email !== email);
      if (next.length === list.length) return send(res, 404, { error: 'Not on the list' });
      mailing[id] = next; saveMailing(); return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/luma/refresh') {
      await lumaSyncAll();
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && (pathname === '/api/bar/rsvp/add' || pathname === '/api/bar/rsvp/walkin')) {
      const body = await readBody(req);
      const ev = eventsAhead().find((e) => e.id === body.eventId && e.nextDate === body.date);
      if (!ev) return send(res, 404, { error: 'Event not found.', code: 'rsvp_gone' });
      const list = (rsvps[rsvpKey(ev.id, ev.nextDate)] ||= []);
      const used = totalCount(ev, list);
      const room = (extra) => !ev.max || used + extra <= ev.max || body.force === true;
      if (pathname.endsWith('/walkin')) {   // quick headcount for people with no name: one summary entry per event
        const delta = Number(body.delta) === -1 ? -1 : 1;
        let w = list.find((r) => r.walkin);
        if (delta === -1) {
          if (!w) return send(res, 404, { error: 'No walk-ins to remove.' });
          if (w.guests > 0) w.guests -= 1; else rsvps[rsvpKey(ev.id, ev.nextDate)] = list.filter((r) => r !== w);
        } else {
          if (!room(1)) return send(res, 409, { error: 'This event is full.', code: 'full', left: Math.max(0, ev.max - used) });
          if (w) w.guests = (w.guests || 0) + 1;
          else list.push({ id: crypto.randomBytes(4).toString('hex'), name: 'Walk-ins', email: '', guests: 0, token: crypto.randomBytes(16).toString('hex'), at: Date.now(), title: ev.title, time: ev.time, byBar: true, walkin: true });
        }
        saveRsvps(); broadcast('events');
        return send(res, 200, { ok: true });
      }
      const guests = Math.floor(Number(body.guests) || 0);
      if (guests < 0 || guests > 5) return send(res, 400, { error: 'Extra people: 0 to 5.' });
      let name, email = '', prof = null;
      if (body.memberId) {
        prof = profiles[String(body.memberId)];
        if (!prof) return send(res, 404, { error: 'Member not found.' });
        name = prof.name + ' ' + prof.init + '.'; email = prof.email || '';
        if (list.some((r) => r.profile === prof.id)) return send(res, 409, { error: 'Already registered.', code: 'rsvp_dup' });
      } else {
        name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
        email = String(body.email || '').trim().toLowerCase().slice(0, 120);
        if (!name) return send(res, 400, { error: 'Enter a name.', code: 'rsvp_name' });
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return send(res, 400, { error: 'That email address does not look right.', code: 'rsvp_email' });
      }
      if (email && list.some((r) => r.email === email)) return send(res, 409, { error: 'This email is already registered.', code: 'rsvp_dup' });
      if (!room(1 + guests)) return send(res, 409, { error: 'This event is full.', code: 'full', left: Math.max(0, ev.max - used) });
      const entry = { id: crypto.randomBytes(4).toString('hex'), name, email, guests, token: crypto.randomBytes(16).toString('hex'), at: Date.now(), title: ev.title, time: ev.time, byBar: true };
      if (prof) entry.profile = prof.id;
      list.push(entry);
      saveRsvps(); broadcast('events');
      return send(res, 201, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/rsvp/markpaid') {   // the guest paid the bar directly (cash or card machine)
      const { eventId, date, email, id } = await readBody(req);
      const ev = eventsAhead().find((e) => e.id === String(eventId) && e.nextDate === String(date));
      if (!ev || !(ev.price > 0)) return send(res, 404, { error: 'This event has no ticket price.' });
      const list = rsvps[rsvpKey(ev.id, ev.nextDate)] || [];
      const r = id ? list.find((x) => x.id === String(id)) : list.find((x) => x.email === String(email));
      if (!r || r.walkin) return send(res, 404, { error: 'No such registration' });
      if (r.paid) return send(res, 409, { error: 'Already marked as paid.' });
      r.paid = true; r.paidAmount = ev.price * (1 + (r.guests || 0)); r.cash = true; r.payRef = 'bar';
      saveRsvps(); broadcast('events');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/rsvp/remove') {
      const { eventId, date, email, id } = await readBody(req);
      const list = rsvps[rsvpKey(String(eventId), String(date))];
      if (!list) return send(res, 404, { error: 'No such registration' });
      const gone = id ? list.filter((r) => r.id === String(id)) : list.filter((r) => r.email === String(email));
      const next = id ? list.filter((r) => r.id !== String(id)) : list.filter((r) => r.email !== String(email));
      if (next.length === list.length) return send(res, 404, { error: 'No such registration' });
      for (const r of gone) if (r.paid && !r.cash) state.payAlerts.push({ id: newTabId(), table: r.name + ' \u00b7 ' + (r.title && (r.title.en || r.title.it || r.title) || 'event'), amount: r.paidAmount || 0, at: Date.now(), tx: r.payRef || '', why: 'A paid registration was removed. Refund it in the SumUp app if needed.' });
      if (gone.some((r) => r.paid && !r.cash)) save();
      rsvps[rsvpKey(String(eventId), String(date))] = next;
      saveRsvps(); broadcast('events');
      return send(res, 200, { ok: true });
    }
    let m;
    if (method === 'POST' && (m = pathname.match(/^\/api\/bar\/orders\/(\d+)\/status$/))) {
      const { status } = await readBody(req);
      if (!['new', 'making', 'served', 'cancelled'].includes(status)) return send(res, 400, { error: 'Bad status' });
      const o = state.orders.find((x) => x.id === Number(m[1]));
      if (!o) return send(res, 404, { error: 'No such order' });
      const madeBefore = o.madeAt || null;
      if (status === 'making' && o.status !== 'making') o.madeAt = Date.now(); else if (status !== 'making') delete o.madeAt;   // when it went into 'being made', for the kitchen-time alert
      if (status === 'cancelled' && o.paid && o.status !== 'cancelled') state.payAlerts.push({ id: newTabId(), table: o.table, amount: o.items.reduce((n, i) => n + i.price * i.qty, 0), at: Date.now(), tx: o.payRef || '', why: 'A paid order was cancelled. Refund it in the SumUp app.' });
      if (status === 'served' && o.status !== 'served') {   // log how long it took (the 'making' time is only known if the bartender tapped Start making)
        const now = Date.now(), made = madeBefore;
        state.timings = (state.timings || []).filter((t) => t.id !== o.id && now - t.at < 120 * 86400e3);
        state.timings.push({ id: o.id, at: now, day: dayKey(now), placed: o.createdAt, table: o.table, kind: o.kind === 'food' ? 'food' : 'drink', bar: !!o.byBar, wait: made ? made - o.createdAt : null, make: made ? now - made : null, total: now - o.createdAt });
      } else if (status !== 'served' && o.status === 'served') state.timings = (state.timings || []).filter((t) => t.id !== o.id);   // un-served: forget it
      o.status = status;
      profileOrderStatus(o); roomOrder(o);
      save(); broadcast('orders');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && (m = pathname.match(/^\/api\/bar\/orders\/(\d+)\/items$/))) {
      // Bartender changes a waiting order: delta +1/-1 for a drink, or remove:true to drop it. An emptied order is cancelled.
      const body = await readBody(req);
      const o = state.orders.find((x) => x.id === Number(m[1]));
      if (!o) return send(res, 404, { error: 'No such order' });
      if (o.status !== 'new' && o.status !== 'making') return send(res, 409, { error: 'That order is already finished.' });
      if (o.paid) return send(res, 409, { error: 'This order was paid online. To change it, refund in the SumUp app and add a new order.' });
      const wantFree = !!body.free;
      const before = { ...o, items: o.items.map((i) => ({ ...i })), status: 'cancelled', loyaltyFree: false }, vLast = state.voyage.last, cLast = state.crew && state.crew.last;
      const resync = (ord) => { roomOrder(before); roomOrder(ord); state.voyage.last = vLast; if (state.crew) state.crew.last = cLast; };   // changed items: take the old count off, put the new one on
      let it = o.items.find((x) => x.id === String(body.id) && !!x.free === wantFree);
      if (wantFree && !body.remove) return send(res, 400, { error: 'The free drink cannot be changed. Remove it instead.' });
      if (body.remove) {
        if (!it) return send(res, 404, { error: 'That drink is not in the order.' });
        o.items = o.items.filter((x) => x !== it);
      } else {
        const delta = Math.sign(Math.round(Number(body.delta)));
        if (!delta) return send(res, 400, { error: 'Bad change' });
        if (!it) {
          const mi = menu.find((x) => x.id === String(body.id));
          if (!mi || !mi.available || delta < 0) return send(res, 400, { error: 'That drink is not available.' });
          if (isFoodItem(mi.id) !== (o.kind === 'food')) {   // food on a drinks card (or the reverse) goes on its own card
            const kind = o.kind === 'food' ? undefined : 'food';
            let sib = state.orders.find((x) => x.table === o.table && (x.kind === 'food') === (kind === 'food') && (x.status === 'new' || x.status === 'making') && x.profile === o.profile);
            if (!sib) { sib = { ...o, id: state.nextId++, items: [], status: 'new', createdAt: Date.now() }; delete sib.loyaltyFree; delete sib.freeRefunded; if (kind) sib.kind = kind; else delete sib.kind; state.orders.push(sib); }
            const sibBefore = { ...sib, items: sib.items.map((i) => ({ ...i })), status: 'cancelled', loyaltyFree: false };
            sib.items.push({ id: mi.id, name: mi.name, price: mi.price, qty: 1 });
            roomOrder(sibBefore); roomOrder(sib);
            save(); broadcast('orders');
            return send(res, 200, { ok: true, cancelled: false });
          }
          it = { id: mi.id, name: mi.name, price: mi.price, qty: 0 }; o.items.push(it);
        }
        if (it.qty + delta > 20 || o.items.reduce((n, x) => n + x.qty, 0) + delta > 30) return send(res, 400, { error: 'That is a lot of drinks.' });
        it.qty += delta;
        if (it.qty <= 0) o.items = o.items.filter((x) => x !== it);
      }
      if (!o.items.length) o.status = 'cancelled';
      profileOrderStatus(o); resync(o);
      save(); broadcast('orders');
      return send(res, 200, { ok: true, cancelled: o.status === 'cancelled' });
    }
    // ----- day report clean-up: delete test tabs so they do not count in reports -----
    if (method === 'POST' && pathname === '/api/bar/ordering') {
      const { mode } = await readBody(req);
      if (!['auto', 'open', 'closed'].includes(mode)) return send(res, 400, { error: 'Bad mode' });
      state.ordering = { mode };
      save(); broadcast('menu');
      return send(res, 200, { ok: true, ...orderingInfo() });
    }
    if (method === 'POST' && pathname === '/api/bar/fun') {
      const { on } = await readBody(req);
      state.fun = { on: !!on };
      save(); broadcast();
      return send(res, 200, { ok: true, fun: funInfo() });
    }
    if (method === 'POST' && pathname === '/api/bar/announce') {
      const mode = String((await readBody(req)).mode || '');
      if (!['off', 'after', 'instead'].includes(mode)) return send(res, 400, { error: 'Unknown mode' });
      state.announce = mode;   // speak the customer's name when a new order arrives (off by default)
      save(); broadcast();
      return send(res, 200, { ok: true, announce: mode });
    }
    if (method === 'POST' && pathname === '/api/bar/payall') {   // pay before ordering: every customer order is paid online first (staff-entered orders are not affected)
      state.payAll = !!(await readBody(req)).on;
      save(); broadcast();
      return send(res, 200, { ok: true, payAll: state.payAll, sumup: sumupOn() });
    }
    if (method === 'POST' && pathname === '/api/bar/tranquil') {   // Tranquility mode: every new-order sound becomes the quiet small bell, whatever each item is set to
      state.tranquil = !!(await readBody(req)).on;
      save(); broadcast();
      return send(res, 200, { ok: true, tranquil: state.tranquil });
    }
    if (method === 'POST' && pathname === '/api/bar/sounds') {
      state.soundsMuted = !!(await readBody(req)).muted;   // one switch for every bar screen
      save(); broadcast();
      return send(res, 200, { ok: true, muted: state.soundsMuted });
    }
    if (method === 'POST' && pathname === '/api/bar/cheers/back') {
      const { ids, from } = await readBody(req);
      const want = new Set((Array.isArray(ids) ? ids : []).map(String));
      let n = 0;
      for (const c of cheers) if (want.has(c.id) && !c.back) { c.back = true; c.from = cleanName(from || BARTENDER_NAME); c.backAt = Date.now(); n++; }
      if (!n) return send(res, 404, { error: 'Nothing to answer' });
      broadcast();
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/report/delete') {
      // body: { closed: [ref, ...], open: [name, ...] }. Closed tabs are kept but marked deleted (restorable).
      // Open tabs have their orders cancelled, so the drinks also leave the queue.
      const body = await readBody(req);
      const refs = new Set((Array.isArray(body.closed) ? body.closed : []).map(String));
      const names = new Set((Array.isArray(body.open) ? body.open : []).map((n) => cleanTable(String(n))).filter(Boolean));
      for (const n of names) if (state.orders.some((o) => o.table === n && o.paid && o.status !== 'cancelled')) return send(res, 409, { error: n + ' paid online. To undo that payment, refund it in the SumUp app.' });
      let count = 0;
      const now = Date.now();
      for (const t of state.closedTabs) if (!t.voidedAt && refs.has(closedRef(t))) { t.voidedAt = now; voyageTakeOff(t); count++; }
      for (const n of names) {
        // An open tab moves into the Deleted list with its orders attached, so Restore can put it back.
        const orders = state.orders.filter((o) => o.table === n);
        const tab = tabFor(n);
        if (!orders.length) continue;
        state.orders = state.orders.filter((o) => o.table !== n);
        for (const o of orders) { const gone = { ...o, status: 'cancelled', loyaltyFree: false }; profileOrderStatus(gone); roomOrder(gone); }   // deleted drinks leave the voyage, the crew goal and the customer's history, just like a cancelled order
        if (tab.items.length) state.closedTabs.push({ ...tab, id: newTabId(), closedAt: now, voidedAt: now, wasOpen: true, orders });
        count++;
      }
      if (!count) return send(res, 404, { error: 'Nothing to delete' });
      save(); broadcast();
      return send(res, 200, { ok: true, count });
    }
    if (method === 'POST' && pathname === '/api/bar/recipe-look') {
      const b = await readBody(req), id = String(b.id || '');
      if (!menu.some((x) => x.id === id)) return send(res, 404, { error: 'Unknown item' });
      const day = dayKey(Date.now());
      state.recipeLooks = state.recipeLooks || {};
      const d = (state.recipeLooks[day] = state.recipeLooks[day] || {});
      d[id] = (d[id] || 0) + 1;
      for (const k of Object.keys(state.recipeLooks)) if (k < addDays(day, -400)) delete state.recipeLooks[k];
      save();
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/report/method') {
      const b = await readBody(req), t = state.closedTabs.find((x) => closedRef(x) === String(b.ref));
      if (!t || (b.method !== 'card' && b.method !== 'cash')) return send(res, 404, { error: 'Not found' });
      if (t.online) return send(res, 409, { error: 'This was paid online through SumUp, so its payment type cannot be changed.' });
      t.payMethod = b.method; save(); broadcast();
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/report/date') {
      // body: { refs: [ref, ...], date: 'YYYY-MM-DD' }. Counts closed tabs on another day; the time of day stays.
      const b = await readBody(req), date = String(b.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(dayAt(date).getTime())) return send(res, 400, { error: 'Pick a valid date.' });
      if (date > dayKey(Date.now())) return send(res, 400, { error: 'That date is in the future.' });
      const refs = new Set((Array.isArray(b.refs) ? b.refs : []).map(String));
      const found = state.closedTabs.filter((t) => !t.voidedAt && refs.has(closedRef(t)));
      if (!found.length) return send(res, 404, { error: 'Not found' });
      if (found.some((t) => t.online)) return send(res, 409, { error: 'Tabs paid online keep the date of their SumUp payment.' });
      for (const t of found) {
        t.id = closedRef(t);   // keep the reference stable (older tabs build it from the closing time)
        const old = new Date(t.closedAt), d = dayAt(date);
        d.setHours(old.getHours(), old.getMinutes(), old.getSeconds(), 0);
        if (!t.movedFrom) t.movedFrom = t.closedAt;
        t.closedAt = d.getTime();
      }
      save(); broadcast();
      return send(res, 200, { ok: true, count: found.length });
    }
    if (method === 'POST' && pathname === '/api/bar/report/restore') {
      const { ref } = await readBody(req);
      const t = state.closedTabs.find((x) => x.voidedAt && closedRef(x) === String(ref));
      if (!t) return send(res, 404, { error: 'Not found' });
      if (t.wasOpen && Array.isArray(t.orders)) {
        // Put the open tab back as it was (drinks still waiting return to the queue).
        state.orders.push(...t.orders);
        state.closedTabs = state.closedTabs.filter((x) => x !== t);
        for (const o of t.orders) { profileOrderStatus(o); roomOrder(o); }   // restoring puts served drinks back on the voyage
      } else { delete t.voidedAt; voyagePutBack(t); }
      save(); broadcast();
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/report/purge') {
      // Permanently remove a tab that was already deleted.
      const { ref } = await readBody(req);
      const before = state.closedTabs.length;
      state.closedTabs = state.closedTabs.filter((x) => !(x.voidedAt && closedRef(x) === String(ref)));
      if (state.closedTabs.length === before) return send(res, 404, { error: 'Not found' });
      save(); broadcast();
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && (m = pathname.match(/^\/api\/bar\/tables\/([^/]+)\/close$/))) {
      const table = cleanTable(decodeURIComponent(m[1]));
      const open = state.orders.filter((o) => o.table === table && !o.paid);
      if (!open.length) return send(res, 404, { error: 'Nothing open for that name' });
      // Refuse to close a tab that still has drinks waiting, unless forced.
      const body = await readBody(req);
      const pending = open.some((o) => o.status === 'new' || o.status === 'making');
      if (pending && !body.force) return send(res, 409, { error: 'pending' });
      const tab = tabFor(table);
      // A card tab only closes once SumUp shows a card-reader payment of exactly this amount (and not one already used by another tab).
      // If SumUp itself cannot be asked (offline, key without permission), the tab closes as before and the bar is told.
      // Unpaid tabs of the same person can be paid in the same go (one card payment or one lot of cash for everything).
      const oweIds = Array.isArray(body.owed) ? body.owed.map(String) : [];
      const owedList = state.owedTabs.filter((o) => oweIds.includes(o.id) && owedOpenMatch(o) === table);
      const owedSum = owedList.reduce((n, o) => n + Math.round(o.total), 0), grand = tab.total + owedSum;
      let sumup = null, sumupCode = '';
      if (body.method === 'card') {
        const g = await sumupGate(grand, table);
        if (g.blocked) return send(res, 409, { error: 'No SumUp card payment of this amount found yet.', code: 'no_sumup_match', total: Math.round(grand) });
        sumup = g.sumup; sumupCode = g.code;
      }
      keepForFeed(open);
      const closedId = newTabId();
      const closer = open.find((o) => o.profile && profiles[o.profile]);
      state.closedTabs.push({ ...tab, id: closedId, ...(closer ? { profile: closer.profile } : {}), ...(sumupCode ? { sumupCode } : {}), closedAt: Date.now(), oids: open.filter((o) => o.status !== 'cancelled').map((o) => o.id), payMethod: body.method === 'card' || body.method === 'cash' ? body.method : null });
      state.orders = state.orders.filter((o) => o.table !== table || o.paid);   // orders already paid online stay until served
      for (const o of owedList) settleOwed(o, body.method === 'card' ? 'card' : 'cash', sumupCode ? { sumupCode } : {});
      save(); broadcast('orders');
      return send(res, 200, { ok: true, tab, closedId, sumup, settledOwed: owedList.length });
    }
    if (method === 'POST' && (m = pathname.match(/^\/api\/bar\/tables\/([^/]+)\/move$/))) {
      // Move units of items from one open tab to another (or to a new name). Orders still in the queue follow to the new name.
      const from = cleanTable(decodeURIComponent(m[1]));
      const b = await readBody(req);
      // One destination ({to, items}) or several at once ({splits:[{to, items}]}), all-or-nothing.
      const rawSplits = Array.isArray(b.splits) ? b.splits.slice(0, 20) : [{ to: b.to, items: b.items }];
      const splits = [];
      for (const sp of rawSplits) {
        const to = cleanTable(sp && sp.to);
        if (!to) return send(res, 400, { error: 'Choose a tab to move to.', code: 'no_dest' });
        if (to === from) return send(res, 400, { error: 'Choose a different tab.', code: 'same_tab' });
        const picks = Array.isArray(sp.items) ? sp.items.slice(0, 60).map((x) => ({ id: String(x && x.id || ''), qty: Math.floor(Number(x && x.qty)) })).filter((x) => x.id && x.qty >= 1) : [];
        if (!picks.length) return send(res, 400, { error: 'Nothing selected.', code: 'empty' });
        splits.push({ to, picks });
      }
      const src = state.orders.filter((o) => o.table === from && o.status !== 'cancelled' && !o.paid);
      const have = new Map();
      for (const o of src) for (const i of o.items) have.set(i.id, (have.get(i.id) || 0) + i.qty);
      const total = new Map();
      for (const sp of splits) for (const pk of sp.picks) total.set(pk.id, (total.get(pk.id) || 0) + pk.qty);
      for (const [id, q] of total) if ((have.get(id) || 0) < q) return send(res, 409, { error: 'The tab changed. Refresh and try again.', code: 'changed' });
      for (const { to, picks } of splits) {
        const want = new Map();
        for (const pk of picks) want.set(pk.id, (want.get(pk.id) || 0) + pk.qty);
        const parts = new Map();   // source order id -> moved item lines
        for (const [id, q] of want) {
          let left = q;
          for (const o of [...src].reverse()) {   // latest orders first, like removing an item
            if (!left) break;
            const line = o.items.find((i) => i.id === id && i.qty > 0); if (!line) continue;
            const take = Math.min(left, line.qty); left -= take; line.qty -= take;
            const arr = parts.get(o.id) || []; arr.push({ id, name: line.name, price: line.price, qty: take }); parts.set(o.id, arr);
          }
        }
        for (const o of src) {
          const moved = parts.get(o.id); if (!moved) continue;
          const n = { id: state.nextId++, table: to, items: moved, note: '', status: o.status, createdAt: o.createdAt, movedFrom: from };
          if (o.kind) n.kind = o.kind; if (o.madeAt) n.madeAt = o.madeAt; if (o.byBar) n.byBar = o.byBar;
          state.orders.push(n);
        }
        for (const o of src) o.items = o.items.filter((i) => i.qty > 0);
        (state.moves = state.moves || []).push({ at: Date.now(), from, to, items: picks });
      }
      state.orders = state.orders.filter((o) => !(o.table === from && !o.items.length));
      if (state.moves.length > 500) state.moves = state.moves.slice(-500);
      save(); broadcast('orders');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && (m = pathname.match(/^\/api\/bar\/tables\/([^/]+)\/remove$/))) {
      // Take one unit of an item off a table's tab (wrong drink, customer changed their mind).
      const table = cleanTable(decodeURIComponent(m[1]));
      const { id } = await readBody(req);
      const order = [...state.orders].reverse().find((x) => x.table === table && x.status !== 'cancelled' && !x.paid && x.items.some((i) => i.id === id));
      if (!order) return send(res, 404, { error: 'That item is not on this tab' });
      const item = order.items.find((i) => i.id === id);
      const units = order.items.reduce((s, i) => s + i.qty, 0);
      const wasServed = order.status !== 'cancelled' ? { ...order, items: order.items.map((i) => ({ ...i })), status: 'cancelled', loyaltyFree: false } : null, vLast = state.voyage.last, cLast = state.crew && state.crew.last;
      if (units === 1) order.status = 'cancelled'; // last unit: cancel the order, keep it for the record
      else { item.qty -= 1; if (item.qty === 0) order.items = order.items.filter((x) => x !== item); }
      if (wasServed) {   // a served drink taken off the tab also leaves the voyage; what is left of the order is counted again
        profileOrderStatus(wasServed); roomOrder(wasServed);
        if (order.status !== 'cancelled') { profileOrderStatus(order); roomOrder(order); }
        state.voyage.last = vLast; if (state.crew) state.crew.last = cLast;
      }
      (state.removals = state.removals || []).push({ table, id, name: item.name, price: item.price, at: Date.now() });
      save(); broadcast('orders');
      return send(res, 200, { ok: true });
    }
    // ----- menu structure: categories are the `category` label on each item; file order is display order -----
    const catKeyOf = (it) => (it.category && typeof it.category === 'object') ? (it.category.en || it.category.it || '') : (it.category || '');
    const regroup = () => {   // keep every category's items together, categories in order of first appearance
      const keys = [...new Set(menu.map(catKeyOf))];
      menu = keys.flatMap((k) => menu.filter((x) => catKeyOf(x) === k));
    };
    if (method === 'POST' && pathname === '/api/bar/menu/order') {
      const body = await readBody(req);
      const cats = Array.isArray(body.categories) ? body.categories.map(String) : [];
      const per = body.items && typeof body.items === 'object' ? body.items : {};
      const byId = new Map(menu.map((x) => [x.id, x]));
      const used = new Set(), out = [];
      const have = [...new Set(menu.map(catKeyOf))];
      for (const k of [...cats.filter((c) => have.includes(c)), ...have.filter((c) => !cats.includes(c))]) {
        const ids = (Array.isArray(per[k]) ? per[k].map(String) : []).filter((id) => byId.has(id) && catKeyOf(byId.get(id)) === k && !used.has(id));
        for (const id of ids) { used.add(id); out.push(byId.get(id)); }
        for (const x of menu) if (catKeyOf(x) === k && !used.has(x.id)) { used.add(x.id); out.push(x); }   // anything not mentioned keeps its place at the end
      }
      menu = out;
      save(); broadcast('menu');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/menu/category/rename') {
      const body = await readBody(req);
      const key = String(body.key || '');
      const name = bilingual(body.name, 40);
      if (!name) return send(res, 400, { error: 'A category name is required' });
      const newKey = typeof name === 'string' ? name : (name.en || name.it || '');
      const group = menu.filter((x) => catKeyOf(x) === key);
      if (!group.length) return send(res, 404, { error: 'No such category' });
      if (newKey !== key && menu.some((x) => catKeyOf(x) === newKey)) return send(res, 409, { error: 'There is already a category with that name' });
      for (const x of group) x.category = name;
      save(); broadcast('menu');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/menu/category/delete') {
      const key = String((await readBody(req)).key || '');
      const n = menu.filter((x) => catKeyOf(x) === key).length;
      if (!n) return send(res, 404, { error: 'No such category' });
      menu = menu.filter((x) => catKeyOf(x) !== key);
      save(); broadcast('menu');
      return send(res, 200, { ok: true, removed: n });
    }
    if (method === 'POST' && pathname === '/api/bar/menu/add') {
      const body = await readBody(req);
      const name = bilingual(body.name, 60);
      if (!name) return send(res, 400, { error: 'A name is required' });
      const price = Math.round(Number(body.price));
      if (!Number.isFinite(price) || price < 0 || price > 1000000) return send(res, 400, { error: 'Enter a valid price' });
      if (menu.length >= 400) return send(res, 400, { error: 'The menu is full (400 items)' });
      let category;
      if (body.newCategory) {
        category = bilingual(body.newCategory, 40);
        if (!category) return send(res, 400, { error: 'A category name is required' });
        const nk = typeof category === 'string' ? category : (category.en || category.it || '');
        if (menu.some((x) => catKeyOf(x) === nk)) return send(res, 409, { error: 'There is already a category with that name' });
      } else {
        const found = menu.find((x) => catKeyOf(x) === String(body.category || ''));
        if (!found) return send(res, 400, { error: 'Pick a category' });
        category = found.category;
      }
      const description = bilingual(body.description, 200);
      const ck = typeof category === 'string' ? category : (category.en || category.it || '');
      const nm = typeof name === 'string' ? name : (name.en || name.it || '');
      const base = slugify(ck + '-' + nm) === 'event' ? 'item' : slugify(ck + '-' + nm);
      let id = base, n = 2;
      while (menu.some((x) => x.id === id)) id = base + '-' + n++;
      const item = { id, category, name };
      if (description) item.description = description;
      item.price = price; item.available = true;
      menu.push(item); regroup();
      save(); broadcast('menu');
      return send(res, 200, { ok: true, id });
    }
    if (method === 'POST' && (m = pathname.match(/^\/api\/bar\/menu\/([^/]+)\/move$/))) {
      const item = menu.find((x) => x.id === decodeURIComponent(m[1]));
      if (!item) return send(res, 404, { error: 'No such item' });
      const mvBody = await readBody(req);
      const to = menu.find((x) => catKeyOf(x) === String(mvBody.category || ''));
      if (!to) return send(res, 400, { error: 'Pick a category' });
      item.category = to.category;
      menu = menu.filter((x) => x !== item);
      const last = menu.map(catKeyOf).lastIndexOf(catKeyOf(to));
      menu.splice(last + 1, 0, item);   // end of the chosen category
      save(); broadcast('menu');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && (m = pathname.match(/^\/api\/bar\/menu\/([^/]+)\/available$/))) {
      const item = menu.find((x) => x.id === decodeURIComponent(m[1]));
      if (!item) return send(res, 404, { error: 'No such item' });
      item.available = !!(await readBody(req)).available;
      save(); broadcast('menu');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && (m = pathname.match(/^\/api\/bar\/menu\/([^/]+)\/edit$/))) {
      const item = menu.find((x) => x.id === decodeURIComponent(m[1]));
      if (!item) return send(res, 404, { error: 'No such item' });
      const body = await readBody(req);
      const name = bilingual(body.name, 60);
      if (!name) return send(res, 400, { error: 'A name is required' });
      const price = Math.round(Number(body.price));
      if (!Number.isFinite(price) || price < 0 || price > 1000000) return send(res, 400, { error: 'Enter a valid price' });
      item.name = name; item.price = price;
      if (body.recipe !== undefined) {   // null/empty clears the override back to the default spec
        const rc = body.recipe, cs = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
        const lines = Array.isArray(rc && rc.lines) ? rc.lines.slice(0, 20).map((l) => ({ q: cs(l && l.q, 20), n: cs(l && l.n, 60) })).filter((l) => l.n) : [];
        if (!rc || !lines.length) delete item.recipe;
        else item.recipe = { method: cs(rc.method, 30), glass: cs(rc.glass, 30), ice: cs(rc.ice, 40), lines, garnish: cs(rc.garnish, 100), how: cs(rc.how, 400) };
      }
      save(); broadcast('menu');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && (m = pathname.match(/^\/api\/bar\/menu\/([^/]+)\/sound$/))) {
      const item = menu.find((x) => x.id === decodeURIComponent(m[1]));
      if (!item) return send(res, 404, { error: 'No such item' });
      const sound = String((await readBody(req)).sound || '');
      if (!SOUNDS.some((x) => x.id === sound)) return send(res, 400, { error: 'Unknown sound' });
      item.sound = sound;
      save(); broadcast('menu');
      return send(res, 200, { ok: true, sound });
    }
    if (method === 'POST' && (m = pathname.match(/^\/api\/bar\/menu\/([^/]+)\/delete$/))) {
      const id = decodeURIComponent(m[1]);
      if (!menu.some((x) => x.id === id)) return send(res, 404, { error: 'No such item' });
      menu = menu.filter((x) => x.id !== id);
      save(); broadcast('menu');
      return send(res, 200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/bar/new-order') {
      // Bartender takes an order in person: for a member, an open tab, or just a typed name (no profile needed).
      const body = await readBody(req);
      let table = '', profileId = '', created = false, code = '';
      if (body.memberId) {
        const p = profiles[String(body.memberId)];
        if (!p) return send(res, 404, { error: 'Member not found.' });
        if (p.pendingDeletion) return send(res, 409, { error: 'This member asked to be deleted.' });
        table = cleanTable(p.name + ' ' + p.init + '.'); profileId = p.id;
      } else if (body.newProfile) {
        // Walk-up without the app: give them a profile so their orders build a history. They can claim it later with the recovery code.
        const cf = (v) => cleanName(String(v || '').replace(/\s+/g, ' ')).slice(0, 25);
        const ci = (v) => { const m = String(v || '').trim().match(/\p{L}/u); return m ? m[0].toLocaleUpperCase() : ''; };
        const name = cf(body.newProfile.name), init = ci(body.newProfile.init);
        if (!name || !init) return send(res, 400, { error: 'Enter a first name and last initial.' });
        let p = Object.values(profiles).find((x) => !x.pendingDeletion && nameKey(x.name) === nameKey(name) && nameKey(x.init) === nameKey(init));
        if (p) { created = false; }
        else {
          if (Object.keys(profiles).length >= 20000) return send(res, 503, { error: 'Profiles are full right now.' });
          let id; do { id = crypto.randomBytes(8).toString('hex'); } while (profiles[id]);
          p = { id, token: crypto.randomBytes(24).toString('base64url'), code: newCode(), name, init, avatar: '', byBar: true, createdAt: Date.now(), lastSeen: Date.now(), orders: [] };
          profiles[id] = p; saveProfiles(); created = true;
        }
        table = cleanTable(p.name + ' ' + p.init + '.'); profileId = p.id;
        if (created) code = p.code;
      } else table = cleanTable(body.name);
      if (!table) return send(res, 400, { error: 'Enter a name.' });
      if (!Array.isArray(body.items) || !body.items.length) return send(res, 400, { error: 'Pick at least one drink.' });
      const items = [];
      for (const row of body.items.slice(0, 40)) {
        const m = menu.find((x) => x.id === row.id);
        const qty = Math.floor(Number(row.qty));
        if (!m || !m.available) return send(res, 400, { error: 'An item is not available. Refresh and try again.' });
        if (!(qty >= 1 && qty <= 20)) return send(res, 400, { error: 'Invalid quantity.' });
        const ex = items.find((x) => x.id === m.id);
        if (ex) ex.qty += qty; else items.push({ id: m.id, name: m.name, price: m.price, qty });
      }
      if (items.reduce((n, x) => n + x.qty, 0) > 30) return send(res, 400, { error: 'That is a lot of drinks. Split it into two orders.' });
      const order = { id: state.nextId++, table, items, note: String(body.note || '').slice(0, 140), status: 'new', createdAt: Date.now(), byBar: true };
      if (profileId) order.profile = profileId;
      pushOrder(order);
      save(); broadcast('orders');
      return send(res, 201, { id: order.id, table, createdProfile: created, code });
    }
    if (method === 'POST' && pathname === '/api/bar/manual-order') {
      // Bartender adds a drink to a table (e.g. someone ordered at the bar).
      const body = await readBody(req);
      const table = cleanTable(body.name || body.table);
      const item = menu.find((x) => x.id === body.id);
      if (!table || !item) return send(res, 400, { error: 'Name and item required' });
      const mo = {
        id: state.nextId++, table, note: '', status: 'served', createdAt: Date.now(),
        items: [{ id: item.id, name: item.name, price: item.price, qty: 1 }],
      };
      state.orders.push(mo); roomOrder(mo);
      save(); broadcast('orders');
      return send(res, 200, { ok: true });
    }
  }
  return send(res, 404, { error: 'Not found' });
}

// Optional HTTPS: set TLS_CERT and TLS_KEY to the paths of a certificate and private key (PEM files).
const TLS_CERT = process.env.TLS_CERT || '', TLS_KEY = process.env.TLS_KEY || '';
// Build id: hash of the code and public files, so pages can notice a new deploy and reload.
function computeBuildId() {
  if (process.env.BUILD_ID) return process.env.BUILD_ID;
  const h = crypto.createHash('sha1');
  const walk = d => { for (const n of fs.readdirSync(d).sort()) { const f = path.join(d, n); fs.statSync(f).isDirectory() ? walk(f) : (h.update(f.slice(__dirname.length)), h.update(fs.readFileSync(f))); } };
  try { for (const f of ['app.js', 'storage.js', 'server.js']) if (fs.existsSync(path.join(__dirname, f))) h.update(fs.readFileSync(path.join(__dirname, f))); walk(PUBLIC_DIR); } catch (e) {}
  return h.digest('hex').slice(0, 10);
}
const BUILD_ID = computeBuildId();
const requestHandler = async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/version') return send(res, 200, { build: BUILD_ID });
    if (url.pathname === '/api/events') {
      const evRole = url.searchParams.get('role');
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      res.write('event: version\ndata: ' + BUILD_ID + '\n\n');
      const role = url.searchParams.get('role');
      res.isBar = role === 'bar';
      res.noCount = role === 'bar' || role === 'event';
      clients.add(res);
      if (res.isBar) barSeenAt = Date.now();
      onlineChanged();
      req.on('close', () => { clients.delete(res); if (res.isBar) barSeenAt = Date.now(); onlineChanged(); });
      return;
    }
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);

    const um = /^\/uploads\/([a-f0-9]{16,40}\.(?:jpg|png|webp))$/.exec(url.pathname);
    if (um) {
      const file = path.join(UPLOAD_DIR, um[1]);
      let buf = fs.existsSync(file) ? fs.readFileSync(file) : null;
      if (!buf) { buf = await storage.getFile('uploads/' + um[1]); if (buf) { try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); fs.writeFileSync(file, buf); } catch {} } }
      if (!buf) return send(res, 404, 'Not found');
      res.writeHead(200, { 'Content-Type': IMAGE_TYPES[um[1].split('.').pop()], 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
      return res.end(buf);
    }
    // Shareable page for one event: /e/<event id>. The preview tags (title, description) are filled in per event.
    const sm = /^\/s\/([A-Za-z0-9-]{2,30})\/?$/.exec(url.pathname);
    if (sm) {
      const slug = sm[1].toLowerCase(), ev = upcomingEvents().find((e) => e.short === slug) || tbdEvents().find((e) => e.short === slug);
      if (!ev) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end('This link is not active. Ask the bar for the current one.'); }
      res.writeHead(302, { Location: '/e/' + encodeURIComponent(ev.id), 'Cache-Control': 'no-store' }); return res.end();
    }
    if (url.pathname === '/photos' || url.pathname === '/photos/') {
      // share image = the top picture of the gallery (the bar can pin any picture to the top)
      const host = String(req.headers.host || '').replace(/[^A-Za-z0-9.:\-\[\]]/g, '');
      const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim() === 'https' ? 'https' : 'http';
      const origin = host ? proto + '://' + host : '';
      const top = photos[0];
      const img = top ? '/uploads/' + top.file : '/og.jpg';
      const html = fs.readFileSync(path.join(PUBLIC_DIR, 'photos.html'), 'utf8')
        .replace(/%OG_IMAGE%/g, () => origin + img).replace(/%BUILD%/g, BUILD_ID).replace(/%ORIGIN%/g, () => origin);
      return sendCacheable(req, res, 200, 'text/html; charset=utf-8', html);
    }
    const em = /^\/e\/([A-Za-z0-9_-]{1,80})\/?$/.exec(url.pathname);
    if (em) {
      const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const ev = upcomingEvents().find((e) => e.id === em[1]) || tbdEvents().find((e) => e.id === em[1]);
      const host = String(req.headers.host || '').replace(/[^A-Za-z0-9.:\-\[\]]/g, '');
      const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim() === 'https' ? 'https' : 'http';
      const origin = host ? proto + '://' + host : '';
      let title = 'Surf Ventura', desc = 'Events at Surf Ventura, Florence.', img = '/og.jpg';
      if (ev) {
        const tt = typeof ev.title === 'string' ? ev.title : (ev.title.en || ev.title.it);
        const dd = typeof ev.description === 'string' ? ev.description : (ev.description && (ev.description.en || ev.description.it)) || '';
        const [y, m, d] = (ev.nextDate || '2000-01-01').split('-').map(Number), dt = new Date(y, m - 1, d);
        const day = ev.tbd ? 'Date to be announced' : dt.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
        let at = ''; if (ev.time) { const [h, mi] = ev.time.split(':').map(Number); at = ' at ' + (h % 12 || 12) + (mi ? ':' + String(mi).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm'); }
        title = tt; if (ev.image) img = '/uploads/' + ev.image;
        desc = ((ev.tbd ? 'Date to be announced. Tell us you are interested' : ev.recurring ? 'Every ' + dt.toLocaleDateString('en-GB', { weekday: 'long' }) + at + ' (next: ' + day + ')' : day + at) + '. ' + dd.replace(/\s+/g, ' ')).slice(0, 200).trim();
      }
      const html = fs.readFileSync(path.join(PUBLIC_DIR, 'event.html'), 'utf8')
        .replace(/%OG_TITLE%/g, () => esc(title)).replace(/%OG_DESC%/g, () => esc(desc)).replace(/%OG_URL%/g, () => esc(origin + url.pathname)).replace(/%OG_IMAGE%/g, () => esc(origin + img)).replace(/%THEME%/g, () => (ev ? JSON.stringify({ theme: ev.theme, accent: ev.accent }) : ''))
        .replace(/%BUILD%/g, BUILD_ID).replace(/%ORIGIN%/g, () => esc(origin));
      return sendCacheable(req, res, ev ? 200 : 404, 'text/html; charset=utf-8', html);
    }
    let file = url.pathname === '/' ? '/index.html' : url.pathname === '/bar' ? '/bar.html' : url.pathname === '/tables' ? '/tables.html' : (url.pathname === '/events' || url.pathname === '/events/') ? '/events.html' : (url.pathname === '/photos' || url.pathname === '/photos/') ? '/photos.html' : (url.pathname === '/press' || url.pathname === '/press/') ? '/press.html' : (url.pathname === '/whos-going' || url.pathname === '/whos-going/') ? '/whos-going.html' : (url.pathname === '/beers-brains/events' || url.pathname === '/beers-brains/events/') ? '/events.html' : (url.pathname === '/beers-brains' || url.pathname === '/beers-brains/') ? '/beers-brains.html' : (url.pathname === '/florence' || url.pathname === '/florence/') ? '/florence.html' : (url.pathname === '/tonight' || url.pathname === '/tonight/') ? '/tonight.html' : (url.pathname === '/wall' || url.pathname === '/wall/') ? '/wall.html' : (url.pathname === '/pal' || url.pathname === '/pal/') ? '/pal.html' : (url.pathname === '/doodle' || url.pathname === '/doodle/') ? '/doodle.html' : (url.pathname === '/gallery' || url.pathname === '/gallery/') ? '/gallery.html' : (url.pathname === '/spot' || url.pathname === '/spot/') ? '/spot.html' : url.pathname;
    const full = path.normalize(path.join(PUBLIC_DIR, file));
    if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return send(res, 404, 'Not found');
    const ext = path.extname(full);
    if (['.html', '.js', '.css', '.json', '.svg'].includes(ext)) {
      const host = String(req.headers.host || '').replace(/[^A-Za-z0-9.:\-\[\]]/g, '');
      const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim() === 'https' ? 'https' : 'http';
      return sendStatic(req, res, full, host ? proto + '://' + host : '');
    }
    // Images and sounds are already compressed: just let the browser revalidate them cheaply.
    const st = fs.statSync(full), tag = '"' + st.size.toString(36) + '-' + Math.round(st.mtimeMs).toString(36) + '"';
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag, 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400' }); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400', ETag: tag, 'Content-Length': st.size });
    fs.createReadStream(full).pipe(res);
  } catch (e) {
    console.warn('Request error:', e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e);
    send(res, 400, { error: 'Bad request' });
  }
};
let server, SCHEME = 'http';
if (TLS_CERT || TLS_KEY) {
  try {
    server = require('https').createServer({ cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY) }, requestHandler);
    SCHEME = 'https';
  } catch (e) {
    console.error('Could not start HTTPS: ' + e.message + '\nCheck TLS_CERT and TLS_KEY (paths to PEM files).');
    process.exit(1);
  }
} else server = http.createServer(requestHandler);

setTimeout(() => lumaSyncAll().catch(() => {}), 3000);
setTimeout(() => florenceSync(), 10000);
setInterval(() => florenceSync(), Math.max(1, Number(process.env.FLORENCE_SYNC_HOURS) || 6) * 3600 * 1000);   // Florence events feed, every 6 hours by default
setInterval(() => lumaSyncAll().catch(() => {}), 5 * 60 * 1000);

// On a redeploy the platform sends SIGTERM: push any waiting changes to the bucket before exiting.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { storage.flush().finally(() => process.exit(0)); });

if (!VENUE_KEY) console.warn('VENUE_KEY is not set: anyone with the web address can open the ordering page. Set it to require the QR code link.');
server.listen(PORT, '0.0.0.0', () => {
  const os = require('os');
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log('Bar ordering app running.');
  for (const ip of ips) {
    const host = process.env.PUBLIC_HOST || ip;
    console.log(`  Customers:  ${SCHEME}://${host}:${PORT}/`);
    console.log(`  Bartender:  ${SCHEME}://${host}:${PORT}/bar`);
    console.log(`  QR links:   ${SCHEME}://${host}:${PORT}/tables`);
  }
  if (!ips.length) console.log(`  http://localhost:${PORT}/  and  /bar`);
  if (storage.enabled) console.log('  Storage: Spaces sync on (data is backed up to the bucket and restored at startup)');
  if (LUMA_KEY) console.log('  Luma sync: on (every 5 minutes for events with a Luma link)');
  if (!PIN) console.log('  Warning: BAR_PIN not set, so anyone on the network can open the bartender screen.');
});
