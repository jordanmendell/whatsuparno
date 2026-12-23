// "Today in Florence": a few short paragraphs at the top of the home page about what is on today (and tomorrow, behind a
// switch), written by Claude in Dante's voice from the day's listings, in English and Italian. On only when ANTHROPIC_API_KEY
// is set; without it, or when writing fails, the page simply shows no summary. The notes for today and tomorrow are kept in
// data/florence-summary.json; each is written again only when that day's events change a lot (a feed refresh adds or drops several).
// Also the weekly letter: on Mondays, a short day-by-day note on the week ahead (Monday to Sunday), kept in
// data/florence-week.json and sent by updates.js to weekly subscribers.
const crypto = require('crypto');
const path = require('path');
const { schedMatches, romeToday } = require('./meta');

const MODEL = 'claude-opus-5-5';
const MAX_EVENTS = 80;           // a busy Saturday can have more; the earliest-starting ones go in
const REWRITE_GAP = 2 * 3600e3;  // a changed day is written again at most every two hours
const RETRY_GAP = 3600e3;        // after a failure, wait an hour before trying again

const VOICE = `You are Dante, the face of DanteKnows, a website that lists what is on in Florence (markets, museums, concerts, theatre, film, talks, exhibitions). You know the city well and write like a friendly local: warm but plain and factual, now and then in the first person ("I'd start at...", "my pick"), with a light touch of wit. You do not mention poetry, the Divine Comedy or being dead. The note is signed "– Dante" by the site, so do not sign it or greet the reader by name. No hype, no exclamation marks, no emojis, no clichés ("vibrant", "something for everyone", "bustling", "hidden gem").`;

const SYSTEM = VOICE + `

You write the short note at the top of the home page about one day. You are given the day ("today" or "tomorrow"), its date and its listings as JSON. Speak of the day as the input says (today / tomorrow; oggi / domani).

Write the note in English, and the same note in natural Italian (not a word-for-word translation).
- Two or three short paragraphs, 90 to 160 words in all. If little is on, one short paragraph is enough, and say so plainly.
- The first paragraph should stand on its own in at most 45 words: it is shown alone until the reader taps "Read more".
- Use only the listings you are given and only the facts in them: names, times, places, and what the description says. Never invent prices, performers, descriptions or anything else. Do not say something is free unless the listing says so.
- Pick highlights rather than listing everything: group by time of day or by kind (music, theatre, film, talks, festivals), and give the time and place for a few.
- Markets get at most one sentence. Long-running exhibitions (the "exhibitions" list) get at most one closing sentence naming one to three of them. If "free_museums" is not empty, mention free museum entry that day.
- Times: in English write them like 9pm or 8:30pm; in Italian like 21:00 or alle 20:30.
- When you name a listing, link it by writing [its name](key) with the key from the input, for example [Messiah](k3). Use no other links and no other markdown.
- Each paragraph is one string in the array.`;

const SCHEMA = {
  type: 'object',
  properties: {
    en: { type: 'array', items: { type: 'string' } },
    it: { type: 'array', items: { type: 'string' } }
  },
  required: ['en', 'it'],
  additionalProperties: false
};

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const clean = (s) => String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const cut = (s, n) => { s = clean(s); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '\u2026'; };
const titles = (t) => (t && typeof t === 'object' ? { en: clean(t.en || t.it), it: clean(t.it || t.en) } : { en: clean(t), it: clean(t) });

