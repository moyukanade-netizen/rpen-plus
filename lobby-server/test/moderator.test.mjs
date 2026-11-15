import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createLobby } from '../src/server.mjs';
import http from 'node:http';

async function setup(t, extra = {}) {
  let clock = Date.now(); const mail = [];
  const app = createLobby({ dbPath: ':memory:', env: { NODE_ENV: 'test', ADMIN_EMAILS: ' Admin@Example.com ,other@example.com', COLLAB_PUBLIC_URL: 'wss://collab.example/ws' }, mailer: async m => mail.push(m), now: () => clock, limits: { ipLimit: 1000, userLimit: 1000 }, ...extra });
  const address = await app.listen(0), base = `http://127.0.0.1:${address.port}`;
  t.after(() => app.close());
  async function api(path, token, value) {
    const response = await fetch(base + '/api/v1' + path, { method: value === undefined ? 'GET' : 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(value === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
    return { status: response.status, ...await response.json() };
  }
  const guest = async nickname => (await api('/auth/guest', null, { nickname, admin: true, verified: true, email: 'admin@example.com' })).data;
  async function account(address = 'admin@example.com') {
    const credentials = { email: address, password: 'secure-password-123', nickname: address };
    const registered = await api('/auth/register', null, credentials);
    assert.equal(registered.status, 200);
    const verified = await api('/auth/verify', null, { email: address, registrationId: registered.data.registrationId, code: mail.at(-1).text.match(/\b\d{6}\b/)[0] });
    assert.equal(verified.status, 200);
    return { ...verified.data, credentials };
  }
  async function socket(token) {
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws'), events = [];
    t.after(() => ws.terminate());
    ws.on('message', raw => events.push(JSON.parse(raw.toString())));
    await once(ws, 'open'); const ready = once(ws, 'message'); ws.send(JSON.stringify({ type: 'auth', token })); await ready;
    assert.equal(events[0].type, 'ready'); return { ws, events };
  }
  return { app, api, guest, account, socket, base, advance: ms => { clock += ms; } };
}

test('only verified configured email grants admin; ban revokes tokens and sockets; unban requires fresh login', async t => {
  const { api, guest, account, socket } = await setup(t);
  const attacker = await guest('Spoofed admin'), admin = await account(), target = await account('member@example.com');
  assert.equal(attacker.user.admin, false); assert.equal(admin.user.admin, true); assert.equal(target.user.admin, false);
  assert.equal((await api('/admin/ban', attacker.token, { userId: target.user.id, admin: true })).status, 403);
  assert.equal((await api('/admin/unban', target.token, { userId: attacker.user.id })).status, 403);
  assert.equal((await api('/admin/ban', admin.token, { userId: admin.user.id })).error.code, 'SELF_BAN');
  assert.equal((await api('/admin/ban', admin.token, { userId: target.user.id, reason: 'x'.repeat(501) })).status, 400);
  const connection = await socket(target.token), closed = once(connection.ws, 'close');
  assert.equal((await api('/admin/ban', admin.token, { userId: target.user.id, reason: 'abuse' })).status, 200);
  assert.equal((await closed)[0], 4001);
  assert.equal((await api('/rooms', target.token)).status, 401);
  assert.equal((await api('/auth/login', null, target.credentials)).error.code, 'ACCOUNT_BANNED');
  assert.equal((await api('/rooms', attacker.token)).status, 200);
  assert.equal((await api('/admin/unban', admin.token, { userId: target.user.id })).status, 200);
  assert.equal((await api('/rooms', target.token)).status, 401);
  assert.equal((await api('/auth/login', null, target.credentials)).status, 200);
});

test('owner kick removes only room membership and stops history and message delivery', async t => {
  const { api, guest, account, socket } = await setup(t);
  const owner = await guest('Owner'), target = await guest('Target'), outsider = await guest('Outsider'), admin = await account();
  const room = (await api('/rooms', owner.token, { name: 'Moderated' })).data;
  const other = (await api('/rooms', target.token, { name: 'Other room' })).data;
  assert.equal((await api(`/rooms/${room.id}/join`, target.token, {})).status, 200);
  assert.equal((await api(`/rooms/${room.id}/kick`, outsider.token, { userId: target.user.id })).status, 403);
  assert.equal((await api(`/rooms/${room.id}/kick`, owner.token, { userId: owner.user.id })).status, 400);
  assert.equal((await api(`/rooms/${room.id}/kick`, admin.token, { userId: owner.user.id })).status, 400);
  assert.equal((await api('/rooms/lobby/kick', admin.token, { userId: target.user.id })).error.code, 'PERMANENT_ROOM');
  const connection = await socket(target.token), notification = once(connection.ws, 'message');
  assert.equal((await api(`/rooms/${room.id}/kick`, owner.token, { userId: target.user.id })).status, 200);
  assert.equal(JSON.parse((await notification)[0]).type, 'rooms');
  assert.equal((await api(`/rooms/${room.id}/messages`, target.token)).status, 403);
  assert.equal((await api(`/rooms/${room.id}/messages`, target.token, { text: 'forbidden' })).status, 403);
  const lobbyEvent = once(connection.ws, 'message');
  await api(`/rooms/${room.id}/messages`, owner.token, { text: 'private after kick' });
  await api('/rooms/lobby/messages', owner.token, { text: 'lobby still works' });
  assert.equal(JSON.parse((await lobbyEvent)[0]).message.roomId, 'lobby');
  assert.equal(connection.events.some(e => e.type === 'message' && e.message.roomId === room.id), false);
  assert.equal((await api(`/rooms/${other.id}/messages`, target.token, { text: 'still allowed' })).status, 200);
  assert.equal((await api(`/rooms/${room.id}/join`, target.token, {})).status, 200);
  assert.equal((await api(`/rooms/${room.id}/kick`, admin.token, { userId: target.user.id })).status, 200);
});

test('room mute blocks text and invitations only in that room, expires, and supports explicit unmute', async t => {
  const { api, guest, account, advance } = await setup(t);
  const owner = await guest('Owner'), target = await guest('Target'), outsider = await guest('Outsider'), admin = await account();
  const room = (await api('/rooms', owner.token, { name: 'Muted room' })).data;
  await api(`/rooms/${room.id}/join`, target.token, {});
  assert.equal((await api(`/rooms/${room.id}/mute`, outsider.token, { userId: target.user.id, minutes: 10 })).status, 403);
  for (const minutes of [-1, 1441, 1.5, '10']) assert.equal((await api(`/rooms/${room.id}/mute`, owner.token, { userId: target.user.id, minutes })).status, 400);
  assert.equal((await api(`/rooms/${room.id}/mute`, owner.token, { userId: target.user.id, minutes: 1 })).status, 200);
  assert.equal((await api(`/rooms/${room.id}/messages`, target.token, { text: 'muted' })).error.code, 'ROOM_MUTED');
  assert.equal((await api(`/rooms/${room.id}/invites`, target.token, { server: 'wss://collab.example/ws', room: 'r', token: 't' })).error.code, 'ROOM_MUTED');
  assert.equal((await api('/rooms/lobby/messages', target.token, { text: 'allowed' })).status, 200);
  assert.equal((await api(`/rooms/${room.id}/messages`, target.token)).status, 200);
  advance(60001);
  assert.equal((await api(`/rooms/${room.id}/messages`, target.token, { text: 'expired' })).status, 200);
  assert.equal((await api(`/rooms/${room.id}/mute`, admin.token, { userId: target.user.id, minutes: 1440 })).status, 200);
  assert.equal((await api(`/rooms/${room.id}/mute`, owner.token, { userId: target.user.id, minutes: 0 })).status, 200);
  assert.equal((await api(`/rooms/${room.id}/messages`, target.token, { text: 'unmuted' })).status, 200);
  assert.equal((await api('/rooms/lobby/mute', admin.token, { userId: target.user.id, minutes: 1 })).status, 200);
  assert.equal((await api('/rooms/lobby/messages', target.token, { text: 'muted lobby' })).status, 403);
});

test('delayed moderation bodies cannot execute after logout revokes the caller session', async t => {
  const { app, api, guest, account, base } = await setup(t);
  const admin = await account(), target = await guest('Target'), owner = await guest('Owner');
  const room = (await api('/rooms', owner.token, { name: 'Delayed' })).data;
  await api(`/rooms/${room.id}/join`, target.token, {});
  async function delayed(path, token, payload) {
    let entered;
    const started = new Promise(resolve => { entered = resolve; });
    app.server.once('request', () => entered());
    let request;
    const result = new Promise((resolve, reject) => {
      request = http.request(base + '/api/v1' + path, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }, response => {
        const chunks = []; response.on('data', chunk => chunks.push(chunk)); response.on('end', () => resolve({ status: response.statusCode, ...JSON.parse(Buffer.concat(chunks)) }));
      });
      request.on('error', reject); request.write('{');
    });
    await started;
    await api('/auth/logout', token, {});
    request.end(JSON.stringify(payload).slice(1));
    assert.equal((await result).status, 401);
  }
  await delayed('/admin/ban', admin.token, { userId: target.user.id });
  assert.equal((await api('/rooms', target.token)).status, 200);
  const freshAdmin = (await api('/auth/login', null, admin.credentials)).data;
  await api('/admin/ban', freshAdmin.token, { userId: target.user.id });
  await delayed('/admin/unban', freshAdmin.token, { userId: target.user.id });
  const anotherAdmin = (await api('/auth/login', null, admin.credentials)).data;
  await api('/admin/unban', anotherAdmin.token, { userId: target.user.id });
  await delayed(`/rooms/${room.id}/kick`, owner.token, { userId: target.user.id });
  const freshTarget = await guest('Fresh target');
  await api(`/rooms/${room.id}/join`, freshTarget.token, {});
  await delayed(`/rooms/${room.id}/mute`, anotherAdmin.token, { userId: freshTarget.user.id, minutes: 10 });
  assert.equal((await api(`/rooms/${room.id}/messages`, freshTarget.token, { text: 'not muted' })).status, 200);
});

test('old users schema migrates once and retains existing accounts across restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'rpen-moderator-')), dbPath = join(directory, 'lobby.sqlite');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const db = new DatabaseSync(dbPath);
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,nickname TEXT NOT NULL,guest INTEGER NOT NULL,email TEXT UNIQUE,password TEXT,verified INTEGER NOT NULL DEFAULT 0,createdAt INTEGER NOT NULL); INSERT INTO users VALUES('legacy','Legacy',1,NULL,NULL,0,9999999999999)"); db.close();
  const first = createLobby({ dbPath, env: { NODE_ENV: 'test' } }); await first.close();
  const check = new DatabaseSync(dbPath);
  assert.equal(check.prepare('SELECT banned FROM users WHERE id=?').get('legacy').banned, 0);
  assert.equal(check.prepare('PRAGMA table_info(users)').all().filter(column => column.name === 'banned').length, 1); check.close();
  const second = createLobby({ dbPath, env: { NODE_ENV: 'test' } }); await second.close();
});
