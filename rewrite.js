// Descriptions in our own words: each feed listing's description is rewritten by Claude when the feed refreshes, in English and
// Italian, instead of showing the source's own text. On only when ANTHROPIC_API_KEY is set.
// Each one is written once: results are kept in data/rewrites.json by the source's title and description (one cache for every
// city), so a refresh only sends listings it hasn't seen, or whose source text changed.
// The source's text stays on the event as src_desc (for the next refresh and the admin page, never sent to the public page).
// Until a listing has its rewrite (a new one, or the API is down), the source text shows as before.
// Surf Ventura's own events (kind bar) and events added by hand in the admin are not rewritten, nor is an admin edit to a description.
const crypto = require('crypto');
const path = require('path');

const MODEL = 'claude-opus-5-5';
const BATCH = 20;
const MAX_NEW_PER_RUN = 300;    // a full first run (both cities, about 270 descriptions) fits; anything over waits for the next refresh
const MIN_LEN = 60;             // shorter lines ("In italiano.", "Versione originale con sottotitoli") are plain facts: kept as they are
const MAX_SRC = 1500;           // characters of source text sent per listing
const RETRY_GAP = 3600e3;       // after a failure (key, credit or outage), no calls for an hour
const PRICES = { 'claude-opus-5-5': { input: 4, output: 20 }, 'claude-haiku-5-5': { input: 0.1, output: 0.5 } };   // US$ per million tokens, for the cost line on the admin page
const costOf = (usage, model) => { const p = PRICES[model] || PRICES['claude-opus-5-5']; return Math.round((usage.input * p.input + usage.output * p.output) / 1e4) / 100; };

const SYSTEM = 'You write the short descriptions for DanteKnows, a website listing events in Florence, Rome, Venice, Milan and Amsterdam. ' +
  'For each item you get the title, the kind of event, the place, and the text the organiser or a listings site published. ' +
  'Write a fresh description of the event in our own words, once in English (en) and once in Italian (it).\n' +
  'Rules:\n' +
  '- Use only facts that are in the source text or the title. Never add details, opinions about quality, history or context you know from elsewhere.\n' +
  '- Do not copy the source: no sentence or phrase of more than four words taken from it, except names and titles of people, works, films and shows.\n' +
  '- One or two sentences, at most 300 characters each language. Say what it is and what is in it (who performs, what is shown, what it is about).\n' +
  '- Leave out the date, time, address and price: the listing shows them elsewhere. Do mention it, briefly, when the source says booking is required, it is free, it is also online (Zoom, streaming), it is in another language, or it is for children.\n' +
  '- Tone: warm, plain and factual, like a friend who knows the city. No marketing words (unmissable, unique, extraordinary, imperdibile), no exclamation marks, no emoji.\n' +
  '- Do not start with the title or with "This event". Keep names of people, venues and works as they are.\n' +
  '- The Italian is natural Italian, not a word-for-word translation of your English.\n' +
  '- If the source says almost nothing (only a date, a link, a list of times), set both to empty strings.\n' +
  'Return every id you were given.';

const SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, en: { type: 'string' }, it: { type: 'string' } },
        required: ['id', 'en', 'it'],
        additionalProperties: false
      }
    }
  },
  required: ['items'],
  additionalProperties: false
};

const keyOf = (title, desc) => crypto.createHash('sha1').update('rw\n' + String(title || '') + '\n' + String(desc || '')).digest('hex').slice(0, 16);
const sourceOf = (e) => String(e.src_desc != null ? e.src_desc : e.desc || '');
const wanted = (e) => e && e.title && e.kind !== 'bar' && sourceOf(e).trim().length >= MIN_LEN;

// A feed event read last time carries its rewrite; put the source text back before translating, so caches are keyed by the source.
function restoreSource(events) {
  for (const e of events || []) if (e && e.src_desc != null) { e.desc = e.src_desc; delete e.src_desc; delete e.desc_en; }
}

// Longest run of consecutive words in `text` that also appears in `source` (case and punctuation ignored), for the copy check.
function longestCopy(source, text) {
  const words = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const src = ' ' + words(source).join(' ') + ' ', w = words(text);
  let best = '';
  for (let i = 0; i < w.length; i++) for (let j = i + best.split(' ').filter(Boolean).length + 1; j <= w.length; j++) {
    const run = w.slice(i, j).join(' ');
    if (src.includes(' ' + run + ' ')) best = run; else break;
  }
  return { words: best ? best.split(' ').length : 0, text: best };
}

