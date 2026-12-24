// Optional off-site copy of the data files in an S3-compatible bucket (DigitalOcean Spaces).
// No dependencies: requests are signed with AWS Signature V4 using Node's crypto and fetch.
// Enabled only when SPACES_ENDPOINT, SPACES_BUCKET, SPACES_KEY and SPACES_SECRET are all set.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILES = ['florence.json', 'florence-feed.json', 'florence-sources.json', 'florence-events.json', 'florence-overrides.json', 'florence-suggestions.json', 'florence-translations.json', 'florence-sources-seen.json', 'florence-recs.json', 'florence-reminders.json', 'florence-updates.json', 'florence-seen.json', 'florence-local-tips.json'];
// Each further city (cities.js) has the same files under its own prefix (rome-feed.json, ...); translations are shared.
for (const c of require('./cities').CITIES) if (c.prefix !== 'florence') FILES.push(...FILES.filter((f) => /^florence/.test(f) && f !== 'florence-translations.json' && !f.startsWith('florence-reminders')).map((f) => f.replace(/^florence/, c.prefix)));
FILES.push('rewrites.json');   // the rewrite cache (rewrite.js), shared by every city: without it each redeploy would pay to rewrite every description again
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

// ---------- merging two servers' changes ----------
// During a deploy the old and the new server run side by side for a while (App Platform starts the new one, then stops
// the old one). Both can change the same file: a sign-up on the old one, a digest on the new one. Before each upload the
// bucket copy is read again and, if the other server changed it, the two versions are merged against the last common
// copy (`base`), so neither server's change overwrites the other's. Lists of records (subscribers, reminders,
// suggestions, events) merge by id; lists of plain values (votes) as sets; counters add up; a record removed on one side
// stays removed (an unsubscribe is never undone); for any other clash this server's value wins.
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => a === b || (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b));
const recKey = (v) => (isObj(v) ? (typeof v.id === 'string' && v.id ? 'id:' + v.id : typeof v.uid === 'string' && v.uid ? 'uid:' + v.uid : null) : null);
const prim = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
function merge3(base, local, remote) {
  if (same(local, remote)) return local;
  if (same(local, base)) return remote;
  if (same(remote, base)) return local;
  if (local === undefined || remote === undefined) return undefined;   // removed on one side, changed on the other: removed
  if (isObj(local) && isObj(remote)) {
    const b = isObj(base) ? base : {}, out = {};
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
      const v = merge3(b[k], local[k], remote[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(local) && Array.isArray(remote)) {
    const b = Array.isArray(base) ? base : [];
    const all = [...b, ...local, ...remote];
    if (all.length && all.every((v) => recKey(v))) {
      const map = (arr) => new Map(arr.map((v) => [recKey(v), v]));
      const B = map(b), L = map(local), R = map(remote), out = [];
      for (const k of new Set([...R.keys(), ...L.keys()])) {
        const v = merge3(B.get(k), L.get(k), R.get(k));
        if (v !== undefined) out.push(v);
      }
      return out;
    }
    if (all.every(prim)) {
      const B = new Set(b.map(String)), L = new Set(local.map(String)), R = new Set(remote.map(String)), seen = new Set(), out = [];
      for (const v of [...remote, ...local]) {
        const k = typeof v + ':' + String(v); if (seen.has(k)) continue; seen.add(k);
        const s = String(v), inL = L.has(s), inR = R.has(s);
        if ((inL && inR) || (!B.has(s) && (inL || inR))) out.push(v);   // kept by both, or newly added by one
      }
      return out;
    }
    return local;
  }
  if (typeof local === 'number' && typeof remote === 'number' && typeof base === 'number') return local + remote - base;   // counters
  if (base === undefined && typeof local === 'string' && typeof remote === 'string') return remote;   // both created it (a secret): the one already out there wins
  return local;
}

// Returns the headers to send (including Authorization). `headers` are extra headers to sign.
function signV4({ method, host, pathname, headers = {}, body = '', region, service = 's3', key, secret, amzDate }) {
  const date = amzDate.slice(0, 8);
  const payloadHash = sha256(body);
  const h = { ...headers, host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  const names = Object.keys(h).map((n) => n.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
  const canonicalHeaders = names.map((n) => n + ':' + lower[n] + '\n').join('');
  const signedHeaders = names.join(';');
  const canonicalUri = pathname.split('/').map(enc).join('/');
  const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = date + '/' + region + '/' + service + '/aws4_request';
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac('AWS4' + secret, date), region), service), 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(toSign).digest('hex');
  return { ...lower, authorization: `AWS4-HMAC-SHA256 Credential=${key}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` };
}

function create(env, dataDir, log = console) {
  const clean = (v) => String(v || '').replace(/^[\s"']+|[\s"']+$/g, ''); // pasted values often carry spaces, quotes or a line break
  const endpoint = clean(env.SPACES_ENDPOINT).replace(/\/+$/, '');
  const bucket = clean(env.SPACES_BUCKET), key = clean(env.SPACES_KEY), secret = clean(env.SPACES_SECRET);
  if (!endpoint || !bucket || !key || !secret) {
    const missing = ['SPACES_ENDPOINT', 'SPACES_BUCKET', 'SPACES_KEY', 'SPACES_SECRET'].filter((n) => !clean(env[n]));
    return { enabled: false, missing, restore: async () => {}, queue() {}, queueFile() {}, deleteFile: async () => {}, getFile: async () => null, flush: async () => {}, startPull() {}, pull: async () => {}, onChange() {}, status: () => ({ enabled: false, missing }) };
  }

  const u = new URL(endpoint);
  const region = clean(env.SPACES_REGION) || u.hostname.split('.')[0];
  const prefix = (env.SPACES_PREFIX === undefined ? 'whatsuparno/' : env.SPACES_PREFIX).replace(/^\/+/, '');
  const pathStyle = env.SPACES_PATH_STYLE === '1'; // virtual-hosted (bucket.region.digitaloceanspaces.com) is the default

  async function request(method, name, body, type) {
    const host = pathStyle ? u.host : bucket + '.' + u.host;
    const pathname = (pathStyle ? '/' + bucket : '') + '/' + prefix + name;
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    const headers = signV4({ method, host, pathname, body: body || '', region, key, secret, amzDate, headers: body ? { 'content-type': type || 'application/json' } : {} });
    delete headers.host; // fetch sets it
    return fetch(u.protocol + '//' + host + pathname.split('/').map(enc).join('/'), { method, headers, body: body || undefined, signal: AbortSignal.timeout(20000) });
  }

  const sent = new Map();     // name -> last content known to be in the bucket (the common base for merging)
  const pending = new Set();  // JSON files changed here and waiting to upload (the current file on disk is what gets sent)
  const bins = new Map();     // uploaded pictures waiting to upload
  let timer = null, running = null, pollTimer = null, stopped = false;
  let restoredAt = '', restoredFiles = 0, lastSaved = '', lastSavedFile = '', lastError = '', lastErrorAt = '', lastPull = '', merges = 0, failing = 0;   // for the admin page
  const bootAt = Date.now();
  let onChange = () => {};

  // S3 error replies carry a <Code> such as SignatureDoesNotMatch or NoSuchBucket; show it (never any secret).
  async function reason(r) {
    try { const m = /<Code>([^<]+)<\/Code>/.exec(await r.text()); return m ? ', ' + m[1] : ''; } catch { return ''; }
  }
  const hint = (status) => status === 403 ? 'Check SPACES_KEY, SPACES_SECRET and that the key can access this Space.' : status === 404 ? 'Check SPACES_BUCKET and SPACES_ENDPOINT.' : 'Check the SPACES_* settings.';
  const file = (name) => path.join(dataDir, name);
  const readLocal = (name) => { try { return fs.readFileSync(file(name), 'utf8'); } catch { return null; } };
  function writeLocal(name, text) {   // atomic, like the app's own writes
    const tmp = file(name) + '.merge.tmp';
    fs.writeFileSync(tmp, text); fs.renameSync(tmp, file(name));
  }
  const parse = (t) => { if (t == null) return undefined; try { return JSON.parse(t); } catch { return undefined; } };
  const pretty = (v) => JSON.stringify(v, null, 2);

  // The bucket's copy of one file: its text, or null when there is none yet. Throws when the bucket can't be read.
  async function fetchRemote(name) {
    let r, lastErr;
    for (let i = 0; i < 4; i++) {
      try { r = await request('GET', name); lastErr = null; if (r.status < 500) break; lastErr = new Error('HTTP ' + r.status); } catch (e) { lastErr = e; }
      await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
    }
    if (lastErr || !r) throw new Error('Could not read ' + name + ' from storage: ' + (lastErr && lastErr.message));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('Storage refused ' + name + ' (HTTP ' + r.status + (await reason(r)) + '). ' + hint(r.status));
    const text = await r.text();
    JSON.parse(text); // refuse a corrupt copy rather than run on it
    return text;
  }

  async function restore() {
    fs.mkdirSync(dataDir, { recursive: true });
    for (const name of FILES) {
      // Never start with empty data if the bucket could not be read: the next save would overwrite the real copy.
      const text = await fetchRemote(name);
      if (text == null) continue; // first run: nothing stored yet
      writeLocal(name, text);
      sent.set(name, text);
      restoredFiles++;
    }
    restoredAt = new Date().toISOString();
    log.log('  Storage: restored ' + restoredFiles + ' of ' + FILES.length + ' data files from bucket "' + bucket + '" (prefix "' + prefix + '")');
    if (!restoredFiles) log.warn('  Storage: WARNING the bucket had none of the data files. Fine on the very first start; otherwise check SPACES_BUCKET and SPACES_PREFIX.');
  }

  // Brings in what the other server changed in the bucket, merged with what changed here. Returns the text to upload, or
  // null when the bucket already has this server's copy. Writes the merged result to disk when it differs.
  async function reconcile(name) {
    const remote = await fetchRemote(name);
    const base = sent.has(name) ? sent.get(name) : null;
    const local = readLocal(name);   // read after the await, so nothing the app writes in between is missed
    if (remote !== base && remote != null) {
      const merged = merge3(parse(base), parse(local), parse(remote));
      sent.set(name, remote);
      if (merged === undefined) return null;
      const text = same(merged, parse(remote)) ? remote : pretty(merged);
      if (text !== local) { writeLocal(name, text); merges++; log.log('  Storage: merged a change made by another server into ' + name); onChange(name); }
      return text === remote ? null : text;
    }
    if (local == null) return null;
    return local !== base || remote == null ? local : null;   // changed here, or missing from the bucket: send it
  }

  async function upload() {
    const names = [...pending]; pending.clear();
    for (const name of names) {
      try {
        const text = await reconcile(name);
        if (text != null) {
          const r = await request('PUT', name, text);
          if (!r.ok) throw new Error('HTTP ' + r.status + (await reason(r)) + '. ' + hint(r.status));
          sent.set(name, text);
        }
        lastSaved = new Date().toISOString(); lastSavedFile = name; failing = 0;
      } catch (e) {
        lastError = name + ': ' + String(e.message || e).slice(0, 200); lastErrorAt = new Date().toISOString(); failing++;
        log.error('  Storage: ERROR saving ' + name + ' to Spaces failed (' + e.message + '). It is only on this server until a retry works; retrying in 10s.');
        pending.add(name);
      }
    }
    for (const [name, f] of [...bins]) {
      bins.delete(name);
      try {
        const r = await request('PUT', name, f.buf, f.type);
        if (!r.ok) throw new Error('HTTP ' + r.status + (await reason(r)));
        lastSaved = new Date().toISOString(); lastSavedFile = name;
      } catch (e) {
        lastError = name + ': ' + String(e.message || e).slice(0, 200); lastErrorAt = new Date().toISOString();
        log.error('  Storage: ERROR saving ' + name + ' failed (' + e.message + '), retrying');
        if (!bins.has(name)) bins.set(name, f);
      }
    }
    if (pending.size || bins.size) schedule(10000);
  }
  function schedule(ms) {
    if (timer) return;
    timer = setTimeout(() => { timer = null; run(); }, ms);
  }
  function run() {
    if (running) { running.then(() => schedule(0)); return running; }
    running = upload().finally(() => { running = null; });
    return running;
  }
  // Called after every write of a data file: it goes to the bucket within half a second.
  function queue(name, text) {
    if (!FILES.includes(name) || sent.get(name) === text) return;
    pending.add(name);
    schedule(300);
  }

  // Regularly reads the files people change (sign-ups, reminders, votes, suggestions, admin edits) back from the bucket,
  // so a change the other server made during a deploy reaches this one even if this one changes nothing itself.
  // Every 10 seconds for the first 15 minutes after start (the deploy overlap), then every minute.
  async function pull() {
    for (const name of PULL) {
      if (stopped) return;
      try {
        const remote = await fetchRemote(name);
        if (remote == null || remote === sent.get(name)) continue;
        pending.add(name);   // the upload step merges it in (and sends back the merged copy if this server had changes too)
      } catch (e) { log.warn('  Storage: could not check ' + name + ' in the bucket (' + e.message + ')'); }
    }
    lastPull = new Date().toISOString();
    if (pending.size) await run();
  }
  function startPull() {
    if (pollTimer || stopped) return;
    const next = () => { pollTimer = setTimeout(() => { pull().finally(next); }, Date.now() - bootAt < 15 * 60e3 ? 10e3 : 60e3); if (pollTimer.unref) pollTimer.unref(); };
    next();
  }

  // Uploaded pictures (binary): kept on disk and copied to the bucket; fetched back on demand after a redeploy.
  function queueFile(name, buf, type) {
    if (!/^uploads\/[A-Za-z0-9._-]+$/.test(name)) return;
    bins.set(name, { buf, type: type || 'application/octet-stream' });
    schedule(300);
  }
  async function deleteFile(name) {
    if (!/^uploads\/[A-Za-z0-9._-]+$/.test(name)) return;
    bins.delete(name);
    try { await request('DELETE', name); } catch {}
  }
  async function getFile(name) {
    if (!/^uploads\/[A-Za-z0-9._-]+$/.test(name)) return null;
    try {
      const r = await request('GET', name);
      if (!r.ok) return null;
      return Buffer.from(await r.arrayBuffer());
    } catch { return null; }
  }
  // On shutdown (a redeploy sends SIGTERM): stop checking the bucket and save everything still waiting.
  async function flush() {
    stopped = true;
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    if (timer) { clearTimeout(timer); timer = null; }
    for (let i = 0; i < 3 && (running || pending.size || bins.size); i++) { if (running) await running; if (pending.size || bins.size) await run(); }
    if (pending.size || bins.size) log.error('  Storage: ERROR shutting down with ' + (pending.size + bins.size) + ' file(s) not saved to Spaces: ' + [...pending, ...bins.keys()].join(', '));
    else log.log('  Storage: everything saved to Spaces before shutdown');
  }
  // What the admin page shows: whether the copy is on, when it last restored and saved, and anything waiting or failing (never a key or secret).
  function status() {
    const err = lastErrorAt > lastSaved || failing > 0;
    return { enabled: true, bucket, prefix, restoredAt, restoredFiles, lastSaved, lastSavedFile, lastPull, merges, waiting: pending.size + bins.size, lastError: err ? lastError : '', lastErrorAt: err ? lastErrorAt : '' };
  }
  return { enabled: true, restore, queue, queueFile, deleteFile, getFile, flush, status, startPull, pull, onChange(fn) { onChange = fn; } };
}

// The files people change while the site runs; these are read back from the bucket regularly (see pull).
const PULL = ['florence-updates.json', 'florence-reminders.json', 'florence-recs.json', 'florence-suggestions.json', 'florence-events.json', 'florence-overrides.json', 'florence.json'];
for (const c of require('./cities').CITIES) if (c.prefix !== 'florence') PULL.push(...PULL.filter((f) => /^florence/.test(f) && f !== 'florence-reminders.json').map((f) => f.replace(/^florence/, c.prefix)));

module.exports = { create, signV4, merge3, FILES, PULL };
