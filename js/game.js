// Spielregeln. Diese Datei kennt weder Grafik noch Bedienung.
globalThis.TD = globalThis.TD || {};

(() => {
  const C = TD.CONFIG;
  const { HOLE, BUILD, PATH, KING } = TD.CELL;
  const DIAGONALS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const JUMPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

  const SLIDERS = { rook: TD.DIRS, bishop: DIAGONALS, queen: [...TD.DIRS, ...DIAGONALS] };

  const cell = (map, x, y) => (map.grid[y] === undefined || map.grid[y][x] === undefined ? HOLE : map.grid[y][x]);

  // Gerade Linien bis zum Loch, Rand, König oder zur nächsten eigenen Figur
  function lines(map, pieces, from, dirs) {
    const out = [];
    dirs.forEach(([dx, dy], ray) => {
      for (let x = from.x + dx, y = from.y + dy; ; x += dx, y += dy) {
        const c = cell(map, x, y);
        if (c === HOLE || c === KING) break;
        if (pieces.some((p) => p !== from && p.x === x && p.y === y)) break;
        out.push({ x, y, ray });
      }
    });
    return out;
  }

  // Felder, auf die eine Figur schießt
  TD.attackCells = (map, pieces, piece) => {
    if (SLIDERS[piece.type]) return lines(map, pieces, piece, SLIDERS[piece.type]);
    const offsets = piece.type === 'pawn' ? DIAGONALS : JUMPS;
    return offsets.map(([dx, dy], ray) => ({ x: piece.x + dx, y: piece.y + dy, ray }))
      .filter((c) => cell(map, c.x, c.y) !== HOLE);
  };

  // Freie Bauplätze, auf die eine Figur ziehen darf
  TD.moveCells = (map, pieces, piece) => {
    let cells;
    if (SLIDERS[piece.type]) cells = lines(map, pieces, piece, SLIDERS[piece.type]);
    else {
      const offsets = piece.type === 'pawn' ? TD.DIRS : JUMPS;
      cells = offsets.map(([dx, dy]) => ({ x: piece.x + dx, y: piece.y + dy }));
    }
    return cells.filter((c) => cell(map, c.x, c.y) === BUILD && !pieces.some((p) => p !== piece && p.x === c.x && p.y === c.y));
  };

  TD.Game = class {
    constructor(map, options = {}) {
      this.map = map;
      this.difficulty = options.difficulty || 'normal';
      this.captureAllowed = options.capture !== false;
      this.timed = options.timed !== false;
      this.alarm = options.alarm || 0;
      this.points = map.spec.start;
      this.lives = C.lives;
      this.allowed = map.spec.pieces || Object.keys(C.pieces); // in frühen Leveln fehlen Figuren
      this.wave = 0;
      this.pieces = [];
      this.enemies = [];
      this.arrivals = []; // entstehen mitten im Zug, z. B. aus einem Damestein-Stapel
      this.tally = {};    // für Gegner, die nur gruppenweise Punkte bringen
      this.events = []; // für die Darstellung: Schüsse, Treffer usw.
      this.stats = { kills: 0, captures: 0, moves: 0, leaks: 0 };
      this.nextId = 1;
      this.beginPrep();
    }

    get currentWave() { return this.map.waves[this.wave]; }
    get movesPerWave() { return C.difficulties[this.difficulty].moves + this.map.spec.extraMoves; }
    get toughness() {
      const d = C.difficulties[this.difficulty];
      return this.currentWave.tough * d.tough * d.growth ** this.wave;
    }
    pieceAt(x, y) { return this.pieces.find((p) => p.x === x && p.y === y); }

    beginPrep() {
      this.phase = 'prep';
      this.moves = this.movesPerWave;
      this.prepLeft = this.wave === 0 ? C.firstPrepTime : C.prepTime;
      this.history = [];
      this.pieces.forEach((p) => { p.fresh = false; p.cool = 0; });
    }

    // ---- Vorbereitung ----
    remember() {
      this.history.push({
        points: this.points, moves: this.moves, movesUsed: this.stats.moves,
        pieces: this.pieces.map((p) => ({ ...p })),
      });
    }
    undo() {
      const h = this.phase === 'prep' && this.history.pop();
      if (!h) return false;
      this.points = h.points; this.moves = h.moves; this.pieces = h.pieces;
      this.stats.moves = h.movesUsed;
      return true;
    }

    canBuy(type) {
      const { cost, max = Infinity } = C.pieces[type];
      return this.phase === 'prep' && this.points >= cost && this.allowed.includes(type) && this.pieces.filter((p) => p.type === type).length < max;
    }
    canPlace(type, x, y) {
      return this.canBuy(type)
        && cell(this.map, x, y) === BUILD && !this.pieceAt(x, y);
    }
    place(type, x, y) {
      if (!this.canPlace(type, x, y)) return null;
      this.remember();
      this.points -= C.pieces[type].cost;
      const piece = { id: this.nextId++, type, x, y, cool: 0, kills: 0, fresh: true, level: 1, spent: C.pieces[type].cost };
      this.pieces.push(piece);
      return piece;
    }

    sellValue(piece) {
      return piece.fresh ? piece.spent : Math.ceil(piece.spent / 2);
    }

    // Nächste Verbesserung: { cost, level } oder { cost, to: [Figuren] }, sonst null
    nextUpgrade(piece) {
      const level = piece.level + 1, { promotion, price } = C.upgrades;
      if (piece.type === promotion.from && level === promotion.level) {
        const to = promotion.to.filter((t) => this.allowed.includes(t));
        return to.length ? { cost: promotion.cost, to } : null;
      }
      return price[level] ? { cost: price[level] * C.pieces[piece.type].cost, level } : null;
    }
    upgrade(piece, to) {
      const next = this.nextUpgrade(piece);
      if (this.phase !== 'prep' || !next || this.points < next.cost || !this.pieces.includes(piece)) return false;
      if (next.to && !next.to.includes(to)) return false;
      this.remember();
      this.points -= next.cost;
      piece.spent += next.cost;
      if (next.to) { piece.type = to; piece.level = 1; } else piece.level = next.level;
      this.events.push({ kind: 'upgrade', at: { x: piece.x, y: piece.y } });
      return true;
    }
    sell(piece) {
      if (this.phase !== 'prep' || !this.pieces.includes(piece)) return false;
      this.remember();
      this.points += this.sellValue(piece);
      this.pieces = this.pieces.filter((p) => p !== piece);
      return true;
    }

    get earlyBonus() {
      return this.timed ? Math.floor(Math.min(this.prepLeft, C.prepTime) / C.earlyBonusEvery) : 0;
    }
    startWave() {
      if (this.phase !== 'prep') return 0;
      const bonus = this.earlyBonus;
      this.points += bonus;
      this.phase = 'wave';
      this.time = -this.alarm;
      this.history = [];
      this.queue = [...this.currentWave.spawns];
      return bonus;
    }

    // ---- Züge (vor und während der Welle) ----
    canMove() { return this.moves > 0 && (this.phase === 'prep' || this.phase === 'wave'); }
    moveTargets(piece) { return this.canMove() ? TD.moveCells(this.map, this.pieces, piece) : []; }
    move(piece, x, y) {
      if (!this.moveTargets(piece).some((c) => c.x === x && c.y === y)) return false;
      if (this.phase === 'prep') this.remember();
      piece.x = x; piece.y = y;
      this.moves--; this.stats.moves++;
      return true;
    }

    // Schlagzug: Gegner in Reichweite vom Brett fegen, Figur kehrt zurück
    captureTargets(piece) {
      if (!this.captureAllowed || this.phase !== 'wave' || !this.canMove()) return [];
      const cells = TD.attackCells(this.map, this.pieces, piece);
      return this.enemies.filter((e) => !(e.air > 0)).filter((e) => { const p = this.cellOf(e); return cells.some((c) => c.x === p.x && c.y === p.y); });
    }
    capture(piece, enemy) {
      if (!this.captureTargets(piece).includes(enemy)) return false;
      this.moves--; this.stats.moves++; this.stats.captures++;
      this.events.push({ kind: 'capture', piece, to: this.positionOf(enemy) });
      enemy.swept = true; // ein Stapel zerfällt dann nicht
      const { boss } = C.enemies[enemy.type];
      this.hurt(enemy, boss ? Math.ceil(enemy.maxHp * C.bossCapture) : enemy.hp, piece);
      this.settle();
      return true;
    }

    // ---- Gegner ----
    routeOf(e) { return this.map.routes[e.route].cells; }
    cellOf(e) { const c = this.routeOf(e)[Math.max(0, Math.round(e.dist))]; return { x: c[0], y: c[1] }; }
    positionOf(e) {
      const cells = this.routeOf(e);
      const d = Math.max(0, Math.min(e.dist, cells.length - 1));
      const i = Math.floor(d), a = cells[i], b = cells[Math.min(i + 1, cells.length - 1)];
      return { x: a[0] + (b[0] - a[0]) * (d - i), y: a[1] + (b[1] - a[1]) * (d - i) };
    }
    remaining(e) { return this.routeOf(e).length - 1 - e.dist; }

    hurt(enemy, amount, piece) {
      if (enemy.hp <= 0 || enemy.air > 0) return;
      enemy.hp -= amount * (C.enemies[enemy.type].armor?.[piece?.type] ?? 1);
      enemy.flash = 1;
      if (enemy.hp <= 0) {
        const spec = C.enemies[enemy.type];
        let loot = spec.loot;
        if (spec.lootEvery) {
          this.tally[enemy.type] = (this.tally[enemy.type] || 0) + 1;
          if (this.tally[enemy.type] % spec.lootEvery) loot = 0;
        }
        if (spec.splits) {
          const part = C.enemies[spec.splits];
          if (enemy.swept) loot += 2 * part.loot;
          else for (const shift of [-0.25, 0.25]) this.arrivals.push(this.create(spec.splits, enemy.route, Math.max(0, enemy.dist + shift)));
        }
        this.points += loot;
        this.stats.kills++;
        if (piece) piece.kills++;
        this.events.push({ kind: 'death', type: enemy.type, at: this.positionOf(enemy), loot });
        // Dominosteine reißen ihren Hintermann mit
        if (spec.topple) {
          const next = this.enemies.find((e) => e.hp > 0 && e.unit === enemy.unit && e.order === enemy.order + 1 && e.type === enemy.type);
          if (next) {
            this.events.push({ kind: 'topple', from: this.positionOf(enemy), to: this.positionOf(next) });
            this.hurt(next, Math.ceil(next.maxHp * spec.topple), piece);
          }
        }
      }
    }

    // Vorrücken samt Sonderfähigkeiten der Bosse
    advance(e, dt) {
      const { speed, leap, summon } = C.enemies[e.type];
      e.clock = (e.clock || 0) + dt;
      if (e.air > 0) { e.dist += leap.cells / leap.time * Math.min(dt, e.air); e.air -= dt; return; }
      e.dist += speed * dt;
      if (leap && e.clock >= leap.every && this.remaining(e) > leap.cells + 1) { e.clock = 0; e.air = leap.time; this.events.push({ kind: 'leap', at: this.positionOf(e) }); }
      if (summon && e.clock >= summon.every && this.enemies.length < 40) {
        e.clock = 0;
        const type = summon.types[(e.calls = (e.calls || 0) + 1) % summon.types.length];
        for (let k = 0; k < summon.count; k++) this.arrivals.push(this.create(type, e.route, Math.max(0, e.dist - 0.5 + k * 0.9)));
        this.events.push({ kind: 'summon', at: this.positionOf(e) });
      }
    }

    create(type, route, dist = 0, extra = {}) {
      const hp = Math.max(1, Math.round(C.enemies[type].hp * this.toughness));
      return { id: this.nextId++, type, route, dist, hp, maxHp: hp, flash: 0, ...extra };
    }
    // Besiegte entfernen, neu Entstandene aufnehmen
    settle() {
      this.enemies = this.enemies.filter((e) => e.hp > 0).concat(this.arrivals);
      this.arrivals = [];
    }

    shoot(piece) {
      const spec = C.pieces[piece.type], dmg = spec.dmg * piece.level;
      const cells = TD.attackCells(this.map, this.pieces, piece);
      const inRange = [];
      for (const e of this.enemies) {
        if (e.hp <= 0 || e.air > 0) continue;
        const p = this.cellOf(e);
        const hit = cells.find((c) => c.x === p.x && c.y === p.y);
        if (hit) inRange.push({ e, p, ray: hit.ray });
      }
      if (!inRange.length) return false;
      // Ziel: wer dem König am nächsten ist
      const target = inRange.reduce((a, b) => (this.remaining(b.e) < this.remaining(a.e) ? b : a));
      let end = this.positionOf(target.e);
      if (spec.pierce) {
        const lane = cells.filter((c) => c.ray === target.ray);
        end = lane[lane.length - 1];
        inRange.filter((h) => h.ray === target.ray).forEach((h) => this.hurt(h.e, dmg, piece));
      } else {
        if (spec.splash) {
          for (const e of this.enemies) {
            if (e === target.e || e.hp <= 0) continue;
            const p = this.cellOf(e);
            if (Math.max(Math.abs(p.x - target.p.x), Math.abs(p.y - target.p.y)) <= 1) this.hurt(e, spec.splash * piece.level, piece);
          }
        }
        this.hurt(target.e, dmg, piece);
      }
      this.events.push({ kind: 'shot', type: piece.type, piece, to: end });
      return true;
    }

    // ---- Zeit ----
    step(dt) {
      if (this.phase === 'prep') {
        if (this.timed) {
          this.prepLeft = Math.max(0, this.prepLeft - dt);
          if (this.prepLeft === 0) this.startWave();
        }
        return;
      }
      if (this.phase !== 'wave') return;

      this.time += dt;
      while (this.queue.length && this.queue[0].t <= this.time) {
        const s = this.queue.shift();
        this.enemies.push(this.create(s.type, s.route, 0, { unit: s.unit, order: s.order }));
      }

      for (const e of this.enemies) {
        this.advance(e, dt);
        e.flash = Math.max(0, e.flash - dt * 5);
        if (this.remaining(e) <= 0.4) {
          e.hp = 0;
          this.lives = Math.max(0, this.lives - C.enemies[e.type].harm);
          this.stats.leaks++;
          this.events.push({ kind: 'leak', at: this.positionOf(e) });
        }
      }
      this.settle();
      if (this.lives === 0) { this.phase = 'lost'; return; }

      for (const p of this.pieces) {
        p.cool -= dt;
        if (p.cool <= 0) p.cool = this.shoot(p) ? C.pieces[p.type].rate : 0;
      }
      this.settle();

      if (!this.queue.length && !this.enemies.length) {
        this.wave++;
        if (this.wave >= this.map.waves.length && this.map.extend) this.map.extend();
        if (this.wave >= this.map.waves.length) { this.wave--; this.phase = 'won'; } else this.beginPrep();
      }
    }
  };

  // ---- Simulierter Spieler: prüft Karten und hilft beim Abstimmen der Werte ----
  const POWER = { pawn: 1, knight: 2 * 1.35, bishop: 2.5, rook: 2 * 1.4, queen: 4 };

  function coverage(game, piece, weights) {
    let sum = 0;
    for (const c of TD.attackCells(game.map, game.pieces, piece)) sum += weights.get(c.y * 100 + c.x) || 0;
    return sum * POWER[piece.type] * (piece.level || 1);
  }

  function routeWeights(game, others) {
    const weights = new Map();
    game.map.routes.forEach((r, i) => {
      const w = game.currentWave.routes.includes(i) ? 1 : others;
      r.cells.slice(0, -1).forEach(([x, y]) => { const k = y * 100 + x; weights.set(k, Math.max(w, weights.get(k) || 0)); });
    });
    return weights;
  }

  TD.simulate = (map, { difficulty = 'normal', useMoves = true, upgrades = 'mix', until = Infinity } = {}) => {
    const game = new TD.Game(map, { difficulty, timed: false });
    const cells = [];
    map.grid.forEach((row, y) => row.forEach((c, x) => { if (c === BUILD) cells.push({ x, y }); }));

    while (game.phase === 'prep' && game.wave < until) {
      const weights = routeWeights(game, 0.3);
      for (;;) {
        let best = null;
        for (const type of game.allowed) {
          const { cost } = C.pieces[type];
          if (!game.canBuy(type)) continue;
          for (const c of cells) {
            if (game.pieceAt(c.x, c.y)) continue;
            const score = coverage(game, { type, ...c }, weights) / cost;
            if (score > 0 && (!best || score > best.score)) best = { type, c, score };
          }
        }
        // Lohnt sich eine Verbesserung mehr als eine neue Figur? ('mix', 'none', 'first')
        if (upgrades !== 'none') {
          if (upgrades === 'first' && game.pieces.length > 3) best = null;
          for (const p of game.pieces) {
            const next = game.nextUpgrade(p);
            if (!next || next.cost > game.points) continue;
            const now = coverage(game, p, weights);
            for (const to of next.to || [p.type]) {
              const score = (coverage(game, { ...p, type: to, level: next.level || 1 }, weights) - now) / next.cost;
              if (score > 0 && (!best || score > best.score)) best = { p, to, score };
            }
          }
        }
        if (!best) break;
        if (best.p) game.upgrade(best.p, best.to);
        else game.place(best.type, best.c.x, best.c.y);
      }
      if (useMoves) {
        const active = routeWeights(game, 0);
        while (game.moves > 1) { // ein Zug bleibt für den Notfall
          let best = null;
          for (const p of game.pieces) {
            const now = coverage(game, p, active);
            for (const c of game.moveTargets(p)) {
              const others = game.pieces;
              game.pieces = others.filter((q) => q !== p);
              const gain = coverage(game, { ...p, x: c.x, y: c.y }, active) - now;
              game.pieces = others;
              if (gain > 0.9 && (!best || gain > best.gain)) best = { p, c, gain };
            }
          }
          if (!best) break;
          game.move(best.p, best.c.x, best.c.y);
        }
      }
      game.startWave();
      while (game.phase === 'wave') {
        game.step(0.1);
        game.events.length = 0;
        // Schlagzug als Notbremse kurz vor dem König
        const danger = useMoves && game.canMove() && game.enemies.find((e) => game.remaining(e) < 3);
        const hero = danger && game.pieces.find((p) => game.captureTargets(p).includes(danger));
        if (hero) game.capture(hero, danger);
      }
    }
    return game;
  };
})();
