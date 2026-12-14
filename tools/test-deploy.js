// Regression test: subscribers must survive deploys.
// Runs the real server against a fake Spaces bucket (an in-process S3 stand-in) and simulates DigitalOcean deploys:
// each new server starts with an EMPTY data folder, and during a deploy the old and the new server run side by side.
//   node tools/test-deploy.js        (needs no network or keys; exits 1 on failure)
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const assert = require('assert');
const { merge3 } = require('../storage');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-deploy-'));

// ---------- merge rules (unit) ----------
{
  const base = { secret: 's', subs: [{ id: 'a', status: 'active' }, { id: 'b', status: 'pending' }], stats: { unsubscribed: 1 } };
  const local = { secret: 's', subs: [{ id: 'a', status: 'active', lastSlot: 'x' }, { id: 'b', status: 'pending' }, { id: 'c', status: 'pending' }], stats: { unsubscribed: 1 } };
  const remote = { secret: 's', subs: [{ id: 'a', status: 'active' }, { id: 'd', status: 'pending' }], stats: { unsubscribed: 2 } };   // b unsubscribed, d signed up
  const m = merge3(base, local, remote);
  assert.deepStrictEqual(m.subs.map((s) => s.id).sort(), ['a', 'c', 'd'], 'both sign-ups kept, the unsubscribe stays');
  assert.strictEqual(m.subs.find((s) => s.id === 'a').lastSlot, 'x');
  assert.strictEqual(m.stats.unsubscribed, 2);
  // removed on one side while edited on the other: stays removed
  const m2 = merge3({ subs: [{ id: 'a', n: 1 }] }, { subs: [] }, { subs: [{ id: 'a', n: 2 }] });
  assert.deepStrictEqual(m2.subs, []);
  // votes (sets of device ids) and counters
  const m3 = merge3({ votes: { x: ['d1'] }, n: 5 }, { votes: { x: ['d1', 'd2'] }, n: 6 }, { votes: { x: [], y: ['d3'] }, n: 7 });
  assert.deepStrictEqual(m3, { votes: { x: ['d2'], y: ['d3'] }, n: 8 });
  // a file both servers created from nothing: the copy already in the bucket keeps its secret
  assert.strictEqual(merge3(undefined, { secret: 'new', subs: [{ id: 'q' }] }, { secret: 'old', subs: [{ id: 'p' }] }).secret, 'old');
  console.log('ok  merge rules');
}

// ---------- fake Spaces ----------
const bucket = new Map();   // key -> Buffer
let puts = 0, failPuts = false;
const s3 = http.createServer((req, res) => {
  const key = decodeURIComponent(req.url.split('?')[0]);
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (req.method === 'GET') { if (!bucket.has(key)) { res.writeHead(404); return res.end('<Error><Code>NoSuchKey</Code></Error>'); } res.writeHead(200); return res.end(bucket.get(key)); }
    if (req.method === 'PUT') { if (failPuts) { res.writeHead(503); return res.end('<Error><Code>SlowDown</Code></Error>'); } puts++; bucket.set(key, Buffer.concat(chunks)); res.writeHead(200); return res.end(); }
    if (req.method === 'DELETE') { bucket.delete(key); res.writeHead(204); return res.end(); }
    res.writeHead(405); res.end();
  });
});
const bucketJson = (name) => { const b = bucket.get('/test-bucket/whatsuparno/' + name); return b ? JSON.parse(b.toString()) : null; };

// ---------- the app ----------
let nextPort = 3900 + Math.floor(Math.random() * 500);
function startServer(label) {
  const dir = path.join(tmp, label), port = nextPort++;   // a fresh, empty data folder: what a new container gets
  const env = { ...process.env, PORT: String(port), DATA_DIR: dir, SPACES_ENDPOINT: 'http://127.0.0.1:' + s3.address().port, SPACES_BUCKET: 'test-bucket', SPACES_KEY: 'k', SPACES_SECRET: 's', SPACES_REGION: 'test', SPACES_PATH_STYLE: '1', RESEND_API_KEY: '', ANTHROPIC_API_KEY: '', ADMIN_PASSWORD: '', FLORENCE_SYNC_HOURS: '500' };
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (b) => { out += b; }); child.stderr.on('data', (b) => { out += b; });
  const ready = new Promise((ok, no) => {
    const t = setInterval(() => { if (/Florence markets and events: http/.test(out)) { clearInterval(t); ok(); } }, 50);
    child.on('exit', (c) => { clearInterval(t); no(new Error(label + ' exited ' + c + ':\n' + out)); });
  });
  const exited = new Promise((ok) => child.on('exit', ok));
  return { label, dir, port, child, ready, exited, log: () => out, file: (n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) };
}
async function req(srv, method, p, body, type) {
  const r = await fetch('http://127.0.0.1:' + srv.port + p, { method, headers: body ? { 'content-type': type || 'application/json' } : {}, body });
  return { status: r.status, text: await r.text() };
}
async function signUp(srv, email) {
  const r = await req(srv, 'POST', '/api/updates', JSON.stringify({ email, cats: ['music'], freq: 'week', elapsed: 5000, lang: 'en' }));
  assert.strictEqual(r.status, 200, 'sign-up ' + email + ': ' + r.text);
}
function tokenFor(srv, email) {
  const d = srv.file('florence-updates.json'), s = d.subs.find((x) => x.email === email);
  return { s, t: crypto.createHmac('sha256', d.secret).update('dk-updates|' + s.id).digest('base64url').slice(0, 32) };
}
async function action(srv, email, act) {
  const { s, t } = tokenFor(srv, email);
  const r = await req(srv, 'POST', '/updates?s=' + encodeURIComponent(s.id) + '&t=' + t, 'action=' + act, 'application/x-www-form-urlencoded');
  assert.strictEqual(r.status, 200);
}
const emails = (d) => (d ? d.subs : []).map((s) => s.email + (s.status === 'active' ? '+' : '')).sort();

