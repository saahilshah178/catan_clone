/* The game recap (BH.Recap), shared by all five games: what the final scores screen says about how the
 * game went and what each player did well or badly.
 *
 * It has two halves. While a game runs, every engine passes each log entry to note(), which keeps a small
 * running tally in state.tally (the log itself is trimmed as a game goes on, so it cannot be read back at
 * the end). When the game is over, build() turns the tally and the final board into plain sentences.
 *
 *   note(E, state, entry)     called by each engine's log(); does nothing on the bots' trial copies (tally null)
 *   build(E, state, me)       -> null | { story: [sentence], players: [{ p, good: [sentence], bad: [sentence] }],
 *                                           stats: [{ name, rows: [{ id, label, values: [one per seat] }] }] }
 *                                `me` is the seat to call "you" (-1 for nobody). Plain text: escape it for HTML.
 *   html(E, state, me, pname) the same as HTML for the final scores dialog; pname(p) gives a player's name tag
 *
 * The tally holds points and cards nobody may see during play, so each E.viewFor removes it until the game
 * is over. A game saved before recaps existed gets a tally read from whatever log it still has (`late`, and
 * `cut` when the log no longer goes back to the start): its counts may be short, so build() leaves out every
 * claim that needs the whole game. A tally from before the stats table (v 1) has the newer counts added.
 */
