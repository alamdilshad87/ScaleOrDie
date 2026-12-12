// Ties it together: game state, input, saving and the frame loop.
(function () {
  const SOD = globalThis.SOD;
  const $ = (id) => document.getElementById(id);
  const SAVE_KEY = 'scale-or-die';
  const canvas = $('canvas');
  const view = new SOD.View(canvas);

  let sim;
  let ui; // what the player is doing: placing, selected, wire, drag, hover
  let coachOn = true;
  let answers = {}; // quiz questions already answered, by wave
  let paused = false;
  let speed = 1;
  let lag = 0;
  let last = performance.now();
  let message = null; // { text, until }
  let shownReport = null;
  let history = []; // snapshots taken before each change in this planning phase
  let savedText = '';

  function begin(game) {
    sim = game;
    ui = { placing: null, selected: null, wire: null, drag: null, hover: null };
    paused = false;
    message = null;
    shownReport = null;
    history = [];
    lag = 0;
  }

  // ---- Saving. Only between waves; closing mid-wave returns to its start.

  function save() {
    if (sim.phase === 'won') return void localStorage.removeItem(SAVE_KEY);
    const snap = sim.phase === 'build' ? sim.snapshot() : sim.checkpoint;
    const text = JSON.stringify({ snap, coachOn, answers });
    if (text === savedText) return;
    savedText = text;
    try { localStorage.setItem(SAVE_KEY, text); } catch { /* Private mode: play on without saving. */ }
  }
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (!saved || saved.snap.nodes.length < 2) return false;
      begin(SOD.restoreSim(saved.snap));
      coachOn = saved.coachOn;
      answers = saved.answers;
      return true;
    } catch {
      return false;
    }
  }

  // ---- Actions

  function attempt(result) {
    if (!result.ok) message = { text: result.error, until: performance.now() + 4000 };
    return result.ok;
  }
  // Make a change to the system, remembering how it was so it can be undone.
  function change(action) {
    const before = sim.phase === 'build' ? sim.snapshot() : null;
    const result = action();
    if (result.ok && before) history.push(before);
    return result;
  }
  function select(node, wire = null) { ui.selected = node; ui.wire = wire; }

  const actions = {
    pick(kind) { ui.placing = ui.placing === kind ? null : kind; select(null); },
    cancel() { ui.placing = null; ui.drag = null; select(null); },
    remove() {
      if (ui.wire) {
        change(() => sim.disconnect(sim.node(ui.wire.from), sim.node(ui.wire.to)));
        select(null);
      } else if (ui.selected && attempt(change(() => sim.sell(ui.selected)))) select(null);
    },
    upgrade() { attempt(change(() => sim.upgrade(ui.selected))); },
    restart() { attempt(sim.restart(ui.selected)); },
    copyWires() { attempt(change(() => sim.copyWires(actions.sibling(ui.selected), ui.selected))); },
    // The best-connected part of the same kind, if it has wires this one lacks.
    sibling(node) {
      const wires = (n) => sim.wires.filter((w) => w.from === n.id || w.to === n.id).length;
      const best = sim.nodes.filter((n) => n.kind === node.kind && n !== node).sort((a, b) => wires(b) - wires(a))[0];
      if (!best) return null;
      const lacks = sim.wires.some((w) => (w.from === best.id && sim.canConnect(node, sim.node(w.to)).ok)
        || (w.to === best.id && sim.canConnect(sim.node(w.from), node).ok));
      return lacks ? best : null;
    },
    undo() {
      if (sim.phase !== 'build' || !history.length) return;
      const lost = new Map(sim.nodes.map((n) => [n.id, n.dropped]));
      sim = SOD.restoreSim(history.pop());
      for (const n of sim.nodes) n.dropped = lost.get(n.id) || 0; // keep last wave's badges
      actions.cancel();
    },
    toggleCoach() { coachOn = !coachOn; },
    go() {
      if (sim.phase === 'build') {
        actions.cancel();
        history = [];
        paused = false;
        lag = 0;
        sim.startWave();
      } else if (sim.phase === 'wave') paused = !paused;
    },
    speed() { speed = speed === 3 ? 1 : speed + 1; },
    close() { panels.close(); },
    closeGuide() { panels.guide.close(); },
    beginCoached() { coachOn = true; panels.close(); },
    beginAlone() { coachOn = false; panels.close(); },
    startOver() {
      answers = {};
      begin(SOD.createSim());
      panels.close();
      panels.showIntro();
    },
    retry() { begin(SOD.retrySim(sim.checkpoint)); panels.close(); },
    answered(index, right) {
      answers[index] = true;
      if (right) sim.cash += SOD.RULES.quizReward;
    },
  };
  const panels = new SOD.UI(actions);

  // ---- Board input

  function point(e) {
    const box = canvas.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    ui.hover = view.cellAt(x, y);
    return { x, y };
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const { x, y } = point(e);
    const { col, row } = ui.hover;
    if (ui.placing) {
      const placed = change(() => sim.place(ui.placing, col, row));
      if (attempt(placed) && !e.shiftKey) {
        ui.placing = null;
        // Offer to copy wires; otherwise go back to the steps.
        select(actions.sibling(placed.node) ? placed.node : null);
      }
      return;
    }
    const node = sim.at(col, row);
    if (node) {
      ui.drag = { from: node, x, y, startX: x, startY: y, moved: false };
      canvas.setPointerCapture(e.pointerId);
    } else select(null, view.wireAt(sim, x, y));
  });
  canvas.addEventListener('pointermove', (e) => {
    const { x, y } = point(e);
    if (!ui.drag) {
      const node = sim.at(ui.hover.col, ui.hover.row);
      canvas.style.cursor = ui.placing ? 'copy' : node || view.wireAt(sim, x, y) ? 'pointer' : '';
      return;
    }
    Object.assign(ui.drag, { x, y });
    if (Math.hypot(x - ui.drag.startX, y - ui.drag.startY) > 8) ui.drag.moved = true;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!ui.drag) return;
    point(e);
    const { from } = ui.drag;
    ui.drag = null;
    const to = sim.at(ui.hover.col, ui.hover.row);
    if (to === from) select(from);
    else if (to && sim.node(from.id) && attempt(change(() => sim.connect(from, to)))) select(null);
  });
  canvas.addEventListener('pointercancel', () => { ui.drag = null; });
  canvas.addEventListener('pointerleave', () => { if (!ui.drag) ui.hover = null; });
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); actions.cancel(); });

  document.addEventListener('keydown', (e) => {
    if (!panels.open && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      actions.undo();
      return;
    }
    if (panels.open || e.ctrlKey || e.metaKey || e.altKey) return;
    const onButton = e.target.closest && e.target.closest('button');
    const number = Number(e.key);
    if (e.key === ' ' && !onButton) { e.preventDefault(); if (!e.repeat) actions.go(); }
    else if (number >= 1 && number <= SOD.PALETTE.length) actions.pick(SOD.PALETTE[number - 1]);
    else if (e.key === 'Escape') actions.cancel();
    else if (e.key === 'Delete' || e.key === 'Backspace') actions.remove();
    else if (e.key.toLowerCase() === 'f') actions.speed();
    else if (e.key.toLowerCase() === 'g') panels.openGuide();
  });
  $('go').addEventListener('click', actions.go);
  $('undo').addEventListener('click', actions.undo);
  $('speed').addEventListener('click', actions.speed);
  $('guide-button').addEventListener('click', () => panels.openGuide());
  new ResizeObserver(() => view.resize()).observe(canvas);
  addEventListener('pagehide', save);

  // ---- Loop

  function frame(now) {
    // Cap the gap so a hidden tab does not leap forward when it comes back.
    const elapsed = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (!paused && !panels.open && sim.phase === 'wave') {
      lag += elapsed * speed;
      while (lag >= SOD.STEP) { sim.step(); lag -= SOD.STEP; }
    }
    sim.fx = sim.phase === 'wave' ? sim.fx.filter((f) => sim.time - f.at < SOD.FX_LIFE) : [];
    if (message && now > message.until) message = null;
    if (ui.selected && !sim.node(ui.selected.id)) ui.selected = null;
    if (ui.wire && !sim.wires.includes(ui.wire)) ui.wire = null;

    const coach = coachOn && sim.phase === 'build' ? SOD.coach(sim) : null;
    view.draw(sim, ui, coach ? coach.target : {});
    panels.update({ sim, ui, coach, coachOn, paused, speed, canUndo: sim.phase === 'build' && history.length > 0, message: message && message.text });

    if (sim.report && sim.report !== shownReport) {
      shownReport = sim.report;
      actions.cancel();
      panels.showReport(sim, answers[sim.report.number - 1]);
    }
    requestAnimationFrame(frame);
  }

  if (load()) panels.showWelcomeBack(sim);
  else {
    begin(SOD.createSim());
    panels.showIntro();
  }
  setInterval(save, 1000);
  requestAnimationFrame(frame);
  SOD.game = { get sim() { return sim; } }; // for poking at the game from the browser console
})();
