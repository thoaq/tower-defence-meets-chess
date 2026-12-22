// 3D-Modelle, aus Profilen und einfachen Körpern berechnet. Einheit: 1 Feld.
globalThis.TD = globalThis.TD || {};

(() => {
  const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  TD.linear = linear;

  class Mesh {
    constructor() { this.v = []; this.i = []; }
    get count() { return this.v.length / 10; }
    // col: eigene Farbe oder null (dann gilt die Farbe der Instanz)
    vertex(p, n, col) { this.v.push(...p, ...n, ...(col || [0, 0, 0]), col ? 1 : 0); return this.count - 1; }
    tri(a, b, c) { this.i.push(a, b, c); return this; }

    // Drehkörper aus [Radius, Höhe]. Knicke über 40 Grad bleiben scharf.
    lathe(profile, { seg = 32, col = null, x = 0, y = 0, z = 0 } = {}) {
      const normals = [];
      for (let k = 0; k + 1 < profile.length; k++) {
        const dr = profile[k + 1][0] - profile[k][0], dh = profile[k + 1][1] - profile[k][1], l = Math.hypot(dr, dh) || 1;
        normals.push([dh / l, -dr / l]);
      }
      const blend = (a, b) => {
        if (!b || a[0] * b[0] + a[1] * b[1] < 0.76) return a;
        const s = [a[0] + b[0], a[1] + b[1]], l = Math.hypot(...s);
        return [s[0] / l, s[1] / l];
      };
      for (let k = 0; k + 1 < profile.length; k++) {
        const ends = [[profile[k], blend(normals[k], normals[k - 1])], [profile[k + 1], blend(normals[k], normals[k + 1])]];
        const start = this.count;
        for (let s = 0; s <= seg; s++) {
          const a = s / seg * Math.PI * 2, c = Math.cos(a), d = Math.sin(a);
          for (const [[r, h], n] of ends) this.vertex([x + r * c, y + h, z + r * d], [n[0] * c, n[1], n[0] * d], col);
        }
        for (let s = 0; s < seg; s++) { const o = start + s * 2; this.tri(o, o + 1, o + 2).tri(o + 1, o + 3, o + 2); }
      }
      return this;
    }

    // Quader mit gerundeten Kanten
    box(cx, cy, cz, hx, hy, hz, r, col = null, turn = null) {
      const half = [hx, hy, hz];
      const steps = (h) => [-h, -h + r * 0.35, -h + r, h - r, h - r * 0.35, h];
      for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) {
        const u = (axis + 1) % 3, w = (axis + 2) % 3, start = this.count;
        for (const a of steps(half[u])) for (const b of steps(half[w])) {
          const p = [0, 0, 0]; p[axis] = side * half[axis]; p[u] = a; p[w] = b;
          const inner = p.map((v, k) => Math.max(-half[k] + r, Math.min(half[k] - r, v)));
          let n = p.map((v, k) => v - inner[k]);
          const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
          let q = inner.map((v, k) => v + n[k] * r);
          if (turn) { q = turn(q); n = turn(n); }
          this.vertex([q[0] + cx, q[1] + cy, q[2] + cz], n, col);
        }
        for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) {
          const o = start + a * 6 + b;
          if (side > 0) this.tri(o, o + 6, o + 1).tri(o + 1, o + 6, o + 7); else this.tri(o, o + 1, o + 6).tri(o + 1, o + 7, o + 6);
        }
      }
      return this;
    }

    // Flache Linse, z. B. für Würfelaugen. n = Richtung
    dot(c, n, r, col) {
      const t = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const u = cross(n, t), w = cross(n, u);
      const mid = this.vertex(c.map((v, k) => v + n[k] * 0.006), n, col), start = this.count;
      for (let s = 0; s <= 14; s++) { const a = s / 14 * Math.PI * 2; this.vertex(c.map((v, k) => v + n[k] * 0.003 + r * (u[k] * Math.cos(a) + w[k] * Math.sin(a))), n, col); }
      for (let s = 0; s < 14; s++) this.tri(mid, start + s, start + s + 1);
      return this;
    }

    // Kissenförmig gewölbte Silhouette (für den Pferdekopf). outline: gegen den Uhrzeigersinn
    pillow(outline, thickness, frame) {
      const n = outline.length;
      const normal = outline.map((_, k) => {
        const a = outline[(k + n - 1) % n], b = outline[(k + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
        return [dy / l, -dx / l];
      });
      const layers = [[-1, 0.05], [-0.82, 0.02], [-0.45, 0], [0.45, 0], [0.82, 0.02], [1, 0.05]];
      const place = (p, d) => frame[0].map((_, k) => p[0] * frame[0][k] + p[1] * frame[1][k] + d * frame[2][k]);
      const slope = [-0.85, -0.55, -0.12, 0.12, 0.55, 0.85];
      const start = this.count;
      layers.forEach(([d, inset], l) => {
        for (let k = 0; k < n; k++) {
          const p = [outline[k][0] - normal[k][0] * inset, outline[k][1] - normal[k][1] * inset], s = slope[l], c = Math.sqrt(1 - s * s);
          this.vertex(place(p, d * thickness), place([normal[k][0] * c, normal[k][1] * c], s));
        }
      });
      for (let l = 0; l < 5; l++) for (let k = 0; k < n; k++) {
        const a = start + l * n + k, b = start + l * n + (k + 1) % n;
        this.tri(a, b, a + n).tri(b, b + n, a + n);
      }
      for (const side of [0, 5]) {
        const d = layers[side][0], base = this.count;
        const flat = outline.map((p, k) => [p[0] - normal[k][0] * layers[side][1], p[1] - normal[k][1] * layers[side][1]]);
        flat.forEach((p) => this.vertex(place(p, d * thickness), place([0, 0], d)));
        for (const [a, b, c] of earcut(flat)) if (side) this.tri(base + a, base + b, base + c); else this.tri(base + a, base + c, base + b);
      }
      return this;
    }
  }

  function earcut(points) {
    const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const left = points.map((_, k) => k), out = [];
    for (let guard = 0; left.length > 3 && guard < 2000; guard++) {
      let found = false;
      for (let k = 0; k < left.length && !found; k++) {
        const ia = left[(k + left.length - 1) % left.length], ib = left[k], ic = left[(k + 1) % left.length];
        const a = points[ia], b = points[ib], c = points[ic];
        if (area(a, b, c) <= 0) continue;
        if (left.some((q) => q !== ia && q !== ib && q !== ic && area(a, b, points[q]) >= 0 && area(b, c, points[q]) >= 0 && area(c, a, points[q]) >= 0)) continue;
        out.push([ia, ib, ic]); left.splice(k, 1); found = true;
      }
      if (!found) break;
    }
    if (left.length === 3) out.push(left);
    return out;
  }

  const sphere = (cy, r, from = -1.2, to = Math.PI / 2, n = 10, flat = 1) =>
    Array.from({ length: n + 1 }, (_, k) => { const a = from + (to - from) * k / n; return [Math.max(0, Math.cos(a) * r), cy + Math.sin(a) * r * flat]; });
  const base = (r) => [[0, 0], [r, 0], [r + 0.012, 0.03], [r + 0.012, 0.075], [r - 0.01, 0.105], [r - 0.055, 0.12], [r - 0.06, 0.15], [r - 0.1, 0.185]];

  const PIP = linear('#fff4e2'), INK = linear('#1a0f0a');
  const models = {};
  const make = (name, build) => { const m = new Mesh(); build(m); models[name] = { v: new Float32Array(m.v), i: new Uint16Array(m.i) }; };

  // ---- Verteidiger ----
  make('pawn', (m) => m.lathe([...base(0.3), [0.145, 0.27], [0.115, 0.38], [0.1, 0.52], [0.105, 0.56], [0.185, 0.585], [0.2, 0.61], [0.185, 0.635], [0.1, 0.655], ...sphere(0.8, 0.185, -0.98)]));
  make('bishop', (m) => {
    m.lathe([...base(0.34), [0.17, 0.27], [0.125, 0.42], [0.105, 0.62], [0.11, 0.66], [0.2, 0.685], [0.215, 0.71], [0.2, 0.735], [0.125, 0.755], [0.13, 0.78], [0.175, 0.84], [0.19, 0.91], [0.175, 1.0], [0.125, 1.1], [0.055, 1.175], [0.03, 1.19], ...sphere(1.235, 0.052, -0.9)]);
    const c = Math.cos(0.85), s = Math.sin(0.85), q = Math.SQRT1_2;
    const turn = ([x, y, z]) => { const a = x * c - y * s, b = x * s + y * c; return [(a + z) * q, b, (z - a) * q]; };
    m.box(0.12, 1.03, -0.02, 0.1, 0.014, 0.13, 0.01, INK, turn);
  });
  make('rook', (m) => {
    m.lathe([...base(0.34), [0.215, 0.27], [0.19, 0.42], [0.18, 0.66], [0.19, 0.72], [0.265, 0.77], [0.28, 0.8], [0.28, 0.97], [0.2, 0.97], [0.2, 0.9], [0, 0.9]]);
    for (let k = 0; k < 6; k++) {
      const a = (k + 0.25) / 6 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      m.box(c * 0.238, 1.02, s * 0.238, 0.042, 0.075, 0.082, 0.014, null, ([x, y, z]) => [x * c - z * s, y, x * s + z * c]);
    }
  });
  make('knight', (m) => {
    m.lathe([...base(0.34), [0.225, 0.22], [0.235, 0.26], [0.2, 0.29], [0, 0.3]]);
    // Blick nach links vorn, leicht zur Kamera gedreht
    const outline = [[0.23, 0.27], [0.255, 0.42], [0.25, 0.58], [0.215, 0.75], [0.15, 0.9], [0.07, 1.0], [0.055, 1.13], [-0.005, 1.17], [-0.045, 1.06], [-0.12, 1.02],
      [-0.2, 0.93], [-0.29, 0.8], [-0.345, 0.71], [-0.34, 0.64], [-0.295, 0.6], [-0.235, 0.61], [-0.2, 0.66], [-0.12, 0.69], [-0.07, 0.68], [-0.075, 0.6], [-0.15, 0.48], [-0.205, 0.38], [-0.215, 0.27]];
    const a = -0.5, right = [Math.cos(Math.PI / 4 + a), 0, -Math.sin(Math.PI / 4 + a)], depth = [Math.sin(Math.PI / 4 + a), 0, Math.cos(Math.PI / 4 + a)];
    m.pillow(outline, 0.125, [right, [0, 1, 0], depth]);
    const at = (x, y, d) => [0, 1, 2].map((k) => right[k] * x + (k === 1 ? y : 0) + depth[k] * d);
    m.dot(at(-0.125, 0.885, 0.124), depth, 0.027, INK);
    m.dot(at(-0.3, 0.705, 0.122), depth, 0.014, INK);
    // Mähne
    for (let k = 0; k < 7; k++) {
      const t = k / 6, p = at(0.09 + Math.sin(t * 2.2) * 0.17, 1.03 - t * 0.66, 0);
      m.lathe(sphere(0, 0.07, -Math.PI / 2, Math.PI / 2, 6), { seg: 10, x: p[0], y: p[1], z: p[2] });
    }
  });
  make('queen', (m) => {
    m.lathe([...base(0.36), [0.2, 0.26], [0.15, 0.42], [0.12, 0.68], [0.125, 0.76], [0.225, 0.79], [0.24, 0.82], [0.225, 0.85], [0.14, 0.875], [0.15, 0.93], [0.19, 1.06], [0.255, 1.2], [0.235, 1.215], [0.17, 1.17], [0.1, 1.2], [0.06, 1.25], ...sphere(1.29, 0.06, -0.8)]);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; m.lathe(sphere(0, 0.042, -Math.PI / 2, Math.PI / 2, 6), { seg: 10, x: Math.cos(a) * 0.235, y: 1.235, z: Math.sin(a) * 0.235 }); }
  });
  make('king', (m) => {
    m.lathe([...base(0.38), [0.22, 0.26], [0.16, 0.42], [0.13, 0.72], [0.135, 0.84], [0.24, 0.87], [0.255, 0.9], [0.24, 0.93], [0.15, 0.955], [0.15, 0.99], [0.2, 1.12], [0.27, 1.28], [0.265, 1.31], [0.2, 1.345], [0.1, 1.39], [0.06, 1.42], [0, 1.43]]);
    m.box(0, 1.56, 0, 0.036, 0.16, 0.036, 0.012);
    const q = Math.SQRT1_2;
    m.box(0, 1.6, 0, 0.12, 0.036, 0.036, 0.012, null, ([x, y, z]) => [(x + z) * q, y, (z - x) * q]);
  });
  make('ring', (m) => m.lathe(sphere(0, 0.034, -Math.PI, Math.PI, 12).map((_, k) => { const a = -Math.PI + k / 12 * Math.PI * 2; return [0.335 + Math.cos(a) * 0.034, Math.sin(a) * 0.034]; }), { seg: 40 }));

  // ---- Angreifer ----
  make('cone', (m) => m.lathe([[0, 0], [0.235, 0], [0.25, 0.025], [0.245, 0.06], [0.2, 0.13], [0.14, 0.28], [0.1, 0.44], [0.09, 0.5], ...sphere(0.62, 0.155, -0.95)]));
  make('go', (m) => m.lathe(sphere(0.1, 0.23, -Math.PI / 2, Math.PI / 2, 14, 0.42)));
  make('disc', (m) => m.lathe([[0, 0], [0.29, 0], [0.31, 0.02], [0.31, 0.15], [0.29, 0.17], [0.235, 0.17], [0.225, 0.155], [0.2, 0.155], [0.19, 0.17], [0.11, 0.17], [0.1, 0.155], [0, 0.155]], { seg: 40 }));
  // Eine Schicht des Holzturms: drei Klötzchen nebeneinander
  make('planks', (m) => { for (const k of [-1, 0, 1]) m.box(k * 0.19, 0.062, 0, 0.09, 0.06, 0.28, 0.014); });
  make('domino', (m) => {
    m.box(0, 0.38, 0, 0.21, 0.37, 0.07, 0.03);
    m.box(0, 0.38, 0, 0.15, 0.009, 0.0735, 0.004, PIP);
    for (const side of [-1, 1]) for (const [x, y] of [[-0.1, 0.62], [0, 0.55], [0.1, 0.48], [-0.09, 0.27], [0.09, 0.27], [-0.09, 0.13], [0.09, 0.13]]) m.dot([x * side, y, 0.07 * side], [0, 0, side], 0.032, PIP);
  });
  const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
  for (let k = 1; k <= 6; k++) make('die' + k, (m) => {
    const h = 0.215, d = 0.115;
    m.box(0, h, 0, h, h, h, 0.05);
    for (const [a, b] of PIPS[k]) {
      m.dot([a * d, 2 * h, b * d], [0, 1, 0], 0.037, PIP);
      m.dot([h, h + b * d, a * d], [1, 0, 0], 0.037, PIP);
      m.dot([a * d, h + b * d, h], [0, 0, 1], 0.037, PIP);
    }
  });

  // ---- Brett ----
  make('block', (m) => m.box(0, -0.17, 0, 0.494, 0.17, 0.494, 0.028));
  make('slab', (m) => m.box(0, -0.1, 0, 0.488, 0.1, 0.488, 0.022));
  // Unterseite: nach unten zulaufender Fels, kantig schattiert
  for (let k = 0; k < 4; k++) make('rock' + k, (m) => {
    const rng = TD.random(k * 77 + 3), seg = 8;
    const levels = [[0.49, 0, 0], [0.47, -0.22, 0.05], [0.34, -0.5, 0.1], [0.19, -0.78, 0.1], [0.02, -1.05, 0.05]];
    const rings = levels.map(([r, y, j], l) => Array.from({ length: seg }, (_, s) => {
      const a = (s + 0.5) / seg * Math.PI * 2, square = l < 2 ? 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) : 1.05;
      const q = r * square + (rng() - 0.5) * j * 2;
      return [Math.cos(a) * q, y + (rng() - 0.5) * j, Math.sin(a) * q];
    }));
    for (let l = 0; l + 1 < rings.length; l++) for (let s = 0; s < seg; s++) {
      const a = rings[l][s], b = rings[l][(s + 1) % seg], c = rings[l + 1][s], d = rings[l + 1][(s + 1) % seg];
      for (const t of [[a, b, c], [b, d, c]]) {
        const u = t[1].map((v, q) => v - t[0][q]), w = t[2].map((v, q) => v - t[0][q]);
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], len = Math.hypot(...n) || 1;
        const o = t.map((p) => m.vertex(p, n.map((v) => v / len)));
        m.tri(...o);
      }
    }
  });

  // ---- Schwebende Kerze ----
  make('holder', (m) => m.lathe([[0, -0.34], [0.03, -0.32], [0.05, -0.27], [0.025, -0.22], [0.03, -0.17], [0.09, -0.1], [0.2, -0.05], [0.235, 0], [0.225, 0.015], [0.19, -0.015], [0.1, -0.03], [0.1, 0.06], [0.085, 0.06], [0.085, 0]]));
  make('wax', (m) => {
    m.lathe([[0.075, 0], [0.078, 0.28], [0.07, 0.335], [0.05, 0.345], [0.03, 0.325], [0, 0.32]], { seg: 18 });
    m.lathe([[0.008, 0.31], [0.007, 0.39], [0, 0.395]], { seg: 6, col: INK });
  });
  make('shard', (m) => m.box(0, 0, 0, 0.05, 0.05, 0.05, 0.012));

  TD.MODELS = models;
})();