// Today's listings in the shape the prompt gets. Museums only count when entry is free today; long exhibitions are names only.
// `ctx` shares the keys between calls (the weekly letter collects seven days with one set of keys).
function collect(listings, ms, ctx = { keyOf: new Map(), byKey: new Map() }, maxEvents = MAX_EVENTS) {
  const { keyOf, byKey } = ctx, events = [], exhibitions = [], markets = [], free = [];
  const key = (it) => { if (!keyOf.has(it.id)) { const k = 'k' + (keyOf.size + 1); keyOf.set(it.id, k); byKey.set(k, it.id); } return keyOf.get(it.id); };
  for (const it of listings) {
    if (!it || !it.id || it.href) continue;
    const sc = (it.schedules || []).find((s) => schedMatches(s, ms));
    if (it.cat === 'museum') { if (sc && (it.freeDays || []).some((s) => schedMatches(s, ms))) free.push({ key: key(it), name: titles(it.title).en }); continue; }
    if (!sc) continue;
    const t = titles(it.title);
    if (it.kind === 'market' || it.kind === 'christmas') { markets.push({ key: key(it), name: t.en, where: clean(it.where), from: sc.from || '', to: sc.to || '' }); continue; }
    const long = Array.isArray(sc.range) && Date.parse(sc.range[1]) - Date.parse(sc.range[0]) > 14 * 864e5;
    if (it.cat === 'exhibition' && long) { exhibitions.push({ key: key(it), name: t.en, where: clean(it.where), until: sc.range[1] }); continue; }
    events.push({ id: it.id, from: sc.from || '', to: sc.to || '', name_en: t.en, name_it: t.it, kind: it.cat || it.kind || 'event', where: clean(it.where), about: cut(it.desc_en || it.desc, 240), multi_day: !!long });
  }
  events.sort((a, b) => String(a.from || '99').localeCompare(String(b.from || '99')));
  const kept = events.slice(0, maxEvents).map(({ id, ...e }) => ({ key: key({ id }), ...e }));
  return { events: kept, exhibitions: exhibitions.slice(0, 30), markets, free_museums: free, eventIds: events.map((e) => e.id), byKey, more: Math.max(0, events.length - maxEvents) };
}

// Names stay written [name](k3); refs maps each key used to its listing id (ids are long and can hold brackets). A key the model
// made up loses its link. Anything else that looks like markdown is dropped.
function tidy(paras, byKey, refs) {
  if (!Array.isArray(paras)) return [];
  return paras.slice(0, 4).map((p) => String(p || '').replace(/\[([^\]]{1,160})\]\(([^)]{1,40})\)/g, (m, text, k) => { k = k.trim(); if (!byKey.has(k)) return text; refs[k] = byKey.get(k); return '[' + text + '](' + k + ')'; })
    .replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim().slice(0, 1200)).filter(Boolean);
}

const WEEK_SYSTEM = VOICE + `

You write the weekly letter that goes by email on Monday morning to people who asked for DanteKnows updates: a short day-by-day note on the week ahead, Monday to Sunday. You are given the week's seven days, each with its date and listings, as JSON.

Write the letter in English, and the same letter in natural Italian (not a word-for-word translation).
- "intro": one or two sentences (at most 35 words) on the week as a whole.
- "days": exactly seven strings, Monday to Sunday, one or two sentences each (at most 50 words). Pick the one to three best things that day with time and place. A day with little on gets one plain sentence. Do not start with the day's name: it is shown above each note.
- "also": one sentence on what runs all week: one to three long-running exhibitions (the "exhibitions" list) and any market worth knowing about.
- Use only the listings you are given and only the facts in them. Never invent prices, performers or anything else. Do not say something is free unless the listing says so. If a day is a public holiday (Christmas, New Year's Day, Easter...) you may say so, and suggest checking opening times.
- Times: in English write them like 9pm or 8:30pm; in Italian like 21:00 or alle 20:30.
- When you name a listing, link it by writing [its name](key) with the key from the input. Use no other links and no other markdown.`;

const LETTER = { type: 'object', properties: { intro: { type: 'string' }, days: { type: 'array', items: { type: 'string' } }, also: { type: 'string' } }, required: ['intro', 'days', 'also'], additionalProperties: false };
const WEEK_SCHEMA = { type: 'object', properties: { en: LETTER, it: LETTER }, required: ['en', 'it'], additionalProperties: false };

