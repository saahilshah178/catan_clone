/* Corsair Reach — online play: the room transport, the sync loop that keeps this browser on the
 * server's position, and the dialogs for getting into a room and running it. The server owns an
 * online game: nothing in here ever applies a move to a view, it only asks and redraws.
 * The same rooms serve Cities & Knights (src/ui/net.js) and Saltwind Isles (src/sf/ui/net.js); every
 * request says which game it plays, and a code from another game sends the player to that game's page. */
(function (root) {
  'use strict';
  const EP = root.EP;
  const E = () => EP.E;
  const Art = EP.Art, Board = EP.Board, U = EP.UI;
  const ui = U.ui, net = U.net, esc = U.esc, btn = U.btn, ACT = U.ACT, store = U.store;
  const $ = (s) => document.querySelector(s);
  const Net = (EP.Net = {});
  const Chat = root.BH.Chat; // the room chat, shared by every game (src/ui/chat.js)

  const GAME = 'explorers';
  const KEY = 'corsair.room';          // { code, token, seat, name }: this browser's seat, kept across reloads
  const ENDPOINT = '/api/room';
  const HOLD = 15;                     // seconds the server may hold a poll open
  const STALL = 4000;                  // a bot left waiting this long gets a nudge from anyone
  const LEVEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  const PAGES = { cities: 'cities.html', seafarers: 'seafarers.html', classic: 'classic.html', traders: 'traders.html' }; // where a room of another game is played
  const TARGETS = [12, 13, 14, 15, 16, 17, 18, 19, 20];
  const SEATS = [4, 5, 6, 7, 8];       // players in a room (5 and 6 play the extension, 7 and 8 this game's own 7-8 box)
  const NOT_SET_UP = 'Online play is not set up on this server yet.';
  const UNREACHABLE = 'Could not reach the server. Check your connection and try again.';
  const cleanCode = (s) => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  const cleanName = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 14);

  Object.assign(net, {
    token: null, seat: -1, name: '', vAt: 0, satAt: 0, beatAt: 0, fails: 0, lost: false,
    polling: false, pollId: 0, pollTimer: null, pollAbort: null, plain: false, quick: 0,
    ticking: false, tickTimer: null, copied: false, showLink: false, copyTimer: null,
  });

  // ------------------------------------------------------------ transport
  const lostReply = (status) => ({ ok: false, reason: 'network', status: status || 0, error: UNREACHABLE });
  // one JSON request; always resolves, to the server's answer or to a `network` failure
  function request(body, ms) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => { if (ctl) ctl.abort(); }, ms || 12000);
    let p;
    try {
      p = fetch(ENDPOINT, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ game: GAME, chat: Chat.last() }, body)),
        cache: 'no-store', signal: ctl ? ctl.signal : undefined,
      }).then(
        (res) => res.json().then((j) => (j && typeof j === 'object' ? j : lostReply(res.status)), () => lostReply(res.status)),
        () => lostReply(0)
      );
    } catch (err) {
      p = Promise.resolve(lostReply(0));
    }
    p = p.then((j) => { clearTimeout(timer); return j; });
    p.abort = () => { if (ctl) ctl.abort(); };
    return p;
  }
  // 'forbidden' means the seat is gone, as does a room that no longer exists ('host_only' is the
  // separate answer for a request only the host may make). A room of another game is no seat here either.
  const isOut = (op, r) => r.reason === 'not_found' || r.reason === 'forbidden' || r.reason === 'wrong_game';
  const QUIET = { ok: false, quiet: true };

  // The people in the room talk through the chat every game shares (src/ui/chat.js). A line goes
  // straight to the server and never waits for a move: it is not part of the game. Bots do not chat.
  Chat.bind({
    say(text, id) {
      if (!net.on) return Promise.resolve(null);
      const room = net.code;
      return request({ op: 'say', code: net.code, token: net.token, text, id }).then((r) => {
        if (!net.on || net.code !== room) return null;
        if (!r.ok && isOut('say', r)) { quit(r); return null; }
        return r;
      });
    },
    color: (c) => (Art.COLORS[c] || Art.COLORS.crimson).fill,
    me: () => (net.view && net.view.seats[net.view.you]) || null,
    toast: (msg) => U.toast(msg, ''),
  });

  // A request the player made that must not be sent twice: input is blocked until it is answered.
  function call(body) {
    if (ui.busy || !net.on) return Promise.resolve(QUIET);
    const room = net.code;
    U.setBusy(true);
    return request(Object.assign({ code: net.code, token: net.token }, body)).then((r) => {
      U.setBusy(false);
      if (!net.on || net.code !== room) return QUIET;
      if (r.ok) { if (r.view) take(r.view); return r; }
      if (isOut(body.op, r)) { quit(r); return QUIET; }
      return r;
    });
  }
  // A lobby setting (a seat, an option, a name). These only ever set a value, so they are sent
  // without blocking and the newest view wins.
  function set(body) {
    if (!net.on) return Promise.resolve(QUIET);
    const room = net.code;
    return request(Object.assign({ code: net.code, token: net.token }, body)).then((r) => {
      if (!net.on || net.code !== room) return QUIET;
      if (r.ok) { if (r.view) take(r.view); return r; }
      if (isOut(body.op, r)) { quit(r); return QUIET; }
      refused(r);
      return r;
    });
  }
  function refused(r) {
    if (r.quiet) return;
    U.toast(r.error || 'That did not go through. Try again.', 'err');
    if (r.reason === 'host_only') pollIn(0); // perhaps the host changed: look again
    U.freshModal(); // put the controls back to what the server holds
    U.render();
  }
  const op = (body) => call(body).then((r) => { if (!r.ok) refused(r); return r; });

  Net.act = function (a) {
    return call({ op: 'act', action: a }).then((r) => {
      if (r.ok) return true;
      if (!r.quiet) U.toast(r.error || 'That did not go through. Try again.', 'err');
      U.render();
      return false;
    });
  };
  // resolves to { hint } for the position on screen, or null if there is nothing to show
  Net.hint = function () {
    const v0 = net.view ? net.view.v : -1;
    return call({ op: 'hint' }).then((r) => {
      if (!r.ok) { if (!r.quiet) U.toast(r.error || UNREACHABLE, 'err'); return null; }
      return net.on && net.view && net.view.v === v0 ? { hint: r.hint || null } : null; // the table moved on while we asked
    });
  };

  // ------------------------------------------------------------ views
  // Every answer that carries a view comes through here. Only a newer version is taken.
  function take(view) {
    if (!net.on || !view || view.code !== net.code) return false;
    Chat.hear(view.chat); // lines are told apart by their number, so even a stale view may bring some
    if (net.view && view.v <= net.v) return false;
    const prev = net.view;
    // most views carry no presence for people (it is only read with a heartbeat): keep what we knew
    view.seats.forEach((s, i) => {
      if (s.online !== undefined) return;
      const was = prev && prev.seats[i];
      s.online = s.kind !== 'human' || !was || was.kind !== 'human' || was.online !== false;
    });
    net.view = view;
    net.v = view.v;
    Chat.room(view);
    net.vAt = Date.now();
    net.seat = view.you;
    if (view.state) {
      const old = prev && prev.state;
      U.state = view.state;
      U.me = view.you;
      // a table we have not seen before: its log is history, not news
      if (!old || old.artSeed !== view.state.artSeed || view.state.seq < old.seq) U.resetUi();
      U.changed();
    } else {
      // the lobby: whatever table was on screen stays there as a backdrop
      if (!prev || prev.state) Object.assign(ui, { modal: null, mode: null, hint: null, trade: null, peek: false, sel: null });
      U.render();
      Net.plan();
    }
    // the seating is drawn when a game starts: a reload should ask for the seat we hold now
    if (prev && prev.you !== view.you) store.set(KEY, { code: net.code, token: net.token, seat: view.you, name: net.name });
    return true;
  }
  function presence(list) {
    const v = net.view;
    if (!v) return;
    let moved = false;
    v.seats.forEach((s, i) => {
      const on = s.kind === 'human' ? !!list[i] : true;
      if (s.online !== on) { s.online = on; moved = true; }
    });
    if (moved) { U.render(); Net.plan(); }
  }

  // ------------------------------------------------------------ sync loop
  const playing = (v) => !!(v && v.phase === 'playing' && v.state && v.state.phase !== 'over');
  const myMove = () => playing(net.view) && E().decision(net.view.state).player === net.view.you;
  function pollDelay() {
    if (net.fails) return Math.min(8000, 500 * Math.pow(2, net.fails)); // 1 s, 2 s, 4 s, then 8 s
    if (document.hidden) return 5000;
    if (net.plain) return myMove() ? 2500 : 1000;
    return 150;
  }
  function pollIn(ms) {
    clearTimeout(net.pollTimer);
    if (net.on) net.pollTimer = setTimeout(poll, ms);
  }
  // forget the poll in flight (the tab went to the background, or we left the room)
  function dropPoll() {
    net.pollId++;
    net.polling = false;
    clearTimeout(net.pollTimer);
    if (net.pollAbort) { const stop = net.pollAbort; net.pollAbort = null; stop(); }
  }
  // One poll in flight at a time. In the foreground the server holds it until the room changes,
  // so news arrives at once. A background tab, or a server that does not hold, is asked on a timer.
  function poll() {
    if (!net.on || net.polling) return;
    const id = ++net.pollId, room = net.code, t0 = Date.now();
    const held = !document.hidden && !net.plain;
    const body = { op: 'poll', code: net.code, token: net.token, since: net.v, seat: net.seat };
    if (held) body.wait = HOLD;
    if (t0 - net.beatAt >= 9500) body.beat = true; // the heartbeat that keeps our seat "online" (and fetches presence)
    net.polling = true;
    const req = request(body, held ? 30000 : 8000);
    net.pollAbort = req.abort;
    req.then((r) => {
      if (id !== net.pollId) return;
      net.polling = false;
      net.pollAbort = null;
      if (!net.on || net.code !== room) return;
      if (r.ok) {
        if (body.beat) net.beatAt = t0;
        net.fails = 0;
        setLost(false);
        if (held && r.same) {
          // three quick "nothing new" answers in a row: this server is not holding polls
          if (Date.now() - t0 >= 1000) net.quick = 0;
          else if (++net.quick >= 3) net.plain = true;
        }
        if (r.view) take(r.view);
        else {
          // only the chat moved: nothing is redrawn, and the next poll waits on the new version
          if (r.chat) { Chat.hear(r.chat); if (Number.isInteger(r.v) && r.v > net.v) net.v = r.v; }
          if (r.online) presence(r.online);
        }
      } else if (isOut('poll', r)) {
        quit(r);
        return;
      } else {
        net.fails++;
        setLost(true);
      }
      pollIn(pollDelay());
    });
  }
  function setLost(on) {
    if (net.lost === on) return;
    net.lost = on;
    const el = $('#netnote');
    if (el) el.hidden = !on;
    if (net.on && !net.view) U.render(); // the "rejoining" dialog says what is going on
  }

  // ------------------------------------------------------------ bots
  // A bot-run seat moves only when a client asks. The first connected person paces the bots with
  // their Rival pace setting; everybody else steps in when the table has stood still for 4 s.
  // Dialogs do not pause this: other people are waiting.
  const botWaiting = (v) => playing(v) && v.seats[E().decision(v.state).player].kind !== 'human';
  Net.plan = function () {
    clearTimeout(net.tickTimer);
    const v = net.view;
    if (!net.on || !botWaiting(v)) return;
    const lead = v.seats.findIndex((s, i) => s.kind === 'human' && (s.online || i === v.you)) === v.you;
    const wait = lead ? U.pace(E().decision(v.state)) : STALL;
    net.tickTimer = setTimeout(() => tick(lead), Math.max(0, net.vAt + wait - Date.now()));
  };
  function tick(lead) {
    if (!net.on || net.ticking || !botWaiting(net.view)) return;
    const room = net.code;
    const body = { op: 'tick', code: net.code, token: net.token, since: net.v };
    if (lead && U.settings.speed === 'instant') body.n = 5;
    net.ticking = true;
    request(body).then((r) => {
      net.ticking = false;
      if (!net.on || net.code !== room) return;
      if (r.ok && r.view && take(r.view)) return; // the redraw has planned the next one
      if (!r.ok && isOut('tick', r)) { quit(r); return; }
      // nothing moved here (somebody else got there first, or no answer): look again shortly
      clearTimeout(net.tickTimer);
      net.tickTimer = setTimeout(Net.plan, r.ok && r.view ? 0 : 1500);
    });
  }

  // ------------------------------------------------------------ in and out of a room
  function query() {
    try {
      const q = new URLSearchParams(location.search);
      return { room: cleanCode(q.get('room')), game: q.get('game') || '', name: cleanName(q.get('name')) };
    } catch (err) {
      return { room: '', game: '', name: '' };
    }
  }
  function dropQuery() {
    try {
      if (/[?&](room|game|name)=/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash);
    } catch (err) { /* the address stays as it is */ }
  }
  // a room of another game: open it on that game's page, invite form filled in
  function goPlay(game, code, name) {
    const page = PAGES[game];
    if (!page || !code) return false;
    location.assign(page + '?room=' + encodeURIComponent(code) + '&game=' + game + (name ? '&name=' + encodeURIComponent(name) : ''));
    return true;
  }
  function sit(code, token, seat, name) {
    clearTimeout(ui.timer);
    dropPoll();
    clearTimeout(net.tickTimer);
    if (!net.on) net.solo = U.state; // the solo game stays saved and comes back when we leave
    Object.assign(net, {
      on: true, code, token, seat, name, view: null, v: -1, vAt: Date.now(), satAt: Date.now(), beatAt: 0, fails: 0,
      plain: false, quick: 0, ticking: false, copied: false, showLink: false,
    });
    Object.assign(ui, { modal: null, mode: null, hint: null, trade: null, peek: false, sel: null });
    setLost(false);
    Chat.enter(code);
  }
  // after a successful create or join
  function enter(r, name) {
    const old = store.get(KEY);
    if (old && old.code && old.token && old.code !== r.code) request({ op: 'leave', code: old.code, token: old.token }, 6000);
    sit(r.code, r.token, r.seat, name);
    net.beatAt = Date.now(); // creating or joining counted as a heartbeat
    store.set(KEY, { code: r.code, token: r.token, seat: r.seat, name });
    dropQuery();
    if (!take(r.view)) U.render();
    pollIn(150);
  }
  // a reload: the stored seat asks for the whole table again
  function resume(s) {
    sit(s.code, s.token, s.seat, s.name || U.settings.name);
    dropQuery();
    U.render();
    pollIn(0);
    setTimeout(() => { if (net.on && !net.view) U.render(); }, 650); // still nothing: say so, and offer a way out
  }
  // back to the solo game, for whatever reason
  function exit(msg, kind) {
    dropPoll();
    clearTimeout(net.tickTimer);
    clearTimeout(net.copyTimer);
    const st = net.solo || store.get(U.SAVE);
    Object.assign(net, { on: false, solo: null, view: null, v: -1, code: null, token: null, seat: -1, ticking: false });
    store.del(KEY);
    setLost(false);
    Chat.leave();
    U.setBusy(false);
    if (U.playable(st)) {
      U.state = st;
      if (!st.log) st.log = [];
      U.me = 0;
      U.resetUi();
      U.render();
      U.schedule();
    } else {
      U.newGame();
    }
    if (msg) U.toast(msg, kind || '');
  }
  // the server says we no longer sit in this room
  function quit(r) {
    exit(r.reason === 'not_found' ? 'That room does not exist any more. You are back in your solo game.'
      : 'You are no longer seated in that room. You are back in your solo game.', 'warn');
  }
  Net.leave = function (then) {
    if (!net.on) { if (then) then(); return; }
    const code = net.code, token = net.token;
    U.setBusy(true);
    request({ op: 'leave', code, token }, 6000).then(() => {
      U.setBusy(false);
      if (net.on && net.code === code) exit('You left room ' + code + '.');
      if (then) then();
    });
  };

  Net.boot = function () {
    const s = store.get(KEY);
    const q = query();
    // an invite to a room of another game that came here: on to its own page
    if (q.room && q.game && q.game !== GAME && goPlay(q.game, q.room, q.name)) return;
    const seated = !!(s && typeof s.code === 'string' && typeof s.token === 'string' && Number.isInteger(s.seat));
    if (seated && (!q.room || q.room === s.code)) { resume(s); return; }
    if (q.room) {
      // an invite link: straight to the join form with the code filled in
      clearTimeout(ui.timer);
      ui.modal = { type: 'online', name: q.name || U.settings.name, code: q.room, err: '', invited: true };
      U.render();
    }
  };

  // ------------------------------------------------------------ dialogs
  const link = () => location.origin + location.pathname + '?room=' + net.code + '&game=' + GAME;

  function codeBlock() {
    return (
      `<div class="roomcode"><div class="rc-main"><span class="dlg-label">Room code</span>` +
      `<strong class="rc-code" id="room-code">${esc(net.code)}</strong></div>` +
      `<div class="rc-share">${btn(net.copied ? 'Link copied' : 'Copy invite link', 'room-copy', net.copied ? 'on' : '')}` +
      `<span class="muted">Friends open the link, or choose Play online and type the code.</span></div>` +
      (net.showLink ? `<label class="field rc-linkrow"><span>Copy this link</span><input id="rc-link" type="text" readonly value="${esc(link())}"></label>` : '') +
      `</div>`
    );
  }

  function seatsHTML(v, lobby) {
    const host = v.host === v.you;
    const taken = v.seats.filter((s, i) => s.kind === 'human' && i !== v.you).map((s) => s.color);
    const opt = (val, label, cur) => `<option value="${val}"${val === cur ? ' selected' : ''}>${label}</option>`;
    return `<ul class="seats">` + v.seats.map((s, i) => {
      const c = Art.COLORS[s.color] || Art.COLORS.crimson;
      const mine = i === v.you;
      const tags = [];
      if (mine) tags.push('<span class="tag you">You</span>');
      if (i === v.host) tags.push('<span class="tag gold">Host</span>');
      if (s.kind === 'open') tags.push('<span class="tag">Open seat</span>');
      if (s.kind === 'bot') tags.push(`<span class="tag">${LEVEL[s.level] || 'Medium'} bot</span>`);
      if (s.kind === 'open' && !lobby) tags.push(`<span class="tag">${LEVEL[s.level] || 'Medium'} bot plays for now</span>`);
      if (s.kind === 'human' && !mine) tags.push(s.online ? '<span class="tag good">online</span>' : '<span class="tag bad">offline</span>');
      let who;
      if (mine) who = `<input id="lb-name" class="seat-edit" type="text" maxlength="14" value="${esc(s.name)}" autocomplete="off" aria-label="Your name" title="Your name: type to change it">`;
      else if (s.kind === 'open' && lobby) who = `<span class="seat-name muted">Waiting for a player</span>`;
      else who = `<span class="seat-name">${esc(s.name)}</span>`;
      let ctl = '';
      if (mine && lobby) {
        ctl = `<div class="seat-ctl swatches" role="group" aria-label="Your colour">` + Object.keys(Art.COLORS).map((k) => {
          const gone = taken.includes(k);
          return `<button class="swatch small${s.color === k ? ' on' : ''}" data-act="lobby-color" data-c="${k}" style="--pc:${Art.COLORS[k].fill}" ` +
            `title="${Art.COLORS[k].name}${gone ? ': taken by another player' : ''}" aria-label="${Art.COLORS[k].name}"${gone ? ' disabled' : ''}></button>`;
        }).join('') + `</div>`;
      } else if (!mine && host) {
        const person = s.kind === 'human';
        const cur = person ? '' : s.kind === 'open' ? 'open' : 'bot:' + (s.level || 'medium');
        ctl = `<label class="seat-ctl"><span>${person ? 'Replace ' + esc(s.name) + ' with' : 'This seat is'}</span>` +
          `<select data-seatsel="${i}" id="seat-sel-${i}">` + (person ? opt('', esc(s.name) + ' stays', cur) : '') +
          opt('open', person ? 'An open seat' : 'Open seat', cur) + opt('bot:easy', person ? 'An easy bot' : 'Easy bot', cur) +
          opt('bot:medium', person ? 'A medium bot' : 'Medium bot', cur) + opt('bot:hard', person ? 'A hard bot' : 'Hard bot', cur) + `</select></label>`;
      }
      return `<li class="seat${mine ? ' own' : ''}" data-seat="${i}" style="--pc:${c.fill}"><span class="pdot"></span>` +
        `<div class="seat-who">${who}<span class="seat-tags">${tags.join('')}</span></div>${ctl}</li>`;
    }).join('') + `</ul>`;
  }

  // the chart the server dealt for these options (drawn once per deal and points to win)
  const chartCache = { id: null, svg: '', vb: '0 0 100 70' };
  function chartHTML(v) {
    const pv = v.preview;
    if (!pv || !pv.hexes) return '';
    // the points to win are printed on the chart, and may change without a new deal
    const id = pv.deal + ':' + v.opts.target;
    if (chartCache.id !== id) {
      let svg = '', vb = '0 0 100 70';
      const chart = Object.assign({}, pv, { target: v.opts.target || pv.target });
      try { vb = Board.viewBox(chart).str; svg = Board.render(chart, {}); } catch (err) { console.error(err); svg = ''; }
      Object.assign(chartCache, { id, svg, vb });
    }
    const host = v.host === v.you;
    return `<div class="ng-preview lobby-chart"><svg viewBox="${chartCache.vb}" class="preview-board ep-preview" id="lobby-chart" role="img" aria-label="The chart this game will be played on">${chartCache.svg}</svg>` +
      `<div class="quick">${host ? btn('Deal again', 'lobby-redeal', 'small') : ''}<span class="muted">This is the chart you will play on. Parrot hexes and Goose hexes stay unexplored until a ship gets there.</span></div></div>`;
  }

  function optsHTML(v) {
    const host = v.host === v.you, o = v.opts;
    const lock = host ? '' : ' disabled';
    const check = (k, label, small) => `<label class="check"><input type="checkbox" id="ro-${k}" data-ropt="${k}"${o[k] ? ' checked' : ''}${lock}><span><strong>${label}</strong>${small ? `<small>${small}</small>` : ''}</span></label>`;
    const n = v.seats.length;
    const big = n >= 5, huge = n >= 7;
    // 4 to 8 seats: the server adds or drops the last seats and deals the chart for that many
    const count = `<div class="field"><span>Players</span><div class="seg" role="group" aria-label="Number of players">` +
      SEATS.map((k) => btn(String(k), 'lobby-players', n === k ? 'on small' : 'small', `data-n="${k}" aria-pressed="${n === k}" aria-label="${k} players" title="${k} players"` + (host ? '' : ' disabled'))).join('') + `</div>` +
      `<small class="ng-56">${huge
        ? 'Seven or eight: this game\'s own bigger chart still (no 7-8 box is in print), and the paired turn with player 2 four seats to the left.'
        : big
          ? 'Five or six: the bigger chart, and each turn a second player (three seats to the left) takes an action phase and a movement phase, trading with the supply only.'
          : 'Five to eight players get a bigger chart and a paired turn.'}</small></div>`;
    return (
      chartHTML(v) + count +
      `<div class="field"><span>The starting island</span>` +
      check('shuffleTiles', 'Shuffle the island terrain', huge ? 'Deal the 28 land hexes of the starting island at random, as the rulebook does with fewer players.' : 'The rulebook shuffles the ' + (big ? 21 : 14) + ' land hexes of the starting island.') +
      check('shuffleNumbers', 'Shuffle the island numbers', huge ? 'Off: the number discs lie where the 7-8 chart prints them.' : 'Off: the number discs lie where the rulebook prints them.') +
      check('fair', 'Keep it fair', 'No clumps of one terrain, no 6 beside an 8, and every resource gets a share of the good numbers.') + `</div>` +
      `<label class="field"><span>Points to win</span><select id="ro-target" data-ropt="target"${lock}>` +
      TARGETS.map((n) => `<option value="${n}"${o.target === n ? ' selected' : ''}>${n}${n === EP.TARGET ? ' (the rulebook)' : ''}</option>`).join('') + `</select></label>` +
      (host ? '' : `<p class="muted">Only the host can change these.</p>`)
    );
  }

  function lobbyModal(v) {
    const host = v.host === v.you;
    const people = v.seats.filter((s) => s.kind === 'human').length;
    const open = v.seats.some((s) => s.kind === 'open');
    const hostName = v.seats[v.host] ? v.seats[v.host].name : 'the host';
    const body =
      codeBlock() +
      `<div class="lobby ep-lobby"><div class="lobby-col"><p class="dlg-label">Players <b>${people}</b> of ${v.seats.length}</p>${seatsHTML(v, true)}` +
      `<p class="muted" id="lobby-order">The turn order is drawn at random when the game starts.</p><div class="chat-slot" id="chat-slot"></div></div>` +
      `<div class="lobby-col"><p class="dlg-label">Game options</p>${optsHTML(v)}</div></div>`;
    // the line that says what happens next sits beside the buttons, where it is always in view
    const next = host
      ? (open ? 'Open seats will be filled by medium bots.' : 'Every seat is taken. Start when everyone is ready.')
      : 'Waiting for ' + esc(hostName) + ' to start';
    const actions = `<span class="dlg-note" id="lobby-note" role="status">${next}</span>` + btn('How to play', 'open-rules') + btn('Leave room', 'room-leave') + (host ? btn('Start game', 'lobby-start', 'primary') : '');
    return { title: 'Room lobby', body, actions, locked: true, cls: 'wide', keepScroll: true };
  }

  // Shown in front of everything while there is no table to play at. Returns null when there
  // is a table, and false for the first moment of a rejoin, when the answer is about to arrive.
  Net.gateModal = function () {
    const v = net.view;
    if (!v) {
      if (!net.lost && Date.now() - net.satAt < 600) return false;
      return {
        title: 'Rejoining room ' + esc(net.code), locked: true,
        body: `<p role="status">${net.lost ? 'Connection lost. Retrying...' : 'Fetching the table from the server.'}</p>`,
        actions: btn('Leave room', 'room-leave'),
      };
    }
    return v.phase === 'lobby' ? lobbyModal(v) : null;
  };

  Net.roomModal = function () {
    const v = net.view;
    const host = v.host === v.you;
    const target = v.state ? v.state.target : v.opts.target;
    const body =
      codeBlock() + `<p class="muted">Playing to <strong>${esc(target)} points</strong>.</p><p class="dlg-label">Players</p>${seatsHTML(v, false)}` +
      `<p class="muted">${host
        ? 'As host you can give an absent player\'s seat to a bot, or open a bot\'s seat so a friend can join and take it over.'
        : esc(v.seats[v.host].name) + ' is the host and can change who sits where.'}</p>`;
    return { title: 'Room ' + esc(v.code), body, actions: btn('Leave room', 'room-leave') + (host ? btn('Back to lobby', 'room-rematch') : '') + btn('Close', 'close-modal', 'primary'), keepScroll: true };
  };

  Net.onlineModal = function (m) {
    const body =
      `<p>${m.invited ? 'You have been invited to a game. Pick a name and join.' : 'Explore the Reach with friends: four to eight at the table, and bots fill any empty seats.'}</p>` +
      `<label class="field"><span>Your name</span><input id="on-name" type="text" maxlength="14" value="${esc(m.name)}" autocomplete="off"></label>` +
      (m.err ? `<p class="warnline" id="on-err" role="alert">${esc(m.err)}</p>` : '') +
      `<div class="on-choices">` +
      `<div class="on-choice"><h3>Join a room</h3><label class="field"><span>Room code</span>` +
      `<input id="on-code" class="code-in" type="text" value="${esc(m.code)}" placeholder="5 letters or digits" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Room code"></label>` +
      btn('Join a room', 'on-join', m.invited ? 'primary' : '') + `</div>` +
      `<div class="on-choice"><h3>Create a room</h3><p class="muted">You get a code to share, and you choose the bots, the chart and the points to win.</p>` +
      btn('Create a room', 'on-create', m.invited ? '' : 'primary') + `</div></div>`;
    return { title: 'Play online', body, actions: btn('Cancel', 'close-modal') };
  };

  // ------------------------------------------------------------ handlers
  function readEntry() {
    const m = ui.modal;
    if (!m || m.type !== 'online') return null;
    const n = $('#on-name'), c = $('#on-code');
    if (n) m.name = cleanName(n.value) || 'Player';
    if (c) m.code = cleanCode(c.value);
    return m;
  }
  function entryError(r, joining) {
    if (r.reason === 'not_configured' || (r.reason === 'network' && (r.status === 404 || r.status === 405))) return NOT_SET_UP;
    if (r.reason === 'network') return UNREACHABLE;
    if (joining && r.reason === 'not_found') return 'No room has that code. Check it and try again.';
    return r.error || 'That did not work. Try again.';
  }
  function enterWith(body, m, joining) {
    if (ui.busy) return;
    m.err = '';
    U.setBusy(true);
    request(body).then((r) => {
      U.setBusy(false);
      if (r.ok && r.token && r.view) {
        U.settings.name = m.name;
        U.save();
        enter(r, m.name);
        return;
      }
      // the code belongs to a room of another game: play it there
      if (joining && r.reason === 'wrong_game' && goPlay(r.game, body.code, m.name)) return;
      m.err = entryError(r, joining);
      if (ui.modal === m) { U.freshModal(); U.render(); }
    });
  }
  function rename(raw) {
    const v = net.view;
    const name = cleanName(raw);
    if (!v || !name || name === v.seats[v.you].name) { U.freshModal(); U.render(); return; }
    set({ op: 'me', name }).then((r) => {
      if (!r.ok) return;
      U.settings.name = name;
      net.name = name;
      U.save();
      if (net.on) store.set(KEY, { code: net.code, token: net.token, seat: net.seat, name });
    });
  }

  Object.assign(ACT, {
    'open-online'() {
      if (!U.canOnline()) return;
      ui.mode = null;
      if (net.on) { ui.modal = { type: 'room' }; U.render(); return; }
      const typed = $('#ng-name'); // coming from the New game dialog: keep the name typed there
      if (typed) U.settings.name = cleanName(typed.value) || 'Player';
      clearTimeout(ui.timer); // the solo bots wait while this dialog is open
      const m = (ui.modal = { type: 'online', name: U.settings.name, code: '', err: '', back: ui.modal && ui.modal.type === 'new' ? ui.modal : null });
      U.render();
      // say so straight away if this server cannot host rooms
      request({ op: 'health' }, 6000).then((r) => {
        const down = (r.ok && r.configured === false) || (!r.ok && (r.reason === 'not_configured' || r.status === 404 || r.status === 405));
        if (down && ui.modal === m && !m.err) { readEntry(); m.err = NOT_SET_UP; U.freshModal(); U.render(); }
      });
    },
    'on-create'() {
      const m = readEntry(), s = U.settings;
      if (!m) return;
      // the room starts from the options of the solo New game dialog
      const opts = { target: EP.TARGET, shuffleTiles: s.shuffleTiles, shuffleNumbers: s.shuffleNumbers, fair: s.fair, players: SEATS.includes(s.players) ? s.players : 4 };
      enterWith({ op: 'create', name: m.name, opts }, m, false);
    },
    'on-join'() {
      const m = readEntry();
      if (!m) return;
      if (m.code.length !== 5) {
        m.err = 'A room code has 5 letters or digits.';
        U.freshModal();
        U.render();
        const el = $('#on-code');
        if (el) el.focus();
        return;
      }
      enterWith({ op: 'join', code: m.code, name: m.name }, m, true);
    },
    'lobby-start': () => { op({ op: 'start' }); },
    'lobby-color': (ds) => { set({ op: 'me', color: ds.c }); },
    'lobby-redeal': () => { set({ op: 'opts', opts: {}, redeal: true }); },
    'lobby-players': (ds) => { const n = parseInt(ds.n, 10); if (SEATS.includes(n)) set({ op: 'opts', opts: { players: n } }); },
    'room-copy'() {
      const text = link();
      const copied = () => {
        net.copied = true;
        net.showLink = false;
        U.render();
        clearTimeout(net.copyTimer);
        net.copyTimer = setTimeout(() => { net.copied = false; if (net.on) U.render(); }, 2400);
      };
      // no clipboard here: show the link, selected, so it can be copied by hand
      const show = () => {
        net.showLink = true;
        net.copied = false;
        U.render();
        const el = $('#rc-link');
        if (el) { el.focus(); el.select(); }
      };
      try { navigator.clipboard.writeText(text).then(copied, show); } catch (err) { show(); }
    },
    'room-leave'() {
      if (playing(net.view)) {
        U.confirm({ title: 'Leave the room?', text: 'A bot takes over your seat and the others play on. You can come back only if the host opens a seat for you.', yes: 'Leave room', no: 'Stay', run: () => Net.leave() });
        return;
      }
      Net.leave();
    },
    'room-rematch'() {
      const go = () => { op({ op: 'rematch' }); };
      // it ends the game on the table for everyone, so ask first
      if (playing(net.view)) U.confirm({ title: 'End this game?', text: 'Everyone goes back to the lobby and the game in progress is lost.', yes: 'Back to lobby', no: 'Keep playing', run: go });
      else go();
    },
    'room-botify': (ds) => { op({ op: 'seat', seat: parseInt(ds.seat, 10), kind: 'bot', level: 'medium' }); },
  });

  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (!net.on || !el || !el.dataset) return;
    if (el.dataset.seatsel != null) {
      const seat = parseInt(el.dataset.seatsel, 10), val = el.value;
      if (val === 'open') set({ op: 'seat', seat, kind: 'open' });
      else if (val) set({ op: 'seat', seat, kind: 'bot', level: val.split(':')[1] });
    } else if (el.dataset.ropt) {
      const k = el.dataset.ropt, o = {};
      o[k] = k === 'target' ? parseInt(el.value, 10) || EP.TARGET : el.checked;
      set({ op: 'opts', opts: o });
    } else if (el.id === 'lb-name') {
      rename(el.value);
    }
  });
  document.addEventListener('input', (ev) => {
    const el = ev.target, m = ui.modal;
    if (!el || !m || m.type !== 'online') return;
    if (el.id === 'on-code') {
      // capitals as you type, spaces and punctuation dropped
      const v = cleanCode(el.value);
      if (el.value !== v) el.value = v;
      m.code = v;
    } else if (el.id === 'on-name') {
      m.name = el.value;
    }
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || !ev.target) return;
    if (ev.target.id === 'on-code') { ev.preventDefault(); if (!ui.busy) ACT['on-join'](); }
    else if (ev.target.id === 'lb-name') { ev.preventDefault(); ev.target.blur(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (!net.on) return;
    if (document.hidden) dropPoll(); // a background tab does not keep a connection held open
    pollIn(0);
  });
  root.addEventListener('online', () => { if (net.on && net.fails) pollIn(0); });
})(typeof globalThis !== 'undefined' ? globalThis : window);
