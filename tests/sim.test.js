const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/config.js');
require('../src/sim.js');
const { play, playCoach, STARTER, GROWING } = require('./strategies.js');
const SOD = globalThis.SOD;

function rich(seed = 1) {
  const sim = SOD.createSim(seed);
  sim.cash = 1e5;
  return sim;
}
function add(sim, kind, col, row, ...from) {
  const { node, error } = sim.place(kind, col, row);
  assert.ok(node, error);
  for (const f of from) assert.deepEqual(sim.connect(f, node), { ok: true });
  return node;
}
function run(sim, seconds) {
  for (let i = 0; i < seconds / SOD.STEP && sim.phase === 'wave'; i++) sim.step();
}
function served(sim, node) { return sim.fx.filter((f) => f.what === 'served' && f.col === node.col && f.row === node.row); }

test('placing costs money and refuses bad spots', () => {
  const sim = SOD.createSim(1);
  assert.ok(sim.place('app', 3, 3).ok);
  assert.equal(sim.cash, SOD.RULES.startCash - 80);
  assert.equal(sim.place('app', 3, 3).ok, false);
  assert.equal(sim.place('app', 99, 0).ok, false);
  sim.cash = 10;
  assert.match(sim.place('db', 5, 5).error, /more/);
});

test('wiring follows the rules and explains refusals', () => {
  const sim = rich();
  const db = add(sim, 'db', 5, 3);
  assert.match(sim.connect(sim.users, db).error, /app server in between/);
  const app = add(sim, 'app', 3, 3, sim.users);
  assert.match(sim.connect(db, app).error, /other way/);
  assert.equal(sim.connect(sim.users, app).ok, false);
});

test('selling refunds part of everything spent, including upgrades', () => {
  const sim = rich();
  const app = add(sim, 'app', 3, 3);
  sim.upgrade(app);
  const before = sim.cash;
  sim.sell(app);
  assert.equal(sim.cash - before, Math.round((80 + 64) * SOD.RULES.refund));
});

test('an unwired system drops requests and says why', () => {
  const sim = rich();
  sim.startWave();
  run(sim, 60);
  assert.equal(sim.phase, 'lost');
  assert.match(sim.report.causes[0].advice, /nothing to connect to/);
});

test('a CDN keeps most static files away from the app', () => {
  const sim = rich();
  const app = add(sim, 'app', 4, 3);
  const cdn = add(sim, 'cdn', 2, 3, sim.users);
  sim.connect(cdn, app);
  add(sim, 'db', 6, 3, app);
  sim.startWave();
  run(sim, 15);
  assert.ok(served(sim, cdn).length > served(sim, app).length * 3);
});

test('a cache absorbs repeat reads', () => {
  const sim = rich();
  const app = add(sim, 'app', 2, 3, sim.users);
  const cache = add(sim, 'cache', 4, 3, app);
  const db = add(sim, 'db', 6, 3, app, cache);
  sim.startWave();
  run(sim, 60);
  assert.equal(sim.stats.dropped, 0);
  assert.ok(sim.report.hitRate > 0.3, `hit rate ${sim.report.hitRate}`);
  assert.ok(db);
});

test('replicas never receive writes', () => {
  const sim = rich();
  const app = add(sim, 'app', 2, 3, sim.users);
  const replica = add(sim, 'replica', 4, 3, app);
  sim.startWave();
  run(sim, 12);
  assert.ok(served(sim, replica).every((f) => f.type === 'read'));
  assert.ok([...sim.stats.drops.values()].some((d) => d.type === 'write' && d.reason === 'no-route'));
});

test('a balancer skips a dead server, but users wired directly do not', () => {
  const withLb = rich();
  const lb = add(withLb, 'lb', 2, 3, withLb.users);
  const a = add(withLb, 'app', 4, 2, lb);
  const b = add(withLb, 'app', 4, 4, lb);
  add(withLb, 'db', 6, 3, a, b);
  withLb.startWave();
  a.downFor = 999;
  run(withLb, 15);
  assert.equal(withLb.stats.dropped, 0);

  const direct = rich();
  const c = add(direct, 'app', 4, 2, direct.users);
  const d = add(direct, 'app', 4, 4, direct.users);
  add(direct, 'db', 6, 3, c, d);
  direct.startWave();
  c.downFor = 999;
  run(direct, 15);
  assert.ok(direct.stats.dropped > 10);
  assert.match(direct.postmortem().causes[0].advice, /load balancer in front/);
});

test('an overloaded part crashes, then reboots', () => {
  const sim = rich();
  sim.waveIndex = 5;
  const app = add(sim, 'app', 2, 3, sim.users);
  add(sim, 'db', 4, 3, app);
  sim.startWave();
  let crashed = false;
  let recovered = false;
  for (let i = 0; i < 900; i++) {
    sim.budget = 100;
    sim.step();
    if (app.downFor > 0) crashed = true;
    else if (crashed) recovered = true;
  }
  assert.ok(crashed && recovered);
});

test('an overload is blamed on the part that collapsed', () => {
  const sim = rich();
  sim.waveIndex = 6;
  const lb = add(sim, 'lb', 2, 3, sim.users);
  const db = add(sim, 'db', 8, 3);
  for (let row = 0; row < 8; row++) sim.connect(add(sim, 'app', 5, row, lb), db);
  sim.startWave();
  run(sim, 60);
  assert.equal(sim.phase, 'lost');
  assert.match(sim.report.causes[0].advice, /database was swamped by reads/);
});