function create({ dataDir, readJson, writeJson, env = process.env, log = console, client = null }) {
  const file = path.join(dataDir, 'rewrites.json');
  const enabled = !!(client || env.ANTHROPIC_API_KEY);
  let api = client, lastFail = 0;
  const getClient = () => {
    if (!api) { const Anthropic = require('@anthropic-ai/sdk'); api = new Anthropic({ timeout: 90e3, maxRetries: 1 }); }   // a hung call must not hold up a feed refresh for long
    return api;
  };

  async function rewriteBatch(list, usage, model = MODEL) {
    const response = await getClient().messages.create({
      model,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: JSON.stringify(list.map(({ id, title, kind, where, text }) => ({ id, title, kind, where, text }))) }]
    });
    if (response.usage) { usage.input += response.usage.input_tokens || 0; usage.output += response.usage.output_tokens || 0; }
    if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') throw new Error('rewrite stopped: ' + response.stop_reason);
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const data = JSON.parse(text);
    return Array.isArray(data && data.items) ? data.items : [];
  }

  // Puts the rewrites the cache already has on the events (desc = Italian, desc_en = English, src_desc = the source's text).
  // Synchronous, so a feed written before the API calls finish already shows what is known.
  function apply(events) {
    const cache = readJson(file, {});
    let n = 0;
    for (const e of events || []) {
      if (!wanted(e)) continue;
      const r = cache[keyOf(e.title, sourceOf(e))];
      if (!r || !r.it || !r.en) continue;
      if (e.src_desc == null) e.src_desc = e.desc || '';
      e.desc = r.it; e.desc_en = r.en; n++;
    }
    return n;
  }

  // Writes the missing rewrites (up to MAX_NEW_PER_RUN), then applies all of them. Never throws: what failed is tried at the next refresh.
  async function rewriteEvents(events) {
    if (!enabled) { const shown = apply(events); return { off: true, shown }; }
    if (!Array.isArray(events) || !events.length) return { written: 0, cached: 0 };
    const cache = readJson(file, {}), todo = new Map();
    let cached = 0, waiting = 0;
    for (const e of events) {
      if (!wanted(e)) continue;
      const k = keyOf(e.title, sourceOf(e));
      if (cache[k]) { cached++; continue; }
      if (todo.has(k)) continue;
      if (todo.size >= MAX_NEW_PER_RUN) { waiting++; continue; }
      todo.set(k, { id: k, title: e.title, kind: e.category || e.kind || 'event', where: String(e.where || '').slice(0, 160), text: sourceOf(e).slice(0, MAX_SRC) });
    }
    let written = 0, empty = 0, error = '';
    const usage = { input: 0, output: 0 }, list = [...todo.values()], paused = list.length && Date.now() - lastFail < RETRY_GAP;
    for (let i = 0; !paused && i < list.length; i += BATCH) {
      try {
        for (const r of await rewriteBatch(list.slice(i, i + BATCH), usage)) {
          if (!r || !todo.has(r.id) || cache[r.id]) continue;
          const en = String(r.en || '').trim().slice(0, 400), it = String(r.it || '').trim().slice(0, 400);
          cache[r.id] = { en, it, at: new Date().toISOString().slice(0, 10) };   // empty = the source said too little: the source line stays
          if (en && it) written++; else empty++;
        }
      } catch (err) { lastFail = Date.now(); error = String(err && err.message || err).slice(0, 300); log.warn('Rewrite failed: ' + error); break; }
    }
    if (written || empty) writeJson(file, cache);
    const shown = apply(events);
    const cost = costOf(usage, MODEL);   // US$, two decimals
    return { written, cached, shown, ...(empty ? { empty } : {}), left: Math.max(0, todo.size - written - empty) + waiting, ...(paused ? { paused: true } : {}), tokens: usage, cost, ...(error ? { error } : {}) };
  }

  // Admin check before changing the model: rewrites up to n listings with another model (and with the current one too where
  // the cache has no rewrite yet),
  // and returns both side by side with the source and simple checks (length, longest run of words copied from the source).
  // Writes nothing to the cache.
  async function trial(events, { model = 'claude-haiku-5-5', n = 20 } = {}) {
    if (!enabled) return { error: 'ANTHROPIC_API_KEY is not set' };
    const cache = readJson(file, {}), all = new Map();
    for (const e of events || []) {
      if (!wanted(e)) continue;
      const k = keyOf(e.title, sourceOf(e)), r = cache[k];
      if (all.has(k) || (r && !(r.en && r.it))) continue;   // empty cached rewrite (source said too little): nothing to compare
      all.set(k, { item: { id: k, title: e.title, kind: e.category || e.kind || 'event', where: String(e.where || '').slice(0, 160), text: sourceOf(e).slice(0, MAX_SRC) }, old: r });
    }
    const cand = [...all.entries()], step = Math.max(1, cand.length / n);   // spread over the whole feed, so one source doesn't fill the sample
    const pick = new Map(Array.from({ length: Math.min(n, cand.length) }, (_, i) => cand[Math.floor(i * step)]));
    const list = [...pick.values()].map((x) => x.item), usage = { input: 0, output: 0 }, out = {};
    for (let i = 0; i < list.length; i += BATCH) for (const r of await rewriteBatch(list.slice(i, i + BATCH), usage, model)) if (r && pick.has(r.id)) out[r.id] = r;
    // Listings with no cached rewrite yet (cache empty, or the API was down): write the current model's version now, to compare with.
    const missing = list.filter((it) => !pick.get(it.id).old), oldUsage = { input: 0, output: 0 };
    for (let i = 0; i < missing.length; i += BATCH) for (const r of await rewriteBatch(missing.slice(i, i + BATCH), oldUsage)) if (r && pick.has(r.id)) pick.get(r.id).old = { en: String(r.en || ''), it: String(r.it || '') };
    const items = list.map((it) => {
      const old = pick.get(it.id).old || { en: '', it: '' }, nw = out[it.id] || { en: '', it: '' };
      const check = (t) => ({ len: t.length, copied: longestCopy(it.text, t) });
      return { title: it.title, source: it.text, old: { en: old.en, it: old.it }, new: { en: nw.en, it: nw.it }, checks: { old: { en: check(old.en), it: check(old.it) }, new: { en: check(nw.en), it: check(nw.it) } } };
    });
    return { model, was: MODEL, n: items.length, tokens: usage, cost: costOf(usage, model), wasTokens: oldUsage, wasCost: costOf(oldUsage, MODEL), items };
  }

  return { enabled, apply, rewriteEvents, trial, file };
}

module.exports = { create, keyOf, restoreSource, longestCopy, SYSTEM };
