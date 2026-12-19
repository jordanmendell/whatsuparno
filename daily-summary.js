// "Today in Florence": a few short paragraphs at the top of the home page about what is on today, written by Claude
// from the day's listings (in English and Italian). On only when ANTHROPIC_API_KEY is set; without it, or when writing
// fails, the page simply shows no summary. One note a day is kept in data/florence-summary.json; it is written again
// during the day only when the day's events change a lot (a feed refresh adds or drops several).
const crypto = require('crypto');
const path = require('path');
const { schedMatches, romeToday } = require('./meta');

const MODEL = 'claude-opus-5-5';
const MAX_EVENTS = 80;           // a busy Saturday can have more; the earliest-starting ones go in
const REWRITE_GAP = 2 * 3600e3;  // a changed day is written again at most every two hours
const RETRY_GAP = 3600e3;        // after a failure, wait an hour before trying again

const SYSTEM = `You write the short "Today in Florence" note at the top of DanteKnows, a website that lists what is on in Florence (markets, museums, concerts, theatre, film, talks, exhibitions). You are given today's date and today's listings as JSON.

Write the note in English, and the same note in natural Italian (not a word-for-word translation).
- Two or three short paragraphs, 90 to 160 words in all. If little is on, one short paragraph is enough, and say so plainly.
- The first paragraph should stand on its own in at most 45 words: it is shown alone until the reader taps "Read more".
- Voice: a friendly local who knows the city. Warm but plain and factual. No hype, no exclamation marks, no emojis, no clichés ("vibrant", "something for everyone", "bustling", "hidden gem").
- Use only the listings you are given and only the facts in them: names, times, places, and what the description says. Never invent prices, performers, descriptions or anything else. Do not say something is free unless the listing says so.
- Pick highlights rather than listing everything: group by time of day or by kind (music, theatre, film, talks, festivals), and give the time and place for a few.
- Markets get at most one sentence. Long-running exhibitions (the "exhibitions" list) get at most one closing sentence naming one to three of them. If "free_museums" is not empty, mention free museum entry today.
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
function collect(listings, ms) {
  const keyOf = new Map(), byKey = new Map(), events = [], exhibitions = [], markets = [], free = [];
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
  const kept = events.slice(0, MAX_EVENTS).map(({ id, ...e }) => ({ key: key({ id }), ...e }));
  return { events: kept, exhibitions: exhibitions.slice(0, 30), markets, free_museums: free, eventIds: events.map((e) => e.id), byKey, more: Math.max(0, events.length - MAX_EVENTS) };
}

// Names stay written [name](k3); refs maps each key used to its listing id (ids are long and can hold brackets). A key the model
// made up loses its link. Anything else that looks like markdown is dropped.
function tidy(paras, byKey, refs) {
  if (!Array.isArray(paras)) return [];
  return paras.slice(0, 4).map((p) => String(p || '').replace(/\[([^\]]{1,160})\]\(([^)]{1,40})\)/g, (m, text, k) => { k = k.trim(); if (!byKey.has(k)) return text; refs[k] = byKey.get(k); return '[' + text + '](' + k + ')'; })
    .replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim().slice(0, 1200)).filter(Boolean);
}

function create({ dataDir, readJson, writeJson, listings, env = process.env, log = console, client = null, now = () => Date.now() }) {
  const file = path.join(dataDir, 'florence-summary.json');
  const enabled = !!(client || env.ANTHROPIC_API_KEY);
  let api = client, busy = false, lastFail = 0;
  const getClient = () => { if (!api) { const Anthropic = require('@anthropic-ai/sdk'); api = new Anthropic(); } return api; };

  async function write(day, input) {
    const dateText = new Date(Date.parse(day)).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const response = await getClient().messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: JSON.stringify({ date: dateText, events: input.events, more_events_not_shown: input.more, exhibitions: input.exhibitions, markets: input.markets, free_museums: input.free_museums }) }]
    });
    if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') throw new Error('summary stopped: ' + response.stop_reason);
    const data = JSON.parse(response.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
    const refs = {}, en = tidy(data.en, input.byKey, refs), it = tidy(data.it, input.byKey, refs);
    if (!en.length || !it.length) throw new Error('summary came back empty');
    return { en, it, refs };
  }

  // Writes today's note if there is none yet, or if today's events changed a lot since it was written.
  async function ensure() {
    if (!enabled || busy || now() - lastFail < RETRY_GAP) return { skipped: true };
    const ms = romeToday(), day = isoDay(ms), list = listings() || [];
    if (!list.length) return { skipped: true };
    const input = collect(list, ms), ids = [...new Set(input.eventIds)].sort();
    const saved = readJson(file, {}), cur = saved && saved.day === day ? saved : null;
    if (cur) {
      const before = new Set(cur.ids || []), changed = ids.filter((x) => !before.has(x)).length + (cur.ids || []).filter((x) => !ids.includes(x)).length;
      if (changed < Math.max(3, Math.ceil(0.2 * before.size)) || now() - Date.parse(cur.at) < REWRITE_GAP) return { kept: true };
    }
    if (!input.events.length && !input.markets.length) return { skipped: true };
    busy = true;
    try {
      const out = await write(day, input);
      writeJson(file, { day, at: new Date(now()).toISOString(), ids, ...out });
      log.log('Daily summary written for ' + day + ' (' + ids.length + ' events)');
      return { written: true };
    } catch (err) {
      lastFail = now(); log.warn('Daily summary failed: ' + String(err && err.message || err).slice(0, 300));
      return { error: true };
    } finally { busy = false; }
  }

  // Today's note for the page, or null (none yet, or yesterday's).
  function today() {
    const s = readJson(file, null);
    return s && s.day === isoDay(romeToday()) && Array.isArray(s.en) && s.en.length ? { day: s.day, en: s.en, it: s.it, refs: s.refs || {} } : null;
  }

  return { enabled, ensure, today, file };
}

module.exports = { create, collect, tidy };
