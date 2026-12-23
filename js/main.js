// Bedienung: Menü, Kaufleiste, Maus, Finger und Tastatur.
{
  const C = TD.CONFIG;
  const { BUILD } = TD.CELL;
  const $ = (id) => document.getElementById(id);
  const mini = $('mini');
  const view = TD.createRenderer($('board'), mini);
  const canvas = view.board;

  let map, game;
  let selection = null;   // { shop: 'pawn' } oder { piece }
  let ghost = null;       // Vorschau-Feld
  let speed = 1, paused = true, ended = false;
  let hintTimer = 0;
  const settings = { size: 'S', difficulty: 'normal', timed: true, capture: true, captureLearned: false, upgradeLearned: false, effects: 80, music: 50, muted: false };
  const sound = new TD.Sound();
  let lastTick = 0;
  let nextHint = '';      // Hinweis, der auf den aktuellen folgt
  let lesson = null;      // Anleitung zum ersten Schlagzug: { piece, left }
  let lessonShown = false; // höchstens einmal pro Partie

  try { Object.assign(settings, JSON.parse(localStorage.getItem('tdc-settings') || '{}')); } catch { /* Speicher nicht verfügbar */ }
  if (!C.sizes[settings.size]) settings.size = 'S';
  if (!C.difficulties[settings.difficulty]) settings.difficulty = 'normal';
  const saveSettings = () => { try { localStorage.setItem('tdc-settings', JSON.stringify(settings)); } catch { /* egal */ } };

  // Fortschritt: Sterne je Level und beste Wellenzahl im Endlosmodus je Schwierigkeit
  const progress = { stars: {}, endless: {} };
  try {
    const saved = JSON.parse(localStorage.getItem('tdc-progress') || '{}');
    for (const key of ['stars', 'endless']) if (saved[key] && typeof saved[key] === 'object') Object.assign(progress[key], saved[key]);
  } catch { /* Speicher nicht verfügbar */ }
  const saveProgress = () => { try { localStorage.setItem('tdc-progress', JSON.stringify(progress)); } catch { /* egal */ } };
  const openAll = location.hash === '#alle-level'; // zum Testen: alles freigeschaltet
  const unlocked = (n) => openAll || n === 1 || progress.stars[n - 1] > 0;
  const nextLevel = () => { let n = 1; while (n < TD.LEVELS.length && progress.stars[n] > 0) n++; return n; };
  const finished = () => openAll || progress.stars[TD.LEVELS.length] > 0;

  // ---- Ton ----
  const applySound = () => {
    sound.setVolumes({ effects: settings.effects / 100, music: settings.music / 100, muted: settings.muted });
    $('sound').textContent = settings.muted ? 'Ton aus' : 'Ton an';
    $('sound').setAttribute('aria-pressed', String(!settings.muted));
    $('sound-on').checked = !settings.muted;
  };
  const toggleSound = () => { settings.muted = !settings.muted; saveSettings(); applySound(); sound.play('click'); };
  for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, () => sound.unlock(), true);
  $('sound-on').addEventListener('change', toggleSound);
  for (const key of ['effects', 'music']) {
    $('vol-' + key).value = settings[key];
    $('vol-' + key).addEventListener('input', (e) => { settings[key] = Number(e.target.value); saveSettings(); applySound(); });
  }
  $('vol-effects').addEventListener('change', () => sound.play('place', { type: 'rook' }));
  // Stereolage nach Bildschirmposition, Entferntes leiser
  const placed = (p) => {
    const s = view.toScreen(p.x, p.y), side = (s.x / view.w - 0.5) * 2, off = Math.max(0, Math.abs(side) - 1, s.y < 0 ? -s.y / view.h : s.y / view.h - 1);
    return { pan: side * 0.7, vol: Math.max(0.25, 1 - off) };
  };
  function hear(events) {
    for (const e of events) {
      if (e.kind === 'shot') sound.play(e.type, { ...placed(e.piece), level: e.piece.level });
      else if (e.kind === 'death') sound.play(C.enemies[e.type].boss ? 'boss' : 'death', { ...placed(e.at), type: e.type });
      else if (e.kind === 'leap' || e.kind === 'summon') sound.play(e.kind, placed(e.at));
      else if (e.kind === 'topple') sound.play('topple', placed(e.to));
      else if (e.kind === 'capture') sound.play('capture', placed(e.to));
      else if (e.kind === 'leak') sound.play('leak', placed(e.at));
    }
  }

  // ---- Partie ----
  // mode: { kind: 'free', size } | { kind: 'campaign', level } | { kind: 'endless' }
  let mode = { kind: 'free', size: settings.size }, bossSeen = null;
  function loadMap(next, seed) {
    mode = next;
    map = mode.kind === 'campaign' ? TD.generateLevel(mode.level, seed)
      : mode.kind === 'endless' ? TD.generateMap(seed ?? randomSeed(), 'E', C.endless)
        : TD.generateMap(seed ?? randomSeed(), mode.size);
    newGame();
  }
  function newGame() {
    // Im Endlosmodus kommen Wellen hinzu, ein Neustart beginnt wieder mit denselben
    game = new TD.Game(map, { ...settings, alarm: C.alarmTime });
    bossSeen = null;
    $('hud').dataset.cards = game.allowed.length;
    for (const type of Object.keys(C.pieces)) $('buy-' + type).hidden = !game.allowed.includes(type);
    view.effects = [];
    selection = null; ghost = null; ended = false; speed = 1;
    lesson = null; lessonShown = false; nextHint = '';
    hint('');
    measure();
    view.fit(map.n);
    refresh();
  }
  // Große Karten zu prüfen dauert auf dem Handy einen Moment
  function loadWithNotice(button, next, seed, done) {
    const label = button.innerHTML;
    button.textContent = 'Karte wird erzeugt …'; button.disabled = true;
    setTimeout(() => {
      loadMap(next, seed);
      button.innerHTML = label; button.disabled = false;
      done();
    }, 40);
  }
  const randomSeed = () => Math.floor(Math.random() * TD.SEED_MAX);

  function measure() {
    // Die Figurenauswahl steht im Querformat des Handys am linken Rand
    const beside = innerHeight <= 460;
    view.insets.top = $('top').offsetHeight + 6;
    view.insets.bottom = beside ? 12 : $('bottom').offsetHeight + 6;
    view.resize();
  }

  // ---- Oberfläche ----
  function hint(text, seconds = 2.5) { $('hint').textContent = text; $('hint').hidden = !text; hintTimer = seconds; }

  $('shop').innerHTML = Object.entries(C.pieces).map(([type, p], i) => `
    <button class="card" id="buy-${type}" data-type="${type}" aria-pressed="false" aria-label="${p.name}, ${p.cost} Punkte" title="${p.text} (Taste ${i + 1})">
      <canvas width="112" height="128"></canvas><span><b>${p.name}</b><i>${p.cost}<em> ${p.cost === 1 ? 'Punkt' : 'Punkte'}</em></i></span>
    </button>`).join('');
  document.querySelectorAll('.card').forEach((b) => {
    view.icon(b.querySelector('canvas'), b.dataset.type);
    b.addEventListener('click', () => chooseShop(b.dataset.type));
  });

  const compact = matchMedia('(max-width: 700px), (max-height: 460px)');
  function setText(id, value) { const el = $(id); if (el.textContent !== value) el.textContent = value; }

  function refresh() {
    const prep = game.phase === 'prep', wave = game.currentWave;
    setText('s-lives', String(game.lives));
    setText('s-points', TD.formatPoints(game.points));
    setText('s-moves', String(game.moves));
    setText('s-wave', map.extend ? String(game.wave + 1) : `${game.wave + 1}/${map.waves.length}`);
    for (const [type, p] of Object.entries(C.pieces)) {
      const b = $('buy-' + type);
      b.disabled = !game.canBuy(type);
      b.setAttribute('aria-pressed', String(selection?.shop === type));
    }
    $('undo').disabled = !prep || !game.history.length;
    if (prep) {
      setText('go-main', compact.matches ? 'Start' : 'Welle starten');
      const bonus = game.earlyBonus;
      setText('go-sub', game.timed ? `${Math.ceil(game.prepLeft)} s${bonus ? (compact.matches ? ` · +${bonus}` : `, jetzt +${bonus}`) : ''}` : compact.matches ? '' : 'ohne Zeitlimit');
    } else {
      setText('go-main', compact.matches ? `${speed}×` : `Tempo ${speed}×`);
      setText('go-sub', slow() || lesson ? 'Zeitlupe' : `noch ${game.queue ? game.queue.length + game.enemies.length : 0} Gegner`);
    }
    $('go').classList.toggle('urgent', prep && game.timed && game.prepLeft <= 10);

    // Infozeile; auf dem Handy erscheint sie nur, wenn etwas gewählt ist
    Object.assign($('hud').dataset, { phase: game.phase, chosen: selection?.piece ? 'piece' : selection?.shop && !ghost ? 'shop' : '' });
    const p = selection?.piece;
    $('sell').hidden = !(p && prep);
    showUpgrades(prep ? p : null);
    if (p) {
      setText('info', `${C.pieces[p.type].name}, Stufe ${p.level}: Schaden ${C.pieces[p.type].dmg * p.level}, ${p.kills} besiegt. ${game.canMove()
        ? (prep ? '' : game.captureAllowed ? (game.captureTargets(p).length ? 'Gegner mit gelbem Pfeil antippen zum Schlagen.' : 'Ziehen, oder auf einen Gegner in Reichweite warten.') : 'Grünes Feld wählen zum Ziehen.')
        : 'Keine Züge mehr in dieser Welle.'}`);
      setText('sell', `Verkaufen +${game.sellValue(p)}`);
    } else if (selection?.shop) setText('info', `${C.pieces[selection.shop].name}: ${C.pieces[selection.shop].text}. Bauplatz wählen.`);
    else if (prep) {
      const count = {};
      for (const s of wave.spawns) count[s.type] = (count[s.type] || 0) + 1;
      setText('info', `Nächste Welle: ${TD.describe(count)}${game.toughness > 1.04 ? `, Zähigkeit ×${game.toughness.toFixed(1).replace('.', ',')}` : ''}`);
    } else setText('info', game.canMove() ? 'Figur antippen für Zeitlupe und einen Zug. Gelber Ring: kann schlagen.' : game.phase === 'wave' ? 'Alle Züge verbraucht.' : '');
  }

  // Knöpfe zum Verbessern, beim Bauern der Stufe 2 zum Umwandeln
  function showUpgrades(piece) {
    const next = piece && game.nextUpgrade(piece);
    const list = !next ? [] : next.to
      ? next.to.map((to) => [to, `Zum ${C.pieces[to].name} −${next.cost}`])
      : [['', `Stufe ${next.level}: Schaden ${C.pieces[piece.type].dmg * next.level} −${next.cost}`]];
    ['up-a', 'up-b'].forEach((id, i) => {
      const b = $(id), item = list[i];
      b.hidden = !item;
      if (!item) return;
      setText(id, item[1]);
      b.dataset.to = item[0];
      b.disabled = game.points < next.cost;
    });
  }
  function upgrade(to) {
    const piece = selection?.piece;
    if (!piece || !game.upgrade(piece, to || undefined)) return;
    sound.play(to ? 'promote' : 'upgrade', { ...placed(piece), level: piece.level });
    if (!settings.upgradeLearned) { settings.upgradeLearned = true; saveSettings(); }
    nextHint = ''; ghost = null;
    hint(to ? `Umgewandelt zum ${C.pieces[to].name}` : `${C.pieces[piece.type].name} ist jetzt Stufe ${piece.level}`);
    refresh();
  }

  function chooseShop(type) {
    if (!game.canBuy(type)) return;
    selection = selection?.shop === type ? null : { shop: type };
    sound.play('click');
    ghost = null; refresh();
  }
  function choosePiece(piece) { selection = piece ? { piece } : null; ghost = null; refresh(); }
  // Zeitlupe: kurzer Vorrat, der sich nur ohne gewählte Figur wieder auflädt
  let slowLeft = C.slowTime;
  const slow = () => game.phase === 'wave' && !!selection?.piece && game.canMove() && slowLeft > 0;
  function useSlow(dt) {
    if (lesson) return; // die einmalige Anleitung kostet nichts
    if (slow()) slowLeft = Math.max(0, slowLeft - dt);
    else if (game.phase !== 'wave') slowLeft = C.slowTime;
    else if (!selection?.piece) slowLeft = Math.min(C.slowTime, slowLeft + dt * C.slowTime / C.slowRefill);
    $('go').style.setProperty('--slow', game.phase === 'wave' && game.canMove() ? slowLeft / C.slowTime : 0);
  }

  // Beim ersten möglichen Schlagzug bremst das Spiel und zeigt, wie er geht
  function teachCapture(dt) {
    if (lesson) {
      if (selection?.piece) lesson.left = 8;
      else lesson.left -= dt;
      const gone = !game.pieces.includes(lesson.piece) || (!selection && !game.captureTargets(lesson.piece).length);
      if (lesson.left <= 0 || gone || game.phase !== 'wave' || !game.canMove()) lesson = null;
      return;
    }
    if (settings.captureLearned || lessonShown || selection || game.phase !== 'wave' || view.cam.zoom * 64 < 34) return;
    const piece = game.pieces.find((p) => {
      const s = view.toScreen(p.x, p.y);
      return s.x > 30 && s.x < view.w - 30 && s.y > view.insets.top + 50 && s.y < view.h - view.insets.bottom && game.captureTargets(p).length;
    });
    if (piece) { lesson = { piece, left: 8 }; lessonShown = true; }
  }
  function lessonView() {
    if (!lesson) return null;
    if (!selection?.piece) return { text: `Schlagzug möglich: ${C.pieces[lesson.piece.type].name} antippen`, x: lesson.piece.x, y: lesson.piece.y, piece: lesson.piece };
    const prey = game.captureTargets(selection.piece)[0];
    return prey ? { text: 'Jetzt diesen Gegner antippen', ...game.positionOf(prey) } : null;
  }

  // Sirene und rotes Glühen kündigen die Welle an
  function soundAlarm() { sound.play('wave'); view.alarmAge = 0; }

  function go() {
    if (paused) return;
    if (game.phase === 'prep') {
      const bonus = game.startWave();
      if (selection?.shop) selection = null;
      ghost = null;
      soundAlarm();
      if (bonus) hint(`Früher Start: +${bonus} ${bonus === 1 ? 'Punkt' : 'Punkte'}`);
    } else if (game.phase === 'wave') speed = speed % 3 + 1;
    refresh();
  }
  $('go').addEventListener('click', go);
  $('sell').addEventListener('click', () => { if (selection?.piece && game.sell(selection.piece)) { choosePiece(null); sound.play('sell'); } });
  for (const id of ['up-a', 'up-b']) $(id).addEventListener('click', () => upgrade($(id).dataset.to));
  $('undo').addEventListener('click', undo);
  function undo() { if (game.undo()) { choosePiece(null); sound.play('undo'); hint('Rückgängig gemacht'); } }

  function overview() {
    const fit = view.fitZoom(map.n), mid = (map.n - 1) / 2;
    if (view.cam.zoom < fit * 1.15) view.flyTo(map.king[0], map.king[1], Math.max(1, fit * 1.6));
    else view.flyTo(mid, mid, fit);
  }
  $('overview').addEventListener('click', overview);

  // ---- Antippen eines Feldes ----
  function pieceUnder(sx, sy) {
    const z = view.cam.zoom;
    return [...game.pieces].sort((a, b) => (b.x + b.y) - (a.x + a.y)).find((p) => {
      const s = view.toScreen(p.x, p.y);
      return Math.abs(sx - s.x) < 13 * z && sy < s.y + 7 * z && sy > s.y - 44 * z * TD.tilt.unit / 39.2;
    });
  }
  function targetAt(sx, sy) {
    const c = view.toCell(sx, sy);
    if (selection?.shop) return game.canPlace(selection.shop, c.x, c.y) ? { ...c, type: selection.shop } : null;
    if (selection?.piece) return game.moveTargets(selection.piece).some((m) => m.x === c.x && m.y === c.y) ? { ...c, type: selection.piece.type } : null;
    return null;
  }

  function tap(sx, sy, touch) {
    if (paused || (game.phase !== 'prep' && game.phase !== 'wave')) return;
    // Auf dem Handy aus der Gesamtansicht heraus erst einmal hineinzoomen
    if (touch && view.cam.zoom * 64 < 34) {
      const c = view.toCell(sx, sy);
      view.flyTo(c.x, c.y, 0.95);
      return;
    }
    if (selection?.piece) {
      const reach = Math.max(26, 24 * view.cam.zoom);
      const prey = game.captureTargets(selection.piece).map((e) => {
        const p = game.positionOf(e), s = view.toScreen(p.x, p.y, 8);
        return { e, d: Math.hypot(sx - s.x, sy - s.y) };
      }).filter((h) => h.d < reach).sort((a, b) => a.d - b.d)[0];
      if (prey) {
        game.capture(selection.piece, prey.e);
        if (!settings.captureLearned) { settings.captureLearned = true; saveSettings(); hint('Geschlagen! Das hat einen Zug gekostet.', 3.5); }
        lesson = null; choosePiece(null); return;
      }
    }
    const target = targetAt(sx, sy);
    if (target) {
      // Finger: erst Vorschau, zweites Tippen bestätigt. Maus: Vorschau beim Überfahren.
      if (touch && !(ghost && ghost.x === target.x && ghost.y === target.y)) {
        ghost = target; sound.play('tick'); hint('Noch einmal tippen zum Bestätigen'); return;
      }
      if (selection.shop) {
        game.place(selection.shop, target.x, target.y);
        sound.play('place', { ...placed(target), type: selection.shop });
        if (!game.canBuy(selection.shop)) selection = null;
      } else { sound.play('move', { ...placed(target), type: selection.piece.type }); game.move(selection.piece, target.x, target.y); selection = null; }
      ghost = null; hint(''); refresh();
      return;
    }
    const cell = view.toCell(sx, sy);
    const piece = pieceUnder(sx, sy) || game.pieceAt(cell.x, cell.y);
    if (piece && piece !== selection?.piece) { choosePiece(piece); sound.play('tick'); }
    else choosePiece(null);
  }

  // ---- Verschieben und Zoomen ----
  const pointers = new Map();
  let dragged = false, pinch = 0;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    if (!pointers.size) dragged = false;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY });
    if (pointers.size === 2) { dragged = true; const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) { if (e.pointerType === 'mouse' && !paused) ghost = targetAt(e.clientX, e.clientY); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (Math.hypot(p.x - p.startX, p.y - p.startY) > (e.pointerType === 'mouse' ? 5 : 10)) dragged = true;
    if (!dragged) return;
    const c = view.cam;
    view.goal = null;
    c.x -= dx / c.zoom / pointers.size; c.y -= dy / c.zoom / pointers.size;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      view.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / (pinch || d), map.n); pinch = d;
    }
    view.clamp(map.n);
  });
  const release = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && !dragged && !pointers.size) tap(e.clientX, e.clientY, e.pointerType !== 'mouse');
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); choosePiece(null); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0014), map.n); }, { passive: false });

  const jump = (e) => {
    const r = mini.getBoundingClientRect(), p = view.miniToWorld(e.clientX - r.left, e.clientY - r.top, map.n);
    view.goal = null; view.cam.x = p.x; view.cam.y = p.y;
    if (view.cam.zoom < view.fitZoom(map.n) * 1.15) view.cam.zoom = Math.max(0.9, view.cam.zoom);
    view.clamp(map.n);
  };
  mini.addEventListener('pointerdown', (e) => { mini.setPointerCapture(e.pointerId); jump(e); });
  mini.addEventListener('pointermove', (e) => { if (mini.hasPointerCapture(e.pointerId)) jump(e); });

  addEventListener('keydown', (e) => {
    if (e.target.matches('input') || $('menu').open || $('end').open || $('brief').open) return;
    const types = Object.keys(C.pieces);
    if (types[e.key - 1]) chooseShop(types[e.key - 1]);
    else if (e.key === ' ') { e.preventDefault(); go(); }
    else if (e.key === 'Escape') choosePiece(null);
    else if (e.key === 'u' || (e.key === 'z' && (e.ctrlKey || e.metaKey))) undo();
    else if (e.key === 'e') { if (!$('up-a').hidden && $('up-b').hidden) upgrade(); }
    else if (e.key === 'm') overview();
    else if (e.key === 't') toggleSound();
    else if (e.key === 'p') openMenu();
    else if (e.key.startsWith('Arrow')) {
      e.preventDefault(); view.goal = null;
      const s = 60 / view.cam.zoom;
      view.cam.x += { ArrowLeft: -s, ArrowRight: s }[e.key] || 0;
      view.cam.y += { ArrowUp: -s, ArrowDown: s }[e.key] || 0;
    }
  });
  // Leertaste soll nicht zusätzlich den zuletzt angeklickten Knopf auslösen
  document.querySelectorAll('#hud button').forEach((b) => b.addEventListener('pointerup', () => setTimeout(() => b.blur())));
  addEventListener('resize', () => {
    // Nach dem Drehen wieder das ganze Brett zeigen, außer man war nah herangezoomt
    const whole = view.cam.zoom < view.fitZoom(map.n) * 1.15;
    measure();
    if (whole) view.fit(map.n); else view.clamp(map.n);
  });

  $('sound').addEventListener('click', toggleSound);

  // ---- Menü ----
  let running = false;
  const roman = ['I', 'II', 'III', 'IV', 'V'];
  const star = (on) => `<svg viewBox="0 0 24 24" class="${on ? 'on' : ''}"><path d="M12 2.6l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6-5.9-3.2-5.9 3.2 1.2-6.6L2.5 9.6l6.6-.9z"/></svg>`;
  const stars = (n) => [1, 2, 3].map((k) => star(k <= n)).join('');
  const lock = '<svg viewBox="0 0 24 24" class="lock"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>';

  function showPage(id) {
    for (const page of ['home', 'campaign', 'setup']) $(page).hidden = page !== id;
    $('menu').scrollTop = 0;
    if (id === 'campaign') {
      const total = Object.values(progress.stars).reduce((a, b) => a + b, 0), next = nextLevel();
      $('star-count').textContent = `${total} von ${TD.LEVELS.length * 3} Sternen gesammelt`;
      $('chapters').innerHTML = TD.CHAPTERS.map((c, k) => `<h2>${roman[k]}. ${c.name}</h2><div class="levels">${TD.LEVELS.filter((l) => l.chapter === k).map((l) => {
        const open = unlocked(l.number), n = progress.stars[l.number] || 0;
        return `<button class="level${l.number === next ? ' next' : ''}" id="level-${l.number}" data-level="${l.number}" ${open ? '' : 'disabled'} title="${l.name}" aria-label="Level ${l.number}, ${l.name}${open ? `, ${n} Sterne` : ', noch gesperrt'}"><b>${l.number}</b><span>${open ? stars(n) : lock}</span></button>`;
      }).join('')}</div>`).join('');
      $('level-' + next)?.scrollIntoView({ block: 'nearest' });
    }
    if (id === 'setup') { $('code').value = running && mode.kind === 'free' ? map.code : ''; $('code-error').hidden = true; }
  }
  function openMenu() {
    paused = true;
    $('resume').hidden = $('restart').hidden = !running;
    $('to-campaign').classList.toggle('primary', !running);
    const next = nextLevel(), best = Math.max(0, ...Object.values(progress.endless));
    $('campaign-state').textContent = progress.stars[TD.LEVELS.length] ? 'Geschafft! Hole dir alle Sterne' : `Level ${next}: ${TD.LEVELS[next - 1].name}`;
    $('to-endless').disabled = !finished();
    $('endless-state').textContent = !finished() ? 'Nach der Kampagne' : best ? `Rekord: ${best} Wellen` : 'Wie lange hältst du durch?';
    for (const name of ['size', 'difficulty']) document.querySelector(`input[name=${name}][value="${settings[name]}"]`).checked = true;
    $('timed').checked = settings.timed; $('capture').checked = settings.capture;
    showPage('home');
    if (!$('menu').open) $('menu').showModal();
  }
  function closeMenu() { $('menu').close(); paused = false; running = true; }
  $('menu-button').addEventListener('click', openMenu);
  $('resume').addEventListener('click', closeMenu);
  $('restart').addEventListener('click', () => { newGame(); closeMenu(); });
  $('menu').addEventListener('cancel', (e) => { e.preventDefault(); if ($('home').hidden) showPage('home'); else if (running) closeMenu(); });
  document.querySelectorAll('.back').forEach((b) => b.addEventListener('click', () => showPage('home')));
  $('to-campaign').addEventListener('click', () => showPage('campaign'));
  $('to-free').addEventListener('click', () => showPage('setup'));
  $('to-endless').addEventListener('click', (e) => loadWithNotice(e.currentTarget, { kind: 'endless' }, undefined, () => { closeMenu(); steerHint(); }));
  document.querySelectorAll('input[name=difficulty]').forEach((r) => r.addEventListener('change', () => { settings.difficulty = r.value; saveSettings(); }));
  for (const key of ['timed', 'capture']) $(key).addEventListener('change', (e) => { settings[key] = e.target.checked; saveSettings(); });
  $('chapters').addEventListener('click', (e) => {
    const b = e.target.closest('.level');
    if (b && !b.disabled) startLevel(Number(b.dataset.level), b);
  });
  const steerHint = () => hint(matchMedia('(pointer: coarse)').matches ? 'Mit einem Finger verschieben, mit zwei Fingern zoomen' : 'Mit gedrückter Maus verschieben, mit dem Mausrad zoomen', 5);

  $('setup').addEventListener('submit', (e) => {
    e.preventDefault();
    settings.size = document.querySelector('input[name=size]:checked').value;
    const text = $('code').value.trim();
    // Der Code der laufenden Karte steht nur zum Abschreiben da
    const same = running && mode.kind === 'free' && text === map.code;
    const typed = text && !same ? TD.fromCode(text) : null;
    if (text && !same && !typed) { $('code-error').hidden = false; return; }
    if (typed) settings.size = typed.size;
    saveSettings();
    loadWithNotice(e.submitter || document.querySelector('#setup .primary'), { kind: 'free', size: settings.size }, typed ? typed.seed : undefined, () => { closeMenu(); steerHint(); });
  });

  // ---- Kampagne ----
  function startLevel(level, button, seed) {
    const from = button.closest('dialog');
    loadWithNotice(button, { kind: 'campaign', level }, seed, () => {
      const l = TD.LEVELS[level - 1];
      paused = true; running = false;
      from.close();
      $('brief-chapter').textContent = `Kapitel ${roman[l.chapter]}: ${TD.CHAPTERS[l.chapter].name}`;
      $('brief-title').textContent = `${level}. ${l.name}`;
      $('brief-text').textContent = l.text;
      $('brief-facts').textContent = `${l.waves} Wellen auf ${l.n}×${l.n} Feldern, ${game.movesPerWave} Züge pro Welle`;
      view.icon($('brief-picture'), l.show);
      $('brief').showModal();
    });
  }
  $('brief-go').addEventListener('click', () => { $('brief').close(); paused = false; running = true; if (mode.level === 1) steerHint(); });
  $('brief-menu').addEventListener('click', () => { $('brief').close(); openMenu(); });
  $('brief').addEventListener('cancel', (e) => e.preventDefault());

  // ---- Ende einer Partie ----
  function finish() {
    ended = true;
    const won = game.phase === 'won', s = game.stats, { kind, level } = mode;
    sound.play(won ? 'won' : 'lost');
    let title = won ? 'Der König ist sicher' : 'Schachmatt';
    let text = won ? `Alle ${map.waves.length} Wellen abgewehrt, ${game.lives} von ${C.lives} Leben übrig.` : `Welle ${game.wave + 1} von ${map.waves.length} hat den König erreicht.`;
    $('end-stars').hidden = !(won && kind === 'campaign');
    if (won && kind === 'campaign') {
      const n = TD.starsFor(game.lives);
      progress.stars[level] = Math.max(progress.stars[level] || 0, n); saveProgress();
      $('end-stars').innerHTML = stars(n);
      if (level === TD.LEVELS.length) { title = 'Das Schachbrett gehört wieder dir'; text = 'Du hast die Kampagne geschafft. Der Endlosmodus ist jetzt offen.'; }
    }
    if (kind === 'endless') {
      const best = progress.endless[settings.difficulty] || 0;
      text = `Du hast ${game.wave} ${game.wave === 1 ? 'Welle' : 'Wellen'} abgewehrt. ${game.wave > best ? 'Das ist ein neuer Rekord!' : `Dein Rekord auf „${settings.difficulty}“: ${best}.`}`;
      if (game.wave > best) { progress.endless[settings.difficulty] = game.wave; saveProgress(); }
    }
    $('end-title').textContent = title;
    $('end-text').textContent = text;
    $('end-stats').textContent = `${s.kills} Gegner besiegt, davon ${s.captures} geschlagen. ${s.moves} Züge gemacht.`;
    $('end-code').textContent = map.code;
    $('end-code-line').hidden = kind !== 'free';
    const forward = won && kind === 'campaign' && level < TD.LEVELS.length;
    $('next').hidden = !forward;
    $('again').classList.toggle('primary', !forward);
    setTimeout(() => $('end').showModal(), 900);
  }
  const leaveEnd = (action) => () => { $('end').close(); action(); };
  $('next').addEventListener('click', (e) => startLevel(mode.level + 1, e.currentTarget));
  $('again').addEventListener('click', leaveEnd(newGame));
  $('fresh').addEventListener('click', (e) => loadWithNotice(e.currentTarget, mode, randomSeed(), () => $('end').close()));
  $('to-menu').addEventListener('click', leaveEnd(() => { const { kind } = mode; running = false; openMenu(); if (kind === 'campaign') showPage('campaign'); }));
  $('end').addEventListener('cancel', (e) => e.preventDefault());

  // ---- Spielschleife ----
  let last = performance.now();
  function frame(now) {
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
    last = now;
    if (!paused && !ended) {
      const before = game.phase;
      let left = dt * (game.phase === 'prep' || game.time < 0 ? 1 : slow() || lesson ? C.slowMotion : speed);
      while (left > 0) { const s = Math.min(0.05, left); game.step(s); left -= s; }
      if (before === 'wave' && game.phase === 'prep') { sound.play('clear'); selection = null; ghost = null; const fresh = C.enemies[game.currentWave.newest];
        hint(fresh ? `Neu: ${fresh.name} – ${fresh.text}` : `Welle ${game.wave} abgewehrt. Achte auf die neuen Wege.`, fresh ? 6 : 4);
        if (!settings.upgradeLearned) nextHint = 'Tipp: Figur antippen und mit Punkten verbessern'; }
      const count = Math.ceil(game.prepLeft);
      if (game.phase === 'prep' && game.timed && count <= 5 && count > 0 && count !== lastTick) sound.play('hurry');
      lastTick = game.phase === 'prep' ? count : 0;
      if (before === 'prep' && game.phase === 'wave') { soundAlarm(); if (selection?.shop) selection = null; ghost = null; }
      const boss = game.enemies.find((e) => C.enemies[e.type].boss);
      if (boss && bossSeen !== boss.id) { bossSeen = boss.id; hint(`${C.enemies[boss.type].name} greift an!`, 4); sound.play('summon'); }
      teachCapture(dt);
      useSlow(dt);
      if (hintTimer > 0 && (hintTimer -= dt) <= 0) { hint(game.phase === 'prep' ? nextHint : '', 6); nextHint = ''; }
      if (game.phase === 'won' || game.phase === 'lost') { selection = null; finish(); }
      refresh();
    }
    hear(game.events);
    {
      const battle = game.phase === 'wave';
      const boss = battle && game.enemies.some((e) => C.enemies[e.type].boss);
      sound.setMood(battle, Math.max(boss ? 0.5 : 0, 1 - game.lives / C.lives), battle && (paused || slow() || !!lesson), battle ? C.alarmTime - 0.25 : ended ? 5 : 1.6);
    }
    view.absorb(game.events, game);

    const p = selection?.piece;
    const shown = { selected: p, ghost, buildType: selection?.shop };
    if (ghost) shown.attack = TD.attackCells(map, game.pieces.filter((q) => q !== p), ghost);
    else if (p) shown.attack = TD.attackCells(map, game.pieces, p);
    if (p) { shown.moves = game.moveTargets(p); shown.captures = game.captureTargets(p); }
    else if (game.phase === 'wave') shown.ready = new Set(game.pieces.filter((q) => game.captureTargets(q).length));
    shown.lesson = lessonView();
    view.draw(game, shown, dt);
    requestAnimationFrame(frame);
  }

  applySound();
  addEventListener('visibilitychange', () => {
    sound.sleep(document.hidden);
    if (document.hidden && running && !ended && !paused) openMenu();
  });

  // Hinter dem Menü schwebt die Karte des nächsten Levels
  loadMap({ kind: 'campaign', level: nextLevel() });
  openMenu();
  requestAnimationFrame(frame);

  // Für Tests in der Browser-Konsole
  globalThis.TDC = { sound, get game() { return game; }, view, tap, get selection() { return selection; } };
}
