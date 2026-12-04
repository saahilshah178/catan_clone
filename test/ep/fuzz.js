// Corsair Reach random-play fuzz test: whole games of random legal actions (3 to 8 players; 5-6 with the
// extension's chart and box and the paired-players turn, 7-8 with this project's own bigger chart and box and
// player 2 four seats to the left), checking invariants after every action.
// Usage: node test/ep/fuzz.js [games] [maxTurns] [player counts, default 3,4,5,6,7,8: game g has the (g mod k)-th]
const EP = require('./load.js');
const BH = globalThis.BH;
const E = EP.E;

const games = parseInt(process.argv[2] || '100', 10);
const maxTurns = parseInt(process.argv[3] || '600', 10);
const COUNTS = (process.argv[4] || '3,4,5,6,7,8').split(',').map(Number);
const PIECES = ['roads', 'settlements', 'harbors', 'ships', 'settlers', 'crews'];

function check(state, where, deep) {
  const bad = (msg) => { throw new Error('invariant: ' + msg + ' @ ' + where); };
  const topo = E.topo(state);
  const n = state.players.length;
  const kit = EP.boxFor(n);
  // resources: bank + hands = 19 of each, 95 in all (24 and 120 with 5-6 players, 30 and 150 with 7-8)
  let total = 0;
  for (const r of EP.RES) {
    let c = state.supply[r];
    if (state.supply[r] < 0) bad('negative bank ' + r);
    for (const p of state.players) {
      if (p.hand[r] < 0) bad('negative hand ' + r);
      c += p.hand[r];
    }
    if (c !== kit.supply[r]) bad('card count drift for ' + r + ': ' + c);
    total += c;
  }
  if (total !== 5 * kit.supply.wood) bad(5 * kit.supply.wood + ' cards');
  for (const p of state.players) if (!(p.gold >= 0) || !Number.isInteger(p.gold)) bad('gold ' + p.gold);
  // pieces counted independently
  const used = state.players.map(() => ({ roads: 0, settlements: 0, harbors: 0, ships: 0, settlers: 0, crews: 0 }));
  let fish = state.cargo.fish, spice = state.cargo.spice;
  const count = (p, cargo) => { for (const c of cargo) { if (c === 'settler') used[p].settlers++; if (c === 'crew') used[p].crews++; if (c === 'fish') fish++; if (c === 'spice') spice++; } };
  state.roads.forEach((r, e) => {
    if (r == null) return;
    used[r].roads++;
    if (!E.edgeBuildable(state, e, r)) bad('road on unbuildable edge ' + e);
  });
  state.buildings.forEach((b, v) => {
    if (!b) return;
    if (b.kind === 'harbor') {
      used[b.p].harbors++;
      if (EP.E.cargoUsed(b.cargo) > EP.HARBOR_SLOTS) bad('harbor overfull');
      if (b.cargo.some((c) => !EP.SIZE[c])) bad('harbor holds ' + b.cargo);   // any piece (settler, crew, fish, spice) that fits
      count(b.p, b.cargo);
    } else {
      used[b.p].settlements++;
      if (b.cargo && b.cargo.length) bad('cargo on a plain settlement');
    }
    for (const u of topo.verts[v].adj) if (state.buildings[u]) bad('distance rule broken at ' + v);
    if (!E.vertexBuildable(state, v, b.p)) bad('building on an unbuildable vertex ' + v);
  });
  const perEdge = {};
  const ids = new Set();
  for (const s of state.ships) {
    if (ids.has(s.id)) bad('duplicate ship id');
    ids.add(s.id);
    used[s.p].ships++;
    perEdge[s.e] = (perEdge[s.e] || 0) + 1;
    if (perEdge[s.e] > EP.EDGE_SHIPS) bad('three ships on edge ' + s.e);
    if (!E.shipEdgeOk(state, s.e)) bad('ship off the sea at ' + s.e);
    if (EP.E.cargoUsed(s.cargo) > EP.SHIP_SLOTS) bad('ship overfull ' + s.cargo);
    if (s.mp < 0) bad('negative MP');
    if (s.cargo.some((c) => !EP.SIZE[c])) bad('ship holds ' + s.cargo);
    if (s.explored && state.phase === 'play' && state.step === 'movement' && s.p === E.actor(state) && !s.done) bad('a ship that explored when built is sailing');
    count(s.p, s.cargo);
  }
  const regionsHidden = { parrot: 0, goose: 0 };
  state.hexes.forEach((x, h) => {
    if (x.hidden) { regionsHidden[x.region]++; if (x.terrain || x.num) bad('hidden hex carries information'); return; }
    if (x.lair) {
      if (x.lair.crews.length > EP.LAIR_CREWS) bad('lair overfull');
      for (const q of x.lair.crews) used[q].crews++;
      if (!x.lair.captured && x.lair.crews.length === EP.LAIR_CREWS && !state.captured.includes(h)) bad('full lair not captured');
      if (x.lair.captured !== !!x.num) bad('lair number before capture');
    }
    if (x.terrain === 'spice') {
      if (new Set(x.crews).size !== x.crews.length) bad('two crews of one player on a farm');
      for (const q of x.crews) used[q].crews++;
      spice += x.sacks;
      if (x.sacks + x.taken.length !== state.players.length) bad('farm sacks drift');
    }
    if (x.terrain === 'fish' && x.fish) {
      fish++;
      if (state.pirate && state.pirate.hex === h) bad('fish under the pirate');
    }
    if (EP.TERRAIN_RES[x.terrain] && !x.num) bad('land without a number at ' + h);
  });
  if (fish !== kit.fishHauls) bad('fish hauls drift: ' + fish);
  if (spice !== kit.spiceSacks) bad('spice sacks drift: ' + spice);
  for (const id of ['parrot', 'goose']) {
    if (state.bags[id].tiles.length !== regionsHidden[id]) bad('bag/hidden mismatch in ' + id);
  }
  for (const pl of state.players) {
    const pc = E.pieces(state, pl.id);
    for (const k of PIECES) {
      if (used[pl.id][k] > EP.LIMITS[k]) bad(pl.name + ' has too many ' + k);
      if (pc[k] !== EP.LIMITS[k] - used[pl.id][k]) bad('pieces() disagrees for ' + k);
    }
    if (pl.farms.length !== new Set(pl.farms).size) bad('farm list');
    for (const h of pl.farms) if (!state.hexes[h].crews.includes(pl.id)) bad('farm without crew');
  }
  // VP recomputed independently
  for (const pl of state.players) {
    let vp = 0;
    for (const b of state.buildings) if (b && b.p === pl.id) vp += b.kind === 'harbor' ? 2 : 1;
    for (const m of EP.MISSION_IDS) {
      const pos = state.missions[m][pl.id];
      if (pos < 0 || pos >= EP.MISSIONS[m].vp.length) bad('track out of range');
      vp += EP.MISSIONS[m].vp[pos];
      const best = Math.max.apply(null, state.missions[m]);
      const holder = E.missionHolder(state, m);
      if (best < 1 ? holder != null : state.missions[m][holder] !== best) bad('bonus tile holder for ' + m);
      if (holder === pl.id) vp += 1;
    }
    if (vp !== E.vp(state, pl.id)) bad('vp mismatch for ' + pl.id);
    if (state.phase === 'play' && pl.id === E.actor(state) && vp >= state.target) bad('current player should have won');
  }
  if (state.pirate) {
    if (!E.isSea(state, state.pirate.hex) || E.noPirateHexes(state).includes(state.pirate.hex)) bad('pirate on an illegal hex');
    if (E.onFrame(state, state.pirate.hex)) bad('pirate on the frame');
  }
  if (state.phase === 'over' && E.vp(state, state.winner) < state.target) bad('winner below target');
  // the paired-players turn: player 2 only with 5 or more players, three seats left of player 1 (four with 7-8)
  if (state.paired !== (n >= 5)) bad('paired flag');
  if (state.huge !== (n >= 7)) bad('huge flag');
  if (state.paired && E.second(state) !== (state.cur + (n >= 7 ? 4 : 3)) % n) bad('second() seat');
  if (state.p2 != null) {
    if (!state.paired) bad('player 2 in a 3-4 player game');
    if (state.p2 !== E.second(state) || state.p2 === state.cur) bad('player 2 in the wrong seat');
    if (state.phase === 'play' && state.step === 'roll') bad('player 2 rolling');
    if (state.pending.some((d) => d.type === 'trade_response')) bad('a player trade during player 2\'s part');
  }
  if (!state.paired && E.second(state) !== -1) bad('second() without pairing');
  if (state.phase === 'play' && !state.pending.length) {
    const d = E.decision(state);
    if (d.p !== E.actor(state)) bad('decision is not for the actor');
    if (!!d.paired !== (state.p2 != null)) bad('decision.paired flag');
  }
  if (deep) {
    for (let q = -1; q < state.players.length; q++) {
      const v = E.viewFor(state, q);
      if ('rng' in v || 'seed' in v) bad('view leaks the generator');
      if (typeof v.bags.parrot.tiles !== 'number' || typeof v.bags.lairs !== 'number') bad('view leaks the bags');
      v.players.forEach((pl, i) => {
        if (i === q) { if (pl.hand.hidden != null) bad('own hand hidden'); return; }
        if (EP.RES.some((r) => pl.hand[r])) bad('view leaks a rival hand');
        if (pl.hand.hidden !== E.handSize(state, i)) bad('hidden count wrong');
      });
      for (const l of v.log) if (l.secret) bad('secret log text in a view');
      const s = JSON.stringify(v);
      if (/"tiles":\[/.test(s) || /"discs":\[/.test(s)) bad('bag contents in a view');
    }
  }
}

let finished = 0, totalActions = 0, totalTurns = 0, explored = 0, lairs = 0;
const wins = {};
for (const n of COUNTS) wins[n] = [0, 0];
let p2parts = 0;
const types = {};
const t0 = Date.now();
for (let g = 0; g < games; g++) {
  const n = COUNTS[g % COUNTS.length];
  const players = [];
  for (let i = 0; i < n; i++) players.push({ name: 'P' + i, color: 'c' + i, bot: 'random' });
  const shuffle = g % 4 !== 0;
  const state = E.newGame({ seed: 9000 + g, players, board: { shuffleTiles: shuffle, shuffleNumbers: g % 2 === 0, fair: true } });
  const box = { rng: 333 + g };
  let k = 0;
  let last = null;
  try {
    check(state, 'start', true);
    while (state.phase !== 'over' && state.turn <= maxTurns) {
      const d = E.decision(state);
      const a = E.randomAction(state, box);
      if (!a) throw new Error('no legal action for ' + JSON.stringify(d));
      // illegal probes must be refused without changing anything
      if (BH.rand(box) < 0.02) {
        const before = JSON.stringify(E.clone(state));
        const probe = [{ type: 'build_ship', e: BH.randInt(box, state.roads.length) }, { type: 'move_ship', ship: 1, e: BH.randInt(box, state.roads.length) },
          { type: 'deliver', ship: 2 }, { type: 'build_settlement', v: BH.randInt(box, state.buildings.length) }, { type: 'end_turn' }, { type: 'roll' }][BH.randInt(box, 6)];
        const r = E.tryApply(E.clone(state), probe);
        if (!r.ok && JSON.stringify(E.clone(state)) !== before) throw new Error('probe changed state');
      }
      // player 2 may never trade with other players
      if (d.paired && d.type === 'action') {
        p2parts++;
        if (E.actions(state).some((x) => x.type === 'offer_trade')) throw new Error('an offer listed for player 2');
        const r = E.tryApply(E.clone(state), { type: 'offer_trade', to: 'all', give: { gold: 1 }, get: { wood: 1 } });
        if (r.ok) throw new Error('player 2 made an offer');
      }
      last = a;
      types[a.type] = (types[a.type] || 0) + 1;
      E.apply(state, a);
      k++;
      check(state, 'game ' + g + ' action ' + k + ' ' + JSON.stringify(a), k % 25 === 0);
    }
    check(state, 'end', true);
  } catch (err) {
    console.error('FAILED game', g, 'seed', state.seed, 'after', k, 'actions; last action', JSON.stringify(last));
    console.error('decision', JSON.stringify(E.decision(state)));
    console.error(err.stack);
    process.exit(1);
  }
  totalActions += k;
  totalTurns += state.turn;
  explored += state.hexes.filter((x) => x.region && x.region !== 'start' && !x.hidden).length;
  lairs += state.hexes.filter((x) => x.lair && x.lair.captured).length;
  wins[n][1]++;
  if (state.phase === 'over') { finished++; wins[n][0]++; }
}
console.log(`${games} games, ${totalActions} actions, ${finished} finished with a winner (${COUNTS.map((n) => n + 'p ' + wins[n][0] + '/' + wins[n][1]).join(', ')}; ${p2parts} player-2 action decisions), `
  + `avg ${(totalTurns / games).toFixed(0)} turns, avg ${(explored / games).toFixed(1)} hexes explored, ${(lairs / games).toFixed(1)} lairs captured, ${Date.now() - t0} ms`);
console.log(Object.entries(types).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
if (finished < games) { console.error('some games did not finish within ' + maxTurns + ' turns'); process.exit(1); }
