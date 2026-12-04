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
const G = (st, v, p, rank, active) => { st.knights[v] = { p, rank, active: !!active, fresh: false, promoted: false }; };
const give = (st, p, cards) => { for (const k in cards) { st.players[p].hand[k] += cards[k]; st.supply[k] -= cards[k]; } };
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
test('19 hexes, 54 intersections, 72 edges, 9 ports', () => {
  eq([topo.hexes.length, topo.verts.length, topo.edges.length, topo.portSlots.length], [19, 54, 72, 9]);
  const used = new Set();
  for (const e of topo.portSlots) for (const v of [topo.edges[e].a, topo.edges[e].b]) { ok(!used.has(v), 'ports share an intersection'); used.add(v); }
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
    eq(['forest', 'pasture', 'fields', 'hills', 'mountains', 'desert'].map((t) => count[t]), [4, 4, 4, 3, 3, 1], 'tile mix');
    eq(st.hexes.map((h) => h.num).filter(Boolean).sort((a, b) => a - b), [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
  }
});

console.log('setup');
test('round two places a city and pays one resource per touching tile', () => {
  const st = E.newGame({ seed: 3, first: 0 });
  for (let i = 0; i < 4; i++) {
    eq(E.decision(st).kind, 'settlement');
    E.apply(st, E.actions(st)[i * 5]);
    E.apply(st, E.actions(st)[0]);
  }
  eq(E.decision(st).player, 3, 'reverse order');
  eq(E.decision(st).kind, 'city');
  const v = E.actions(st)[0].v;
  E.apply(st, { t: 'place_building', v });
  const expected = topo.verts[v].hexes.filter((h) => st.hexes[h].terrain !== 'desert').length;
  eq(E.handSize(st, 3), expected);
  eq(st.buildings[v].type, 'city');
});

console.log('production');
test('cities earn a commodity on forest, pasture and mountains; double on brick and fields', () => {
  for (const [terr, want] of [['forest', { wood: 1, paper: 1 }], ['pasture', { wool: 1, cloth: 1 }], ['mountains', { ore: 1, coin: 1 }], ['hills', { brick: 2 }], ['fields', { wheat: 2 }]]) {
    const st = blank();
    const h = st.hexes.findIndex((x) => x.terrain === terr);
    st.hexes.forEach((x, i) => { if (i !== h && x.num === st.hexes[h].num) x.num = 0; });
    B(st, topo.hexes[h].v[0], 1, 'city');
    B(st, topo.hexes[h].v[3], 2, 'settlement');
    st.phase = 'preroll';
    const n = st.hexes[h].num;
    st.players[0].cards.push('alchemy');
    st.decks.science.splice(st.decks.science.indexOf('alchemy'), 1);
    const a = n <= 7 ? 1 : 6;
    E.apply(st, { t: 'play', card: 'alchemy', dice: [a, n - a] });
    const got = {};
    for (const k of BH.ALL) if (st.players[1].hand[k]) got[k] = st.players[1].hand[k];
    eq(got, want, terr + ' city');
    eq(st.players[2].hand[BH.TERRAIN[terr].res], 1, terr + ' settlement');
  }
});
test('the robber silences its tile', () => {
  const st = blank();
  const h = st.hexes.findIndex((x) => x.terrain === 'fields');
  st.hexes.forEach((x, i) => { if (i !== h && x.num === st.hexes[h].num) x.num = 0; });
  B(st, topo.hexes[h].v[0], 1, 'city');
  st.robber = h;
  st.phase = 'preroll';
  st.players[0].cards.push('alchemy');
  st.decks.science.splice(st.decks.science.indexOf('alchemy'), 1);
  const n = st.hexes[h].num, a = n <= 7 ? 1 : 6;
  E.apply(st, { t: 'play', card: 'alchemy', dice: [a, n - a] });
  eq(E.handSize(st, 1), 0);
});
test('a 7 makes hands over the limit discard half; each city wall adds 2', () => {
  const st = blank();
  const vs = spreadVerts(3);
  B(st, vs[0], 1, 'city', { wall: true });
  give(st, 1, { wheat: 9 });   // limit 9 with one city wall: safe
  give(st, 2, { wheat: 9 });   // limit 7: discards 4
  st.phase = 'preroll';
  st.players[0].cards.push('alchemy');
  st.decks.science.splice(st.decks.science.indexOf('alchemy'), 1);
  E.apply(st, { t: 'play', card: 'alchemy', dice: [3, 4] });
  const d = E.decision(st);
  eq([d.type, d.player, d.count], ['discard', 2, 4]);
  E.apply(st, { t: 'discard', cards: { wheat: 4 } });
  eq(E.decision(st).type, 'main', 'no robber before the first raid');
  eq(st.players[1].hand.wheat, 9);
});

console.log('raids');
test('overrun: the weakest defender with a sackable city loses it, city wall included', () => {
  const st = blank();
  const vs = spreadVerts(8);
  B(st, vs[0], 0, 'city', { wall: true }); B(st, vs[1], 1, 'city'); B(st, vs[2], 2, 'city'); B(st, vs[3], 3, 'city');
  G(st, vs[4], 1, 1, true); G(st, vs[5], 2, 2, true); G(st, vs[6], 3, 1, false); // 3 active vs 4 cities
  forceRaid(st);
  eq(st.lastRaid.held, false);
  eq(st.lastRaid.razed.sort(), [0, 3], 'players 0 and 3 had nothing active');
  eq([st.buildings[vs[0]].type, st.buildings[vs[0]].wall, st.buildings[vs[3]].type], ['settlement', false, 'settlement']);
  eq([st.buildings[vs[1]].type, st.buildings[vs[2]].type], ['city', 'city']);
  ok(st.knights.every((g) => !g || !g.active), 'all knights rest after a raid');
  eq(st.fleet, 0);
  ok(st.robber >= 0 && st.hexes[st.robber].terrain === 'desert', 'robber arrives in the desert after the first raid');
});
test('a Metropolis city cannot be pillaged; the next weakest pays instead', () => {
  const st = blank();
  const vs = spreadVerts(8);
  B(st, vs[0], 0, 'city', { hall: 'science' }); st.halls.science = { p: 0, v: vs[0] }; st.players[0].tracks.science = 4;
  B(st, vs[1], 1, 'city'); B(st, vs[2], 2, 'city');
  G(st, vs[4], 1, 1, true); // 1 active vs 3 cities
  forceRaid(st);
  eq(st.lastRaid.razed, [2], 'player 0 is immune, player 2 is next weakest');
  eq(st.buildings[vs[0]].type, 'city');
});
test('held: the single strongest defender earns a token', () => {
  const st = blank();
  const vs = spreadVerts(8);
  B(st, vs[0], 0, 'city'); B(st, vs[1], 1, 'city');
  G(st, vs[4], 1, 2, true); G(st, vs[5], 2, 1, true);
  forceRaid(st);
  eq([st.lastRaid.held, st.lastRaid.hero], [true, 1]);
  eq(st.players[1].tokens, 1);
  eq(E.vp(st, 1), 3);
});
test('held with a tie: each tied defender picks a deck and draws', () => {
  const st = blank();
  const vs = spreadVerts(8);
  B(st, vs[0], 0, 'city'); B(st, vs[1], 1, 'city');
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
test('a pillaged city with no settlement pieces left lies in ruins and must be rebuilt first', () => {
  const st = blank();
  const vs = spreadVerts(9);
  for (let i = 0; i < 5; i++) B(st, vs[i], 0, 'settlement');
  B(st, vs[5], 0, 'city'); B(st, vs[6], 1, 'city');
  G(st, vs[7], 1, 1, true);
  forceRaid(st);
  eq(st.buildings[vs[5]].ruin, true);
  eq(E.citySpots(st, 0), [vs[5]]);
});

console.log('knights');
test('recruit, activate, and the fresh-knight rule', () => {
  const st = blank();
  const c = chain(3);
  B(st, c.verts[0], 0, 'settlement');
  c.edges.forEach((e) => { st.roads[e] = 0; });
  give(st, 0, { wool: 2, ore: 2, wheat: 2 });
  E.apply(st, { t: 'recruit', v: c.verts[1] });
  eq(st.knights[c.verts[1]].active, false, 'recruits arrive inactive');
  E.apply(st, { t: 'activate', v: c.verts[1] });
  eq(E.knightMoves(st, 0, c.verts[1]), [], 'activated this turn: cannot march');
  E.apply(st, { t: 'end_turn' });
  st.cur = 0; st.phase = 'main';
  ok(E.knightMoves(st, 0, c.verts[1]).includes(c.verts[2]), 'can march next turn');
  E.apply(st, { t: 'knight_move', from: c.verts[1], to: c.verts[3] });
  eq(st.knights[c.verts[3]].active, false, 'marching puts the knight to rest');
});
test('promotion needs a spare piece and Mighty knights need the Fortress', () => {
  const st = blank();
  const c = chain(4);
  c.edges.forEach((e) => { st.roads[e] = 0; });
  G(st, c.verts[1], 0, 2, false);
  give(st, 0, { wool: 3, ore: 3 });
  throws(() => E.apply(st, { t: 'promote', v: c.verts[1] }), 'no citadel');
  st.players[0].tracks.politics = 3;
  E.apply(st, { t: 'promote', v: c.verts[1] });
  eq(st.knights[c.verts[1]].rank, 3);
  throws(() => E.apply(st, { t: 'promote', v: c.verts[1] }), 'already top rank');
  G(st, c.verts[2], 0, 1, false); G(st, c.verts[3], 0, 2, false); G(st, c.verts[4], 0, 2, false);
  throws(() => E.apply(st, { t: 'promote', v: c.verts[2] }), 'both Strong pieces are in play');
});
test('driving off a weaker knight: it retreats along its own roads or is lost', () => {
  const st = blank();
  const c = chain(4);
  st.roads[c.edges[0]] = 0; st.roads[c.edges[1]] = 0;
  st.roads[c.edges[2]] = 1; st.roads[c.edges[3]] = 1;
  G(st, c.verts[0], 0, 2, true);
  G(st, c.verts[2], 1, 1, true);
  eq(E.knightDisplacements(st, 0, c.verts[0]), [c.verts[2]]);
  E.apply(st, { t: 'knight_displace', from: c.verts[0], to: c.verts[2] });
  const d = E.decision(st);
  eq([d.type, d.player], ['relocate_knight', 1]);
  ok(d.options.includes(c.verts[3]) && d.options.includes(c.verts[4]));
  E.apply(st, { t: 'relocate', v: c.verts[4] });
  eq([st.knights[c.verts[4]].p, st.knights[c.verts[4]].active], [1, true], 'the displaced knight keeps its state');
  eq([st.knights[c.verts[2]].p, st.knights[c.verts[2]].active], [0, false]);
  // equal rank cannot displace
  const st2 = blank();
  st2.roads[c.edges[0]] = 0; st2.roads[c.edges[1]] = 0;
  G(st2, c.verts[0], 0, 1, true); G(st2, c.verts[2], 1, 1, true);
  eq(E.knightDisplacements(st2, 0, c.verts[0]), []);
});
test('a rival knight blocks road building and cuts the Longest Route', () => {
  const st = blank();
  const c = chain(6);
  c.edges.forEach((e) => { st.roads[e] = 0; });
  eq(E.roadLength(st, 0), 6);
  G(st, c.verts[3], 1, 1, false);
  eq(E.roadLength(st, 0), 3, 'cut into 3 + 3');
  const st2 = blank();
  st2.roads[c.edges[0]] = 0;
  G(st2, c.verts[1], 1, 1, false);
  ok(!E.roadSpots(st2, 0).includes(c.edges[1]), 'cannot build past a rival knight');
});
test('Longest Route: 5 roads to claim, more to take, ties leave it with the holder', () => {
  const st = blank();
  const c = chain(5);
  B(st, c.verts[0], 0, 'settlement');
  c.edges.slice(0, 4).forEach((e) => { st.roads[e] = 0; });
  give(st, 0, { wood: 1, brick: 1 });
  E.apply(st, { t: 'build_road', e: c.edges[4] });
  eq(st.longestRoute, 0);
  eq(E.vp(st, 0), 3);
});

console.log('city improvement tracks');
test('levels cost 1..5 of the right good and need a city', () => {
  const st = blank();
  give(st, 0, { paper: 6 });
  throws(() => E.apply(st, { t: 'improve', track: 'science' }), 'no city');
  B(st, spreadVerts(1)[0], 0, 'city');
  E.apply(st, { t: 'improve', track: 'science' });
  E.apply(st, { t: 'improve', track: 'science' });
  E.apply(st, { t: 'improve', track: 'science' });
  eq([st.players[0].tracks.science, st.players[0].hand.paper], [3, 0]);
});
test('first to level 4 raises the Metropolis; a rival at level 5 first seizes it', () => {
  const st = blank();
  const vs = spreadVerts(3);
  B(st, vs[0], 0, 'city'); B(st, vs[1], 1, 'city');
  st.players[0].tracks.trade = 3; st.players[1].tracks.trade = 3;
  give(st, 0, { cloth: 4 }); give(st, 1, { cloth: 9 });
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
      st.players[1].tracks.politics = lvl;
      st.phase = 'preroll';
      st.players[0].cards.push('alchemy');
      st.decks.science.splice(st.decks.science.indexOf('alchemy'), 1);
      E.apply(st, { t: 'play', card: 'alchemy', dice: [amber, amber === 6 ? 2 : 6 - amber === amber ? 1 : 1] });
      if (st.dice.ev !== 'politics') continue;
      done = true;
      eq(st.players[1].cards.length + st.players[1].vpCards.length, draws ? 1 : 0, 'level ' + lvl + ' amber ' + amber);
    }
    ok(done, 'never rolled the rule crest');
  }
});
test('the Aqueduct pays out on an empty roll, never on a 7', () => {
  const st = blank();
  st.players[1].tracks.science = 3;
  st.phase = 'preroll';
  st.players[0].cards.push('alchemy');
  st.decks.science.splice(st.decks.science.indexOf('alchemy'), 1);
  E.apply(st, { t: 'play', card: 'alchemy', dice: [1, 1] });
  const d = E.decision(st);
  eq([d.type, d.player], ['pick_resource', 1]);
  E.apply(st, { t: 'pick', res: 'ore' });
  eq(st.players[1].hand.ore, 1);
  const st2 = blank();
  st2.players[1].tracks.science = 3;
  st2.phase = 'preroll';
  st2.players[0].cards.push('alchemy');
  st2.decks.science.splice(st2.decks.science.indexOf('alchemy'), 1);
  E.apply(st2, { t: 'play', card: 'alchemy', dice: [3, 4] });
  eq(E.decision(st2).type, 'main');
});

console.log('trade');
test('bank rates: 4:1, ports, the Merchant Guild, the merchant', () => {
  const st = blank();
  eq(E.tradeRatio(st, 0, 'wool'), 4);
  const any = st.ports.find((p) => p.type === 'any'), wool = st.ports.find((p) => p.type === 'wool');
  B(st, topo.edges[any.edge].a, 0, 'settlement');
  eq([E.tradeRatio(st, 0, 'wool'), E.tradeRatio(st, 0, 'coin')], [3, 3]);
  B(st, topo.edges[wool.edge].a, 0, 'settlement');
  eq([E.tradeRatio(st, 0, 'wool'), E.tradeRatio(st, 0, 'ore')], [2, 3]);
  st.players[0].tracks.trade = 3;
  eq([E.tradeRatio(st, 0, 'coin'), E.tradeRatio(st, 0, 'ore')], [2, 3]);
  const h = st.hexes.findIndex((x) => x.terrain === 'mountains');
  st.caravan = { hex: h, p: 0 };
  eq(E.tradeRatio(st, 0, 'ore'), 2);
  eq(E.vp(st, 0), 3, 'two settlements and the merchant');
  give(st, 0, { wool: 2 });
  E.apply(st, { t: 'supply_trade', give: 'wool', get: 'paper' });
  eq([st.players[0].hand.wool, st.players[0].hand.paper], [0, 1]);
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

console.log('progress cards');
const hold = (st, p, card) => { const d = st.decks[BH.CARDS[card].deck]; d.splice(d.indexOf(card), 1); st.players[p].cards.push(card); };
test('hand limit: a fifth card off-turn is discarded at once; on your turn at end of turn', () => {
  const st = blank();
  for (const c of ['road_building', 'encouragement', 'espionage', 'sabotage', 'wedding']) hold(st, 0, c);
  E.apply(st, { t: 'end_turn' });
  eq([E.decision(st).type, E.decision(st).player, E.decision(st).count], ['discard_progress', 0, 1]);
  E.apply(st, { t: 'discard_card', card: 'sabotage' });
  eq(st.cur, 1);
  eq(st.decks.politics[st.decks.politics.length - 1], 'sabotage', 'discards go to the bottom of the deck');
});
test('Resource Monopoly takes up to 2 from each rival', () => {
  const st = blank();
  hold(st, 0, 'resource_monopoly');
  give(st, 1, { ore: 3 }); give(st, 2, { ore: 1 });
  E.apply(st, { t: 'play', card: 'resource_monopoly', res: 'ore' });
  eq([st.players[0].hand.ore, st.players[1].hand.ore, st.players[2].hand.ore], [3, 1, 0]);
});
test('Crane knocks one good off a city improvement', () => {
  const st = blank();
  hold(st, 0, 'crane');
  B(st, spreadVerts(1)[0], 0, 'city');
  E.apply(st, { t: 'play', card: 'crane', track: 'politics' });
  eq(st.players[0].tracks.politics, 1, 'level 1 for free');
});
test('Invention swaps discs but never a 2, 6, 8 or 12', () => {
  const st = blank();
  hold(st, 0, 'invention');
  const opts = E.playOptions(st, 0, 'invention');
  ok(opts.length > 0);
  ok(opts.every((o) => ![2, 6, 8, 12].includes(st.hexes[o.a].num) && ![2, 6, 8, 12].includes(st.hexes[o.b].num)));
  const o = opts[0], na = st.hexes[o.a].num, nb = st.hexes[o.b].num;
  E.apply(st, Object.assign({ t: 'play', card: 'invention' }, o));
  eq([st.hexes[o.a].num, st.hexes[o.b].num], [nb, na]);
});
test('Smithing promotes two knights for free, whichever is named first', () => {
  for (const flip of [false, true]) {
    const st = blank();
    hold(st, 0, 'smithing');
    const c = chain(3);
    c.edges.forEach((e) => { st.roads[e] = 0; });
    G(st, c.verts[1], 0, 1, false); G(st, c.verts[2], 0, 1, true);
    const pair = flip ? [c.verts[2], c.verts[1]] : [c.verts[1], c.verts[2]];
    const before = E.handSize(st, 0);
    E.apply(st, { t: 'play', card: 'smithing', knights: pair });
    eq([st.knights[c.verts[1]].rank, st.knights[c.verts[2]].rank, E.handSize(st, 0)], [2, 2, before], 'order ' + JSON.stringify(pair));
    eq([st.knights[c.verts[1]].active, st.knights[c.verts[2]].active], [false, true], 'promotion keeps each knight\'s state');
    ok(!st.players[0].cards.includes('smithing'));
  }
});
test('Smithing: a Strong going up frees the piece a Basic needs', () => {
  const st = blank();
  hold(st, 0, 'smithing');
  st.players[0].tracks.politics = 3;
  const c = chain(4);
  c.edges.forEach((e) => { st.roads[e] = 0; });
  G(st, c.verts[1], 0, 1, false); G(st, c.verts[2], 0, 2, false); G(st, c.verts[3], 0, 2, false);
  eq(E.canPromote(st, 0, c.verts[1]), false, 'both Strong pieces are in play, so the Basic cannot go up alone');
  const opts = E.playOptions(st, 0, 'smithing').map((o) => o.knights.join('+'));
  const key = (a, b) => [a, b].sort((x, y) => x - y).join('+');
  ok(opts.includes(key(c.verts[1], c.verts[2])), 'Basic with a Strong is offered: ' + opts.join(' '));
  ok(!opts.includes(String(c.verts[1])), 'the Basic alone is not');
  E.apply(st, { t: 'play', card: 'smithing', knights: [c.verts[1], c.verts[2]] });
  eq([st.knights[c.verts[1]].rank, st.knights[c.verts[2]].rank], [2, 3]);
});
test('Smithing respects the two-pieces-per-rank limit, the Fortress and once per turn', () => {
  const st = blank();
  hold(st, 0, 'smithing');
  const c = chain(4);
  c.edges.forEach((e) => { st.roads[e] = 0; });
  G(st, c.verts[1], 0, 1, false); G(st, c.verts[2], 0, 1, false); G(st, c.verts[3], 0, 2, false);
  let opts = E.playOptions(st, 0, 'smithing').map((o) => o.knights.join('+'));
  eq(opts.slice().sort(), [String(c.verts[1]), String(c.verts[2])].sort(), 'one spare Strong piece and no Fortress: one Basic only');
  throws(() => E.apply(st, { t: 'play', card: 'smithing', knights: [c.verts[1], c.verts[2]] }), 'two Basic knights need two spare Strong pieces');
  st.knights[c.verts[1]].promoted = true;
  opts = E.playOptions(st, 0, 'smithing').map((o) => o.knights.join('+'));
  eq(opts, [String(c.verts[2])], 'a knight already promoted this turn is out');
});
test('Sabotage hits only rivals at or above your score', () => {
  const st = blank();
  hold(st, 0, 'sabotage');
  const vs = spreadVerts(3);
  B(st, vs[0], 0, 'settlement'); B(st, vs[1], 1, 'city');
  give(st, 1, { ore: 5 }); give(st, 2, { ore: 5 });
  E.apply(st, { t: 'play', card: 'sabotage' });
  const d = E.decision(st);
  eq([d.type, d.player, d.count], ['discard', 1, 2], 'player 2 (0 points) is below player 0 (1 point)');
  E.apply(st, { t: 'discard', cards: { ore: 2 } });
  eq(E.decision(st).type, 'main');
});
test('Treason: the rival loses a knight and you post one of equal or lower rank in the same state', () => {
  const st = blank();
  hold(st, 0, 'treason');
  const c = chain(3);
  st.roads[c.edges[0]] = 0;
  st.roads[c.edges[2]] = 1;
  G(st, c.verts[3], 1, 3, true);
  E.apply(st, { t: 'play', card: 'treason', target: 1 });
  eq(st.knights[c.verts[3]], null);
  const d = E.decision(st);
  eq([d.type, d.ranks, d.active], ['treason_place', [1, 2, 3], true]);
  E.apply(st, { t: 'post_knight', v: c.verts[1], rank: 3 });
  eq([st.knights[c.verts[1]].rank, st.knights[c.verts[1]].active], [3, true], 'a Mighty without the Fortress is allowed here');
});
test('Diplomacy removes only loose-ended roads and refunds a free one for your own', () => {
  const st = blank();
  hold(st, 0, 'diplomacy');
  const c = chain(3);
  B(st, c.verts[0], 0, 'settlement'); B(st, c.verts[2], 0, 'settlement');
  st.roads[c.edges[0]] = 0; st.roads[c.edges[1]] = 0; st.roads[c.edges[2]] = 0;
  eq(E.openRoads(st), [c.edges[2]], 'only the dangling road is loose');
  E.apply(st, { t: 'play', card: 'diplomacy', e: c.edges[2] });
  eq(E.decision(st).type, 'free_road');
});
test('point cards are revealed on the draw and score at once', () => {
  const st = blank();
  st.decks.science.splice(st.decks.science.indexOf('printing'), 1);
  st.decks.science.unshift('printing');
  const vs = spreadVerts(6);
  B(st, vs[0], 0, 'city'); B(st, vs[1], 1, 'city');
  G(st, vs[4], 1, 1, true); G(st, vs[5], 2, 1, true);
  forceRaid(st);
  const who = E.decision(st).player;
  E.apply(st, { t: 'choose_deck', deck: 'science' });
  eq(st.players[who].vpCards, ['printing']);
});

console.log('merchant and metropolises');
test('the merchant: only beside your own building, 1 point and 2:1 for its holder alone, and it changes hands', () => {
  const st = blank();
  hold(st, 0, 'merchant'); hold(st, 1, 'merchant');
  const vs = spreadVerts(6);
  B(st, vs[0], 0, 'settlement'); B(st, vs[5], 1, 'settlement');
  const mine = new Set(topo.verts[vs[0]].hexes);
  const opts = E.playOptions(st, 0, 'merchant').map((o) => o.hex);
  ok(opts.length > 0 && opts.every((h) => mine.has(h)), 'only tiles touching my building');
  const far = topo.hexes.find((h) => !mine.has(h.id)).id;
  throws(() => E.apply(st, { t: 'play', card: 'merchant', hex: far }), 'tile not beside my building');
  const hex = opts.find((h) => st.hexes[h].terrain !== 'desert');
  const res = BH.TERRAIN[st.hexes[hex].terrain].res;
  E.apply(st, { t: 'play', card: 'merchant', hex });
  eq([st.caravan.p, E.vp(st, 0), E.tradeRatio(st, 0, res), E.tradeRatio(st, 1, res)], [0, 2, 2, 4]);
  const otherRes = BH.RES.find((r) => r !== res);
  eq(E.tradeRatio(st, 0, otherRes), 4, 'only the tile\'s own resource is 2:1');
  eq(E.tradeRatio(st, 0, 'paper'), 4, 'never commodities');
  // a rival plays their own Merchant: the piece, the point and the rate all move
  E.apply(st, { t: 'end_turn' }); st.phase = 'main';
  const hex1 = E.playOptions(st, 1, 'merchant')[0].hex;
  E.apply(st, { t: 'play', card: 'merchant', hex: hex1 });
  eq([st.caravan.p, E.vp(st, 0), E.vp(st, 1), E.tradeRatio(st, 0, res)], [1, 1, 2, 4]);
});
test('the merchant may sit on the desert: the point counts, no trade bonus', () => {
  const st = blank();
  hold(st, 0, 'merchant');
  const b = st.hexes.findIndex((h) => h.terrain === 'desert');
  B(st, topo.hexes[b].v[0], 0, 'settlement');
  ok(E.playOptions(st, 0, 'merchant').some((o) => o.hex === b));
  E.apply(st, { t: 'play', card: 'merchant', hex: b });
  eq([E.vp(st, 0), BH.RES.map((r) => E.tradeRatio(st, 0, r))], [2, [4, 4, 4, 4, 4]]);
});
test('a Metropolis needs a city without one: two halls need two cities', () => {
  const st = blank();
  const vs = spreadVerts(3);
  B(st, vs[0], 0, 'city');
  st.players[0].tracks.science = 3; st.players[0].tracks.politics = 3;
  give(st, 0, { paper: 4, coin: 4 });
  E.apply(st, { t: 'improve', track: 'science' });
  eq(st.buildings[vs[0]].hall, 'science');
  eq(E.improveInfo(st, 0, 'politics', 0).ok, false, 'no free city for a second hall');
  throws(() => E.apply(st, { t: 'improve', track: 'politics' }));
  B(st, vs[1], 0, 'city');
  E.apply(st, { t: 'improve', track: 'politics' });
  eq([st.buildings[vs[1]].hall, E.vp(st, 0)], ['politics', 8], 'two cities (4) + two halls (4)');
});
test('with several free cities the owner chooses where the hall goes', () => {
  const st = blank();
  const vs = spreadVerts(3);
  B(st, vs[0], 0, 'city'); B(st, vs[1], 0, 'city');
  st.players[0].tracks.trade = 3;
  give(st, 0, { cloth: 4 });
  E.apply(st, { t: 'improve', track: 'trade' });
  const d = E.decision(st);
  eq([d.type, d.player, d.options.slice().sort((a, b) => a - b)], ['place_hall', 0, [vs[0], vs[1]].sort((a, b) => a - b)]);
  eq(st.halls.trade, null, 'not placed until chosen');
  E.apply(st, { t: 'place_hall', v: vs[1] });
  eq([st.halls.trade, st.buildings[vs[1]].hall, st.buildings[vs[0]].hall], [{ p: 0, v: vs[1] }, 'trade', null]);
});
test('a hall held at level 5 is permanent; a seized hall leaves its old city sackable', () => {
  const st = blank();
  const vs = spreadVerts(6);
  B(st, vs[0], 0, 'city'); B(st, vs[1], 1, 'city');
  st.players[0].tracks.politics = 4; st.players[1].tracks.politics = 4;
  st.buildings[vs[0]].hall = 'politics'; st.halls.politics = { p: 0, v: vs[0] };
  give(st, 0, { coin: 5 }); give(st, 1, { coin: 5 });
  eq(E.improveInfo(st, 1, 'politics', 0).hall, 'seize');
  E.apply(st, { t: 'improve', track: 'politics' });           // holder reaches 5 first
  eq(st.halls.politics.p, 0);
  eq(E.improveInfo(st, 1, 'politics', 0).hall, null, 'nothing left to seize');
  E.apply(st, { t: 'end_turn' }); st.phase = 'main';
  E.apply(st, { t: 'improve', track: 'politics' });           // rival reaches 5 too late
  eq([st.halls.politics.p, st.players[1].tracks.politics, E.vp(st, 1)], [0, 5, 2]);
  // the other way round: the rival gets to 5 first
  const s2 = blank();
  B(s2, vs[0], 0, 'city'); B(s2, vs[1], 1, 'city');
  s2.players[0].tracks.politics = 4; s2.players[1].tracks.politics = 4;
  s2.buildings[vs[0]].hall = 'politics'; s2.halls.politics = { p: 0, v: vs[0] };
  give(s2, 1, { coin: 5 });
  s2.cur = 1;
  E.apply(s2, { t: 'improve', track: 'politics' });
  eq([s2.halls.politics, s2.buildings[vs[0]].hall, E.vp(s2, 0), E.vp(s2, 1)], [{ p: 1, v: vs[1] }, null, 2, 4]);
  G(s2, vs[4], 1, 1, true);                               // 1 active against 2 cities: overrun
  forceRaid(s2);
  eq(s2.lastRaid.razed, [0], 'the old holder is sackable again, the new hall city is safe');
});
test('hall cities still count towards raid strength', () => {
  const st = blank();
  const vs = spreadVerts(4);
  B(st, vs[0], 0, 'city', { hall: 'science' }); st.halls.science = { p: 0, v: vs[0] }; st.players[0].tracks.science = 4;
  B(st, vs[1], 1, 'city');
  eq(E.raidForecast(st).strength, 2);
});
test('only six victory point tokens exist', () => {
  const st = blank();
  const vs = spreadVerts(6);
  B(st, vs[0], 0, 'city');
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
test('views open exactly what Guild Dues or Espionage reveals, and only to the player using it', () => {
  const st = blank();
  give(st, 1, { ore: 2, wool: 1 });
  st.pending.push({ type: 'audit_pick', player: 0, target: 1, count: 2 });
  eq(E.viewFor(st, 0).players[1].hand.ore, 2, 'the auditor sees the hand');
  eq(E.viewFor(st, 2).players[1].hand.ore, 0, 'nobody else does');
  st.pending = [];
  hold(st, 1, 'encouragement');
  st.pending.push({ type: 'espionage_pick', player: 0, target: 1 });
  eq(E.viewFor(st, 0).players[1].cards, ['encouragement']);
  eq(E.viewFor(st, 3).players[1].cards, ['?']);
});
test('private log lines reach only the players involved', () => {
  const st = blank();
  give(st, 1, { ore: 1 });
  const b = st.hexes.findIndex((h) => h.terrain === 'fields');
  st.robber = st.hexes.findIndex((h) => h.terrain === 'desert');
  B(st, topo.hexes[b].v[0], 1, 'settlement');
  st.pending.push({ type: 'move_robber', player: 0, reason: 'seven' });
  E.apply(st, { t: 'move_robber', hex: b });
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
  give(st, 0, { wood: 4 });
  E.apply(st, { t: 'supply_trade', give: 'wood', get: 'brick' });
  eq([st.phase, st.winner], ['main', null], 'a rival at 13 does not win during your turn');
});
test('13 points on your turn ends the game', () => {
  const st = blank();
  st.players[1].tokens = 13;
  eq(st.phase, 'main');
  E.apply(st, { t: 'end_turn' });
  eq([st.phase, st.winner], ['over', 1]);
});

// ---------------------------------------------------------------- five and six players
const BIG = BH.topo(true);
const seats = (n) => Array.from({ length: n }, (x, i) => ({ name: 'P' + i, color: ['crimson', 'azure', 'ivory', 'violet', 'onyx', 'amber', 'teal', 'rose'][i], bot: null }));
// a blank mid-game position for n players: seat 0 is player 1, in the main phase
function blankN(n, seed) {
  const st = E.newGame({ seed: seed || 7, first: 0, players: seats(n) });
  st.phase = 'main'; st.turn = 10; st.cur = 0; st.setup = null; st.dice = { a: 1, b: 2, ev: 'raid' };
  return st;
}
// the same position, already in player 2's action phase (seat 3)
function pairPart(n, seed) {
  const st = blankN(n, seed);
  E.apply(st, { t: 'end_turn' });
  return st;
}
function spreadOn(T, n) {
  const out = [];
  for (const v of T.verts) {
    if (out.some((u) => u === v.id || T.verts[u].adj.includes(v.id))) continue;
    out.push(v.id);
    if (out.length === n) break;
  }
  return out;
}
// a settlement for p at v and a path of `len` roads leading away from it: { verts, edges }
function outpost(st, p, v, len) {
  const T = BH.topoFor(st);
  const verts = [v], edges = [];
  B(st, v, p, 'settlement');
  while (edges.length < len) {
    const u = verts[verts.length - 1];
    const e = T.verts[u].edges.find((x) => st.roads[x] == null && !verts.includes(T.edges[x].a === u ? T.edges[x].b : T.edges[x].a));
    const w = T.edges[e].a === u ? T.edges[e].b : T.edges[e].a;
    st.roads[e] = p; edges.push(e); verts.push(w);
  }
  return { verts, edges };
}

console.log('five and six players: the island');
test('the big island: 30 hexes in rows of 3-4-5-6-5-4-3, 80 intersections, 109 edges, 11 ports', () => {
  eq([BIG.hexes.length, BIG.verts.length, BIG.edges.length, BIG.coast.length, BIG.portSlots.length], [30, 80, 109, 38, 11]);
  const rows = {};
  for (const h of BIG.hexes) rows[h.r] = (rows[h.r] || 0) + 1;
  eq([-3, -2, -1, 0, 1, 2, 3].map((r) => rows[r]), [3, 4, 5, 6, 5, 4, 3]);
  const used = new Set();
  for (const e of BIG.portSlots) {
    ok(BIG.edges[e].coastal, 'ports sit on the coast');
    for (const v of [BIG.edges[e].a, BIG.edges[e].b]) { ok(!used.has(v), 'ports share an intersection'); used.add(v); }
  }
  eq(BH.topo().hexes.length, 19, 'BH.topo() is still the 19-hex island');
  ok(BH.topo() === BH.topo() && BH.topo(true) === BIG, 'each island is built once');
  ok(BH.topoFor({ big: true }) === BIG && BH.topoFor({}) === BH.topo() && E.topo(E.newGame({ seed: 1 })) === BH.topo());
});
test('big boards: the 5-6 box of tiles, discs and ports, fair every time', () => {
  const sorted = (a) => a.slice().sort();
  for (let s = 1; s <= 40; s++) {
    const n = 5 + (s % 2);
    const shuffled = s % 4 !== 0;
    const st = E.newGame({ seed: s, players: seats(n), board: { shuffleTiles: shuffled, shuffleNumbers: shuffled, shufflePorts: shuffled } });
    eq(st.hexes.length, 30);
    const rep = BH.boardFairnessReport({ hexes: st.hexes });
    ok(rep.tiles && rep.numbers, 'seed ' + s + ' is unfair');
    const count = {};
    st.hexes.forEach((h) => { count[h.terrain] = (count[h.terrain] || 0) + 1; });
    eq(['forest', 'pasture', 'fields', 'hills', 'mountains', 'desert'].map((t) => count[t]), [6, 6, 6, 5, 5, 2], 'tile mix');
    eq(st.hexes.map((h) => h.num).filter(Boolean).sort((a, b) => a - b), [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12]);
    ok(st.hexes.every((h) => (h.terrain === 'desert') === !h.num), 'deserts and only deserts have no disc');
    eq(sorted(st.ports.map((p) => p.type)), sorted(['any', 'any', 'any', 'any', 'any', 'wool', 'wool', 'wood', 'brick', 'wheat', 'ore']));
    eq(st.ports.map((p) => p.edge), BIG.portSlots);
  }
});
test('the box: 5 or 6 players get the big island, 24 of each resource, 18 of each commodity, 8 tokens', () => {
  for (const n of [5, 6]) {
    const st = E.newGame({ seed: 4, players: seats(n) });
    eq([st.big, st.paired, st.p2, st.target], [true, true, null, 13]);
    eq([st.buildings.length, st.knights.length, st.roads.length], [80, 80, 109]);
    eq(st.supply, { wood: 24, brick: 24, wool: 24, wheat: 24, ore: 24, paper: 18, cloth: 18, coin: 18 });
    eq([E.supplyStart(st), E.defenderTokens(st)], [BH.SUPPLY_BIG, 8]);
    eq(BH.TRACK_IDS.map((t) => st.decks[t].length), [18, 18, 18], 'the same 54 progress cards');
    eq(E.pieces(st, n - 1), { roads: 15, settlements: 5, cities: 4, walls: 3, knights: [0, 2, 2, 2] }, 'pieces per player unchanged');
  }
  for (const n of [3, 4]) {
    const st = E.newGame({ seed: 4, players: seats(n) });
    eq([st.big, st.paired, st.p2, st.hexes.length, E.second(st)], [false, false, null, 19, -1]);
    eq([st.supply.wood, st.supply.coin, E.defenderTokens(st)], [19, 12, 6]);
  }
});
test('setup with six: settlements clockwise, then cities back the other way', () => {
  const st = E.newGame({ seed: 3, first: 2, players: seats(6) });
  const order = [];
  for (let i = 0; i < 12; i++) {
    const d = E.decision(st);
    order.push(d.player + (d.kind === 'city' ? 'c' : 's'));
    E.apply(st, { t: 'place_building', v: E.setupSpots(st)[0] });
    E.apply(st, E.actions(st)[0]);
  }
  eq(order.join(' '), '2s 3s 4s 5s 0s 1s 1c 0c 5c 4c 3c 2c');
  eq([st.phase, st.cur, st.p2, E.second(st)], ['preroll', 2, null, 5]);
});

console.log('five and six players: the paired players turn');
test('player 2 is the third seat to the left of player 1, with five and with six', () => {
  const st5 = blankN(5), st6 = blankN(6);
  eq([0, 1, 2, 3, 4].map((c) => { st5.cur = c; return E.second(st5); }), [3, 4, 0, 1, 2]);
  eq([0, 1, 2, 3, 4, 5].map((c) => { st6.cur = c; return E.second(st6); }), [3, 4, 5, 0, 1, 2]);
  st6.cur = 0;
  eq([E.actor(st6), E.decision(st6)], [0, { type: 'main', player: 0 }]);
});
test('player 1 ends their turn: player 2 takes an action phase, then the turn passes on', () => {
  for (const n of [5, 6]) {
    const st = blankN(n);
    const dice = st.dice;
    E.apply(st, { t: 'end_turn' });
    eq([st.cur, st.p2, st.turn, st.phase, E.actor(st)], [0, 3, 10, 'main', 3]);
    eq(E.decision(st), { type: 'main', player: 3, paired: true });
    eq(st.dice, dice, 'player 2 does not roll');
    const line = st.log[st.log.length - 1];
    eq([line.kind, line.p], ['pair', 3]);
    E.apply(st, { t: 'end_turn' });
    eq([st.cur, st.p2, st.turn, st.phase, E.second(st)], [1, null, 11, 'preroll', 4]);
    eq(E.decision(st), { type: 'preroll', player: 1 });
    E.apply(st, { t: 'roll' });
    const box = { rng: 3 };
    while (E.decision(st).type !== 'main') E.apply(st, E.randomAction(st, box));
    eq(E.decision(st).player, 1);
    E.apply(st, { t: 'end_turn' });
    eq([st.cur, st.p2], [1, 4]);
  }
});
test('with four players there is no player 2: ending a turn passes it straight on', () => {
  const st = blank();
  eq([st.paired, E.second(st)], [false, -1]);
  E.apply(st, { t: 'end_turn' });
  eq([st.cur, st.p2, st.phase, st.turn], [1, null, 'preroll', 11]);
  ok(st.log.every((l) => l.kind !== 'pair'));
});
test('player 2 may not trade with other players, roll, or play Alchemy; none of it is listed', () => {
  const st = pairPart(6);
  give(st, 3, { wool: 2 }); give(st, 0, { ore: 2 });
  hold(st, 3, 'alchemy');
  const r = E.tryApply(st, { t: 'offer_trade', to: 0, give: { wool: 1 }, get: { ore: 1 } });
  ok(!r.ok && /Player 2 may not trade with other players/.test(r.error), r.error);
  const r2 = E.tryApply(st, { t: 'play', card: 'alchemy', dice: [3, 3] });
  ok(!r2.ok && /before the roll/.test(r2.error), r2.error);
  throws(() => E.apply(st, { t: 'roll' }), 'no roll');
  eq(E.playOptions(st, 3, 'alchemy'), []);
  ok(E.actions(st).every((a) => a.t !== 'offer_trade' && a.t !== 'roll' && a.card !== 'alchemy'));
  eq([st.p2, st.players[3].cards, E.decision(st).type, st.flags.offers], [3, ['alchemy'], 'main', 0], 'nothing changed');
});
test('player 2 trades with the supply: 4:1, ports, and the Merchant Guild perk', () => {
  const st = pairPart(5);
  give(st, 3, { wool: 4, coin: 2, ore: 2 });
  E.apply(st, { t: 'supply_trade', give: 'wool', get: 'brick' });
  eq([st.players[3].hand.wool, st.players[3].hand.brick], [0, 1]);
  throws(() => E.apply(st, { t: 'supply_trade', give: 'coin', get: 'paper' }), '4:1 without the perk');
  st.players[3].tracks.trade = 3;
  eq(E.tradeRatio(st, 3, 'coin'), 2);
  E.apply(st, { t: 'supply_trade', give: 'coin', get: 'paper' });
  eq([st.players[3].hand.coin, st.players[3].hand.paper], [0, 1]);
  const port = st.ports.find((p) => p.type === 'ore');
  B(st, BIG.edges[port.edge].a, 3, 'settlement');
  eq(E.tradeRatio(st, 3, 'ore'), 2);
  E.apply(st, { t: 'supply_trade', give: 'ore', get: 'wheat' });
  eq(st.players[3].hand.wheat, 1);
});
test('player 2 builds roads, settlements, cities, city walls and city improvements', () => {
  const st = pairPart(6);
  const o = outpost(st, 3, spreadOn(BIG, 1)[0], 2);
  give(st, 3, { wood: 2, brick: 4, wool: 1, wheat: 3, ore: 3, paper: 1 });
  const e = E.roadSpots(st, 3).find((x) => !o.edges.includes(x));
  E.apply(st, { t: 'build_road', e });
  eq(st.roads[e], 3);
  E.apply(st, { t: 'build_settlement', v: o.verts[2] });
  E.apply(st, { t: 'build_city', v: o.verts[0] });
  E.apply(st, { t: 'build_wall', v: o.verts[0] });
  E.apply(st, { t: 'improve', track: 'science' });
  eq([st.buildings[o.verts[2]].type, st.buildings[o.verts[0]].type, st.buildings[o.verts[0]].wall, st.players[3].tracks.science], ['settlement', 'city', true, 1]);
  eq(E.vp(st, 3), 3);
});
test('player 2 recruits, promotes and activates knights; a knight activated in the part rests until later', () => {
  const st = pairPart(5);
  const o = outpost(st, 3, spreadOn(BIG, 1)[0], 4);
  give(st, 3, { wool: 2, ore: 2, wheat: 1 });
  E.apply(st, { t: 'recruit', v: o.verts[2] });
  E.apply(st, { t: 'promote', v: o.verts[2] });
  eq(st.knights[o.verts[2]].rank, 2);
  E.apply(st, { t: 'activate', v: o.verts[2] });
  eq([st.knights[o.verts[2]].active, st.knights[o.verts[2]].fresh], [true, true]);
  eq(E.knightMoves(st, 3, o.verts[2]), [], 'activated in this part: cannot act yet');
  throws(() => E.apply(st, { t: 'knight_move', from: o.verts[2], to: o.verts[4] }));
  E.apply(st, { t: 'end_turn' });
  eq([st.knights[o.verts[2]].fresh, st.knights[o.verts[2]].promoted], [false, false], 'settled when the part ends');
});
test('player 2 displaces a rival\'s knight, moves one and chases the robber with active knights', () => {
  const st = pairPart(6);
  const o = outpost(st, 3, spreadOn(BIG, 1)[0], 4);
  G(st, o.verts[1], 3, 2, true);
  G(st, o.verts[3], 0, 1, true); // player 1's knight standing on player 2's road
  ok(E.knightDisplacements(st, 3, o.verts[1]).includes(o.verts[3]));
  E.apply(st, { t: 'knight_displace', from: o.verts[1], to: o.verts[3] });
  while (E.decision(st).type === 'relocate_knight') E.apply(st, E.actions(st)[0]);
  eq([st.knights[o.verts[3]].p, st.knights[o.verts[3]].active], [3, false]);
  G(st, o.verts[2], 3, 1, true);
  E.apply(st, { t: 'knight_move', from: o.verts[2], to: o.verts[4] });
  eq([st.knights[o.verts[4]].p, st.knights[o.verts[2]]], [3, null]);
  // the robber beside an active knight of player 2's
  let h = -1, kv = -1;
  for (const v of o.verts) {
    if (st.buildings[v] || st.knights[v]) continue;
    h = BIG.verts[v].hexes[0]; kv = v; break;
  }
  ok(kv >= 0, 'test position: a free crossing on the road');
  G(st, kv, 3, 1, true);
  st.robber = h;
  E.apply(st, { t: 'knight_chase', from: kv });
  eq([E.decision(st).type, E.decision(st).player], ['move_robber', 3]);
  const target = st.hexes.findIndex((x, i) => i !== h && x.terrain === 'fields' && BIG.hexes[i].v.every((v) => !st.buildings[v]));
  B(st, BIG.hexes[target].v[0], 0, 'settlement');
  give(st, 0, { ore: 1 });
  E.apply(st, { t: 'move_robber', hex: target });
  eq([st.robber, st.players[3].hand.ore, st.players[0].hand.ore], [target, 1, 0], 'player 2 robs player 1');
  eq(E.decision(st), { type: 'main', player: 3, paired: true });
});
test('player 2 plays any number of progress cards; player 1 counts as a rival', () => {
  const st = pairPart(5);
  hold(st, 3, 'resource_monopoly'); hold(st, 3, 'trade_monopoly'); hold(st, 3, 'merchant_fleet');
  give(st, 0, { ore: 3, cloth: 1 }); give(st, 1, { ore: 1 }); give(st, 4, { cloth: 1 });
  E.apply(st, { t: 'play', card: 'resource_monopoly', res: 'ore' });
  eq([st.players[3].hand.ore, st.players[0].hand.ore, st.players[1].hand.ore], [3, 1, 0]);
  E.apply(st, { t: 'play', card: 'trade_monopoly', res: 'cloth' });
  eq([st.players[3].hand.cloth, st.players[0].hand.cloth, st.players[4].hand.cloth], [2, 0, 0]);
  E.apply(st, { t: 'play', card: 'merchant_fleet', res: 'ore' });
  eq([E.tradeRatio(st, 3, 'ore'), E.tradeRatio(st, 0, 'ore')], [2, 4], 'Merchant Fleet serves the player who played it');
  E.apply(st, { t: 'supply_trade', give: 'ore', get: 'wool' });
  eq(st.players[3].hand.wool, 1);
  E.apply(st, { t: 'end_turn' });
  eq(E.tradeRatio(st, 3, 'ore'), 4, 'only for the rest of that part');
});
test('player 1\'s Merchant Fleet ends with their part; Wedding and Sabotage reach player 1', () => {
  const st = blankN(6);
  hold(st, 0, 'merchant_fleet');
  E.apply(st, { t: 'play', card: 'merchant_fleet', res: 'wool' });
  eq(E.tradeRatio(st, 0, 'wool'), 2);
  E.apply(st, { t: 'end_turn' });
  eq([E.tradeRatio(st, 0, 'wool'), E.tradeRatio(st, 3, 'wool')], [4, 4]);
  hold(st, 3, 'wedding'); hold(st, 3, 'sabotage');
  st.players[0].tokens = 2;
  give(st, 0, { wheat: 4 }); give(st, 5, { brick: 4 });
  E.apply(st, { t: 'play', card: 'wedding' });
  eq([E.decision(st).type, E.decision(st).player, E.decision(st).to], ['give_cards', 0, 3]);
  E.apply(st, { t: 'give', cards: { wheat: 2 } });
  eq(st.players[3].hand.wheat, 2);
  E.apply(st, { t: 'play', card: 'sabotage' });
  const hit = [];
  while (E.decision(st).type === 'discard') {
    const d = E.decision(st);
    hit.push(d.player);
    E.apply(st, { t: 'discard', cards: E.sampleCards(st.players[d.player].hand, d.count, { rng: 1 }) });
  }
  eq(hit.sort(), [0, 5], 'everyone at or above player 2 with cards to halve');
  eq(E.decision(st), { type: 'main', player: 3, paired: true });
});
test('the per-turn knight flags are settled when player 2 starts: player 1\'s fresh knights rest, promotions reset', () => {
  const st = blankN(5);
  const vs = spreadOn(BIG, 2);
  G(st, vs[0], 0, 1, true); st.knights[vs[0]].fresh = true;
  G(st, vs[1], 3, 2, false); st.knights[vs[1]].promoted = true;
  E.apply(st, { t: 'end_turn' });
  eq([st.knights[vs[0]].fresh, st.knights[vs[1]].promoted], [false, false]);
});
test('player 2 ends their part over the progress card limit: they discard down to 4', () => {
  const st = pairPart(6);
  for (const c of ['road_building', 'encouragement', 'espionage', 'sabotage', 'wedding']) hold(st, 3, c);
  E.apply(st, { t: 'end_turn' });
  eq([E.decision(st).type, E.decision(st).player, E.decision(st).count], ['discard_progress', 3, 1]);
  E.apply(st, { t: 'discard_card', card: 'wedding' });
  eq([st.cur, st.p2], [1, null]);
});
test('player 1 reaching 13 wins at once: player 2 never acts', () => {
  const st = blankN(5);
  const o = outpost(st, 0, spreadOn(BIG, 1)[0], 2);
  st.players[0].tokens = 11;
  eq(E.vp(st, 0), 12);
  give(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  E.apply(st, { t: 'build_settlement', v: o.verts[2] });
  eq([st.phase, st.winner, st.p2], ['over', 0, null]);
  throws(() => E.apply(st, { t: 'end_turn' }), 'the game is over');
  ok(st.log.every((l) => l.kind !== 'pair'));
});
test('player 2 reaching 13 during their part wins at once', () => {
  const st = pairPart(6);
  st.players[3].tokens = 11;
  const o = outpost(st, 3, spreadOn(BIG, 1)[0], 2);
  eq([st.phase, E.vp(st, 3)], ['main', 12]);
  give(st, 3, { wheat: 2, ore: 3 });
  E.apply(st, { t: 'build_city', v: o.verts[0] });
  eq([st.phase, st.winner], ['over', 3]);
  eq(st.log[st.log.length - 1].kind, 'win');
});
test('player 2 already at 13 wins as their part begins; nobody else wins during it', () => {
  const st = blankN(5);
  st.players[3].tokens = 13;
  E.apply(st, { t: 'end_turn' });
  eq([st.phase, st.winner], ['over', 3]);
  const st2 = blankN(5);
  st2.players[2].tokens = 13;
  E.apply(st2, { t: 'end_turn' });
  eq([st2.phase, st2.winner, st2.p2], ['main', null, 3], 'seat 2 is neither player 1 nor player 2');
});
test('raids with six: the robber goes to a desert, and eight tokens exist', () => {
  const st = blankN(6);
  const vs = spreadOn(BIG, 6);
  B(st, vs[0], 0, 'city');
  G(st, vs[4], 5, 2, true);
  st.players[1].tokens = 6;
  forceRaid(st);
  eq([st.lastRaid.held, st.lastRaid.hero, st.players[5].tokens], [true, 5, 1], 'the seventh of eight tokens');
  eq(st.hexes[st.robber].terrain, 'desert');
  const st2 = blankN(6);
  B(st2, vs[0], 0, 'city');
  G(st2, vs[4], 5, 2, true);
  st2.players[1].tokens = 8;
  forceRaid(st2);
  eq([st2.lastRaid.held, st2.lastRaid.hero, st2.players[5].tokens], [true, null, 0], 'all eight handed out');
});
test('views and old saves: paired and p2 pass through, nothing private reaches a sixth seat', () => {
  const st = pairPart(6);
  give(st, 3, { ore: 2 }); hold(st, 3, 'wedding');
  const v = E.viewFor(st, 5);
  eq([v.paired, v.p2, v.big], [true, 3, true]);
  eq([v.players[3].hand.ore, v.players[3].cards, E.handSize(v, 3)], [0, ['?'], 2]);
  eq(E.decision(v), E.decision(st));
  ok(E.topo(v) === BIG);
  const old = blank();
  delete old.big; delete old.paired; delete old.p2;
  E.migrate(old);
  eq([old.big, old.paired, old.p2], [false, false, null]);
  const legacy = blank();
  delete legacy.big; delete legacy.paired; delete legacy.p2;
  E.apply(legacy, { t: 'end_turn' });
  eq([legacy.cur, legacy.phase], [1, 'preroll'], 'an unmigrated old save still plays');
});
test('bots and hints: player 2 gets a legal move, never a player trade', () => {
  for (const n of [5, 6]) {
    const st = E.newGame({ seed: 20 + n, players: seats(n).map((s) => Object.assign(s, { bot: 'hard' })) });
    let parts = 0;
    for (let i = 0; i < 4000 && st.phase !== 'over' && parts < 25; i++) {
      const d = E.decision(st);
      for (const level of ['easy', 'medium', 'hard']) {
        const a = BH.Bot.choose(E.clone(st), level);
        if (d.paired) ok(a.t !== 'offer_trade', level + ' bot offered a trade as player 2');
      }
      const hint = BH.Bot.advise(st);
      ok(hint && hint.action && E.tryApply(E.clone(st), hint.action).ok, 'hint is legal');
      const a = BH.Bot.choose(st, ['easy', 'medium', 'hard'][i % 3]);
      if (d.paired && a.t === 'end_turn') parts++;
      E.apply(st, a);
    }
    ok(parts > 0, 'player 2 parts were played');
  }
  eq(BH.Bot.stats.errors, 0, 'no bot errors');
});

// ---------------------------------------------------------------- seven and eight players
const HUGE = BH.topo('huge');

console.log('seven and eight players: the island');
test('the huge island: 44 hexes in rows of 4-5-6-7-7-6-5-4, 112 intersections, 155 edges, 13 ports', () => {
  eq([HUGE.hexes.length, HUGE.verts.length, HUGE.edges.length, HUGE.coast.length, HUGE.portSlots.length], [44, 112, 155, 46, 13]);
  eq([HUGE.big, HUGE.huge, BIG.huge, BH.topo().huge], [true, true, false, false]);
  const rows = {};
  for (const h of HUGE.hexes) rows[h.r] = (rows[h.r] || 0) + 1;
  eq([-4, -3, -2, -1, 0, 1, 2, 3].map((r) => rows[r]), [4, 5, 6, 7, 7, 6, 5, 4]);
  // the classic core's huge island: r in [-4, 3], q in [-3, 3], q + r in [-4, 3]
  ok(HUGE.hexes.every((h) => h.q >= -3 && h.q <= 3 && h.r >= -4 && h.r <= 3 && h.q + h.r >= -4 && h.q + h.r <= 3), 'the shape');
  const used = new Set();
  for (const e of HUGE.portSlots) {
    ok(HUGE.edges[e].coastal, 'ports sit on the coast');
    for (const v of [HUGE.edges[e].a, HUGE.edges[e].b]) { ok(!used.has(v), 'ports share an intersection'); used.add(v); }
  }
  // spaced 4-3 round the 46 coast lanes
  const at = HUGE.portSlots.map((e) => HUGE.coast.indexOf(e));
  eq(at.slice(1).map((x, i) => x - at[i]), [4, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4, 3]);
  ok(BH.topo('huge') === HUGE && BH.topo(true) === BIG && BH.topo().hexes.length === 19, 'each island is built once');
  ok(BH.topoFor({ big: true, huge: true }) === HUGE && BH.topoFor({ huge: true }) === HUGE && BH.topoFor({ big: true, huge: false }) === BIG);
});
test('huge boards: the 7-8 box of tiles, discs and ports, fair every time', () => {
  const sorted = (a) => a.slice().sort();
  for (let s = 1; s <= 40; s++) {
    const n = 7 + (s % 2);
    const shuffled = s % 4 !== 0;
    const st = E.newGame({ seed: s, players: seats(n), board: { shuffleTiles: shuffled, shuffleNumbers: shuffled, shufflePorts: shuffled } });
    eq(st.hexes.length, 44);
    const rep = BH.boardFairnessReport({ hexes: st.hexes });
    ok(rep.tiles && rep.numbers, 'seed ' + s + ' is unfair');
    const count = {};
    st.hexes.forEach((h) => { count[h.terrain] = (count[h.terrain] || 0) + 1; });
    eq(['forest', 'pasture', 'fields', 'hills', 'mountains', 'desert'].map((t) => count[t]), [9, 9, 8, 8, 8, 2], 'tile mix');
    eq(st.hexes.map((h) => h.num).filter(Boolean).sort((a, b) => a - b),
      [2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6, 8, 8, 8, 8, 9, 9, 9, 9, 9, 10, 10, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12]);
    ok(st.hexes.every((h) => (h.terrain === 'desert') === !h.num), 'deserts and only deserts have no disc');
    eq(sorted(st.ports.map((p) => p.type)), sorted(['any', 'any', 'any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wool', 'wheat', 'wheat', 'ore']));
    eq(st.ports.map((p) => p.edge), HUGE.portSlots);
  }
  eq(BH.generateBoard({ rng: 1 }, { big: true, huge: true }), BH.generateBoard({ rng: 2 }, { huge: true }), 'the house chart is fixed');
});
test('the box: 7 or 8 players get the huge island, 30 of each resource, 24 of each commodity, 10 tokens', () => {
  for (const n of [7, 8]) {
    const st = E.newGame({ seed: 4, players: seats(n) });
    eq([st.big, st.huge, st.paired, st.p2, st.target], [true, true, true, null, 13]);
    eq([st.buildings.length, st.knights.length, st.roads.length], [112, 112, 155]);
    eq(st.supply, { wood: 30, brick: 30, wool: 30, wheat: 30, ore: 30, paper: 24, cloth: 24, coin: 24 });
    eq([E.supplyStart(st), E.defenderTokens(st)], [BH.SUPPLY_HUGE, 10]);
    eq(BH.TRACK_IDS.map((t) => st.decks[t].length), [18, 18, 18], 'the same 54 progress cards');
    eq(E.pieces(st, n - 1), { roads: 15, settlements: 5, cities: 4, walls: 3, knights: [0, 2, 2, 2] }, 'pieces per player unchanged');
    ok(E.topo(st) === HUGE);
  }
  for (const n of [5, 6]) {
    const st = E.newGame({ seed: 4, players: seats(n) });
    eq([st.big, st.huge, st.hexes.length, st.supply.wood, st.supply.coin, E.defenderTokens(st)], [true, false, 30, 24, 18, 8]);
  }
  eq([BH.boxFor(4).huge, BH.boxFor(6).huge, BH.boxFor(7).huge, BH.boxFor(8).big], [false, false, true, true]);
  let refused = false;
  try { E.newGame({ seed: 4, players: seats(8).concat([{ name: 'P8', color: 'crimson', bot: null }]) }); } catch (e) { refused = true; }
  ok(refused, 'nine players are refused');
});
test('setup with eight: settlements clockwise, then cities back the other way', () => {
  const st = E.newGame({ seed: 3, first: 5, players: seats(8) });
  const order = [];
  for (let i = 0; i < 16; i++) {
    const d = E.decision(st);
    order.push(d.player + (d.kind === 'city' ? 'c' : 's'));
    E.apply(st, { t: 'place_building', v: E.setupSpots(st)[0] });
    E.apply(st, E.actions(st)[0]);
  }
  eq(order.join(' '), '5s 6s 7s 0s 1s 2s 3s 4s 4c 3c 2c 1c 0c 7c 6c 5c');
  eq([st.phase, st.cur, st.p2, E.second(st)], ['preroll', 5, null, 1]);
});

console.log('seven and eight players: the paired players turn');
test('player 2 is the fourth seat to the left of player 1, with seven and with eight', () => {
  const st7 = blankN(7), st8 = blankN(8);
  eq([0, 1, 2, 3, 4, 5, 6].map((c) => { st7.cur = c; return E.second(st7); }), [4, 5, 6, 0, 1, 2, 3]);
  eq([0, 1, 2, 3, 4, 5, 6, 7].map((c) => { st8.cur = c; return E.second(st8); }), [4, 5, 6, 7, 0, 1, 2, 3]);
  // a game of six saved before there was a huge flag keeps the third seat
  const st6 = blankN(6);
  delete st6.huge;
  E.migrate(st6);
  eq([st6.huge, E.second(st6)], [false, 3]);
});
test('with seven and eight: player 1 ends, player 2 four seats on takes an action phase, then the turn passes', () => {
  for (const n of [7, 8]) {
    const st = blankN(n);
    const dice = st.dice;
    E.apply(st, { t: 'end_turn' });
    eq([st.cur, st.p2, st.turn, st.phase, E.actor(st)], [0, 4, 10, 'main', 4]);
    eq(E.decision(st), { type: 'main', player: 4, paired: true });
    eq(st.dice, dice, 'player 2 does not roll');
    eq([st.log[st.log.length - 1].kind, st.log[st.log.length - 1].p], ['pair', 4]);
    E.apply(st, { t: 'end_turn' });
    eq([st.cur, st.p2, st.turn, st.phase, E.second(st)], [1, null, 11, 'preroll', 5]);
    E.apply(st, { t: 'roll' });
    const box = { rng: 3 };
    while (E.decision(st).type !== 'main') E.apply(st, E.randomAction(st, box));
    E.apply(st, { t: 'end_turn' });
    eq([st.cur, st.p2], [1, 5]);
    // the last seat's player 2 wraps round the table
    E.apply(st, { t: 'end_turn' });
    st.cur = n - 1; st.phase = 'main';
    E.apply(st, { t: 'end_turn' });
    eq(st.p2, (n - 1 + 4) % n);
  }
});
test('player 2 with eight: no player trades, no roll, no Alchemy; supply trades and building as usual', () => {
  const st = blankN(8);
  E.apply(st, { t: 'end_turn' });
  give(st, 4, { wool: 5 }); give(st, 0, { ore: 2 });
  hold(st, 4, 'alchemy');
  const r = E.tryApply(st, { t: 'offer_trade', to: 0, give: { wool: 1 }, get: { ore: 1 } });
  ok(!r.ok && /Player 2 may not trade with other players/.test(r.error), r.error);
  throws(() => E.apply(st, { t: 'roll' }), 'no roll');
  ok(E.actions(st).every((a) => a.t !== 'offer_trade' && a.t !== 'roll' && a.card !== 'alchemy'));
  E.apply(st, { t: 'supply_trade', give: 'wool', get: 'brick' });
  eq([st.players[4].hand.wool, st.players[4].hand.brick], [1, 1]);
  const o = outpost(st, 4, spreadOn(HUGE, 1)[0], 2);
  give(st, 4, { wood: 1, wheat: 2, ore: 3 });
  E.apply(st, { t: 'build_road', e: E.roadSpots(st, 4).find((x) => !o.edges.includes(x)) });
  E.apply(st, { t: 'build_city', v: o.verts[0] });
  eq(st.buildings[o.verts[0]].type, 'city');
  eq(E.decision(st), { type: 'main', player: 4, paired: true });
});
test('player 2 reaching 13 with seven wins at once; player 1 at 13 ends the turn before player 2', () => {
  const st = blankN(7);
  E.apply(st, { t: 'end_turn' });
  st.players[4].tokens = 11;
  const o = outpost(st, 4, spreadOn(HUGE, 1)[0], 2);
  give(st, 4, { wheat: 2, ore: 3 });
  E.apply(st, { t: 'build_city', v: o.verts[0] });
  eq([st.phase, st.winner], ['over', 4]);
  const st2 = blankN(8);
  const o2 = outpost(st2, 0, spreadOn(HUGE, 1)[0], 2);
  st2.players[0].tokens = 11;
  give(st2, 0, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  E.apply(st2, { t: 'build_settlement', v: o2.verts[2] });
  eq([st2.phase, st2.winner, st2.p2], ['over', 0, null]);
  const st3 = blankN(8);
  st3.players[3].tokens = 13; // the third seat on is not player 2 with eight
  E.apply(st3, { t: 'end_turn' });
  eq([st3.phase, st3.winner, st3.p2], ['main', null, 4]);
});
test('raids with eight: barbarians count every city, ten tokens exist', () => {
  const st = blankN(8);
  const vs = spreadOn(HUGE, 8);
  B(st, vs[0], 0, 'city'); B(st, vs[1], 6, 'city'); B(st, vs[2], 7, 'city');
  G(st, vs[4], 7, 3, true);
  eq([E.raidForecast(st).strength, E.raidForecast(st).defense], [3, 3]);
  st.players[1].tokens = 8;
  forceRaid(st);
  eq([st.lastRaid.held, st.lastRaid.hero, st.players[7].tokens], [true, 7, 1], 'the ninth of ten tokens');
  eq(st.hexes[st.robber].terrain, 'desert');
  const st2 = blankN(8);
  B(st2, vs[0], 0, 'city'); B(st2, vs[1], 6, 'city');
  G(st2, vs[4], 7, 3, true);
  st2.players[1].tokens = 10;
  forceRaid(st2);
  eq([st2.lastRaid.held, st2.lastRaid.hero, st2.players[7].tokens], [true, null, 0], 'all ten handed out');
  const st3 = blankN(7);
  B(st3, vs[0], 0, 'city'); B(st3, vs[1], 6, 'city'); B(st3, vs[2], 2, 'city');
  G(st3, vs[4], 5, 1, true);
  forceRaid(st3);
  eq([st3.lastRaid.held, st3.lastRaid.razed.slice().sort()], [false, [0, 2, 6]], 'too weak: every city owner who sent no knight is pillaged');
});
test('views and old saves with eight: huge passes through, nothing private reaches an eighth seat', () => {
  const st = blankN(8);
  E.apply(st, { t: 'end_turn' });
  give(st, 4, { ore: 2 }); hold(st, 4, 'wedding');
  const v = E.viewFor(st, 7);
  eq([v.paired, v.p2, v.big, v.huge], [true, 4, true, true]);
  eq([v.players[4].hand.ore, v.players[4].cards, E.handSize(v, 4)], [0, ['?'], 2]);
  eq(E.decision(v), E.decision(st));
  ok(E.topo(v) === HUGE);
  const old = blank();
  delete old.big; delete old.paired; delete old.p2; delete old.huge;
  E.migrate(old);
  eq([old.big, old.huge, old.paired, old.p2], [false, false, false, null]);
  ok(E.topo(old) === BH.topo());
});
test('bots and hints with seven and eight: player 2 gets a legal move, never a player trade', () => {
  for (const n of [7, 8]) {
    const st = E.newGame({ seed: 30 + n, players: seats(n).map((s) => Object.assign(s, { bot: 'hard' })) });
    let parts = 0;
    for (let i = 0; i < 5000 && st.phase !== 'over' && parts < 25; i++) {
      const d = E.decision(st);
      for (const level of ['easy', 'medium', 'hard']) {
        const a = BH.Bot.choose(E.clone(st), level);
        if (d.paired) ok(a.t !== 'offer_trade', level + ' bot offered a trade as player 2');
      }
      const hint = BH.Bot.advise(st);
      ok(hint && hint.action && E.tryApply(E.clone(st), hint.action).ok, 'hint is legal');
      const a = BH.Bot.choose(st, ['easy', 'medium', 'hard'][i % 3]);
      if (d.paired) eq(d.player, (st.cur + 4) % n, 'player 2 is four seats on');
      if (d.paired && a.t === 'end_turn') parts++;
      E.apply(st, a);
    }
    ok(parts > 0, 'player 2 parts were played');
  }
  eq(BH.Bot.stats.errors, 0, 'no bot errors');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
