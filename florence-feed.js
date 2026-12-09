// Pulls Florence events from iCal (.ics) feeds on a timer and saves them to data/florence-feed.json.
// No dependencies. Sources live in data/florence-sources.json (see florence-sources.default.json).
// A source URL may contain {YYYY-MM}; it is fetched for this month and the next `months - 1` months.
const TZ = 'Europe/Rome';

function romeParts(ms) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms))) p[x.type] = x.value;
  return { date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute };
}
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const unesc = (s) => String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

// "20261212T190000Z" (UTC), "20261212T190000" (local wall time) or "20261212" (all day).
function icsWhen(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(value || '').trim());
  if (!m) return null;
  if (m[4] === undefined || /VALUE=DATE(?!-)/i.test(params || '')) return { date: m[1] + '-' + m[2] + '-' + m[3], time: '', allDay: true };
  if (m[7]) return { ...romeParts(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])), allDay: false };
  return { date: m[1] + '-' + m[2] + '-' + m[3], time: m[4] + ':' + m[5], allDay: false };
}

function parseIcs(text) {
  const lines = String(text || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const out = []; let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.title && cur.start) {
        let endDate = cur.start.date, to = '';
        if (cur.end) {
          endDate = cur.end.allDay ? addDays(cur.end.date, -1) : cur.end.date;
          if (endDate < cur.start.date) endDate = cur.start.date;
          if (!cur.end.allDay && cur.end.date === cur.start.date) to = cur.end.time;
        }
        out.push({ uid: cur.uid || (cur.title + cur.start.date), title: cur.title, date: cur.start.date, endDate, from: cur.start.time, to, where: cur.where || '', url: cur.url || '' });
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const head = line.slice(0, i), val = line.slice(i + 1), semi = head.indexOf(';');
    const name = (semi < 0 ? head : head.slice(0, semi)).toUpperCase(), params = semi < 0 ? '' : head.slice(semi + 1);
    if (name === 'SUMMARY') cur.title = unesc(val).slice(0, 120);
    else if (name === 'UID') cur.uid = val.trim().slice(0, 200);
    else if (name === 'LOCATION') cur.where = unesc(val).replace(/\s*\n\s*/g, ', ').slice(0, 160);
    else if (name === 'URL') { const u = val.trim(); if (/^https?:\/\//i.test(u)) cur.url = u.slice(0, 500); }
    else if (name === 'DTSTART') cur.start = icsWhen(val, params);
    else if (name === 'DTEND') cur.end = icsWhen(val, params);
  }
  return out;
}

function sourceUrls(src, now = new Date()) {
  if (!/\{YYYY-MM\}/.test(src.url)) return [src.url];
  const urls = [];
  for (let i = 0; i < Math.max(1, Math.min(6, src.months || 2)); i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    urls.push(src.url.replace('{YYYY-MM}', d.toISOString().slice(0, 7)));
  }
  return urls;
}

async function fetchText(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'SurfVenturaBar/1.0 (+events page)', accept: 'text/calendar, text/plain, */*' }, signal: AbortSignal.timeout(20000), redirect: 'follow' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const text = await r.text();
  if (text.length > 3e6) throw new Error('feed too large');
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('not an iCal feed');
  return text;
}

// Returns { updated, sources: [{name, ok, count, error}], events }. Events outside the window, over 14 days long, or duplicated are dropped.
async function syncAll(sources, { maxDays = 60, log = console, now = new Date() } = {}) {
  const today = romeParts(now.getTime()).date, last = addDays(today, maxDays);
  const events = [], status = [], seen = new Set();
  for (const src of (Array.isArray(sources) ? sources : []).slice(0, 10)) {
    if (!src || src.type !== 'ics' || !/^https?:\/\//i.test(src.url || '')) continue;
    const st = { name: String(src.name || src.url).slice(0, 60), ok: true, count: 0 };
    try {
      for (const url of sourceUrls(src, now)) {
        for (const e of parseIcs(await fetchText(url))) {
          if (e.endDate < today || e.date > last) continue;
          if (e.endDate > addDays(e.date, 14)) continue;
          const key = e.title.toLowerCase().replace(/\W+/g, ' ').trim() + '|' + e.date;
          if (seen.has(key)) continue;
          seen.add(key); st.count++;
          events.push({ ...e, source: st.name });
        }
      }
    } catch (err) { st.ok = false; st.error = String(err && err.message || err).slice(0, 120); log.warn('Florence feed "' + st.name + '": ' + st.error); }
    status.push(st);
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from));
  return { updated: now.toISOString(), sources: status, events: events.slice(0, 300) };
}

module.exports = { parseIcs, syncAll, sourceUrls };
