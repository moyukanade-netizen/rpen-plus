import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomInt, randomUUID, createHash, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import nodemailer from 'nodemailer';
import {verificationMail,verificationSender} from './verification-mail.mjs';
import { isIP } from 'node:net';
import { createCollaborationTickets } from './collaboration-tickets.mjs';

const rawScrypt = promisify(scryptCb), DAY = 86400000;
let activeScrypt = 0;
async function scrypt(...args) {
  if (activeScrypt >= 4) fail(503, 'AUTH_BUSY', 'Password service is busy; retry later');
  activeScrypt++;
  try { return await rawScrypt(...args); } finally { activeScrypt--; }
}
function normalizeIP(value) {
  if (typeof value !== 'string') return null;
  const ip = value.trim().replace(/^::ffff:/i, '');
  return isIP(ip) ? ip : null;
}
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (status, code, message) => { throw Object.assign(new Error(message), { status, code }); };
const publicUser = u => ({ id: u.id, nickname: u.nickname, guest: !!u.guest });
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
async function passwordHash(password) { const salt = randomBytes(16).toString('hex'); return salt + ':' + (await scrypt(password, salt, 64)).toString('hex'); }
async function passwordMatches(password, stored) { if (!stored) return false; const [salt, digest] = stored.split(':'); return equal((await scrypt(password, salt, 64)).toString('hex'), digest); }
function string(value, name, max, min = 1) { if (typeof value !== 'string' || value.trim().length < min || value.length > max) fail(400, 'INVALID_INPUT', `Invalid ${name}`); return value.trim(); }
function password(value) { if (typeof value !== 'string' || value.length < 10 || value.length > 128) fail(400, 'INVALID_INPUT', 'Password must contain 10–128 characters'); return value; }
function email(value) { const e = string(value, 'email', 254).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(400, 'INVALID_INPUT', 'Invalid email'); return e; }
function loopback(ip) { return ip === '::1' || ip === '127.0.0.1' || ip === '::ffff:127.0.0.1'; }

