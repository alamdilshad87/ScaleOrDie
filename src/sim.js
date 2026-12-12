// The simulation. No drawing and no browser APIs, so Node can test it.
(function (root) {
  const SOD = (root.SOD = root.SOD || {});
  const R = SOD.RULES;
  const PARTS = SOD.PARTS;
  const STEP = 1 / 30;

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rateAt(wave, t) {
    const pts = wave.rate;
    for (let i = 1; i < pts.length; i++) {
      if (t <= pts[i][0]) {
        const [t0, r0] = pts[i - 1];
        const [t1, r1] = pts[i];
        return r0 + ((r1 - r0) * (t - t0)) / (t1 - t0);
      }
    }
    return 0;
  }

  const waveDuration = (wave) => wave.rate[wave.rate.length - 1][0];

  function waveSize(wave) {
    let total = 0;
    for (let i = 1; i < wave.rate.length; i++) {
      total += ((wave.rate[i][1] + wave.rate[i - 1][1]) / 2) * (wave.rate[i][0] - wave.rate[i - 1][0]);
    }
    return total;
  }

  SOD.rateAt = rateAt;
  SOD.waveDuration = waveDuration;

  class Sim {
    constructor(seed) {
      this.random = rng(seed);
      this.nodes = [];
      this.wires = []; // { from, to } node ids
      this.moving = []; // requests travelling along wires
      this.fx = []; // short-lived events for the renderer
      this.nextId = 1;
      this.cash = R.startCash;
      this.budget = 100;
      this.waveIndex = 0; // the wave being played, or the next one
      this.phase = 'build'; // build | wave | won | lost
      this.time = 0;
      this.waveTime = 0;
      this.spawnDebt = 0;
      this.alert = null;
      this.broke = false;
      this.report = null;
      this.stats = this.newStats();
      this.users = this.addNode('users', SOD.USERS_AT.col, SOD.USERS_AT.row);
    }

    newStats() {
      return { sent: 0, served: 0, dropped: 0, earned: 0, upkeep: 0, cacheHits: 0, cacheMisses: 0, drops: new Map(), peaks: new Map() };
    }

    addNode(kind, col, row) {
      const node = {
        id: this.nextId++, kind, col, row, level: 1, queue: [], credit: 0,
        heat: 0, downFor: 0, overloaded: false, load: 0, turn: 0, store: new Map(), spent: PARTS[kind].cost || 0,
        arrivals: 0, inRate: 0, dropped: 0,
      };
      this.nodes.push(node);
      return node;
    }

    get wave() { return SOD.WAVES[this.waveIndex]; }
    get over() { return this.phase === 'won' || this.phase === 'lost'; }
    node(id) { return this.nodes.find((n) => n.id === id); }
    at(col, row) { return this.nodes.find((n) => n.col === col && n.row === row); }
    boost(node) { return Math.pow(R.levelBoost, node.level - 1); }
    capacity(node) { return PARTS[node.kind].capacity * this.boost(node); }
    queueLimit(node) { return PARTS[node.kind].queue * this.boost(node); }
    upgradeCost(node) { return Math.round(PARTS[node.kind].cost * 0.8 * node.level); }
    refund(node) { return Math.round(node.spent * R.refund); }
    upkeep() { return this.nodes.reduce((sum, n) => sum + (PARTS[n.kind].upkeep || 0) * n.level, 0); }

    // ---- Player actions. Each returns { ok, error?, node? }.

    place(kind, col, row) {
      if (this.over) return fail('The game is over.');
      if (!SOD.PALETTE.includes(kind)) return fail('Unknown part.');
      if (col < 0 || row < 0 || col >= SOD.GRID.cols || row >= SOD.GRID.rows) return fail('That is off the grid.');
      if (this.at(col, row)) return fail('That spot is taken.');
      const cost = PARTS[kind].cost;
      if (this.cash < cost) return fail(`You need $${Math.ceil(cost - this.cash)} more for that.`);
      this.cash -= cost;
      return { ok: true, node: this.addNode(kind, col, row) };
    }

    canConnect(from, to) {
      if (!from || !to || from === to) return fail('Pick two different parts.');
      if (!SOD.LINKS[from.kind].includes(to.kind)) return fail(linkError(from.kind, to.kind));
      if (this.wires.some((w) => w.from === from.id && w.to === to.id)) return fail('Those are already connected.');
      return { ok: true };
    }

    connect(from, to) {
      if (this.over) return fail('The game is over.');
      const check = this.canConnect(from, to);
      if (check.ok) this.wires.push({ from: from.id, to: to.id });
      return check;
    }

    // Requests already on the wire finish their trip.
    disconnect(from, to) {
      this.wires = this.wires.filter((w) => !(w.from === from.id && w.to === to.id));
      return { ok: true };
    }

    sell(node) {
      if (this.over) return fail('The game is over.');
      if (node.kind === 'users') return fail('You cannot remove your users.');
      const waiting = node.queue.splice(0);
      this.nodes = this.nodes.filter((n) => n !== node);
      this.wires = this.wires.filter((w) => w.from !== node.id && w.to !== node.id);
      this.cash += this.refund(node);
      for (const req of waiting) this.drop(req, node, 'sold');
      return { ok: true };
    }

    upgrade(node) {
      if (this.over) return fail('The game is over.');
      if (node.kind === 'users') return fail('Users cannot be upgraded.');
      if (node.level >= R.maxLevel) return fail('Already at the top level.');
      const cost = this.upgradeCost(node);
      if (this.cash < cost) return fail(`You need $${Math.ceil(cost - this.cash)} more to upgrade.`);
      this.cash -= cost;
      node.spent += cost;
      node.level++;
      return { ok: true };
    }

    restart(node) {
      if (this.over) return fail('The game is over.');
      if (node.downFor <= 0) return fail('That part is already running.');
      if (this.cash < R.restartCost) return fail(`A restart costs $${R.restartCost}.`);
      this.cash -= R.restartCost;
      node.downFor = 0;
      return { ok: true };
    }

    startWave() {
      if (this.phase !== 'build') return fail('A wave is already running.');
      this.checkpoint = this.snapshot();
      this.phase = 'wave';
      for (const n of this.nodes) n.dropped = 0;
      this.waveTime = 0;
      this.spawnDebt = 0;
      this.report = null;
      this.alert = null;
      this.stats = this.newStats();
      this.pendingEvents = (this.wave.events || []).slice();
      this.dropDamage = 100 / (waveSize(this.wave) * R.lossShare);
      return { ok: true };
    }

    // Give a new part the same wires as an existing one of its kind.
    copyWires(source, node) {
      if (this.over) return fail('The game is over.');
      if (source.kind !== node.kind || source === node) return fail('Those are not the same kind of part.');
      for (const w of [...this.wires]) {
        if (w.from === source.id) this.connect(node, this.node(w.to));
        if (w.to === source.id) this.connect(this.node(w.from), node);
      }
      return { ok: true };
    }

    // Everything needed to rebuild the game between waves, as plain data.
    snapshot() {
      return {
        cash: this.cash, budget: this.budget, waveIndex: this.waveIndex, nextId: this.nextId,
        wires: this.wires.map((w) => ({ ...w })),
        nodes: this.nodes.map(({ id, kind, col, row, level, spent, queue }) => (
          { id, kind, col, row, level, spent, buffered: kind === 'queue' ? queue.length : 0 })),
      };
    }

    // ---- Simulation

    step(dt = STEP) {
      if (this.phase !== 'wave') return;
      this.time += dt;
      this.waveTime += dt;
      this.fireEvents();
      this.spawn(dt);
      this.travel(dt);
      for (const node of [...this.nodes]) if (node.kind !== 'users') this.work(node, dt);
      this.payUpkeep(dt);
      if (this.budget <= 0) return this.finish('lost');
      if (this.waveDone()) this.finish(this.waveIndex === SOD.WAVES.length - 1 ? 'won' : 'build');
    }

    waveDone() {
      const quiet = this.waveTime - waveDuration(this.wave);
      if (quiet < 0) return false;
      const live = this.moving.length > 0 || this.nodes.some((n) => n.queue.length > 0);
      return !live || quiet > 14;
    }

    fireEvents() {
      while (this.pendingEvents.length && this.pendingEvents[0].at <= this.waveTime) {
        const event = this.pendingEvents.shift();
        if (event.type === 'wipe') {
          for (const n of this.nodes) n.store.clear();
        } else {
          const target = this.nodes
            .filter((n) => n.kind === event.kind && n.downFor <= 0)
            .sort((a, b) => b.load - a.load)[0];
          if (target) this.crash(target);
        }
        this.alert = { text: event.text, at: this.time };
      }
    }

    spawn(dt) {
      this.spawnDebt += rateAt(this.wave, this.waveTime) * dt;
      while (this.spawnDebt >= 1) {
        this.spawnDebt--;
        const { mix, skew } = this.wave;
        const roll = this.random();
        const type = roll < mix.static ? 'static' : roll < mix.static + mix.read ? 'read' : 'write';
        const key = Math.floor(R.keyspace * Math.pow(this.random(), skew));
        this.stats.sent++;
        this.forward({ type, key, age: 0 }, this.users);
      }
    }

    // Send a request to the best next hop, or drop it if there is none.
    forward(req, from) {
      const to = this.nextHop(from, req.type);
      if (!to) {
        // If the only way forward collapsed under load, blame that part, not the one before it.
        const collapsed = this.wires
          .filter((w) => w.from === from.id)
          .map((w) => this.node(w.to))
          .find((n) => n.downFor > 0 && n.overloaded && (SOD.ROUTES[from.kind][req.type] || []).includes(n.kind));
        return collapsed ? this.drop(req, from, 'load', collapsed.kind, collapsed) : this.drop(req, from, 'no-route');
      }
      const length = Math.hypot(to.col - from.col, to.row - from.row);
      this.moving.push({ req, from: { col: from.col, row: from.row }, to: to.id, t: 0, duration: length / R.wireSpeed });
    }

    nextHop(from, type) {
      const wired = this.wires.filter((w) => w.from === from.id).map((w) => this.node(w.to));
      for (const kind of SOD.ROUTES[from.kind][type] || []) {
        let options = wired.filter((n) => n.kind === kind);
        // Users have no health checks: they keep hitting a dead address, like plain DNS.
        if (from.kind !== 'users') options = options.filter((n) => n.downFor <= 0);
        if (!options.length) continue;
        if (from.kind === 'lb') {
          const busy = (n) => (n.queue.length + this.heading(n)) / this.capacity(n);
          return options.reduce((best, n) => (busy(n) < busy(best) ? n : best));
        }
        return options[from.turn++ % options.length];
      }
      return null;
    }

    heading(node) {
      let count = 0;
      for (const m of this.moving) if (m.to === node.id) count++;
      return count;
    }

    travel(dt) {
      const current = this.moving;
      this.moving = [];
      for (const m of current) {
        m.t += dt / m.duration;
        if (!m.req.saved) m.req.age += dt;
        if (m.t < 1) this.moving.push(m);
        else this.arrive(m.req, this.node(m.to), m);
      }
    }

    arrive(req, node, trip) {
      if (!node) return this.drop(req, { kind: 'gone', col: trip.from.col, row: trip.from.row }, 'sold');
      node.arrivals++;
      if (node.downFor > 0) {
        if (node.overloaded) return this.drop(req, node, 'load');
        // Blame the sender's design when users talk directly to a dead server.
        const direct = trip.from.col === this.users.col && trip.from.row === this.users.row;
        return this.drop(req, node, 'dead', direct ? 'users' : node.kind);
      }
      if (node.queue.length >= this.queueLimit(node)) return this.drop(req, node, 'load');
      if (node.kind === 'queue') {
        req.saved = true; // the user gets an answer now; the write is stored later
        req.buffer = node.id;
      }
      node.queue.push(req);
    }

    work(node, dt) {
      node.inRate += (node.arrivals / dt - node.inRate) * Math.min(1, dt);
      node.arrivals = 0;
      if (node.downFor > 0) {
        node.downFor = Math.max(0, node.downFor - dt);
        node.load = 0;
        return;
      }
      const part = PARTS[node.kind];
      const limit = this.queueLimit(node);

      if (node.kind !== 'queue' && node.queue.some((r) => !r.saved && r.age + dt > R.timeout)) {
        const late = node.queue.filter((r) => !r.saved && r.age + dt > R.timeout);
        node.queue = node.queue.filter((r) => !late.includes(r));
        for (const r of late) this.drop(r, node, 'load');
      }
      for (const r of node.queue) if (!r.saved) r.age += dt;

      // A congested part wastes effort, so overload feeds on itself.
      const strained = node.kind !== 'queue' && node.queue.length > limit * 0.5;
      const power = this.capacity(node) * (strained ? 0.8 : 1);
      node.credit = Math.min(node.credit + power * dt, Math.max(2, power * dt * 2));
      let used = 0;
      while (node.queue.length) {
        const cost = (part.work && part.work[node.queue[0].type]) || 1;
        if (node.credit < cost) break;
        if (node.kind === 'queue' && !this.databaseReady(node)) break;
        node.credit -= cost;
        used += cost;
        this.process(node.queue.shift(), node);
      }

      const fill = node.queue.length / limit;
      const now = node.kind === 'queue' ? fill : Math.max(fill, used / (this.capacity(node) * dt));
      node.load += (Math.min(1, now) - node.load) * Math.min(1, dt * 1.5);
      if (node.load > (this.stats.peaks.get(node.id) || { load: 0 }).load) {
        this.stats.peaks.set(node.id, { kind: node.kind, load: node.load });
      }

      if (fill > 0.9 && node.kind !== 'queue') node.heat += dt;
      else node.heat = Math.max(0, node.heat - dt * 1.5);
      if (node.heat >= R.crashAfter) this.crash(node, true);
    }

    // A queue only releases work while a database behind it has room.
    databaseReady(queue) {
      return this.wires.some((w) => {
        if (w.from !== queue.id) return false;
        const db = this.node(w.to);
        return db.downFor <= 0 && db.queue.length + this.heading(db) < this.queueLimit(db) * 0.3;
      });
    }

    process(req, node) {
      if (node.kind === 'cdn' && req.type === 'static' && this.random() < 0.93) return this.serve(req, node);
      if (node.kind === 'app' && req.type === 'static') return this.serve(req, node);
      if (node.kind === 'db' || node.kind === 'replica') {
        const cache = req.cache && this.node(req.cache);
        if (cache && cache.downFor <= 0) this.remember(cache, req.key);
        return this.serve(req, node);
      }
      if (node.kind === 'cache') {
        const expires = node.store.get(req.key);
        if (expires > this.time) {
          this.stats.cacheHits++;
          node.store.delete(req.key); // re-insert so the oldest entry is the least recently used
          node.store.set(req.key, expires);
          return this.serve(req, node);
        }
        this.stats.cacheMisses++;
        req.cache = node.id;
      }
      this.forward(req, node);
    }

    remember(cache, key) {
      cache.store.delete(key);
      cache.store.set(key, this.time + PARTS.cache.ttl);
      if (cache.store.size > PARTS.cache.entries * this.boost(cache)) {
        cache.store.delete(cache.store.keys().next().value);
      }
    }

    serve(req, node) {
      const pay = R.pay[req.type];
      this.cash += pay;
      this.stats.earned += pay;
      this.stats.served++;
      this.effect(node, 'served', req.type);
    }

    drop(req, node, reason, blame, culprit = node) {
      // A write held by a living queue is retried, not lost.
      const buffer = req.buffer && node.id !== req.buffer && this.node(req.buffer);
      if (buffer && buffer.downFor <= 0) return void buffer.queue.unshift(req);

      const kind = blame || node.kind;
      const id = `${kind}.${reason}.${req.type}`;
      const entry = this.stats.drops.get(id) || { kind, reason, type: req.type, count: 0 };
      entry.count++;
      this.stats.drops.set(id, entry);
      this.stats.dropped++;
      culprit.dropped = (culprit.dropped || 0) + 1;
      this.budget = Math.max(0, this.budget - (this.dropDamage || 0));
      this.effect(node, 'dropped', req.type);
    }

    effect(node, what, type) {
      if (this.fx.length < 200) this.fx.push({ col: node.col, row: node.row, what, type, at: this.time });
    }

    crash(node, overloaded = false) {
      node.overloaded = overloaded;
      node.downFor = R.rebootTime;
      node.heat = 0;
      node.credit = 0;
      node.store.clear();
      this.effect(node, 'crashed');
      for (const req of node.queue.splice(0)) this.drop(req, node, overloaded ? 'load' : 'dead');
    }

    payUpkeep(dt) {
      const bill = this.upkeep() * dt;
      this.stats.upkeep += bill;
      this.broke = this.cash < bill;
      this.cash = Math.max(0, this.cash - bill);
      if (this.broke) this.budget = Math.max(0, this.budget - R.brokeDrain * dt);
    }

    finish(phase) {
      const wave = this.wave;
      this.phase = phase;
      this.report = this.postmortem();
      this.report.name = wave.name;
      this.report.lesson = wave.lesson;
      this.report.number = this.waveIndex + 1;
      this.moving = [];
      if (phase !== 'build') return;
      this.cash += wave.bonus;
      this.report.bonus = wave.bonus;
      this.budget = Math.min(100, this.budget + R.budgetRegen);
      this.waveIndex++;
      for (const n of this.nodes) {
        // Writes still buffered carry over; everything else starts the next wave fresh.
        if (n.kind !== 'queue') n.queue = [];
        n.downFor = 0;
        n.heat = 0;
        n.load = 0;
        n.inRate = 0;
      }
    }

    postmortem() {
      const s = this.stats;
      const looked = s.cacheHits + s.cacheMisses;
      const report = {
        sent: s.sent, served: s.served, dropped: s.dropped,
        earned: s.earned, upkeep: s.upkeep,
        hitRate: looked ? s.cacheHits / looked : null,
        causes: [],
      };
      // Group by advice so read and write drops with the same cause count together.
      const groups = new Map();
      for (const d of s.drops.values()) {
        const advice = SOD.ADVICE[`${d.kind}.${d.reason}.${d.type}`] || SOD.ADVICE[`${d.kind}.${d.reason}`] || SOD.ADVICE[d.reason];
        const g = groups.get(advice) || { kind: d.kind, reason: d.reason, count: 0, advice };
        g.count += d.count;
        groups.set(advice, g);
      }
      report.causes = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 2);
      report.tightest = [...s.peaks.values()].sort((a, b) => b.load - a.load)[0] || null;
      return report;
    }
  }

  function fail(error) { return { ok: false, error }; }

  function linkError(from, to) {
    const a = PARTS[from].name;
    const b = PARTS[to].name;
    if (to === 'users') return 'Wires carry requests away from users. Drag the other way.';
    if (SOD.LINKS[to].includes(from)) return `Drag the other way: requests go from ${b} to ${a}.`;
    if (from === 'users') return `Users should never reach a ${b.toLowerCase()} directly. Put an app server in between.`;
    if (!SOD.LINKS[from].length) return `A ${a.toLowerCase()} is the end of the line. It does not send requests on.`;
    const allowed = SOD.LINKS[from].map((k) => PARTS[k].name.toLowerCase()).join(', ');
    return `${a} can only send to: ${allowed}.`;
  }

  SOD.STEP = STEP;
  SOD.restoreSim = (snap, seed = Date.now()) => {
    const sim = new Sim(seed);
    sim.nodes = [];
    for (const saved of snap.nodes) {
      const { buffered, ...rest } = saved;
      const node = Object.assign(sim.addNode(saved.kind, saved.col, saved.row), rest);
      for (let i = 0; i < buffered; i++) node.queue.push({ type: 'write', key: 0, age: 0, saved: true, buffer: node.id });
    }
    sim.users = sim.nodes.find((n) => n.kind === 'users');
    sim.wires = snap.wires.map((w) => ({ ...w }));
    for (const field of ['cash', 'budget', 'waveIndex', 'nextId']) sim[field] = snap[field];
    return sim;
  };
  // After a loss: same system, same wave, with enough help to change something.
  SOD.retrySim = (snap, seed) => {
    const sim = SOD.restoreSim(snap, seed);
    sim.cash += R.retryCash;
    sim.budget = Math.max(sim.budget, R.retryBudget);
    return sim;
  };
  SOD.createSim = (seed = Date.now()) => new Sim(seed);
})(globalThis);
