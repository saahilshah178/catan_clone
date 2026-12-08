// Traders & Barbarians: rules tests for the "Fishing on Catan" scenario module (src/tb/core/sc_fishing.js),
// alone and combined with the variants (Catan for Two, events, friendly robber).  Usage: node test/tb/sc_fishing.js
const TB = require('./load.js');
const E = TB.E;
const { RES } = TB;
const F = TB.SC.fishing;

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('FAIL  ' + name + '\n      ' + (err.stack || String(err)).split('\n').slice(0, 5).join('\n      ')); }
}
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, key) => { o[key] = v[key]; return o; }, {}) : v));
const eq = (a, b, msg) => { if (canon(a) !== canon(b)) throw new Error((msg || 'expected') + ': ' + canon(b) + ', got ' + canon(a)); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
const snap = (st) => JSON.stringify(E.clone(st, false));
function refuses(st, action, msg) {
  const before = snap(st);
  let t = false;
  try { E.apply(st, action); } catch (e) { if (!e.rule) throw e; t = true; }
  if (!t) throw new Error('expected a rule error: ' + (msg || JSON.stringify(action)));
  if (snap(st) !== before) throw new Error('refused action changed the state: ' + JSON.stringify(action));
}
const sortN = (a) => a.slice().sort((x, y) => x - y);
function blank(opts) {
  const st = E.newGame(Object.assign({ seed: 7, first: 0, scenario: 'fishing' }, opts || {}));
  st.phase = 'main'; st.turn = 10; st.cur = 0; st.dice = { a: 1, b: 2 };
  st.setup.i = st.setup.order.length; st.setup.stage = 'building';
  return st;
}
const preroll = (st) => { st.phase = 'preroll'; st.dice = null; return st; };
const T = (st) => E.topo(st);
const B = (st, v, p, type) => { st.buildings[v] = { p, type: type || 'settlement' }; };
function setHand(st, p, cards) {
  for (const r of RES) { const n = cards[r] || 0; st.supply[r] += st.players[p].hand[r] - n; st.players[p].hand[r] = n; }
}
const dice = (sum) => { const a = Math.min(6, sum - 1); return [a, sum - a]; };
const roll = (st, sum) => E.apply(st, { t: 'roll', fixed: dice(sum) });
/* give player p fish (taken out of the supply so the 30 tokens stay counted) */
function giveFish(st, p, vals) {
  for (const x of vals) { const i = st.fishSupply.indexOf(x); ok(i >= 0, 'token in supply'); st.fishSupply.splice(i, 1); st.players[p].fish.push(x); }
}
function tokenCount(st) {
  let n = st.fishSupply.length + st.fishDiscard.length;
  for (const pl of st.players) n += pl.fish.length + (pl.boot ? 1 : 0);
  return n;
}
/* put these tokens on top of the supply (moved from inside it) */
function stack(st, vals) {
  for (const x of vals.slice().reverse()) { const i = st.fishSupply.lastIndexOf(x); ok(i >= 0, 'token in supply'); st.fishSupply.splice(i, 1); st.fishSupply.unshift(x); }
}
const ground = (st, num) => st.layout.fishGrounds.find((g) => g.num === num);
const pip = (st, p) => st.players[p].fish.length;

console.log('Fishing on Catan');
test('set-up: 30 face-down tokens (11 x 1, 10 x 2, 8 x 3, the boot), robber off the board, target 10', () => {
  const st = E.newGame({ seed: 3, scenario: 'fishing' });
  eq(st.fishSupply.length, 30);
  eq([1, 2, 3, 'boot'].map((k) => st.fishSupply.filter((x) => x === k).length), [11, 10, 8, 1]);
  eq([st.robber, st.target, st.players.map((p) => p.fish), st.players.map((p) => p.boot)], [-1, 10, [[], [], [], []], [false, false, false, false]]);
  eq(E.newGame({ seed: 3, scenario: 'fishing', variants: { ports: true } }).target, 11);
});
test('second setup settlement next to a fishing ground or the lake draws 1 fish token, the first does not', () => {
  const st = E.newGame({ seed: 5, scenario: 'fishing', first: 0 });
  const water = (v) => st.layout.fishGrounds.some((g) => g.verts.includes(v)) || T(st).verts[v].hexes.includes(st.layout.lake);
  let guard = 0;
  while (st.phase === 'setup' && guard++ < 50) {
    const d = E.decision(st);
    if (d.type === 'setup_building') {
      const spots = E.setupSpots(st);
      const v = spots.find(water);
      E.apply(st, { t: 'place_building', v: v != null ? v : spots[0] });
    } else E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  }
  eq(st.players.map((p) => p.fish.length + (p.boot ? 1 : 0)), [1, 1, 1, 1]);
  eq(tokenCount(st), 30);
});
test('fishing grounds produce: settlement 1, city 2, drawn active player first; neutral corners never fish', () => {
  const st = preroll(blank());
  const g = ground(st, 6);
  B(st, g.verts[0], 1, 'settlement'); B(st, g.verts[2], 2, 'city');
  stack(st, [3, 2, 1]);
  st.cur = 2;
  roll(st, 6);
  eq([st.players[2].fish, st.players[1].fish], [[3, 2], [1]], 'player 2 (active) draws first');
  eq(tokenCount(st), 30);
});
test('the lake produces fish on 2, 3, 11 and 12; the robber on the lake blocks all four', () => {
  for (const n of [2, 3, 11, 12]) {
    const st = preroll(blank());
    const v = T(st).hexes[st.layout.lake].v[0];
    B(st, v, 1, 'city');
    roll(st, n);
    eq(pip(st, 1) + (st.players[1].boot ? 1 : 0), 2, 'lake on ' + n);
  }
  const st = preroll(blank());
  B(st, T(st).hexes[st.layout.lake].v[0], 1);
  ok(E.robberHexes(st).includes(st.layout.lake), 'the robber may go onto the lake');
  ok(st.layout.fishGrounds.every((g) => !E.robberHexes(st).includes(g.hex)), 'never on a fishing ground');
  st.robber = st.layout.lake;
  roll(st, 11);
  eq(pip(st, 1), 0);
});
test('the old boot is revealed when drawn, does not count as a fish, and raises the holder\'s target by 1', () => {
  const st = preroll(blank());
  const g = ground(st, 8);
  B(st, g.verts[0], 1, 'city');
  st.fishSupply.splice(st.fishSupply.indexOf('boot'), 1);
  st.fishSupply.unshift('boot', 2);
  roll(st, 8);
  eq([st.players[1].fish, st.players[1].boot, E.target(st, 1), E.target(st, 0)], [[2], true, 11, 10]);
  const v = E.viewFor(st, 0);
  eq([v.players[1].boot, v.players[1].fish], [true, ['?']], 'the boot is public, the fish are not');
});
test('at 7 tokens a player may swap one token (once per turn) and then stops drawing', () => {
  const st = preroll(blank());
  giveFish(st, 1, [1, 1, 1, 2, 2, 3, 3]);
  const g = ground(st, 9);
  B(st, g.verts[0], 1, 'city'); B(st, g.verts[2], 2, 'settlement');
  roll(st, 9);
  eq(E.decision(st), { type: 'fish_swap', player: 1 });
  eq(E.actions(st), [{ t: 'skip' }, { t: 'fish_swap', value: 1 }, { t: 'fish_swap', value: 2 }, { t: 'fish_swap', value: 3 }]);
  refuses(st, { t: 'fish_swap', value: 5 });
  refuses(st, { t: 'pick', res: 'wood' });
  stack(st, [3]);
  E.apply(st, { t: 'fish_swap', value: 1 });
  eq(sortN(st.players[1].fish), [1, 1, 2, 2, 3, 3, 3]);
  eq(st.fishDiscard, [1]);
  eq(pip(st, 2) + (st.players[2].boot ? 1 : 0), 1, 'the next player still draws');
  eq(E.decision(st).type, 'main');
  eq(tokenCount(st), 30);
  // already swapped this turn: no second offer, nothing drawn
  st.flags.sc.swapped = { 1: true };
  const before = st.fishSupply.length;
  K_produce(st, 9);
  eq([E.decision(st).type, pip(st, 1), st.fishSupply.length], ['main', 7, before - 1]);
});
function K_produce(st, sum) { E.K.produce(st, sum); while (st.steps.length && !st.pending.length) { const s = st.steps.shift(); TB.SC.fishing.steps[s.k](st, s); } }
test('declining the swap keeps the tokens; the supply is rebuilt from the discards when empty', () => {
  const st = preroll(blank());
  giveFish(st, 1, [1, 1, 1, 2, 2, 3, 3]);
  B(st, ground(st, 4).verts[1], 1);
  roll(st, 4);
  E.apply(st, { t: 'skip' });
  eq([pip(st, 1), E.decision(st).type], [7, 'main']);
  const st2 = preroll(blank());
  B(st2, ground(st2, 5).verts[1], 1, 'city');
  // one token left in the supply, the rest (the boot aside) face up in the discards
  const rest = st2.fishSupply.splice(0).filter((x) => x !== 'boot');
  st2.fishSupply = [rest.shift()];
  st2.fishDiscard = rest;
  st2.players[2].boot = true;
  roll(st2, 5);
  eq(pip(st2, 1), 2);
  eq([st2.fishDiscard.length, st2.fishSupply.length], [0, 27], 'the discards were reshuffled into the supply');
  eq(tokenCount(st2), 30);
});
test('fish actions: costs 2/3/4/5/7, each paid separately, excess lost, needless tokens refused', () => {
  const st = blank();
  giveFish(st, 0, [3, 3, 2, 1]);
  setHand(st, 1, { ore: 2 });
  // 4 fish: take a resource of your choice
  refuses(st, { t: 'fish', what: 'take', res: 'ore', pay: [3] }, 'not enough');
  refuses(st, { t: 'fish', what: 'take', res: 'ore', pay: [3, 2, 1] }, 'the 1 is not needed... nor the 2');
  refuses(st, { t: 'fish', what: 'take', res: 'gold', pay: [3, 1] });
  refuses(st, { t: 'fish', what: 'take', res: 'ore', pay: [3, 3, 3] }, 'not held');
  E.apply(st, { t: 'fish', what: 'take', res: 'ore', pay: [3, 2] });
  eq([sortN(st.players[0].fish), st.players[0].hand.ore, st.fishDiscard], [[1, 3], 1, [3, 2]], 'overpaid by 1, which is lost');
  // 3 fish: steal
  refuses(st, { t: 'fish', what: 'steal', target: 2 }, 'empty hand');
  refuses(st, { t: 'fish', what: 'steal', target: 0 });
  E.apply(st, { t: 'fish', what: 'steal', target: 1 });
  eq([st.players[0].fish, st.players[0].hand.ore, st.players[1].hand.ore], [[1], 2, 1], 'automatic payment: the 3');
  refuses(st, { t: 'fish', what: 'remove_robber' }, 'robber off board and too few fish');
});
test('remove the robber (2), free road (5) and free development card (7)', () => {
  const st = blank();
  giveFish(st, 0, [2, 3, 2, 3, 3, 1]);
  st.robber = st.layout.lake;
  const acts = E.actions(st).filter((a) => a.t === 'fish');
  ok(acts.some((a) => a.what === 'remove_robber' && canon(a.pay) === canon([2])), 'cheapest payment listed');
  E.apply(st, { t: 'fish', what: 'remove_robber' });
  eq(st.robber, -1);
  const v = T(st).verts.find((x) => E.vertexOk(st, x.id) && !x.hexes.includes(-1)).id;
  B(st, v, 0);
  const e = E.roadSpots(st, 0, 'free')[0];
  refuses(st, { t: 'fish', what: 'road', e: -5 });
  E.apply(st, { t: 'fish', what: 'road', e, pay: [3, 2] });
  eq(st.roads[e], 0);
  const top = st.devDeck[0];
  const devs = st.players[0].devNew.length + st.players[0].vpCards;
  refuses(st, { t: 'fish', what: 'dev', pay: [3, 3] });
  E.apply(st, { t: 'fish', what: 'dev', pay: [3, 3, 1] });
  eq(st.players[0].devNew.length + st.players[0].vpCards, devs + 1);
  ok(top === 'victory_point' || st.players[0].devNew.includes(top));
  eq(st.players[0].fish, []);
  ok(!E.actions(st).some((a) => a.t === 'fish'));
});
test('fish actions may be taken before rolling; refused actions change nothing; every listed action applies', () => {
  const st = preroll(blank());
  giveFish(st, 0, [3, 3, 2, 2, 1, 1]);
  B(st, T(st).hexes[st.layout.lake].v[0], 0);
  st.robber = 5;
  setHand(st, 2, { wool: 1 });
  const list = E.actions(st).filter((a) => a.t === 'fish');
  ok(list.length > 5);
  for (const a of list) {
    const r = E.tryApply(E.clone(st, false), a);
    ok(r.ok, JSON.stringify(a) + ' ' + r.error);
  }
  E.apply(st, { t: 'fish', what: 'take', res: 'wood' });
  eq(st.phase, 'preroll');
});
test('fish are not resources: no discard on a 7, not stolen by the robber', () => {
  const st = preroll(blank());
  giveFish(st, 1, [3, 3, 3, 3, 3, 3, 3]);
  setHand(st, 1, { wood: 2 });
  const h = st.hexes.findIndex((x) => x.terrain === 'forest');
  B(st, T(st).hexes[h].v[0], 1);
  roll(st, 7);
  eq(E.decision(st).type, 'move_robber', 'no discard with 2 cards and 7 fish');
  E.apply(st, { t: 'move_robber', hex: h });
  eq([pip(st, 1), E.handSize(st, 1), E.handSize(st, 0)], [7, 1, 1]);
});
test('the old boot may be given on your turn to a player with at least as many public points', () => {
  const st = blank();
  const take = st.fishSupply.indexOf('boot'); st.fishSupply.splice(take, 1);
  st.players[0].boot = true;
  const vs = T(st).verts.filter((v) => E.vertexOk(st, v.id)).map((v) => v.id);
  B(st, vs[0], 0, 'city'); B(st, vs[10], 1, 'city'); B(st, vs[20], 2);
  st.players[2].vpCards = 3; // hidden points do not count
  eq(E.actions(st).filter((a) => a.t === 'give_boot'), [{ t: 'give_boot', to: 1 }]);
  refuses(st, { t: 'give_boot', to: 2 });
  refuses(st, { t: 'give_boot', to: 0 });
  E.apply(st, { t: 'give_boot', to: 1 });
  eq([st.players[0].boot, st.players[1].boot, E.target(st, 1)], [false, true, 11]);
  refuses(st, { t: 'give_boot', to: 1 }, 'no longer yours');
});
test('the boot holder needs 11 to win; 10 is not enough', () => {
  const st = blank();
  st.fishSupply.splice(st.fishSupply.indexOf('boot'), 1);
  st.players[0].boot = true;
  st.players[0].vpCards = 10;
  E.apply(st, { t: 'end_turn' });
  ok(st.phase !== 'over' && st.cur === 1, 'not a win with the boot');
  const st2 = blank();
  st2.players[0].vpCards = 10;
  E.apply(st2, { t: 'end_turn' });
  eq(st2.winner, 0);
});
test('viewFor hides the supply order and rival token values (counts stay visible)', () => {
  const st = blank();
  giveFish(st, 1, [3, 1]);
  giveFish(st, 0, [2]);
  const v = E.viewFor(st, 0);
  eq([v.fishSupply.length, v.fishSupply.every((x) => x === '?'), v.players[1].fish, v.players[0].fish], [st.fishSupply.length, true, ['?', '?'], [2]]);
  eq(E.viewFor(st, -1).players[0].fish, ['?']);
  eq(st.players[1].fish, [3, 1]);
});
test('Robber Flees (events) and the friendly-robber fallback take the robber off the board (no desert)', () => {
  const st = preroll(blank({ variants: { events: true } }));
  st.robber = st.layout.lake;
  st.eventDeck.unshift({ num: 4, ev: 'robber_flees' });
  E.apply(st, { t: 'roll' });
  eq(st.robber, -1);
  eq(E.robberHome(blank({ variants: { friendlyRobber: true } })), -1, 'the friendly fallback goes off the board');
});

console.log('Fishing on Catan + Catan for Two');
test('two players: 5 starting fish each (2 x 1, 2 x 2, 1 x 3), no trade tokens, no setup fish', () => {
  const st = E.newGame({ seed: 11, scenario: 'fishing', variants: { two: true }, first: 0 });
  eq(st.players.map((p) => sortN(p.fish)), [[1, 1, 2, 2, 3], [1, 1, 2, 2, 3]]);
  eq([st.fishSupply.length, st.players.map((p) => p.tradeTokens), st.tokenSupply], [20, [0, 0], 20]);
  let guard = 0;
  while (st.phase === 'setup' && guard++ < 50) {
    const d = E.decision(st);
    if (d.type === 'setup_building') {
      const spots = E.setupSpots(st);
      const v = spots.find((x) => st.layout.fishGrounds.some((g) => g.verts.includes(x)));
      E.apply(st, { t: 'place_building', v: v != null ? v : spots[0] });
    } else E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  }
  eq(st.players.map((p) => p.fish.length), [5, 5]);
  ok(!E.actions(st).some((a) => a.t === 'spend_tokens' || a.t === 'knight_tokens'));
  eq(tokenCount(st), 30);
});
test('two players: the player with fewer public points pays one fewer fish per action', () => {
  const st = blank({ variants: { two: true } });
  for (const pl of st.players) { st.fishSupply.push(...pl.fish); pl.fish = []; }
  const vs = T(st).verts.filter((v) => E.vertexOk(st, v.id) && !st.buildings[v.id] && !T(st).verts[v.id].adj.some((u) => st.buildings[u])).map((v) => v.id);
  B(st, vs[0], 1, 'city');
  st.players[0].vpCards = 4; // hidden: does not count
  eq([F.fishCost(st, 0, 'take'), F.fishCost(st, 1, 'take'), F.fishCost(st, 0, 'remove_robber')], [3, 4, 1]);
  giveFish(st, 0, [3]);
  E.apply(st, { t: 'fish', what: 'take', res: 'brick' });
  eq([st.players[0].hand.brick, st.players[0].fish], [1, []]);
});
test('two players: a fish road also builds a neutral road; fish come from production only', () => {
  const st = blank({ variants: { two: true } });
  const v = T(st).verts.find((x) => E.vertexOk(st, x.id) && !st.buildings[x.id] && !x.adj.some((u) => st.buildings[u]) && !x.hexes.some((h) => st.hexes[h].terrain === 'sea')).id;
  B(st, v, 0);
  E.apply(st, { t: 'fish', what: 'road', e: E.roadSpots(st, 0, 'free')[0] });
  eq(E.decision(st).type, 'neutral_road');
});

console.log('Fishing on Catan with 5 and 6 players');
const seatsOf = (n) => ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'].slice(0, n).map((nm, i) => ({ name: nm, color: 'c' + i }));
const big = (n, opts) => blank(Object.assign({ players: seatsOf(n) }, opts || {}));
function settleAll(st) {
  for (let i = 0; i < 60; i++) {
    const d = E.decision(st);
    if (d.type === 'main' || d.type === 'preroll' || d.type === 'over') return;
    if (d.type === 'fish_swap') E.apply(st, { t: 'skip' });
    else E.apply(st, E.actions(st)[0]);
  }
}
test('set-up 5-6: 44 tokens (15 x 1, 15 x 2, 13 x 3, the boot), two lakes, eight grounds, the 34-card deck', () => {
  for (const n of [5, 6]) {
    const st = E.newGame({ seed: 3, scenario: 'fishing', players: seatsOf(n) });
    eq(st.fishSupply.length, 44);
    eq([1, 2, 3, 'boot'].map((k) => st.fishSupply.filter((x) => x === k).length), [15, 15, 13, 1]);
    eq([st.layout.lakes.length, st.layout.fishGrounds.length, st.devDeck.length, st.robber, st.target], [2, 8, 34, 0 - 1, 10]);
    eq(st.players.map((p) => p.fish.length), new Array(n).fill(0));
  }
});
test('the second lake fishes on 4 and 10; the robber on one lake blocks only that lake', () => {
  const st = preroll(big(5));
  const [l1, l2] = st.layout.lakes;
  const corner = (h) => T(st).hexes[h].v.find((v) => !st.buildings[v] && !T(st).verts[v].adj.some((u) => st.buildings[u]) && !T(st).verts[v].hexes.includes(l1 === h ? l2 : l1)
    && !st.layout.fishGrounds.some((g) => g.verts.includes(v)));
  const v2 = corner(l2);
  B(st, v2, 2, 'city');
  // keep everything else quiet on a 4
  for (const g of st.layout.fishGrounds) if (g.num === 4) g.num = 5;
  roll(st, 4);
  settleAll(st);
  eq(pip(st, 2), 2, 'a city draws 2 tokens');
  st.robber = l2;
  st.phase = 'preroll'; st.flags.sc = {};
  roll(st, 10);
  settleAll(st);
  eq(pip(st, 2), 2, 'the robber scares the fish of that lake away');
  const v1 = corner(l1);
  B(st, v1, 3);
  st.phase = 'preroll';
  roll(st, 3);
  settleAll(st);
  eq(pip(st, 3), 1, 'the other lake still fishes');
});
test('player 2 spends fish and hands on the old boot during their part', () => {
  for (const n of [5, 6]) {
    const st = big(n);
    const p2 = E.second(st);
    giveFish(st, p2, [3, 1]);
    st.fishSupply.splice(st.fishSupply.indexOf('boot'), 1);
    st.players[p2].boot = true;
    E.apply(st, { t: 'end_turn' });
    eq(E.decision(st), { type: 'main', player: p2, paired: true });
    const acts = E.actions(st);
    ok(acts.some((a) => a.t === 'fish' && a.what === 'take'), 'fish actions listed for player 2');
    ok(acts.some((a) => a.t === 'give_boot'), 'the boot can be passed');
    E.apply(st, { t: 'fish', what: 'take', res: 'ore' });
    eq([st.players[p2].hand.ore, st.players[p2].fish], [1, []]);
    E.apply(st, { t: 'give_boot', to: (p2 + 1) % n });
    eq([st.players[p2].boot, st.players[(p2 + 1) % n].boot], [false, true]);
    eq(tokenCount(st), 44);
  }
});
test('5-6 setup: a second settlement on either lake or a ground draws a token', () => {
  const st = E.newGame({ seed: 6, scenario: 'fishing', first: 0, players: seatsOf(6) });
  const water = (v) => st.layout.fishGrounds.some((g) => g.verts.includes(v)) || T(st).verts[v].hexes.some((h) => st.layout.lakes.includes(h));
  let guard = 0;
  while (st.phase === 'setup' && guard++ < 80) {
    const d = E.decision(st);
    if (d.type === 'setup_building') {
      const spots = E.setupSpots(st);
      const lakeSpot = spots.find((x) => T(st).verts[x].hexes.includes(st.layout.lakes[1]));
      const v = d.round === 2 ? (lakeSpot != null ? lakeSpot : spots.find(water)) : spots.find((x) => !water(x));
      E.apply(st, { t: 'place_building', v });
    } else E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  }
  eq(st.players.map((p) => p.fish.length + (p.boot ? 1 : 0)), [1, 1, 1, 1, 1, 1]);
  eq(tokenCount(st), 44);
});

console.log('Fishing on Catan with 7 and 8 players');
test('set-up 7-8: 58 tokens (19 x 1, 20 x 2, 18 x 3, the boot), two lakes, ten grounds, the 43-card deck', () => {
  for (const n of [7, 8]) {
    const st = E.newGame({ seed: 3, scenario: 'fishing', players: seatsOf(n) });
    eq(st.fishSupply.length, 58);
    eq([1, 2, 3, 'boot'].map((k) => st.fishSupply.filter((x) => x === k).length), [19, 20, 18, 1]);
    eq([st.layout.lakes.length, st.layout.fishGrounds.length, st.devDeck.length, st.robber, st.target], [2, 10, 43, -1, 10]);
    eq(st.players.map((p) => p.fish.length), new Array(n).fill(0));
  }
});
test('7-8: a ground pays on its number to every building on its three corners', () => {
  const st = preroll(big(8));
  const g = st.layout.fishGrounds.find((x) => x.num === 4);
  const twin = st.layout.fishGrounds.find((x) => x.num === 4 && x !== g);
  ok(twin, 'two grounds show 4');
  for (const x of st.layout.fishGrounds) if (x !== g && x.num === 4) x.num = 5;
  B(st, g.verts[1], 6, 'city');
  roll(st, 4);
  settleAll(st);
  eq(pip(st, 6), 2, 'a city on the notch draws 2 tokens');
});
test('player 2 (four seats on) spends fish and hands on the old boot during their part with 7 and 8', () => {
  for (const n of [7, 8]) {
    const st = big(n);
    const p2 = E.second(st);
    eq(p2, 4);
    giveFish(st, p2, [3, 1]);
    st.fishSupply.splice(st.fishSupply.indexOf('boot'), 1);
    st.players[p2].boot = true;
    E.apply(st, { t: 'end_turn' });
    eq(E.decision(st), { type: 'main', player: p2, paired: true });
    E.apply(st, { t: 'fish', what: 'take', res: 'ore' });
    eq([st.players[p2].hand.ore, st.players[p2].fish], [1, []]);
    E.apply(st, { t: 'give_boot', to: (p2 + 1) % n });
    eq([st.players[p2].boot, st.players[(p2 + 1) % n].boot], [false, true]);
    eq(tokenCount(st), 58);
  }
});
test('7-8 setup: every second settlement on a lake or a ground draws a token', () => {
  const st = E.newGame({ seed: 6, scenario: 'fishing', first: 0, players: seatsOf(8) });
  const water = (v) => st.layout.fishGrounds.some((g) => g.verts.includes(v)) || T(st).verts[v].hexes.some((h) => st.layout.lakes.includes(h));
  let guard = 0;
  while (st.phase === 'setup' && guard++ < 100) {
    const d = E.decision(st);
    if (d.type === 'setup_building') {
      const spots = E.setupSpots(st);
      const v = d.round === 2 ? spots.find(water) : spots.find((x) => !water(x));
      E.apply(st, { t: 'place_building', v });
    } else E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  }
  eq(st.players.map((p) => p.fish.length + (p.boot ? 1 : 0)), new Array(8).fill(1));
  eq(tokenCount(st), 58);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