test('a queue keeps writes safe through a database crash', () => {
  const sim = rich();
  const app = add(sim, 'app', 2, 3, sim.users);
  const queue = add(sim, 'queue', 4, 3, app);
  const db = add(sim, 'db', 6, 3, queue);
  add(sim, 'replica', 4, 5, app);
  sim.startWave();
  run(sim, 8);
  sim.crash(db);
  run(sim, 60);
  assert.equal(sim.stats.dropped, 0);
  assert.equal(sim.stats.served, sim.stats.sent);
});

test('selling a busy part drops its requests without breaking the game', () => {
  const sim = rich();
  sim.waveIndex = 2;
  const app = add(sim, 'app', 2, 3, sim.users);
  add(sim, 'db', 4, 3, app);
  sim.startWave();
  run(sim, 7);
  assert.ok(sim.sell(app).ok);
  run(sim, 2);
  assert.ok(sim.stats.dropped > 0);
});

test('running out of cash drains the budget and never goes negative', () => {
  const sim = rich();
  for (let row = 0; row < 8; row++) add(sim, 'db', 9, row);
  const app = add(sim, 'app', 2, 3, sim.users);
  add(sim, 'db', 4, 3, app);
  sim.cash = 0;
  sim.startWave();
  run(sim, 5);
  assert.ok(sim.cash >= 0);
  assert.ok(sim.budget < 100);
  assert.equal(sim.stats.dropped, 0);
});

test('every request ends up served or dropped', () => {
  const sim = rich();
  sim.waveIndex = 1;
  const app = add(sim, 'app', 2, 3, sim.users);
  add(sim, 'db', 4, 3, app);
  sim.startWave();
  while (sim.phase === 'wave') { sim.budget = 100; sim.step(); }
  assert.equal(sim.stats.served + sim.stats.dropped, sim.stats.sent);
});

test('balance: the opening build wins wave 1 but cannot finish the game', () => {
  for (const seed of [1, 2, 3]) {
    const { sim, log } = play(STARTER, seed);
    assert.equal(sim.phase, 'lost');
    assert.ok(log.length >= 2 && log.length <= 4, `died on wave ${log.length}`);
  }
});

test('balance: a build that adapts can win on its own earnings', () => {
  for (const seed of [1, 2, 3]) {
    const { sim, log } = play(GROWING, seed);
    assert.equal(sim.phase, 'won', JSON.stringify(log.at(-1)));
  }
});

test('balance: a beginner who follows the coach always wins, with every step affordable', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { sim, log } = playCoach(seed);
    assert.equal(sim.phase, 'won', `seed ${seed}: ${JSON.stringify(log.at(-1))}`);
    for (const wave of log) {
      assert.equal(wave.stuck, '', `seed ${seed} wave ${wave.wave}`);
      assert.equal(wave.problems, 0);
    }
  }
});

test('a snapshot survives saving as text and restores the same system', () => {
  const sim = rich();
  const app = add(sim, 'app', 2, 3, sim.users);
  const queue = add(sim, 'queue', 4, 3, app);
  add(sim, 'db', 6, 3, queue);
  sim.upgrade(app);
  queue.queue.push({ type: 'write', key: 0, age: 0, saved: true, buffer: queue.id });
  const snap = JSON.parse(JSON.stringify(sim.snapshot()));
  const copy = SOD.restoreSim(snap, 1);
  assert.deepEqual(copy.snapshot(), sim.snapshot());
  assert.ok(copy.place('lb', 9, 6).ok);
  assert.equal(new Set(copy.nodes.map((n) => n.id)).size, copy.nodes.length);
  copy.startWave();
  run(copy, 5);
  assert.ok(copy.stats.served > 0);
});

test('retrying a lost wave returns the system from before it, plus help', () => {
  const sim = SOD.createSim(1);
  sim.budget = 20;
  sim.startWave();
  run(sim, 60);
  assert.equal(sim.phase, 'lost');
  const again = SOD.retrySim(sim.checkpoint, 1);
  assert.equal(again.phase, 'build');
  assert.equal(again.budget, SOD.RULES.retryBudget);
  assert.equal(again.cash, SOD.RULES.startCash + SOD.RULES.retryCash);
});

test('copying wires connects a new part like its sibling', () => {
  const sim = rich();
  const lb = add(sim, 'lb', 2, 3, sim.users);
  const first = add(sim, 'app', 4, 3, lb);
  const db = add(sim, 'db', 6, 3, first);
  const second = add(sim, 'app', 4, 5);
  assert.equal(SOD.problems(sim).length, 1);
  assert.ok(sim.copyWires(first, second).ok);
  assert.ok(sim.wires.some((w) => w.from === lb.id && w.to === second.id));
  assert.ok(sim.wires.some((w) => w.from === second.id && w.to === db.id));
  assert.equal(SOD.problems(sim).length, 0);
});

test('problems spot a part with nowhere to send writes', () => {
  const sim = rich();
  const app = add(sim, 'app', 2, 3, sim.users);
  add(sim, 'replica', 4, 3, app);
  assert.match(SOD.problems(sim)[0].text, /nowhere to save writes/);
});

test('every lesson points at a guide page that exists, and quiz answers are valid', () => {
  assert.equal(SOD.COACH.length, SOD.WAVES.length);
  assert.equal(SOD.QUIZ.length, SOD.WAVES.length - 1);
  for (const c of SOD.COACH) assert.ok(SOD.GUIDE.parts[c.guide] || SOD.GUIDE.ideas[c.guide], c.guide);
  for (const q of SOD.QUIZ) assert.ok(q.options[q.answer]);
  for (const kind of SOD.PALETTE) assert.ok(SOD.GUIDE.parts[kind], kind);
});