export function createLobby(options = {}) {
  const env = options.env || process.env;
  if ((options.mailer || options.beforeLoginIssue) && env.NODE_ENV !== 'test') throw new Error('Authentication test injection requires NODE_ENV=test');
  const now = options.now || Date.now;
  const config = { maxRooms: 1000, maxMembers: 200, maxJoined: 30, maxHistory: 1000, maxUsers: 10000, maxConnections: 100, maxConnectionsPerIP: 3, maxConnectionsPerUser: 3, historyDays: 30, ipLimit: 180, userLimit: 120, authGlobalLimit: 100, bodyTimeout: 10000, ...options.limits };
  const tickets = createCollaborationTickets({ secret: env.LOBBY_BRIDGE_SECRET, now });
  const dbPath = options.dbPath || env.DATABASE_PATH || './data/lobby.sqlite';
  if (dbPath !== ':memory:') mkdirSync(dirname(resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,nickname TEXT NOT NULL,guest INTEGER NOT NULL,email TEXT UNIQUE,password TEXT,verified INTEGER NOT NULL DEFAULT 0,createdAt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expiresAt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS codes(email TEXT NOT NULL,purpose TEXT NOT NULL,hash TEXT NOT NULL,expiresAt INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,sentAt INTEGER NOT NULL,PRIMARY KEY(email,purpose));
    CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,name TEXT NOT NULL,ownerId TEXT REFERENCES users(id),password TEXT,createdAt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS members(roomId TEXT REFERENCES rooms(id) ON DELETE CASCADE,userId TEXT REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(roomId,userId));
    CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,roomId TEXT REFERENCES rooms(id) ON DELETE CASCADE,userId TEXT REFERENCES users(id),text TEXT NOT NULL,createdAt INTEGER NOT NULL,invite TEXT);
    CREATE INDEX IF NOT EXISTS message_room ON messages(roomId,id);
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expiresAt);
    INSERT OR IGNORE INTO rooms VALUES('lobby','大厅',NULL,NULL,0);`);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  if (!all('PRAGMA table_info(users)').some(column => column.name === 'banned')) db.exec('ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0');
  db.exec('CREATE TABLE IF NOT EXISTS room_mutes(roomId TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expiresAt INTEGER NOT NULL,PRIMARY KEY(roomId,userId))');
  const adminEmails = new Set((env.ADMIN_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean));
  const isAdmin = u => !!u.verified && !u.guest && typeof u.email === 'string' && adminEmails.has(u.email.toLowerCase());
  const authUser = u => ({ ...publicUser(u), admin: isAdmin(u) });
  function requireAdmin(u) { if (!isAdmin(u)) fail(403, 'FORBIDDEN', 'Administrator required'); }
  function canModerate(room, u) { if (room.ownerId !== u.id && !isAdmin(u)) fail(403, 'FORBIDDEN', 'Room owner or administrator required'); }
  function canSpeak(roomId, u) { if (get('SELECT 1 FROM room_mutes WHERE roomId=? AND userId=? AND expiresAt>?', roomId, u.id, now())) fail(403, 'ROOM_MUTED', 'You are muted in this room'); }
  const origins = new Set(['rpe://app', 'null', ...(env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)]);
  if (env.PUBLIC_URL) origins.add(new URL(env.PUBLIC_URL).origin);
  const trusted = new Set((env.TRUSTED_PROXIES || '').split(',').map(normalizeIP).filter(Boolean));
  const buckets = new Map(), clients = new Set();
  let mailer = options.mailer;
  if (!mailer && env.SMTP_HOST && env.SMTP_FROM) {
    const secure = env.SMTP_SECURE === 'true' || Number(env.SMTP_PORT || 587) === 465;
    const transport = nodemailer.createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), secure, requireTLS: !secure, tls: { rejectUnauthorized: true }, ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } } : {}) });
    mailer = message => transport.sendMail({ from: verificationSender(env), ...message });
  }
  function rate(key, limit, window = 60000) {
    const time = now(); let bucket = buckets.get(key);
    if (!bucket || bucket.until <= time) { if (buckets.size >= 10000) { for (const [k, v] of buckets) if (v.until <= time) buckets.delete(k); if (buckets.size >= 10000) fail(429, 'RATE_LIMIT', 'Too many requests'); } bucket = { count: 0, until: time + window }; buckets.set(key, bucket); }
    if (++bucket.count > limit) fail(429, 'RATE_LIMIT', 'Too many requests');
  }
  function checkRequest(req) {
    const ip = normalizeIP(req.socket.remoteAddress);
    if (!loopback(ip) && !trusted.has(ip)) fail(403, 'LOOPBACK_REQUIRED', 'Use the configured reverse proxy');
    if (req.headers.origin && !origins.has(req.headers.origin)) fail(403, 'ORIGIN_DENIED', 'Origin is not allowed');
    // The proxy must overwrite X-Forwarded-For with its single direct client address.
    const forwarded = req.headers['x-forwarded-for'];
    const clientIP = trusted.has(ip) && forwarded !== undefined ? normalizeIP(forwarded) : ip;
    if (!clientIP) fail(400, 'INVALID_PROXY_ADDRESS', 'Invalid forwarded client address');
    rate('ip:' + clientIP, config.ipLimit);
    return clientIP;
  }
  function authenticate(token) {
    if (typeof token !== 'string' || token.length !== 64) fail(401, 'UNAUTHORIZED', 'Authentication required');
    return authenticateSession(hash(token));
  }
  function authenticateSession(sessionHash) {
    if (typeof sessionHash !== 'string') fail(401, 'UNAUTHORIZED', 'Authentication required');
    const u = get('SELECT u.*,s.hash AS sessionHash FROM sessions s JOIN users u ON u.id=s.userId WHERE s.hash=? AND s.expiresAt>?', sessionHash, now());
    if (!u || u.banned || (!u.guest && !u.verified)) fail(401, 'UNAUTHORIZED', 'Authentication required'); return u;
  }
  function issue(u) { if (get('SELECT banned FROM users WHERE id=?', u.id)?.banned) fail(403, 'ACCOUNT_BANNED', 'Account is banned'); const token = randomBytes(32).toString('hex'); run('INSERT INTO sessions VALUES(?,?,?)', hash(token), u.id, now() + (u.guest ? 7 : 30) * DAY); run('INSERT OR IGNORE INTO members VALUES(?,?)', 'lobby', u.id); return { token, user: authUser(u) }; }
  function member(roomId, u) { if (!get('SELECT 1 FROM members WHERE roomId=? AND userId=?', roomId, u.id)) fail(403, 'NOT_MEMBER', 'Room membership required'); }
  const roomSummary = id => get('SELECT r.id,r.name,r.ownerId,(SELECT COUNT(*) FROM members m WHERE m.roomId=r.id) AS memberCount FROM rooms r WHERE r.id=?', id);
  function rooms(u) { return { joined: all('SELECT r.id,r.name,r.ownerId,(SELECT COUNT(*) FROM members m WHERE m.roomId=r.id) AS memberCount FROM rooms r JOIN members m ON m.roomId=r.id WHERE m.userId=? ORDER BY r.createdAt,r.id', u.id), public: all('SELECT r.id,r.name,r.ownerId,(SELECT COUNT(*) FROM members m WHERE m.roomId=r.id) AS memberCount FROM rooms r WHERE r.password IS NULL ORDER BY r.createdAt,r.id LIMIT 1000') }; }
  function send(ws, data) { if (ws.readyState === WebSocket.OPEN) { if (ws.bufferedAmount > 65536) ws.terminate(); else ws.send(JSON.stringify(data)); } }
  function broadcastRooms() { for (const c of clients) { try { authenticate(c.token); send(c.ws, { type: 'rooms' }); } catch { c.ws.close(4001, 'Session expired'); } } }
  function messageRow(m) { const u = get('SELECT * FROM users WHERE id=?', m.userId); const result = { id: String(m.id), roomId: m.roomId, user: publicUser(u), text: m.text, createdAt: m.createdAt }; if (m.invite) { const invite = JSON.parse(m.invite); if (invite.expiresAt > now()) result.invite = invite; } return result; }
  function addMessage(roomId, u, text, invite) {
    const result = run('INSERT INTO messages(roomId,userId,text,createdAt,invite) VALUES(?,?,?,?,?)', roomId, u.id, text, now(), invite ? JSON.stringify(invite) : null);
    const message = messageRow(get('SELECT * FROM messages WHERE id=?', result.lastInsertRowid));
    run('DELETE FROM messages WHERE roomId=? AND id NOT IN (SELECT id FROM messages WHERE roomId=? ORDER BY id DESC LIMIT ?)', roomId, roomId, config.maxHistory);
    for (const c of clients) { try { const user = authenticate(c.token); if (get('SELECT 1 FROM members WHERE roomId=? AND userId=?', roomId, user.id)) send(c.ws, { type: 'message', message }); } catch { c.ws.close(4001, 'Session expired'); } }
    return message;
  }
  async function sendCode(address, purpose, binding = '') {
    if (!mailer) fail(503, 'SMTP_UNCONFIGURED', 'Email delivery is not configured');
    const old = get('SELECT * FROM codes WHERE email=? AND purpose=?', address, purpose);
    if (old && now() - old.sentAt < 60000) fail(429, 'CODE_COOLDOWN', 'Please wait before requesting another code');
    const code = String(randomInt(100000, 1000000));
    run('INSERT OR REPLACE INTO codes VALUES(?,?,?,?,0,?)', address, purpose, hash(address + ':' + purpose + ':' + binding + ':' + code), now() + 10 * 60000, now());
    try { await mailer({ to: address, ...verificationMail(code,purpose) }); } catch { run('DELETE FROM codes WHERE email=? AND purpose=? AND hash=?', address, purpose, hash(address + ':' + purpose + ':' + binding + ':' + code)); fail(503, 'SMTP_UNAVAILABLE', 'Email delivery failed'); }
  }
  function consumeCode(address, purpose, code, binding = '') {
    const row = get('SELECT * FROM codes WHERE email=? AND purpose=?', address, purpose);
    if (!row || row.expiresAt <= now() || row.attempts >= 5) fail(400, 'INVALID_CODE', 'Invalid or expired code');
    run('UPDATE codes SET attempts=attempts+1 WHERE email=? AND purpose=?', address, purpose);
    if (typeof code !== 'string' || !equal(row.hash, hash(address + ':' + purpose + ':' + binding + ':' + code))) fail(400, 'INVALID_CODE', 'Invalid or expired code');
    run('DELETE FROM codes WHERE email=? AND purpose=?', address, purpose);
  }
  async function body(req) {
    if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) fail(415, 'CONTENT_TYPE', 'Use application/json');
    let size = 0, chunks = [];
    const timer = setTimeout(() => req.destroy(), config.bodyTimeout); timer.unref();
    try {
      for await (const chunk of req) { size += chunk.length; if (size > 16384) fail(413, 'BODY_TOO_LARGE', 'Request body is too large'); chunks.push(chunk); }
      try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!value || Array.isArray(value) || typeof value !== 'object') throw Error(); return value; } catch { fail(400, 'INVALID_JSON', 'Invalid JSON body'); }
    } finally { clearTimeout(timer); }
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    const respond = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)); };
    try {
      const url = new URL(req.url, 'http://localhost'); const path = url.pathname;
      if (path.startsWith('/internal/')) {
        if (path !== '/internal/collaboration/consume' || req.method !== 'POST' || !loopback(req.socket.remoteAddress) || !env.LOBBY_BRIDGE_SECRET || !equal(req.headers['x-lobby-bridge-secret'], env.LOBBY_BRIDGE_SECRET)) fail(403, 'FORBIDDEN', 'Forbidden');
        const b = await body(req), entry = tickets.consume(b.ticket, req.headers['x-lobby-bridge-secret']);
        if (!entry) fail(403, 'FORBIDDEN', 'Forbidden');
        let current;
        try { current = authenticateSession(entry.sessionHash); } catch { fail(403, 'FORBIDDEN', 'Forbidden'); }
        if (current.id !== entry.user.id) fail(403, 'FORBIDDEN', 'Forbidden');
        respond(200, { ok: true, data: { user: authUser(current) } }); return;
      }
      const ip = checkRequest(req);
      if (req.headers.origin) { res.setHeader('Access-Control-Allow-Origin', req.headers.origin); res.setHeader('Vary', 'Origin'); }
      if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS'); res.writeHead(204); res.end(); return; }
      if (req.method === 'GET' && (path === '/health' || path === '/api/v1/health')) { respond(200, { ok: true, data: { status: 'ok' } }); return; }
      let data;
      if (req.method === 'POST' && path.startsWith('/api/v1/auth/')) {
        rate('auth:' + ip, 20); rate('auth:global', config.authGlobalLimit); const b = await body(req); const action = path.slice('/api/v1/auth/'.length);
        if (action === 'guest') { const nickname = string(b.nickname, 'nickname', 40); if (get('SELECT COUNT(*) AS n FROM users').n >= config.maxUsers) fail(409, 'USER_LIMIT', 'Account quota reached'); const u = { id: randomUUID(), nickname, guest: 1 }; run('INSERT INTO users(id,nickname,guest,createdAt) VALUES(?,?,1,?)', u.id, nickname, now()); data = issue(u); }
        else if (action === 'register') {
          const address = email(b.email), p = password(b.password), nickname = string(b.nickname, 'nickname', 40);
          if (!mailer) fail(503, 'SMTP_UNCONFIGURED', 'Email delivery is not configured');
          const exists = get('SELECT * FROM users WHERE email=?', address);
          if (exists?.verified) fail(409, 'EMAIL_EXISTS', 'Account already exists');
          const priorCode = get('SELECT sentAt FROM codes WHERE email=? AND purpose=?', address, 'verify');
          if (priorCode && now() - priorCode.sentAt < 60000) fail(429, 'CODE_COOLDOWN', 'Please wait before requesting another code');
          const digest = await passwordHash(p);
          const current = get('SELECT * FROM users WHERE email=?', address);
          if (current?.verified) fail(409, 'EMAIL_EXISTS', 'Account already exists');
          const concurrentCode = get('SELECT sentAt FROM codes WHERE email=? AND purpose=?', address, 'verify');
          if (concurrentCode && now() - concurrentCode.sentAt < 60000) fail(429, 'CODE_COOLDOWN', 'Please wait before requesting another code');
          if (current) run('UPDATE users SET password=?,nickname=? WHERE id=?', digest, nickname, current.id);
          else { if (get('SELECT COUNT(*) AS n FROM users').n >= config.maxUsers) fail(409, 'USER_LIMIT', 'Account quota reached'); run('INSERT INTO users(id,nickname,guest,email,password,verified,createdAt) VALUES(?,?,0,?,?,0,?)', randomUUID(), nickname, address, digest, now()); }
          const registrationId = randomBytes(32).toString('hex');
          await sendCode(address, 'verify', registrationId + ':' + digest); data = { verificationRequired: true, registrationId };
        } else if (action === 'verify') {
          const address = email(b.email), u = get('SELECT * FROM users WHERE email=?', address);
          if (!u || u.verified || typeof b.registrationId !== 'string' || !/^[a-f0-9]{64}$/.test(b.registrationId)) fail(400, 'INVALID_CODE', 'Invalid or expired code');
          consumeCode(address, 'verify', b.code, b.registrationId + ':' + u.password);
          run('UPDATE users SET verified=1 WHERE id=?', u.id); data = issue({ ...u, verified: 1 });
        } else if (action === 'login') {
          const address = email(b.email), p = password(b.password), u = get('SELECT * FROM users WHERE email=?', address);
          if (!u || !await passwordMatches(p, u.password)) fail(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
          if (options.beforeLoginIssue) await options.beforeLoginIssue();
          const current = get('SELECT * FROM users WHERE id=?', u.id);
          if (!current || !equal(current.password, u.password)) fail(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
          if (!current.verified) fail(403, 'VERIFICATION_REQUIRED', 'Verify your email first'); data = issue(current);
        } else if (action === 'password/request') {
          const address = email(b.email); if (!mailer) fail(503, 'SMTP_UNCONFIGURED', 'Email delivery is not configured');
          const u = get('SELECT * FROM users WHERE email=? AND verified=1', address); if (u) await sendCode(address, 'reset'); data = { sent: true };
        } else if (action === 'password/reset') {
          const address = email(b.email), p = password(b.password); const u = get('SELECT * FROM users WHERE email=? AND verified=1', address);
          if (!u) fail(400, 'INVALID_CODE', 'Invalid or expired code'); const digest = await passwordHash(p); consumeCode(address, 'reset', b.code);
          run('UPDATE users SET password=? WHERE id=?', digest, u.id); run('DELETE FROM sessions WHERE userId=?', u.id); for (const c of clients) if (c.userId === u.id) c.ws.close(4001, 'Session revoked'); data = issue(u);
        } else if (action === 'logout') {
          const u = authenticate(req.headers.authorization?.replace(/^Bearer /, '')); run('DELETE FROM sessions WHERE hash=?', u.sessionHash); for (const c of clients) if (hash(c.token) === u.sessionHash) c.ws.close(4001, 'Session revoked'); data = { loggedOut: true };
        } else fail(404, 'NOT_FOUND', 'Endpoint not found');
      } else {
        const u = authenticate(req.headers.authorization?.replace(/^Bearer /, '')); rate('user:' + u.id, config.userLimit);
        if ((path === '/api/v1/admin/ban' || path === '/api/v1/admin/unban') && req.method === 'POST') {
          requireAdmin(u);
          const b = await body(req), userId = string(b.userId, 'user id', 128);
          requireAdmin(authenticate(req.headers.authorization?.replace(/^Bearer /, '')));
          if (!get('SELECT 1 FROM users WHERE id=?', userId)) fail(404, 'NOT_FOUND', 'User not found');
          const banning = path.endsWith('/ban');
          if (banning && userId === u.id) fail(400, 'SELF_BAN', 'You cannot ban yourself');
          if (b.reason !== undefined) string(b.reason, 'reason', 500, 0);
          run('UPDATE users SET banned=? WHERE id=?', banning ? 1 : 0, userId);
          if (banning) { run('DELETE FROM sessions WHERE userId=?', userId); for (const c of clients) if (c.userId === userId) c.ws.close(4001, 'Account banned'); }
          data = { userId, banned: banning }; broadcastRooms();
        } else if (path === '/api/v1/collaboration/ticket' && req.method === 'POST') {
          rate('ticket:' + u.id, 10); await body(req);
          if (!env.LOBBY_BRIDGE_SECRET) fail(503, 'COLLAB_UNCONFIGURED', 'Collaboration bridge is not configured');
          const current = authenticate(req.headers.authorization?.replace(/^Bearer /, ''));
          data = tickets.issue(authUser(current), { sessionHash: current.sessionHash });
        } else if (path === '/api/v1/collaboration/redeem' && req.method === 'POST') {
          const b = await body(req), inviteId = string(b.inviteId, 'invitation id', 128);
          const row = get('SELECT * FROM messages WHERE json_extract(invite,\'$.id\')=? AND createdAt>?', inviteId, now() - config.historyDays * DAY);
          if (!row) fail(404, 'INVITE_NOT_FOUND', 'Invitation not found');
          member(row.roomId, u);
          const invite = JSON.parse(row.invite);
          if (invite.expiresAt <= now()) fail(410, 'INVITE_EXPIRED', 'Invitation expired');
          data = { server: invite.server, room: invite.room, token: invite.token, expiresAt: invite.expiresAt };
        } else if (path === '/api/v1/rooms' && req.method === 'GET') data = rooms(u);
        else if (path === '/api/v1/rooms' && req.method === 'POST') {
          const b = await body(req), name = string(b.name, 'room name', 80);
          if (get('SELECT COUNT(*) AS n FROM rooms').n >= config.maxRooms || get('SELECT COUNT(*) AS n FROM members WHERE userId=?', u.id).n >= config.maxJoined) fail(409, 'ROOM_LIMIT', 'Room quota reached');
          const secret = b.password === undefined || b.password === '' ? null : await passwordHash(string(b.password, 'room password', 128));
          if (get('SELECT COUNT(*) AS n FROM rooms').n >= config.maxRooms || get('SELECT COUNT(*) AS n FROM members WHERE userId=?', u.id).n >= config.maxJoined) fail(409, 'ROOM_LIMIT', 'Room quota reached');
          const id = randomUUID(); run('INSERT INTO rooms VALUES(?,?,?,?,?)', id, name, u.id, secret, now()); run('INSERT INTO members VALUES(?,?)', id, u.id); data = roomSummary(id); broadcastRooms();
        } else {
          const match = /^\/api\/v1\/rooms\/([a-zA-Z0-9-]+)\/(join|leave|messages|invites|kick|mute)$/.exec(path);
          if (!match) fail(404, 'NOT_FOUND', 'Endpoint not found'); const [, id, action] = match; const room = get('SELECT * FROM rooms WHERE id=?', id); if (!room) fail(404, 'NOT_FOUND', 'Room not found');
          if ((action === 'kick' || action === 'mute') && req.method === 'POST') {
            canModerate(room, u);
            const b = await body(req), userId = string(b.userId, 'user id', 128);
            const current = authenticate(req.headers.authorization?.replace(/^Bearer /, ''));
            const currentRoom = get('SELECT * FROM rooms WHERE id=?', id);
            if (!currentRoom) fail(404, 'NOT_FOUND', 'Room not found');
            canModerate(currentRoom, current);
            if (action === 'kick' && id === 'lobby') fail(400, 'PERMANENT_ROOM', 'The lobby is permanent; use account moderation');
            if (userId === currentRoom.ownerId || userId === current.id) fail(400, 'INVALID_TARGET', 'Cannot moderate yourself or the room owner');
            if (!get('SELECT 1 FROM members WHERE roomId=? AND userId=?', id, userId)) fail(404, 'NOT_FOUND', 'Room member not found');
            if (action === 'kick') {
              run('DELETE FROM members WHERE roomId=? AND userId=?', id, userId);
              data = { userId, kicked: true }; broadcastRooms();
            } else {
              if (!Number.isInteger(b.minutes) || b.minutes < 0 || b.minutes > 1440) fail(400, 'INVALID_INPUT', 'Mute minutes must be an integer from 0 to 1440');
              const expiresAt = b.minutes ? now() + b.minutes * 60000 : 0;
              if (b.minutes) run('INSERT OR REPLACE INTO room_mutes VALUES(?,?,?)', id, userId, expiresAt);
              else run('DELETE FROM room_mutes WHERE roomId=? AND userId=?', id, userId);
              data = { userId, expiresAt };
            }
          } else if (action === 'join' && req.method === 'POST') {
            const b = await body(req);
            if (!get('SELECT 1 FROM members WHERE roomId=? AND userId=?', id, u.id)) {
              if (room.password && (typeof b.password !== 'string' || b.password.length > 128 || !await passwordMatches(b.password, room.password))) fail(403, 'ROOM_PASSWORD', 'Invalid room password');
              if (get('SELECT COUNT(*) AS n FROM members WHERE roomId=?', id).n >= config.maxMembers || get('SELECT COUNT(*) AS n FROM members WHERE userId=?', u.id).n >= config.maxJoined) fail(409, 'ROOM_LIMIT', 'Room quota reached');
              run('INSERT OR IGNORE INTO members VALUES(?,?)', id, u.id);
            } data = roomSummary(id); broadcastRooms();
          } else {
            member(id, u);
            if (action === 'leave' && req.method === 'POST') {
              await body(req); if (id === 'lobby') fail(400, 'PERMANENT_ROOM', 'The lobby is permanent'); run('DELETE FROM members WHERE roomId=? AND userId=?', id, u.id);
              if (room.ownerId === u.id) { const next = get('SELECT userId FROM members WHERE roomId=? ORDER BY userId LIMIT 1', id); if (next) run('UPDATE rooms SET ownerId=? WHERE id=?', next.userId, id); else run('DELETE FROM rooms WHERE id=?', id); }
              data = { left: true }; broadcastRooms();
            } else if (action === 'messages' && req.method === 'GET') {
              const before = url.searchParams.get('before'); if (before !== null && !/^[1-9]\d{0,15}$/.test(before)) fail(400, 'INVALID_INPUT', 'Invalid message cursor');
              data = all('SELECT * FROM messages WHERE roomId=? AND id<? AND createdAt>? ORDER BY id DESC LIMIT 50', id, before ? Number(before) : Number.MAX_SAFE_INTEGER, now() - config.historyDays * DAY).reverse().map(messageRow);
            } else if (action === 'messages' && req.method === 'POST') { const b = await body(req); canSpeak(id, u); data = addMessage(id, u, string(b.text, 'message', 2000)); }
            else if (action === 'invites' && req.method === 'POST') {
              const b = await body(req); canSpeak(id, u); let configured;
              try { configured = new URL(env.COLLAB_PUBLIC_URL); } catch { fail(503, 'COLLAB_UNCONFIGURED', 'Collaboration server is not configured'); }
              if (!(configured.protocol === 'wss:' || env.NODE_ENV === 'test' && configured.protocol === 'ws:' && ['127.0.0.1','localhost'].includes(configured.hostname)) || configured.username || configured.password || configured.search || configured.hash) fail(503, 'COLLAB_UNCONFIGURED', 'Collaboration server requires a public WSS URL');
              if (b.server !== env.COLLAB_PUBLIC_URL) fail(400, 'INVALID_SERVER', 'Invitation server is not allowed');
              const invite = { id: randomUUID(), server: b.server, room: string(b.room, 'collaboration room', 128), token: string(b.token, 'invitation token', 2048), expiresAt: now() + 10 * 60000 }; data = addMessage(id, u, 'Collaboration invitation', invite);
            } else fail(404, 'NOT_FOUND', 'Endpoint not found');
          }
        }
      }
      respond(200, { ok: true, data });
    } catch (e) { respond(e.status || 500, { ok: false, error: { code: e.code && e.status ? e.code : 'INTERNAL_ERROR', message: e.status ? e.message : 'Internal server error' } }); }
  });
  server.requestTimeout = 15000; server.headersTimeout = 10000;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16384 });
  server.on('upgrade', (req, socket, head) => { try { req.clientIP = checkRequest(req); const url = new URL(req.url, 'http://localhost'); if (url.pathname !== '/ws' || url.search) fail(400, 'BAD_WS', 'Invalid WebSocket URL'); if (wss.clients.size >= config.maxConnections || [...wss.clients].filter(ws => ws.peerIP === req.clientIP).length >= config.maxConnectionsPerIP) fail(429, 'WS_LIMIT', 'Connection limit reached'); wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req)); } catch { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); } });
  wss.on('connection', (ws, req) => {
    ws.peerIP = req.clientIP;
    let client, alive = true; const timeout = setTimeout(() => ws.close(4001, 'Authentication timeout'), 5000); timeout.unref();
    ws.on('pong', () => { alive = true; });
    const heartbeat = setInterval(() => { if (!alive) return ws.terminate(); alive = false; if (client) { try { authenticate(client.token); } catch { return ws.close(4001, 'Session expired'); } } ws.ping(); }, 30000); heartbeat.unref();
    ws.on('message', (raw, binary) => { try { rate('ws:' + req.clientIP, config.ipLimit); if (binary) fail(400, 'INVALID_WS', 'JSON required'); const value = JSON.parse(raw.toString()); if (client || value.type !== 'auth') fail(400, 'INVALID_WS', 'Authenticate once before receiving events'); const u = authenticate(value.token); rate('user:' + u.id, config.userLimit); if ([...clients].filter(c => c.userId === u.id).length >= config.maxConnectionsPerUser) fail(429, 'WS_LIMIT', 'Connection limit reached'); client = { ws, token: value.token, userId: u.id }; clients.add(client); clearTimeout(timeout); send(ws, { type: 'ready' }); } catch { ws.close(4001, 'Invalid authentication or request'); } });
    ws.on('error', () => {}); ws.on('close', () => { clearTimeout(timeout); clearInterval(heartbeat); if (client) clients.delete(client); });
  });
  function cleanup() {
    const time = now();
    run('DELETE FROM room_mutes WHERE expiresAt<=?', time);
    run('DELETE FROM messages WHERE createdAt<=?', time - config.historyDays * DAY);
    // Keep expired sessions through the grace period so their expiry records the last activity.
    const expiredGuests = all('SELECT id FROM users WHERE guest=1 AND createdAt<=? AND NOT EXISTS(SELECT 1 FROM sessions WHERE userId=users.id AND expiresAt>?)', time - 7 * DAY, time - 7 * DAY);
    for (const { id } of expiredGuests) {
      run('DELETE FROM rooms WHERE ownerId=?', id);
      run('DELETE FROM members WHERE userId=?', id);
      run('DELETE FROM room_mutes WHERE userId=?', id);
      run('DELETE FROM users WHERE id=? AND NOT EXISTS(SELECT 1 FROM messages WHERE userId=?)', id, id);
    }
    run('DELETE FROM sessions WHERE expiresAt<=? AND userId IN (SELECT id FROM users WHERE guest=0)', time);
    run('DELETE FROM codes WHERE expiresAt<=?', time);
    const pending = all('SELECT id,email FROM users WHERE guest=0 AND verified=0 AND createdAt<=? AND NOT EXISTS(SELECT 1 FROM codes WHERE email=users.email AND expiresAt>? AND attempts<5)', time - DAY, time);
    for (const u of pending) { run('DELETE FROM codes WHERE email=?', u.email); run('DELETE FROM users WHERE id=?', u.id); }
  }
  const cleanupTimer = setInterval(cleanup, 60000); cleanupTimer.unref(); cleanup();
  let closed = false;
  return { server, async listen(port = Number(env.PORT || 4191), host = env.HOST || '127.0.0.1') { await new Promise((yes, no) => { server.once('error', no); server.listen(port, host, yes); }); return server.address(); }, async close() { if (closed) return; closed = true; clearInterval(cleanupTimer); tickets.close(); buckets.clear(); for (const ws of wss.clients) ws.terminate(); await new Promise(r => wss.close(r)); if (server.listening) await new Promise(r => server.close(r)); db.close(); } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const app = createLobby(); app.listen().then(address => console.log(`RPEN lobby listening on ${address.address}:${address.port}`)).catch(() => { console.error('Lobby startup failed. Check configuration and database access.'); process.exitCode = 1; });
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => app.close().then(() => process.exit(0)));
}
