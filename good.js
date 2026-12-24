// "Good to know": a few short practical lines on a market, museum or eat page (booking, last entry, bags, holiday closures, free days).
// Two kinds of line, in English and Italian:
// - hand-written ones from guides/<prefix>-good.json, keyed by listing id, each checked on the place's own or an official site
//   (the file keeps the source address next to each entry). Nothing is written for a place when no such source says it.
// - lines worked out from the listing's own data, so they always agree with its hours: free-entry days (freeDays),
//   days it is closed every year (exceptDates), months it doesn't run (exceptMonths) and dated closures still to come (exceptDays).
const KINDS = ['closed', 'free', 'tickets', 'entry', 'bags', 'dress', 'tip'];
const LABEL = {
  en: { closed: 'Closed', free: 'Free entry', tickets: 'Tickets', entry: 'Last entry', bags: 'Bags', dress: 'Dress code', tip: 'Tip', notRun: 'Not held' },
  it: { closed: 'Chiuso', free: 'Ingresso gratuito', tickets: 'Biglietti', entry: 'Ultimo ingresso', bags: 'Borse', dress: 'Abbigliamento', tip: 'Consiglio', notRun: 'Non si tiene' }
};
const LOC = { en: 'en-GB', it: 'it-IT' };
const NTH = { en: ['', 'first', 'second', 'third', 'fourth', 'fifth'], it: ['', 'prima', 'seconda', 'terza', 'quarta', 'quinta'] };
const NTH_M = { it: ['', 'primo', 'secondo', 'terzo', 'quarto', 'quinto'] };   // Italian ordinals for sabato (masculine)

const dayMonth = (mmdd, lang) => new Date(Date.UTC(2000, +mmdd.slice(0, 2) - 1, +mmdd.slice(3, 5))).toLocaleDateString(LOC[lang], { day: 'numeric', month: 'long', timeZone: 'UTC' });
const monthName = (m, lang) => new Date(Date.UTC(2000, m - 1, 1)).toLocaleDateString(LOC[lang], { month: 'long', timeZone: 'UTC' });
const weekday = (d, lang) => new Date(Date.UTC(2000, 0, 2 + d)).toLocaleDateString(LOC[lang], { weekday: 'long', timeZone: 'UTC' });   // 2 Jan 2000 was a Sunday
const andList = (a, lang) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + (lang === 'it' ? ' e ' : ' and ') + a[a.length - 1];
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });

// Values found in every one of the listing's schedules (a closure only counts when no service runs that day).
function common(it, key) {
  const sc = (it.schedules || []).filter((s) => s && !Array.isArray(s.dates) && !Array.isArray(s.range));
  if (!sc.length || !sc.every((s) => Array.isArray(s[key]))) return [];
  return sc[0][key].filter((v) => sc.every((s) => s[key].includes(v)));
}

// Runs of dates ("2026-12-24" … "2026-12-27") as "24–27 December 2026".
function dateRuns(days, lang) {
  const ms = [...new Set(days)].sort().map((d) => Date.parse(d + 'T00:00:00Z')).filter(Number.isFinite), runs = [];
  for (const m of ms) { const r = runs[runs.length - 1]; if (r && m - r[1] === 864e5) r[1] = m; else runs.push([m, m]); }
  const f = (m, o) => new Date(m).toLocaleDateString(LOC[lang], Object.assign({ timeZone: 'UTC' }, o));
  return runs.map(([a, b]) => {
    if (a === b) return f(a, { day: 'numeric', month: 'long', year: 'numeric' });
    const sameY = new Date(a).getUTCFullYear() === new Date(b).getUTCFullYear(), sameM = sameY && new Date(a).getUTCMonth() === new Date(b).getUTCMonth();
    return (sameM ? f(a, { day: 'numeric' }) : f(a, sameY ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' })) + '\u2013' + f(b, { day: 'numeric', month: 'long', year: 'numeric' });
  });
}

function autoLines(it, lang) {
  const out = [], L = LABEL[lang];
  if (!it) return out;
  const yearly = common(it, 'exceptDates').filter((x) => /^\d{2}-\d{2}$/.test(x)).sort();
  if (yearly.length) out.push(['closed', andList(yearly.map((x) => dayMonth(x, lang)), lang)]);
  const t = todayIso(), dated = common(it, 'exceptDays').filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x) && x >= t);
  if (dated.length) out.push(['closed', andList(dateRuns(dated, lang), lang)]);
  const months = common(it, 'exceptMonths').filter((m) => m >= 1 && m <= 12).sort((a, b) => a - b);
  if (months.length) out.push([it.kind === 'market' ? 'notRun' : 'closed', (lang === 'it' ? 'a ' : 'in ') + andList(months.map((m) => monthName(m, lang)), lang)]);
  // Free-entry days in the schedule shape: "first Sunday of the month".
  for (const f of Array.isArray(it.freeDays) ? it.freeDays : []) {
    if (!f || !Array.isArray(f.days) || f.days.length !== 1 || !(f.nth >= 1 && f.nth <= 5)) continue;
    const d = f.days[0], wd = weekday(d, lang);
    out.push(['free', lang === 'it' ? (d === 6 ? NTH_M.it[f.nth] + ' ' : NTH.it[f.nth] + ' ') + wd + ' del mese' : 'the ' + NTH.en[f.nth] + ' ' + wd + ' of every month']);
  }
  return out.map(([k, v]) => [L[k], v.charAt(0).toUpperCase() + v.slice(1)]);
}

function create({ file, readJson, findListing }) {
  const DATA = readJson(file, {}) || {};
  const own = (id) => (Object.prototype.hasOwnProperty.call(DATA, id) ? DATA[id] : null);
  // [[label, text], ...] in one language: the listing's own closures and free days first, then the hand-written lines in a fixed order.
  function lines(id, lang) {
    const it = findListing(id), d = own(id), L = LABEL[lang];
    const hand = d && Array.isArray(d[lang]) ? d[lang].filter((x) => Array.isArray(x) && L[x[0]] && x[1]).sort((a, b) => KINDS.indexOf(a[0]) - KINDS.indexOf(b[0])).map(([k, v]) => [L[k], v]) : [];
    if (!it || !(it.kind === 'market' || it.kind === 'christmas' || it.cat === 'museum' || it.cat === 'eat')) return merge(hand);
    return merge(autoLines(it, lang).concat(hand));
  }
  // Lines with the same label side by side become one ("Tickets: booking… The ticket office closes…"); the listing's own Closed lines stay apart.
  const merge = (l) => l.reduce((o, [k, v]) => { const p = o[o.length - 1]; if (p && p[0] === k && /[.!?]$/.test(p[1])) p[1] += ' ' + v; else o.push([k, v]); return o; }, []);
  return function good(id) {
    if (!id) return null;
    const en = lines(id, 'en'), it = lines(id, 'it');
    return en.length || it.length ? { en, it } : null;
  };
}

module.exports = { create, LABEL };
