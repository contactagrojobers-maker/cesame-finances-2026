/* Serveur de test local : sert le site et exécute les vraies fonctions /api avec un faux Supabase. */
const Module = require('module');
const path = require('path');
const original = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === '@supabase/supabase-js') return path.join(__dirname, 'mock', 'supabase.js');
  if (request === 'ws') return path.join(__dirname, 'mock', 'ws.js');
  return original.call(this, request, ...rest);
};
process.env.SUPABASE_URL = 'test'; process.env.SUPABASE_ANON_KEY = 'test'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
const http = require('http'), fs = require('fs'), url = require('url');
const root = path.join(__dirname, '..', '..');
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.jpg': 'image/jpeg' };
http.createServer((req, res) => {
  const u = url.parse(req.url, true); let body = '';
  req.on('data', c => body += c);
  req.on('end', async () => {
    if (u.pathname === '/__sessions') { const t = global.__db ? global.__db.tables : {}; res.end(JSON.stringify({ sessions: t.class_sessions, attendance: t.attendance })); return; }
    if (u.pathname === '/__ws') { const t = global.__db ? global.__db.tables : {}; res.end(JSON.stringify({ tasks: t.tasks, issues: t.issues })); return; }
    if (u.pathname === '/__logs') { res.end(JSON.stringify(global.__db ? global.__db.tables.client_logs : [])); return; }
    if (u.pathname === '/__db') { res.end(JSON.stringify(global.__db ? global.__db.tables.app_state[0] : null)); return; }
    /* Mêmes redirections que sur Vercel (vercel.json). */
    const rewrites = (JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).rewrites || []);
    const rw = rewrites.find(r => r.source === u.pathname);
    if (rw) { const d = url.parse(rw.destination, true); u.pathname = d.pathname; u.query = { ...u.query, ...d.query }; }
    if (u.pathname.startsWith('/api/')) {
      const file = path.join(root, u.pathname + '.js');
      if (!fs.existsSync(file)) { res.statusCode = 404; return res.end('{}'); }
      req.body = body ? JSON.parse(body) : {}; req.query = u.query;
      res.status = c => { res.statusCode = c; return res; };
      res.json = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
      return require(file)(req, res);
    }
    const p = path.join(root, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
    if (!p.startsWith(root)) { res.statusCode = 403; return res.end(); }
    fs.readFile(p, (e, d) => { if (e) { res.statusCode = 404; return res.end(); } res.setHeader('Content-Type', types[path.extname(p)] || 'application/octet-stream'); res.end(d); });
  });
}).listen(Number(process.env.PORT || 8123));
