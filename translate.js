// English versions of feed listings written in Italian, made with Claude when the feed refreshes.
// On only when ANTHROPIC_API_KEY is set. Each title and description is translated once: results are kept in
// data/florence-translations.json by the Italian text, so a refresh only sends listings it hasn't seen before.
const crypto = require('crypto');
const path = require('path');

const MODEL = 'claude-opus-5-5';
const BATCH = 40;
const MAX_NEW_PER_RUN = 400;   // a first run with a full feed is done over a few refreshes instead of all at once

const SYSTEM = 'You translate listings for a Florence events website from Italian into natural English. ' +
  'For each item, give English for its title and its description. Keep names of people, venues, films, shows and works as they are ' +
  'unless they have a well-known English title (a film released in English keeps its English title). Keep it short and plain, the same length as the original. ' +
  'If a text is already in English, return it unchanged. Return every id you were given.';

const SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, title: { type: 'string' }, desc: { type: 'string' } },
        required: ['id', 'title', 'desc'],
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
  let api = client;
  const getClient = () => {
    if (!api) { const Anthropic = require('@anthropic-ai/sdk'); api = new Anthropic(); }
    return api;
  };

  async function translateBatch(list) {
    const response = await getClient().messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: JSON.stringify(list.map(({ id, title, desc }) => ({ id, title, desc }))) }]
    });
    if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') throw new Error('translation stopped: ' + response.stop_reason);
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const data = JSON.parse(text);
    return Array.isArray(data && data.items) ? data.items : [];
  }

  // Adds title_en / desc_en to the events in place (only where the English differs), using and filling the cache.
  async function translateEvents(events) {
    if (!enabled || !Array.isArray(events) || !events.length) return { translated: 0, cached: 0 };
    const cache = readJson(file, {}), todo = new Map();
    let cached = 0;
    for (const e of events) {
      if (!e || !e.title || e.kind === 'bar') continue;   // Surf Ventura's own events are written in English already
      const k = keyOf(e.title, e.desc);
      if (cache[k]) { cached++; continue; }
      if (!todo.has(k) && todo.size < MAX_NEW_PER_RUN) todo.set(k, { id: k, title: e.title, desc: String(e.desc || '').slice(0, 600) });
    }
    let translated = 0;
    const list = [...todo.values()];
    for (let i = 0; i < list.length; i += BATCH) {
      try {
        for (const r of await translateBatch(list.slice(i, i + BATCH))) {
          if (!r || !todo.has(r.id)) continue;
          cache[r.id] = { title: String(r.title || '').slice(0, 160), desc: String(r.desc || '').slice(0, 800), at: new Date().toISOString().slice(0, 10) };
          translated++;
        }
      } catch (err) { log.warn('Translation failed: ' + (err && err.message || err)); break; }   // try again at the next refresh
    }
    if (translated) writeJson(file, cache);
    for (const e of events) {
      if (!e || !e.title) continue;
      const tr = cache[keyOf(e.title, e.desc)]; if (!tr) continue;
      if (tr.title && tr.title !== e.title) e.title_en = tr.title;
      if (tr.desc && tr.desc !== e.desc) e.desc_en = tr.desc;
    }
    return { translated, cached };
  }

  return { enabled, translateEvents, file };
}

module.exports = { create, keyOf };