(function (root) {
  'use strict';
  const BH = (root.BH = root.BH || {});
  const Recap = (BH.Recap = {});
  const RES = ['wood', 'brick', 'wool', 'wheat', 'ore'];

  const sum = (o) => { let n = 0; for (const k in o || {}) n += typeof o[k] === 'number' ? o[k] : 0; return n; };
  const pieceCount = (state, p, types) => state.buildings.reduce((n, b) => n + (b && b.p === p && types.includes(b.type || b.kind) ? 1 : 0), 0);
  const pipsOf = (E, state, p) => { try { return E.pips(state, p); } catch (err) { return {}; } };

  // ---------------------------------------------------------------- the running tally
  const blank = () => ({
    prod: 0, exp: 0, blocked: 0,          // cards from rolls, cards the odds promised, cards the robber held back
    lost7: 0, times7: 0,                  // cards discarded, and how often
    took: 0, robbed: 0, monopoly: 0,      // single cards taken by and from them, and their best monopoly
    deals: 0, swaps: 0, paid: 0,          // trades with players, trades with the supply and what those cost
    bought: 0, built: {}, first: {},      // development cards bought; pieces built and the turn of the first
    idle: 0, idleMax: 0, did: false,      // own turns in a row with nothing built or bought
    razed: 0, hero: 0, improved: 0, knights: 0,
    found: 0, islands: 0, fish: 0, spice: 0, lairs: 0, goods: 0, prisoners: 0, boot: 0,
    last: null,                           // the last thing that scored: [turn, what]
    robber: 0, sent: 0, rolled7: 0,       // robber put on a hex of theirs, robber moved by them, 7s they rolled
    mono: 0, buys: 0,                     // all cards taken by monopolies; supply trades that involved gold
    soldiers: 0, drew: 0,                 // knight cards played, progress cards drawn
  });
  const V2 = ['robber', 'sent', 'rolled7', 'mono', 'buys', 'soldiers', 'drew']; // counts a v 1 tally lacks

  function start(state) {
    return {
      v: 2, late: false, rolls: new Array(13).fill(0), cards: false, sevens: 0, producing: false,
      open: null, hold: null, swaps: [], snaps: [], p: state.players.map(blank),
    };
  }

  /* Who holds each prize that can change hands. */
  function holders(E, state) {
    const out = {};
    const set = (k, p) => { out[k] = p == null ? -1 : p; };
    if ('longestRoute' in state) set('road', state.longestRoute);
    if ('largestArmy' in state) set('army', state.largestArmy);
    if ('strongestPorts' in state) set('ports', state.strongestPorts);
    if (state.halls) for (const t in state.halls) set('hall_' + t, state.halls[t] && state.halls[t].p);
    if (state.missions && E.missionHolder) for (const m in state.missions) set('tile_' + m, E.missionHolder(state, m));
    return out;
  }

  /* Everything that can be read from the entry alone (so an old log can be replayed through it). */
  function count(tally, en) {
    const P = (p) => (Number.isInteger(p) ? tally.p[p] : null);
    const a = P(en.p), b = P(en.q);
    const early = !en.turn; // set-up
    if ((en.kind === 'roll' || en.kind === 'event') && a && (en.kind === 'roll' ? en.dice.a + en.dice.b : en.num) === 7) a.rolled7++;
    if (en.kind === 'card' && a) a.drew++;
    switch (en.kind) {
      case 'roll': tally.rolls[en.dice.a + en.dice.b]++; tally.producing = true; return;
      case 'event': tally.cards = true; if (en.num) { tally.rolls[en.num]++; tally.producing = true; } return;
      case 'gain': case 'gold': case 'info': case 'fleet': case 'card':
        if (a && !early && tally.producing && en.kind === 'gain' && en.cards) a.prod += sum(en.cards);
        return;
    }
    tally.producing = false;
    switch (en.kind) {
      case 'discard':
        if (a && en.cards) { a.lost7 += sum(en.cards); a.times7++; }
        break;
      case 'steal':
        if (!a || en.progress) break;
        if (en.from || en.res) {
          const n = en.total || sum(en.from);
          a.monopoly = Math.max(a.monopoly, n);
          a.mono += n;
          if (n && !en.from) tally.noFrom = true; // an old entry: who lost them was not written down
          for (const q in en.from || {}) if (P(+q)) P(+q).robbed += en.from[q];
        } else if (b && (en.secret || en.gold)) {
          const n = en.total || 1; // (never en.n: that is the entry's place in the log)
          a.took += n; b.robbed += n;
        }
        break;
      case 'trade':
        if (en.accepted && a && b) { a.deals++; b.deals++; }
        else if (a && en.paid) { a.swaps++; a.paid += en.paid; }
        else if (a && en.supply) a.buys++;
        break;
      case 'dev':
        if (a && (en.bought || !en.card)) { a.bought++; a.did = true; }
        if (a && en.card === 'knight') a.soldiers++;
        break;
      case 'build': {
        const who = en.by != null ? null : a; // a piece placed for a neutral player is nobody's
        if (!who || early || en.moved || en.piece === 'wagon') break;
        const k = en.piece || 'other';
        who.built[k] = (who.built[k] || 0) + 1;
        if (who.first[k] == null) who.first[k] = en.turn;
        who.did = true;
        if (k === 'settlement' || k === 'city' || k === 'harbor') who.last = [en.turn, k];
        break;
      }
      case 'improve': if (a) { a.improved++; a.did = true; } break;
      case 'knight': if (a) { a.did = true; if (en.recruit) a.knights++; } break;
      case 'raid':
        if (a && en.razed) a.razed++;
        if (a && en.hero) { a.hero++; a.last = [en.turn, 'hero']; }
        break;
      case 'bonus': if (a) { a.islands++; a.last = [en.turn, 'island']; } break;
      case 'discover': if (a) a.found++; break;
      case 'lair': if (a && en.hero) { a.lairs++; a.did = true; } break;
      case 'deliver':
        if (a) {
          a.fish += en.fish || 0; a.spice += en.spice || 0;
          if (en.token) a.goods++;
          a.did = true; a.last = [en.turn, 'delivery'];
        }
        break;
      case 'upgrade': if (a) a.did = true; break;
      case 'prisoners': if (a) a.prisoners += en.total || 0; break;
      case 'fish': if (a && en.boot) { if (b) { a.boot = 0; b.boot = 1; } else a.boot = 1; } break;
    }
  }

  /* The robber arrives on a hex: once for each player with a building there. `after(v)` is true for a corner
   * that was built on later (only an old log needs it: during play the board is as it was). */
  function robberMoves(E, state, tally, en, after) {
    if (en.kind !== 'robber') return;
    const same = tally.spot === en.hex; // an event can send it home when it is there already
    tally.spot = en.hex;
    if (same || !(en.hex >= 0) || !E.topo) return; // (a hex of -1: off the board)
    if (tally.p[en.p]) tally.p[en.p].sent++;
    const on = new Set();
    for (const v of E.topo(state).hexes[en.hex].v) {
      const b = state.buildings[v];
      if (b && tally.p[b.p] && !(after && after(v))) on.add(b.p);
    }
    for (const p of on) tally.p[p].robber++;
  }

  /* Entries written before the recap existed say some things only in their text. */
  function mend(state, en) {
    const s = en.text || '';
    const seat = (who) => { const a = state.players.filter((pl) => pl.name === who); return a.length === 1 ? a[0].id : undefined; };
    let m;
    if (en.kind === 'trade' && en.paid == null && en.accepted == null) {
      if ((m = / trades (\d+) .+ to the supply for 1 /.exec(s))) return Object.assign({}, en, { paid: +m[1] });
      if (/ pays \d+ gold for 1 | for 1 gold \(Fast Gold\)\.$/.test(s)) return Object.assign({}, en, { supply: true });
    }
    if (en.kind === 'steal' && en.q == null && !en.from && !en.total) {
      if ((m = / takes a card from (.+)\.$/.exec(s))) return Object.assign({}, en, { q: seat(m[1]) });
      if ((m = / audits (.+) and takes (\d+) cards\.$/.exec(s))) return Object.assign({}, en, { q: seat(m[1]), total: +m[2] });
      if ((m = /^(.+) gives (\d+) cards? to /.exec(s))) return Object.assign({}, en, { q: seat(m[1]), total: +m[2] });
      if ((m = / takes (\d+) .+ with (?:Resource|Trade) Monopoly\.$| in the other players' hands: (\d+) in all\.$/.exec(s))) return Object.assign({}, en, { res: true, total: +(m[1] || m[2]) });
    }
    if (en.kind === 'build' && !en.piece) {
      if (/ torn up\.$/.test(s)) return Object.assign({}, en, { moved: true });
      m = / (?:founds|raises|lays) a (settlement|city wall|city|road)\.$/.exec(s);
      if (m) return Object.assign({}, en, { piece: m[1] === 'city wall' ? 'wall' : m[1] });
    }
    if (en.kind === 'raid' && en.v != null) return Object.assign({}, en, { razed: true });
    if (en.kind === 'raid' && / takes a VP token /.test(s)) return Object.assign({}, en, { hero: true });
    if (en.kind === 'knight' && / recruits a Basic\.$/.test(s)) return Object.assign({}, en, { recruit: true });
    return en;
  }

  /* An old game's log, read once. */
  function fromLog(E, state, upTo) {
    const tally = start(state);
    tally.late = true;
    const log = (state.log || []).filter((en) => en && en !== upTo).map((en) => mend(state, en));
    tally.cut = !log.length || log[0].n > 0;
    if (!tally.cut && E.robberHome) tally.spot = E.robberHome(state); // where it started
    const settled = {}; // corner -> when it was first built on
    log.forEach((en, i) => { if (en.kind === 'build' && en.v != null && en.piece === 'settlement' && settled[en.v] == null) settled[en.v] = i; });
    log.forEach((en, i) => { count(tally, en); robberMoves(E, state, tally, en, (v) => settled[v] > i); });
    return tally;
  }

  /* The game's tally as this version keeps it: read from the log if there is none, and brought up to date if it
   * was started by the version before the stats table. `skip` marks newer counts that would have come out short. */
  function current(E, state, upTo) {
    const t = state.tally;
    if (!t) return fromLog(E, state, upTo);
    if (t.v >= 2 || !t.p) return t;
    const read = fromLog(E, state, upTo);
    return Object.assign({}, t, {
      v: 2, skip: read.cut, noFrom: read.noFrom,
      p: t.p.map((x, i) => { const out = Object.assign({}, x); for (const k of V2) out[k] = read.p[i][k]; return out; }),
    });
  }

  Recap.note = function (E, state, en) {
    if (!state.log || state.tally === null || !state.players || !state.players.length) return;
    state.tally = state.tally || (en.n > 0 && state.phase !== 'setup') ? current(E, state, en) : start(state);
    const tally = state.tally;
    count(tally, en);
    if (state.buildings) robberMoves(E, state, tally, en);
    tally.spot = state.robber;
    if (state.phase === 'setup' || !en.turn || !state.buildings) return;

    const seats = state.players.map((pl) => pl.id);
    if (!tally.open && !tally.late) {
      tally.open = seats.map((p) => { const o = pipsOf(E, state, p); return { pips: sum(o), none: RES.filter((r) => !o[r]), cities: pieceCount(state, p, ['city']) }; });
    }
    // the score at the start of every turn, and once more at the end
    const lastTurn = tally.snaps.length ? tally.snaps[tally.snaps.length - 1][0] : -1;
    if (en.turn > lastTurn || en.kind === 'win') tally.snaps.push([en.turn].concat(seats.map((p) => E.vp(state, p))));

    const now = holders(E, state);
    const was = tally.hold || {};
    for (const k in now) {
      const before = was[k] == null ? -1 : was[k];
      if (before === now[k]) continue;
      if (tally.hold || !tally.late) tally.swaps.push([k, en.turn, now[k], before]);
      if (now[k] >= 0 && tally.p[now[k]]) tally.p[now[k]].last = [en.turn, k];
    }
    tally.hold = now;

    if (en.kind === 'roll' || (en.kind === 'event' && en.num)) {
      const n = en.num || en.dice.a + en.dice.b;
      if (n === 7) tally.sevens++;
      for (const p of seats) { const o = pipsOf(E, state, p); tally.p[p].exp += (sum(o) - (state.missions ? o.gold || 0 : 0)) / 36; } // Corsair Reach gold is coin, not cards
      const h = state.robber;
      if (h >= 0 && state.hexes[h] && state.hexes[h].num === n && E.topo) {
        for (const v of E.topo(state).hexes[h].v) {
          const b = state.buildings[v];
          if (b && tally.p[b.p]) tally.p[b.p].blocked += b.type === 'city' ? 2 : 1;
        }
      }
    }
    if (en.kind === 'end' && en.p === state.cur) {
      const t = tally.p[en.p];
      t.idle = t.did ? 0 : t.idle + 1;
      t.idleMax = Math.max(t.idleMax, t.idle);
      t.did = false;
    }
  };

  // ---------------------------------------------------------------- words
  const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const num = (n) => (n >= 0 && n < 10 && Number.isInteger(n) ? WORDS[n] : String(n));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const many = (n, one, more) => num(n) + ' ' + (n === 1 ? one : more || one + 's');
  const list = (a, and) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ' + (and || 'and') + ' ' + a[a.length - 1]);
  const pts = (n) => n + (n === 1 ? ' point' : ' points');
  const TILES = { lairs: 'Greatest Pirate Scourge', fish: 'Best Fisher', spice: 'Greatest Spice Merchant' };
  function prize(k) {
    if (k === 'road') return 'the Longest Route';
    if (k === 'army') return 'the Largest Army';
    if (k === 'ports') return 'the Strongest Ports';
    if (k.startsWith('hall_')) return 'the ' + k.slice(5) + ' metropolis';
    if (k.startsWith('tile_')) return 'the ' + (TILES[k.slice(5)] || k.slice(5)) + ' tile';
    return k;
  }
  function prizes(ks) {
    if (ks.length === 1) return prize(ks[0]);
    const short = ks.map((k) => (k.startsWith('tile_') ? TILES[k.slice(5)] : k.slice(5)));
    return 'the ' + list(short) + (ks[0].startsWith('tile_') ? ' tiles' : ' metropolises');
  }
  const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : num(n) + ' times');
  const LAST = { settlement: 'a new settlement', city: 'a city', harbor: 'a harbor settlement', hero: 'beating off the barbarians', island: 'settling a new island', delivery: 'a delivery' };

  // ---------------------------------------------------------------- the story of the game
  function tellStory(E, state, tally, me) {
    const W = state.winner, turns = state.turn;
    const Name = (p) => (p === me ? 'You' : state.players[p] ? state.players[p].name : 'A neutral player');
    const obj = (p) => (p === me ? 'you' : Name(p));
    const vp = state.players.map((pl) => E.vp(state, pl.id));
    const others = state.players.map((pl) => pl.id).filter((p) => p !== W);
    const out = [];

    const next = Math.max.apply(null, others.map((p) => vp[p]));
    const second = others.filter((p) => vp[p] === next);
    const gap = vp[W] - next;
    if (gap > 0) {
      out.push(Name(W) + ' beat ' + (second.length === 1 ? obj(second[0]) + ' by ' + many(gap, 'point') + ', ' + vp[W] + ' to ' + next + '.'
        : list(second.map(obj)) + ' by ' + many(gap, 'point') + '. They tied for second on ' + next + '.'));
    } else { // somebody had as many points or more, but it was not their turn
      out.push(cap(list(second.map(obj))) + (gap ? ' had more points' : ' had ' + next + ' points too') + ', but only the player taking a turn can win, and the turn was ' + (W === me ? 'yours.' : obj(W) + '\'s.'));
    }

    // who was in front, and when that changed
    const snaps = tally.snaps;
    if (snaps.length > 4 && snaps[0][0] <= 3) {
      const at = (s, p) => s[p + 1];
      let ahead = turns; // the turn from which the winner led alone to the end
      for (let i = snaps.length - 1; i >= 0 && others.every((p) => at(snaps[i], p) < at(snaps[i], W)); i--) ahead = snaps[i][0];
      let worst = null; // the winner's deepest hole once the game was under way
      for (const s of snaps) {
        if (s[0] < turns * 0.25) continue;
        for (const p of others) { const d = at(s, p) - at(s, W); if (d >= 2 && (!worst || d >= worst.d)) worst = { d, p, turn: s[0], w: at(s, W), q: at(s, p) }; }
      }
      let changes = 0, lead = null;
      for (const s of snaps) {
        const best = Math.max.apply(null, s.slice(1));
        const top = state.players.filter((pl) => at(s, pl.id) === best);
        if (top.length === 1 && top[0].id !== lead) { if (lead != null) changes++; lead = top[0].id; }
      }
      if (worst) {
        const w = vp[W] - worst.w, q = vp[worst.p] - worst.q;
        out.push(Name(worst.p) + ' led ' + obj(W) + ' by ' + many(worst.d, 'point') + (worst.turn === turns ? ' going into the last turn. ' : ' on turn ' + worst.turn + '. ')
          + 'From there ' + obj(W) + ' scored ' + w + ' and ' + obj(worst.p) + (q > 0 ? ' scored ' + q : q === 0 ? ' scored nothing' : ' lost ' + -q) + '.');
      } else if (ahead <= turns * 0.45) {
        out.push(Name(W) + ' went in front on turn ' + Math.max(1, ahead) + ' and nobody caught up.');
      } else if (changes >= 4) {
        out.push('The lead changed hands ' + num(changes) + ' times before ' + obj(W) + ' got clear.');
      } else if (gap >= 4 && ahead < turns) {
        out.push('It was close until turn ' + ahead + ', when ' + obj(W) + ' pulled clear.');
      } else {
        out.push('It stayed close: ' + obj(W) + ' only got clear ' + (ahead >= turns ? 'on the last turn.' : 'on turn ' + ahead + '.'));
      }
    }

    // the prize that swung it, and what finished it
    const mine = tally.p[W];
    const swing = tally.swaps.filter((s) => s[2] === W && s[3] >= 0 && s[1] > turns * 0.5 && tally.hold && tally.hold[s[0]] === W).pop();
    const finish = mine.last && mine.last[0] === turns ? mine.last[1] : null;
    const hidden = typeof state.players[W].vpCards === 'number' ? state.players[W].vpCards : 0;
    if (swing && swing[1] === turns) out.push('The last turn settled it, when ' + obj(W) + ' took ' + prize(swing[0]) + ' from ' + obj(swing[3]) + '.');
    else if (swing) out.push('The big swing was ' + prize(swing[0]) + ', which ' + obj(W) + ' took from ' + obj(swing[3]) + ' on turn ' + swing[1] + '.');
    else if (finish) out.push(cap(LAST[finish] || 'taking ' + prize(finish)) + ' finished it.');
    if (hidden >= 2) out.push(cap(num(hidden)) + ' of the points were victory point cards nobody else could see.');

    // dice well away from the odds
    const rolls = tally.rolls.reduce((a, b) => a + b, 0);
    if (!tally.cards && !tally.late && rolls >= 24) {
      let odd = null;
      for (let n = 2; n <= 12; n++) {
        const p = (6 - Math.abs(7 - n)) / 36, exp = rolls * p;
        const z = (tally.rolls[n] - exp) / Math.sqrt(exp * (1 - p));
        if (Math.abs(tally.rolls[n] - exp) >= 4 && Math.abs(z) >= 2.2 && (!odd || Math.abs(z) > Math.abs(odd.z))) odd = { n, z, exp: Math.round(exp), got: tally.rolls[n] };
      }
      if (odd) {
        out.push((odd.z > 0 ? 'The dice loved ' : 'The dice avoided ') + odd.n + 's: ' + (odd.got || 'none') + ' in ' + rolls + ' rolls, where about ' + odd.exp + ' would be normal.');
      }
    }
    if (tally.late) out.push(tally.cut ? 'This game was started before recaps were added, so some of the early turns are missing here.' : 'This game was started before recaps were added, so this one is shorter than usual.');
    return out;
  }

  // ---------------------------------------------------------------- one player's good and bad
  /* `used` counts how often each topic has come up for the players before this one: a fact that everybody shares
   * gives way to something more particular, and is worded differently the second time. */
  function judge(E, state, tally, me, p, used) {
    const t = tally.p[p], W = state.winner, turns = state.turn, whole = !tally.late;
    const pl = state.players[p];
    const seats = state.players.map((x) => x.id), rest = seats.filter((q) => q !== p);
    const obj = (q) => (q === me ? 'you' : state.players[q] ? state.players[q].name : 'a neutral player');
    const vp = E.vp(state, p), parts = E.vpBreakdown(state, p);
    const good = [], bad = [];
    const add = (side, mark) => (w, topic, ...texts) => {
      const n = used[mark + topic] || 0;
      side.push({ w: w - 9 * n, topic, key: mark + topic, text: texts[n % texts.length] });
    };
    const G = add(good, '+'), B = add(bad, '-');
    const most = (f, min) => { const n = f(tally.p[p], p); return n >= min && rest.every((q) => f(tally.p[q], q) < n); };
    const built = (q, k) => tally.p[q].built[k] || 0;
    const hasCities = state.game !== 'explorers';

    // the opening
    if (tally.open) {
      const mine = tally.open[p], all = rest.map((q) => tally.open[q].pips);
      const top = Math.max.apply(null, all), low = Math.min.apply(null, all);
      if (mine.pips >= top + 2) G(38 + 3 * (mine.pips - top), 'open', 'Picked the best opening spots, worth ' + mine.pips + ' pips when nobody else had more than ' + top + '.');
      if (mine.pips <= low - 2) B(36 + 3 * (low - mine.pips), 'open', 'Opened on the weakest numbers at the table, ' + mine.pips + ' pips when everyone else had at least ' + low + '.');
      const end = pipsOf(E, state, p);
      const never = mine.none.filter((r) => !end[r]);
      if (never.length && never.length < 4) B(44 + 4 * never.length, 'missing', 'Never settled on ' + list(never, 'or') + (t.paid >= 9 ? ' and leaned on the supply instead, paying it ' + t.paid + ' cards.' : end.gold ? '.' : ', so none ever came in from the dice.'));
    }

    // settlements and cities
    if (whole && hasCities && tally.open) {
      const had = tally.open[p].cities, first = t.first.city;
      const theirs = rest.map((q) => (tally.p[q].first.city == null ? Infinity : tally.p[q].first.city));
      const soonest = Math.min.apply(null, theirs);
      const word = had ? 'another city' : 'a city';
      if (first != null && first < soonest) G(42 + (soonest - first > 8 ? 8 : 0), 'city', 'First to build ' + word + ', on turn ' + first + (soonest - first > 8 && soonest < Infinity ? '. Nobody else managed it until turn ' + soonest : '') + '.');
      if (first == null && turns >= 24) B(p === W ? 20 : 56, 'city', 'Never built ' + word + '.', 'Finished without ever building ' + word + '.');
      if (built(p, 'city') >= 2) G(24 + built(p, 'city'), 'city', 'Got ' + num(built(p, 'city')) + ' cities built.');
      else if (first != null) G(16, 'city', 'Got ' + word + ' up on turn ' + first + '.');
      if (first != null && first > turns * 0.55 && first > soonest + 12) B(46, 'city', 'Waited until turn ' + first + ' to build ' + word + '.');
    }
    if (whole) {
      const spots = (q) => built(q, 'settlement');
      if (most((x, q) => spots(q), 3)) G(40 + 2 * spots(p), 'spread', 'Spread out more than anyone, with ' + many(spots(p), 'new settlement') + ' after the setup.');
      else if (hasCities && built(p, 'city') >= 3 && most((x, q) => built(q, 'city'), 3)) G(46, 'spread', 'Built ' + many(built(p, 'city'), 'city', 'cities') + ', more than anyone else.');
      if (spots(p) === 0 && turns >= 24) B(50, 'spread', 'Never got a settlement down after the setup.');
      else if (spots(p) === 1 && turns >= 40 && p !== W) B(43, 'spread', 'Only managed one new settlement all game.');
    }

    // prizes: the last time each one came or went
    const kept = [], gone = [];
    for (const k in tally.hold || {}) {
      const moves = tally.swaps.filter((s) => s[0] === k);
      if (tally.hold[k] === p) {
        const got = moves.filter((s) => s[2] === p).pop();
        if (got) kept.push(got);
      } else {
        const lost = moves.filter((s) => s[3] === p).pop();
        if (lost) gone.push(lost);
      }
    }
    for (const kind of ['road', 'army', 'ports', 'hall_', 'tile_']) {
      const ks = kept.filter((s) => s[0].startsWith(kind));
      if (ks.length > 1) G(66, kind, 'Held ' + prizes(ks.map((s) => s[0])) + ' at the end.');
      else if (ks.length) {
        const s = ks[0];
        if (s[3] >= 0) G(64, kind, 'Took ' + prize(s[0]) + ' from ' + obj(s[3]) + ' on turn ' + s[1] + (turns - s[1] >= 8 ? ' and kept it.' : '.'));
        else G(58, kind, 'Got ' + prize(s[0]) + ' on turn ' + s[1] + (turns - s[1] >= 8 ? ' and never gave it up.' : '.'));
      }
      const ls = gone.filter((s) => s[0].startsWith(kind));
      if (ls.length) {
        const s = ls[ls.length - 1];
        B(62, kind, 'Lost ' + prize(s[0]) + (s[2] >= 0 ? ' to ' + obj(s[2]) : '') + ' on turn ' + s[1] + (turns - s[1] >= 8 ? ' and never got it back.' : ', too late to win it back.'));
        const had = tally.swaps.filter((x) => x[0] === s[0] && x[2] === p && x[1] <= s[1]).pop();
        if (had && s[1] - had[1] >= 6) G(29, kind, 'Held ' + prize(s[0]) + ' from turn ' + had[1] + ' to turn ' + s[1] + '.');
      }
    }

    // what the scoreboard did
    if (tally.snaps.length > 4 && tally.snaps[0][0] <= 3) {
      const line = tally.snaps.map((s) => [s[0], s[p + 1]]);
      let from = line[0][0], high = line[0][1], stuck = { n: 0 };
      for (const [turn, v] of line.slice(1)) {
        if (v > high) { if (turn - from > stuck.n) stuck = { n: turn - from, from, to: turn, at: high }; high = v; from = turn; }
      }
      if (turns - from > stuck.n) stuck = { n: turns - from, from, to: null, at: high };
      const round = state.players.length;
      if (stuck.n >= Math.max(6 * round, turns * 0.35) && high === stuck.at && stuck.to == null) {
        B(48 + Math.min(12, stuck.n / 5), 'stuck', stuck.from <= 1 ? 'Never got past the ' + high + ' points from the setup.' : vp < high ? 'Got to ' + pts(high) + ' on turn ' + stuck.from + ', then slipped back to ' + vp + '.' : 'Got to ' + pts(high) + ' by turn ' + stuck.from + ' and never scored again.');
      } else if (stuck.n >= Math.max(6 * round, turns * 0.35) && stuck.to != null) {
        B(p === W ? 40 : 47, 'stuck', ...(stuck.from <= 1 ? ['Took until turn ' + stuck.to + ' to score anything beyond the setup.', 'Was still on the opening ' + stuck.at + ' points until turn ' + stuck.to + '.']
          : ['Sat on ' + pts(stuck.at) + ' from turn ' + stuck.from + ' to turn ' + stuck.to + '.', 'Got stuck on ' + pts(stuck.at) + ' between turns ' + stuck.from + ' and ' + stuck.to + '.']));
      } else if (vp <= high - 2) {
        B(58, 'stuck', 'Peaked at ' + high + ' points and finished on ' + vp + '.');
      }
      const mark = line.filter((x) => x[0] <= turns * 0.72).pop();
      if (mark && vp - mark[1] >= 4 && rest.every((q) => E.vp(state, q) - (tally.snaps.filter((s) => s[0] <= turns * 0.72).pop()[q + 1]) < vp - mark[1])) {
        G(54, 'finish', 'Finished fast, going from ' + mark[1] + ' points to ' + vp + ' after turn ' + mark[0] + '.');
      }
    }

    // led the table late on without winning
    if (p !== W && tally.snaps.length > 4) {
      const led = tally.snaps.filter((s) => s[0] > turns * 0.3 && rest.every((q) => s[q + 1] < s[p + 1])).pop();
      if (led) G(31, 'led', 'Was in front as late as turn ' + led[0] + '.');
    }

    // cards in and out
    const fair = whole && state.scenario !== 'barbarians'; // conquered hexes stop producing there, which is not luck
    const luck = t.prod + t.blocked - t.exp;
    if (most((x) => x.prod, 15)) G(37, 'cards', 'Collected ' + t.prod + ' cards from the dice, the most at the table.');
    if (fair && t.exp >= 16 && luck <= -Math.max(7, t.exp * 0.22)) B(39, 'luck', 'Had poor luck with the dice, which paid ' + (t.prod + t.blocked) + ' cards where about ' + Math.round(t.exp) + ' were due.');
    if (fair && p === W && t.exp >= 16 && luck >= Math.max(9, t.exp * 0.2)) B(33, 'luck', 'Had some help from the dice, which paid ' + (t.prod + t.blocked) + ' cards where about ' + Math.round(t.exp) + ' were due.');
    if (t.lost7 >= 4) B(34 + Math.min(24, t.lost7), 'sevens', (t.times7 > 1 ? 'Got caught with a big hand ' + times(t.times7) + ' and threw away ' + num(t.lost7) + ' cards to 7s.' : 'Threw away ' + num(t.lost7) + ' cards to a single 7.'),
      t.times7 > 1 ? 'Lost ' + num(t.lost7) + ' cards to 7s over ' + num(t.times7) + ' discards.' : 'Got caught by one 7 with a big hand and lost ' + num(t.lost7) + ' cards.');
    else if (whole && !t.times7 && tally.sevens >= 6 && rest.some((q) => tally.p[q].lost7)) G(34, 'sevens', 'Never lost a card to a 7, and there were ' + num(tally.sevens) + ' of them.');
    if (t.monopoly >= 4) G(38 + 2 * Math.min(8, t.monopoly), 'monopoly', 'Took ' + num(t.monopoly) + ' cards off the table with one Monopoly.');
    if (most((x) => x.took, 4)) G(35 + Math.min(8, t.took), 'thief', 'Stole ' + num(t.took) + ' cards, more than anyone.');
    if (most((x) => x.robbed, 4)) B(35 + Math.min(12, t.robbed), 'robbed', 'Had ' + num(t.robbed) + ' cards taken by the others, more than anyone.');
    if (t.blocked >= 5) B(33 + Math.min(14, t.blocked), 'blocked', 'Lost ' + num(t.blocked) + ' cards to the robber blocking good hexes.');
    else if (!tally.skip && most((x) => x.robber, 4)) B(34 + Math.min(10, t.robber), 'blocked', 'Had the robber on their hexes ' + times(t.robber) + ', more than anyone.');
    if (most((x) => x.deals, 3)) G(33 + Math.min(12, t.deals), 'deals', 'Made ' + num(t.deals) + ' trades with other players, more than anyone.');
    else if (t.deals >= 3) G(20, 'deals', 'Made ' + num(t.deals) + ' trades with other players.');
    if (t.took >= 3) G(19, 'thief', 'Stole ' + num(t.took) + ' cards from the others.');
    if (fair && luck >= Math.max(7, t.exp * 0.2)) G(18, 'cards', 'Got kind rolls, ' + (t.prod + t.blocked) + ' cards where about ' + Math.round(t.exp) + ' were due.');
    if (t.paid >= 14) B(34 + Math.min(18, t.paid / 3), 'supply', 'Paid the supply ' + t.paid + ' cards to get ' + t.swaps + ' back.', 'Burned ' + t.paid + ' cards on supply trades for ' + t.swaps + ' in return.');
    if (whole && t.idleMax >= 4) B(36 + 2 * Math.min(8, t.idleMax), 'idle', 'Went ' + num(t.idleMax) + ' turns in a row without building or buying anything.');

    // development cards
    if (typeof pl.vpCards === 'number') {
      if (pl.vpCards >= 2 || (pl.vpCards && t.bought <= 2)) G(44 + 5 * pl.vpCards, 'vpcards', t.bought <= pl.vpCards ? 'Bought ' + many(t.bought, 'development card') + (t.bought === 1 ? ', and it was a victory point.' : ', and every one was a victory point.')
        : 'Bought ' + many(t.bought, 'development card') + ' and ' + num(pl.vpCards) + ' of them ' + (pl.vpCards === 1 ? 'was a victory point.' : 'were victory points.'));
      const unused = (pl.dev || []).length + (pl.devNew || []).length;
      if (unused >= 2) B(37 + 3 * unused, 'dev', 'Finished with ' + many(unused, 'development card') + ' still in hand, bought and never played.');
      else if (whole && t.bought >= 5 && !pl.vpCards && state.largestArmy !== p) B(50, 'dev', 'Bought ' + many(t.bought, 'development card') + ' and got no points from them, not even the Largest Army.');
    }

    // Cities & Knights
    if (pl.tracks) {
      if (t.hero) G(50 + 4 * t.hero, 'hero', t.hero === 1 ? 'Did the most to beat off a barbarian attack, which earned a point.' : 'Did the most to beat off ' + num(t.hero) + ' barbarian attacks, for a point each time.');
      if (t.razed) B(66 + 4 * t.razed, 'razed', 'Lost ' + (t.razed === 1 ? 'a city' : num(t.razed) + ' cities') + ' to the barbarians by keeping too few knights active.',
        'The barbarians pillaged ' + (t.razed === 1 ? 'a city.' : num(t.razed) + ' cities.'), 'Had ' + (t.razed === 1 ? 'a city' : num(t.razed) + ' cities') + ' knocked back to ' + (t.razed === 1 ? 'a settlement' : 'settlements') + ' by the barbarians.');
      if (whole && !t.knights && state.raids) B(54, 'knights', 'Never recruited a knight, so the others had to hold off the barbarians.');
      if (most((x) => x.improved, 4)) G(45, 'improve', 'Bought ' + num(t.improved) + ' city improvements, more than anyone.');
      if (whole && t.improved <= 1 && turns >= 30) B(45, 'improve', t.improved ? 'Bought only one city improvement.' : 'Never bought a city improvement.');
    }
    // Saltwind Isles, Corsair Reach
    if (t.islands) G(56 + 3 * t.islands, 'islands', 'Settled ' + many(t.islands, 'new island') + ' for ' + num(t.islands * (state.islandBonus || 1)) + ' bonus points.', 'Reached ' + many(t.islands, 'new island') + ', worth ' + num(t.islands * (state.islandBonus || 1)) + ' bonus points.');
    else if (whole && state.islandBonus && turns >= 24 && seats.some((q) => tally.p[q].islands)) B(47, 'islands', 'Never reached a new island, so missed the bonus points.', 'Stayed home and got no island bonus.');
    if (most((x) => x.found, 3)) G(41, 'found', 'Explored ' + num(t.found) + ' hexes, more than anyone.');
    if (state.missions) {
      const hauls = [t.fish ? many(t.fish, 'fish haul') : '', t.spice ? many(t.spice, 'spice sack') : ''].filter(Boolean);
      if (hauls.length) G(44 + 2 * Math.min(8, t.fish + t.spice), 'cargo', 'Delivered ' + list(hauls) + ' to the Council.');
      else if (whole) B(52, 'cargo', 'Never delivered anything to the Council.');
      if (t.lairs) G(48 + 3 * t.lairs, 'lairs', 'Was the hero of ' + (t.lairs === 1 ? 'a pirate lair battle.' : num(t.lairs) + ' pirate lair battles.'));
      if (!state.missions.lairs[p]) B(42, 'lairs', 'Had no part in taking any pirate lair.');
    }
    // Traders & Barbarians
    if (t.goods) G(54 + 2 * t.goods, 'goods', 'Delivered ' + many(t.goods, 'load') + ' with the wagon, ' + (t.goods === 1 ? 'for a point.' : 'a point each.'), 'Got ' + many(t.goods, 'load') + ' delivered by wagon.');
    else if (whole && 'delivered' in pl && turns >= 24) B(55, 'goods', 'Never delivered a single load with the wagon.');
    if (t.boot) B(48, 'boot', 'Ended up stuck with the old boot.');
    for (const it of parts.items || []) {
      if (it.id === 'prisoners') G(54, 'prisoners', 'Got ' + many(it.vp, 'point') + ' from captured barbarians.', 'Took enough prisoners for ' + many(it.vp, 'point') + '.');
      if (it.id === 'wagons') G(48 + 2 * it.vp, 'wagons', 'Got ' + many(it.vp, 'point') + ' from buildings along the merchant trains.');
      if (it.id === 'wealthiest') G(56, 'gold', 'Ended up with the most gold, worth a point.');
      if (it.id === 'poor') B(60, 'gold', 'Ended up among the poorest, which cost two points.');
      if (it.id === 'wagon') G(52, 'wagon', 'Upgraded the wagon all the way.');
    }

    if (p !== W && vp === state.target - 1) B(49, 'close', 'Came up one point short.');

    // nobody goes without a line on either side
    const houses = pieceCount(state, p, ['settlement', 'city', 'harbor']);
    if (!good.length) G(1, 'plain', 'Got ' + many(houses, 'building') + ' down and finished on ' + pts(vp) + '. Little else came off.', 'Not a lot went right: ' + many(houses, 'building') + ' and ' + pts(vp) + '.');
    if (!bad.length) B(1, 'plain', p === W ? 'Hard to find much wrong with it.' : 'No one big mistake, just ' + many(Math.max(1, state.target - vp), 'point') + ' short in the end.', 'Nothing went badly wrong. It was just too slow.');

    const keep = (a) => {
      a.sort((x, y) => y.w - x.w);
      const out = [], limit = seats.length > 5 ? 1 : 2;
      for (const c of a) if (out.length < limit && !out.some((o) => o.topic === c.topic)) out.push(c);
      for (const c of out) used[c.key] = (used[c.key] || 0) + 1;
      return out.map((c) => c.text);
    };
    return { p, good: keep(good), bad: keep(bad) };
  }

  // ---------------------------------------------------------------- the numbers
  /* One row per count, one value per seat. A row nobody scored in is dropped, except the few people look for. */
  function tellStats(E, state, tally) {
    const ep = state.game === 'explorers', cards = ep ? 'Cards or gold' : 'Cards';
    const robber = state.robber >= 0;
    const made = (k) => (t) => t.built[k] || 0;
    const groups = [
      ['Cards', [
        ['prod', 'Cards from the dice', (t) => t.prod],
        !tally.late && ['blocked', 'Cards the robber blocked', (t) => t.blocked],
        ['took', cards + ' taken from others', (t) => t.took + t.mono, 0, 1],
        !tally.noFrom && ['robbed', cards + ' others took from them', (t) => t.robbed, 0, 1],
      ]],
      [robber || (!tally.skip && tally.p.some((t) => t.sent || t.robber)) ? '7s and the robber' : '7s', [
        ['rolled7', '7s rolled', (t) => t.rolled7, 0, 1],
        ['lost7', 'Cards thrown away to 7s', (t) => t.lost7, 1],
        ['times7', 'Times they had to throw cards away', (t) => t.times7],
        ['robber', 'Robber put on their hexes', (t) => t.robber, robber, 1],
        ['sent', 'Times they moved the robber', (t) => t.sent, robber, 1],
      ]],
      ['Trades', [
        ['deals', 'Trades with players', (t) => t.deals, 1],
        ['swaps', 'Trades with the supply', (t) => t.swaps + t.buys, 1, 1],
        ['paid', 'Cards paid to the supply', (t) => t.paid],
      ]],
      ['Built and bought', [
        ['road', 'Roads', made('road')],
        ['ship', 'Ships', made('ship')],
        ['settlement', 'Settlements', made('settlement')],
        ['city', 'Cities', made('city')],
        ['harbor', 'Harbor settlements', made('harbor')],
        ['wall', 'City walls', made('wall')],
        ['improved', 'City improvements', (t) => t.improved],
        ['knights', 'Knights recruited', (t) => t.knights],
        ['drew', 'Progress cards drawn', (t) => t.drew, 0, 1],
        ['bought', 'Development cards bought', (t) => t.bought],
        ['soldiers', 'Knight cards played', (t) => t.soldiers, 0, 1],
        ['razed', 'Cities lost to barbarians', (t) => t.razed],
      ]],
    ];
    return groups.map(([name, rows]) => ({
      name,
      rows: rows.filter((r) => r && !(tally.skip && r[4])).map(([id, label, f, always]) => ({ id, label, always, values: tally.p.map(f) }))
        .filter((r) => r.always || r.values.some((n) => n)).map(({ id, label, values }) => ({ id, label, values })),
    })).filter((g) => g.rows.length);
  }

  /* The whole recap, or null when there is nothing to say (the game is not over, or has no winner). */
  Recap.build = function (E, state, me) {
    if (!state || state.phase !== 'over' || state.winner == null || !state.players || !state.players[state.winner]) return null;
    const tally = current(E, state, null);
    if (!tally.p || tally.p.length !== state.players.length) return null;
    const seen = me == null ? -1 : me;
    const order = state.players.map((pl) => pl.id).sort((a, b) => (b === state.winner) - (a === state.winner) || E.vp(state, b) - E.vp(state, a) || a - b);
    const used = {};
    return { story: tellStory(E, state, tally, seen), players: order.map((p) => judge(E, state, tally, seen, p, used)), stats: tellStats(E, state, tally) };
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  Recap.html = function (E, state, me, pname) {
    let r = null;
    try { r = Recap.build(E, state, me); } catch (err) { r = null; } // a recap must never keep the final scores from showing
    if (!r) return '';
    const line = (cls, label, a) => `<p class="rc-${cls}"><b>${label}</b><span>${a.map(esc).join(' ')}</span></p>`;
    const seats = r.players.map((x) => x.p);
    const row = (x) => {
      const top = Math.max.apply(null, x.values), alone = top > 0 && x.values.filter((n) => n === top).length === 1;
      return `<tr><th scope="row">${esc(x.label)}</th>${seats.map((p) => `<td>${alone && x.values[p] === top ? `<b>${top}</b>` : x.values[p]}</td>`).join('')}</tr>`;
    };
    // the names head every group, so they are never far off when the dialog is scrolled
    const stats = `<h3>The numbers</h3><div class="tablewrap" tabindex="0" role="region" aria-label="Stats for each player"><table class="rc-stats">` +
      r.stats.map((g) => `<tbody><tr class="rc-group"><th scope="rowgroup">${esc(g.name)}</th>${seats.map((p) => `<th scope="col">${pname(p)}</th>`).join('')}</tr>${g.rows.map(row).join('')}</tbody>`).join('') +
      `</table></div><p class="muted rc-key">The highest in each row is in bold. Pieces placed in the setup are not counted.</p>`;
    return `<section class="recap" aria-label="Game recap"><h3>How it went</h3><p class="rc-story">${r.story.map(esc).join(' ')}</p>` +
      `<ul class="rc-players">` + r.players.map((x) => `<li><div class="rc-name">${pname(x.p)}</div>${line('good', 'Good', x.good)}${line('bad', 'Bad', x.bad)}</li>`).join('') + `</ul>${stats}</section>`;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
