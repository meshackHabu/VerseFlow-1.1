/* LAN web server: phone remote control + transparent overlay page for OBS/vMix browser sources (no NDI SDK needed). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const STATIC = { '/static/stage.js': 'src/renderer/stage.js', '/static/stage.css': 'src/renderer/stage.css', '/static/overlay.js': 'src/remote/overlay.js' };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.m4v': 'video/mp4', '.mov': 'video/quicktime' };

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) return i.address;
  return '127.0.0.1';
}

function start({ port, appRoot, onCommand, allowFile, token }) {
  token = token || crypto.randomBytes(6).toString('hex');
  const clients = new Set();
  let last = { output: null, status: null };
  const send = (res, msg) => res.write('data: ' + JSON.stringify(msg) + '\n\n');

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const ok = u.searchParams.get('t') === token;
    const deny = () => { res.writeHead(403); res.end('Forbidden'); };
    const file = (rel, type) => fs.readFile(path.join(appRoot, rel), (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(b); } });
    if (u.pathname === '/') return ok ? file('src/remote/remote.html', MIME['.html']) : deny();
    if (u.pathname === '/overlay') return ok ? file('src/remote/overlay.html', MIME['.html']) : deny();
    if (STATIC[u.pathname]) return file(STATIC[u.pathname], MIME[path.extname(u.pathname)]);
    if (u.pathname === '/events') {
      if (!ok) return deny();
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      send(res, last); clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    if (u.pathname === '/media') {
      if (!ok) return deny();
      const p = u.searchParams.get('p') || '';
      if (!allowFile(p)) return deny();
      const ext = path.extname(p).toLowerCase();
      fs.stat(p, (e, st) => {
        if (e) { res.writeHead(404); return res.end(); }
        const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
        if (range) {
          const a = +range[1], z = range[2] ? +range[2] : st.size - 1;
          res.writeHead(206, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Range': `bytes ${a}-${z}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': z - a + 1 });
          fs.createReadStream(p, { start: a, end: z }).pipe(res);
        } else { res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Accept-Ranges': 'bytes' }); fs.createReadStream(p).pipe(res); }
      });
      return;
    }
    if (u.pathname === '/cmd' && req.method === 'POST') {
      if (!ok) return deny();
      let body = ''; req.on('data', d => { body += d; if (body.length > 10000) req.destroy(); });
      req.on('end', () => { try { onCommand(JSON.parse(body)); res.writeHead(204); res.end(); } catch (e) { res.writeHead(400); res.end(); } });
      return;
    }
    res.writeHead(404); res.end();
  });
  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => resolve({ url: `http://${lanAddress()}:${port}/?t=${token}`, overlay: `http://${lanAddress()}:${port}/overlay?t=${token}`, localOverlay: `http://127.0.0.1:${port}/overlay?t=${token}`, token }));
  });
  return {
    ready,
    update(patch) { last = Object.assign({}, last, patch); clients.forEach(c => send(c, patch)); },
    stop() { clients.forEach(c => c.end()); server.close(); }
  };
}
module.exports = { start, lanAddress };
