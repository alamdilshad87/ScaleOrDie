// Draws the board. Reads the simulation, never changes it.
(function (root) {
  const SOD = root.SOD;
  const INK = '#182430';
  const COLORS = { static: '#e09c00', read: '#1769e0', write: '#cf2e74' };
  const BAD = '#c0261c';
  const GO = '#17774a';
  const FONT = 'Bahnschrift, "DIN Alternate", "Segoe UI", system-ui, sans-serif';
  const SHORT = { users: 'Users', cdn: 'CDN', lb: 'Balancer', app: 'App', cache: 'Cache', queue: 'Queue', db: 'Database', replica: 'Replica' };

  // Icons are drawn in a -1..1 box.
  const ICONS = {
    users(c) { circle(c, 0, -0.4, 0.36); c.beginPath(); c.arc(0, 0.75, 0.68, Math.PI, 0); c.stroke(); },
    cdn(c) { circle(c, 0, 0, 0.8); c.beginPath(); c.ellipse(0, 0, 0.36, 0.8, 0, 0, 7); c.moveTo(-0.8, 0); c.lineTo(0.8, 0); c.stroke(); },
    lb(c) {
      c.beginPath(); c.moveTo(-0.85, 0); c.lineTo(-0.2, 0); c.moveTo(0.75, -0.6); c.lineTo(-0.2, 0); c.lineTo(0.75, 0.6);
      c.moveTo(-0.2, 0); c.lineTo(0.8, 0); c.stroke();
    },
    app(c) {
      for (const y of [-0.72, 0.08]) { c.strokeRect(-0.78, y, 1.56, 0.62); c.fillRect(-0.55, y + 0.22, 0.2, 0.2); }
    },
    cache(c) { c.beginPath(); c.moveTo(0.2, -0.9); c.lineTo(-0.55, 0.15); c.lineTo(0.02, 0.15); c.lineTo(-0.2, 0.9); c.lineTo(0.55, -0.15); c.lineTo(-0.02, -0.15); c.closePath(); c.stroke(); },
    queue(c) { for (const x of [-0.85, -0.25, 0.35]) c.strokeRect(x, -0.45, 0.45, 0.9); },
    db(c) { drum(c); },
    replica(c) { c.setLineDash([0.28, 0.2]); drum(c); c.setLineDash([]); },
  };
  function circle(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); }
  function drum(c) {
    c.beginPath(); c.ellipse(0, -0.55, 0.68, 0.28, 0, 0, 7);
    c.moveTo(-0.68, -0.55); c.lineTo(-0.68, 0.55); c.ellipse(0, 0.55, 0.68, 0.28, 0, Math.PI, 0, true); c.lineTo(0.68, -0.55);
    c.stroke();
  }

  SOD.drawIcon = function (c, kind, x, y, size, color) {
    c.save();
    c.translate(x, y);
    c.scale(size, size);
    c.lineWidth = Math.max(0.16, 1.6 / size);
    c.lineJoin = 'round';
    c.strokeStyle = c.fillStyle = color;
    ICONS[kind](c);
    c.restore();
  };

  // Same shapes as the legend: square, circle, triangle.
  function dot(c, type, x, y, r) {
    c.fillStyle = COLORS[type];
    c.beginPath();
    if (type === 'static') c.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
    else if (type === 'read') c.arc(x, y, r, 0, 7);
    else { c.moveTo(x, y - r * 1.2); c.lineTo(x + r * 1.15, y + r * 0.85); c.lineTo(x - r * 1.15, y + r * 0.85); }
    c.fill();
  }

  class View {
    constructor(canvas) {
      this.canvas = canvas;
      this.c = canvas.getContext('2d');
      this.still = root.matchMedia('(prefers-reduced-motion: reduce)');
      this.resize();
    }

    resize() {
      const box = this.canvas.getBoundingClientRect();
      this.dpr = root.devicePixelRatio || 1;
      this.canvas.width = Math.round(box.width * this.dpr);
      this.canvas.height = Math.round(box.height * this.dpr);
      this.cell = Math.min(box.width / SOD.GRID.cols, box.height / SOD.GRID.rows);
      this.x0 = (box.width - this.cell * SOD.GRID.cols) / 2;
      this.y0 = (box.height - this.cell * SOD.GRID.rows) / 2;
      this.width = box.width;
      this.height = box.height;
    }

    // Centre of a part's box. The label hangs below it.
    pos(at) { return { x: this.x0 + (at.col + 0.5) * this.cell, y: this.y0 + (at.row + 0.42) * this.cell }; }
    cellAt(x, y) { return { col: Math.floor((x - this.x0) / this.cell), row: Math.floor((y - this.y0) / this.cell) }; }

    // Metro-map routing: straight, one 45 degree stretch in the middle, straight.
    route(a, b) {
      const p = this.pos(a);
      const q = this.pos(b);
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const flat = (Math.abs(dx) - Math.abs(dy)) / 2;
      const points = [p];
      if (Math.abs(flat) > 1 && Math.abs(dx) > 1 && Math.abs(dy) > 1) {
        if (flat > 0) {
          const s = Math.sign(dx) * flat;
          points.push({ x: p.x + s, y: p.y }, { x: q.x - s, y: q.y });
        } else {
          const s = Math.sign(dy) * -flat;
          points.push({ x: p.x, y: p.y + s }, { x: q.x, y: q.y - s });
        }
      }
      points.push(q);
      return points;
    }

    along(points, t) {
      const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
      let left = t * lengths.reduce((x, y) => x + y, 0);
      for (let i = 0; i < lengths.length; i++) {
        if (left <= lengths[i] || i === lengths.length - 1) {
          const k = lengths[i] ? Math.min(1, left / lengths[i]) : 0;
          const a = points[i];
          const b = points[i + 1];
          return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, angle: Math.atan2(b.y - a.y, b.x - a.x) };
        }
        left -= lengths[i];
      }
    }

    wireAt(sim, x, y) {
      let best = null;
      let bestDistance = Math.max(9, this.cell * 0.14);
      for (const w of sim.wires) {
        const points = this.route(sim.node(w.from), sim.node(w.to));
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1];
          const dx = points[i].x - a.x;
          const dy = points[i].y - a.y;
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
          const d = Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
          if (d < bestDistance) { best = w; bestDistance = d; }
        }
      }
      return best;
    }

    // guide: the coach's current target, or {} when there is nothing to point at.
    draw(sim, ui, guide) {
      const { c, cell } = this;
      this.pulse = this.still.matches ? 0.5 : 0.5 + 0.5 * Math.sin(performance.now() / 260);
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, this.width, this.height);
      this.drawZones();
      for (const w of sim.wires) this.drawWire(sim, w, ui);
      if (guide.wire && !ui.drag) this.drawSuggestedWire(guide.wire);
      if (ui.drag && ui.drag.moved) this.drawDrag(sim, ui);
      const r = Math.max(2.8, cell * 0.07);
      const routes = new Map();
      for (const m of sim.moving) {
        const target = sim.node(m.to);
        if (!target) continue;
        const key = `${m.from.col},${m.from.row},${m.to}`;
        if (!routes.has(key)) routes.set(key, this.route(m.from, target));
        const p = this.along(routes.get(key), m.t);
        dot(c, m.req.type, p.x, p.y, r);
      }
      if (guide.place && !sim.at(guide.place.col, guide.place.row)) this.drawSpot(guide.place);
      for (const n of sim.nodes) this.drawNode(sim, n, ui, guide);
      if (ui.placing && ui.hover) this.drawGhost(sim, ui);
      for (const f of sim.fx) this.drawEffect(sim, f);
    }

    // Bands suggest where each kind of part usually lives. They are not rules.
    drawZones() {
      const { c, cell } = this;
      const zones = [[1, 4, 'Front door'], [4, 7, 'Servers'], [7, 14, 'Data']];
      c.textAlign = 'left';
      c.textBaseline = 'alphabetic';
      c.font = `${Math.max(10, Math.round(cell * 0.21))}px ${FONT}`;
      zones.forEach(([from, to, name], i) => {
        const x = this.x0 + from * cell;
        const right = i === 2 ? this.width : this.x0 + to * cell;
        if (i !== 1) {
          c.fillStyle = '#e0e7ed';
          c.fillRect(x, 0, right - x, this.height);
        }
        c.fillStyle = '#566675';
        c.fillText(name, x + cell * 0.14, this.height - cell * 0.13);
      });
      c.fillStyle = '#b3c0cb';
      for (let col = 0; col < SOD.GRID.cols; col++) {
        for (let row = 0; row < SOD.GRID.rows; row++) {
          const p = this.pos({ col, row });
          c.beginPath(); c.arc(p.x, p.y, 1.5, 0, 7); c.fill();
        }
      }
    }

    trace(points) {
      const { c } = this;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      points.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.stroke();
    }

    arrow(points, color) {
      const { c, cell } = this;
      const p = this.along(points, 0.55);
      const s = cell * 0.075;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.angle);
      c.strokeStyle = color;
      c.lineWidth = Math.max(1.5, cell * 0.035);
      c.beginPath(); c.moveTo(-s, -s); c.lineTo(s * 0.4, 0); c.lineTo(-s, s); c.stroke();
      c.restore();
    }

    drawWire(sim, w, ui) {
      const { c, cell } = this;
      const points = this.route(sim.node(w.from), sim.node(w.to));
      const picked = ui.wire === w;
      const touches = ui.selected && (w.from === ui.selected.id || w.to === ui.selected.id);
      c.lineWidth = Math.max(5, cell * 0.13);
      c.strokeStyle = picked ? INK : touches ? '#8ea2b2' : '#b4c2ce';
      this.trace(points);
      this.arrow(points, picked || touches ? '#fff' : '#5e7080');
    }

    drawSuggestedWire([from, to]) {
      const { c, cell } = this;
      const points = this.route(from, to);
      c.save();
      c.strokeStyle = GO;
      c.lineWidth = Math.max(4, cell * 0.08);
      c.setLineDash([cell * 0.02, cell * 0.2]);
      c.lineDashOffset = this.still.matches ? 0 : -performance.now() / 28;
      this.trace(points);
      c.restore();
      this.arrow(points, GO);
    }

    drawSpot(spot) {
      const { c, cell } = this;
      const p = this.pos(spot);
      const half = cell * (0.33 + 0.025 * this.pulse);
      c.fillStyle = 'rgba(23, 119, 74, 0.13)';
      c.strokeStyle = GO;
      c.lineWidth = 3;
      c.setLineDash([7, 6]);
      roundRect(c, p.x - half, p.y - half, half * 2, half * 2, cell * 0.11);
      c.fill();
      c.stroke();
      c.setLineDash([]);
      SOD.drawIcon(c, spot.kind, p.x, p.y, cell * 0.19, GO);
      this.label(SHORT[spot.kind], p, GO);
    }

    drawDrag(sim, ui) {
      const { c, cell } = this;
      const a = this.pos(ui.drag.from);
      const over = ui.hover && sim.at(ui.hover.col, ui.hover.row);
      const allowed = over && sim.canConnect(ui.drag.from, over).ok;
      c.strokeStyle = over && over !== ui.drag.from && !allowed ? BAD : INK;
      c.lineWidth = Math.max(4, cell * 0.09);
      this.trace([a, ui.drag]);
    }

    label(text, p, color) {
      const { c, cell } = this;
      c.font = `${Math.max(10, Math.round(cell * 0.2))}px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const y = p.y + cell * 0.46;
      const w = c.measureText(text).width + 6;
      c.fillStyle = 'rgba(234, 239, 243, 0.9)';
      c.fillRect(p.x - w / 2, y - cell * 0.1, w, cell * 0.2);
      c.fillStyle = color;
      c.fillText(text, p.x, y);
    }

    drawNode(sim, n, ui, guide) {
      const { c, cell } = this;
      const p = this.pos(n);
      const half = cell * 0.33;
      const down = n.downFor > 0;
      const isUsers = n.kind === 'users';
      const dragging = ui.drag && ui.drag.moved;
      const target = dragging && sim.canConnect(ui.drag.from, n).ok;
      const hinted = !dragging && (guide.node === n || (guide.wire && guide.wire.includes(n)));
      c.globalAlpha = dragging && !target && n !== ui.drag.from ? 0.4 : 1;

      if (ui.selected === n || target || hinted) {
        const gap = cell * (hinted ? 0.07 + 0.03 * this.pulse : 0.08);
        c.strokeStyle = hinted || target ? GO : COLORS.read;
        c.lineWidth = 3;
        roundRect(c, p.x - half - gap, p.y - half - gap, (half + gap) * 2, (half + gap) * 2, isUsers ? half + gap : cell * 0.17);
        c.stroke();
      }
      const stressed = down || n.heat > 0.5;
      c.fillStyle = down ? '#f8d9d6' : '#fff';
      c.strokeStyle = stressed ? BAD : INK;
      c.lineWidth = Math.max(2.5, cell * 0.05);
      roundRect(c, p.x - half, p.y - half, half * 2, half * 2, isUsers ? half : cell * 0.11);
      c.fill();
      c.stroke();

      SOD.drawIcon(c, n.kind, p.x, p.y - (isUsers ? 0 : cell * 0.055), cell * 0.185, stressed ? BAD : INK);
      if (!isUsers) {
        const w = half * 1.5;
        const h = Math.max(3, cell * 0.065);
        const top = p.y + half - h - cell * 0.065;
        c.fillStyle = '#d5dee5';
        c.fillRect(p.x - w / 2, top, w, h);
        c.fillStyle = n.load > 0.9 ? BAD : n.load > 0.7 ? '#d98a00' : GO;
        c.fillRect(p.x - w / 2, top, w * n.load, h);
        for (let i = 1; i < n.level; i++) {
          c.fillStyle = INK;
          c.beginPath(); c.arc(p.x + half - cell * 0.1 * (i - 0.1), p.y - half + cell * 0.1, cell * 0.034, 0, 7); c.fill();
        }
      }
      this.label(down ? `Down ${Math.ceil(n.downFor)}s` : SHORT[n.kind], p, down ? BAD : INK);
      // Between waves, show where last wave's requests were lost.
      if (sim.phase === 'build' && n.dropped) this.badge(`${n.dropped} lost`, p.x, p.y - half - cell * 0.08);
      c.globalAlpha = 1;
    }

    badge(text, x, y) {
      const { c, cell } = this;
      c.font = `700 ${Math.max(10, Math.round(cell * 0.18))}px ${FONT}`;
      const w = c.measureText(text).width + 14;
      const h = Math.max(15, cell * 0.27);
      c.fillStyle = BAD;
      roundRect(c, x - w / 2, y - h / 2, w, h, h / 2);
      c.fill();
      c.fillStyle = '#fff';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, x, y + 1);
    }

    drawGhost(sim, ui) {
      const { c, cell } = this;
      const { col, row } = ui.hover;
      if (col < 0 || row < 0 || col >= SOD.GRID.cols || row >= SOD.GRID.rows) return;
      const p = this.pos(ui.hover);
      const taken = sim.at(col, row);
      const bad = taken || sim.cash < SOD.PARTS[ui.placing].cost;
      const half = cell * 0.33;
      c.globalAlpha = 0.75;
      c.strokeStyle = bad ? BAD : INK;
      c.lineWidth = 3;
      roundRect(c, p.x - half, p.y - half, half * 2, half * 2, cell * 0.11);
      if (!taken) { c.fillStyle = '#fff'; c.fill(); }
      c.stroke();
      if (!taken) SOD.drawIcon(c, ui.placing, p.x, p.y, cell * 0.185, bad ? BAD : INK);
      c.globalAlpha = 1;
    }

    drawEffect(sim, f) {
      const { c, cell } = this;
      const age = (sim.time - f.at) / SOD.FX_LIFE;
      if (age < 0 || age > 1) return;
      const p = this.pos(f);
      c.globalAlpha = 1 - age;
      if (f.what === 'dropped') {
        const spread = ((f.at * 977) % 1) - 0.5;
        const x = p.x + spread * cell * 0.7;
        const y = p.y - cell * (0.38 + age * 0.4);
        const s = cell * 0.075;
        c.strokeStyle = BAD;
        c.lineWidth = 3;
        c.beginPath(); c.moveTo(x - s, y - s); c.lineTo(x + s, y + s); c.moveTo(x + s, y - s); c.lineTo(x - s, y + s); c.stroke();
      } else if (f.what === 'served') {
        c.strokeStyle = COLORS[f.type];
        c.globalAlpha *= 0.35;
        c.lineWidth = 2;
        const g = cell * (0.35 + age * 0.1);
        roundRect(c, p.x - g, p.y - g, g * 2, g * 2, cell * 0.14);
        c.stroke();
      } else {
        c.strokeStyle = BAD;
        c.lineWidth = Math.max(0.1, 5 * (1 - age));
        circle(c, p.x, p.y, cell * (0.3 + age * 0.8));
      }
      c.globalAlpha = 1;
    }
  }

  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }

  SOD.FX_LIFE = 0.5;
  SOD.View = View;
})(globalThis);
