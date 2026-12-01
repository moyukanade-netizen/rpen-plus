import { localPreferences } from '@rpen/platform/local-preferences.mjs';
import{installLobbyWindow}from'./lobby-window.mjs';
import { installLobbyEntry } from './lobby-entry.mjs';
import { installCollaborationWindow } from './collaboration-window.mjs';
import { LOBBY_CSS } from './lobby-style.mjs';
import { mergeLobbyHistory, boundRoomCache, formatLobbyDate, captureLobbyAnchor, restoreLobbyAnchor } from './lobby-history.mjs';
import { AVATAR_PRESETS, drawAvatar, createAvatarNode, decodeAvatarSource, createAvatarCrop, waitForAvatarImage } from './lobby-avatar.mjs';
export const DEFAULT_LOBBY_SERVER = 'https://lobby.concertor.uk';
const installations = new WeakMap();
export function lobbyEndpoints(value = DEFAULT_LOBBY_SERVER) {
  const url = new URL(value || DEFAULT_LOBBY_SERVER);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || !['/', ''].includes(url.pathname) || !(url.protocol === 'https:' || url.protocol === 'http:' && loopback)) throw Error('大厅地址须为 HTTPS（本机回环地址可使用 HTTP）');
  const origin = url.origin, ws = origin.replace(/^http/, 'ws');
  return { origin, api: origin + '/api/v1', ws: ws + '/ws', collab: ws + '/collab', key: 'rpen-plus-lobby:' + origin };
}
export function validateLobbyInvite(invite, endpoints, now = Date.now()) {
  const expiresAt = typeof invite?.expiresAt === 'number' ? invite.expiresAt : Date.parse(invite?.expiresAt);
  if (!invite || typeof invite !== 'object' || invite.server !== endpoints.collab || typeof invite.room !== 'string' || !/^[\w-]{1,128}$/.test(invite.room) || typeof invite.token !== 'string' || !invite.token.trim() || /[\u0000-\u001f\u007f]/.test(invite.token) || invite.token.length > 2048 || !Number.isFinite(expiresAt) || expiresAt <= now) throw Error('协作邀请无效、已过期或来自其他服务器');
  return { server: invite.server, room: invite.room, token: invite.token };
}
export function parseLobbyInvitation(value, endpoints, now = Date.now()) {
  const text = String(value ?? '').trim();
  if (text.length > 12000 || !/^(rpenlobby:|rpenext:)/.test(text)) throw Error('请输入有效的大厅或原生协作邀请链接');
  let invite; try { invite = JSON.parse(decodeURIComponent(text.slice(text.indexOf(':') + 1))); } catch { throw Error('协作邀请链接格式无效'); }
  const noExpiry = text.startsWith('rpenext:') && invite?.expiresAt == null;
  const data = validateLobbyInvite(noExpiry ? { ...invite, expiresAt: Number.MAX_SAFE_INTEGER } : invite, endpoints, now);
  return { ...data, expiresAt: noExpiry ? null : (typeof invite.expiresAt === 'number' ? invite.expiresAt : Date.parse(invite.expiresAt)), noExpiry };
}
export function appendLobbyMessage(history, message, roomId) {
  return mergeLobbyHistory(history, [message], roomId);
}
export function waitForLobbyCollaboration(client, { signal, timeout = 15000, matches = () => true } = {}) {
  return new Promise((resolve, reject) => {
    let timer;
    const finish = error => { clearTimeout(timer); client.removeEventListener('change', check); signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(); };
    const check = () => { if (!matches() || !client.active) finish(Error('协作连接已结束或已更换')); else if (client.ready) finish(); };
    const abort = () => finish(Error('操作已取消'));
    client.addEventListener('change', check); signal?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(() => finish(Error('等待协作连接超时')), timeout);
    if (signal?.aborted) abort(); else check();
  });
}
export function installLobby(api, settings) {
  const doc = globalThis.document;
  if (!doc?.body || settings?.get?.('lobby') !== true) return () => {};
  if (installations.has(doc)) return () => {};
  const editor = api.editor, endpoint = lobbyEndpoints(settings.value?.('lobbyServer'));
  let disposed = false, generation = 0, roomGeneration = 0, token = '', user = null, socket = null, retryTimer = null, attempts = 0, authBusy = false, roomId = '', rooms = { joined: [], public: [] }, refreshGeneration = 0, authMode = 'login', handshakeTimer = null;
  let inviteBusy = false, createBusy = false, inviteOperation = 0, registrationId = '', registrationEmail = '', authEmail = '';
  let remember = false, nickname = '', savedAuth = null;
  const historyMeta = new Map(); let historyController = null, avatarOperation = 0, closeAvatarSettings = () => {};
  const histories = new Map(), unread = new Map(), drafts = new Map(), controllers = new Set(), cleanups = [], lifetime = new AbortController();
  try { const saved = JSON.parse(localPreferences.getItem(endpoint.key) || '{}'); nickname = typeof saved.nickname === 'string' ? saved.nickname.slice(0, 32) : ''; remember = saved.remember === true; if (saved.auth?.user?.guest || remember) savedAuth = saved.auth; } catch {}
  const node = (tag, text = '', cls = '') => { const n = doc.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n; };
  const button = (text, run) => { const n = node('button', text); n.type = 'button'; n.onclick = () => { const collaborationAction = collaborationWindow.contains?.(n); if (!locked()) return Promise.resolve().then(run).catch(error => report(error, collaborationAction)); }; return n; };
  const style = node('style', LOBBY_CSS); doc.head.append(style);
  const toggle = button('大厅', () => { panel.hidden = !panel.hidden; if (panel.hidden) unlockFocus(panel); if (!panel.hidden && roomId) unread.set(roomId, 0); title(); renderRooms(); }); toggle.className = 'rpen-plus-lobby-toggle'; toggle.setAttribute('aria-label', '打开或隐藏大厅'); toggle.setAttribute('data-mod-interactive', 'true');
  const panel = node('section', '', 'rpen-plus-lobby'); panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', '大厅'); panel.setAttribute('aria-modal', 'false'); panel.setAttribute('data-mod-interactive', 'true');
  const header = node('header'), heading = node('h2', '大厅'); header.append(heading, button('关闭', () => { panel.hidden = true; unlockFocus(panel); title(); }));
  const status = node('p', '未登录', 'lobby-status'); status.setAttribute('role', 'status');
  let collaborationOpen=false;
  const collaborationEntry=button('谱面协作',()=>{collaborationOpen=!collaborationOpen;renderCollaboration();if(!collaborationOpen)unlockFocus(collaborationWindow);});collaborationEntry.setAttribute('aria-expanded','false');header.append(collaborationEntry);
  const nativeStatus = node('section', '', 'lobby-collaboration'); nativeStatus.setAttribute('aria-label', '谱面协作');nativeStatus.hidden=false;
  const collaborationWindow = node('section', '', 'rpen-plus-lobby rpen-plus-collaboration-window'); collaborationWindow.hidden = true; collaborationWindow.setAttribute('role','dialog'); collaborationWindow.setAttribute('aria-label','谱面协作'); collaborationWindow.setAttribute('aria-modal','false'); collaborationWindow.setAttribute('data-mod-interactive','true');
  const collaborationHeader = node('header'); collaborationHeader.append(node('h2','谱面协作'),button('关闭协作面板',()=>{collaborationOpen=false;renderCollaboration();unlockFocus(collaborationWindow);if(!panel.hidden)collaborationEntry.focus?.();}));
  const collaborationStatus = node('p', '', 'lobby-status'); collaborationStatus.setAttribute('role','status'); collaborationWindow.append(collaborationHeader, collaborationStatus, nativeStatus);
  const content = node('div', '', 'lobby-content'); panel.append(header, status, content); doc.body.append(toggle, panel, collaborationWindow);
  const geometry = installLobbyWindow({ toggle, panel, storage: localPreferences });
  cleanups.push(geometry, installLobbyEntry({ document: doc, toggle, settings, setFloating: geometry.setFloating }));
  cleanups.push(api.on?.('mod:'+api.id+':lobby:open',()=>{if(locked())return;panel.hidden=false;if(roomId)unread.set(roomId,0);title();renderRooms();})??(()=>{}));
  let releaseFocusLock = null;
  const focusPanels = [panel, collaborationWindow];
  const inPanel = target => focusPanels.some(root => !root.hidden && root.contains?.(target));
  const unlockFocus = hiddenRoot => { if (hiddenRoot && focusPanels.some(root => root !== hiddenRoot && !root.hidden && root.contains?.(doc.activeElement))) return; releaseFocusLock?.(); releaseFocusLock = null; };
  const lockFocus = () => { if (!releaseFocusLock && api.lockEditing) releaseFocusLock = api.lockEditing({ roots: [], reason: '大厅或协作窗口输入' }); };
  const on = (target, kind, fn, options) => { target.addEventListener(kind, fn, options); cleanups.push(() => target.removeEventListener(kind, fn, options)); };
  for (const root of focusPanels) { on(root, 'focusin', lockFocus); on(root, 'focusout', event => { if (!inPanel(event.relatedTarget)) unlockFocus(); }); }
  cleanups.push(() => unlockFocus());
  const runtime=globalThis.rpenMods?.runtime;if(runtime&&typeof runtime.shortcut==='function'&&api.patch)cleanups.push(api.patch(runtime,'shortcut',original=>function(event,...args){if(inPanel(event.target))return false;return original.call(this,event,...args);}));
  function locked() { try { if (doc.querySelector(':modal')) return true; } catch {} const locks = globalThis.rpenMods?.runtime?.locks; return Boolean(editor?.interactionBusy || (locks && [...locks.keys()].some(owner => owner !== api.id || !releaseFocusLock))); }
  for (const root of focusPanels) for (const kind of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel']) on(root, kind, event => { if (locked()) { event.preventDefault(); event.stopImmediatePropagation(); } else event.stopPropagation(); });
  cleanups.push(installCollaborationWindow({ panel: collaborationWindow, header: collaborationHeader, storage: localPreferences, blocked: locked }));
  const operationSecrets = new Set();
  const safeMessage = error => { let safe = String(error?.message || '操作未完成，请检查连接、登录状态或输入后重试').replace(/[\r\n\t]/g, ' '); for (const secret of [token, editor?.collaboration?.client?.token, ...operationSecrets, ...[...histories.values()].flat().map(m => m.invite?.token)]) if (secret) safe = safe.split(secret).join('[已隐藏]'); return safe.replace(/(creationKey|token)(["'\s:=]+)[^\s,}]+/gi, '$1$2[已隐藏]').slice(0, 240); };
  const report = (error, collaborationError = false) => { if (!disposed) { const safe = safeMessage(error); status.textContent = safe; if (collaborationError) collaborationStatus.textContent = safe; (api.notify ?? editor?.notify)?.(safe, 'warning'); } };
  const pendingApprovals = client => client?.active && client.ready && client.id && client.id === client.host && Array.isArray(client.requests) ? client.requests : [];
  const title = () => { const count = [...unread.values()].reduce((a, b) => a + b, 0), approvals = pendingApprovals(editor?.collaboration?.client).length; toggle.textContent = heading.textContent = '大厅' + (count ? ` · 未读 ${count}` : '') + (approvals ? ` · 待审批${approvals}` : ''); };
  function renderCollaboration() {
    if (disposed) return;
    const client = editor?.collaboration?.client;
    if (nativeStatus.contains?.(doc.activeElement)) unlockFocus();
    nativeStatus.replaceChildren(); nativeStatus.setAttribute('data-compact', String(!user)); title();
    collaborationWindow.hidden = !collaborationOpen;
    const approvals=pendingApprovals(client).length;collaborationEntry.textContent='谱面协作'+(approvals?` · 待审批${approvals}`:client?.active?client.ready?' · 已连接':' · 连接中':'');collaborationEntry.setAttribute('aria-expanded',String(collaborationOpen));
    if (!user) nativeStatus.append(node('p', '请先在大厅登录后创建或加入协作；隐藏大厅不会退出协作。', 'lobby-hint'));
    const host = Boolean(client?.id && client.id === client.host);
    nativeStatus.append(node('p', `大厅协作服务：${new URL(endpoint.collab).host}`, 'lobby-hint'));
    nativeStatus.append(node('p', `当前连接：${client?.active ? (client.server ? String(client.server) : '未知（等待连接信息）') : '未连接'}`, 'lobby-connection'));
    if (user) {
      const actions = node('div', '', 'lobby-collaboration-actions'), create = button(createBusy ? '正在创建…' : '创建谱面协作', createCollaboration);
      create.disabled = createBusy || inviteBusy;
      actions.append(button('高级：原生协作设置',()=>{const target=doc.querySelector('#collaboration-tool');if(target){unlockFocus();target.click();}else throw Error('未找到原生协作入口');}));
      actions.append(create, button('通过邀请加入', () => { joinDetails.open = !joinDetails.open; if (joinDetails.open) invitation.focus?.(); }));
      if (client?.ready && client.server === endpoint.collab) actions.append(button('发到当前聊天', sendInvite), button('复制协作邀请', copyInvite));
      nativeStatus.append(actions);
      const joinDetails = node('details', '', 'lobby-collaboration-join'), form = node('form'), label = node('label', '协作邀请链接'), invitation = node('input');
      invitation.type = 'text'; invitation.maxLength = 12000; invitation.autocomplete = 'off'; invitation.setAttribute('aria-label', '协作邀请链接'); label.append(invitation);
      const error = node('p', '', 'lobby-auth-error'); error.setAttribute('role', 'alert');
      const submit = node('button', '确认加入'); submit.type = 'submit'; form.append(label, error, submit);
      form.onsubmit = async event => { event.preventDefault(); event.stopPropagation(); if (locked() || inviteBusy || createBusy) return; try { const data = parseLobbyInvitation(invitation.value, endpoint); await joinInvitation(data); invitation.value = ''; } catch (failure) { error.textContent = safeMessage(failure); collaborationStatus.textContent = error.textContent; } };
      joinDetails.append(node('summary', '粘贴协作邀请'), form); nativeStatus.append(joinDetails, node('p', '复制邀请含加入凭据，需房主审批，请只分享给可信的人。聊天邀请卡片的兑换有时限；已复制的原生凭据不保证限时失效。', 'lobby-hint'));
    }
    if (!client?.active) { nativeStatus.append(node('p', '尚未加入谱面协作', 'lobby-hint')); return; }
    nativeStatus.append(node('p', `谱面协作：${client.ready && client.server ? (host ? '已连接（房主）' : '已连接') : (host ? '正在连接' : '等待房主审批或连接中')}${client.room ? ` · 房间 ${String(client.room)}` : ''}`));
    nativeStatus.append(button('退出谱面协作', () => {
      if (disposed || editor?.collaboration?.client !== client || !client.active || !globalThis.confirm?.('确定退出当前谱面协作？大厅聊天将保留。')) return;
      if (editor?.collaboration?.client !== client || !client.active) return;
      client.leave(); renderCollaboration();
    }));
    for (const request of pendingApprovals(client)) {
      const row = node('div', '', 'lobby-approval'), id = request.request;
      const approve = allow => {
        if (disposed || editor?.collaboration?.client !== client || !pendingApprovals(client).some(entry => entry.request === id)) return;
        client.approve(id, allow); renderCollaboration();
      };
      row.append(node('span', `${String(request.profile?.name || '用户')} 请求加入谱面协作`), button('同意', () => approve(true)), button('拒绝', () => approve(false))); nativeStatus.append(row);
    }
  }
  const nativeClient = editor?.collaboration?.client;
  nativeClient?.addEventListener?.('change', renderCollaboration);
  cleanups.push(() => nativeClient?.removeEventListener?.('change', renderCollaboration));
  const persist = () => { try { localPreferences.setItem(endpoint.key, JSON.stringify({ nickname, remember, ...((user?.guest || remember) && token ? { auth: { token, user } } : {}) })); } catch { status.textContent = '本机身份保存失败，本次会话仍可继续'; } };
  const abortRequests = () => { for (const c of controllers) c.abort(); controllers.clear(); };
  function disconnect() { clearTimeout(handshakeTimer); handshakeTimer = null; clearTimeout(retryTimer); retryTimer = null; const old = socket; socket = null; if (old) { old.onopen = old.onmessage = old.onclose = old.onerror = null; old.close(); } }
  function invalidate() { closeAvatarSettings(); generation++; roomGeneration++; refreshGeneration++; avatarOperation++; historyController?.abort(); historyMeta.clear(); inviteOperation++; inviteBusy = false; createBusy = false; authBusy = false; abortRequests(); disconnect(); histories.clear(); unread.clear(); drafts.clear(); rooms = { joined: [], public: [] }; roomId = ''; attempts = 0; }
  function expire() { invalidate(); token = ''; user = null; persist(); status.textContent = '登录已过期，请重新登录'; render(); }
  async function request(path, { body, method = body ? 'POST' : 'GET', authenticated = true, signal, avatarRequest = false } = {}) {
    const current = generation, c = new AbortController(); controllers.add(c); const cancel = () => c.abort(); signal?.addEventListener('abort', cancel, { once: true }); if (signal?.aborted) c.abort(); const timer = setTimeout(() => c.abort(), 20000);
    try {
      const response = await fetch(endpoint.api + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(authenticated && token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: c.signal, credentials: 'omit', redirect: 'error', cache: 'no-store' });
      if (disposed || current !== generation) throw Error('操作已取消');
      if (authenticated && [401, 403].includes(response.status)) { if (response.status === 401) expire(); throw Error('认证失败'); }
      if (avatarRequest && [404, 405, 501].includes(response.status)) throw Error('此大厅服务暂不支持头像设置，请升级服务后重试');
      if (!response.ok) { let failure; try { failure = await response.json(); } catch {} let message = typeof failure?.error?.message === 'string' ? failure.error.message : `请求未完成（HTTP ${response.status}）`; if (path === '/collaboration/ticket') message = `创建协作失败（HTTP ${response.status}）：${message}；请稍后重试或联系服务管理员`; for (const secret of [token, body?.password, body?.token, body?.code]) if (secret) message = message.split(secret).join('[已隐藏]'); throw Error(message.slice(0, 240)); }
      const result = await response.json(); if (disposed || current !== generation) throw Error('操作已取消'); return result.data ?? result;
    } catch (error) { if (error?.name === 'AbortError') throw Error(path === '/collaboration/ticket' ? '创建协作请求超时或已取消，请检查网络后重试' : '请求超时或已取消，请稍后重试'); throw error; } finally { clearTimeout(timer); controllers.delete(c); signal?.removeEventListener('abort', cancel); }
  }
  async function refreshRooms() { const seq = ++refreshGeneration, current = generation; const data = await request('/rooms'); if (current !== generation || seq !== refreshGeneration) return false; rooms = { joined: Array.isArray(data.joined) ? data.joined.map(r => ({ ...r, id: String(r.id) })) : [], public: Array.isArray(data.public) ? data.public.map(r => ({ ...r, id: String(r.id) })) : [] }; if (roomId && !rooms.joined.some(r => r.id === roomId)) { roomGeneration++; roomId = ''; renderChat(); } renderRooms(); if (roomCount) roomCount.textContent = `已加入 ${rooms.joined.length} 个房间`; if (chatHeading) chatHeading.textContent = rooms.joined.find(r => r.id === roomId)?.name ?? ''; return true; }
  async function socketReady(ws, current) { if (!await refreshRooms() || disposed || current !== generation || socket !== ws) return; if (roomId && rooms.joined.some(r => r.id === roomId)) await chooseRoom(roomId); }
  function connectSocket() {
    if (disposed || !token || socket) return;
    const current = generation, ws = new WebSocket(endpoint.ws); socket = ws; status.textContent = '正在连接大厅'; handshakeTimer = setTimeout(() => { if (socket === ws && current === generation) ws.close(4000, 'Handshake timeout'); }, 15000);
    ws.onopen = () => { if (current === generation && socket === ws) ws.send(JSON.stringify({ type: 'auth', token })); };
    ws.onmessage = event => {
      if (disposed || current !== generation || socket !== ws) return;
      let data; try { data = JSON.parse(event.data); } catch { return; }
      if (data.type === 'ready') { clearTimeout(handshakeTimer); handshakeTimer = null; attempts = 0; status.textContent = '大厅已连接'; socketReady(ws, current).catch(report); }
      else if (data.type === 'auth_error' || data.type === 'auth-expired' || data.type === 'error' && ['unauthorized', 'TOKEN_EXPIRED', 'AUTH_EXPIRED', 'AUTH_INVALID'].includes(data.code)) expire();
      else if (data.type === 'rooms' || data.type === 'room_updated') refreshRooms().catch(report);
      else if (data.type === 'profile_updated' && data.user?.id) { for (const rows of histories.values()) for (const message of rows) if (String(message.user?.id ?? message.userId) === String(data.user.id)) message.user = { ...message.user, avatar: data.user.avatar }; if (roomId) updateChatLog(roomId); }
      else if (data.type === 'message') receive(data.message ?? data);
    };
    ws.onerror = () => { if (socket === ws) status.textContent = '大厅连接异常'; };
    ws.onclose = event => { if (disposed || current !== generation || socket !== ws) return; clearTimeout(handshakeTimer); handshakeTimer = null; socket = null; if ([1008, 4001, 4003, 4401, 4403].includes(event.code)) { expire(); return; } if (attempts >= 6) { status.textContent = '连接已断开，请点击重连'; return; } const delay = Math.min(30000, 1000 * 2 ** attempts++); status.textContent = '连接中断，稍后重连'; retryTimer = setTimeout(() => { retryTimer = null; connectSocket(); }, delay); };
  }
  function receive(message) {
    if (!message || message.roomId == null || !rooms.joined.some(r => String(r.id) === String(message.roomId))) return;
    message = { ...message, roomId: String(message.roomId) };
    const old = histories.get(message.roomId) ?? [], next = mergeLobbyHistory(old, [message], message.roomId, historyMeta.get(message.roomId)?.historical ? 'older' : 'latest'); if (next === old) return; histories.set(message.roomId, next); boundRoomCache(histories, roomId); for (const key of historyMeta.keys()) if (!histories.has(key)) historyMeta.delete(key);
    if (panel.hidden || roomId !== message.roomId) unread.set(message.roomId, (unread.get(message.roomId) ?? 0) + 1);
    title(); renderRooms(); if (roomId === message.roomId) updateChatLog(message.roomId);
  }
  async function loadHistory(id, older = false) {
    const meta = historyMeta.get(id) ?? {}; if (meta.loading || older && !meta.hasMore) return;
    historyController?.abort(); const controller = historyController = new AbortController();
    const seq = roomGeneration, current = generation, cursor = histories.get(id)?.[0]?.id;
    historyMeta.set(id, { ...meta, loading: true }); updateHistoryButton();
    try {
      const data = await request('/rooms/' + encodeURIComponent(id) + '/messages?limit=' + (older ? 50 : 30) + (older && cursor ? '&before=' + encodeURIComponent(cursor) : ''), { signal: controller.signal });
      if (disposed || controller.signal.aborted || seq !== roomGeneration || current !== generation || roomId !== id) return;
      const rows = (Array.isArray(data) ? data : data.messages ?? []).filter(m => String(m?.roomId) === id).slice(-(older ? 50 : 30));
      const old = histories.get(id) ?? [], next = mergeLobbyHistory(old, rows, id, older ? 'older' : 'latest');
      histories.set(id, next); boundRoomCache(histories, id);
      for (const key of historyMeta.keys()) if (!histories.has(key)) historyMeta.delete(key);
      if (older && old.length + rows.length > 500) status.textContent = '历史阅读窗口最多保留500条；可继续向前加载，返回最新消息会重置窗口';
      historyMeta.set(id, { hasMore: rows.length >= (older ? 50 : 30) && (!older || next[0]?.id !== cursor), loading: false, historical: older || meta.historical });
      updateChatLog(id, older);
    } catch (error) { if (!controller.signal.aborted && current === generation && seq === roomGeneration) throw error; }
    finally { if (current === generation && seq === roomGeneration && historyMeta.has(id)) { historyMeta.get(id).loading = false; updateHistoryButton(); } }
  }
  async function chooseRoom(id) {
    id = String(id); const changed = roomId !== id; historyController?.abort(); if (historyMeta.has(roomId)) historyMeta.get(roomId).loading = false; roomId = id; ++roomGeneration;
    if (changed) { histories.delete(id); historyMeta.delete(id); }
    unread.set(id, 0); title(); renderRooms(); if (changed || chatRoom !== id) renderChat();
    await loadHistory(id);
  }
  const field = (form, label, type = 'text', value = '') => { const row = node('label', label), input = node('input'); input.type = type; input.value = value; input.setAttribute('aria-label', label); input.autocomplete = type === 'password' ? 'new-password' : type === 'email' ? 'email' : 'off'; input.maxLength = type === 'password' ? 256 : 254; row.append(input); form.append(row); return input; };
  function renderAuth() {
    const copy = { login: ['欢迎回到大厅', '与谱师相遇，让创作保持连接。', '登录'], register: ['创建你的账号', '用一个昵称，开始新的交流。', '注册并发送验证码'], verify: ['验证你的邮箱', '输入邮件中的验证码，完成注册。', '验证并进入大厅'], guest: ['先逛一逛', '选择一个昵称，即可加入聊天。', '以游客身份进入'], request: ['找回密码', '我们会向你的邮箱发送重置验证码。', '发送验证码'], reset: ['设置新密码', '填写邮箱验证码和新的密码。', '重置密码'] }[authMode];
    const card = node('section', '', 'lobby-auth-card'), brand = node('div', 'RPEN', 'lobby-brand');
    card.append(brand, node('h3', copy[0]), node('p', copy[1], 'lobby-auth-description'));
    const form = node('form', '', 'lobby-auth-form'), inputs = {};
    const changeMode = mode => { if (authBusy) return; if (inputs.email) authEmail = inputs.email.value.trim(); if (inputs.nickname) nickname = inputs.nickname.value.trim().slice(0, 32); authMode = mode; status.textContent = ''; render(); };
    if (['guest', 'register'].includes(authMode)) { inputs.nickname = field(form, '昵称', 'text', nickname); inputs.nickname.autocomplete = 'nickname'; inputs.nickname.maxLength = 32; inputs.nickname.required = true; }
    if (authMode !== 'guest') { inputs.email = field(form, '邮箱', 'email', authEmail); inputs.email.required = true; inputs.email.oninput = () => { authEmail = inputs.email.value; }; }
    if (['login', 'register', 'reset'].includes(authMode)) { inputs.password = field(form, '密码', 'password'); inputs.password.autocomplete = authMode === 'login' ? 'current-password' : 'new-password'; inputs.password.required = true; if (authMode !== 'login') { inputs.password.minLength = 10; form.append(node('p', '密码至少 10 个字符', 'lobby-field-hint')); } }
    let confirmation;
    if (['register', 'reset'].includes(authMode)) { confirmation = field(form, '确认密码', 'password'); confirmation.required = true; confirmation.minLength = 10; }
    if (['verify', 'reset'].includes(authMode)) { inputs.code = field(form, '邮箱验证码'); inputs.code.autocomplete = 'one-time-code'; inputs.code.required = true; form.append(node('p', '若未收到验证码邮件，请检查垃圾箱或拒收邮件。', 'lobby-field-hint')); }
    const checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.checked = remember;
    if (authMode === 'login') { const options = node('div', '', 'lobby-auth-options'), check = node('label', '在此设备记住账号登录（可选）', 'lobby-check'); check.prepend(checkbox); options.append(check, button('忘记密码？', () => changeMode('request'))); form.append(options); }
    const error = node('p', '', 'lobby-auth-error'); error.setAttribute('role', 'alert'); error.setAttribute('aria-live', 'polite');
    const submit = node('button', authBusy ? '请稍候…' : copy[2], 'lobby-primary'); submit.type = 'submit'; submit.disabled = authBusy; form.append(error, submit);
    form.onsubmit = async event => {
      event.preventDefault(); event.stopPropagation(); if (locked() || authBusy) return;
      const mode = authMode;
      if (confirmation && (inputs.password.value.length < 10 || confirmation.value !== inputs.password.value)) { error.textContent = inputs.password.value.length < 10 ? '密码至少需要 10 个字符' : '两次输入的密码不一致'; confirmation.setAttribute('aria-invalid', 'true'); return; }
      const body = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, key === 'password' ? input.value : input.value.trim()]));
      if (inputs.email) authEmail = body.email;
      for (const input of Object.values(inputs)) if (input.type === 'password') input.value = ''; if (confirmation) confirmation.value = '';
      if (mode === 'verify') { if (!registrationId || body.email.toLowerCase() !== registrationEmail) { error.textContent = '请先用自己的邮箱和密码发起注册，再在本窗口验证'; return; } body.registrationId = registrationId; }
      const paths = { guest: 'guest', login: 'login', register: 'register', verify: 'verify', request: 'password/request', reset: 'password/reset' };
      invalidate(); const current = generation; authBusy = true;for(const input of Object.values(inputs))input.disabled=true;if(confirmation)confirmation.disabled=true; submit.disabled = true; submit.textContent = '请稍候…';
      try {
        const data = await request('/auth/' + paths[mode], { body, authenticated: false }); if (disposed || current !== generation) return;
        if (mode === 'login') remember = checkbox.checked; const auth = data.auth ?? data;
        if (typeof auth.token === 'string' && auth.user?.id) { token = auth.token; user = auth.user; registrationId = ''; registrationEmail = ''; nickname = String(user.nickname ?? body.nickname ?? '').slice(0, 32); persist(); render(); connectSocket(); await refreshRooms(); }
        else { if (data.verificationRequired) { registrationId = data.registrationId ?? ''; registrationEmail = body.email.toLowerCase(); authMode = 'verify'; } else if (mode === 'request') authMode = 'reset'; else if (mode === 'reset') authMode = 'login'; status.textContent = data.verificationRequired ? '验证码已发送，请验证邮箱。若未收到验证码邮件，请检查垃圾箱或拒收邮件。' : mode === 'request' ? '验证码已发送，请检查邮箱。若未收到验证码邮件，请检查垃圾箱或拒收邮件。' : mode === 'reset' ? '密码已重置，请登录' : '请求已提交，请检查邮箱'; render(); }
      } catch (failure) { if (current === generation) { report(failure); error.textContent = status.textContent; } } finally { for (const key of Object.keys(body)) body[key] = ''; if (current === generation) { authBusy = false;for(const input of Object.values(inputs))input.disabled=false;if(confirmation)confirmation.disabled=false; submit.disabled = false; submit.textContent = copy[2]; if (!user && authMode !== mode) render(); } }
    };
    card.append(form);
    const links = node('div', '', 'lobby-auth-links');
    if (authMode === 'login') links.append(node('span', '还没有账号？'), button('注册', () => changeMode('register')), button('游客', () => changeMode('guest')));
    else { links.append(button('返回登录', () => changeMode('login'))); if (authMode === 'verify') links.append(button('重新注册', () => changeMode('register'))); if (authMode === 'reset') links.append(button('重新发送验证码', () => changeMode('request'))); }
    card.append(links, node('p', authMode === 'guest' ? '游客身份仅保存在本机 · 聊天保留 7 天' : '密码不会保存在本机 · 账号聊天保留 30 天', 'lobby-auth-footnote')); content.append(card);
  }
  let historyButton = null;
  function updateHistoryButton() { if (!historyButton || !chatLog) return; const meta = historyMeta.get(roomId); historyButton.hidden = !(meta?.hasMore && (chatLog.scrollTop || 0) <= 40); historyButton.disabled = Boolean(meta?.loading); historyButton.textContent = meta?.loading ? '正在加载…' : '加载历史消息'; }
  let roomList = null, chat = null, roomCount = null, chatLog = null, chatRoom = '', chatHeading = null;
  async function joinRoom(id, password = '') {
    id = String(id).trim(); if (!id) throw Error('请输入房间 ID');
    const current = generation; await request('/rooms/' + encodeURIComponent(id) + '/join', { body: { password } });
    if (current !== generation) return; await refreshRooms(); if (current === generation && rooms.joined.some(r => r.id === id)) await chooseRoom(id);
  }
  function updateChatLog(id, older = false) {
    if (!chatLog || chatRoom !== id || roomId !== id) return;
    const atBottom = chatLog.scrollHeight - chatLog.scrollTop - (chatLog.clientHeight ?? 0) < 40, top = chatLog.scrollTop;
    const anchor = captureLobbyAnchor(chatLog);
    const rows = [];
    for (const message of histories.get(id) ?? []) {
      const row = node('div', '', 'lobby-message'), name = String(message.nickname ?? message.user?.nickname ?? '用户'), mine = String(message.userId ?? message.user?.id ?? '') === String(user?.id);
      row.setAttribute('data-message-id', message.id); row.setAttribute('data-own', String(mine));
      const avatar = createAvatarNode(doc, message.user?.avatar ?? message.avatar, endpoint);
      const body = node('div', '', 'lobby-message-body'), meta = node('div', '', 'lobby-message-meta'), time = node('time');
      time.textContent = formatLobbyDate(message.createdAt);
      meta.append(node('strong', name + '：')); if (mine) meta.append(node('span', '我', 'lobby-mine')); meta.append(time); body.append(meta, node('p', String(message.text ?? ''), 'lobby-message-text'));
      if (message.invite) { const invite = node('div', '', 'lobby-invitation'); invite.append(node('strong', '一起创作谱面'), node('p', '接受邀请后，将进入对方的谱面协作。'), button('接受协作邀请', () => acceptInvite(message.invite))); body.append(invite); }
      row.append(avatar, body); rows.push(row);
    }
    chatLog.replaceChildren(...rows); if (!older && atBottom && !historyMeta.get(id)?.historical) chatLog.scrollTop = chatLog.scrollHeight; else restoreLobbyAnchor(chatLog, anchor); updateHistoryButton();
  }
  function renderRooms() {
    if (!roomList) return; roomList.replaceChildren(node('strong', '已加入'));
    for (const room of rooms.joined) { const b = button(`${room.name} (${room.memberCount ?? 0})${unread.get(room.id) ? ' · 未读 ' + unread.get(room.id) : ''}`, () => chooseRoom(room.id)); b.setAttribute('aria-current', String(room.id === roomId)); roomList.append(b); }
    roomList.append(node('strong', '公开房间'));
    for (const room of rooms.public.filter(r => !rooms.joined.some(j => j.id === r.id))) roomList.append(button(`${room.name} (${room.memberCount ?? 0}) · 加入`, async () => { const password = globalThis.prompt?.('房间密码（无密码可留空）'); if (password === null || disposed) return; await joinRoom(room.id, password ?? ''); }));
  }
  function renderChat() {
    if (!chat) return; chat.replaceChildren(); chatLog = chatHeading = null; chatRoom = roomId;
    const room = rooms.joined.find(r => r.id === roomId); if (!room) { chat.append(node('p', '选择一个已加入的房间开始聊天')); return; }
    const channel = node('div', '', 'lobby-channel-header'), channelTitle = node('div', '', 'lobby-channel-title'); chatHeading = node('strong', room.name); channelTitle.append(chatHeading, node('span', '聊天与谱面协作', 'lobby-hint')); channel.append(channelTitle);
    const identity = node('details', '', 'lobby-room-id'); identity.append(node('summary', '房间信息'), node('code', `房间 ID：${room.id}`), button('复制房间 ID', async () => { if (!globalThis.navigator?.clipboard?.writeText) throw Error('无法访问剪贴板，请手动复制房间 ID'); await globalThis.navigator.clipboard.writeText(room.id); })); const actions = node('div', '', 'lobby-actions'); actions.append(button('发送协作邀请', sendInvite), identity, button('离开房间', async () => { const id = roomId, current = generation; await request('/rooms/' + encodeURIComponent(id) + '/leave', { body: {} }); if (current !== generation) return; histories.delete(id); unread.delete(id); if (roomId === id) { roomId = ''; roomGeneration++; renderChat(); } title(); await refreshRooms(); })); actions.append(button('返回最新消息', async () => { historyController?.abort(); ++roomGeneration; histories.delete(roomId); historyMeta.delete(roomId); updateChatLog(roomId); await loadHistory(roomId); })); channel.append(actions); chat.append(channel);
    historyButton = button('加载历史消息', () => loadHistory(roomId, true)); historyButton.className = 'lobby-history-load'; historyButton.hidden = true; chat.append(historyButton);
    chatLog = node('div', '', 'lobby-log'); chatLog.addEventListener('scroll', updateHistoryButton); chatLog.setAttribute('role', 'log'); chat.append(chatLog); updateChatLog(roomId); chatLog.scrollTop = chatLog.scrollHeight;
    const form = node('form', '', 'lobby-compose'), input = node('input'); input.placeholder = '发送消息'; input.setAttribute('aria-label', '聊天消息'); input.maxLength = 2000; const draftRoom = roomId; input.value = drafts.get(draftRoom) ?? ''; input.oninput = () => drafts.set(draftRoom, input.value); const submit = node('button', '发送'); submit.type = 'submit'; form.append(input, submit);
    form.onsubmit = async event => { event.preventDefault(); event.stopPropagation(); if (locked() || !input.value.trim() || submit.disabled) return; const id = roomId, current = generation, text = input.value.trim(); submit.disabled = true; try { const data = await request('/rooms/' + encodeURIComponent(id) + '/messages', { body: { text } }); if (current !== generation) return; if (input.value.trim() === text) { drafts.delete(id); if (roomId === id && chatRoom === id) input.value = ''; } receive(data.message ?? data); } catch (error) { report(error); } finally { submit.disabled = false; } }; chat.append(form);
  }
  function render() {
    if (disposed) return; roomList = chat = roomCount = chatLog = chatHeading = null; chatRoom = ''; content.replaceChildren(); content.setAttribute('data-view', user ? 'chat' : 'auth'); renderCollaboration(); if (!user) { renderAuth(); return; }
    const columns = node('div', '', 'lobby-columns'), sidebar = node('aside', '', 'lobby-sidebar'); columns.append(sidebar); content.append(columns);
    const actions = node('div', '', 'lobby-user'); actions.append(node('span', `${user.nickname}${user.guest ? '（游客）' : ''}`), button('个人头像设置', renderAvatarSettings), button('刷新', refreshRooms), button('重连', () => { disconnect(); attempts = 0; connectSocket(); }), button('退出登录', () => { const oldToken = token; invalidate(); token = ''; user = null; persist(); render(); status.textContent = '已退出登录'; const c = new AbortController(); controllers.add(c); const timer = setTimeout(() => c.abort(), 10000); fetch(endpoint.api + '/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + oldToken }, credentials: 'omit', redirect: 'error', signal: c.signal }).catch(() => {}).finally(() => { clearTimeout(timer); controllers.delete(c); }); }));
    roomCount = node('span', `已加入 ${rooms.joined.length} 个房间`, 'lobby-room-count'); actions.append(roomCount); sidebar.append(actions);
    roomList = node('nav', '', 'lobby-rooms'); roomList.setAttribute('aria-label', '大厅房间'); sidebar.append(roomList); const roomTools = node('div', '', 'lobby-room-tools'); sidebar.append(roomTools);
    const join = node('form', '', 'lobby-join'), joinId = field(join, '加入房间 ID'), joinPassword = field(join, '加入房间密码', 'password'), joinButton = node('button', '按 ID 加入'); joinButton.type = 'submit'; join.append(joinButton); join.onsubmit = async event => { event.preventDefault(); event.stopPropagation(); if (locked() || joinButton.disabled) return; const id = joinId.value, password = joinPassword.value; joinPassword.value = ''; joinButton.disabled = true; try { await joinRoom(id, password); } catch (error) { report(error); } finally { joinButton.disabled = false; } }; const joinDetails = node('details'), joinSummary = node('summary', '通过房间 ID 加入（含密码房间）'); joinDetails.append(joinSummary, join); roomTools.append(joinDetails);
    const create = node('form', '', 'lobby-create'), name = field(create, '新房间名称'), password = field(create, '房间密码（可选）', 'password'), make = node('button', '创建房间'); make.type = 'submit'; create.append(make); create.onsubmit = async event => { event.preventDefault(); if (locked() || make.disabled) return; const body = { name: name.value.trim(), password: password.value }; password.value = ''; make.disabled = true; const current = generation; try { const data = await request('/rooms', { body }); if (current !== generation) return; await refreshRooms(); const id = data.room?.id ?? data.id; if (id && current === generation) await chooseRoom(id); } catch (error) { report(error); } finally { body.password = ''; make.disabled = false; } }; const details = node('details'), summary = node('summary', '创建房间'); details.append(summary, create); roomTools.append(details);
    roomTools.append(node('p', '聊天与谱面协作独立。创建或加入谱面协作前会确认素材同步权限；收起大厅会保留协作，停用大厅或更换服务器会退出本大厅建立的协作。', 'lobby-hint'));
    chat = node('div', '', 'lobby-chat'); columns.append(chat); renderRooms(); renderChat(); title();
  }
  async function renderAvatarSettings() {
    closeAvatarSettings();
    const current = generation, operation = ++avatarOperation;
    const data = await request('/profile', { avatarRequest: true });
    if (current !== generation || operation !== avatarOperation || !user) return;
    if (!data.user?.avatar || !Array.isArray(data.presets)) throw Error('此大厅服务暂不支持头像设置，请升级服务后重试');
    const card = node('section', '', 'lobby-avatar-settings'), preview = node('div', '', 'lobby-avatar-preview'), choices = node('div', '', 'lobby-avatar-choices');
    let selection = null, busy = false, preparation = 0, crop = null, closed = false;
    const imageController = new AbortController();
    const valid = () => !closed && !disposed && current === generation && operation === avatarOperation && Boolean(user);
    const clearCrop = () => { crop?.close(); crop = null; };
    closeAvatarSettings = () => { closed = true; preparation++; clearCrop(); imageController.abort(); card.remove(); };
    const hint = node('p', '选图后拖动和缩放，确认裁剪后预览，点击保存才上传。原图 ≤4 MiB、4096 × 4096，输出128 × 128 PNG ≤64 KiB。', 'lobby-hint'); hint.setAttribute('role', 'status');
    const failure = error => { if (valid()) { report(error); hint.textContent = status.textContent; } };
    const show = avatar => { const wrap = createAvatarNode(doc, avatar, endpoint); preview.replaceChildren(wrap); return wrap; };
    const showCurrent = () => { const serial = preparation, wrap = show(data.user.avatar); if (data.user.avatar.kind === 'custom') waitForAvatarImage(wrap, { signal: imageController.signal }).catch(error => { if (serial === preparation) failure(error); }); };
    card.append(node('strong', '个人头像设置'), preview, choices);
    for (const presetId of AVATAR_PRESETS) { const pick = button(presetId, () => { if (!valid() || busy) return; preparation++; clearCrop(); selection = { kind: 'preset', presetId }; save.disabled = false; show(selection); hint.textContent = '已预览预设头像，点击保存后生效'; }); const canvas = node('canvas'); drawAvatar(canvas, presetId); pick.prepend(canvas); choices.append(pick); }
    const file = node('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp'; file.setAttribute('aria-label', '上传头像图片');
    file.onchange = async () => {
      if (!valid() || busy || !file.files?.[0]) return;
      const serial = ++preparation; clearCrop(); selection = null; save.disabled = true; hint.textContent = '正在本地解码图片…';
      try {
        const source = await decodeAvatarSource(file.files[0], doc);
        if (!valid() || serial !== preparation) { source.close(); return; }
        crop = createAvatarCrop(doc, source, {
          confirm: result => { if (!valid() || serial !== preparation) return; selection = { kind: 'custom', pngBase64: result.pngBase64 }; preview.replaceChildren(result.preview); clearCrop(); save.disabled = false; hint.textContent = '裁剪已确认，仅本地预览；点击保存才上传'; },
          cancel: () => { if (!valid() || serial !== preparation) return; preparation++; clearCrop(); selection = null; save.disabled = true; showCurrent(); hint.textContent = '已取消裁剪，未上传'; }, fail: failure,
        });
        card.insertBefore(crop.root, file); hint.textContent = '拖动图片，调整缩放后确认裁剪；可重置或取消';
      } catch (error) { if (valid() && serial === preparation) failure(error); }
      finally { if (valid() && serial === preparation) file.value = ''; }
    };
    const save = button('保存头像', async () => {
      if (!valid() || busy || !selection) return;
      busy = true; save.disabled = file.disabled = true; hint.textContent = '正在上传并等待服务器确认…';
      const submitted = selection;
      try {
        const result = await request('/profile/avatar', { body: submitted, avatarRequest: true });
        if (!valid()) return;
        const avatar = result.user?.avatar;
        if (!avatar || avatar.kind !== submitted.kind || (submitted.presetId && avatar.presetId !== submitted.presetId)) throw Error('头像未获服务一致确认，请升级服务后重试');
        user = result.user; data.user = result.user; persist();
        for (const rows of histories.values()) for (const message of rows) if (String(message.user?.id ?? message.userId) === String(user.id)) message.user = { ...message.user, avatar };
        updateChatLog(roomId);
        const wrap = show(avatar); hint.textContent = '服务器已确认，正在加载保存后的头像…';
        if (avatar.kind === 'custom') await waitForAvatarImage(wrap, { signal: imageController.signal });
        if (!valid()) return;
        selection = null; hint.textContent = status.textContent = '头像已保存，保存后的图像已加载';
      } catch (error) { failure(error); }
      finally { busy = false; if (valid()) { file.disabled = false; save.disabled = !selection; } }
    }); save.disabled = true;
    const reset = button('删除上传头像 / 恢复默认', () => { if (!valid() || busy) return; preparation++; clearCrop(); selection = { kind: 'preset' }; save.disabled = false; show(selection); hint.textContent = '已预览默认头像，点击保存后生效'; });
    card.append(file, hint, save, reset, button('关闭头像设置', () => { avatarOperation++; closeAvatarSettings(); })); content.append(card); showCurrent();
  }
  function collaboration() { const panel = editor?.collaboration; if (!panel?.client?.connect || !panel?.client?.leave || typeof panel.confirmJoin !== 'function') throw Error('此宿主缺少原生协作接口，请更新宿主'); return panel; }
  const profile = panel => ({ name: nickname || user?.nickname || '游客', color: /^#[0-9a-f]{6}$/i.test(panel.color?.value ?? '') ? panel.color.value : '#64dba5' });
  const watchedClients = new WeakMap();
  let ownedCollaboration;
  // Native connect/leave define a new logical session. A transport reconnect
  // (including its hello/token updates) does not call these client methods.
  function watchClient(client) {
    let watch = watchedClients.get(client);
    if (!watch) {
      if (typeof api.patch !== 'function') throw Error('此宿主无法安全追踪原生协作连接，请更新宿主');
      watch = { sequence: 0 };
      const restore = [];
      try {
        for (const key of ['connect', 'leave']) restore.push(api.patch(client, key, original => {
          const wrapped = function(...args) {
            if (this === client) watch.sequence++;
            return original.apply(this, args);
          };
          watch[key] = wrapped; return wrapped;
        }));
      } catch (error) { for (const undo of restore.reverse()) undo(); throw error; }
      watchedClients.set(client, watch);
      cleanups.push(() => { for (const undo of restore.reverse()) undo(); });
    }
    return watch;
  }
  const watching = (client, watch) => !!watch && client.connect === watch.connect && client.leave === watch.leave;
  const nativeSnapshot = client => [client.room, client.server, client.active, client.ready, client.token, watchedClients.get(client)?.sequence];
  const nativeUnchanged = (panel, client, snapshot) => editor?.collaboration === panel && panel.client === client && nativeSnapshot(client).every((value, index) => value === snapshot[index]);
  const ownsConnection = entry => !!entry && editor?.collaboration === entry.panel && entry.panel.client === entry.client &&
    entry.client.active && entry.client.server === entry.server && entry.client.transport === entry.transport &&
    watching(entry.client, entry.watch) && entry.watch.sequence === entry.sequence;
  function leaveOwnedCollaboration() {
    const entry = ownedCollaboration; ownedCollaboration = undefined;
    if (!ownsConnection(entry)) {
      if (entry?.client.active && entry.watch.sequence === entry.sequence) {
        (api.notify ?? editor?.notify)?.('协作连接身份已变化，未自动断开，请在原生协作面板检查连接。', 'warning');
      }
      return;
    }
    try { entry.client.leave(); (api.notify ?? editor?.notify)?.('已退出由此大厅建立的谱面协作。', 'info'); }
    catch { (api.notify ?? editor?.notify)?.('未能自动确认退出本大厅的谱面协作，请在原生协作面板检查连接。', 'warning'); }
  }
  function connectOwned(panel, client, server, invitation, creationKey) {
    const watch = watchClient(client);
    if (!watching(client, watch)) throw Error('原生协作接口已改变，请重新启用大厅');
    const previousSequence = watch.sequence;
    if (client.active) {
      client.leave();
      if (disposed || client.active || watch.sequence !== previousSequence + 1 || !watching(client, watch) || editor?.collaboration !== panel || panel.client !== client) {
        throw Error('原生协作状态已改变，请重试');
      }
    }
    const entry = { panel, client, server, transport: client.transport, watch, sequence: watch.sequence + 1 };
    ownedCollaboration = entry;
    try {
      client.connect(server, profile(panel), invitation, creationKey);
      if (!ownsConnection(entry)) throw Error('原生协作连接已结束或已更换');
      return entry;
    } catch (error) {
      if (ownedCollaboration === entry) leaveOwnedCollaboration();
      throw error;
    }
  }
  const confirmAssetSync = (joining = false) => globalThis.confirm?.(
    `素材同步授权 · ${joining ? '加入' : '创建'}谱面协作\n\n接收服务器：${endpoint.collab}\n媒体服务：${endpoint.origin}/collab/media/（宿主可能使用该服务验证的本地传输地址）\n\n房间启用素材同步时，宿主可能自动向该服务器发送协作工程素材库内符合限制的文件名、大小和哈希，并上传服务器缺少的文件内容，包括当前谱面未引用或尚未公开的本地音频、曲绘和其他图片。${joining ? '加入后若成为房主，也可能自动上传。' : ''}这不需要再点击“分享素材”。\n\n同意本次可能的自动素材上传并继续？取消不会${joining ? '加入' : '创建'}协作。`) ?? false;
  function shareableClient() {
    const client = collaboration().client;
    if (!user || !client.ready || !client.active || client.server !== endpoint.collab || !client.room || !client.token) throw Error('请先创建谱面协作，并等待连接就绪');
    return client;
  }
  async function createCollaboration() {
    if (createBusy || inviteBusy || !user) return;
    const panel = collaboration(), client = panel.client;
    if (!editor.hasDocument || editor.session?.largeDocument || editor.session?.largeMode || editor.largeMode || editor.session?.large) throw Error('请先打开可协作的普通谱面');
    const watch = watchClient(client);
    const sourceSession=editor.session,sourceChart=editor.session?.chart;
    const snapshot = nativeSnapshot(client), current = generation, operation = ++inviteOperation;
    const sourceMatches = () => editor.session===sourceSession && editor.session?.chart===sourceChart && editor.hasDocument &&
      !(editor.session?.largeDocument||editor.session?.largeMode||editor.largeMode||editor.session?.large);
    const valid = () => !disposed && Boolean(user) && current === generation && operation === inviteOperation;
    createBusy = true; renderCollaboration();
    let creationSecret = '';
    try {
      if (client.active && !(await globalThis.confirm?.('当前已有谱面协作，是否退出并创建新的谱面协作？'))) return;
      if (!valid() || !(await confirmAssetSync())) return;
      if (!valid()) return;
      const validateSource = () => {
        if (!sourceMatches()) throw Error('谱面已变化，请重新创建谱面协作');
        if (!watching(client, watch) || !nativeUnchanged(panel, client, snapshot)) throw Error('原生协作状态已改变，请重试');
      };
      validateSource();
      // Not every host exposes the local repository or its sync capability to mods.
      if (!(await globalThis.confirm?.(
        `版本历史同步授权 · 创建谱面协作\n\n接收服务器：${endpoint.collab}\n\n如果当前谱面有本地版本历史，且服务器启用了房间同步、新房间还没有版本文档，宿主可能在你成为房主后自动复制并向该服务器发布整个本地版本库，无需再次确认。发送范围包括历史谱面快照、仅保留在历史中的旧素材、其他分支、暂存快照（stash）和提交记录中的提交者邮箱。\n\n同意本次可能的自动历史同步并继续？取消不会创建新房间，也不会退出当前协作。`))) return;
      if (!valid()) return;
      validateSource();
      const ticket = await request('/collaboration/ticket', { body: {} });
      if (!valid()) return;
      validateSource();
      if (typeof ticket.creationKey !== 'string' || !ticket.creationKey) throw Error('协作创建票据无效');
      creationSecret = ticket.creationKey; operationSecrets.add(creationSecret);
      const entry = connectOwned(panel, client, endpoint.collab, null, creationSecret);
      renderCollaboration(); await waitForLobbyCollaboration(client, { signal: lifetime.signal, matches: () => ownsConnection(entry) });
      if (valid()) collaborationStatus.textContent = status.textContent = '谱面协作已创建，可复制邀请或发到当前聊天';
    } catch (error) { throw Error(safeMessage(error)); }
    finally { operationSecrets.delete(creationSecret); creationSecret = ''; if (operation === inviteOperation) { createBusy = false; renderCollaboration(); } }
  }
  async function copyInvite() {
    if (inviteBusy || createBusy) return;
    const client = shareableClient();
    if (!globalThis.navigator?.clipboard?.writeText) throw Error('无法访问剪贴板，请检查剪贴板权限');
    const invite = { server: client.server, room: client.room, token: client.token };
    await globalThis.navigator.clipboard.writeText('rpenext:' + encodeURIComponent(JSON.stringify(invite)));
    if (!disposed) collaborationStatus.textContent = status.textContent = '协作邀请已复制；含加入凭据，需房主审批，请只分享给可信的人';
  }
  async function sendInvite() {
    if (disposed || inviteBusy || createBusy) return;
    const client = shareableClient(), nativePanel = editor.collaboration;
    const id = roomId, target = rooms.joined.find(room => room.id === id);
    if (!id || !target) throw Error('请先选择一个已加入的聊天房间');
    const current = generation, currentRoom = roomGeneration, authToken = token, account = user.id;
    const chatName = room => String(room.name || '未命名聊天室').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 120);
    const name = chatName(target), snapshot = nativeSnapshot(client), session = editor.session;
    const [nativeRoom, server, , , nativeToken] = snapshot;
    const operation = ++inviteOperation;
    inviteBusy = true;
    try {
      if (!(await globalThis.confirm?.(`将谱面协作邀请发送到聊天室「${name}」（ID：${id}）？该聊天室的成员可看到邀请并申请加入。`))) return;
      const joined = rooms.joined.find(room => room.id === id);
      if (disposed || current !== generation || operation !== inviteOperation || token !== authToken || user?.id !== account) return;
      if (locked() || id !== roomId || currentRoom !== roomGeneration || !joined || chatName(joined) !== name ||
          editor.session !== session || editor.collaboration !== nativePanel || !nativeUnchanged(nativePanel, client, snapshot)) {
        throw Error('聊天室或谱面协作状态已改变，请重新发送邀请');
      }
      const data = await request('/rooms/' + encodeURIComponent(id) + '/invites', { body: { server, room: nativeRoom, token: nativeToken } });
      if (!disposed && current === generation && operation === inviteOperation && id === roomId) receive(data.message ?? data);
    } finally { if (operation === inviteOperation) inviteBusy = false; }
  }
  async function joinInvitation(invite, redeem = false) {
    if (inviteBusy || createBusy || !user) return;
    const panel = collaboration(), client = panel.client, watch = watchClient(client), snapshot = nativeSnapshot(client), current = generation;
    const sourceSession = editor.session, sourceChart = editor.session?.chart;
    const currentConnection = () => editor.session === sourceSession && editor.session?.chart === sourceChart && watching(client, watch) && nativeUnchanged(panel, client, snapshot);
    const warning = '加入协作会同步并替换当前谱面' + (client.active ? '，并退出当前协作' : '') + '，请先保存未保存的修改。' + (invite.noExpiry ? '此原生邀请未设置到期时间。' : '') + '是否继续？';
    const operation = ++inviteOperation; inviteBusy = true;
    const valid = () => !disposed && Boolean(user) && current === generation && operation === inviteOperation;
    let joining = false;
    try {
      if (!(await globalThis.confirm?.(warning)) || !valid() || !(await confirmAssetSync(true)) || !valid()) return;
      if (!currentConnection()) throw Error('谱面或原生协作状态已改变，请重试');
      const response = redeem ? await request('/collaboration/redeem', { body: { inviteId: invite.id } }) : invite;
      if (!valid()) return;
      const redeemed = response.invite ?? response;
      const validate = () => validateLobbyInvite(redeemed.noExpiry ? { ...redeemed, expiresAt: Number.MAX_SAFE_INTEGER } : redeemed, endpoint);
      validate();
      panel.confirmJoin(async () => {
        if (!valid() || locked()) return;
        if (!currentConnection()) { report(Error('谱面或原生协作状态已改变，请重试'), true); return; }
        joining = true; inviteBusy = true;
        let invitationSecret;
        try {
          const data = validate();
          invitationSecret = data.token; operationSecrets.add(invitationSecret);
          const entry = connectOwned(panel, client, data.server, { room: data.room, token: data.token });
          renderCollaboration(); await waitForLobbyCollaboration(client, { signal: lifetime.signal, matches: () => ownsConnection(entry) });
        } catch (error) { if (valid()) report(error, true); }
        finally { operationSecrets.delete(invitationSecret); if (operation === inviteOperation) { inviteBusy = false; renderCollaboration(); } }
      });
    } finally { if (!joining && operation === inviteOperation) inviteBusy = false; }
  }
  async function acceptInvite(invite) {
    if (!invite || typeof invite.id !== 'string' || !invite.id) throw Error('协作邀请无效、已过期或来自其他服务器');
    return joinInvitation(invite, true);
  }
  let drag = null;
  on(header, 'pointerdown', event => { if (event.button !== 0 || event.target.closest('button,input,select,a') || locked()) return; const rect = panel.getBoundingClientRect(); drag = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top }; try { header.setPointerCapture?.(event.pointerId); } catch {} event.preventDefault(); event.stopPropagation(); });
  on(header, 'pointermove', event => { if (!drag || event.pointerId !== drag.id) return; panel.style.left = Math.max(0, Math.min((globalThis.innerWidth || 800) - panel.offsetWidth, event.clientX - drag.x)) + 'px'; panel.style.top = Math.max(0, Math.min((globalThis.innerHeight || 600) - panel.offsetHeight, event.clientY - drag.y)) + 'px'; panel.style.right = panel.style.bottom = 'auto'; });
  const endDrag = () => { const id = drag?.id; drag = null; if (id != null) try { header.releasePointerCapture?.(id); } catch {} }; on(header, 'pointerup', endDrag); on(header, 'pointercancel', endDrag); on(header, 'lostpointercapture', endDrag); cleanups.push(endDrag);
  renderCollaboration(); render(); if (typeof savedAuth?.token === 'string' && savedAuth.user?.id) { token = savedAuth.token; user = savedAuth.user; render(); connectSocket(); refreshRooms().catch(report); }
  function dispose() { if (disposed) return; disposed = true; invalidate(); lifetime.abort(); leaveOwnedCollaboration(); for (const cleanup of cleanups) cleanup(); style.remove(); toggle.remove(); panel.remove(); collaborationWindow.remove(); operationSecrets.clear(); installations.delete(doc); api.signal?.removeEventListener('abort', dispose); }
  installations.set(doc, dispose); api.signal?.addEventListener('abort', dispose, { once: true }); if (api.signal?.aborted) dispose();
  return dispose;
}