(async () => {
  await new Promise((ok) => s3.listen(0, '127.0.0.1', ok));
  let A, B, C, D, E;
  try {
    // 1. Sign up and confirm on the first server: it is in the bucket within a second.
    A = startServer('a'); await A.ready;
    await signUp(A, 'anna@example.com'); await action(A, 'anna@example.com', 'confirm');
    await sleep(1200);
    assert.deepStrictEqual(emails(bucketJson('florence-updates.json')), ['anna@example.com+']);
    console.log('ok  a sign-up and its confirmation reach the bucket within a second');

    // 2. Deploy: B starts (empty disk) while A is still serving. Sign-ups land on both.
    B = startServer('b'); await B.ready;
    assert.deepStrictEqual(emails(B.file('florence-updates.json')), ['anna@example.com+'], 'restored at startup');
    await signUp(A, 'bruno@example.com');      // on the old server, after the new one restored
    await signUp(B, 'carla@example.com');      // on the new server
    await sleep(400);
    await signUp(A, 'dario@example.com');
    A.child.kill('SIGTERM'); await A.exited;   // the platform stops the old server
    assert.match(A.log(), /everything saved to Spaces before shutdown/);
    await sleep(11500);                        // B reads the bucket every 10s during the first 15 minutes
    const want = ['anna@example.com+', 'bruno@example.com', 'carla@example.com', 'dario@example.com'];
    assert.deepStrictEqual(emails(B.file('florence-updates.json')), want, 'the new server has the old one\'s sign-ups');
    assert.deepStrictEqual(emails(bucketJson('florence-updates.json')), want);
    console.log('ok  sign-ups on the old and the new server during a deploy are all kept');

    // 3. Bruno confirms through the new server (his record came from the old one); Anna unsubscribes.
    await action(B, 'bruno@example.com', 'confirm');
    await action(B, 'anna@example.com', 'unsub');
    await sleep(800);

    // 4. Next deploy, this time the old server is killed hard (no SIGTERM flush).
    C = startServer('c'); await C.ready;
    B.child.kill('SIGKILL'); await B.exited;
    const afterC = ['bruno@example.com+', 'carla@example.com', 'dario@example.com'];
    assert.deepStrictEqual(emails(C.file('florence-updates.json')), afterC, 'restored after a hard kill; unsubscribe kept');
    console.log('ok  a hard kill loses nothing saved more than a second earlier; unsubscribes stay');

    // 5. Spaces fails for a while: the error is loud, and the change is saved once it is back.
    failPuts = true;
    await signUp(C, 'elena@example.com');
    await sleep(1000);
    assert.match(C.log(), /Storage: ERROR saving florence-updates\.json/);
    failPuts = false;
    await sleep(10500);
    assert.ok(emails(bucketJson('florence-updates.json')).includes('elena@example.com'), 'saved after the retry');
    console.log('ok  a failed save is logged as an ERROR and retried until it works');

    // 6. One more deploy from scratch.
    D = startServer('d'); await D.ready;
    C.child.kill('SIGTERM'); await C.exited;
    assert.deepStrictEqual(emails(D.file('florence-updates.json')), afterC.concat('elena@example.com').sort());
    D.child.kill('SIGTERM'); await D.exited;

    // 7. With no Spaces settings the server says loudly that a deploy will lose data.
    E = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(nextPort++), DATA_DIR: path.join(tmp, 'e'), SPACES_ENDPOINT: '', SPACES_BUCKET: '', SPACES_KEY: '', SPACES_SECRET: '', FLORENCE_SYNC_HOURS: '500' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let eOut = ''; E.stdout.on('data', (b) => { eOut += b; }); E.stderr.on('data', (b) => { eOut += b; });
    for (let i = 0; i < 100 && !/Spaces backup is OFF/.test(eOut); i++) await sleep(50);
    assert.match(eOut, /WARNING Spaces backup is OFF \(missing SPACES_ENDPOINT, SPACES_BUCKET, SPACES_KEY, SPACES_SECRET\)/);
    E.kill('SIGTERM');
    console.log('ok  backup off is a startup warning');
    console.log('\nAll deploy tests passed.');
  } catch (e) {
    console.error('FAIL', e.message);
    for (const s of [A, B, C, D]) if (s) console.error('--- ' + s.label + ' log ---\n' + s.log().slice(-3000));
    process.exitCode = 1;
  } finally {
    for (const s of [A, B, C, D]) if (s && s.child.exitCode === null) s.child.kill('SIGKILL');
    if (E && E.exitCode === null) E.kill('SIGKILL');
    s3.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }
})();
