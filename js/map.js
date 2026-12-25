// Zufallskarten: Weg mit Eingängen und Abzweigungen, Bauplätze und Löcher.
globalThis.TD = globalThis.TD || {};

(() => {
  const HOLE = 0, BUILD = 1, PATH = 2, KING = 3;
  TD.CELL = { HOLE, BUILD, PATH, KING };
  TD.DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

  // Reproduzierbarer Zufall: gleicher Startwert, gleiche Karte
  TD.random = (seed) => {
    let a = seed >>> 0;
    const next = () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.int = (n) => Math.floor(next() * n);
    next.pick = (list) => list[next.int(list.length)];
    next.shuffle = (list) => {
      for (let i = list.length - 1; i > 0; i--) {
        const j = next.int(i + 1);
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    };
    return next;
  };

  // ---- Karten-Code, z. B. "M-7K3FQ" ----
  const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const CODE_LENGTH = 5;
  TD.SEED_MAX = ALPHABET.length ** CODE_LENGTH;
  TD.toCode = (size, seed) => {
    let s = '';
    for (let i = 0; i < CODE_LENGTH; i++) { s = ALPHABET[seed % 32] + s; seed = Math.floor(seed / 32); }
    return `${size}-${s}`;
  };
  TD.fromCode = (code) => {
    const m = /^([SML])-?([2-9A-HJ-NP-Z]{5})$/.exec(String(code).trim().toUpperCase());
    if (!m) return null;
    return { size: m[1], seed: [...m[2]].reduce((v, c) => v * 32 + ALPHABET.indexOf(c), 0) };
  };

  // Stützlinien mit unregelmäßigen Abständen. Dazwischen bleibt immer Platz.
  function axis(rng, n) {
    const list = [rng.int(2)];
    for (;;) {
      const next = list[list.length - 1] + rng.pick([2, 3, 3, 4]);
      if (next > n - 1) return list;
      list.push(next);
    }
  }

  function tryMap(rng, spec) {
    const { n } = spec;
    const xs = axis(rng, n), ys = axis(rng, n);
    const W = xs.length, H = ys.length;
    const id = (i, j) => j * W + i;
    const pos = (k) => [k % W, Math.floor(k / W)];
    const neighbours = (k) => {
      const [i, j] = pos(k);
      return TD.DIRS.map(([dx, dy]) => [i + dx, j + dy])
        .filter(([a, b]) => a >= 0 && b >= 0 && a < W && b < H).map(([a, b]) => id(a, b));
    };
    const isEdge = (k) => { const [i, j] = pos(k); return i === 0 || j === 0 || i === W - 1 || j === H - 1; };
    const steps = (a, b) => {
      const [i, j] = pos(a), [k, l] = pos(b);
      return Math.abs(xs[i] - xs[k]) + Math.abs(ys[j] - ys[l]);
    };
    const length = (nodes) => nodes.slice(1).reduce((s, k, i) => s + steps(nodes[i], k), 1);

    const used = new Set();
    const next = new Map();
    const link = (nodes) => {
      nodes.forEach((k) => { used.add(k); if (!next.has(k)) next.set(k, new Set()); });
      for (let i = 0; i + 1 < nodes.length; i++) next.get(nodes[i]).add(nodes[i + 1]);
    };

    // Zufallsweg durch freie Knoten, bis goal(k) zutrifft
    const walk = (start, goal) => {
      const nodes = [start], seen = new Set(nodes);
      let last = -1;
      for (;;) {
        const here = nodes[nodes.length - 1];
        const options = neighbours(here).filter((k) => !seen.has(k) && (!used.has(k) || (nodes.length > 1 && goal(k))));
        if (!options.length) return null;
        const straight = options.find((k) => k - here === last);
        const k = straight !== undefined && rng() < 0.45 ? straight : rng.pick(options);
        last = k - here;
        nodes.push(k); seen.add(k);
        if (goal(k)) return nodes;
      }
    };

    const all = Array.from({ length: W * H }, (_, k) => k);
    const king = rng.pick(all);
    const edges = all.filter((k) => isEdge(k) && k !== king);

    // Hauptweg
    let main = null;
    for (let t = 0; t < 300 && !main; t++) {
      const candidate = walk(rng.pick(edges), (k) => k === king);
      if (candidate && length(candidate) >= spec.path[0] && length(candidate) <= spec.path[1]) main = candidate;
    }
    if (!main) return null;
    link(main);
    const starts = [main[0]];

    // Weitere Eingänge, die in das bestehende Netz münden
    for (let t = 0; t < 200 && starts.length < spec.entries; t++) {
      const free = edges.filter((k) => !used.has(k));
      if (!free.length) break;
      // Erst kurz vor dem König einmünden: sonst reicht es, das Endstück zu sichern
      const late = (k) => k === king || (main.includes(k) && length(main.slice(main.indexOf(k))) <= length(main) * 0.3);
      const branch = walk(rng.pick(free), (k) => used.has(k) && !starts.includes(k) && (t > 150 || late(k)));
      if (branch && branch.length >= 2 && length(branch) >= 4) { link(branch); starts.push(branch[0]); }
    }
    if (starts.length < Math.min(2, spec.entries)) return null;

    // Abzweigungen, die weiter vorn wieder einmünden (nie im Kreis)
    const reaches = (a, b, seen = new Set()) => {
      if (a === b) return true;
      seen.add(a);
      return [...next.get(a)].some((k) => !seen.has(k) && reaches(k, b, seen));
    };
    let forks = 0;
    for (let t = 0; t < 120 && forks < spec.forks; t++) {
      const from = rng.pick([...used].filter((k) => k !== king));
      const branch = walk(from, (k) => used.has(k) && k !== from && reaches(from, k));
      if (branch && branch.length >= 3 && next.get(from).size < 2) { link(branch); forks++; }
    }

    // ---- auf Felder übertragen ----
    const grid = Array.from({ length: n }, () => new Array(n).fill(-1));
    const cellsBetween = (a, b) => {
      const [i, j] = pos(a), [k, l] = pos(b);
      const dx = Math.sign(xs[k] - xs[i]), dy = Math.sign(ys[l] - ys[j]);
      const out = [];
      for (let x = xs[i], y = ys[j]; x !== xs[k] || y !== ys[l];) { x += dx; y += dy; out.push([x, y]); }
      return out;
    };
    // Eingang bis zum Brettrand verlängern
    const lead = (k) => {
      const [i, j] = pos(k), x = xs[i], y = ys[j], out = [];
      if (i === 0) for (let a = 0; a < x; a++) out.push([a, y]);
      else if (i === W - 1) for (let a = n - 1; a > x; a--) out.push([a, y]);
      else if (j === 0) for (let b = 0; b < y; b++) out.push([x, b]);
      else for (let b = n - 1; b > y; b--) out.push([x, b]);
      return [...out, [x, y]];
    };

    const routes = [];
    const collect = (entry, k, cells) => {
      if (k === king) { routes.push({ entry, cells }); return; }
      for (const m of next.get(k)) collect(entry, m, [...cells, ...cellsBetween(k, m)]);
    };
    starts.forEach((s, entry) => collect(entry, s, lead(s)));
    routes.forEach((r) => r.cells.forEach(([x, y]) => { grid[y][x] = PATH; }));
    const [ki, kj] = pos(king);
    const kingCell = [xs[ki], ys[kj]];
    grid[kingCell[1]][kingCell[0]] = KING;

    // ---- Löcher in Gruppen, damit Inseln entstehen ----
    const blobs = Array.from({ length: Math.round(n * n / 16) }, () => [rng() * n, rng() * n, 0.8 + rng() * 1.3]);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (grid[y][x] !== -1) continue;
      const inBlob = blobs.some(([a, b, r]) => (a - x) ** 2 + (b - y) ** 2 < r * r);
      grid[y][x] = inBlob || rng() < 0.07 ? HOLE : BUILD;
    }

    return {
      n, grid, routes, king: kingCell, forks,
      entries: starts.map((_, e) => routes.find((r) => r.entry === e).cells[0]),
    };
  }

  // Regeln, die jede Karte erfüllen muss
  function isFair(map) {
    const { n, grid } = map;
    let nearPath = 0, pathCount = 0, build = 0, lanes = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (grid[y][x] === PATH) pathCount++;
      if (grid[y][x] !== BUILD) continue;
      build++;
      let near = false;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (grid[y + b]?.[x + a] === PATH) near = true;
      if (near) nearPath++;
      const covered = TD.attackCells(map, [], { type: 'rook', x, y }).filter((c) => grid[c.y][c.x] === PATH);
      if (covered.length >= Math.min(6, n * 0.5)) lanes++;
    }
    return nearPath >= pathCount * 0.75 && build >= n * n * 0.3 && (lanes >= 2 || (map.spec.pieces && !map.spec.pieces.includes('rook')));
  }

  // size: 'S', 'M', 'L' fürs freie Spiel. Kampagne und Endlosmodus geben ein eigenes spec mit.
  // tested: Nummer eines bereits geprüften Versuchs, spart die Prüfung
  TD.generateMap = (seed, size, spec = TD.CONFIG.sizes[size], tested = -1) => {
    let fallback = null, good = null;
    const begin = Date.now();
    for (let attempt = Math.max(0, tested); attempt < 400; attempt++) {
      const map = tryMap(TD.random(seed * 31 + attempt * 7919 + size.charCodeAt(0)), spec);
      if (!map) continue;
      map.spec = spec;
      if (!isFair(map)) continue;
      Object.assign(map, { seed, size, code: TD.toCode(size, seed), attempt });
      const next = waveMaker(map);
      map.waves = Array.from({ length: Math.min(spec.waves, 8) }, () => next());
      // Endlosmodus: weitere Wellen erst bei Bedarf
      if (spec.waves === Infinity) map.extend = () => map.waves.push(next());
      if (tested >= 0) return map;
      fallback = fallback || map;
      // Ein simulierter Spieler muss die Karte auf "normal" und "leicht" schaffen können. "schwer" bleibt ohne Garantie.
      const passes = (difficulty) => TD.simulate(map, { difficulty, until: spec.waves === Infinity ? 6 : Infinity }).phase !== 'lost';
      const normal = passes('normal'), easy = passes('leicht');
      if (normal && easy) return map;
      // Langsame Geräte: ohne Karten-Code nach vier Sekunden mit "leicht" zufrieden sein
      if (easy) good = good || map;
      if (!TD.CONFIG.sizes[size] && good && Date.now() - begin > 4000) return good;
    }
    return good || fallback;
  };

  // ---- Angriffswellen ----
  function waveMaker(map) {
    const rng = TD.random(map.seed * 17 + map.attempt + 5);
    const { spec, routes } = map;
    const enemies = TD.CONFIG.enemies;
    // Jede Welle führt eine neue Gegnerart ein, die Reihenfolge ist je Karte anders
    // In der Kampagne kommt zuerst, was im Level neu ist
    const { debut, finale } = spec;
    const arrivals = ['cone', ...rng.shuffle((spec.enemies || ['go', 'die', 'stack', 'domino']).filter((t) => t !== 'cone' && t !== debut))];
    if (debut) arrivals.splice(1, 0, debut);
    let previous = [], w = -1;
    return () => {
      w++;
      const late = spec.waves === Infinity ? Math.min(1, w / 7) : w / Math.max(1, spec.waves - 1);
      const last = w === spec.waves - 1;
      const boss = last ? finale?.boss : spec.waves === Infinity && w % 5 === 4 ? ['tower', 'blackKnight', 'blackRook', 'blackQueen'][Math.floor(w / 5) % 4] : null;
      const count = Math.min(routes.length, spec.maxRoutes, late < 0.35 ? 1 : late < 0.75 ? 2 : spec.maxRoutes);
      // Möglichst andere Wege als in der letzten Welle
      const order = rng.shuffle(routes.map((_, i) => i))
        .sort((a, b) => previous.includes(a) - previous.includes(b));
      const chosen = [];
      for (const r of order) {
        if (chosen.length === count) break;
        if (!chosen.some((c) => routes[c].entry === routes[r].entry)) chosen.push(r);
      }
      for (const r of order) if (chosen.length < count && !chosen.includes(r)) chosen.push(r);
      previous = chosen;

      let budget = spec.budget * spec.growth ** w * (boss ? 0.6 : 1);
      const known = arrivals.slice(0, w + 1), newest = arrivals[w];
      // Höchstens vier Arten je Welle, damit sie überschaubar bleibt
      const others = rng.shuffle(known.filter((t) => t !== newest && t !== 'cone')).slice(0, newest ? 2 : 3);
      const only = last && finale?.only;
      const mix = only ? [only] : ['cone', 'cone', ...others, ...(newest && newest !== 'cone' ? [newest, newest] : [])];
      const units = !only && newest && newest !== 'cone' ? [newest] : [];
      budget -= units.reduce((sum, t) => sum + enemies[t].weight, 0);
      while (budget > 0) {
        const type = rng.pick(mix);
        budget -= enemies[type].weight;
        units.push(type);
      }
      rng.shuffle(units);
      // Kleine Pausen nach jeder sechsten Einheit
      const gap = Math.min(2, TD.CONFIG.spawnTime / units.length) * chosen.length;
      const clock = chosen.map((_, i) => i * 1.5);
      const spawns = [];
      units.forEach((type, i) => {
        const lane = i % chosen.length, { group = 1, spacing = 0 } = enemies[type];
        for (let k = 0; k < group; k++) spawns.push({ t: clock[lane] + k * spacing, type, route: chosen[lane], unit: i, order: k });
        const rest = Math.floor(i / chosen.length) % 6 === 5;
        clock[lane] += Math.max(gap * (0.7 + rng() * 0.3), group * spacing + 0.3) * (rest ? 2.2 : 1);
      });
      if (boss) spawns.push({ t: clock[0] * 0.35, type: boss, route: chosen[0], unit: -1, order: 0 });
      spawns.sort((a, b) => a.t - b.t);
      return { routes: chosen, spawns, tough: spec.tough ** w, boss, newest: boss || (w && (!spec.enemies || newest === debut) ? newest : undefined) };
    };
  }
})();
