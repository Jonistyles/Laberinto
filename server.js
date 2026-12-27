// Servidor del Laberinto Carrera: sirve el juego y reparte el estado entre jugadores de cada sala.
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000;
const html = fs.readFileSync(path.join(__dirname, 'index.html'));

const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.end('ok'); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(html);
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const rooms = new Map();
let seq = 0;

function broadcast(room, from, msg) {
  const s = JSON.stringify(msg);
  for (const [k, v] of room) if (k !== from && v.ws.readyState === 1) v.ws.send(s);
}

wss.on('connection', (ws, req) => {
  const u = new URL(req.url, 'http://x');
  const code = (u.searchParams.get('room') || 'sala').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'sala';
  let room = rooms.get(code);
  if (!room) { room = new Map(); rooms.set(code, room); }
  if (room.size >= 8) { ws.send(JSON.stringify({ t: 'full' })); ws.close(); return; }

  const id = String(++seq).padStart(8, '0'); // el de id más bajo (el primero en entrar) es el anfitrión
  const me = { ws, presence: {} };
  room.set(id, me);
  ws.isAlive = true;
  ws.send(JSON.stringify({ t: 'hello', id, peers: [...room].filter(([k]) => k !== id).map(([k, v]) => ({ peer: k, presence: v.presence })) }));
  broadcast(room, id, { t: 'join', peer: id, presence: {} });

  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', d => {
    let m; try { m = JSON.parse(d); } catch { return; }
    if (m.t !== 'p' || !m.patch || typeof m.patch !== 'object' || Array.isArray(m.patch)) return;
    const np = { ...me.presence };
    for (const k in m.patch) { if (m.patch[k] === null) delete np[k]; else np[k] = m.patch[k]; }
    if (JSON.stringify(np).length > 3000) return;
    me.presence = np;
    broadcast(room, id, { t: 'u', peer: id, patch: m.patch });
  });
  ws.on('close', () => {
    room.delete(id);
    if (!room.size) rooms.delete(code); else broadcast(room, id, { t: 'leave', peer: id });
  });
});

setInterval(() => {
  for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
}, 30000);

server.listen(PORT, () => console.log('Laberinto Carrera en el puerto ' + PORT));
