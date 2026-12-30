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
function play(K, seed, each) {
  let st = newGame(K, seed);
  const box = { rng: seed }, threw = {};
  for (let n = 0; st.phase !== 'over' && n < 60000 && st.turn < 500; n++) {
    let a = null;
    const d = K.E.decision(st), who = actorOf(d);
    try { a = K.choose(st, who); } catch (err) { a = null; }
    if (!a || !K.E.tryApply(st, a).ok) K.E.apply(st, (a = K.E.randomAction(st, box)));
    if ((a.t || a.type) === 'discard' && d.type === 'discard') threw[who] = (threw[who] || 0) + Object.values(a.cards).reduce((x, y) => x + y, 0);
    if (n % 97 === 0) st = JSON.parse(JSON.stringify(st));
    if (st.log.length > 200) st.log.splice(0, st.log.length - 200);
    if (each && n % 50 === 0) each(st);
  }
  st.threw = threw; // counted here, apart from the tally
  return st;
}

function sound(r, st, where) {
  ok(r && r.story.length >= 2 && r.story.length <= 6, where + ': a story of a few sentences');
  if (!r) return;
  ok(r.players.length === st.players.length && r.players[0].p === st.winner, where + ': every player once, the winner first');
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

// names are somebody's typing: they are escaped
{
  const K = KINDS[1], st = play(K, 4100);
  st.players[st.winner].name = '<img src=x>';
  const h = BH.Recap.html(K.E, st, -1, () => 'x');
  ok(!h.includes('<img') && h.includes('&lt;img'), 'names are escaped');
}

console.log('\nrecap: ' + checks + ' checks, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
