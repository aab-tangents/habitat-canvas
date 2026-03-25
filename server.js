const dns = require('dns'); dns.setDefaultResultOrder('ipv4first');
const express = require('express');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = process.env.PORT || 8823;
const APP_ID = 'habitat-canvas';
const startTime = Date.now();
const BRIDGE_KEY = 'habitat-bridge-2026';

// ── Database ────────────────────────────────────────────────────
const dbPath = path.join(__dirname, 'habitat.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS canvases (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    snapshot TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS bridge_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    canvas_id TEXT,
    zone TEXT,
    payload TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    applied INTEGER DEFAULT 0
  );
`);

// Ensure default canvas exists
const defaultCanvas = db.prepare('SELECT id FROM canvases WHERE id = ?').get('default');
if (!defaultCanvas) {
  db.prepare('INSERT INTO canvases (id, name, snapshot) VALUES (?, ?, ?)').run('default', 'Main Canvas', '{}');
}

// ── Middleware ───────────────────────────────────────────────────
app.use(express.json({ limit: '50mb' }));

process.on('uncaughtException', (err) => { console.error('[FATAL]', err); });
process.on('unhandledRejection', (err) => { console.error('[UNHANDLED]', err); });

// ── Users ───────────────────────────────────────────────────────
const USERS = {
  ali: { password: 'canvas2026', name: 'Ali' },
  walid: { password: 'walid2026', name: 'Walid' },
};

app.post('/api/auth', (req, res) => {
  const { username, password } = req.body;
  const user = USERS[username];
  if (user && user.password === password) {
    res.json({ ok: true, username, name: user.name });
  } else {
    res.status(401).json({ ok: false, error: 'Invalid credentials' });
  }
});

// ── Health ──────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', app: APP_ID, port: PORT, uptime: Math.floor((Date.now() - startTime) / 1000), ts: new Date().toISOString() });
});
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: APP_ID, port: PORT, uptime: Math.floor((Date.now() - startTime) / 1000), ts: new Date().toISOString() });
});

// ── Shared nav ──────────────────────────────────────────────────
app.get('/nav', (_req, res) => {
  try {
    const appsPath = path.join(__dirname, '..', 'portal', 'apps.json');
    const apps = JSON.parse(fs.readFileSync(appsPath, 'utf8'));
    res.json(apps.map(a => ({ id: a.id, name: a.name, icon: a.icon || a.emoji, port: a.port, active: a.id === APP_ID })));
  } catch { res.json([]); }
});

// ── Canvas CRUD ─────────────────────────────────────────────────
app.get('/api/canvases', (_req, res) => {
  const rows = db.prepare('SELECT id, name, created_at, updated_at FROM canvases ORDER BY updated_at DESC').all();
  res.json(rows);
});

app.post('/api/canvases', (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  const id = uuidv4();
  db.prepare('INSERT INTO canvases (id, name, snapshot) VALUES (?, ?, ?)').run(id, name, '{}');
  res.json({ id, name });
});

app.put('/api/canvases/:id', (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  db.prepare('UPDATE canvases SET name = ?, updated_at = ? WHERE id = ?').run(name, new Date().toISOString(), req.params.id);
  res.json({ ok: true });
});

app.delete('/api/canvases/:id', (req, res) => {
  if (req.params.id === 'default') return res.status(400).json({ error: 'Cannot delete default canvas' });
  db.prepare('DELETE FROM canvases WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/canvases/:id/snapshot', (req, res) => {
  const row = db.prepare('SELECT snapshot FROM canvases WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Canvas not found' });
  res.json(JSON.parse(row.snapshot || '{}'));
});

app.put('/api/canvases/:id/snapshot', (req, res) => {
  const { snapshot } = req.body;
  if (!snapshot) return res.status(400).json({ error: 'snapshot required' });
  const json = typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot);
  db.prepare('UPDATE canvases SET snapshot = ?, updated_at = ? WHERE id = ?').run(json, new Date().toISOString(), req.params.id);
  res.json({ ok: true });
});

// ── Bridge API (agent → canvas) ─────────────────────────────────
function bridgeAuth(req, res, next) {
  if (req.headers['x-api-key'] !== BRIDGE_KEY) return res.status(401).json({ error: 'Invalid API key' });
  next();
}

// Zone coordinate map
const ZONES = {
  inbox:     { x: 0, y: -800, w: 4000, h: 600 },
  pipeline:  { x: 0, y: 0, w: 1000, h: 1400 },
  portfolio: { x: 1000, y: 0, w: 1000, h: 1400 },
  technical: { x: 2000, y: 0, w: 1000, h: 1400 },
  personal:  { x: 3000, y: 0, w: 1000, h: 1400 },
  archive:   { x: 0, y: 1400, w: 4000, h: 600 },
};

app.post('/bridge/note', bridgeAuth, (req, res) => {
  const { canvas_id = 'default', zone = 'inbox', content, title, color, type = 'note' } = req.body;
  if (!content) return res.status(400).json({ error: 'content required' });

  const payload = JSON.stringify({ zone, content, title, color, type });
  db.prepare('INSERT INTO bridge_queue (canvas_id, zone, payload) VALUES (?, ?, ?)').run(canvas_id, zone, payload);

  res.json({ ok: true, message: 'Note queued for canvas' });
});

app.get('/bridge/shapes', bridgeAuth, (req, res) => {
  const { canvas_id } = req.query;
  let rows;
  if (canvas_id) {
    rows = db.prepare('SELECT * FROM bridge_queue WHERE canvas_id = ? ORDER BY created_at DESC').all(canvas_id);
  } else {
    rows = db.prepare('SELECT * FROM bridge_queue ORDER BY created_at DESC LIMIT 100').all();
  }
  res.json(rows.map(r => ({ ...r, payload: JSON.parse(r.payload) })));
});

app.delete('/bridge/shape/:id', bridgeAuth, (req, res) => {
  db.prepare('DELETE FROM bridge_queue WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── Bridge queue polling (frontend fetches pending notes) ───────
app.get('/api/bridge/pending/:canvas_id', (req, res) => {
  const rows = db.prepare('SELECT * FROM bridge_queue WHERE canvas_id = ? AND applied = 0 ORDER BY created_at ASC').all(req.params.canvas_id);
  res.json(rows.map(r => ({ ...r, payload: JSON.parse(r.payload) })));
});

app.post('/api/bridge/ack', (req, res) => {
  const { ids } = req.body;
  if (!ids || !ids.length) return res.status(400).json({ error: 'ids required' });
  const stmt = db.prepare('UPDATE bridge_queue SET applied = 1 WHERE id = ?');
  ids.forEach(id => stmt.run(id));
  res.json({ ok: true });
});

// ── Agent context API ───────────────────────────────────────────
app.get('/api/agent/context', (_req, res) => {
  const canvases = db.prepare('SELECT id, name, created_at, updated_at FROM canvases ORDER BY updated_at DESC').all();
  const recentNotes = db.prepare('SELECT * FROM bridge_queue ORDER BY created_at DESC LIMIT 20').all()
    .map(r => ({ ...r, payload: JSON.parse(r.payload) }));
  res.json({ canvases, recent_notes: recentNotes, summary: `${canvases.length} canvases, ${recentNotes.length} recent notes` });
});

// ── Static files (built frontend) ──────────────────────────────
app.use(express.static(path.join(__dirname, 'frontend', 'dist')));

// SPA fallback
app.get('*', (_req, res) => {
  const indexPath = path.join(__dirname, 'frontend', 'dist', 'index.html');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.status(200).send('<h1>Habitat Canvas</h1><p>Frontend not built yet. Run: cd frontend && npm run build</p>');
  }
});

// ── Start ───────────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Habitat Canvas running at http://localhost:${PORT}`);
});
