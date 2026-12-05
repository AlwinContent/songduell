// Songduell – Server ohne Abhängigkeiten (Node.js >= 18)
// Start: node server.js   →  http://localhost:3000
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const games = new Map(); // code -> game
const MAX_SONGS = 256, MAX_PLAYERS = 300, TTL = 8 * 3600e3;

const rid = (n = 16) => crypto.randomBytes(n).toString('hex');
const cut = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const okUrl = u => (/^https:\/\/[^\s]+$/i.test(u || '') ? u : '');
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function newCode() { const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let c; do { c = ''; for (let i = 0; i < 4; i++) c += L[crypto.randomInt(L.length)]; } while (games.has(c)); return c; }

/* ---------- Turnier ---------- */
function norm(g) {
  for (;;) {
    if (g.i >= g.round.length) {
      if (g.next.length <= 1) { g.champ = g.next[0] ?? g.round[0]; g.phase = 'done'; return; }
      g.round = shuffle(g.next); g.next = []; g.i = 0; g.rn++; continue;
    }
    if (g.round[g.i + 1] === undefined) { g.next.push(g.round[g.i]); g.i += 2; continue; }
    return;
  }
}
const label = g => { const n = g.round.length; return n <= 2 ? 'Finale' : n <= 4 ? 'Halbfinale' : n <= 8 ? 'Viertelfinale' : 'Runde ' + g.rn; };
const snapshot = g => JSON.stringify({ phase: g.phase, round: g.round, next: g.next, i: g.i, rn: g.rn, out: g.out, champ: g.champ });
function newMatch(g) { g.mid++; g.votes = {}; g.lv = [0, 0]; }
function decide(g, side) {
  g.hist.push(snapshot(g)); if (g.hist.length > 300) g.hist.shift();
  const a = g.round[g.i], c = g.round[g.i + 1], w = side === 'b';
  g.next.push(w ? c : a); g.out.push(w ? a : c); g.i += 2; newMatch(g); norm(g); push(g);
}

/* ---------- Zustand an Clients ---------- */
function view(g, who) {
  const song = id => { const s = g.songs.find(x => x.id === id); return s && { id: s.id, t: s.t, u: s.u, by: s.by }; };
  const players = Object.values(g.players).map(p => p.n);
  const v = { code: g.code, theme: g.theme, max: g.max, phase: g.phase, nSongs: g.songs.length, players, online: g.clients.size };
  if (g.phase === 'play') {
    const c = [g.lv[0], g.lv[1]]; for (const s of Object.values(g.votes)) c[s === 'a' ? 0 : 1]++;
    if (g.coin && g.coin.mid === g.mid) v.coin = g.coin.side;
    Object.assign(v, { mid: g.mid, label: label(g), duel: g.i / 2 + 1, duels: Math.floor(g.round.length / 2), a: song(g.round[g.i]), b: song(g.round[g.i + 1]), votes: c });
  }
  if (g.phase === 'done') v.ranking = [g.champ, ...g.out.slice().reverse()].map(song);
  if (who.host) { v.host = true; v.songs = g.songs.map(s => ({ id: s.id, t: s.t, u: s.u, by: s.by })); v.canUndo = g.hist.length > 0; }
  else if (who.pid && g.players[who.pid]) {
    v.me = g.players[who.pid].n;
    v.mine = g.songs.filter(s => s.pid === who.pid).map(s => ({ id: s.id, t: s.t, u: s.u }));
    v.myVote = g.votes[who.pid] || null;
  }
  return v;
}
function push(g) {
  g.touched = Date.now();
  for (const c of g.clients) c.res.write(`data: ${JSON.stringify(view(g, c))}\n\n`);
}

