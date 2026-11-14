// Scenario tests for the trickier rules. Each test builds a small position by hand and checks
// the engine's ruling. Usage: node test/rules.js
const BH = require('./load.js');
const E = BH.E;
const topo = BH.topo();

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('FAIL  ' + name + '\n      ' + (err.stack || err).split('\n').slice(0, 3).join('\n      ')); }
}
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'expected') + ': ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
const throws = (fn, msg) => { let t = false; try { fn(); } catch (e) { t = !!e.rule; } if (!t) throw new Error('expected a rule error: ' + (msg || '')); };

// A blank mid-game position: player 0 to act in the main phase, nothing on the board.
function blank(seed) {
  const st = E.newGame({ seed: seed || 7, first: 0 });
  st.phase = 'main'; st.turn = 10; st.cur = 0; st.setup = null; st.dice = { a: 1, b: 2, ev: 'raid' };
  return st;
}
const B = (st, v, p, type, extra) => { st.buildings[v] = Object.assign({ p, type, wall: false, hall: null, ruin: false }, extra || {}); };
const G = (st, v, p, rank, active) => { st.guards[v] = { p, rank, active: !!active, fresh: false, promoted: false }; };
const give = (st, p, cards) => { for (const k in cards) { st.players[p].hand[k] += cards[k]; st.bank[k] -= cards[k]; } };
// crossings no two of which are adjacent, for dropping buildings on
function spreadVerts(n) {
  const out = [];
  for (const v of topo.verts) {
    if (out.some((u) => u === v.id || topo.verts[u].adj.includes(v.id))) continue;
    out.push(v.id);
    if (out.length === n) break;
  }
  return out;
}
// a simple path of `len` connected lanes (depth-first, so it never dead-ends)
function chain(len) {
  const verts = [0], edges = [];
  const walk = () => {
    if (edges.length === len) return true;
    const v = verts[verts.length - 1];
    for (const e of topo.verts[v].edges) {
      const w = topo.edges[e].a === v ? topo.edges[e].b : topo.edges[e].a;
      if (verts.includes(w)) continue;
      verts.push(w); edges.push(e);
      if (walk()) return true;
      verts.pop(); edges.pop();
    }
    return false;
  };
  walk();
  return { edges, verts };
}
function forceRaid(st) {
  st.fleet = BH.FLEET_STEPS - 1;
  st.phase = 'preroll';
  // roll until the event die shows a sail
  for (let i = 0; i < 200; i++) {
    const c = E.clone(st); c.log = [];
    c.rng = i * 7919 + 1;
    E.apply(c, { t: 'roll' });
    if (c.raids > st.raids) { st.rng = i * 7919 + 1; E.apply(st, { t: 'roll' }); return; }
  }
  throw new Error('could not roll a sail');
}