function create({ dataDir, readJson, writeJson, listings, city = { prefix: 'florence', name: { en: 'Florence' } }, env = process.env, log = console, client = null, now = () => Date.now() }) {
  const file = path.join(dataDir, city.prefix + '-summary.json'), weekFile = path.join(dataDir, city.prefix + '-week.json');
  const inCity = (p) => p.replace(/\bFlorence\b/g, city.name.en);   // the same voice and rules for every city
  const enabled = !!(client || env.ANTHROPIC_API_KEY);
  let api = client, busy = false, lastFail = 0, weekFail = 0, lastError = '', lastWritten = '';   // last two for the admin page
  const getClient = () => { if (!api) { const Anthropic = require('@anthropic-ai/sdk'); api = new Anthropic(); } return api; };
  const longDate = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  async function ask(system, schema, content) {
    const response = await getClient().messages.create({
      model: MODEL,
      max_tokens: 16000,
      system,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: JSON.stringify(content) }]
    });
    if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') throw new Error('stopped: ' + response.stop_reason);
    return JSON.parse(response.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  }

  async function write(ms, which, input) {
    const data = await ask(inCity(SYSTEM), SCHEMA, { day: which, date: longDate(ms), events: input.events, more_events_not_shown: input.more, exhibitions: input.exhibitions, markets: input.markets, free_museums: input.free_museums });
    const refs = {}, en = tidy(data.en, input.byKey, refs), it = tidy(data.it, input.byKey, refs);
    if (!en.length || !it.length) throw new Error('summary came back empty');
    return { en, it, refs };
  }

  // A note speaks of its day as "today" or "tomorrow", so it only fits the slot it was written for: tomorrow's note, kept
  // past midnight, would say "tomorrow" on the Today tab. Notes saved before `which` was stored are judged by the
  // Florence date they were written on.
  const romeDay = (iso) => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(iso)); } catch { return ''; } };
  const slotOf = (s) => s && (s.which || (romeDay(s.at) === s.day ? 'today' : 'tomorrow'));

  // The saved notes by day. Until 2026-12-19 the file held one note ({ day, ... }); that one is read as today's.
  const readDays = () => { const s = readJson(file, {}) || {}; return s.days && typeof s.days === 'object' ? s.days : s.day ? { [s.day]: s } : {}; };

  // Writes the note for today and for tomorrow when there is none yet, or when that day's events changed a lot since it was written.
  async function ensure() {
    if (!enabled || busy || now() - lastFail < RETRY_GAP) return { skipped: true };
    const list = listings() || [];
    if (!list.length) return { skipped: true };
    busy = true;
    const out = {};
    try {
      for (const [which, ms] of [['today', romeToday()], ['tomorrow', romeToday() + 864e5]]) {
        const day = isoDay(ms), input = collect(list, ms), ids = [...new Set(input.eventIds)].sort();
        const cur = readDays()[day];
        if (cur && slotOf(cur) === which) {
          const before = new Set(cur.ids || []), changed = ids.filter((x) => !before.has(x)).length + (cur.ids || []).filter((x) => !ids.includes(x)).length;
          if (changed < Math.max(3, Math.ceil(0.2 * before.size)) || now() - Date.parse(cur.at) < REWRITE_GAP) { out[which] = 'kept'; continue; }
        }
        if (!input.events.length && !input.markets.length) { out[which] = 'skipped'; continue; }
        try {
          const note = await write(ms, which, input);
          const days = readDays(), keep = {};
          for (const d of Object.keys(days)) if (d >= isoDay(romeToday())) keep[d] = days[d];   // yesterday's goes
          keep[day] = { day, which, at: new Date(now()).toISOString(), ids, ...note };
          writeJson(file, { days: keep });
          log.log('Daily summary written for ' + day + ' (' + ids.length + ' events)');
          out[which] = 'written'; lastWritten = new Date(now()).toISOString(); lastError = '';
        } catch (err) {
          lastFail = now(); lastError = String(err && err.message || err).slice(0, 300);
          log.warn('Daily summary for ' + day + ' failed: ' + lastError);
          out[which] = 'error'; break;
        }
      }
      await ensureWeek(list).catch(() => {});
    } finally { busy = false; }
    return out;
  }

  const pick = (s) => (s && Array.isArray(s.en) && s.en.length ? { day: s.day, en: s.en, it: s.it, refs: s.refs || {} } : null);
  // Today's note for the page, or null (none yet), with tomorrow's as .tomorrow when there is one.
  function today() {
    const days = readDays(), t0 = romeToday(), td = days[isoDay(t0)], tmd = days[isoDay(t0 + 864e5)];
    const t = slotOf(td) === 'today' ? pick(td) : null, tm = slotOf(tmd) === 'tomorrow' ? pick(tmd) : null;   // yesterday's "tomorrow" note waits for its rewrite
    if (!t) return tm ? { day: isoDay(t0), en: [], it: [], refs: {}, tomorrow: tm } : null;
    return tm ? { ...t, tomorrow: tm } : t;
  }

  // ---------- the weekly letter ----------
  // The Monday of the week that `ms` (a Florence day at UTC midnight) is in.
  const mondayOf = (ms) => ms - ((new Date(ms).getUTCDay() + 6) % 7) * 864e5;
  // Written on Mondays (from midnight, Florence time) for the week from that Monday; updates.js sends it at 8am.
  async function ensureWeek(list) {
    const t0 = romeToday();
    if (new Date(t0).getUTCDay() !== 1 || now() - weekFail < RETRY_GAP) return { skipped: true };
    const week = isoDay(t0), saved = readJson(weekFile, {}) || {};
    if (saved.week === week) return { kept: true };
    const ctx = { keyOf: new Map(), byKey: new Map() }, days = [];
    let exhibitions = [], markets = [];
    for (let i = 0; i < 7; i++) {
      const ms = t0 + i * 864e5, c = collect(list, ms, ctx, 25);
      days.push({ date: longDate(ms), events: c.events, more_events_not_shown: c.more, markets: c.markets.map((m) => ({ key: m.key, name: m.name, where: m.where })), free_museums: c.free_museums });
      if (i === 0) exhibitions = c.exhibitions;
    }
    try {
      const data = await ask(inCity(WEEK_SYSTEM), WEEK_SCHEMA, { week_of: longDate(t0), days, exhibitions });
      const refs = {}, one = (v) => tidy([v], ctx.byKey, refs)[0] || '';
      const side = (x) => ({ intro: one(x && x.intro), days: Array.from({ length: 7 }, (_, i) => one(x && Array.isArray(x.days) ? x.days[i] : '')), also: one(x && x.also) });
      const en = side(data.en), it = side(data.it);
      if (!en.days.some(Boolean) || !it.days.some(Boolean)) throw new Error('letter came back empty');
      writeJson(weekFile, { week, at: new Date(now()).toISOString(), en, it, refs });
      log.log('Weekly letter written for the week of ' + week);
      return { written: true };
    } catch (err) {
      weekFail = now(); log.warn('Weekly letter failed: ' + String(err && err.message || err).slice(0, 300));
      return { error: true };
    }
  }
  // This week's letter, or null when there is none (not Monday's yet, or writing failed).
  function weekLetter() {
    const s = readJson(weekFile, null), week = isoDay(mondayOf(romeToday()));
    return s && s.week === week && s.en && s.it ? s : null;
  }

  // For the admin page: on or off, which notes are showing, and the last error (the page shows no note while writing fails).
  function status() {
    const t = today();
    return { enabled, today: !!(t && t.en.length), tomorrow: !!(t && t.tomorrow), lastWritten, lastError: lastError ? lastError : '', lastErrorAt: lastError && lastFail ? new Date(lastFail).toISOString() : '' };
  }

  return { enabled, ensure, today, status, ensureWeek, weekLetter, file, weekFile };
}

module.exports = { create, collect, tidy };
