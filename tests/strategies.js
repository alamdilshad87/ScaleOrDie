// Scripted players used to check balance. Run directly to print a wave-by-wave table.
require('../src/config.js');
require('../src/sim.js');
require('../src/lessons.js');
require('../src/coach.js');
const SOD = globalThis.SOD;

// Each entry: before wave N, do these in order, skipping whatever is unaffordable until later.
// add: [name, kind, col, row, [wired from], [wired to]]   up: name
const OPENING = [
  { add: ['app1', 'app', 4, 3, ['users'], []] },
  { add: ['db1', 'db', 9, 3, ['app1'], []] },
];

const STARTER = [OPENING];

const GROWING = [
  OPENING,
  [{ add: ['cdn', 'cdn', 1, 1, ['users'], ['app1']] }],
  [{ add: ['cache', 'cache', 7, 2, ['app1'], ['db1']] }, { add: ['lb', 'lb', 2, 3, ['users', 'cdn'], ['app1']] }, { add: ['app2', 'app', 4, 5, ['lb'], ['cache', 'db1']] }],
  [{ add: ['app3', 'app', 4, 1, ['lb'], ['cache', 'db1']] }],
  [{ add: ['queue', 'queue', 7, 5, ['app1', 'app2', 'app3'], ['db1']] }, { up: 'app1' }, { up: 'app2' }],
  [{ add: ['rep1', 'replica', 9, 1, ['cache'], []] }, { up: 'app3' }],
  [{ add: ['rep2', 'replica', 10, 2, ['cache'], []] }, { up: 'db1' }],
  [{ add: ['app4', 'app', 4, 7, ['lb'], ['cache', 'queue', 'db1']] }, { up: 'rep1' }],
  [{ up: 'app4' }, { add: ['db2', 'db', 9, 6, ['queue'], []] }, { up: 'app1' }],
  [{ up: 'app2' }, { up: 'queue' }, { up: 'app3' }, { up: 'rep2' }],
];

function play(plan, seed) {
  const sim = SOD.createSim(seed);
  const names = { users: sim.users };
  const todo = [];
  const log = [];
  const act = () => {
    while (todo.length) {
      const job = todo[0];
      if (job.up) {
        if (!sim.upgrade(names[job.up]).ok) return;
      } else {
        const [name, kind, col, row, from, to] = job.add;
        const placed = sim.place(kind, col, row);
        if (!placed.ok) return;
        names[name] = placed.node;
        for (const f of from) sim.connect(names[f], placed.node);
        for (const t of to) sim.connect(placed.node, names[t]);
      }
      todo.shift();
    }
  };
  while (!sim.over) {
    todo.push(...(plan[sim.waveIndex] || []));
    act();
    const cashBefore = Math.round(sim.cash);
    const waiting = todo.length;
    sim.startWave();
    while (sim.phase === 'wave') {
      sim.step();
      act();
    }
    const r = sim.report;
    log.push({
      wave: r.number, name: r.name, cashBefore, waiting, cashAfter: Math.round(sim.cash), budget: Math.round(sim.budget),
      sent: r.sent, dropped: r.dropped, cause: r.causes[0] ? `${r.causes[0].kind}.${r.causes[0].reason}` : '',
    });
  }
  return { sim, log };
}

// A beginner who does exactly what the coach says and nothing else.
function playCoach(seed) {
  const sim = SOD.createSim(seed);
  const log = [];
  while (!sim.over) {
    const cashBefore = Math.round(sim.cash);
    let stuck = '';
    for (let guard = 0; guard < 60; guard++) {
      const { next, target } = SOD.coach(sim);
      if (!next) break;
      let result = { ok: false, error: 'no target' };
      if (target.place) result = sim.place(target.place.kind, target.place.col, target.place.row);
      else if (target.wire) result = sim.connect(...target.wire);
      else if (target.node) result = sim.upgrade(target.node);
      if (!result.ok) { stuck = `${next.text}: ${result.error}`; break; }
    }
    const problems = SOD.problems(sim).length;
    const spare = Math.round(sim.cash);
    sim.startWave();
    while (sim.phase === 'wave') sim.step();
    const r = sim.report;
    log.push({ wave: r.number, cashBefore, spare, stuck, problems, budget: Math.round(sim.budget), sent: r.sent, dropped: r.dropped, cause: r.causes.map((c) => `${c.kind}.${c.reason}`).join(' ') });
  }
  return { sim, log };
}

module.exports = { play, playCoach, STARTER, GROWING };

if (require.main === module) {
  for (const [name, plan] of Object.entries({ STARTER, GROWING })) {
    console.log(name);
    console.table(play(plan, Number(process.argv[2]) || 1).log);
  }
  console.log('COACH');
  console.table(playCoach(Number(process.argv[2]) || 1).log);
}