/* ---------- Aktionen ---------- */
class E extends Error {}
const need = (c, msg) => { if (!c) throw new E(msg); };
function game(code) { const g = games.get(String(code || '').toUpperCase()); need(g, 'Spiel nicht gefunden'); return g; }
function host(b) { const g = game(b.code); need(b.hostKey && b.hostKey === g.hostKey, 'Nur der Host darf das'); return g; }
function addSong(g, t, u, by, pid) {
  need(g.phase === 'lobby', 'Das Spiel läuft schon');
  t = cut(t, 100); u = cut(u, 400);
  need(t, 'Bitte einen Titel eingeben');
  need(!u || okUrl(u), 'Der Link muss mit https:// beginnen');
  need(g.songs.length < MAX_SONGS, 'Maximale Anzahl Songs erreicht');
  const key = (u || t).toLowerCase();
  need(!g.songs.some(s => (s.u || s.t).toLowerCase() === key), 'Diesen Song gibt es schon');
  g.songs.push({ id: rid(6), t, u, by: cut(by, 30) || 'Gast', pid });
}

const actions = {
  create(b) {
    if (games.size > 5000) throw new E('Server ausgelastet');
    const g = { code: newCode(), hostKey: rid(), theme: cut(b.theme, 80), max: Math.max(1, Math.min(10, +b.max || 2)),
      phase: 'lobby', songs: [], players: {}, round: [], next: [], i: 0, rn: 1, out: [], champ: null, mid: 0, votes: {}, lv: [0, 0],
      hist: [], clients: new Set(), touched: Date.now() };
    games.set(g.code, g);
    return { code: g.code, hostKey: g.hostKey };
  },
  join(b) {
    const g = game(b.code), n = cut(b.name, 30);
    need(n, 'Bitte gib deinen Namen ein');
    if (b.pid && g.players[b.pid]) { g.players[b.pid].n = n; push(g); return { pid: b.pid }; }
    need(Object.keys(g.players).length < MAX_PLAYERS, 'Das Spiel ist voll');
    const pid = rid(); g.players[pid] = { n }; push(g); return { pid };
  },
  submit(b) {
    const g = game(b.code), p = g.players[b.pid]; need(p, 'Bitte erst beitreten');
    need(g.songs.filter(s => s.pid === b.pid).length < g.max, `Du darfst nur ${g.max} Song(s) einreichen`);
    addSong(g, b.t, b.u, p.n, b.pid); push(g); return {};
  },
  unsubmit(b) {
    const g = game(b.code); need(g.phase === 'lobby', 'Das Spiel läuft schon');
    g.songs = g.songs.filter(s => !(s.id === b.id && s.pid === b.pid)); push(g); return {};
  },
  vote(b) {
    const g = game(b.code); need(g.players[b.pid], 'Bitte erst beitreten');
    need(g.phase === 'play' && +b.mid === g.mid, 'Dieses Duell ist schon vorbei');
    need(b.side === 'a' || b.side === 'b', 'Ungültige Stimme');
    g.votes[b.pid] = b.side; push(g); return {};
  },
  // Host
  add(b) { const g = host(b); addSong(g, b.t, b.u, b.by || 'Host', null); push(g); return {}; },
  remove(b) { const g = host(b); need(g.phase === 'lobby', 'Das Spiel läuft schon'); g.songs = g.songs.filter(s => s.id !== b.id); push(g); return {}; },
  settings(b) { const g = host(b); g.theme = cut(b.theme, 80); g.max = Math.max(1, Math.min(10, +b.max || g.max)); push(g); return {}; },
  start(b) {
    const g = host(b); need(g.phase === 'lobby', 'Das Spiel läuft schon'); need(g.songs.length >= 2, 'Mindestens 2 Songs nötig');
    Object.assign(g, { phase: 'play', round: shuffle(g.songs.map(s => s.id)), next: [], i: 0, rn: 1, out: [], hist: [] });
    newMatch(g); norm(g); push(g); return {};
  },
  win(b) {
    const g = host(b); need(g.phase === 'play' && +b.mid === g.mid, 'Dieses Duell ist schon entschieden');
    decide(g, b.side); return {};
  },
  coin(b) {
    const g = host(b); need(g.phase === 'play' && +b.mid === g.mid, 'Dieses Duell ist schon entschieden');
    need(!g.coin || g.coin.mid !== g.mid, 'Die Münze fliegt schon');
    const side = crypto.randomInt(2) ? 'b' : 'a', mid = g.mid;
    g.coin = { mid, side }; push(g);
    // nach der Animation entscheidet die Münze das Duell
    setTimeout(() => { if (games.get(g.code) === g && g.phase === 'play' && g.mid === mid) decide(g, side); }, 4200);
    return { side };
  },
  plus(b) { const g = host(b); need(g.phase === 'play', 'Kein Duell aktiv'); g.lv[b.side === 'b' ? 1 : 0]++; push(g); return {}; },
  undo(b) { const g = host(b); need(g.hist.length, 'Nichts zum Rückgängigmachen'); Object.assign(g, JSON.parse(g.hist.pop())); newMatch(g); push(g); return {}; },
  mix(b) {
    const g = host(b); need(g.phase === 'play', 'Kein Duell aktiv'); g.hist.push(snapshot(g));
    g.round = g.round.slice(0, g.i).concat(shuffle(g.round.slice(g.i))); newMatch(g); push(g); return {};
  },
  reset(b) { const g = host(b); Object.assign(g, { phase: 'lobby', round: [], next: [], i: 0, out: [], champ: null, hist: [] }); newMatch(g); push(g); return {}; },
  end(b) { const g = host(b); for (const c of g.clients) { c.res.write('event: ended\ndata: {}\n\n'); c.res.end(); } games.delete(g.code); return {}; },
};

