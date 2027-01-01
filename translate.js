// English versions of feed listings written in Italian, made with Claude when the feed refreshes.
// On only when ANTHROPIC_API_KEY is set. Each title and description is translated once: results are kept in
// data/florence-translations.json by the Italian text, so a refresh only sends listings it hasn't seen before.
// Fails soft: a listing without its English yet shows the Italian; after a failure no call is made for an hour.
const crypto = require('crypto');
const path = require('path');

const MODEL = 'claude-haiku-5-5';   // was claude-opus-5-5 until 2026-12-26; plain translation, Haiku is enough and costs a fortieth
const BATCH = 20;
const MAX_NEW_PER_RUN = 400;   // a first run with a full feed is done over a few refreshes instead of all at once
const RETRY_GAP = 3600e3;      // after a failure (key, credit or outage), no calls for an hour: every city's refresh would fail the same way

const SYSTEM = 'You translate listings for an events website in Florence, Rome, Venice, Milan and Amsterdam from Italian (or, for Amsterdam, Dutch) into natural English. ' +
  'For each item, give English for its title and its description. Keep names of people, venues, films, shows and works as they are ' +
  'unless they have a well-known English title (a film released in English keeps its English title). Keep it short and plain, the same length as the original. ' +
  'If a text is already in English, return it unchanged. Return every id you were given. ' +
  'Items marked film: true are screenings in the original language; set language to the main spoken language of that film in English (for example "English", "French", "Japanese"), from the title, credits and what you know of the film. Also set language_it to the name of the same language in Italian, lower case ("inglese", "francese"). If you are not sure, set both to empty strings. For other items set both to empty strings.';

const SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, title: { type: 'string' }, desc: { type: 'string' }, language: { type: 'string' }, language_it: { type: 'string' } },
        required: ['id', 'title', 'desc', 'language', 'language_it'],
        additionalProperties: false
      }
    }
  },
  required: ['items'],
  additionalProperties: false
};

const keyOf = (title, desc) => crypto.createHash('sha1').update(String(title || '') + '\n' + String(desc || '')).digest('hex').slice(0, 16);

