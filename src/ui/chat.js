/* Room chat, the same in all five games. The people in an online room talk to each other here.
 * Bots never do: the server takes a line only from a seated person, and nothing on this page
 * writes one for a bot.
 *
 * One element holds the whole chat and sits in one of two places. In the lobby it is part of the
 * lobby dialog (a slot the dialog leaves for it, #chat-slot). At the table it is a dock in the
 * corner: a Chat button that opens a small window over the table. The dialogs are redrawn as
 * text, so whenever the slot comes or goes the element is moved, with whatever was being typed.
 *
 * Each game's net.js feeds it: bind() once, enter()/leave() with the room, hear() with the lines
 * the server sends, room() with each view, and last() for the line to ask after. */
(function (root) {
  'use strict';
  const BH = (root.BH = root.BH || {});
  const Chat = (BH.Chat = {});
  const doc = root.document;

  const MAX = 240;   // characters in one line (the server cuts at the same length)
  const KEEP = 80;   // lines kept on the page (the room remembers as many)
  const ICON = '<svg class="ic sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v10.5h-8.5L7 20v-4H4Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const S = {
    host: null,     // what the game's net.js gave bind(): say(text, id), color(name), toast(msg)
    on: false,      // sitting in a room
    code: '',
    lines: [],      // { n, name, color, text, t, mine }, oldest first
    seen: 0,        // the last line this person has had in front of them
    primed: false,  // the lines already there when we sat down have arrived (they are not news)
    out: null,      // the line on its way to the server: { id, text }
    failed: null,   // the last line that was not answered: { id, text }. Sent again, it keeps its mark,
                    // so a line the server did take (only the answer was lost) is never said twice
    others: 0,      // other people in the room
    open: false,    // the dock's window
    mode: 'dock',   // or 'slot': inside the lobby dialog
    typing: false,  // the cursor is in the box (kept through a move of the element)
    gap: 0,         // how far the list is scrolled up from its foot (an element that is moved forgets)
    note: '',       // why the last line was not sent
  };
  let el = null;    // the elements, made when a room is first entered

  // ------------------------------------------------------------ what the game tells us
  Chat.bind = function (host) { S.host = host; };
  Chat.last = () => (S.on && S.lines.length ? S.lines[S.lines.length - 1].n : 0);
  Chat.enter = function (code) {
    Object.assign(S, { on: true, code: String(code || ''), lines: [], seen: 0, primed: false, out: null, failed: null, others: 0, open: false, note: '', typing: false, gap: 0 });
    build();
    el.input.value = '';
    el.root.hidden = false;
    place();
    draw(true);
  };
  Chat.leave = function () {
    if (!S.on) return;
    Object.assign(S, { on: false, code: '', lines: [], seen: 0, primed: false, out: null, failed: null, open: false, note: '', typing: false, gap: 0 });
    if (!el) return;
    el.input.value = '';
    el.root.hidden = true;
    place();
    draw(false);
  };
  // lines from the server, in any order and possibly ones we hold already
  Chat.hear = function (list) {
    if (!S.on || !Array.isArray(list)) return;
    const first = !S.primed;
    S.primed = true;
    const fresh = [];
    for (const m of list) {
      if (!m || !Number.isInteger(m.n) || typeof m.text !== 'string' || S.lines.some((x) => x.n === m.n)) continue;
      const line = { n: m.n, name: String(m.name || 'Player'), color: String(m.color || ''), text: m.text, t: Number(m.t) || 0, mine: !!m.mine };
      S.lines.push(line);
      fresh.push(line);
    }
    if (!fresh.length) { if (first) draw(false); return; }
    S.lines.sort((a, b) => a.n - b.n);
    if (S.lines.length > KEEP) S.lines.splice(0, S.lines.length - KEEP);
    const mine = fresh.some((m) => m.mine);
    // our own line can come round by the poll before the answer to the request that sent it
    if (S.out && fresh.some((m) => m.mine && m.text === S.out.text)) S.out = null;
    // ... or after we gave up on that answer: the line is said, so it leaves the box and the note goes
    if (S.failed && fresh.some((m) => m.mine && m.text === S.failed.text)) {
      if (el && tidy(el.input.value) === S.failed.text) el.input.value = '';
      S.failed = null;
      S.note = '';
    }
    const news = first ? [] : fresh.filter((m) => !m.mine).sort((a, b) => a.n - b.n);
    if (first || mine || !news.length || visible()) S.seen = Math.max(S.seen, Chat.last());
    draw(mine);
    // said while the chat was out of sight: a toast names the newest line, the button counts them
    if (news.length && !visible() && S.host && S.host.toast) {
      const m = news[news.length - 1];
      const text = m.text.length > 90 ? m.text.slice(0, 88).trimEnd() + '…' : m.text;
      S.host.toast(m.name + ': ' + text + (news.length > 1 ? ' (+' + (news.length - 1) + ' more)' : ''));
    }
  };
  // a view of the room: how many other people are in it
  Chat.room = function (view) {
    if (!S.on || !view || !Array.isArray(view.seats)) return;
    const n = view.seats.filter((s, i) => s && s.kind === 'human' && i !== view.you).length;
    if (n !== S.others) { S.others = n; draw(false); }
  };
  // for tests and the curious
  Chat.state = S;

  // ------------------------------------------------------------ the elements
  function build() {
    if (el) return;
    const rootEl = doc.createElement('div');
    rootEl.className = 'chat dock';
    rootEl.id = 'chat';
    rootEl.hidden = true;
    rootEl.innerHTML =
      `<button type="button" class="chat-fab" id="chat-fab" data-chat="open" aria-expanded="false" aria-controls="chat-box">${ICON}<span>Chat</span><b class="chat-count" hidden></b></button>` +
      `<section class="chat-box" id="chat-box" aria-label="Room chat">` +
      `<header class="chat-head"><h2>Chat</h2><span class="chat-sub muted"></span>` +
      `<button type="button" class="x" data-chat="close" aria-label="Close the chat" title="Close the chat">×</button></header>` +
      `<ul class="chat-list" id="chat-list" role="log" aria-live="polite" aria-label="Messages" tabindex="0"></ul>` +
      `<p class="chat-note" id="chat-note" role="alert" hidden></p>` +
      `<form class="chat-form" id="chat-form" autocomplete="off" novalidate>` +
      `<input type="text" id="chat-in" maxlength="${MAX}" placeholder="Write to the room" aria-label="Write to the room" autocomplete="off" enterkeyhint="send">` +
      `<button type="submit" class="btn primary" id="chat-send">Send</button></form></section>`;
    const q = (s) => rootEl.querySelector(s);
    el = { root: rootEl, fab: q('.chat-fab'), count: q('.chat-count'), box: q('.chat-box'), sub: q('.chat-sub'), list: q('.chat-list'), note: q('.chat-note'), form: q('.chat-form'), input: q('#chat-in'), send: q('#chat-send') };
    doc.body.appendChild(rootEl);

    // Nothing typed or clicked in here is the table's business: its shortcuts (R to roll, Escape
    // to drop a build) and its click handling never see it.
    rootEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const b = ev.target.closest('[data-chat]');
      if (!b) return;
      if (b.dataset.chat === 'open') open(true);
      else if (b.dataset.chat === 'close') close(true);
    });
    const typed = (ev) => { if (ev.target === el.input) ev.stopPropagation(); };
    rootEl.addEventListener('keydown', (ev) => {
      typed(ev);
      if (ev.key === 'Escape' && S.mode === 'dock' && S.open) { ev.preventDefault(); ev.stopPropagation(); close(true); }
    });
    rootEl.addEventListener('keyup', typed);
    rootEl.addEventListener('keypress', typed);
    rootEl.addEventListener('input', (ev) => { ev.stopPropagation(); if (S.note) { S.note = ''; drawNote(); } });
    rootEl.addEventListener('change', (ev) => ev.stopPropagation());
    rootEl.addEventListener('focusin', (ev) => { if (ev.target === el.input) S.typing = true; });
    // An element taken out of the page loses the cursor without the person having left it (some
    // browsers say so while it is still in the page, some never do). So the cursor counts as gone
    // only if, a moment later, the chat is still in the page and the cursor is elsewhere.
    rootEl.addEventListener('focusout', (ev) => {
      if (ev.target !== el.input) return;
      Promise.resolve().then(() => { if (rootEl.isConnected && doc.activeElement !== el.input) S.typing = false; });
    });
    el.form.addEventListener('submit', (ev) => { ev.preventDefault(); send(); });
    el.list.addEventListener('scroll', () => { if (rootEl.isConnected && el.list.clientHeight) S.gap = el.list.scrollHeight - el.list.scrollTop - el.list.clientHeight; }, { passive: true });

    // the lobby dialog is redrawn as text: follow its slot in and out
    const modal = doc.getElementById('modal-root');
    if (modal && root.MutationObserver) new root.MutationObserver(() => { place(); look(); }).observe(modal, { childList: true });
    doc.addEventListener('visibilitychange', look);
    root.addEventListener('focus', look);
    // the lobby dialog scrolls: the lines count as read once they come into view
    let queued = false;
    doc.addEventListener('scroll', () => {
      if (queued || !S.on || S.mode !== 'slot' || S.seen >= Chat.last()) return;
      queued = true;
      (root.requestAnimationFrame || root.setTimeout)(() => { queued = false; look(); });
    }, true);
    // a phone's keyboard covers the foot of the screen: keep the open window above it
    const vv = root.visualViewport;
    if (vv) {
      const fit = () => {
        const lift = vv.scale > 1.01 ? 0 : Math.max(0, root.innerHeight - vv.height - vv.offsetTop); // the keyboard, not a pinch
        rootEl.style.setProperty('--chat-lift', lift > 40 ? Math.round(lift) + 'px' : '0px');
        rootEl.style.setProperty('--chat-room', Math.round(vv.height) + 'px');
      };
      vv.addEventListener('resize', fit);
      vv.addEventListener('scroll', fit);
      fit();
    }
  }

  // Puts the element where it belongs: in the lobby's slot when there is one, otherwise docked.
  function place() {
    if (!el) return;
    const slot = S.on ? doc.getElementById('chat-slot') : null;
    const home = slot || doc.body;
    const mode = slot ? 'slot' : 'dock';
    if (el.root.parentNode === home && S.mode === mode) return;
    const typing = S.typing, a = el.input.selectionStart, b = el.input.selectionEnd;
    const gap = S.gap;
    // someone in the middle of a line when the game starts goes on writing at the table; for
    // everyone else the chat waits behind its button
    const midLine = typing && !!el.input.value.trim();
    if (mode === 'dock' && S.mode === 'slot') S.open = midLine;
    S.mode = mode;
    el.root.classList.toggle('slot', mode === 'slot');
    el.root.classList.toggle('dock', mode === 'dock');
    home.appendChild(el.root);
    drawFrame();
    el.list.scrollTop = Math.max(0, el.list.scrollHeight - el.list.clientHeight - gap);
    S.gap = gap;
    if (typing && (mode === 'slot' || S.open)) {
      try { el.input.focus({ preventScroll: true }); el.input.setSelectionRange(a, b); } catch (err) { /* the box is not on screen */ }
      // the lobby keeps its place when it is redrawn; if it ever does not, the box being typed in comes back into sight
      const body = mode === 'slot' ? el.root.closest('.dlg-body') : null;
      if (body) {
        const r = el.input.getBoundingClientRect(), d = body.getBoundingClientRect();
        if (r.bottom > d.bottom || r.top < d.top) { try { el.input.scrollIntoView({ block: 'nearest' }); } catch (err) { /* stays where it is */ } }
      }
    }
    S.typing = doc.activeElement === el.input;
  }

  // ------------------------------------------------------------ drawing
  const atFoot = () => S.gap < 28;
  const toFoot = () => { el.list.scrollTop = el.list.scrollHeight; S.gap = 0; };
  const unread = () => S.lines.filter((m) => m.n > S.seen && !m.mine).length;
  // is the list in front of the person right now?
  function visible() {
    if (!el || !S.on || doc.hidden || !el.root.isConnected) return false;
    if (S.mode === 'dock') return S.open && !doc.querySelector('#modal-root .scrim'); // a dialog covers the dock
    const a = el.list.getBoundingClientRect();
    const body = el.root.closest('.dlg-body');
    const b = body ? body.getBoundingClientRect() : { top: 0, bottom: root.innerHeight };
    return a.height > 0 && a.bottom > b.top + 24 && a.top < b.bottom - 24;
  }
  // the person may have just seen the newest lines
  function look() {
    if (!el || !S.on) return;
    if (S.seen < Chat.last() && visible()) S.seen = Chat.last();
    drawFrame();
  }
  const clock = (t) => { try { return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (err) { return ''; } };
  function lineEl(m, pending) {
    const li = doc.createElement('li');
    li.className = 'chat-line' + (m.mine ? ' chat-own' : '') + (pending ? ' pending' : ''); // not `mine`: that is the table's own-holdings column
    const dot = doc.createElement('span');
    dot.className = 'pdot';
    const who = doc.createElement('b');
    who.className = 'chat-who';
    who.textContent = m.name;
    const text = doc.createElement('span');
    text.className = 'chat-text';
    text.textContent = m.text;
    const fill = S.host && S.host.color ? S.host.color(m.color) : '';
    if (fill) li.style.setProperty('--pc', fill);
    if (m.t) li.title = clock(m.t);
    if (pending) li.setAttribute('aria-busy', 'true');
    else li.dataset.n = String(m.n);
    li.append(dot, who, doc.createTextNode(' '), text);
    return li;
  }
  // the button, the header and the note under the list
  function drawFrame() {
    if (!el) return;
    const n = unread();
    const isOpen = S.mode === 'dock' && S.open;
    el.root.classList.toggle('open', isOpen);
    el.fab.hidden = S.mode !== 'dock' || S.open;
    el.fab.classList.toggle('new', n > 0);
    el.fab.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    el.fab.setAttribute('aria-label', n ? 'Chat, ' + n + (n === 1 ? ' new message' : ' new messages') : 'Chat');
    el.count.hidden = !n;
    el.count.textContent = n > 99 ? '99+' : String(n);
    el.sub.textContent = S.code ? 'Room ' + S.code : '';
    drawNote();
  }
  function drawNote() {
    if (!el) return;
    el.note.hidden = !S.note;
    el.note.textContent = S.note;
    el.send.disabled = !!S.out;
  }
  // The list is added to, not rebuilt: a screen reader then reads out the new line and no more.
  let shown = []; // the numbers of the lines in the list, in order
  function draw(toEnd) {
    if (!el) return;
    const pinned = toEnd || atFoot();
    const want = S.lines.map((m) => m.n);
    for (const x of Array.from(el.list.children)) if (!x.dataset.n) x.remove(); // the line on its way, the empty note
    // lines only ever leave at the top and arrive at the foot; anything else starts the list again
    const kept = shown.filter((n) => want.includes(n));
    const from = shown.length - kept.length;
    const inOrder = shown.slice(from).every((n, i) => n === kept[i]) && kept.every((n, i) => n === want[i]);
    if (!inOrder) { el.list.replaceChildren(); shown = []; }
    else {
      for (let i = 0; i < from; i++) el.list.firstElementChild.remove();
      shown = kept;
    }
    for (const m of S.lines.slice(shown.length)) { el.list.appendChild(lineEl(m, false)); shown.push(m.n); }
    if (S.out) el.list.appendChild(lineEl({ name: S.out.name, color: S.out.color, text: S.out.text, t: 0, mine: true }, true));
    if (!S.lines.length && !S.out) {
      const li = doc.createElement('li');
      li.className = 'chat-empty';
      li.textContent = S.others
        ? 'Nothing said yet. Everyone in the room reads what you write here. Bots do not chat.'
        : 'Nobody else is in the room yet. What you write here is waiting for friends when they join. Bots do not chat.';
      el.list.appendChild(li);
    }
    if (pinned) toFoot();
    drawFrame();
  }

  // ------------------------------------------------------------ the dock
  function open(focus) {
    if (!S.on || S.mode !== 'dock') return;
    S.open = true;
    S.seen = Chat.last();
    drawFrame();
    toFoot();
    // on a touch screen the box is not focused for you: that would raise the keyboard over the lines
    const touch = !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches);
    if (focus && !touch) { try { el.input.focus({ preventScroll: true }); } catch (err) { /* nothing to focus */ } }
  }
  function close(focus) {
    S.open = false;
    drawFrame();
    if (focus && S.mode === 'dock') { try { el.fab.focus({ preventScroll: true }); } catch (err) { /* nothing to focus */ } }
  }
  Chat.open = () => open(true);
  Chat.close = () => close(false);

  // ------------------------------------------------------------ sending
  const tidy = (s) => Array.from(String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, MAX).join('').trim();
  const mark = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  // The line shows at once, greyed, and takes its place when the server has it. If it does not
  // get through it goes back into the box with the reason under the list.
  function send() {
    if (!S.on || S.out || !S.host || !S.host.say) return;
    const text = tidy(el.input.value);
    if (!text) { el.input.value = ''; return; }
    const room = S.code;
    const me = S.host.me ? S.host.me() : null;
    const id = S.failed && S.failed.text === text ? S.failed.id : mark();
    const out = (S.out = { id, text, name: (me && me.name) || 'You', color: (me && me.color) || '' });
    S.note = '';
    el.input.value = '';
    draw(true);
    let p;
    try { p = Promise.resolve(S.host.say(text, out.id)); } catch (err) { p = Promise.resolve(null); }
    p.then((r) => {
      if (!S.on || S.code !== room) return; // left the room meanwhile
      const waiting = S.out === out; // false once the line has come round by the poll
      if (waiting) S.out = null;
      if (r && r.ok) {
        if (S.failed && S.failed.id === out.id) S.failed = null;
        if (waiting) draw(true);
        Chat.hear(r.chat);
        return;
      }
      if (!waiting) return;
      S.failed = { id: out.id, text };
      if (!el.input.value) el.input.value = text;
      S.note = (r && r.error) || 'That was not sent. Check your connection and try again.';
      draw(true);
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