/* ---------- HTTP ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const hits = new Map(); // einfache Bremse: max. 30 Aktionen / 10 s pro IP
function limited(ip) { const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 10e3); h.push(now); hits.set(ip, h); return h.length > 30; }

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };

  if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
    const act = actions[url.pathname.slice(5)];
    if (!act || !Object.prototype.hasOwnProperty.call(actions, url.pathname.slice(5))) return send(404, { error: 'Unbekannt' });
    const ip = req.headers['x-forwarded-for']?.split(',')[0] || req.socket.remoteAddress;
    if (limited(ip)) return send(429, { error: 'Zu viele Anfragen – kurz warten' });
    let body = '';
    req.on('data', d => { body += d; if (body.length > 10e3) req.destroy(); });
    req.on('end', () => {
      try { send(200, act(JSON.parse(body || '{}'))); }
      catch (e) { const bad = e instanceof E || e instanceof SyntaxError; send(bad ? 400 : 500, { error: e instanceof E ? e.message : 'Ungültige Anfrage' }); if (!bad) console.error(e); }
    });
    return;
  }

  if (url.pathname === '/events') {
    const g = games.get(String(url.searchParams.get('code') || '').toUpperCase());
    if (!g) return send(404, { error: 'Spiel nicht gefunden' });
    const key = url.searchParams.get('hostKey'), pid = url.searchParams.get('pid');
    const c = { res, host: !!key && key === g.hostKey, pid: g.players[pid] ? pid : null };
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    g.clients.add(c); push(g);
    const ping = setInterval(() => res.write(': ping\n\n'), 20e3);
    req.on('close', () => { clearInterval(ping); g.clients.delete(c); if (games.has(g.code)) push(g); });
    return;
  }

  // statische Dateien
  let p = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB)) return send(403, { error: 'Nein' });
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Nicht gefunden'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// alte Spiele aufräumen
setInterval(() => {
  const now = Date.now();
  for (const [code, g] of games) if (!g.clients.size && now - g.touched > TTL) games.delete(code);
  for (const [ip, h] of hits) if (!h.length || now - h[h.length - 1] > 60e3) hits.delete(ip);
}, 10 * 60e3).unref();

server.listen(PORT, () => console.log(`Songduell läuft auf http://localhost:${PORT}`));
