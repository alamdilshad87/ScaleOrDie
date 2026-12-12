// Panels and dialogs. Builds HTML from the game state and reports clicks through `actions`.
(function (root) {
  const SOD = root.SOD;
  const $ = (id) => document.getElementById(id);
  const count = (n) => n.toLocaleString('en-US');
  const money = (n) => `$${count(Math.floor(n))}`;
  const part = (kind) => SOD.PARTS[kind];
  const TYPES = {
    static: { name: 'Static files', example: 'Loading an image or script', shape: '<rect width="10" height="10"/>' },
    read: { name: 'Reads', example: 'Opening a post or a profile', shape: '<circle cx="5" cy="5" r="5"/>' },
    write: { name: 'Writes', example: 'Placing an order or posting a comment', shape: '<path d="M5 0l5 10H0z"/>' },
  };
  const shape = (type) => `<svg class="${type}" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">${TYPES[type].shape}</svg>`;
  const icon = (kind) => `<canvas data-icon="${kind}" width="108" height="108" aria-hidden="true"></canvas>`;
  const guideTitle = (id) => (SOD.GUIDE.parts[id] ? part(id).name : SOD.GUIDE.ideas[id].title);
  const topic = (id) => (id === 'cdn' ? 'CDNs' : guideTitle(id).toLowerCase() + (SOD.GUIDE.parts[id] ? 's' : ''));
  const learn = (id, text = `Learn about ${topic(id)}`) => `<button type="button" class="link" data-guide="${id}">${text}</button>`;

  function paintIcons(el, color = '#182430') {
    for (const canvas of el.querySelectorAll('canvas[data-icon]')) {
      const c = canvas.getContext('2d');
      c.clearRect(0, 0, 108, 108);
      SOD.drawIcon(c, canvas.dataset.icon, 54, 54, 36, color);
    }
  }

  // Replace a panel only when its content changes, so buttons stay clickable and keep focus.
  function render(el, html) {
    if (el.lastHtml === html) return;
    const focused = el.contains(document.activeElement) ? document.activeElement.dataset.do : null;
    el.lastHtml = html;
    el.innerHTML = html;
    paintIcons(el);
    if (focused) el.querySelector(`[data-do="${focused}"]`)?.focus();
  }
  const setText = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };

  function chain(kinds, self) {
    return `<div class="chain">${kinds.map((k) => `<div class="${k === self ? 'self' : ''}">${icon(k)}${part(k).name}</div>`).join('<i></i>')}</div>`;
  }

  class UI {
    constructor(actions) {
      this.actions = actions;
      this.dialog = $('dialog');
      this.guide = $('guide');
      $('palette').innerHTML = SOD.PALETTE.map((kind) => (
        `<button type="button" data-kind="${kind}">${icon(kind)}<span class="price">$${part(kind).cost}</span><b>${part(kind).name}</b><small>${part(kind).role}</small></button>`)).join('');
      document.addEventListener('click', (e) => {
        const button = e.target.closest('button');
        if (!button) return;
        if (button.dataset.guide) this.openGuide(button.dataset.guide);
        else if (button.dataset.kind) actions.pick(button.dataset.kind);
        else if (button.dataset.do) actions[button.dataset.do]();
        // A mouse click should not leave focus behind, or Space would press the button again.
        if (e.detail > 0 && !button.closest('dialog')) button.blur();
      });
      // Clicking the backdrop closes the guide.
      this.guide.addEventListener('click', (e) => { if (e.target === this.guide) this.guide.close(); });
    }

    get open() { return this.dialog.open || this.guide.open; }

    update(game) {
      this.header(game);
      this.palette(game);
      this.panel(game);
      this.strip(game);
    }

    header({ sim, paused, speed, canUndo }) {
      render($('track'), SOD.WAVES.map((w, i) => {
        const state = i < sim.waveIndex || sim.phase === 'won' ? 'done' : i === sim.waveIndex ? 'now' : '';
        return `<li class="${state}" title="${i + 1}. ${w.name}"${state === 'now' ? ' aria-current="step"' : ''}><span>${i + 1}</span></li>`;
      }).join(''));
      setText($('cash'), money(sim.cash));
      $('cash').className = sim.broke && sim.phase === 'wave' ? 'low' : '';
      setText($('upkeep'), `Cash, −$${sim.upkeep().toFixed(1)}/s`);
      setText($('budget'), `${Math.ceil(sim.budget)}%`);
      $('budget').className = $('budget-bar').className = sim.budget < 35 ? 'low' : '';
      $('budget-bar').style.width = `${sim.budget}%`;
      $('undo').disabled = !canUndo;
      setText($('speed'), `${speed}×`);
      setText($('go'), sim.phase === 'build' ? `Start wave ${sim.waveIndex + 1}` : paused ? 'Resume' : 'Pause');
      $('go').className = sim.phase === 'build' || paused ? 'primary' : '';
    }

    palette({ sim, ui, coach }) {
      const next = coach && coach.next && coach.next.have && !ui.placing ? coach.next.have[0] : null;
      for (const button of $('palette').children) {
        const { kind } = button.dataset;
        const on = ui.placing === kind;
        const poor = sim.cash < part(kind).cost;
        const state = `${on} ${poor} ${next === kind}`;
        if (button.dataset.state === state) continue;
        button.dataset.state = state;
        button.setAttribute('aria-pressed', on);
        button.disabled = poor && !on;
        button.classList.toggle('next', next === kind);
        paintIcons(button, on ? '#fff' : poor ? '#83919d' : '#182430');
      }
    }

    // ---- Side panel: a selected part or wire, otherwise the wave.

    panel(game) {
      const { sim, ui } = game;
      const el = $('panel');
      if (ui.placing) render(el, this.placingHtml(ui.placing));
      else if (ui.wire) render(el, this.wireHtml(sim, ui.wire));
      else if (ui.selected) {
        render(el, this.partHtml(sim, ui.selected));
        this.partLive(el, sim, ui.selected);
      } else {
        render(el, this.waveHtml(game));
        this.waveLive(el, sim);
      }
    }

    waveHtml({ sim, coach, coachOn, paused }) {
      const wave = sim.wave;
      const plan = SOD.COACH[sim.waveIndex];
      const running = sim.phase === 'wave';
      let steps = '';
      if (!running) {
        const list = coach
          ? `<ol class="steps">${coach.steps.map(({ step, done }) => {
            const now = step === coach.next;
            return `<li class="${done ? 'done' : now ? 'now' : ''}"><div>${step.text}${now ? `<small>${step.why}</small>` : ''}</div></li>`;
          }).join('')}</ol>` : '';
        const faults = !coach || !coach.next ? SOD.problems(sim).slice(0, 2).map((p) => `<p class="warn">${p.text}</p>`).join('') : '';
        const ready = coach && !coach.next && !faults ? `<p>You are ready. Press Start wave ${sim.waveIndex + 1}.</p>` : '';
        steps = `<div><h3>${coachOn ? 'What to do' : 'Build your way'}</h3>${list}</div>${faults}${ready}
          <button type="button" class="link" data-do="toggleCoach">${coachOn ? 'Hide steps, I want to work it out' : 'Show me the steps'}</button>`;
      }
      const peak = Math.max(...wave.rate.map((p) => p[1]));
      const length = SOD.waveDuration(wave);
      const line = wave.rate.map(([t, r]) => `${(t / length) * 300},${66 - (r / peak) * 60}`).join(' ');
      const events = (wave.events || []).map((e) => `<path d="M${(e.at / length) * 300} 0v66" stroke="#c0261c" stroke-width="2" stroke-dasharray="4 3"/>`).join('');
      return `
        <div><p class="soft">Wave ${sim.waveIndex + 1}: ${wave.name}</p><h2>${plan.idea}</h2></div>
        <p>${running ? wave.brief : plan.teach}</p>
        ${learn(plan.guide)}
        ${running ? `<dl><dt>Served</dt><dd data-live="served"></dd><dt>Dropped</dt><dd data-live="dropped"></dd><dt>Traffic now</dt><dd data-live="traffic"></dd></dl>${paused ? '<p>Paused. You can keep building.</p>' : ''}` : steps}
        <div>
          <h3>Traffic this wave</h3>
          <figure class="chart">
            <svg viewBox="0 0 300 68" preserveAspectRatio="none" role="img" aria-label="Traffic over ${length} seconds, peaking at ${peak} requests a second">
              <polygon points="0,66 ${line} 300,66" fill="#d5dfe7"/><polyline points="${line}" fill="none" stroke="#182430" stroke-width="2" vector-effect="non-scaling-stroke"/>${events}
              <path data-live="playhead" d="M0 0v66" stroke="#17774a" stroke-width="3" visibility="hidden"/>
            </svg>
            <figcaption><span>Peak ${peak}/s</span>${events ? '<span class="low">Something breaks</span>' : ''}<span>${length}s</span></figcaption>
          </figure>
          <div class="mix" aria-hidden="true">${Object.keys(TYPES).map((t) => `<i style="width:${wave.mix[t] * 100}%;background:var(--${t})"></i>`).join('')}</div>
          <div class="key">${Object.keys(TYPES).map((t) => `<div title="${TYPES[t].example}">${shape(t)}<span>${TYPES[t].name}</span><b>${Math.round(wave.mix[t] * 100)}%</b></div>`).join('')}</div>
        </div>`;
    }

    waveLive(el, sim) {
      if (sim.phase !== 'wave') return;
      const live = (name) => el.querySelector(`[data-live=${name}]`);
      setText(live('served'), count(sim.stats.served));
      setText(live('dropped'), count(sim.stats.dropped));
      live('dropped').className = sim.stats.dropped ? 'low' : '';
      setText(live('traffic'), `${Math.round(SOD.rateAt(sim.wave, sim.waveTime))}/s`);
      const x = Math.min(1, sim.waveTime / SOD.waveDuration(sim.wave)) * 300;
      live('playhead').setAttribute('d', `M${x.toFixed(1)} 0v66`);
      live('playhead').setAttribute('visibility', 'visible');
    }

    placingHtml(kind) {
      const p = part(kind);
      const g = SOD.GUIDE.parts[kind];
      return `
        <div class="title-row">${icon(kind)}<h2>${p.name}</h2></div>
        <p>${g.plain}</p>
        <div><h3>Think of it as</h3><p>${g.like}</p></div>
        <div><h3>Use it when</h3><p>${g.when}</p></div>
        <dl><dt>Handles</dt><dd>${p.capacity}/s</dd><dt>Upkeep during waves</dt><dd>$${p.upkeep}/s</dd></dl>
        <p class="soft">Click an empty spot to place it. Hold Shift to place several.</p>
        <button type="button" data-do="cancel">Cancel</button>`;
    }

    wireHtml(sim, wire) {
      const name = (id) => part(sim.node(id).kind).name;
      return `
        <h2>${name(wire.from)} to ${name(wire.to)}</h2>
        <p>Requests travel along this wire in the direction of the arrow.</p>
        <div class="actions"><button type="button" data-do="remove">Remove wire</button><button type="button" data-do="cancel">Back to the wave</button></div>`;
    }

    partHtml(sim, n) {
      if (n.kind === 'users') {
        return `
          <div class="title-row">${icon('users')}<h2>Users</h2></div>
          <p>All traffic starts here. Users spread evenly over the parts they are wired to, and cannot tell if one is down.</p>
          <div class="kinds">${Object.keys(TYPES).map((t) => `<div>${shape(t)}<span><b>${TYPES[t].name}</b>: ${TYPES[t].example.toLowerCase()}</span></div>`).join('')}</div>
          ${learn('requests')}
          <button type="button" data-do="cancel">Back to the wave</button>`;
      }
      const p = part(n.kind);
      const { maxLevel, restartCost } = SOD.RULES;
      const top = n.level >= maxLevel;
      const cost = sim.upgradeCost(n);
      const sibling = this.actions.sibling(n);
      const off = (yes) => (yes ? 'disabled' : '');
      return `
        <div class="title-row">${icon(n.kind)}<h2>${p.name}</h2></div>
        <p>${SOD.GUIDE.parts[n.kind].plain}</p>
        <p class="now-state" data-live="state"></p>
        <dl><dt>Handles</dt><dd>${Math.round(sim.capacity(n))}/s</dd>
        <dt>Waiting in line</dt><dd><span data-live="waiting"></span> of ${Math.round(sim.queueLimit(n))}</dd>
        <dt>Upkeep during waves</dt><dd>$${(p.upkeep * n.level).toFixed(1)}/s</dd>
        <dt>Level</dt><dd>${n.level} of ${maxLevel}</dd></dl>
        <div class="actions">
          ${n.downFor > 0 ? `<button type="button" class="primary" data-do="restart" ${off(sim.cash < restartCost)}>Restart now, $${restartCost}</button>` : ''}
          ${sibling ? `<button type="button" class="primary" data-do="copyWires">Copy wires from the other ${p.name.toLowerCase()}</button>` : ''}
          <button type="button" data-do="upgrade" ${off(top || sim.cash < cost)}>${top ? 'Fully upgraded' : `Upgrade to ${Math.round(sim.capacity(n) * SOD.RULES.levelBoost)}/s, $${cost}`}</button>
          <button type="button" data-do="remove">Sell for $${sim.refund(n)}</button>
          <button type="button" data-do="cancel">Back to the wave</button>
        </div>
        ${learn(n.kind, 'Read more in the guide')}`;
    }

    partLive(el, sim, n) {
      const state = el.querySelector('[data-live=state]');
      if (!state) return;
      setText(state, SOD.explain(sim, n));
      state.classList.toggle('bad', n.downFor > 0 || n.dropped > 0 && sim.phase === 'build' || n.load > 0.9);
      setText(el.querySelector('[data-live=waiting]'), String(n.queue.length));
    }

    // ---- The line under the board: errors, then what to do, then what is happening.

    strip({ sim, ui, coach, message, paused }) {
      let text;
      let bad = false;
      if (message) { text = message; bad = true; } else if (ui.placing) {
        text = coach && coach.target.place && coach.target.place.kind === ui.placing ? 'Click the dashed green spot, or any empty spot.' : 'Click an empty spot to place it. Press Escape to cancel.';
      } else if (sim.phase === 'wave') {
        const now = performance.now();
        const said = SOD.narrate(sim);
        // Hold each line long enough to read, unless something goes wrong.
        if (!this.said || said.key === this.said.key || now - this.saidAt > 3000 || (said.bad && !this.said.bad)) {
          if (!this.said || said.key !== this.said.key) this.saidAt = now;
          this.said = said;
        }
        text = paused ? 'Paused. Look around, read the guide, or keep building.' : this.said.text;
        bad = !paused && Boolean(this.said.bad);
      } else if (sim.over) text = sim.phase === 'won' ? 'You survived all 10 waves.' : 'The site is down.';
      else {
        this.said = null;
        const cost = coach && coach.next && this.stepCost(sim, coach);
        if (cost > sim.cash) text = `Next: ${coach.next.text}. You need $${Math.ceil(cost - sim.cash)} more, so start the wave when you are ready.`;
        else text = coach && coach.next ? `Next: ${coach.next.text}.` : `Press Space to start wave ${sim.waveIndex + 1}.`;
      }
      setText($('strip'), text);
      $('strip').className = bad ? 'bad' : '';
      let alert = '';
      if (sim.phase === 'wave') {
        if (sim.alert && sim.time - sim.alert.at < 4) alert = sim.alert.text;
        else if (sim.broke) alert = 'Out of cash. Unpaid upkeep is draining your uptime budget';
      }
      setText($('alert'), alert);
    }

    stepCost(sim, { next, target }) {
      if (next.have) return part(next.have[0]).cost;
      return target.node ? sim.upgradeCost(target.node) : 0;
    }

    // ---- Dialogs

    show(html, onEscape) {
      this.dialog.innerHTML = html;
      paintIcons(this.dialog);
      this.dialog.oncancel = (e) => { e.preventDefault(); onEscape(); };
      if (!this.dialog.open) this.dialog.showModal();
      this.dialog.scrollTop = 0;
      this.dialog.querySelector('.primary').focus();
    }
    close() { this.dialog.close(); }

    showIntro() {
      this.show(`
        <h2>Keep a website alive</h2>
        <p>Every website is a team of computers passing requests along. You build the team, then the crowds arrive. No experience needed.</p>
        ${chain(['users', 'app', 'db'])}
        <p>Watch for three kinds of request:</p>
        <div class="kinds">${Object.keys(TYPES).map((t) => `<div>${shape(t)}<span><b>${TYPES[t].name}</b>: ${TYPES[t].example.toLowerCase()}</span></div>`).join('')}</div>
        <p>Answered requests earn cash for more parts. Dropped ones drain your uptime budget, and at zero the site is gone. Survive 10 waves to win.</p>
        <div class="buttons">
          <button type="button" class="primary" data-do="beginCoached">Teach me as I play</button>
          <button type="button" data-do="beginAlone">I know this, let me build</button>
        </div>`, this.actions.beginCoached);
    }

    showWelcomeBack(sim) {
      this.show(`
        <h2>Welcome back</h2>
        <p>Your system is saved at wave ${sim.waveIndex + 1}, ${sim.wave.name}, with ${money(sim.cash)} in the bank.</p>
        <div class="buttons">
          <button type="button" class="primary" data-do="close">Continue</button>
          <button type="button" data-do="startOver">Start over</button>
        </div>`, this.actions.close);
    }

    showReport(sim, answered) {
      const r = sim.report;
      const lost = sim.phase === 'lost';
      const won = sim.phase === 'won';
      const title = lost ? `The site went down on wave ${r.number}` : won ? 'You kept it alive' : r.dropped ? 'You made it through' : 'Not a single request dropped';
      const share = r.sent ? (r.served / r.sent) * 100 : 0;
      const net = r.earned - r.upkeep;
      const rows = [
        ['Requests answered', `${count(r.served)} of ${count(r.sent)} (${r.dropped ? Math.min(99.9, share).toFixed(1) : 100}%)`],
        ['Earned after upkeep', `${net < 0 ? '−' : ''}${money(Math.abs(net))}`],
      ];
      if (r.bonus) rows.push(['Wave bonus', money(r.bonus)]);
      if (r.hitRate !== null) rows.push(['Reads answered by the cache', `${Math.round(r.hitRate * 100)}%`]);
      const known = (kind) => SOD.GUIDE.parts[kind];
      const causes = r.causes.map((c) => `
        <div class="cause"><h3>${count(c.count)} requests lost</h3><p>${c.advice}</p>${known(c.kind) ? learn(c.kind) : ''}</div>`).join('');
      const tight = !r.causes.length && r.tightest && r.tightest.load > 0.5
        ? `<p>Your busiest part was ${r.tightest.kind === 'app' ? 'an' : 'a'} ${part(r.tightest.kind).name.replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase())}, at ${Math.round(r.tightest.load * 100)}% load. Keep an eye on it.</p>` : '';
      const quiz = lost || won || answered ? '' : '<div class="quiz" id="quiz"></div>';
      const buttons = lost
        ? `<button type="button" class="primary" data-do="retry">Try wave ${r.number} again</button><button type="button" data-do="startOver">Start over</button>`
        : won ? '<button type="button" class="primary" data-do="startOver">Play again</button>'
          : `<button type="button" class="primary" data-do="close">Plan wave ${sim.waveIndex + 1}</button>`;
      this.show(`
        <h2>${title}</h2>
        ${won ? '<p>Your system took a huge crowd, a dead server, an empty cache and a database outage. Those are the same ideas real teams use.</p>' : ''}
        <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
        ${causes}${tight}
        <div class="idea"><h3>What this wave taught</h3><p>${r.lesson}</p></div>
        ${lost ? `<p>Trying again puts your system back as it was before the wave, with $${SOD.RULES.retryCash} extra and at least ${SOD.RULES.retryBudget}% uptime budget.</p>` : ''}
        ${quiz}
        <div class="buttons">${buttons}</div>`, lost ? this.actions.retry : won ? this.actions.startOver : this.actions.close);
      if (quiz) this.quiz(r.number - 1);
    }

    quiz(index) {
      const { q, options, answer, why } = SOD.QUIZ[index];
      const el = $('quiz');
      el.innerHTML = `<h3>${q}</h3><p class="soft">Optional. A right answer earns $${SOD.RULES.quizReward}.</p>
        <div class="options">${options.map((o) => `<button type="button">${o}</button>`).join('')}</div><p role="status"></p>`;
      const buttons = [...el.querySelectorAll('button')];
      buttons.forEach((button, i) => button.addEventListener('click', () => {
        const right = i === answer;
        for (const b of buttons) b.disabled = true;
        buttons[answer].classList.add('right');
        if (!right) button.classList.add('wrong');
        el.querySelector('[role=status]').textContent = `${right ? `Right, and you earned $${SOD.RULES.quizReward}.` : 'Not quite.'} ${why}`;
        this.actions.answered(index, right);
      }));
    }

    openGuide(id = 'requests') {
      const { parts, ideas } = SOD.GUIDE;
      const item = (key) => `<li><button type="button" data-guide="${key}" aria-current="${key === id}">${guideTitle(key)}</button></li>`;
      let body;
      if (parts[id]) {
        const g = parts[id];
        const section = (title, text) => `<h3>${title}</h3><p>${text}</p>`;
        body = `<p>${g.plain}</p>${chain(g.chain, id)}${section('Think of it as', g.like)}${section('Use it when', g.when)}${section('Where it struggles', g.breaks)}${section('In the real world', g.real)}`;
      } else body = ideas[id].body.map((p) => `<p>${p}</p>`).join('');
      const scroll = this.guide.querySelector('nav')?.scrollTop || 0;
      this.guide.innerHTML = `
        <nav aria-label="Guide pages"><h3>Parts</h3><ul>${SOD.PALETTE.map(item).join('')}</ul><h3>Ideas</h3><ul>${Object.keys(ideas).map(item).join('')}</ul></nav>
        <article><div class="close-row"><h2>${guideTitle(id)}</h2><button type="button" data-do="closeGuide">Close</button></div>${body}</article>`;
      paintIcons(this.guide);
      if (!this.guide.open) this.guide.showModal();
      this.guide.querySelector('nav').scrollTop = scroll;
      this.guide.querySelector('[aria-current=true]').focus({ preventScroll: this.guide.offsetWidth > 700 });
    }
  }

  SOD.UI = UI;
})(globalThis);
