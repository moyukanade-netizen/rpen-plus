import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { createLobby } from '../src/server.mjs';
import { DatabaseSync } from 'node:sqlite';

async function setup(t, extra = {}) {
  const mail = []; let clock = Date.now();
  const app = createLobby({ dbPath: ':memory:', env: { NODE_ENV: 'test', COLLAB_PUBLIC_URL: 'wss://collab.example/ws' }, mailer: async m => mail.push(m), now: () => clock, ...extra });
  const address = await app.listen(0); const base = `http://127.0.0.1:${address.port}`;
  t.after(() => app.close());
  async function api(path, token, value, method = value === undefined ? 'GET' : 'POST', headers = {}) {
    const response = await fetch(base + '/api/v1' + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(value === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
    return { status: response.status, ...await response.json() };
  }
  const guest = async nickname => (await api('/auth/guest', null, { nickname })).data;
  const code = () => mail.at(-1).text.match(/\b\d{6}\b/)[0];
  return { app, api, guest, mail, code, base, advance: ms => { clock += ms; } };
}
async function socket(base, token) {
  const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws', { origin: 'rpe://app' }); const messages = [];
  ws.on('message', raw => messages.push(JSON.parse(raw.toString())));
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  await new Promise(resolve => { ws.once('message', resolve); ws.send(JSON.stringify({ type: 'auth', token })); });
  assert.equal(messages[0].type, 'ready'); return { ws, messages };
}
const nextEvent = ws => new Promise(resolve => ws.once('message', raw => resolve(JSON.parse(raw.toString()))));
async function rejectedSocket(base, token) {
  const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws'); ws.on('error', () => {});
  return new Promise(resolve => {
    ws.once('unexpected-response', (_req, response) => { const status = response.statusCode; response.destroy(); ws.terminate(); resolve(status); });
    ws.once('open', () => ws.send(JSON.stringify({ type: 'auth', token })));
    ws.once('close', code => resolve(code));
  });
}

test('two clients: rooms, private membership, history, messages and invitations stay isolated', async t => {
  const { api, guest, base } = await setup(t);
  const a = await guest('Alice'), b = await guest('Bob');
  assert.deepEqual(a.user.guest, true);
  assert.equal((await api('/rooms', a.token)).data.joined[0].id, 'lobby');
  const sa = await socket(base, a.token), sb = await socket(base, b.token);
  t.after(() => { sa.ws.terminate(); sb.ws.terminate(); });
  const room = (await api('/rooms', a.token, { name: 'Private', password: 'secret' })).data;
  assert.equal((await api('/rooms', b.token)).data.public.some(r => r.id === room.id), false);
  assert.equal((await api(`/rooms/${room.id}/messages`, b.token)).status, 403);
  assert.equal((await api(`/rooms/${room.id}/messages`, b.token, { text: 'intrusion' })).status, 403);
  assert.equal((await api(`/rooms/${room.id}/join`, b.token, { password: 'wrong' })).status, 403);
  const event = nextEvent(sa.ws);
  const sent = await api(`/rooms/${room.id}/messages`, a.token, { text: '<script>plain text</script>' });
  assert.equal((await event).message.id, sent.data.id);
  assert.equal(sb.messages.some(m => m.type === 'message'), false);
  assert.equal((await api(`/rooms/${room.id}/join`, b.token, { password: 'secret' })).status, 200);
  assert.equal((await api(`/rooms/${room.id}/messages`, b.token)).data[0].text, '<script>plain text</script>');
  assert.deepEqual((await api(`/rooms/${room.id}/messages?before=${sent.data.id}`, a.token)).data, []);
  assert.equal((await api(`/rooms/${room.id}/invites`, a.token, { server: 'wss://evil.example', room: 'native-room', token: 'private-token' })).status, 400);
  const invitation = await api(`/rooms/${room.id}/invites`, a.token, { server: 'wss://collab.example/ws', room: 'native-room', token: 'private-token' });
  assert.equal(invitation.data.invite.token, 'private-token');
  assert.equal(invitation.data.invite.room, 'native-room');
  assert.equal((await api(`/rooms/${room.id}/leave`, b.token, {})).status, 200);
  assert.equal((await api(`/rooms/${room.id}/messages`, b.token)).status, 403);
  assert.equal((await api('/rooms/lobby/leave', a.token, {})).status, 400);
  assert.equal((await api(`/rooms/${room.id}/messages`, a.token, { text: 'x'.repeat(2001) })).status, 400);
});

test('email verification, attempts, cooldown, password reset replay and token revocation', async t => {
  const { api, mail, code, advance } = await setup(t);
  const registration = { email: 'person@example.com', nickname: 'Person', password: 'old-password-123' };
  const registered = await api('/auth/register', null, registration);
  assert.equal(registered.data.verificationRequired, true); assert.match(registered.data.registrationId, /^[a-f0-9]{64}$/);
  assert.equal(mail[0].text.includes(registered.data.registrationId), false); assert.equal(JSON.stringify(registered).includes(code()), false);
  assert.equal((await api('/auth/register', null, registration)).status, 429);
  assert.equal((await api('/auth/login', null, registration)).error.code, 'VERIFICATION_REQUIRED');
  const verified = await api('/auth/verify', null, { email: registration.email, code: code(), registrationId: registered.data.registrationId });
  assert.ok(verified.data.token); assert.equal(verified.data.user.guest, false);
  assert.equal((await api('/auth/verify', null, { email: registration.email, code: code(), registrationId: registered.data.registrationId })).status, 400);
  const login = await api('/auth/login', null, registration); assert.ok(login.data.token);
  assert.equal((await api('/auth/password/request', null, { email: registration.email })).status, 200);
  const resetCode = code();
  const reset = await api('/auth/password/reset', null, { email: registration.email, code: resetCode, password: 'new-password-123' }); assert.ok(reset.data.token);
  assert.equal((await api('/rooms', verified.data.token)).status, 401);
  assert.equal((await api('/rooms', login.data.token)).status, 401);
  assert.equal((await api('/auth/password/reset', null, { email: registration.email, code: resetCode, password: 'again-password-123' })).status, 400);
  assert.equal((await api('/auth/login', null, registration)).status, 401);
  assert.equal((await api('/auth/logout', reset.data.token, {})).status, 200);
  assert.equal((await api('/rooms', reset.data.token)).status, 401);
  advance(61000);
  assert.equal((await api('/auth/password/request', null, { email: registration.email })).status, 200);
  const valid = code();
  for (let i = 0; i < 5; i++) assert.equal((await api('/auth/password/reset', null, { email: registration.email, code: '000000', password: 'new-password-123' })).status, 400);
  assert.equal((await api('/auth/password/reset', null, { email: registration.email, code: valid, password: 'new-password-123' })).status, 400);
  assert.equal(mail.length, 3);
});

test('SQLite sessions and joined rooms survive restart; guest expires in seven days', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rpen-lobby-')); const dbPath = join(dir, 'lobby.sqlite');
  const first = await setup(t, { dbPath });
  const guest = await first.guest('Durable'); const room = (await first.api('/rooms', guest.token, { name: 'Remembered' })).data;
  await first.app.close();
  const second = await setup(t, { dbPath });
  assert.ok((await second.api('/rooms', guest.token)).data.joined.some(r => r.id === room.id));
  second.advance(7 * 86400000 + 1000); assert.equal((await second.api('/rooms', guest.token)).status, 401);
  t.after(async () => { await second.app.close(); await rm(dir, { recursive: true, force: true }); });
});

test('limits, exact CORS, spoofed forwarding and SMTP configuration fail explicitly', async t => {
  const { api, guest } = await setup(t, { limits: { maxRooms: 2, maxMembers: 1, maxHistory: 2 } });
  const a = await guest('A'), b = await guest('B');
  const room = (await api('/rooms', a.token, { name: 'Only room' })).data;
  assert.equal((await api('/rooms', a.token, { name: 'Overflow' })).error.code, 'ROOM_LIMIT');
  assert.equal((await api(`/rooms/${room.id}/join`, b.token, {})).error.code, 'ROOM_LIMIT');
  for (let i = 0; i < 3; i++) await api(`/rooms/${room.id}/messages`, a.token, { text: String(i) });
  assert.equal((await api(`/rooms/${room.id}/messages`, a.token)).data.length, 2);
  assert.equal((await api('/rooms', a.token, undefined, 'GET', { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await api('/rooms', a.token, undefined, 'GET', { Origin: 'null', 'X-Forwarded-For': '203.0.113.1' })).status, 200);
  const unconfigured = await setup(t, { mailer: undefined, env: { NODE_ENV: 'test' } });
  assert.equal((await unconfigured.api('/auth/register', null, { email: 'a@example.com', nickname: 'A', password: 'long-password' })).error.code, 'SMTP_UNCONFIGURED');
  const limited = await setup(t, { limits: { userLimit: 1 } }); const u = await limited.guest('Rate');
  assert.equal((await limited.api('/rooms', u.token)).status, 200); assert.equal((await limited.api('/rooms', u.token)).status, 429);
});

test('WebSocket rejects query tokens and bad authentication; bodies are bounded', async t => {
  const { base, guest, api } = await setup(t); const u = await guest('Validation');
  const query = new WebSocket(base.replace('http:', 'ws:') + '/ws?token=' + u.token);
  query.on('error', () => {});
  const status = await new Promise(resolve => query.once('unexpected-response', (_req, response) => { resolve(response.statusCode); response.destroy(); query.terminate(); }));
  assert.equal(status, 403);
  const bad = new WebSocket(base.replace('http:', 'ws:') + '/ws');
  await new Promise(resolve => bad.once('open', resolve));
  const close = new Promise(resolve => bad.once('close', resolve)); bad.send(JSON.stringify({ type: 'auth', token: 'invalid' })); assert.equal(await close, 4001);
  assert.equal((await api('/rooms/lobby/messages', u.token, { text: 'x'.repeat(17000) })).status, 413);
  const malformed = await fetch(base + '/api/v1/auth/guest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(malformed.status, 400); assert.equal((await malformed.json()).error.code, 'INVALID_JSON');
});

test('pending registrations bind verification to the initiating client and current credentials', async t => {
  const { api, code, advance, mail } = await setup(t);
  const first = { email: 'pending@example.com', nickname: 'First', password: 'first-password' };
  const original = await api('/auth/register', null, first); const oldCode = code(); advance(61000);
  const replacement = { ...first, nickname: 'Replacement', password: 'replacement-password' };
  const latest = await api('/auth/register', null, replacement); assert.equal(latest.status, 200);
  const newCode = code(), registrationId = latest.data.registrationId;
  assert.notEqual(registrationId, original.data.registrationId);
  assert.equal(mail.some(m => m.text.includes(registrationId)), false);
  // Even the latest emailed code cannot authorize the earlier client's registration.
  assert.equal((await api('/auth/verify', null, { email: first.email, code: newCode, registrationId: original.data.registrationId })).status, 400);
  assert.equal((await api('/auth/verify', null, { email: first.email, code: newCode })).status, 400);
  if (oldCode !== newCode) assert.equal((await api('/auth/verify', null, { email: first.email, code: oldCode, registrationId })).status, 400);
  const verified = await api('/auth/verify', null, { email: first.email, code: newCode, registrationId });
  assert.equal(verified.data.user.nickname, 'Replacement'); assert.equal(verified.data.user.guest, false);
  assert.equal((await api('/auth/login', null, first)).status, 401);
  assert.equal((await api('/auth/login', null, replacement)).status, 200);
});

test('password reset prevents a suspended old-password login from issuing a new session', async t => {
  let entered, release;
  const paused = new Promise(resolve => { entered = resolve; });
  const resume = new Promise(resolve => { release = resolve; });
  let block = true;
  const { api, code } = await setup(t, { beforeLoginIssue: async () => { if (block) { entered(); await resume; } } });
  t.after(() => release());
  const registration = { email: 'race@example.com', nickname: 'Race', password: 'old-password-123' };
  const registered = await api('/auth/register', null, registration);
  const verified = await api('/auth/verify', null, { email: registration.email, code: code(), registrationId: registered.data.registrationId });
  await api('/auth/password/request', null, { email: registration.email });
  const resetCode = code();
  const login = api('/auth/login', null, registration);
  await paused;
  let reset;
  try { reset = await api('/auth/password/reset', null, { email: registration.email, code: resetCode, password: 'new-password-123' }); }
  finally { block = false; release(); }
  assert.equal(reset.status, 200);
  const stale = await login;
  assert.equal(stale.status, 401); assert.equal(stale.error.code, 'INVALID_CREDENTIALS'); assert.equal(stale.data, undefined);
  assert.equal((await api('/rooms', verified.data.token)).status, 401);
  assert.equal((await api('/rooms', reset.data.token)).status, 200);
  assert.equal((await api('/auth/login', null, { ...registration, password: 'new-password-123' })).status, 200);
});

test('pending verification binding survives SQLite restart and email normalization', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rpen-lobby-pending-')); const dbPath = join(dir, 'lobby.sqlite');
  const first = await setup(t, { dbPath });
  const registration = { email: 'Pending@EXAMPLE.com', nickname: 'Durable account', password: 'durable-password' };
  const registered = await first.api('/auth/register', null, registration), code = first.code();
  await first.app.close();
  const second = await setup(t, { dbPath });
  t.after(async () => { await second.app.close(); await rm(dir, { recursive: true, force: true }); });
  const verified = await second.api('/auth/verify', null, { email: 'pending@example.com', code, registrationId: registered.data.registrationId });
  assert.equal(verified.status, 200); assert.equal(verified.data.user.guest, false);
  assert.equal((await second.api('/auth/login', null, registration)).status, 200);
});

test('authentication test hooks cannot be enabled in production', () => {
  assert.throws(() => createLobby({ env: { NODE_ENV: 'production' }, beforeLoginIssue() {} }), /requires NODE_ENV=test/);
});

test('collaboration tickets require bridge secret, expire, are single use and have no internal CORS', async t => {
  const { api, guest, base, advance } = await setup(t, { env: { NODE_ENV: 'test', LOBBY_BRIDGE_SECRET: 'test-only-bridge-secret' } });
  const u = await guest('Ticket');
  assert.equal((await api('/health')).status, 200);
  assert.equal((await api('/collaboration/ticket', null, {})).status, 401);
  const issued = await api('/collaboration/ticket', u.token, {});
  assert.equal(issued.data.expiresAt > Date.now(), true);
  assert.deepEqual(Object.keys(issued.data).sort(), ['creationKey', 'expiresAt']);
  async function consume(ticket, secret = 'test-only-bridge-secret', method = 'POST') {
    const r = await fetch(base + '/internal/collaboration/consume', { method, headers: { 'Content-Type': 'application/json', 'x-lobby-bridge-secret': secret, Origin: 'rpe://app' }, ...(method === 'POST' ? { body: JSON.stringify({ ticket }) } : {}) });
    assert.equal(r.headers.get('access-control-allow-origin'), null); return { status: r.status, ...await r.json() };
  }
  assert.equal((await consume(issued.data.creationKey, 'wrong')).status, 403);
  assert.equal((await consume(issued.data.creationKey, undefined, 'OPTIONS')).status, 403);
  assert.deepEqual((await consume(issued.data.creationKey)).data, { user: u.user });
  assert.equal((await consume(issued.data.creationKey)).status, 403);
  const expiring = await api('/collaboration/ticket', u.token, {}); advance(60000);
  assert.equal((await consume(expiring.data.creationKey)).status, 403);
  for (let i = 0; i < 10; i++) assert.equal((await api('/collaboration/ticket', u.token, {})).status, 200);
  assert.equal((await api('/collaboration/ticket', u.token, {})).status, 429);
});

test('tickets revalidate logout, password reset, ban and session expiry without exposing session hashes', async t => {
  const env = { NODE_ENV: 'test', LOBBY_BRIDGE_SECRET: 'bridge', ADMIN_EMAILS: 'admin@example.com' };
  const { api, guest, code, base, advance } = await setup(t, { env });
  async function account(email) {
    const registered = await api('/auth/register', null, { email, nickname: email, password: 'long-password-123' });
    return (await api('/auth/verify', null, { email, code: code(), registrationId: registered.data.registrationId })).data;
  }
  const admin = await account('admin@example.com'), user = await account('user@example.com');
  const ticket = async token => (await api('/collaboration/ticket', token, {})).data.creationKey;
  async function consume(key) {
    const response = await fetch(base + '/internal/collaboration/consume', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-lobby-bridge-secret': 'bridge' }, body: JSON.stringify({ ticket: key }) });
    return { status: response.status, ...await response.json() };
  }
  const valid = await consume(await ticket(user.token));
  assert.deepEqual(valid.data, { user: user.user }); assert.equal(JSON.stringify(valid).includes('sessionHash'), false);
  const loggedOut = await guest('Logout'), logoutTicket = await ticket(loggedOut.token);
  await api('/auth/logout', loggedOut.token, {}); assert.equal((await consume(logoutTicket)).status, 403);
  const resetTicket = await ticket(user.token);
  await api('/auth/password/request', null, { email: 'user@example.com' });
  const reset = (await api('/auth/password/reset', null, { email: 'user@example.com', code: code(), password: 'replacement-password' })).data;
  assert.equal((await consume(resetTicket)).status, 403);
  const bannedTicket = await ticket(reset.token);
  await api('/admin/ban', admin.token, { userId: user.user.id });
  await api('/admin/unban', admin.token, { userId: user.user.id });
  assert.equal((await consume(bannedTicket)).status, 403);
  const expiring = await guest('Expiry'); advance(7 * 86400000 - 30000);
  const expiryTicket = await ticket(expiring.token); advance(30000);
  assert.equal((await consume(expiryTicket)).status, 403);
});

test('cleanup recovers pending-user and abandoned guest quotas while retaining accounts and message authors', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'rpen-cleanup-')), dbPath = join(dir, 'lobby.sqlite');
  const apps = []; let db;
  t.after(async () => { for (const app of apps) await app.close(); db?.close(); await rm(dir, { recursive: true, force: true }); });
  let clock = Date.now(); const extra = { dbPath, now: () => clock, limits: { maxUsers: 3, maxRooms: 2 } };
  const first = await setup(t, extra); apps.push(first.app);
  const credentials = { email: 'kept@example.com', nickname: 'Kept', password: 'long-password-123' };
  const registered = await first.api('/auth/register', null, credentials);
  const account = (await first.api('/auth/verify', null, { email: credentials.email, code: first.code(), registrationId: registered.data.registrationId })).data;
  await first.api('/auth/register', null, { ...credentials, email: 'pending@example.com' });
  const guest = await first.guest('Abandoned');
  assert.equal((await first.api('/auth/guest', null, { nickname: 'At quota' })).error.code, 'USER_LIMIT');
  const room = (await first.api('/rooms', guest.token, { name: 'Abandoned room' })).data;
  await first.api(`/rooms/${room.id}/messages`, guest.token, { text: 'room history' });
  await first.api('/rooms/lobby/messages', guest.token, { text: 'retained author' });
  await first.app.close(); clock += 86400000 + 1;
  const second = await setup(t, extra); apps.push(second.app);
  db = new DatabaseSync(dbPath);
  assert.equal(db.prepare('SELECT 1 FROM users WHERE email=?').get('pending@example.com'), undefined);
  assert.ok(db.prepare('SELECT 1 FROM users WHERE id=?').get(account.user.id));
  assert.ok(db.prepare('SELECT 1 FROM rooms WHERE id=?').get(room.id));
  assert.equal((await second.api('/auth/guest', null, { nickname: 'Pending quota recovered' })).status, 200);
  assert.equal((await second.api('/auth/guest', null, { nickname: 'At quota again' })).error.code, 'USER_LIMIT');
  await second.app.close(); clock += 13 * 86400000;
  const third = await setup(t, extra); apps.push(third.app);
  assert.equal(db.prepare('SELECT 1 FROM rooms WHERE id=?').get(room.id), undefined);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members WHERE userId=?').get(guest.user.id).n, 0);
  assert.ok(db.prepare('SELECT 1 FROM users WHERE id=?').get(guest.user.id));
  assert.equal((await third.api('/rooms', account.token, { name: 'Recovered quota' })).status, 200);
  await third.app.close(); clock += 17 * 86400000;
  const fourth = await setup(t, extra); apps.push(fourth.app);
  assert.equal(db.prepare('SELECT 1 FROM users WHERE id=?').get(guest.user.id), undefined);
  assert.ok(db.prepare('SELECT 1 FROM users WHERE id=?').get(account.user.id));
  assert.equal((await fourth.api('/auth/guest', null, { nickname: 'Recovered user quota' })).status, 200);
});

test('redeeming invitations enforces current membership and exact expiry', async t => {
  const { api, guest, advance } = await setup(t); const a = await guest('Host'), b = await guest('Joiner');
  const room = (await api('/rooms', a.token, { name: 'Invites' })).data;
  const invite = (await api(`/rooms/${room.id}/invites`, a.token, { server: 'wss://collab.example/ws', room: 'native', token: 'native-token' })).data.invite;
  assert.equal((await api('/collaboration/redeem', b.token, { inviteId: invite.id })).status, 403);
  await api(`/rooms/${room.id}/join`, b.token, {});
  assert.deepEqual((await api('/collaboration/redeem', b.token, { inviteId: invite.id })).data, { server: invite.server, room: invite.room, token: invite.token, expiresAt: invite.expiresAt });
  await api(`/rooms/${room.id}/leave`, b.token, {});
  assert.equal((await api('/collaboration/redeem', b.token, { inviteId: invite.id })).status, 403);
  advance(600000);
  assert.equal((await api('/collaboration/redeem', a.token, { inviteId: invite.id })).status, 410);
  assert.equal((await api('/collaboration/redeem', a.token, { inviteId: 'missing' })).status, 404);
});

test('WebSocket total, IP and user quotas reject excess connections', async t => {
  for (const limits of [{ maxConnections: 1 }, { maxConnectionsPerIP: 1 }, { maxConnectionsPerUser: 1 }]) {
    const { base, guest } = await setup(t, { limits }); const u = await guest('Socket');
    const first = await socket(base, u.token); t.after(() => first.ws.terminate());
    assert.equal(await rejectedSocket(base, u.token), limits.maxConnectionsPerUser ? 4001 : 403);
  }
});

test('account quota bounds guest creation and trusted forwarding accepts one normalized address', async t => {
  const { api } = await setup(t, { limits: { maxUsers: 1 }, env: { NODE_ENV: 'test', TRUSTED_PROXIES: '::ffff:127.0.0.1' } });
  assert.equal((await api('/auth/guest', null, { nickname: 'A' }, 'POST', { 'X-Forwarded-For': '::ffff:203.0.113.1' })).status, 200);
  assert.equal((await api('/auth/guest', null, { nickname: 'B' })).error.code, 'USER_LIMIT');
  assert.equal((await api('/health', null, undefined, 'GET', { 'X-Forwarded-For': '203.0.113.1, 127.0.0.1' })).status, 400);
});

test('expired invitations disappear from history; account sessions expire after thirty days', async t => {
  const { api, guest, code, advance } = await setup(t);
  const u = await guest('Invite');
  await api('/rooms/lobby/invites', u.token, { server: 'wss://collab.example/ws', room: 'r', token: 'sensitive' });
  advance(600001); assert.equal((await api('/rooms/lobby/messages', u.token)).data[0].invite, undefined);
  const reg = { email: 'account@example.com', nickname: 'Account', password: 'account-password' };
  const registered = await api('/auth/register', null, reg); const account = (await api('/auth/verify', null, { email: reg.email, code: code(), registrationId: registered.data.registrationId })).data;
  advance(29 * 86400000); assert.equal((await api('/rooms', account.token)).status, 200);
  advance(2 * 86400000); assert.equal((await api('/rooms', account.token)).status, 401);
});