function create({ dataDir, readJson, writeJson, env = process.env, log = console, client = null }) {
  const file = path.join(dataDir, 'florence-translations.json');
  const enabled = !!(client || env.ANTHROPIC_API_KEY);
  let api = client, lastFail = 0;
  const getClient = () => {
    if (!api) { const Anthropic = require('@anthropic-ai/sdk'); api = new Anthropic({ timeout: 90e3, maxRetries: 1 }); }   // a hung call must not hold up a feed refresh for long
    return api;
  };

  async function translateBatch(list) {
    const response = await getClient().messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: JSON.stringify(list.map(({ id, title, desc, film }) => ({ id, title, desc, ...(film ? { film: true } : {}) }))) }]
    });
    if (response.stop_reason !== 'end_turn') throw new Error('translation stopped: ' + response.stop_reason);
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const data = JSON.parse(text);
    return Array.isArray(data && data.items) ? data.items : [];
  }

  // Adds title_en / desc_en (and a film's language) from the cache to the events in place. Synchronous, no API call.
  function apply(events, cache = readJson(file, {})) {
    for (const e of events || []) {
      if (!e || !e.title) continue;
      const tr = cache[keyOf(e.title, e.desc)]; if (!tr) continue;
      if (tr.title && tr.title !== e.title) e.title_en = tr.title;
      if (tr.desc && tr.desc !== e.desc) e.desc_en = tr.desc;
      if (e.ov && !e.ov_lang && tr.language && !/^ital/i.test(tr.language)) {   // a language the listing names wins
        e.ov_lang = tr.language; if (tr.language_it) e.ov_lang_it = tr.language_it; }
    }
  }

  // Whether a failure will happen again for every batch (no credit, bad key, a request the API rejects, rate limit, API or network down): then stop and wait an hour.
  // Anything else (a refusal, a cut-off or unreadable answer) is about the items in that batch: the rest still go ahead.
  const isGlobal = (err) => {
    const st = err && err.status, msg = String(err && err.message || err);
    return /APIConnection/.test(err && err.constructor && err.constructor.name || '') || st === 400 || st === 401 || st === 403 || st === 429 || st >= 500 || /credit balance|billing|api[_ ]key|authenticat|overloaded|timed? ?out|connection error|ECONN|ENOTFOUND|fetch failed/i.test(msg);
  };
  const badItems = new Map();   // key -> when it failed on its own; tried again after a day so one odd listing can't block all the others
  let status = { ok: null, at: '', error: '' };

  // Translates the listings not in the cache yet, then applies all known translations. Never throws.
  async function translateEvents(events) {
    if (!enabled) { apply(events); return { off: true }; }
    if (!Array.isArray(events) || !events.length) return { translated: 0, cached: 0 };
    const cache = readJson(file, {}), todo = new Map();
    let cached = 0;
    for (const e of events) {
      if (!e || !e.title || e.kind === 'bar') continue;   // Surf Ventura's own events are written in English already
      const k = keyOf(e.title, e.desc);
      if (cache[k] && (!e.ov || 'language' in cache[k])) { cached++; continue; }   // films in the original language also need their language
      if (badItems.has(k) && Date.now() - badItems.get(k) < 864e5) continue;
      if (!todo.has(k) && todo.size < MAX_NEW_PER_RUN) todo.set(k, { id: k, title: e.title, desc: String(e.desc || '').slice(0, 600), film: !!e.ov });
    }
    let translated = 0, error = '', stop = false;
    const paused = todo.size > 0 && Date.now() - lastFail < RETRY_GAP;
    const save = (r) => {
      if (!r || !todo.has(r.id) || !String(r.title || '').trim()) return;
      cache[r.id] = { title: String(r.title || '').slice(0, 160), desc: String(r.desc || '').slice(0, 800), ...(todo.get(r.id).film ? { language: String(r.language || '').slice(0, 30), language_it: String(r.language_it || '').slice(0, 30) } : {}), at: new Date().toISOString().slice(0, 10) };
      translated++;
    };
    // A batch that fails for its own reasons is split in half and tried again, down to single listings.
    async function run(list) {
      if (stop || !list.length) return;
      try { for (const r of await translateBatch(list)) save(r); }
      catch (err) {
        const msg = String(err && err.message || err).slice(0, 300);
        if (isGlobal(err)) { stop = true; lastFail = Date.now(); error = msg; log.warn('Translation failed: ' + msg); return; }   // try again in an hour
        if (list.length === 1) { badItems.set(list[0].id, Date.now()); error = error || msg; log.warn('Translation skipped for one listing: ' + msg); return; }
        const half = Math.ceil(list.length / 2);
        await run(list.slice(0, half)); await run(list.slice(half));
      }
    }
    const list = [...todo.values()];
    for (let i = 0; !paused && !stop && i < list.length; i += BATCH) await run(list.slice(i, i + BATCH));
    if (translated) writeJson(file, cache);
    apply(events, cache);
    if (!paused && todo.size) status = { ok: !stop, at: new Date().toISOString(), error: stop ? error : '' };
    return { translated, cached, left: Math.max(0, todo.size - translated), ...(paused ? { paused: true } : {}), ...(error ? { error } : {}) };
  }

  // For the public status line: is Claude answering? Only the kind of problem, never the message itself.
  const health = () => ({ ok: status.ok, at: status.at, problem: !status.error ? '' : /credit balance|billing/i.test(status.error) ? 'credit' : /api[_ ]key|authenticat|401|403/i.test(status.error) ? 'key' : /429|rate/i.test(status.error) ? 'rate-limit' : 'other' });

  return { enabled, apply, translateEvents, health, file };
}

module.exports = { create, keyOf };
