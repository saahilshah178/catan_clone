// The game recap (src/core/recap.js) in all five games: plays whole bot games and checks what the final
// scores screen would say about them, plus the tally rules (hidden during play, survives a save, old saves).
// Usage: node test/recap.js [games per kind, default 3] [--print]     --print shows every recap
const BH = require('../server/core.js');
const CL = require('../server/clcore.js');
const SF = require('../server/sfcore.js');
const EP = require('../server/epcore.js');
const TB = require('../server/tbcore.js');

const N = parseInt(process.argv.slice(2).find((a) => !a.startsWith('--')) || '3', 10);
const print = process.argv.includes('--print');
const COLORS = ['crimson', 'azure', 'ivory', 'violet', 'onyx', 'amber', 'teal', 'rose'];
const NAMES = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Flo', 'Gus', 'Hal'];
const LEVELS = ['hard', 'medium', 'medium', 'easy', 'medium', 'easy', 'hard', 'easy'];

let checks = 0, fails = 0;
const ok = (cond, what) => { checks++; if (!cond) { fails++; console.error('FAIL ' + what); } };

const KINDS = [
  { id: 'Cities & Knights', E: BH.E, choose: (st, p) => BH.Bot.choose(st, st.players[p].bot) },
  { id: 'Oakhaven', E: CL.E, choose: (st, p) => CL.Bots.decide(st, p) },
  { id: 'Oakhaven, eight players', E: CL.E, seats: 8, choose: (st, p) => CL.Bots.decide(st, p) },
  { id: 'Cities & Knights, six players', E: BH.E, seats: 6, choose: (st, p) => BH.Bot.choose(st, st.players[p].bot) },
  ...SF.SCENARIOS.map((x) => x.id).map((s) => ({ id: 'Saltwind Isles, ' + s, E: SF.E, opts: { scenario: s }, choose: (st, p) => SF.Bots.decide(st, p) })),
  { id: 'Corsair Reach', E: EP.E, choose: (st, p) => EP.Bots.decide(st, p, st.players[p].bot) },
  ...TB.SCENARIOS.map((s) => ({ id: 'Traders & Barbarians, ' + s, E: TB.E, opts: { scenario: s }, choose: (st, p) => TB.Bots.decide(TB.E.viewFor(st, p), p) })),
  { id: 'Traders & Barbarians, ports and events', E: TB.E, opts: { scenario: 'base', variants: { ports: true, events: true, friendlyRobber: true } }, choose: (st, p) => TB.Bots.decide(TB.E.viewFor(st, p), p) },
  { id: 'Traders & Barbarians, two players', E: TB.E, seats: 2, opts: { scenario: 'base', variants: { two: true } }, choose: (st, p) => TB.Bots.decide(TB.E.viewFor(st, p), p) },
];

const newGame = (K, seed) => K.E.newGame(Object.assign({
  seed, players: Array.from({ length: K.seats || 4 }, (_, i) => ({ name: NAMES[i], color: COLORS[i], bot: LEVELS[(i + seed) % LEVELS.length] })),
}, K.opts || {}));
const actorOf = (d) => (d.player != null ? d.player : d.p);

/* Plays on to the end. Halfway in, the game goes through JSON as a save does, and the log is trimmed as both
 * the page and the room server trim it. */
function play(K, seed, each, wholeLog) {
  let st = newGame(K, seed);
  const box = { rng: seed }, threw = {}, hit = {};
  for (let n = 0; st.phase !== 'over' && n < 60000 && st.turn < 500; n++) {
    let a = null;
    const d = K.E.decision(st), who = actorOf(d), was = st.robber;
    try { a = K.choose(st, who); } catch (err) { a = null; }
    if (!a || !K.E.tryApply(st, a).ok) K.E.apply(st, (a = K.E.randomAction(st, box)));
    if ((a.t || a.type) === 'discard' && d.type === 'discard') threw[who] = (threw[who] || 0) + Object.values(a.cards).reduce((x, y) => x + y, 0);
    // (Cities & Knights first stands the robber on the desert by rule, after the first raid: nobody put it there)
    if (st.robber >= 0 && st.robber !== was && !(K.E === BH.E && was < 0)) {
      for (const p of new Set(K.E.topo(st).hexes[st.robber].v.map((v) => st.buildings[v] && st.buildings[v].p))) if (st.players[p]) hit[p] = (hit[p] || 0) + 1;
    }
    if (n % 97 === 0) st = JSON.parse(JSON.stringify(st));
    if (!wholeLog && st.log.length > 200) st.log.splice(0, st.log.length - 200);
    if (each && n % 50 === 0) each(st);
  }
  st.threw = threw; st.hit = hit; // counted here, apart from the tally
  return st;
}

