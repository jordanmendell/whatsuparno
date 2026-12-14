// Optional off-site copy of the data files in an S3-compatible bucket (DigitalOcean Spaces).
// No dependencies: requests are signed with AWS Signature V4 using Node's crypto and fetch.
// Enabled only when SPACES_ENDPOINT, SPACES_BUCKET, SPACES_KEY and SPACES_SECRET are all set.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILES = ['florence.json', 'florence-feed.json', 'florence-sources.json', 'florence-events.json', 'florence-overrides.json', 'florence-suggestions.json', 'florence-translations.json', 'florence-sources-seen.json', 'florence-recs.json', 'florence-reminders.json', 'florence-updates.json', 'florence-seen.json'];
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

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
  if (!endpoint || !bucket || !key || !secret) return { enabled: false, restore: async () => {}, queue() {}, queueFile() {}, deleteFile: async () => {}, getFile: async () => null, flush: async () => {}, status: () => ({ enabled: false }) };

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

  const sent = new Map();     // name -> last content known to be in the bucket
  const pending = new Map();  // name -> content waiting to upload
  let timer = null, running = null;
  let restoredAt = '', restoredFiles = 0, lastSaved = '', lastSavedFile = '', lastError = '', lastErrorAt = '';   // for the admin page

  // S3 error replies carry a <Code> such as SignatureDoesNotMatch or NoSuchBucket; show it (never any secret).
  async function reason(r) {
    try { const m = /<Code>([^<]+)<\/Code>/.exec(await r.text()); return m ? ', ' + m[1] : ''; } catch { return ''; }
  }
  const hint = (status) => status === 403 ? 'Check SPACES_KEY, SPACES_SECRET and that the key can access this Space.' : status === 404 ? 'Check SPACES_BUCKET and SPACES_ENDPOINT.' : 'Check the SPACES_* settings.';

  async function restore() {
    fs.mkdirSync(dataDir, { recursive: true });
    for (const name of FILES) {
      let r, lastErr;
      for (let i = 0; i < 4; i++) {
        try { r = await request('GET', name); lastErr = null; if (r.status < 500) break; lastErr = new Error('HTTP ' + r.status); } catch (e) { lastErr = e; }
        await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
      }
      // Never start with empty data if the bucket could not be read: the next save would overwrite the real copy.
      if (lastErr || !r) throw new Error('Could not read ' + name + ' from storage: ' + (lastErr && lastErr.message));
      if (r.status === 404) continue; // first run: nothing stored yet
      if (!r.ok) throw new Error('Storage refused ' + name + ' (HTTP ' + r.status + (await reason(r)) + '). ' + hint(r.status));
      const text = await r.text();
      JSON.parse(text); // refuse a corrupt copy rather than run on it
      fs.writeFileSync(path.join(dataDir, name), text);
      sent.set(name, text);
      restoredFiles++;
    }
    restoredAt = new Date().toISOString();
    log.log('  Storage: restored data from bucket "' + bucket + '"');
  }

  async function upload() {
    const batch = [...pending.entries()]; pending.clear();
    for (const [name, text] of batch) {
      try {
        const bin = typeof text === 'object' && text !== null && Buffer.isBuffer(text.buf);
        const r = await request('PUT', name, bin ? text.buf : text, bin ? text.type : undefined);
        if (!r.ok) throw new Error('HTTP ' + r.status + (await reason(r)));
        if (!bin) sent.set(name, text);
        lastSaved = new Date().toISOString(); lastSavedFile = name;
      } catch (e) {
        lastError = String(e.message || e).slice(0, 200); lastErrorAt = new Date().toISOString();
        log.error('  Storage: upload of ' + name + ' failed (' + e.message + '), will retry');
        if (!pending.has(name)) pending.set(name, text);
      }
    }
    if (pending.size) schedule(10000);
  }
  function schedule(ms) {
    if (timer) return;
    timer = setTimeout(() => { timer = null; running = upload().finally(() => { running = null; }); }, ms);
  }
  function queue(name, text) {
    if (!FILES.includes(name) || sent.get(name) === text) return;
    pending.set(name, text);
    schedule(2000);
  }
  // Uploaded pictures (binary): kept on disk and copied to the bucket; fetched back on demand after a redeploy.
  function queueFile(name, buf, type) {
    if (!/^uploads\/[A-Za-z0-9._-]+$/.test(name)) return;
    pending.set(name, { buf, type: type || 'application/octet-stream' });
    schedule(500);
  }
  async function deleteFile(name) {
    if (!/^uploads\/[A-Za-z0-9._-]+$/.test(name)) return;
    pending.delete(name);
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
  async function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (running) await running;
    if (pending.size) await upload();
  }
  // What the admin page shows: whether the copy is on, when it last restored and saved, and anything waiting or failing (never a key or secret).
  function status() {
    return { enabled: true, bucket, restoredAt, restoredFiles, lastSaved, lastSavedFile, waiting: pending.size, lastError: lastErrorAt > lastSaved ? lastError : '', lastErrorAt: lastErrorAt > lastSaved ? lastErrorAt : '' };
  }
  return { enabled: true, restore, queue, queueFile, deleteFile, getFile, flush, status };
}

module.exports = { create, signV4, FILES };
