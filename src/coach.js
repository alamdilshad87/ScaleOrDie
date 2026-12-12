// Works out what to do next, what is wrong, and how to say it plainly. Reads the simulation only.
(function (root) {
  const SOD = root.SOD;
  const PARTS = SOD.PARTS;
  const ofKind = (sim, kind) => sim.nodes.filter((n) => n.kind === kind);
  const linked = (sim, a, b) => sim.wires.some((w) => w.from === a.id && w.to === b.id);
  const total = (sim, kind) => ofKind(sim, kind).reduce((sum, n) => sum + sim.capacity(n), 0);

  // First pair of parts a wiring step still needs, or null when done.
  function missingWire(sim, { wire: [a, b], each = 'from' }) {
    const senders = ofKind(sim, a);
    const receivers = ofKind(sim, b);
    if (!senders.length || !receivers.length) return [senders[0], receivers[0]];
    if (each === 'to') {
      const lonely = receivers.find((r) => !senders.some((s) => linked(sim, s, r)));
      return lonely ? [senders[0], lonely] : null;
    }
    const lonely = senders.find((s) => !receivers.some((r) => linked(sim, s, r)));
    return lonely ? [lonely, receivers[0]] : null;
  }

  function isDone(sim, step) {
    if (step.have) return ofKind(sim, step.have[0]).length >= step.have[1];
    if (step.wire) return !missingWire(sim, step);
    return total(sim, step.capacity[0]) >= step.capacity[1];
  }

  // Where on the board the step happens: { place }, { wire } or { node }.
  function target(sim, step) {
    if (step.have) {
      const spot = step.at.find(([col, row]) => !sim.at(col, row));
      return spot ? { place: { kind: step.have[0], col: spot[0], row: spot[1] } } : {};
    }
    if (step.wire) {
      const pair = missingWire(sim, step);
      return pair && pair[0] && pair[1] ? { wire: pair } : {};
    }
    const smallest = ofKind(sim, step.capacity[0]).filter((n) => n.level < SOD.RULES.maxLevel).sort((a, b) => a.level - b.level)[0];
    return smallest ? { node: smallest } : {};
  }

  SOD.coach = function (sim) {
    const plan = SOD.COACH[sim.waveIndex];
    const steps = plan.steps.map((step) => ({ step, done: isDone(sim, step) }));
    const next = steps.find((s) => !s.done);
    return { plan, steps, next: next ? next.step : null, target: next ? target(sim, next.step) : {} };
  };
  SOD.totalCapacity = total;

  // Mistakes that will cost requests whatever the wave is.
  SOD.problems = function (sim) {
    const found = [];
    const reached = new Set([sim.users.id]);
    for (const id of reached) for (const w of sim.wires) if (w.from === id) reached.add(w.to);
    const cut = sim.nodes.filter((n) => !reached.has(n.id));
    if (cut.length) found.push({ nodes: cut, text: cut.length === 1 ? `${a(cut[0].kind, true)} is not getting any traffic. Wire something to it.` : `${cut.length} parts are not getting any traffic. Wire something to them.` });
    for (const n of sim.nodes) {
      if (!reached.has(n.id)) continue;
      for (const [type, hops] of Object.entries(SOD.ROUTES[n.kind])) {
        if (!hops.length) continue;
        const ok = sim.wires.some((w) => w.from === n.id && hops.includes(sim.node(w.to).kind));
        if (ok) continue;
        const need = n.kind === 'app' && type === 'write' ? 'save writes. Wire it to a database or a queue.' : n.kind === 'app' || n.kind === 'cache' ? 'look up reads. Wire it to a database or a replica.' : 'send requests on. Wire it to the next part.';
        const text = `${a(n.kind, true)} has nowhere to ${need}`;
        const same = found.find((f) => f.text === text);
        if (same) same.nodes.push(n);
        else found.push({ nodes: [n], text });
        break;
      }
    }
    return found;
  };

  function a(kind, capital) {
    const name = kind === 'cdn' ? 'CDN' : PARTS[kind].name.toLowerCase();
    if (kind === 'users') return capital ? 'Your users' : 'your users';
    return `${capital ? 'A' : 'a'}${/^a/.test(name) ? 'n' : ''} ${name}`;
  }

  const RELIEF = {
    app: 'Upgrade it, or add another behind a load balancer.',
    db: 'Take reads off it with a cache or replica, or upgrade it.',
    cache: 'Upgrade it or add another.',
    replica: 'Add another, or upgrade it.',
    lb: 'Upgrade it or add another.',
    cdn: 'Upgrade it or add another.',
  };

  // What one part is experiencing right now.
  SOD.explain = function (sim, n) {
    if (n.downFor > 0) return n.overloaded ? 'Crashed. More work piled up than it could clear. It is rebooting.' : 'It failed, as machines sometimes do. It is rebooting.';
    if (sim.phase !== 'wave') return n.dropped ? `Lost ${n.dropped} requests last wave.` : '';
    if (n.kind === 'queue') {
      if (!n.queue.length) return 'Empty. Writes pass straight through to the database.';
      return n.load > 0.8 ? 'Nearly full. The database is not saving writes fast enough.' : `Holding ${n.queue.length} writes until the database is ready.`;
    }
    const rate = Math.round(n.inRate);
    const cap = Math.round(sim.capacity(n));
    if (n.queue.length > sim.queueLimit(n) * 0.5) return `Falling behind. About ${rate}/s arriving, and it can do ${cap}/s. ${RELIEF[n.kind]}`;
    if (n.load > 0.8) return `Close to its limit. About ${rate}/s arriving out of ${cap}/s.`;
    return rate ? `Keeping up. About ${rate}/s arriving out of ${cap}/s.` : 'Idle. No requests are reaching it.';
  };

  // The single most useful thing to say about the whole system. key lets the caller avoid flicker.
  SOD.narrate = function (sim) {
    const down = sim.nodes.filter((n) => n.downFor > 0).sort((x, y) => y.overloaded - x.overloaded)[0];
    if (down) {
      const what = down.overloaded ? 'crashed from too much work' : 'failed';
      return { key: `down${down.id}`, bad: true, node: down, text: `${a(down.kind, true)} ${what}. Click it to restart it early, or let it reboot.` };
    }
    const behind = sim.nodes.filter((n) => n.kind !== 'users' && n.queue.length > sim.queueLimit(n) * 0.5).sort((x, y) => y.load - x.load)[0];
    if (behind && behind.kind === 'queue') return { key: `full${behind.id}`, bad: true, node: behind, text: 'The queue is filling up. It buys time, but the database still has to catch up.' };
    if (behind) return { key: `behind${behind.id}`, bad: true, node: behind, text: `${a(behind.kind, true)} is falling behind. ${RELIEF[behind.kind]}` };
    const lost = [...sim.stats.drops.values()].find((d) => d.reason === 'no-route');
    if (lost) return { key: 'route', bad: true, text: `Some ${lost.type === 'static' ? 'file requests' : `${lost.type}s`} have nowhere to go. Check the wires after ${a(lost.kind)}.` };
    const queue = sim.nodes.find((n) => n.kind === 'queue' && n.queue.length > 15);
    if (queue) return { key: 'queue', text: 'The queue is doing its job, holding writes while the database works through them.' };
    const { cacheHits: hits, cacheMisses: misses } = sim.stats;
    if (hits + misses > 60) {
      const share = Math.round((hits / (hits + misses)) * 20) * 5;
      return share >= 45
        ? { key: 'cache', text: `The cache has answered about ${share}% of reads it was asked. The database never saw those.` }
        : { key: 'cache', text: `Only about ${share}% of reads were in the cache. The rest need a database or replica.` };
    }
    return { key: 'ok', text: 'Everything is keeping up. Click any part to see what it is doing.' };
  };
})(globalThis);
