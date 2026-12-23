// Kamera, Minikarte und Beschriftungen sowie eine einfache 2D-Darstellung.
// Die eigentliche Grafik zeichnet render3d.js, die 2D-Fassung ist der Ersatz
// für Geräte ohne WebGL2.
globalThis.TD = globalThis.TD || {};

(() => {
  const TW = 64;                 // Feldbreite bei Zoom 1
  let TH = 32;                   // Feldhöhe, hängt von der Kameraneigung ab
  const PATH_DROP = 7;           // der Weg liegt etwas tiefer
  const { HOLE, BUILD, PATH, KING } = TD.CELL;
  const CONE_COLORS = [['#ff6b5e', '#a8231f'], ['#ffc93c', '#a86a00'], ['#4cc2ff', '#0f5f96'], ['#b58bff', '#5a35a6']];
  const GREEN = ['#5fd08a', '#17693b'];
  const BURST = { cone: '#ffc93c', go: '#dfe6f2', die: '#ff5468', stack: '#5fd08a', disc: '#5fd08a', domino: '#a99fc9', tower: '#e0a45c', blackKnight: '#b45cff', blackRook: '#b45cff', blackQueen: '#d05cff' };
  const EBONY = ['#5a4a6a', '#120c18'], DARK = { blackKnight: 'knight', blackRook: 'rook', blackQueen: 'queen' };
  const HEIGHT = { cone: 34, go: 16, die: 34, stack: 25, disc: 17, domino: 40, tower: 52, blackKnight: 54, blackRook: 54, blackQueen: 58 }; // für Lebensbalken und Pfeil
  const IVORY = ['#fffaf0', '#b79f7c'];

  const iso = (x, y) => ({ x: (x - y) * TW / 2, y: (x + y) * TH / 2 });
  TD.iso = iso;
  // Neigung: 32 = flach (Querformat), größer = steiler von oben (Hochformat).
  // unit = Bildpunkte je Höheneinheit, view = Richtung zur Kamera
  TD.tilt = { set(h) { TH = h; const s = h / TW, c = Math.sqrt(1 - s * s); Object.assign(TD.tilt, { h, unit: 45.2548 * c, sin: s, cos: c, view: [c * Math.SQRT1_2, s, c * Math.SQRT1_2] }); } };
  TD.tilt.set(32);

  // ---- Figuren aus einfachen Drehkörpern ----
  // profile: Liste [Höhe, Radius] von unten nach oben
  function lathe(g, profile, [light, dark]) {
    const max = Math.max(...profile.map((p) => p[1]));
    const shade = g.createLinearGradient(-max, 0, max, 0);
    shade.addColorStop(0, light); shade.addColorStop(0.45, light); shade.addColorStop(1, dark);
    g.beginPath();
    g.moveTo(-profile[0][1], -profile[0][0]);
    for (const [h, r] of profile) g.lineTo(-r, -h);
    const [topH, topR] = profile[profile.length - 1];
    g.ellipse(0, -topH, topR, topR * 0.45, 0, Math.PI, 0);
    for (const [h, r] of [...profile].reverse()) g.lineTo(r, -h);
    g.ellipse(0, -profile[0][0], profile[0][1], profile[0][1] * 0.45, 0, 0, Math.PI);
    g.closePath();
    g.fillStyle = shade; g.fill();
    g.strokeStyle = 'rgba(40,20,10,.55)'; g.lineWidth = 1; g.stroke();
  }
  function ball(g, h, r, [light, dark]) {
    const shade = g.createRadialGradient(-r * 0.35, -h - r * 0.4, r * 0.1, 0, -h, r);
    shade.addColorStop(0, '#fff'); shade.addColorStop(0.3, light); shade.addColorStop(1, dark);
    g.beginPath(); g.arc(0, -h, r, 0, 7);
    g.fillStyle = shade; g.fill();
    g.strokeStyle = 'rgba(40,20,10,.55)'; g.lineWidth = 1; g.stroke();
  }
  const FOOT = [[0, 14], [4, 14], [6, 11], [9, 9]];

  const DRAW = {
    pawn(g, c) {
      lathe(g, [[0, 12], [4, 12], [6, 9], [12, 5.5], [21, 4], [22, 7.5], [24, 7.5], [25, 4]], c);
      ball(g, 31, 7.5, c);
    },
    rook(g, c) {
      lathe(g, [...FOOT, [14, 8], [30, 7.5], [33, 11.5], [38, 11.5]], c);
      g.fillStyle = c[0]; g.strokeStyle = 'rgba(40,20,10,.55)';
      for (const x of [-11.5, -3, 5.5]) { g.beginPath(); g.rect(x, -46, 6, 8.5); g.fill(); g.stroke(); }
    },
    knight(g, c) {
      lathe(g, [...FOOT, [12, 9]], c);
      const shade = g.createLinearGradient(-12, 0, 12, 0);
      shade.addColorStop(0, c[0]); shade.addColorStop(0.5, c[0]); shade.addColorStop(1, c[1]);
      g.beginPath();
      g.moveTo(-8, -11);
      g.bezierCurveTo(-9, -20, -2, -22, -3, -28);
      g.lineTo(-11, -25); g.lineTo(-15, -29); g.lineTo(-13, -34); g.lineTo(-4, -42);
      g.lineTo(-2, -48); g.lineTo(2, -43);
      g.bezierCurveTo(12, -40, 12, -24, 9, -11);
      g.closePath();
      g.fillStyle = shade; g.fill();
      g.strokeStyle = 'rgba(40,20,10,.6)'; g.lineWidth = 1; g.stroke();
      g.fillStyle = '#3a2416'; g.beginPath(); g.arc(-5, -36, 1.5, 0, 7); g.fill();
    },
    bishop(g, c) {
      lathe(g, [...FOOT, [13, 6], [27, 4.5], [28, 8.5], [30, 8.5], [31, 5], [35, 8], [39, 7.5], [45, 3], [47, 1.5]], c);
      ball(g, 49, 2.8, c);
      g.strokeStyle = 'rgba(60,35,20,.8)'; g.lineWidth = 2; g.beginPath(); g.moveTo(1, -36); g.lineTo(5, -42); g.stroke();
    },
    queen(g, c) {
      lathe(g, [...FOOT, [14, 7], [32, 5.5], [34, 10], [36, 10], [37, 6], [48, 11]], c);
      for (const x of [-10, -5, 0, 5, 10]) { g.save(); g.translate(x, 0); ball(g, 50, 2.4, c); g.restore(); }
    },
    tower(g, layers) {
      for (let k = 0; k < layers; k++) { g.fillStyle = k % 2 ? '#c08a4e' : '#a87238'; g.strokeStyle = 'rgba(40,20,10,.6)'; g.lineWidth = 1; g.beginPath(); g.rect(-12, -5 * k - 5, 24, 5); g.fill(); g.stroke(); }
    },
    king(g) {
      const gold = ['#ffe08a', '#a86b12'];
      lathe(g, [...FOOT.map(([h, r]) => [h, r + 1]), [16, 7], [34, 6], [36, 10], [39, 10], [40, 7], [50, 11], [52, 8]], gold);
      g.strokeStyle = '#a86b12'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, -54); g.lineTo(0, -68); g.moveTo(-6, -62); g.lineTo(6, -62); g.stroke();
      g.strokeStyle = '#ffe08a'; g.lineWidth = 2.6; g.stroke();
    },
    cone(g, c) {
      lathe(g, [[0, 10], [3, 10], [22, 3.5]], c);
      ball(g, 26, 6.5, c);
    },
    go(g, light) {
      const [a, b] = light ? ['#ffffff', '#a9b4c8'] : ['#5b6472', '#07090d'];
      const shade = g.createRadialGradient(-4, -9, 1, 0, -5, 12);
      shade.addColorStop(0, light ? '#fff' : '#cdd6e4'); shade.addColorStop(0.35, a); shade.addColorStop(1, b);
      g.beginPath(); g.ellipse(0, -5, 10, 6.5, 0, 0, 7); g.fillStyle = shade; g.fill();
      g.strokeStyle = light ? 'rgba(20,20,40,.7)' : 'rgba(210,220,240,.75)'; g.lineWidth = 1; g.stroke();
    },
    disc(g, c, base = 0) {
      lathe(g, [[base, 12], [base + 7, 12]], c);
      g.beginPath(); g.ellipse(0, -base - 7, 12, 5.4, 0, 0, 7); g.fillStyle = c[0]; g.fill();
      g.strokeStyle = c[1]; g.lineWidth = 1.2; g.stroke();
      g.beginPath(); g.ellipse(0, -base - 7, 7, 3.1, 0, 0, 7); g.stroke();
    },
    stack(g, c) { DRAW.disc(g, c); DRAW.disc(g, c, 8); },
    domino(g) {
      const face = (points, color) => {
        g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
        g.fillStyle = color; g.fill(); g.strokeStyle = 'rgba(225,215,255,.65)'; g.lineWidth = 1; g.stroke();
      };
      face([[-10, -3], [5, 4], [5, -26], [-10, -33]], '#2a2438');
      face([[5, 4], [10, 1.5], [10, -28.5], [5, -26]], '#0f0c18');
      face([[-10, -33], [5, -26], [10, -28.5], [-5, -35.5]], '#4b4362');
      g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-8, -17); g.lineTo(3, -12); g.stroke();
      g.fillStyle = '#fff';
      for (const [x, y] of [[-6, -26], [1, -17.5], [-2.5, -6]]) { g.beginPath(); g.arc(x, y, 1.7, 0, 7); g.fill(); }
    },
    die(g, pips) {
      const s = 12, h = 17;
      const face = (points, color) => {
        g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
        g.fillStyle = color; g.fill(); g.strokeStyle = 'rgba(60,0,10,.6)'; g.lineWidth = 1; g.stroke();
      };
      face([[-s, -6], [0, 0], [0, -h], [-s, -h - 6]], '#e2394b');
      face([[s, -6], [0, 0], [0, -h], [s, -h - 6]], '#8f1628');
      face([[-s, -h - 6], [0, -h], [s, -h - 6], [0, -h - 12]], '#ff7482');
      const layouts = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [0, 2], [2, 2], [1, 1]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] };
      g.fillStyle = '#fff';
      for (const [a, b] of layouts[pips] || []) {
        const u = (a + 1) / 4;
        g.beginPath(); g.arc(-s + u * s, -h - 6 + u * 6 + (b + 1) * h / 4, 1.7, 0, 7); g.fill();
      }
    },
  };

  // Eigene Figur mit goldenen Ringen am Sockel: Stufe 2 einer, Stufe 3 zwei
  function drawPiece(g, type, level = 1) {
    if (level > 2) g.scale(1.08, 1.08);
    DRAW[type](g, IVORY);
    const wide = type === 'pawn' ? 12.5 : 14.5;
    for (let i = 1; i < level; i++) {
      const h = i === 1 ? 2 : 8, r = i === 1 ? wide : wide - 3;
      for (const [color, width] of [['#7a4a08', 5.5], ['#ffc933', 3.5]]) {
        g.strokeStyle = color; g.lineWidth = width;
        g.beginPath(); g.ellipse(0, -h, r, r * 0.45, 0, -0.1, Math.PI + 0.1); g.stroke();
      }
    }
  }

  function drawEnemy(g, type, id, ratio) {
    if (type === 'die') DRAW.die(g, Math.max(1, Math.ceil(ratio * 6)));
    else if (type === 'cone') DRAW.cone(g, CONE_COLORS[id % 4]);
    else if (type === 'go') DRAW.go(g, id % 2);
    else if (type === 'tower') DRAW.tower(g, Math.max(1, Math.ceil(ratio * 9)));
    else if (DARK[type]) DRAW[DARK[type]](g, EBONY);
    else DRAW[type](g, GREEN);
  }

  // Symbol für die Kaufleiste
  TD.drawIcon = (canvas, type) => {
    const g = canvas.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    const s = canvas.height / 58;
    g.setTransform(s, 0, 0, s, canvas.width / 2, canvas.height - 8 * s);
    if (TD.CONFIG.enemies[type]) drawEnemy(g, type, 1, 1); else DRAW[type](g, IVORY);
  };

  TD.Renderer = class {
    constructor(canvas, mini) {
      this.canvas = canvas; this.g = canvas.getContext('2d');
      this.mini = mini; this.m = mini.getContext('2d');
      this.cam = { x: 0, y: 0, zoom: 1 };
      this.insets = { top: 64, bottom: 120 };
      this.effects = [];
      this.clock = 0;
      this.shake = 0;
      this.alarmAge = 9; // Sekunden seit Beginn der Sirene
      this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.resize();
    }

    resize() {
      this.ratio = Math.min(2, devicePixelRatio || 1);
      this.w = innerWidth; this.h = innerHeight;
      // Im Hochformat steiler von oben schauen: die Felder werden höher und besser antippbar
      const before = TH;
      TD.tilt.set(this.w < this.h * 0.85 ? 50 : 32);
      this.cam.y *= TH / before; this.goal = null;
      this.canvas.width = this.w * this.ratio; this.canvas.height = this.h * this.ratio;
      this.mini.width = this.mini.clientWidth * this.ratio; this.mini.height = this.mini.clientHeight * this.ratio;
    }

    // ---- Kamera ----
    get focusY() { return (this.insets.top + this.h - this.insets.bottom) / 2; }
    fitZoom(n) {
      const w = this.w / (n * TW + (this.w < 620 ? 10 : 40)), h = (this.h - this.insets.top - this.insets.bottom) / (n * TH + 80);
      return Math.min(1.5, w, h);
    }
    fit(n) {
      const c = iso((n - 1) / 2, (n - 1) / 2);
      Object.assign(this.cam, { x: c.x, y: c.y - 14, zoom: this.fitZoom(n) });
      this.goal = null;
    }
    flyTo(x, y, zoom = this.cam.zoom) {
      const p = iso(x, y);
      this.goal = { x: p.x, y: p.y, zoom };
      if (this.calm) { Object.assign(this.cam, this.goal); this.goal = null; }
    }
    clamp(n) {
      const c = this.cam;
      c.zoom = Math.max(this.fitZoom(n) * 0.9, Math.min(2.2, c.zoom));
      c.x = Math.max(-n * TW / 2, Math.min(n * TW / 2, c.x));
      c.y = Math.max(-20, Math.min(n * TH, c.y));
    }
    toScreen(x, y, lift = 0) {
      const p = iso(x, y), z = this.cam.zoom;
      return { x: (p.x - this.cam.x) * z + this.w / 2, y: (p.y - lift - this.cam.y) * z + this.focusY };
    }
    toCell(sx, sy) {
      const wx = (sx - this.w / 2) / this.cam.zoom + this.cam.x, wy = (sy - this.focusY) / this.cam.zoom + this.cam.y;
      return { x: Math.round(wx / TW + wy / TH), y: Math.round(wy / TH - wx / TW) };
    }
    zoomAt(sx, sy, factor, n) {
      const c = this.cam, before = c.zoom;
      const wx = (sx - this.w / 2) / before + c.x, wy = (sy - this.focusY) / before + c.y;
      c.zoom *= factor; this.clamp(n);
      c.x = wx - (sx - this.w / 2) / c.zoom; c.y = wy - (sy - this.focusY) / c.zoom;
      this.goal = null; this.clamp(n);
    }

    // ---- Effekte aus Spielereignissen ----
    absorb(events, game) {
      for (const e of events) {
        if (e.kind === 'shot') this.effects.push({ ...e, from: { x: e.piece.x, y: e.piece.y }, age: 0, life: e.type === 'knight' ? 0.35 : 0.22 });
        if (e.kind === 'capture') this.effects.push({ ...e, from: { x: e.piece.x, y: e.piece.y }, age: 0, life: 0.55 });
        if (e.kind === 'upgrade') this.effects.push({ ...e, age: 0, life: 0.6 });
        if (e.kind === 'topple') this.effects.push({ ...e, age: 0, life: 0.3 });
        if (e.kind === 'leak') { this.shake = this.calm ? 0 : 1; this.effects.push({ ...e, age: 0, life: 0.5 }); }
        if (e.kind === 'death') {
          const color = BURST[e.type];
          const bits = Array.from({ length: this.calm ? 0 : 8 }, () => ({ a: Math.random() * 6.3, v: 18 + Math.random() * 34, up: 30 + Math.random() * 40 }));
          this.effects.push({ ...e, bits, color, age: 0, life: 0.8 });
        }
      }
      events.length = 0;
    }

    diamond(x, y, drop = 0, inset = 0) {
      const p = iso(x, y), a = TW / 2 - inset, b = TH / 2 - inset / 2, g = this.g;
      g.beginPath();
      g.moveTo(p.x, p.y - b + drop); g.lineTo(p.x + a, p.y + drop); g.lineTo(p.x, p.y + b + drop); g.lineTo(p.x - a, p.y + drop);
      g.closePath();
    }

    tile(map, x, y, active) {
      const g = this.g, c = map.grid[y][x];
      if (c === HOLE) return;
      const p = iso(x, y), odd = (x + y) % 2;
      const isPath = c === PATH, drop = isPath ? PATH_DROP : 0, depth = 15;
      let top, left, right;
      if (isPath) {
        const on = active.has(y * 100 + x);
        top = on ? (odd ? '#56698f' : '#4b5d82') : (odd ? '#39425a' : '#333b51'); left = '#262d40'; right = '#1d2333';
      } else if (c === KING) { top = '#8d2f3f'; left = '#5e1c29'; right = '#44131d'; }
      else { top = odd ? '#8a5638' : '#d0a26a'; left = odd ? '#5c3722' : '#92683c'; right = odd ? '#432615' : '#704c29'; }
      const a = TW / 2, b = TH / 2;
      g.fillStyle = left; g.beginPath(); g.moveTo(p.x - a, p.y + drop); g.lineTo(p.x, p.y + b + drop); g.lineTo(p.x, p.y + b + depth); g.lineTo(p.x - a, p.y + depth); g.fill();
      g.fillStyle = right; g.beginPath(); g.moveTo(p.x + a, p.y + drop); g.lineTo(p.x, p.y + b + drop); g.lineTo(p.x, p.y + b + depth); g.lineTo(p.x + a, p.y + depth); g.fill();
      this.diamond(x, y, drop); g.fillStyle = top; g.fill();
    }

    mark(map, x, y, fill, stroke, inset = 3) {
      this.diamond(x, y, map.grid[y][x] === PATH ? PATH_DROP : 0, inset);
      if (fill) { this.g.fillStyle = fill; this.g.fill(); }
      if (stroke) { this.g.strokeStyle = stroke; this.g.lineWidth = 2; this.g.stroke(); }
    }

    stand(x, y, drop, draw, { alpha = 1, scale = 1, lift = 0, shadow = 13 } = {}) {
      const g = this.g, p = iso(x, y);
      g.save();
      g.translate(p.x, p.y + drop);
      g.globalAlpha = alpha * 0.35; g.fillStyle = '#0a0610';
      g.beginPath(); g.ellipse(7, 3, shadow * 1.35, shadow * 0.55, 0.25, 0, 7); g.fill();
      g.globalAlpha = alpha; g.translate(0, -lift); g.scale(scale, scale);
      draw(g);
      g.restore();
    }

    // Rotes Glühen im Takt der Sirene: zwei Wellen mit Höhepunkt bei 0,6 und 1,6 Sekunden
    alarmGlow(dt) {
      this.alarmAge += dt;
      const t = this.alarmAge;
      if (t > 2.6) return 0;
      if (this.calm) return 0.45 * Math.min(1, t * 2, (2.6 - t) * 2);
      const wave = (peak) => Math.max(0, 1 - Math.abs(t - peak) / 0.62);
      const v = Math.min(1, wave(0.6) + wave(1.6));
      return v * v * (3 - 2 * v);
    }

    moveCamera(dt) {
      if (!this.goal) return;
      const { cam, goal } = this, k = 1 - Math.exp(-dt * 9);
      for (const key of ['x', 'y', 'zoom']) cam[key] += (goal[key] - cam[key]) * k;
      if (Math.abs(goal.x - cam.x) + Math.abs(goal.y - cam.y) < 1 && Math.abs(goal.zoom - cam.zoom) < 0.01) this.goal = null;
    }

    icon(canvas, type) { TD.drawIcon(canvas, type); }

    // view: { selected, ghost, attack, moves, captures, buildType, ready, lesson }
    // ready = Figuren, die gerade schlagen könnten; lesson = Anleitung { text, x, y, piece? }
    draw(game, view, dt) {
      const { g, cam } = this, { map } = game, { n } = map;
      this.clock += dt;
      this.shake = Math.max(0, this.shake - dt * 3);
      this.moveCamera(dt);
      this.clamp(n);

      g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
      const sky = g.createRadialGradient(this.w / 2, this.h * 0.4, 0, this.w / 2, this.h * 0.4, Math.max(this.w, this.h) * 0.8);
      sky.addColorStop(0, '#4a2f55'); sky.addColorStop(1, '#1d1228');
      g.fillStyle = sky; g.fillRect(0, 0, this.w, this.h);
      g.fillStyle = `rgba(190, 15, 20, ${this.alarmGlow(dt) * 0.42})`; g.fillRect(0, 0, this.w, this.h);
      const jolt = Math.sin(this.clock * 60) * this.shake * 5;
      const z = cam.zoom * this.ratio;
      g.setTransform(z, 0, 0, z, (this.w / 2 + jolt) * this.ratio - cam.x * z, this.focusY * this.ratio - cam.y * z);

      const wave = game.currentWave;
      const active = new Set();
      for (const r of wave.routes) map.routes[r].cells.forEach(([x, y]) => active.add(y * 100 + x));

      const visible = (x, y) => {
        const s = this.toScreen(x, y), m = 60 * cam.zoom;
        return s.x > -m && s.y > -m && s.x < this.w + m && s.y < this.h + m;
      };
      for (let s = 0; s < 2 * n - 1; s++) for (let x = Math.max(0, s - n + 1); x <= Math.min(s, n - 1); x++) if (visible(x, s - x)) this.tile(map, x, s - x, active);

      this.chevrons(map, wave);

      // Markierungen
      if (view.buildType) {
        map.grid.forEach((row, y) => row.forEach((c, x) => {
          if (c === BUILD && !game.pieceAt(x, y) && visible(x, y)) this.mark(map, x, y, null, 'rgba(255,255,255,.28)', 7);
        }));
      }
      for (const c of view.attack || []) {
        if (map.grid[c.y][c.x] === PATH) this.mark(map, c.x, c.y, 'rgba(255,92,72,.55)', '#ffb09f');
        else this.mark(map, c.x, c.y, 'rgba(255,92,72,.16)', null);
      }
      for (const c of view.moves || []) this.mark(map, c.x, c.y, 'rgba(92,224,200,.45)', '#b9fff0', 6);
      if (view.selected) this.mark(map, view.selected.x, view.selected.y, 'rgba(255,255,255,.35)', '#fff', 2);
      if (view.ghost) this.mark(map, view.ghost.x, view.ghost.y, 'rgba(255,255,255,.25)', '#fff', 2);

      // Alles Stehende von hinten nach vorn
      const objects = [{ d: map.king[0] + map.king[1], draw: () => this.stand(...map.king, 0, DRAW.king, { shadow: 16 }) }];
      const jumping = new Set(this.effects.filter((e) => e.kind === 'capture').map((e) => e.piece.id));
      for (const p of game.pieces) {
        if (jumping.has(p.id) || !visible(p.x, p.y)) continue;
        objects.push({ d: p.x + p.y, draw: () => {
          if (view.ready?.has(p)) {
            const c = iso(p.x, p.y);
            g.strokeStyle = '#ffe14d'; g.lineWidth = 3;
            g.beginPath(); g.ellipse(c.x, c.y, 19, 10, 0, 0, 7); g.stroke();
          }
          this.stand(p.x, p.y, 0, (c) => drawPiece(c, p.type, p.level));
          if (view.lesson?.piece === p) { const c = iso(p.x, p.y); this.pointer(c.x, c.y - 52); }
        } });
      }
      if (view.ghost && view.ghost.type) {
        const { x, y, type } = view.ghost;
        objects.push({ d: x + y + 0.01, draw: () => this.stand(x, y, 0, (c) => drawPiece(c, type, view.selected?.level), { alpha: 0.65 }) });
      }
      for (const e of game.enemies) {
        const p = game.positionOf(e);
        if (visible(p.x, p.y)) objects.push({ d: p.x + p.y, draw: () => this.enemy(e, p, view.captures?.includes(e)) });
      }
      objects.sort((a, b) => a.d - b.d).forEach((o) => o.draw());

      this.drawEffects(dt);
      this.drawLabels(game, view);
    }

    // Eingänge, Warnpfeile, Anleitung und Minikarte
    drawLabels(game, view) {
      const { g } = this, { map } = game, wave = game.currentWave;
      const active = new Set();
      for (const r of wave.routes) map.routes[r].cells.forEach(([x, y]) => active.add(y * 100 + x));
      g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
      if (game.phase === 'prep') this.entryLabels(map, wave);
      if (game.phase === 'wave') this.warnings(game);
      if (view.lesson) {
        const s = this.toScreen(view.lesson.x, view.lesson.y, view.lesson.piece ? 84 : 72);
        const y = Math.max(this.insets.top + 20, Math.min(this.h - this.insets.bottom - 20, s.y - 16));
        this.pill(view.lesson.text, s.x, y, '#ffd45e', '#2b1608');
      }
      this.minimap(game, active);
    }

    enemy(e, p, capturable) {
      const ratio = e.hp / e.maxHp, bob = this.calm ? 0 : Math.abs(Math.sin(e.dist * Math.PI * 2)) * 3;
      const g = this.g, c = iso(p.x, p.y);
      if (capturable) {
        g.fillStyle = 'rgba(255,225,77,.45)'; g.strokeStyle = '#ffe14d'; g.lineWidth = 4;
        g.beginPath(); g.ellipse(c.x, c.y + PATH_DROP, 22 + (this.calm ? 0 : Math.sin(this.clock * 8) * 2), 12, 0, 0, 7); g.fill(); g.stroke();
      }
      this.stand(p.x, p.y, PATH_DROP, (ctx) => {
        drawEnemy(ctx, e.type, e.id, ratio);
      }, { lift: bob, scale: 1 + e.flash * 0.18, shadow: 10 });
      if (e.type !== 'die' && ratio < 1) {
        const top = c.y - HEIGHT[e.type];
        g.lineWidth = 3.5; g.lineCap = 'round';
        g.strokeStyle = 'rgba(10,6,16,.75)'; g.beginPath(); g.moveTo(c.x - 10, top); g.lineTo(c.x + 10, top); g.stroke();
        g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(c.x - 10, top); g.lineTo(c.x - 10 + 20 * ratio, top); g.stroke();
        g.lineCap = 'butt';
      }
      if (capturable) this.pointer(c.x, c.y - HEIGHT[e.type] - 6);
    }

    // Hüpfender gelber Pfeil über einem Ziel
    pointer(x, y) {
      const g = this.g, top = y - (this.calm ? 3 : Math.abs(Math.sin(this.clock * 5)) * 7);
      g.beginPath(); g.moveTo(x, top); g.lineTo(x - 10, top - 12); g.lineTo(x - 4, top - 12); g.lineTo(x - 4, top - 22); g.lineTo(x + 4, top - 22); g.lineTo(x + 4, top - 12); g.lineTo(x + 10, top - 12); g.closePath();
      g.fillStyle = '#ffe14d'; g.fill(); g.strokeStyle = '#2b1608'; g.lineWidth = 1.5; g.stroke();
    }

    // Laufende Pfeile auf den Wegen der nächsten Welle
    chevrons(map, wave) {
      const g = this.g, shift = this.calm ? 0.5 : (this.clock * 0.9) % 1;
      const seen = new Set();
      g.strokeStyle = '#ffb347'; g.lineWidth = 4; g.lineJoin = 'round';
      for (const r of wave.routes) {
        const cells = map.routes[r].cells;
        for (let i = 0; i + 1 < cells.length; i++) {
          const [ax, ay] = cells[i], [bx, by] = cells[i + 1], key = `${ax},${ay},${bx},${by}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const dx = bx - ax, dy = by - ay;
          const at = (f, s) => { const p = iso(ax + dx * f - dy * s, ay + dy * f + dx * s); return [p.x, p.y + PATH_DROP]; };
          g.globalAlpha = 0.75 * Math.sin(shift * Math.PI) + 0.1;
          g.beginPath(); g.moveTo(...at(shift - 0.14, -0.26)); g.lineTo(...at(shift + 0.12, 0)); g.lineTo(...at(shift - 0.14, 0.26)); g.stroke();
        }
      }
      g.globalAlpha = 1;
    }

    drawEffects(dt) {
      const g = this.g;
      for (const e of this.effects) {
        e.age += dt;
        const t = Math.min(1, e.age / e.life);
        if (e.kind === 'shot') {
          const a = iso(e.from.x, e.from.y), b = iso(e.to.x, e.to.y);
          if (e.type === 'knight') {
            const h = Math.sin(t * Math.PI) * 60, x = a.x + (b.x - a.x) * t, y = a.y - 25 + (b.y - a.y + 25) * t - h;
            g.fillStyle = '#d7f4ff'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
            if (t > 0.7) { g.strokeStyle = `rgba(215,244,255,${(1 - t) * 3})`; g.lineWidth = 3; g.beginPath(); g.ellipse(b.x, b.y + PATH_DROP, (t - 0.7) * 170, (t - 0.7) * 85, 0, 0, 7); g.stroke(); }
          } else {
            const rook = e.type === 'rook';
            g.lineCap = 'round';
            g.strokeStyle = rook ? `rgba(255,190,90,${1 - t})` : `rgba(${e.type === 'bishop' ? '150,225,255' : '255,255,220'},${1 - t})`;
            g.lineWidth = rook ? 9 * (1 - t) + 2 : 3;
            g.beginPath(); g.moveTo(a.x, a.y - (rook ? 16 : 24)); g.lineTo(b.x, b.y - 6); g.stroke();
            g.lineCap = 'butt';
          }
        }
        if (e.kind === 'capture') {
          const k = t < 0.5 ? t * 2 : 2 - t * 2;
          const x = e.from.x + (e.to.x - e.from.x) * k, y = e.from.y + (e.to.y - e.from.y) * k;
          this.stand(x, y, 0, (c) => drawPiece(c, e.piece.type, e.piece.level), { lift: Math.sin(k * Math.PI) * 45 });
          if (t > 0.45) { const p = iso(e.to.x, e.to.y); g.strokeStyle = `rgba(255,225,77,${1 - t})`; g.lineWidth = 5; g.beginPath(); g.ellipse(p.x, p.y, (t - 0.4) * 110, (t - 0.4) * 55, 0, 0, 7); g.stroke(); }
        }
        if (e.kind === 'death') {
          const p = iso(e.at.x, e.at.y);
          g.globalAlpha = 1 - t; g.fillStyle = e.color;
          for (const b of e.bits) g.fillRect(p.x + Math.cos(b.a) * b.v * t - 2, p.y + Math.sin(b.a) * b.v * 0.5 * t - b.up * t * (1 - t) * 3 - 8, 5, 5);
          g.fillStyle = '#ffe9a8'; g.font = '700 15px system-ui, sans-serif'; g.textAlign = 'center';
          if (e.loot) g.fillText('+' + TD.formatPoints(e.loot), p.x, p.y - 26 - t * 22);
          g.globalAlpha = 1;
        }
        if (e.kind === 'upgrade') {
          const p = iso(e.at.x, e.at.y);
          g.strokeStyle = `rgba(255,201,51,${1 - t})`; g.lineWidth = 4;
          for (const k of [0, 0.35]) { g.beginPath(); g.ellipse(p.x, p.y - t * 48 * (1 - k), 18, 9, 0, 0, 7); g.stroke(); }
        }
        if (e.kind === 'topple') {
          const a = iso(e.from.x, e.from.y), b = iso(e.to.x, e.to.y);
          g.strokeStyle = `rgba(225,215,255,${1 - t})`; g.lineWidth = 6; g.beginPath(); g.moveTo(a.x, a.y - 14); g.lineTo(b.x, b.y - 14); g.stroke();
        }
        if (e.kind === 'leak') { const p = iso(e.at.x, e.at.y); g.strokeStyle = `rgba(255,70,80,${1 - t})`; g.lineWidth = 6; g.beginPath(); g.ellipse(p.x, p.y, 20 + t * 60, 10 + t * 30, 0, 0, 7); g.stroke(); }
      }
      this.effects = this.effects.filter((e) => e.age < e.life);
    }

    pill(text, x, y, color, ink, edge) {
      const g = this.g;
      g.font = '700 15px "Alegreya Sans", "Trebuchet MS", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const w = g.measureText(text).width + 20;
      x = Math.max(w / 2 + 6, Math.min(this.w - w / 2 - 6, x));
      g.fillStyle = color; g.beginPath(); g.roundRect(x - w / 2, y - 13, w, 26, 13); g.fill();
      if (edge) { g.strokeStyle = edge; g.lineWidth = 1.5; g.stroke(); }
      g.fillStyle = ink; g.fillText(text, x, y + 1); g.textBaseline = 'alphabetic';
    }

    // Was kommt aus welchem Eingang?
    entryLabels(map, wave) {
      const byEntry = new Map();
      for (const s of wave.spawns) {
        const entry = map.routes[s.route].entry;
        const count = byEntry.get(entry) || {};
        count[s.type] = (count[s.type] || 0) + 1; byEntry.set(entry, count);
      }
      for (const [entry, count] of byEntry) {
        const s = this.toScreen(...map.entries[entry], 34);
        if (s.x < 0 || s.x > this.w || s.y < 0 || s.y > this.h) continue;
        this.pill(TD.describe(count), s.x, Math.max(this.insets.top + 14, s.y), '#3a1020', '#ffd9b0', '#e0567e');
      }
    }

    // Pfeile am Bildrand: Gegner kurz vor dem König, aber nicht im Bild
    warnings(game) {
      const g = this.g, top = this.insets.top + 14, bottom = this.h - this.insets.bottom - 14, pad = 22;
      for (const e of game.enemies) {
        if (game.remaining(e) > 8) continue;
        const p = game.positionOf(e), s = this.toScreen(p.x, p.y);
        if (s.x > 0 && s.x < this.w && s.y > top - 14 && s.y < bottom + 14) continue;
        const x = Math.max(pad, Math.min(this.w - pad, s.x)), y = Math.max(top, Math.min(bottom, s.y));
        g.save(); g.translate(x, y); g.rotate(Math.atan2(s.y - y, s.x - x));
        g.fillStyle = '#ff4d5e'; g.strokeStyle = '#fff'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(15, 0); g.lineTo(-9, -11); g.lineTo(-4, 0); g.lineTo(-9, 11); g.closePath(); g.fill(); g.stroke();
        g.restore();
      }
    }

    // ---- Minikarte ----
    miniScale(n) { return Math.min(this.mini.width / (n * TW), this.mini.height / (n * TH)) * 0.94; }
    minimap(game, active) {
      const g = this.m, { map } = game, { n } = map, k = this.miniScale(n);
      if (!this.mini.width) return;
      const mid = iso((n - 1) / 2, (n - 1) / 2);
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.mini.width, this.mini.height);
      g.setTransform(k, 0, 0, k, this.mini.width / 2, this.mini.height / 2 - mid.y * k);
      map.grid.forEach((row, y) => row.forEach((c, x) => {
        if (c === HOLE) return;
        const p = iso(x, y);
        g.fillStyle = c === KING ? '#ffd35c' : c === PATH ? (active.has(y * 100 + x) ? '#ffb347' : '#59566a') : '#7d5232';
        g.beginPath(); g.moveTo(p.x, p.y - TH / 2); g.lineTo(p.x + TW / 2, p.y); g.lineTo(p.x, p.y + TH / 2); g.lineTo(p.x - TW / 2, p.y); g.fill();
      }));
      const dot = (x, y, color, r) => { const p = iso(x, y); g.fillStyle = color; g.beginPath(); g.arc(p.x, p.y, r / k, 0, 7); g.fill(); };
      const r = 2 * this.ratio;
      for (const p of game.pieces) dot(p.x, p.y, '#fff', r);
      for (const e of game.enemies) { const p = game.positionOf(e); dot(p.x, p.y, '#ff3348', r); }
      const z = this.cam.zoom, top = this.insets.top - this.focusY, bottom = this.h - this.insets.bottom - this.focusY;
      g.strokeStyle = '#fff'; g.lineWidth = 1.5 * this.ratio / k;
      g.strokeRect(this.cam.x - this.w / 2 / z, this.cam.y + top / z, this.w / z, (bottom - top) / z);
    }
    miniToWorld(mx, my, n) {
      const k = this.miniScale(n) / this.ratio, mid = iso((n - 1) / 2, (n - 1) / 2);
      return { x: (mx - this.mini.clientWidth / 2) / k, y: (my - this.mini.clientHeight / 2) / k + mid.y };
    }
  };

  // { cone: 5, go: 3 } -> "5 Kegel, 3 Go-Steine"
  TD.describe = (count) => Object.keys(TD.CONFIG.enemies).filter((t) => count[t])
    .map((t) => `${count[t]} ${TD.CONFIG.enemies[t].short}`).join(', ');

  // 6.5 -> "6½"
  TD.formatPoints = (v) => {
    const whole = Math.floor(v), half = v - whole >= 0.5;
    return half ? `${whole || ''}½` : String(whole);
  };
})();
