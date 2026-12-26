// English versions of feed listings written in Italian, made with Claude when the feed refreshes.
// On only when ANTHROPIC_API_KEY is set. Each title and description is translated once: results are kept in
// data/florence-translations.json by the Italian text, so a refresh only sends listings it hasn't seen before.
// Fails soft: a listing without its English yet shows the Italian; after a failure no call is made for an hour.
const crypto = require('crypto');
const path = require('path');

const MODEL = 'claude-haiku-5-5';   // was claude-opus-5-5 until 2026-12-26; plain translation, Haiku is enough and costs a fortieth
const BATCH = 40;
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
    if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') throw new Error('translation stopped: ' + response.stop_reason);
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
      if (!todo.has(k) && todo.size < MAX_NEW_PER_RUN) todo.set(k, { id: k, title: e.title, desc: String(e.desc || '').slice(0, 600), film: !!e.ov });
    }
    let translated = 0, error = '';
    const list = [...todo.values()], paused = list.length && Date.now() - lastFail < RETRY_GAP;
    for (let i = 0; !paused && i < list.length; i += BATCH) {
      try {
        for (const r of await translateBatch(list.slice(i, i + BATCH))) {
          if (!r || !todo.has(r.id)) continue;
          cache[r.id] = { title: String(r.title || '').slice(0, 160), desc: String(r.desc || '').slice(0, 800), ...(todo.get(r.id).film ? { language: String(r.language || '').slice(0, 30), language_it: String(r.language_it || '').slice(0, 30) } : {}), at: new Date().toISOString().slice(0, 10) };
          translated++;
        }
      } catch (err) { lastFail = Date.now(); error = String(err && err.message || err).slice(0, 300); log.warn('Translation failed: ' + error); break; }   // try again in an hour
    }
    if (translated) writeJson(file, cache);
    apply(events, cache);
    return { translated, cached, left: Math.max(0, todo.size - translated), ...(paused ? { paused: true } : {}), ...(error ? { error } : {}) };
  }

  return { enabled, apply, translateEvents, file };
}

module.exports = { create, keyOf };