const rowsOf = (r) => { const out = {}; for (const g of r.stats) for (const x of g.rows) out[x.id] = x.values; return out; };

function sound(r, st, where) {
  ok(r && r.story.length >= 2 && r.story.length <= 6, where + ': a story of a few sentences');
  if (!r) return;
  ok(r.players.length === st.players.length && r.players[0].p === st.winner, where + ': every player once, the winner first');
  for (const g of r.stats) for (const x of g.rows) ok(x.values.length === st.players.length && x.values.every((n) => Number.isInteger(n) && n >= 0), where + ': a whole number for everybody: ' + x.label + ' ' + x.values);
  const all = r.story.slice();
  for (const x of r.players) {
    ok(x.good.length >= 1 && x.good.length <= 2 && x.bad.length >= 1 && x.bad.length <= 2, where + ': one or two lines a side for ' + x.p);
    all.push(...x.good, ...x.bad);
  }
  for (const s of all) {
    ok(/^[A-Z].*\.$/.test(s), where + ': a whole sentence: ' + s);
    ok(!/undefined|NaN|null|Infinity|\[object|\u2014|  /.test(s), where + ': clean text: ' + s);
    ok(s.length <= 220, where + ': short enough: ' + s);
  }
}

for (const K of KINDS) {
  const E = K.E;
  for (let g = 0; g < N; g++) {
    const seed = 4100 + 37 * g, where = K.id + ' seed ' + seed;
    const st = play(K, seed, (s) => {
      if (s.phase === 'over') return;
      ok(!('tally' in E.viewFor(s, 0)), where + ': no tally in a view during play');
      ok(!E.clone(s, false).tally, where + ': no tally on a trial copy');
      ok(!!s.tally, where + ': the trial copy leaves the real tally alone');
      ok(BH.Recap.build(E, s, 0) === null, where + ': no recap before the end');
    });
    if (st.phase !== 'over') { console.log(where + ': not finished by turn ' + st.turn + ', skipped'); continue; }
    const r = BH.Recap.build(E, st, 0);
    sound(r, st, where);
    if (print) {
      console.log('\n=== ' + where + '\n' + r.story.join(' '));
      for (const x of r.players) console.log('  ' + (x.p === 0 ? 'You' : st.players[x.p].name) + ' (' + E.vp(st, x.p) + ')\n    Good: ' + x.good.join(' ') + '\n    Bad:  ' + x.bad.join(' '));
    }
    // the tally against the engine's own books
    const last = st.tally.snaps[st.tally.snaps.length - 1];
    ok(st.players.every((pl) => last[pl.id + 1] === E.vp(st, pl.id)), where + ': the last score on the line is the final score');
    if (st.rolls) ok(st.tally.cards || st.tally.rolls.join() === st.rolls.join(), where + ': every roll counted');
    ok(!st.tally.late, where + ': tallied from the first turn');
    ok(st.players.every((pl) => st.tally.p[pl.id].lost7 === (st.threw[pl.id] || 0)), where + ': every discard counted');
    // the table of numbers
    const rows = rowsOf(r), add = (a) => a.reduce((x, y) => x + y, 0);
    ok(rows.lost7 && rows.deals && rows.swaps, where + ': 7s and trades are always in the table');
    ok(st.players.every((pl) => (rows.robber ? rows.robber[pl.id] : 0) === (st.hit[pl.id] || 0)), where + ': robber placements ' + rows.robber + ' against ' + JSON.stringify(st.hit));
    ok(add(rows.took || []) === add(rows.robbed || []), where + ': cards taken are cards lost, ' + rows.took + ' and ' + rows.robbed);
    ok(add(rows.deals) % 2 === 0, where + ': every trade has two sides');
    if (!st.tally.cards) ok(add(rows.rolled7 || []) === st.tally.sevens, where + ': every 7 has a roller');
    // (with two players a knight already played can be handed in for trade tokens)
    if (st.players[0].played && K.seats !== 2) ok(st.players.every((pl) => (rows.soldiers || [])[pl.id] === undefined || rows.soldiers[pl.id] === pl.played.filter((c) => c === 'knight').length), where + ': knight cards played');
    if (print) for (const y of r.stats) console.log('  ' + y.name + '\n' + y.rows.map((x) => '    ' + x.label.padEnd(36) + x.values.map((n) => String(n).padStart(5)).join('')).join('\n'));
    // a tally from the version before the table: the newer counts come from the log, or are left out
    const v1 = JSON.parse(JSON.stringify(st));
    v1.tally.v = 1;
    for (const t of v1.tally.p) for (const k of ['robber', 'sent', 'rolled7', 'mono', 'buys', 'soldiers', 'drew']) delete t[k];
    const r1 = BH.Recap.build(E, v1, 0);
    sound(r1, st, where + ' (older tally)');
    ok(!rowsOf(r1).robber && rowsOf(r1).lost7.join() === rows.lost7.join(), where + ': an older tally with a cut log leaves the short counts out');
    for (const x of r.players) {
      const said = x.good.concat(x.bad).join(' ');
      const has = (type) => st.buildings.some((b) => b && b.p === x.p && b.type === type);
      if (/(Never built|without ever building) a city/.test(said)) ok(!has('city'), where + ': ' + x.p + ' really has no city');
      for (const [k, title] of [['longestRoute', 'the Longest Route'], ['largestArmy', 'the Largest Army']]) {
        if (new RegExp('(Took|Got) ' + title).test(x.good.join(' '))) ok(st[k] === x.p, where + ': ' + x.p + ' really holds ' + title);
        if (x.bad.join(' ').includes('Lost ' + title)) ok(st[k] !== x.p, where + ': ' + x.p + ' really lost ' + title);
      }
    }
    // the same words online, where rivals' hands are hidden and the log is short
    for (const me of [0, st.players.length - 1]) {
      ok(JSON.stringify(BH.Recap.build(E, E.viewFor(st, me), me)) === JSON.stringify(BH.Recap.build(E, st, me)), where + ': seat ' + me + ' reads the same recap online');
    }
    ok(BH.Recap.html(E, E.viewFor(st, -1), -1, (p) => st.players[p].name).includes('How it went'), where + ': an onlooker gets one too');
    // a game saved before recaps: only what is left of the log
    const old = JSON.parse(JSON.stringify(st));
    delete old.tally;
    const q = BH.Recap.build(E, old, 0);
    sound(q, st, where + ' (old save)');
    ok(/before recaps/.test(q.story.join(' ')), where + ': an old save says so');
  }
}

// with the whole log still there, an old save has the same numbers as a game tallied from the start
for (const K of KINDS) {
  const st = play(K, 4100, null, true);
  if (st.phase !== 'over') continue;
  const want = rowsOf(BH.Recap.build(K.E, st, 0));
  delete want.blocked; // needs the board at every roll
  const old = JSON.parse(JSON.stringify(st));
  delete old.tally;
  const got = BH.Recap.build(K.E, old, 0);
  ok(JSON.stringify(rowsOf(got)) === JSON.stringify(want), K.id + ': the log alone gives the same numbers\n' + JSON.stringify(rowsOf(got)) + '\n' + JSON.stringify(want));
  ok(!/missing/.test(got.story.join(' ')), K.id + ': and nothing is called missing');
}

// names are somebody's typing: they are escaped
{
  const K = KINDS[1], st = play(K, 4100);
  st.players[st.winner].name = '<img src=x>';
  const h = BH.Recap.html(K.E, st, -1, () => 'x');
  ok(!h.includes('<img') && h.includes('&lt;img'), 'names are escaped');
}

console.log('\nrecap: ' + checks + ' checks, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