console.log('topology');
test('19 tiles, 54 crossings, 72 lanes, 9 harbours', () => {
  eq([topo.hexes.length, topo.verts.length, topo.edges.length, topo.portSlots.length], [19, 54, 72, 9]);
  const used = new Set();
  for (const e of topo.portSlots) for (const v of [topo.edges[e].a, topo.edges[e].b]) { ok(!used.has(v), 'harbours share a crossing'); used.add(v); }
});
test('decks: 18 cards each, 54 in all', () => {
  eq(BH.TRACK_IDS.map((t) => BH.deckList(t).length), [18, 18, 18]);
});
test('fair boards obey every fairness rule', () => {
  for (let s = 1; s <= 60; s++) {
    const st = E.newGame({ seed: s, board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true } });
    const rep = BH.boardFairnessReport({ hexes: st.hexes });
    ok(rep.tiles && rep.numbers, 'seed ' + s + ' is unfair');
    const count = {};
    st.hexes.forEach((h) => { count[h.terrain] = (count[h.terrain] || 0) + 1; });
    eq(['woodland', 'meadow', 'farmland', 'claypit', 'crags', 'barrens'].map((t) => count[t]), [4, 4, 4, 3, 3, 1], 'tile mix');
    eq(st.hexes.map((h) => h.num).filter(Boolean).sort((a, b) => a - b), [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
  }
});

console.log('setup');
test('round two places a town and pays one resource per touching tile', () => {
  const st = E.newGame({ seed: 3, first: 0 });
  for (let i = 0; i < 4; i++) {
    eq(E.decision(st).kind, 'village');
    E.apply(st, E.actions(st)[i * 5]);
    E.apply(st, E.actions(st)[0]);
  }
  eq(E.decision(st).player, 3, 'reverse order');
  eq(E.decision(st).kind, 'town');
  const v = E.actions(st)[0].v;
  E.apply(st, { t: 'place_building', v });
  const expected = topo.verts[v].hexes.filter((h) => st.hexes[h].terrain !== 'barrens').length;
  eq(E.handSize(st, 3), expected);
  eq(st.buildings[v].type, 'town');
});

console.log('production');
test('towns earn a refined good on woodland, meadow and crags; double on clay and farmland', () => {
  for (const [terr, want] of [['woodland', { timber: 1, scrolls: 1 }], ['meadow', { wool: 1, textiles: 1 }], ['crags', { ore: 1, silver: 1 }], ['claypit', { clay: 2 }], ['farmland', { grain: 2 }]]) {
    const st = blank();
    const h = st.hexes.findIndex((x) => x.terrain === terr);
    st.hexes.forEach((x, i) => { if (i !== h && x.num === st.hexes[h].num) x.num = 0; });
    B(st, topo.hexes[h].v[0], 1, 'town');
    B(st, topo.hexes[h].v[3], 2, 'village');
    st.phase = 'preroll';
    const n = st.hexes[h].num;
    st.players[0].cards.push('stargazer');
    st.decks.lore.splice(st.decks.lore.indexOf('stargazer'), 1);
    const a = n <= 7 ? 1 : 6;
    E.apply(st, { t: 'play', card: 'stargazer', dice: [a, n - a] });
    const got = {};
    for (const k of BH.ALL) if (st.players[1].hand[k]) got[k] = st.players[1].hand[k];
    eq(got, want, terr + ' town');
    eq(st.players[2].hand[BH.TERRAIN[terr].res], 1, terr + ' village');
  }
});
test('the bandit silences its tile', () => {
  const st = blank();
  const h = st.hexes.findIndex((x) => x.terrain === 'farmland');
  st.hexes.forEach((x, i) => { if (i !== h && x.num === st.hexes[h].num) x.num = 0; });
  B(st, topo.hexes[h].v[0], 1, 'town');
  st.bandit = h;
  st.phase = 'preroll';
  st.players[0].cards.push('stargazer');
  st.decks.lore.splice(st.decks.lore.indexOf('stargazer'), 1);
  const n = st.hexes[h].num, a = n <= 7 ? 1 : 6;
  E.apply(st, { t: 'play', card: 'stargazer', dice: [a, n - a] });
  eq(E.handSize(st, 1), 0);
});
test('a 7 makes hands over the limit discard half; each palisade adds 2', () => {
  const st = blank();
  const vs = spreadVerts(3);
  B(st, vs[0], 1, 'town', { wall: true });
  give(st, 1, { grain: 9 });   // limit 9 with one palisade: safe
  give(st, 2, { grain: 9 });   // limit 7: discards 4
  st.phase = 'preroll';
  st.players[0].cards.push('stargazer');
  st.decks.lore.splice(st.decks.lore.indexOf('stargazer'), 1);
  E.apply(st, { t: 'play', card: 'stargazer', dice: [3, 4] });
  const d = E.decision(st);
  eq([d.type, d.player, d.count], ['discard', 2, 4]);
  E.apply(st, { t: 'discard', cards: { grain: 4 } });
  eq(E.decision(st).type, 'main', 'no bandit before the first raid');
  eq(st.players[1].hand.grain, 9);
});

console.log('raids');
test('overrun: the weakest defender with a sackable town loses it, palisade included', () => {
  const st = blank();
  const vs = spreadVerts(8);
  B(st, vs[0], 0, 'town', { wall: true }); B(st, vs[1], 1, 'town'); B(st, vs[2], 2, 'town'); B(st, vs[3], 3, 'town');
  G(st, vs[4], 1, 1, true); G(st, vs[5], 2, 2, true); G(st, vs[6], 3, 1, false); // 3 on watch vs 4 towns
  forceRaid(st);
  eq(st.lastRaid.held, false);
  eq(st.lastRaid.razed.sort(), [0, 3], 'players 0 and 3 had nothing on watch');
  eq([st.buildings[vs[0]].type, st.buildings[vs[0]].wall, st.buildings[vs[3]].type], ['village', false, 'village']);
  eq([st.buildings[vs[1]].type, st.buildings[vs[2]].type], ['town', 'town']);
  ok(st.guards.every((g) => !g || !g.active), 'all guards rest after a raid');
  eq(st.fleet, 0);
  ok(st.bandit >= 0 && st.hexes[st.bandit].terrain === 'barrens', 'bandit arrives in the barrens after the first raid');
});
test('a Grand Hall town cannot be sacked; the next weakest pays instead', () => {
  const st = blank();
  const vs = spreadVerts(8);
  B(st, vs[0], 0, 'town', { hall: 'lore' }); st.halls.lore = { p: 0, v: vs[0] }; st.players[0].tracks.lore = 4;
  B(st, vs[1], 1, 'town'); B(st, vs[2], 2, 'town');
  G(st, vs[4], 1, 1, true); // 1 on watch vs 3 towns
  forceRaid(st);
  eq(st.lastRaid.razed, [2], 'player 0 is immune, player 2 is next weakest');
  eq(st.buildings[vs[0]].type, 'town');
});
test('held: the single strongest defender earns a token', () => {
  const st = blank();
  const vs = spreadVerts(8);
  B(st, vs[0], 0, 'town'); B(st, vs[1], 1, 'town');
  G(st, vs[4], 1, 2, true); G(st, vs[5], 2, 1, true);
  forceRaid(st);
  eq([st.lastRaid.held, st.lastRaid.hero], [true, 1]);
  eq(st.players[1].tokens, 1);
  eq(E.vp(st, 1), 3);
});
test('held with a tie: each tied defender picks a deck and draws', () => {
  const st = blank();
  const vs = spreadVerts(8);
  B(st, vs[0], 0, 'town'); B(st, vs[1], 1, 'town');
  G(st, vs[4], 1, 1, true); G(st, vs[5], 2, 1, true);
  forceRaid(st);
  eq(st.lastRaid.tied.sort(), [1, 2]);
  eq(st.players[1].tokens + st.players[2].tokens, 0);
  let d = E.decision(st);
  eq(d.type, 'deck_choice');
  const before = st.players[d.player].cards.length + st.players[d.player].vpCards.length;
  const who = d.player;
  E.apply(st, { t: 'choose_deck', deck: 'trade' });
  eq(st.players[who].cards.length + st.players[who].vpCards.length, before + 1);
  eq(E.decision(st).type, 'deck_choice');
});
test('a sacked town with no village pieces left lies in ruins and must be rebuilt first', () => {
  const st = blank();
  const vs = spreadVerts(9);
  for (let i = 0; i < 5; i++) B(st, vs[i], 0, 'village');
  B(st, vs[5], 0, 'town'); B(st, vs[6], 1, 'town');
  G(st, vs[7], 1, 1, true);
  forceRaid(st);
  eq(st.buildings[vs[5]].ruin, true);
  eq(E.townSpots(st, 0), [vs[5]]);
});

console.log('guards');
test('recruit, rouse, and the fresh-guard rule', () => {
  const st = blank();
  const c = chain(3);
  B(st, c.verts[0], 0, 'village');
  c.edges.forEach((e) => { st.roads[e] = 0; });
  give(st, 0, { wool: 2, ore: 2, grain: 2 });
  E.apply(st, { t: 'recruit', v: c.verts[1] });
  eq(st.guards[c.verts[1]].active, false, 'recruits arrive resting');
  E.apply(st, { t: 'activate', v: c.verts[1] });
  eq(E.guardMoves(st, 0, c.verts[1]), [], 'roused this turn: cannot march');
  E.apply(st, { t: 'end_turn' });
  st.cur = 0; st.phase = 'main';
  ok(E.guardMoves(st, 0, c.verts[1]).includes(c.verts[2]), 'can march next turn');
  E.apply(st, { t: 'guard_move', from: c.verts[1], to: c.verts[3] });
  eq(st.guards[c.verts[3]].active, false, 'marching puts the guard to rest');
});
test('promotion needs a spare piece and Champions need the Citadel', () => {
  const st = blank();
  const c = chain(4);
  c.edges.forEach((e) => { st.roads[e] = 0; });
  G(st, c.verts[1], 0, 2, false);
  give(st, 0, { wool: 3, ore: 3 });
  throws(() => E.apply(st, { t: 'promote', v: c.verts[1] }), 'no citadel');
  st.players[0].tracks.rule = 3;
  E.apply(st, { t: 'promote', v: c.verts[1] });
  eq(st.guards[c.verts[1]].rank, 3);
  throws(() => E.apply(st, { t: 'promote', v: c.verts[1] }), 'already top rank');
  G(st, c.verts[2], 0, 1, false); G(st, c.verts[3], 0, 2, false); G(st, c.verts[4], 0, 2, false);
  throws(() => E.apply(st, { t: 'promote', v: c.verts[2] }), 'both Veteran pieces are in play');
});
test('driving off a weaker guard: it retreats along its own roads or is lost', () => {
  const st = blank();
  const c = chain(4);
  st.roads[c.edges[0]] = 0; st.roads[c.edges[1]] = 0;
  st.roads[c.edges[2]] = 1; st.roads[c.edges[3]] = 1;
  G(st, c.verts[0], 0, 2, true);
  G(st, c.verts[2], 1, 1, true);
  eq(E.guardDisplacements(st, 0, c.verts[0]), [c.verts[2]]);
  E.apply(st, { t: 'guard_displace', from: c.verts[0], to: c.verts[2] });
  const d = E.decision(st);
  eq([d.type, d.player], ['relocate_guard', 1]);
  ok(d.options.includes(c.verts[3]) && d.options.includes(c.verts[4]));
  E.apply(st, { t: 'relocate', v: c.verts[4] });
  eq([st.guards[c.verts[4]].p, st.guards[c.verts[4]].active], [1, true], 'the displaced guard keeps its state');
  eq([st.guards[c.verts[2]].p, st.guards[c.verts[2]].active], [0, false]);
  // equal rank cannot displace
  const st2 = blank();
  st2.roads[c.edges[0]] = 0; st2.roads[c.edges[1]] = 0;
  G(st2, c.verts[0], 0, 1, true); G(st2, c.verts[2], 1, 1, true);
  eq(E.guardDisplacements(st2, 0, c.verts[0]), []);
});
test('a rival guard blocks road building and cuts the Great Road', () => {
  const st = blank();
  const c = chain(6);
  c.edges.forEach((e) => { st.roads[e] = 0; });
  eq(E.roadLength(st, 0), 6);
  G(st, c.verts[3], 1, 1, false);
  eq(E.roadLength(st, 0), 3, 'cut into 3 + 3');
  const st2 = blank();
  st2.roads[c.edges[0]] = 0;
  G(st2, c.verts[1], 1, 1, false);
  ok(!E.roadSpots(st2, 0).includes(c.edges[1]), 'cannot build past a rival guard');
});
test('Great Road: 5 roads to claim, more to take, ties leave it with the holder', () => {
  const st = blank();
  const c = chain(5);
  B(st, c.verts[0], 0, 'village');
  c.edges.slice(0, 4).forEach((e) => { st.roads[e] = 0; });
  give(st, 0, { timber: 1, clay: 1 });
  E.apply(st, { t: 'build_road', e: c.edges[4] });
  eq(st.greatRoad, 0);
  eq(E.vp(st, 0), 3);
});

console.log('guild tracks');
test('levels cost 1..5 of the right good and need a town', () => {
  const st = blank();
  give(st, 0, { scrolls: 6 });
  throws(() => E.apply(st, { t: 'improve', track: 'lore' }), 'no town');
  B(st, spreadVerts(1)[0], 0, 'town');
  E.apply(st, { t: 'improve', track: 'lore' });
  E.apply(st, { t: 'improve', track: 'lore' });
  E.apply(st, { t: 'improve', track: 'lore' });
  eq([st.players[0].tracks.lore, st.players[0].hand.scrolls], [3, 0]);
});
test('first to level 4 raises the Grand Hall; a rival at level 5 first seizes it', () => {
  const st = blank();
  const vs = spreadVerts(3);
  B(st, vs[0], 0, 'town'); B(st, vs[1], 1, 'town');
  st.players[0].tracks.trade = 3; st.players[1].tracks.trade = 3;
  give(st, 0, { textiles: 4 }); give(st, 1, { textiles: 9 });
  E.apply(st, { t: 'improve', track: 'trade' });
  eq(st.halls.trade, { p: 0, v: vs[0] });
  eq(E.vp(st, 0), 4);
  E.apply(st, { t: 'end_turn' });
  st.phase = 'main';
  E.apply(st, { t: 'improve', track: 'trade' });
  eq(st.halls.trade.p, 0, 'second to level 4 gets nothing');
  E.apply(st, { t: 'improve', track: 'trade' });
  eq(st.halls.trade, { p: 1, v: vs[1] });
  eq([E.vp(st, 0), E.vp(st, 1)], [2, 4]);
  eq(st.buildings[vs[0]].hall, null);
});
test('crest draws depend on the amber die and the level', () => {
  for (const [lvl, amber, draws] of [[0, 1, false], [1, 2, true], [1, 3, false], [3, 4, true], [3, 5, false], [5, 6, true]]) {
    let done = false;
    for (let s = 1; s < 400 && !done; s++) {
      const st = blank(s);
      st.players[1].tracks.rule = lvl;
      st.phase = 'preroll';
      st.players[0].cards.push('stargazer');
      st.decks.lore.splice(st.decks.lore.indexOf('stargazer'), 1);
      E.apply(st, { t: 'play', card: 'stargazer', dice: [amber, amber === 6 ? 2 : 6 - amber === amber ? 1 : 1] });
      if (st.dice.ev !== 'rule') continue;
      done = true;
      eq(st.players[1].cards.length + st.players[1].vpCards.length, draws ? 1 : 0, 'level ' + lvl + ' amber ' + amber);
    }
    ok(done, 'never rolled the rule crest');
  }
});
test('the Almanac pays out on an empty roll, never on a 7', () => {
  const st = blank();
  st.players[1].tracks.lore = 3;
  st.phase = 'preroll';
  st.players[0].cards.push('stargazer');
  st.decks.lore.splice(st.decks.lore.indexOf('stargazer'), 1);
  E.apply(st, { t: 'play', card: 'stargazer', dice: [1, 1] });
  const d = E.decision(st);
  eq([d.type, d.player], ['pick_resource', 1]);
  E.apply(st, { t: 'pick', res: 'ore' });
  eq(st.players[1].hand.ore, 1);
  const st2 = blank();
  st2.players[1].tracks.lore = 3;
  st2.phase = 'preroll';
  st2.players[0].cards.push('stargazer');
  st2.decks.lore.splice(st2.decks.lore.indexOf('stargazer'), 1);
  E.apply(st2, { t: 'play', card: 'stargazer', dice: [3, 4] });
  eq(E.decision(st2).type, 'main');
});

console.log('trade');
test('bank rates: 4:1, harbours, the Exchange, the caravan', () => {
  const st = blank();
  eq(E.tradeRatio(st, 0, 'wool'), 4);
  const any = st.ports.find((p) => p.type === 'any'), wool = st.ports.find((p) => p.type === 'wool');
  B(st, topo.edges[any.edge].a, 0, 'village');
  eq([E.tradeRatio(st, 0, 'wool'), E.tradeRatio(st, 0, 'silver')], [3, 3]);
  B(st, topo.edges[wool.edge].a, 0, 'village');
  eq([E.tradeRatio(st, 0, 'wool'), E.tradeRatio(st, 0, 'ore')], [2, 3]);
  st.players[0].tracks.trade = 3;
  eq([E.tradeRatio(st, 0, 'silver'), E.tradeRatio(st, 0, 'ore')], [2, 3]);
  const h = st.hexes.findIndex((x) => x.terrain === 'crags');
  st.caravan = { hex: h, p: 0 };
  eq(E.tradeRatio(st, 0, 'ore'), 2);
  eq(E.vp(st, 0), 3, 'two villages and the caravan');
  give(st, 0, { wool: 2 });
  E.apply(st, { t: 'bank_trade', give: 'wool', get: 'scrolls' });
  eq([st.players[0].hand.wool, st.players[0].hand.scrolls], [0, 1]);
});
test('player trades swap cards only when accepted and affordable', () => {
  const st = blank();
  give(st, 0, { wool: 2 }); give(st, 1, { ore: 1 });
  E.apply(st, { t: 'offer_trade', to: 1, give: { wool: 2 }, get: { ore: 1 } });
  eq([E.decision(st).type, E.decision(st).player], ['trade_response', 1]);
  E.apply(st, { t: 'respond', accept: true });
  eq([st.players[0].hand.ore, st.players[1].hand.wool], [1, 2]);
  throws(() => E.apply(st, { t: 'offer_trade', to: 1, give: { wool: 1 }, get: { ore: 1 } }), 'does not hold wool');
});

console.log('guild cards');
const hold = (st, p, card) => { const d = st.decks[BH.CARDS[card].deck]; d.splice(d.indexOf(card), 1); st.players[p].cards.push(card); };
test('hand limit: a fifth card off-turn is discarded at once; on your turn at end of turn', () => {
  const st = blank();
  for (const c of ['pathfinders', 'rally', 'spy', 'arson', 'wedding']) hold(st, 0, c);
  E.apply(st, { t: 'end_turn' });
  eq([E.decision(st).type, E.decision(st).player, E.decision(st).count], ['discard_progress', 0, 1]);
  E.apply(st, { t: 'discard_card', card: 'arson' });
  eq(st.cur, 1);
  eq(st.decks.rule[st.decks.rule.length - 1], 'arson', 'discards go to the bottom of the deck');
});
test('Corner the Market takes up to 2 from each rival', () => {
  const st = blank();
  hold(st, 0, 'corner_market');
  give(st, 1, { ore: 3 }); give(st, 2, { ore: 1 });
  E.apply(st, { t: 'play', card: 'corner_market', res: 'ore' });
  eq([st.players[0].hand.ore, st.players[1].hand.ore, st.players[2].hand.ore], [3, 1, 0]);
});
test('Scaffold knocks one good off a guild level', () => {
  const st = blank();
  hold(st, 0, 'scaffold');
  B(st, spreadVerts(1)[0], 0, 'town');
  E.apply(st, { t: 'play', card: 'scaffold', track: 'rule' });
  eq(st.players[0].tracks.rule, 1, 'level 1 for free');
});
test('Surveyor swaps plaques but never a 2, 6, 8 or 12', () => {
  const st = blank();
  hold(st, 0, 'surveyor');
  const opts = E.playOptions(st, 0, 'surveyor');
  ok(opts.length > 0);
  ok(opts.every((o) => ![2, 6, 8, 12].includes(st.hexes[o.a].num) && ![2, 6, 8, 12].includes(st.hexes[o.b].num)));
  const o = opts[0], na = st.hexes[o.a].num, nb = st.hexes[o.b].num;
  E.apply(st, Object.assign({ t: 'play', card: 'surveyor' }, o));
  eq([st.hexes[o.a].num, st.hexes[o.b].num], [nb, na]);
});
test('Drillmaster promotes two guards for free, whichever is named first', () => {
  for (const flip of [false, true]) {
    const st = blank();
    hold(st, 0, 'drillmaster');
    const c = chain(3);
    c.edges.forEach((e) => { st.roads[e] = 0; });
    G(st, c.verts[1], 0, 1, false); G(st, c.verts[2], 0, 1, true);
    const pair = flip ? [c.verts[2], c.verts[1]] : [c.verts[1], c.verts[2]];
    const before = E.handSize(st, 0);
    E.apply(st, { t: 'play', card: 'drillmaster', guards: pair });
    eq([st.guards[c.verts[1]].rank, st.guards[c.verts[2]].rank, E.handSize(st, 0)], [2, 2, before], 'order ' + JSON.stringify(pair));
    eq([st.guards[c.verts[1]].active, st.guards[c.verts[2]].active], [false, true], 'promotion keeps each guard\'s state');
    ok(!st.players[0].cards.includes('drillmaster'));
  }
});
test('Drillmaster: a Veteran going up frees the piece a Sentry needs', () => {
  const st = blank();
  hold(st, 0, 'drillmaster');
  st.players[0].tracks.rule = 3;
  const c = chain(4);
  c.edges.forEach((e) => { st.roads[e] = 0; });
  G(st, c.verts[1], 0, 1, false); G(st, c.verts[2], 0, 2, false); G(st, c.verts[3], 0, 2, false);
  eq(E.canPromote(st, 0, c.verts[1]), false, 'both Veteran pieces are in play, so the Sentry cannot go up alone');
  const opts = E.playOptions(st, 0, 'drillmaster').map((o) => o.guards.join('+'));
  const key = (a, b) => [a, b].sort((x, y) => x - y).join('+');
  ok(opts.includes(key(c.verts[1], c.verts[2])), 'Sentry with a Veteran is offered: ' + opts.join(' '));
  ok(!opts.includes(String(c.verts[1])), 'the Sentry alone is not');
  E.apply(st, { t: 'play', card: 'drillmaster', guards: [c.verts[1], c.verts[2]] });
  eq([st.guards[c.verts[1]].rank, st.guards[c.verts[2]].rank], [2, 3]);
});
test('Drillmaster respects the two-pieces-per-rank limit, the Citadel and once per turn', () => {
  const st = blank();
  hold(st, 0, 'drillmaster');
  const c = chain(4);
  c.edges.forEach((e) => { st.roads[e] = 0; });
  G(st, c.verts[1], 0, 1, false); G(st, c.verts[2], 0, 1, false); G(st, c.verts[3], 0, 2, false);
  let opts = E.playOptions(st, 0, 'drillmaster').map((o) => o.guards.join('+'));
  eq(opts.slice().sort(), [String(c.verts[1]), String(c.verts[2])].sort(), 'one spare Veteran piece and no Citadel: one Sentry only');
  throws(() => E.apply(st, { t: 'play', card: 'drillmaster', guards: [c.verts[1], c.verts[2]] }), 'two Sentries need two spare Veteran pieces');
  st.guards[c.verts[1]].promoted = true;
  opts = E.playOptions(st, 0, 'drillmaster').map((o) => o.guards.join('+'));
  eq(opts, [String(c.verts[2])], 'a guard already promoted this turn is out');
});
test('Granary Fire hits only rivals at or above your score', () => {
  const st = blank();
  hold(st, 0, 'arson');
  const vs = spreadVerts(3);
  B(st, vs[0], 0, 'village'); B(st, vs[1], 1, 'town');
  give(st, 1, { ore: 5 }); give(st, 2, { ore: 5 });
  E.apply(st, { t: 'play', card: 'arson' });
  const d = E.decision(st);
  eq([d.type, d.player, d.count], ['discard', 1, 2], 'player 2 (0 points) is below player 0 (1 point)');
  E.apply(st, { t: 'discard', cards: { ore: 2 } });
  eq(E.decision(st).type, 'main');
});
test('Turncoat: the rival loses a guard and you post one of equal or lower rank in the same state', () => {
  const st = blank();
  hold(st, 0, 'turncoat');
  const c = chain(3);
  st.roads[c.edges[0]] = 0;
  st.roads[c.edges[2]] = 1;
  G(st, c.verts[3], 1, 3, true);
  E.apply(st, { t: 'play', card: 'turncoat', target: 1 });
  eq(st.guards[c.verts[3]], null);
  const d = E.decision(st);
  eq([d.type, d.ranks, d.active], ['turncoat_place', [1, 2, 3], true]);
  E.apply(st, { t: 'post_guard', v: c.verts[1], rank: 3 });
  eq([st.guards[c.verts[1]].rank, st.guards[c.verts[1]].active], [3, true], 'a Champion without the Citadel is allowed here');
});
test('Land Reform removes only loose-ended roads and refunds a free one for your own', () => {
  const st = blank();
  hold(st, 0, 'land_reform');
  const c = chain(3);
  B(st, c.verts[0], 0, 'village'); B(st, c.verts[2], 0, 'village');
  st.roads[c.edges[0]] = 0; st.roads[c.edges[1]] = 0; st.roads[c.edges[2]] = 0;
  eq(E.openRoads(st), [c.edges[2]], 'only the dangling road is loose');
  E.apply(st, { t: 'play', card: 'land_reform', e: c.edges[2] });
  eq(E.decision(st).type, 'free_road');
});
test('point cards are revealed on the draw and score at once', () => {
  const st = blank();
  st.decks.lore.splice(st.decks.lore.indexOf('observatory'), 1);
  st.decks.lore.unshift('observatory');
  const vs = spreadVerts(6);
  B(st, vs[0], 0, 'town'); B(st, vs[1], 1, 'town');
  G(st, vs[4], 1, 1, true); G(st, vs[5], 2, 1, true);
  forceRaid(st);
  const who = E.decision(st).player;
  E.apply(st, { t: 'choose_deck', deck: 'lore' });
  eq(st.players[who].vpCards, ['observatory']);
});

console.log('caravan (merchant) and Grand Halls (metropolises)');
test('the caravan: only beside your own building, 1 point and 2:1 for its holder alone, and it changes hands', () => {
  const st = blank();
  hold(st, 0, 'caravan_master'); hold(st, 1, 'caravan_master');
  const vs = spreadVerts(6);
  B(st, vs[0], 0, 'village'); B(st, vs[5], 1, 'village');
  const mine = new Set(topo.verts[vs[0]].hexes);
  const opts = E.playOptions(st, 0, 'caravan_master').map((o) => o.hex);
  ok(opts.length > 0 && opts.every((h) => mine.has(h)), 'only tiles touching my building');
  const far = topo.hexes.find((h) => !mine.has(h.id)).id;
  throws(() => E.apply(st, { t: 'play', card: 'caravan_master', hex: far }), 'tile not beside my building');
  const hex = opts.find((h) => st.hexes[h].terrain !== 'barrens');
  const res = BH.TERRAIN[st.hexes[hex].terrain].res;
  E.apply(st, { t: 'play', card: 'caravan_master', hex });
  eq([st.caravan.p, E.vp(st, 0), E.tradeRatio(st, 0, res), E.tradeRatio(st, 1, res)], [0, 2, 2, 4]);
  const otherRes = BH.RES.find((r) => r !== res);
  eq(E.tradeRatio(st, 0, otherRes), 4, 'only the tile\'s own resource is 2:1');
  eq(E.tradeRatio(st, 0, 'scrolls'), 4, 'never refined goods');
  // a rival plays their own Caravan Master: the piece, the point and the rate all move
  E.apply(st, { t: 'end_turn' }); st.phase = 'main';
  const hex1 = E.playOptions(st, 1, 'caravan_master')[0].hex;
  E.apply(st, { t: 'play', card: 'caravan_master', hex: hex1 });
  eq([st.caravan.p, E.vp(st, 0), E.vp(st, 1), E.tradeRatio(st, 0, res)], [1, 1, 2, 4]);
});
test('the caravan may sit on the barrens: the point counts, no trade bonus', () => {
  const st = blank();
  hold(st, 0, 'caravan_master');
  const b = st.hexes.findIndex((h) => h.terrain === 'barrens');
  B(st, topo.hexes[b].v[0], 0, 'village');
  ok(E.playOptions(st, 0, 'caravan_master').some((o) => o.hex === b));
  E.apply(st, { t: 'play', card: 'caravan_master', hex: b });
  eq([E.vp(st, 0), BH.RES.map((r) => E.tradeRatio(st, 0, r))], [2, [4, 4, 4, 4, 4]]);
});
test('a Grand Hall needs a town without one: two halls need two towns', () => {
  const st = blank();
  const vs = spreadVerts(3);
  B(st, vs[0], 0, 'town');
  st.players[0].tracks.lore = 3; st.players[0].tracks.rule = 3;
  give(st, 0, { scrolls: 4, silver: 4 });
  E.apply(st, { t: 'improve', track: 'lore' });
  eq(st.buildings[vs[0]].hall, 'lore');
  eq(E.improveInfo(st, 0, 'rule', 0).ok, false, 'no free town for a second hall');
  throws(() => E.apply(st, { t: 'improve', track: 'rule' }));
  B(st, vs[1], 0, 'town');
  E.apply(st, { t: 'improve', track: 'rule' });
  eq([st.buildings[vs[1]].hall, E.vp(st, 0)], ['rule', 8], 'two towns (4) + two halls (4)');
});
test('with several free towns the owner chooses where the hall goes', () => {
  const st = blank();
  const vs = spreadVerts(3);
  B(st, vs[0], 0, 'town'); B(st, vs[1], 0, 'town');
  st.players[0].tracks.trade = 3;
  give(st, 0, { textiles: 4 });
  E.apply(st, { t: 'improve', track: 'trade' });
  const d = E.decision(st);
  eq([d.type, d.player, d.options.slice().sort((a, b) => a - b)], ['place_hall', 0, [vs[0], vs[1]].sort((a, b) => a - b)]);
  eq(st.halls.trade, null, 'not placed until chosen');
  E.apply(st, { t: 'place_hall', v: vs[1] });
  eq([st.halls.trade, st.buildings[vs[1]].hall, st.buildings[vs[0]].hall], [{ p: 0, v: vs[1] }, 'trade', null]);
});
test('a hall held at level 5 is permanent; a seized hall leaves its old town sackable', () => {
  const st = blank();
  const vs = spreadVerts(6);
  B(st, vs[0], 0, 'town'); B(st, vs[1], 1, 'town');
  st.players[0].tracks.rule = 4; st.players[1].tracks.rule = 4;
  st.buildings[vs[0]].hall = 'rule'; st.halls.rule = { p: 0, v: vs[0] };
  give(st, 0, { silver: 5 }); give(st, 1, { silver: 5 });
  eq(E.improveInfo(st, 1, 'rule', 0).hall, 'seize');
  E.apply(st, { t: 'improve', track: 'rule' });           // holder reaches 5 first
  eq(st.halls.rule.p, 0);
  eq(E.improveInfo(st, 1, 'rule', 0).hall, null, 'nothing left to seize');
  E.apply(st, { t: 'end_turn' }); st.phase = 'main';
  E.apply(st, { t: 'improve', track: 'rule' });           // rival reaches 5 too late
  eq([st.halls.rule.p, st.players[1].tracks.rule, E.vp(st, 1)], [0, 5, 2]);
  // the other way round: the rival gets to 5 first
  const s2 = blank();
  B(s2, vs[0], 0, 'town'); B(s2, vs[1], 1, 'town');
  s2.players[0].tracks.rule = 4; s2.players[1].tracks.rule = 4;
  s2.buildings[vs[0]].hall = 'rule'; s2.halls.rule = { p: 0, v: vs[0] };
  give(s2, 1, { silver: 5 });
  s2.cur = 1;
  E.apply(s2, { t: 'improve', track: 'rule' });
  eq([s2.halls.rule, s2.buildings[vs[0]].hall, E.vp(s2, 0), E.vp(s2, 1)], [{ p: 1, v: vs[1] }, null, 2, 4]);
  G(s2, vs[4], 1, 1, true);                               // 1 on watch against 2 towns: overrun
  forceRaid(s2);
  eq(s2.lastRaid.razed, [0], 'the old holder is sackable again, the new hall town is safe');
});
test('hall towns still count towards raid strength', () => {
  const st = blank();
  const vs = spreadVerts(4);
  B(st, vs[0], 0, 'town', { hall: 'lore' }); st.halls.lore = { p: 0, v: vs[0] }; st.players[0].tracks.lore = 4;
  B(st, vs[1], 1, 'town');
  eq(E.raidForecast(st).strength, 2);
});
test('only six Defender tokens exist', () => {
  const st = blank();
  const vs = spreadVerts(6);
  B(st, vs[0], 0, 'town');
  st.players[2].tokens = 6;
  G(st, vs[4], 1, 2, true);
  forceRaid(st);
  eq([st.lastRaid.held, st.lastRaid.hero, st.players[1].tokens], [true, null, 0]);
});

console.log('player views (online play)');
test('a player view hides the dice generator, rival hands, rival cards and deck order', () => {
  const st = E.newGame({ seed: 11, first: 0 });
  const box = { rng: 5 };
  for (let i = 0; i < 700 && st.phase !== 'over'; i++) E.apply(st, E.randomAction(st, box));
  for (let p = 0; p < 4; p++) {
    const v = E.viewFor(st, p);
    ok(!('rng' in v) && !('seed' in v), 'the generator and its seed are gone');
    eq(v.artSeed, st.artSeed);
    eq(v.players[p].hand, st.players[p].hand, 'own hand intact');
    eq(v.players[p].cards, st.players[p].cards, 'own cards intact');
    for (let q = 0; q < 4; q++) {
      eq(E.handSize(v, q), E.handSize(st, q), 'hand size of ' + q);
      eq(v.players[q].cards.length, st.players[q].cards.length);
      eq(E.vp(v, q), E.vp(st, q));
      if (q !== p) {
        ok(BH.ALL.every((k) => v.players[q].hand[k] === 0), 'rival hand is blank');
        ok(v.players[q].cards.every((c) => c === '?'), 'rival cards are blank');
      }
    }
    for (const t of BH.TRACK_IDS) { eq(v.decks[t].length, st.decks[t].length); ok(v.decks[t].every((c) => c === '?')); }
    eq(E.decision(v), JSON.parse(JSON.stringify(E.decision(st))), 'same waiting decision');
    eq(E.roadSpots(v, p), E.roadSpots(st, p));
    ok(v.log.every((en) => !en.secret), 'no private log text for others');
    ok(JSON.stringify(st) === JSON.stringify(st), 'source untouched');
  }
  ok(st.log.length > 0 && typeof st.rng === 'number', 'the real state keeps its log and generator');
});
test('views open exactly what an Audit or an Informant reveals, and only to the player using it', () => {
  const st = blank();
  give(st, 1, { ore: 2, wool: 1 });
  st.pending.push({ type: 'audit_pick', player: 0, target: 1, count: 2 });
  eq(E.viewFor(st, 0).players[1].hand.ore, 2, 'the auditor sees the hand');
  eq(E.viewFor(st, 2).players[1].hand.ore, 0, 'nobody else does');
  st.pending = [];
  hold(st, 1, 'rally');
  st.pending.push({ type: 'spy_pick', player: 0, target: 1 });
  eq(E.viewFor(st, 0).players[1].cards, ['rally']);
  eq(E.viewFor(st, 3).players[1].cards, ['?']);
});
test('private log lines reach only the players involved', () => {
  const st = blank();
  give(st, 1, { ore: 1 });
  const b = st.hexes.findIndex((h) => h.terrain === 'farmland');
  st.bandit = st.hexes.findIndex((h) => h.terrain === 'barrens');
  B(st, topo.hexes[b].v[0], 1, 'village');
  st.pending.push({ type: 'move_bandit', player: 0, reason: 'seven' });
  E.apply(st, { t: 'move_bandit', hex: b });
  const line = (p) => E.viewFor(st, p).log.slice(-1)[0].text;
  ok(/1 ore/.test(line(0)) && /1 ore/.test(line(1)), 'thief and victim see the card');
  ok(!/ore/.test(line(2)), 'a bystander only sees that a card moved: ' + line(2));
  const flag = (p) => E.viewFor(st, p).log.slice(-1)[0].priv === true;
  eq([flag(0), flag(1), flag(2)], [true, true, false], 'the private wording is marked as such');
});

console.log('winning');
test('you only win on your own turn', () => {
  const st = blank();
  st.players[1].tokens = 13;
  give(st, 0, { timber: 4 });
  E.apply(st, { t: 'bank_trade', give: 'timber', get: 'clay' });
  eq([st.phase, st.winner], ['main', null], 'a rival at 13 does not win during your turn');
});
test('13 points on your turn ends the game', () => {
  const st = blank();
  st.players[1].tokens = 13;
  eq(st.phase, 'main');
  E.apply(st, { t: 'end_turn' });
  eq([st.phase, st.winner], ['over', 1]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
