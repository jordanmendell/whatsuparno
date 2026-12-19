// Small copies of listing photos for the cards. A card shows its photo at 64px (84px on a listing's own page), but the
// photos come from other sites at full size (Surf Ventura's are ~60 KB, 600px wide). /thumb?u=<photo URL>&s=<px> returns a
// square WebP (JPEG for browsers that don't take WebP) cut to that size, a few KB, from this site, kept in memory.
// Only photos from the hosts below are accepted, so the route can't be used to fetch anything else. If resizing isn't
// possible (the image library is missing, the photo can't be read), it sends the visitor to the original photo instead.
const HOSTS = new Set(['bar.surfventura.club']);
const SIZES = new Set([168]);   // the 84px picture on a listing's page at 2x for phone screens; cards (64px) use the same copy
const MAX_BYTES = 8 * 1024 * 1024;
let sharp = null;
try { sharp = require('sharp'); sharp.cache(false); } catch (e) { console.log('  Thumbnails: off (' + e.message.split('\n')[0] + '); card photos are sent full size'); }

const cache = new Map();   // key → Promise<{ buf, type }>; a few dozen small images at most
const allowed = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && HOSTS.has(x.hostname); } catch { return false; } };

async function make(src, size, webp) {
  const r = await fetch(src, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error('too big');
  const img = sharp(buf, { limitInputPixels: 40e6 }).rotate().resize(size, size, { fit: 'cover' });
  return webp ? { buf: await img.webp({ quality: 80 }).toBuffer(), type: 'image/webp' } : { buf: await img.jpeg({ quality: 78, mozjpeg: true }).toBuffer(), type: 'image/jpeg' };
}

async function handle(req, res, url) {
  const src = url.searchParams.get('u') || '', size = Number(url.searchParams.get('s'));
  if (!allowed(src) || !SIZES.has(size)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
  const away = () => { res.writeHead(302, { Location: src, 'Cache-Control': 'no-store' }); res.end(); };
  if (!sharp) return away();
  const webp = /image\/webp/.test(req.headers.accept || ''), key = size + (webp ? 'w' : 'j') + src;
  let job = cache.get(key);
  if (!job) {
    if (cache.size > 200) cache.clear();
    job = make(src, size, webp); cache.set(key, job);
    job.catch((e) => { cache.delete(key); console.log('Thumbnail ' + src + ': ' + e.message); });
  }
  let out; try { out = await job; } catch { return away(); }
  // The photos keep their address for good (a new photo gets a new name), so browsers may keep the small copy for a month.
  res.writeHead(200, { 'Content-Type': out.type, 'Content-Length': out.buf.length, 'Cache-Control': 'public, max-age=2592000', Vary: 'Accept', 'X-Content-Type-Options': 'nosniff' });
  res.end(req.method === 'HEAD' ? undefined : out.buf);
}

module.exports = { handle };
