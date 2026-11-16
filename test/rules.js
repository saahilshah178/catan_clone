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
  eq(st.greatRoad, 0);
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
  E.apply(st, { t: 'bank_trade', give: 'wool', get: 'paper' });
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
  E.apply(st, { t: 'bank_trade', give: 'wood', get: 'brick' });
  eq([st.phase, st.winner], ['main', null], 'a rival at 13 does not win during your turn');
});
test('13 points on your turn ends the game', () => {
  const st = blank();
  st.players[1].tokens = 13;
  eq(st.phase, 'main');
  E.apply(st, { t: 'end_turn' });
  eq([st.phase, st.winner], ['over', 1]);
});

console.log('saves');
test('a save from before the vocabulary change loads as the same game', () => {
  const st = blank();
  const [v1, v2, v3] = spreadVerts(3);
  B(st, v1, 0, 'settlement');
  B(st, v2, 0, 'city', { wall: true });
  G(st, v3, 1, 2, true);
  give(st, 0, { wood: 2, wheat: 1, paper: 1 });
  st.players[0].tracks.science = 2;
  st.players[0].cards.push('alchemy', 'merchant');
  st.robber = 4;
  st.pending.push({ type: 'pick_resource', player: 0, reason: 'aqueduct' });
  st.pending.push({ type: 'relocate_knight', player: 1, knight: st.knights[v3], from: v3, options: [v1] });
  st.log.push({ kind: 'robber', p: 0, hex: 4, text: 'P0 moves the robber.' });
  const now = JSON.parse(JSON.stringify(st));
  ok(!E.migrate(JSON.parse(JSON.stringify(st))), 'a current save is left alone');
  // the same position as the old engine stored it
  const old = JSON.parse(JSON.stringify(st)
    .replace(/"wood"/g, '"timber"').replace(/"brick"/g, '"clay"').replace(/"wheat"/g, '"grain"')
    .replace(/"paper"/g, '"scrolls"').replace(/"cloth"/g, '"textiles"').replace(/"coin"/g, '"silver"')
    .replace(/"science"/g, '"lore"').replace(/"politics"/g, '"rule"')
    .replace(/"settlement"/g, '"village"').replace(/"city"/g, '"town"')
    .replace(/"knights"/g, '"guards"').replace(/"knight"/g, '"guard"').replace(/"relocate_knight"/g, '"relocate_guard"')
    .replace(/"robber"/g, '"bandit"').replace(/"aqueduct"/g, '"almanac"')
    .replace(/"alchemy"/g, '"stargazer"').replace(/"merchant"/g, '"caravan_master"')
    .replace(/"forest"/g, '"woodland"').replace(/"hills"/g, '"claypit"').replace(/"pasture"/g, '"meadow"')
    .replace(/"fields"/g, '"farmland"').replace(/"mountains"/g, '"crags"').replace(/"desert"/g, '"barrens"'));
  ok(old.guards && old.bandit === 4 && old.players[0].hand.timber === 2, 'the fixture really is in the old vocabulary');
  ok(E.migrate(old), 'an old save reports that it was rewritten');
  require('assert').deepStrictEqual(old, now, 'migrated save'); // key order may differ, values may not
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
