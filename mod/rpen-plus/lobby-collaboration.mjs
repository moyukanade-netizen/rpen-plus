// The lobby owns the interaction. Only the existing editor client owns the session.
export function installLobbyCollaboration({ editor, endpoint, node, button, request, receive,
  validateLobbyInvite, parseLobbyInvitation, root, status, context, show }) {
  const project = node('h3'), summary = node('p', '', 'lobby-hint');
  const actions = node('div', '', 'lobby-collaboration-actions');
  const prompt = node('section', '', 'collab-confirm'), feedback = node('p', '', 'collab-feedback');
  const hint = node('p', '', 'lobby-hint'), requests = node('div', '', 'collab-requests');
  const memberHeading = node('strong', '协作成员'), members = node('ul', '', 'lobby-members');
  feedback.setAttribute('role', 'status');
  prompt.hidden = true;
  root.append(project, summary, requests, actions, prompt, feedback, hint, memberHeading, members);
  let watched = null, memberKey = '', requestKey = '', pending = null, connecting = '', stopped = false;
  let stopHandshake = () => {};
  const opened = () => editor.hasDocument && !editor.home;
  const client = () => opened() ? editor.collaboration?.client : null;
  const ready = c => !!(c?.active && c.ready);
  const owner = c => ready(c) && !!c.id && c.id === c.host;
  const available = () => !stopped && !context().disposed && context().open;
  const chartName = () => editor.chart?.META?.name || editor.chartName || '未命名谱面';
  function say(text = '', failed = false) {
    feedback.textContent = text;
    feedback.setAttribute('data-failed', String(failed));
  }
  function control(key, label, run, primary = false) {
    const el = button(label, () => {
      if (el.disabled || el.hidden || stopped || context().disposed) return;
      return run();
    });
    el.setAttribute('data-collab-action', key);
    if (primary) el.className = 'collab-primary';
    return el;
  }
  function reset() {
    const previous = pending;
    pending = null;
    previous?.controller.abort();
    if (previous?.input) previous.input.value = '';
    prompt.replaceChildren(); prompt.hidden = true; say();
  }
  function observe(c) {
    if (c === watched) return;
    watched?.removeEventListener?.('change', render);
    watched = c; memberKey = requestKey = ''; connecting = '';
    watched?.addEventListener?.('change', render);
  }
  // Never infer who can join from a chat message. Recheck the selected room,
  // editor and native connection both after I/O and inside the host's save guard.
  function current(p) {
    const now = context(), c = client();
    if (!available() || pending !== p || p.controller.signal.aborted || !c || p.c !== c ||
      p.generation !== now.generation || p.roomId !== now.room?.id || p.roomGeneration !== now.roomGeneration ||
      p.session !== editor.session || p.library !== editor.libraryProject?.id || p.account !== now.user?.id) return false;
    if (p.kind === 'leave') return c.active && p.nativeRoom === c.room && p.nativeId === c.id;
    if (p.kind === 'share') return owner(c) && c.server === endpoint.collab && p.nativeRoom === c.room &&
      p.nativeId === c.id && p.invitation === c.token && p.roomName === now.room?.name;
    return !c.active && p.chart === editor.chart && !editor.session?.largeDocument;
  }
  function check(p) {
    if (current(p)) return true;
    if (pending === p) { reset(); render(); say('谱面、房间或登录状态已变化，请重新操作。', true); }
    return false;
  }
  function message(kind) {
    return ({ create: '创建失败，请检查大厅连接后重试。', join: '邀请已失效或无法加入，请向房主索取新邀请。',
      share: '未确认发送成功，请检查房间消息和发言权限。', leave: '未能退出，请检查协作连接。' })[kind];
  }
  // RPENext 0.14 keeps active=true when the first socket is closed before
  // welcome. Only detach this specific failed attempt, never a resumed session.
  function watchHandshake(c, kind) {
    stopHandshake();
    const transport = c.transport, socket = transport?.socket, session = c.session;
    if (!socket?.addEventListener || !transport?.addEventListener || c.authoritative || ready(c)) return;
    const clear = () => {
      socket.removeEventListener('close', closed);
      transport.removeEventListener('message', received);
      if (stopHandshake === clear) stopHandshake = () => {};
    };
    const received = ({detail}) => {
      if (transport.socket !== socket || detail?.type === 'welcome') clear();
    };
    const closed = () => {
      clear();
      if (stopped || context().disposed || editor.collaboration?.client !== c || !c.active ||
          c.transport !== transport || transport.socket !== socket || transport.hello?.resume ||
          c.authoritative || c.queue?.length || c.session !== session || session?.collaboration !== c) return;
      connecting = '';
      c.leave();
      if (available()) say(kind === 'join' ? '申请未通过或连接已断开。可以重新申请。' : '创建失败，连接已断开。请重试。',true);
    };
    stopHandshake = clear;
    socket.addEventListener('close', closed, {once:true});
    transport.addEventListener('message', received);
  }
  function connect(p, invite, key = '') {
    if (!check(p)) return;
    const host = editor.collaboration;
    if (editor.interactionBusy || (invite ? host.join : host.create)?.disabled ||
      (invite && (p.deadline <= Date.now() || editor.libraryProject?.cloud === true))) {
      reset(); render(); say('当前无法连接，请检查谱面状态或重新获取邀请。', true); return;
    }
    const profile = { name: String(context().user?.nickname || host.name?.value || '谱师').trim().slice(0, 32),
      color: /^#[0-9a-f]{6}$/i.test(host.color?.value) ? host.color.value : '#64dba5' };
    reset(); connecting = p.kind;
    try {
      p.c.connect(endpoint.collab, profile, invite, key);
      watchHandshake(p.c, p.kind);
      render();
    } catch { connecting = ''; render(); say(message(p.kind), true); }
  }
  function canInvite(c) {
    return ready(c) && c.server === endpoint.collab && typeof c.token === 'string' && !!c.token &&
      c.token.length <= 2048 && typeof c.room === 'string' && /^[\w-]{1,128}$/.test(c.room);
  }
  async function submit(p) {
    if (p.busy || !check(p)) return;
    const { c, kind } = p;
    p.busy = true; p.ok.disabled = true;
    if (p.input) p.input.disabled = true;
    p.ok.textContent = ({create:'正在创建…', share:'正在发送…', join:'正在验证…', leave:'正在退出…'})[kind];
    say();
    const post = (path, body) => request(path, {body, signal:p.controller.signal});
    try {
      if (kind === 'create') {
        const ticket = await post('/collaboration/ticket', {});
        if (!check(p)) return;
        if (typeof ticket.creationKey !== 'string' || !ticket.creationKey.trim() || !(ticket.expiresAt > Date.now())) throw Error();
        connect(p, null, ticket.creationKey);
      } else if (kind === 'share') {
        if (!canInvite(c) || !p.roomId) throw Error();
        const data = await post('/rooms/' + encodeURIComponent(p.roomId) + '/invites',
          {server:endpoint.collab, room:c.room, token:c.token});
        if (!check(p)) return;
        const sent = data.message ?? data;
        if (String(sent.roomId) !== p.roomId || !sent.invite?.id || sent.invite.room !== c.room ||
          sent.invite.server !== endpoint.collab || !(sent.invite.expiresAt > Date.now())) throw Error();
        reset(); receive(sent); render(); say(`已发送到「${p.roomName}」，可在这里审批加入申请。`);
      } else if (kind === 'join') {
        let invite;
        if (p.card) {
          if (p.card.expiresAt <= Date.now()) throw Error();
          const data = await post('/collaboration/redeem', {inviteId:p.card.id});
          if (!check(p)) return;
          invite = validateLobbyInvite(data, endpoint);
          if (invite.room !== p.card.room) throw Error();
          p.deadline = Math.min(p.card.expiresAt, Number(data.expiresAt));
          if (!Number.isFinite(p.deadline)) throw Error();
        } else {
          const parsed = parseLobbyInvitation(p.input.value, endpoint);
          p.deadline = parsed.expiresAt ?? Infinity;
          invite = {server:parsed.server, room:parsed.room, token:parsed.token};
        }
        if (!check(p)) return;
        const host = editor.collaboration;
        if (typeof host.confirmJoin !== 'function' || editor.libraryProject?.cloud === true) throw Error();
        // guardReplace may return immediately and invoke its callback later.
        const attempt = ++p.attempt;
        p.ok.textContent = '等待确认…';
        host.confirmJoin(() => {
          if (p.attempt === attempt && check(p)) connect(p, invite);
        });
        if (pending === p) say('请在编辑器中确认是否替换当前谱面。');
      } else if (kind === 'leave') {
        if (c.queue?.length) { reset(); render(); say('还有待同步的修改，请同步完成后再退出。', true); return; }
        reset(); stopHandshake(); connecting = ''; c.leave(); render();
      }
    } catch {
      if (pending === p && available()) { reset(); render(); say(message(kind), true); }
    } finally {
      if (pending === p) {
        p.busy = false; p.ok.disabled = false; p.ok.textContent = p.label;
        if (p.input) p.input.disabled = false;
      }
    }
  }
  function begin(kind, card, sender) {
    if (!available() || pending?.busy) return;
    const c = client(), {room, generation, roomGeneration, user} = context();
    if (!c) { say('先在编辑器打开谱面，再试一次。', true); return; }
    if (kind !== 'leave' && !user) { say('请先登录大厅，也可以使用游客身份。', true); return; }
    if (kind === 'share' && (!owner(c) || !canInvite(c) || !room)) { say('请先连接协作并选择聊天房间。', true); return; }
    if (['create','join'].includes(kind) && (c.active || editor.session?.largeDocument || typeof c.connect !== 'function')) {
      say(c.active ? '请先退出当前协作，再加入其他房间。' : '请使用支持协作的普通谱面。', true); return;
    }
    if (card && (!room || room.id !== card.roomId || !(card.expiresAt > Date.now()))) { say(message('join'),true); return; }
    reset();
    const p = pending = { kind, card, c, generation, roomGeneration, roomId:room?.id, roomName:room?.name,
      account:user?.id, session:editor.session, library:editor.libraryProject?.id, chart:editor.chart,
      nativeRoom:c.room, nativeId:c.id, invitation:kind === 'share' ? c.token : null,
      controller:new AbortController(), attempt:0 };
    let title, detail;
    if (kind === 'create') {
      title = `用「${chartName()}」创建协作房间？`;
      detail = `将当前谱面（可能包含版本历史）发送至 ${endpoint.collab}。不会自动发送音乐、图片或邀请。`;
      p.label = '确认创建';
    } else if (kind === 'share') {
      title = `分享至「${room.name}」？`;
      detail = `聊天房间 ID：${room.id}。${room.id === 'lobby' ? '这是公共大厅。' : ''}房间成员可获取邀请并申请加入，仍需你批准。邀请卡有效期 10 分钟。`;
      p.label = '发送邀请卡';
    } else if (kind === 'join') {
      title = card ? `申请加入「${sender}」分享的协作？` : '粘贴协作邀请';
      detail = `房主批准后，联机谱面将替换当前打开的「${chartName()}」。请先保存修改。仅连接 ${endpoint.collab}。`;
      p.label = '确认加入';
    } else {
      title = ready(c) ? '退出当前协作？' : '断开当前连接？';
      detail = (owner(c) ? '你是房主，退出会影响其他成员的同步。' : '退出协作不会离开聊天房间。') + (c.authoritative ? '退出会清空协作撤销记录。' : '');
      p.label = '确认退出';
    }
    prompt.append(node('strong',title),node('p',detail));
    if (kind === 'join' && !card) {
      p.input = node('input'); p.input.type = 'password'; p.input.autocomplete = 'off'; p.input.maxLength = 12000;
      p.input.placeholder = '粘贴 rpenext: 邀请'; p.input.setAttribute('aria-label','协作邀请');
      p.input.oninput = () => { p.attempt++; }; prompt.append(p.input);
    }
    const row = node('div','','lobby-collaboration-actions');
    p.ok = control('confirm-'+kind, p.label, () => submit(p), true);
    const cancel = control('cancel','取消',() => { if (pending === p) { reset(); render(); } });
    row.append(p.ok,cancel); prompt.append(row); prompt.hidden = false;
    actions.hidden = true; hint.hidden = true;
    (p.input ?? cancel).focus?.({preventScroll:true});
    prompt.scrollIntoView?.({block:'nearest'});
  }
  const create = control('create','创建协作房间',()=>begin('create'),true);
  const paste = control('paste','粘贴邀请加入',()=>begin('join'));
  const share = control('share','分享至当前房间',()=>begin('share'),true);
  const copy = control('copy','复制邀请',async()=>{
    const c = client();
    if (!available() || !canInvite(c) || !owner(c)) return;
    try {
      const invitation = {server:c.server,room:c.room,token:c.token};
      await globalThis.navigator.clipboard.writeText('rpenext:'+encodeURIComponent(JSON.stringify(invitation)));
      if (available() && client() === c && c.room === invitation.room) say('已复制原生邀请，仅分享给信任的人。');
    } catch { if (available()) say('无法写入剪贴板，请检查权限或直接分享邀请卡。',true); }
  });
  const leave = control('leave','退出协作',()=>begin('leave'));
  actions.append(create,paste,share,copy,leave);
  // Keep only the visible message window, never retain invitation tokens here.
  const cards = new Map();
  let expiryTimer;
  function clearCards() {
    clearTimeout(expiryTimer); cards.clear();
  }
  function refreshCards() {
    clearTimeout(expiryTimer);
    let next = Infinity;
    const now = Date.now(), active = !!client()?.active;
    for (const [el,info] of cards) {
      const expired = info.expiresAt <= now, view = info.mine || active;
      el.disabled = expired;
      el.textContent = expired ? '邀请已过期' : view ? '查看当前协作' : '申请加入';
      el.setAttribute('data-collab-action', view ? 'view' : 'join');
      if (!expired) next = Math.min(next, info.expiresAt);
    }
    if (Number.isFinite(next)) {
      expiryTimer = setTimeout(refreshCards, Math.min(next-now+1, 2147483647));
      expiryTimer.unref?.();
    }
  }
  function card(message, mine, name) {
    const box = node('div','','lobby-invitation');
    const {id, server, room, expiresAt} = message.invite;
    const roomId = String(message.roomId);
    const valid = typeof id === 'string' && /^[\w-]{1,128}$/.test(id) && server === endpoint.collab &&
      typeof room === 'string' && /^[\w-]{1,128}$/.test(room) && Number.isFinite(expiresAt);
    box.append(node('strong','谱面协作邀请'));
    if (!valid || expiresAt <= Date.now()) {
      box.append(node('span',valid ? '邀请已过期，请房主重新分享。' : '邀请不可用，请房主重新分享。'));
    } else {
      const info = {id, room, expiresAt, roomId};
      const expiry = new Date(expiresAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
      const action = control(mine?'view':'join',mine?'查看协作':'申请加入',()=>{
        if (!cards.has(action) || context().room?.id !== roomId) return;
        show(); if (!mine && !client()?.active) begin('join',info,name);
      },!mine);
      cards.set(action,{mine,expiresAt});
      box.append(node('span',`有效至 ${expiry} · 需房主批准`), action);
    }
    return box;
  }
  function renderRequests(c) {
    const waiting = owner(c) && Array.isArray(c.requests) ? c.requests : [];
    const key = JSON.stringify([c?.room,c?.id,waiting.map(r=>[r.request,r.profile?.name])]);
    if (key === requestKey) return;
    requestKey = key; requests.replaceChildren();
    if (!waiting.length) return;
    requests.append(node('strong',`加入申请（${waiting.length}）`));
    const sessionRoom = c.room, myId = c.id;
    for (const r of waiting) {
      const row = node('div','','collab-request');
      const decide = allow => {
        if (!available() || client() !== c || !owner(c) || c.room !== sessionRoom || c.id !== myId ||
          !c.requests.some(x=>x.request===r.request)) return;
        try { c.approve(r.request, allow); render(); }
        catch { say('审批未发送，请检查连接后重试。',true); }
      };
      row.append(node('span',r.profile?.name || '成员'),control('approve','同意',()=>decide(true),true),control('reject','拒绝',()=>decide(false)));
      requests.append(row);
    }
  }
  function render() {
    if (cards.size) refreshCards();
    if (!available()) { reset(); observe(null); return; }
    const c = client(), {user,room} = context(); observe(c);
    if (pending && !current(pending)) { reset(); say('谱面或房间已变化，请重新操作。',true); }
    const active = !!c?.active, connected = ready(c), mine = owner(c);
    const people = active && Array.isArray(c.members) ? c.members : [];
    if (connecting && !active) { say('协作连接已结束，请检查网络或联系房主后重试。', true); connecting = ''; }
    if (connected) connecting = '';
    status.textContent = !opened() ? '未打开谱面' : !c ? '当前版本未提供原生协作' : connected ? (mine?'已连接 · 我是房主':'已连接') :
      active ? (connecting === 'join' ? '正在申请加入，等待房主批准' : c.state || '正在连接') : '未连接';
    project.textContent = opened() ? chartName() : '打开谱面后可以开始协作';
    summary.textContent = active ? `在线 ${people.filter(m=>m.online).length} / ${people.length} 人 · 待同步 ${c.queue?.length??0} 项${c.requests?.length?' · 待审批 '+c.requests.length+' 人':''}` :
      !user ? '请先登录大厅，或以游客身份进入。' : `协作身份：${user.nickname} · ${endpoint.origin}`;
    actions.hidden = !!pending || !c;
    create.hidden = paste.hidden = active || !c;
    create.disabled = !user || !!editor.session?.largeDocument || !c?.connect || !!editor.collaboration?.create?.disabled;
    paste.disabled = !user || !!editor.session?.largeDocument || !c?.connect || !editor.collaboration?.confirmJoin || !!editor.collaboration?.join?.disabled;
    share.hidden = copy.hidden = !mine;
    share.disabled = !room || !user || !canInvite(c); copy.disabled = !canInvite(c);
    leave.hidden = !active || !c?.leave; leave.textContent = connected ? '退出协作' : '断开连接';
    hint.hidden = !!pending;
    hint.textContent = !active ? (editor.session?.largeDocument ? '大谱模式不支持协作。' : '已有邀请？也可以直接点击聊天中的邀请卡。') :
      mine && !canInvite(c) ? '此协作与当前大厅服务器不匹配，无法在这里分享。' :
      mine && !room ? '先在大厅选择聊天房间，或复制邀请发给队友。' :
      mine ? `分享目标：${room.name}。关闭面板不会退出协作。` : '关闭面板不会退出协作。';
    renderRequests(c);
    memberHeading.hidden = members.hidden = !people.length;
    const key = JSON.stringify(people.map(m=>[m.id,m.name,m.host,m.online,m.id===c.id]));
    if (key !== memberKey) {
      memberKey = key;
      members.replaceChildren(...people.map(m=>{
        const line = node('li'); line.setAttribute('data-online',String(!!m.online));
        line.append(node('span',`${m.name??'成员'}${m.id===c.id?'（我）':''}`),node('small',`${m.host?'房主 · ':''}${m.online?'在线':'离线'}`)); return line;
      }));
    }
  }
  return { render, reset, card, clearCards, refreshCards, dispose() { stopped = true; clearCards(); stopHandshake(); reset(); observe(null); } };
}
