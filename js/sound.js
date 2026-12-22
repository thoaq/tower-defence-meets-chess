// Klang: alle Geräusche und die Musik entstehen im Browser, ohne Tondateien.
globalThis.TD = globalThis.TD || {};

(() => {
  const note = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI-Nummer -> Hertz

  // Ruhige Akkordfolge in d-Moll: [Bass, Akkordtöne], je acht Schläge
  const CHORDS = [
    [38, [57, 60, 64, 65]], [34, [58, 62, 65, 69]], [41, [57, 60, 65, 67]], [36, [55, 60, 62, 64]],
    [38, [57, 62, 64, 65]], [31, [58, 62, 65, 67]], [34, [57, 58, 62, 65]], [33, [57, 61, 64, 67]],
  ];
  // Kampfmusik: [Bass, Dreiklang] je Takt und das Hornthema [Sechzehntel, Ton, Länge]
  const BATTLE = [[38, [62, 65, 69]], [38, [62, 65, 69]], [34, [62, 65, 70]], [36, [60, 64, 67]], [38, [62, 65, 69]], [31, [62, 67, 70]], [34, [62, 65, 70]], [33, [61, 64, 69]]];
  const THEME = [[[0, 62, 6], [6, 64, 2], [8, 65, 8]], [[0, 69, 12], [12, 67, 4]], [[0, 65, 6], [6, 67, 2], [8, 70, 8]], [[0, 67, 12], [12, 64, 4]],
    [[0, 62, 4], [4, 65, 4], [8, 69, 8]], [[0, 70, 8], [8, 67, 8]], [[0, 65, 8], [8, 62, 8]], [[0, 61, 8], [8, 64, 8]]];
  // Ausgleich zwischen den Schüssen: Bauern feuern oft, Türme wuchtig
  const BALANCE = { pawn: 1.6, bishop: 1.7, knight: 0.7, rook: 0.6, queen: 0.8, death: 0.9 };

  TD.Sound = class {
    constructor() {
      this.effects = 0.8; this.music = 0.5; this.muted = false;
      this.ctx = null; this.last = {}; this.voices = 0;
      this.battle = false; this.damage = 0; this.slow = false; this.veiled = false;
    }

    // Browser erlauben Ton erst nach einem Klick
    unlock() {
      if (!this.ctx) {
        const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Context) return;
        try { this.build(new Context()); } catch { return; }
        this.timer = setInterval(() => this.compose(), 90);
      }
      if (this.ctx.state !== 'running' && !document.hidden) this.ctx.resume().catch(() => {});
    }
    sleep(on) { if (this.ctx) (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => {}); }

    build(ctx) {
      this.ctx = ctx;
      const gain = (value, to) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g; };
      const limiter = ctx.createDynamicsCompressor();
      Object.entries({ threshold: -14, knee: 12, ratio: 8, attack: 0.003, release: 0.18 }).forEach(([k, v]) => { limiter[k].value = v; });
      limiter.connect(ctx.destination);
      this.master = gain(this.muted ? 0 : 1, limiter);
      this.sfx = gain(this.effects ** 2, this.master);
      this.tone0 = gain(this.music ** 2, this.master);
      this.veil = ctx.createBiquadFilter(); this.veil.type = 'lowpass'; this.veil.frequency.value = 7000; this.veil.connect(this.tone0);
      this.calmBus = gain(1, this.veil); this.battleBus = gain(0, this.veil);

      // Rauschen und Raumhall
      const rng = TD.random(12), rate = ctx.sampleRate;
      this.hiss = ctx.createBuffer(1, rate * 2, rate);
      const h = this.hiss.getChannelData(0);
      for (let i = 0; i < h.length; i++) h[i] = rng() * 2 - 1;
      const room = ctx.createBuffer(2, Math.floor(rate * 2.4), rate);
      for (let c = 0; c < 2; c++) {
        const d = room.getChannelData(c); let smooth = 0;
        for (let i = 0; i < d.length; i++) {
          const t = i / d.length, keep = 0.35 + 0.6 * t; // Höhen verklingen zuerst
          smooth = smooth * keep + (rng() * 2 - 1) * (1 - keep);
          d[i] = smooth * (1 - t) ** 3.2 * Math.min(1, i / (rate * 0.008));
        }
      }
      const hall = (to, level) => { const c = ctx.createConvolver(); c.buffer = room; c.connect(gain(level, to)); return c; };
      this.hallSfx = hall(this.sfx, 1.1); this.hallCalm = hall(this.calmBus, 1.5); this.hallBattle = hall(this.battleBus, 1.1);
      this.beat = 0; this.next = ctx.currentTime + 0.15;
    }

    setVolumes({ effects, music, muted }) {
      Object.assign(this, { effects, music, muted });
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(muted ? 0 : 1, t, 0.03);
      this.sfx.gain.setTargetAtTime(effects ** 2, t, 0.03);
      this.tone0.gain.setTargetAtTime(music ** 2, t, 0.05);
    }

    // ---- Bausteine ----
    // Lautstärkeverlauf, Stereolage, Hallanteil
    out(t, { gain, attack = 0.003, dur, pan = 0, room = 0.15, music = false }) {
      const { ctx } = this, g = ctx.createGain(), p = ctx.createStereoPanner();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
      p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
      g.connect(p); p.connect(music || this.sfx);
      if (room) { const s = ctx.createGain(); s.gain.value = room; p.connect(s); s.connect(!music ? this.hallSfx : music === this.battleBus ? this.hallBattle : this.hallCalm); }
      return g;
    }
    run(source, t, dur) {
      this.voices++; source.onended = () => { this.voices--; };
      source.start(t); source.stop(t + dur + 0.05);
    }
    tone(t, { f, to = f, type = 'sine', glide = null, cut = 0, ...o }) {
      const s = this.ctx.createOscillator(); s.type = type;
      s.frequency.setValueAtTime(f, t);
      if (to !== f) s.frequency.exponentialRampToValueAtTime(to, t + (glide || o.dur));
      let from = s;
      if (cut) { from = this.ctx.createBiquadFilter(); from.type = 'lowpass'; from.frequency.value = cut; s.connect(from); }
      from.connect(this.out(t, o)); this.run(s, t, (o.attack || 0.003) + o.dur);
    }
    noise(t, { f, to = f, q = 1, filter = 'bandpass', ...o }) {
      const s = this.ctx.createBufferSource(), b = this.ctx.createBiquadFilter();
      s.buffer = this.hiss; s.loop = true;
      b.type = filter; b.Q.value = q; b.frequency.setValueAtTime(f, t);
      if (to !== f) b.frequency.exponentialRampToValueAtTime(to, t + o.dur);
      s.connect(b); b.connect(this.out(t, o)); this.run(s, t, (o.attack || 0.003) + o.dur);
    }
    // Holz auf Holz: wenige kurze Eigentöne und ein trockener Anschlag
    wood(t, { f = 420, gain = 0.5, pan = 0, room = 0.12 } = {}) {
      [[1, 1, 0.1], [2.71, 0.55, 0.055], [5.15, 0.3, 0.03]].forEach(([m, g, dur]) => this.tone(t, { f: f * m, to: f * m * 0.94, gain: gain * g, dur, attack: 0.001, pan, room }));
      this.noise(t, { f: f * 6, q: 0.7, gain: gain * 0.7, dur: 0.018, attack: 0.001, pan, room });
    }
    bell(t, { f, gain = 0.2, dur = 1.1, pan = 0, room = 0.5 }) {
      [[1, 1, 1], [2.0, 0.45, 0.7], [3.01, 0.22, 0.45], [5.4, 0.1, 0.2]].forEach(([m, g, d]) => this.tone(t, { f: f * m, gain: gain * g, dur: dur * d, attack: 0.002, pan, room }));
    }

    // ---- Geräusche ----
    // Gleiche Töne nicht zu dicht aufeinander, sonst wird es Lärm
    play(name, options = {}) {
      const { ctx } = this;
      if (!ctx || ctx.state !== 'running' || this.muted || this.effects === 0) return;
      const gap = { pawn: 0.06, bishop: 0.07, knight: 0.09, rook: 0.1, queen: 0.09, death: 0.05, topple: 0.05 }[name] || 0.02;
      if (ctx.currentTime - (this.last[name] ?? -1) < gap || this.voices > 130) return;
      this.last[name] = ctx.currentTime;
      this[`_${name}`](ctx.currentTime + 0.004, { pan: 0, level: 1, vary: 1 + (Math.random() - 0.5) * 0.09, ...options, vol: (options.vol ?? 1) * (BALANCE[name] ?? 1) });
    }

    _tick(t) { this.wood(t, { f: 900, gain: 0.09, room: 0.03 }); }
    _click(t) { this.wood(t, { f: 620, gain: 0.16, room: 0.05 }); }
    _place(t, { type, pan, vary }) {
      const f = { pawn: 470, knight: 360, bishop: 390, rook: 260 }[type] * vary;
      this.wood(t, { f, gain: 0.55, pan });
      this.tone(t, { f: 120, to: 60, gain: 0.35, dur: 0.09, pan, room: 0.1 });
      this.wood(t + 0.055, { f: f * 1.12, gain: 0.13, pan });
    }
    _move(t, { type, pan, vary }) {
      this.noise(t, { f: 900, to: 1900, q: 1.2, gain: 0.12, attack: 0.05, dur: 0.13, pan });
      this._place(t + 0.15, { type, pan, vary });
    }
    _undo(t) { this.wood(t, { f: 330, gain: 0.2 }); this.wood(t + 0.07, { f: 260, gain: 0.16 }); }
    _sell(t) { [88, 93].forEach((n, k) => this.bell(t + k * 0.07, { f: note(n), gain: 0.09, dur: 0.35, room: 0.2 })); }
    _upgrade(t, { level = 2, pan }) {
      this.noise(t, { f: 1500, to: 6000, q: 1.5, gain: 0.05, attack: 0.15, dur: 0.35, pan, room: 0.5 });
      [69, 74, 77, 81].slice(0, level + 1).forEach((n, k) => this.bell(t + k * 0.085, { f: note(n), gain: 0.17, pan }));
    }
    _promote(t, { pan }) {
      this.noise(t, { f: 900, to: 7000, q: 1.2, gain: 0.07, attack: 0.3, dur: 0.5, pan, room: 0.6 });
      [62, 69, 74, 78, 81, 86].forEach((n, k) => this.bell(t + k * 0.075, { f: note(n), gain: 0.16, dur: 1.5, pan }));
    }

    // Schüsse
    _pawn(t, { pan, vary, vol, level }) {
      this.tone(t, { f: 880 * vary, to: 330, type: 'triangle', gain: 0.13 * vol, dur: 0.1, pan });
      this.noise(t, { f: 2600, to: 900, q: 0.9, gain: (0.09 + level * 0.02) * vol, dur: 0.07, pan });
    }
    _bishop(t, { pan, vary, vol }) {
      this.tone(t, { f: 2100 * vary, to: 1180, gain: 0.07 * vol, dur: 0.16, pan, room: 0.35 });
      this.tone(t, { f: 3160 * vary, to: 1770, gain: 0.03 * vol, dur: 0.12, pan, room: 0.35 });
      this.noise(t, { f: 6500, q: 2, gain: 0.04 * vol, dur: 0.05, pan });
    }
    _knight(t, { pan, vary, vol, level }) {
      this.noise(t, { f: 500, to: 1500, q: 1.6, gain: 0.13 * vol, attack: 0.12, dur: 0.14, pan });
      const hit = t + 0.26;
      this.tone(hit, { f: 170 * vary, to: 55, gain: (0.42 + level * 0.06) * vol, dur: 0.22, pan, room: 0.3 });
      this.noise(hit, { f: 1400, to: 300, q: 0.7, gain: 0.2 * vol, dur: 0.13, pan, room: 0.3 });
    }
    _rook(t, { pan, vary, vol, level }) {
      this.tone(t, { f: 210 * vary, to: 42, glide: 0.18, gain: (0.55 + level * 0.07) * vol, dur: 0.36, pan, room: 0.35 });
      this.noise(t, { f: 2200, to: 260, q: 0.5, gain: 0.3 * vol, dur: 0.2, pan, room: 0.35 });
      this.tone(t, { f: 620 * vary, to: 160, type: 'triangle', gain: 0.12 * vol, dur: 0.12, pan });
    }

    _queen(t, { pan, vary, vol }) {
      [587, 880, 1175].forEach((f, k) => this.tone(t, { f: f * vary * 1.5, to: f * vary, gain: (0.09 - k * 0.02) * vol, dur: 0.24, pan, room: 0.5 }));
      this.tone(t, { f: 180, to: 70, gain: 0.25 * vol, dur: 0.18, pan, room: 0.3 });
      this.noise(t, { f: 5000, to: 1500, q: 1, gain: 0.07 * vol, dur: 0.12, pan });
    }
    // Bosse
    _leap(t, { pan }) { this.noise(t, { f: 300, to: 1600, q: 1.4, gain: 0.25, attack: 0.2, dur: 0.25, pan }); this.tone(t + 0.5, { f: 110, to: 45, gain: 0.5, dur: 0.25, pan, room: 0.4 }); }
    _summon(t, { pan }) { [50, 53, 56, 59].forEach((n, k) => this.tone(t + k * 0.09, { f: note(n), type: 'sawtooth', cut: 900, gain: 0.13, attack: 0.03, dur: 0.6, pan, room: 0.7 })); }
    _boss(t, { pan }) {
      for (let k = 0; k < 9; k++) this.wood(t + k * 0.06 + (k % 3) * 0.015, { f: 330 + (k * 137) % 420, gain: 0.35, pan, room: 0.3 });
      this.tone(t, { f: 150, to: 36, gain: 0.8, dur: 0.7, pan, room: 0.6 });
      [62, 69, 74, 78].forEach((n, k) => this.bell(t + 0.45 + k * 0.08, { f: note(n), gain: 0.14, dur: 1.8 }));
    }

    // Besiegte Gegner klingen nach ihrem Material
    _death(t, { type, pan, vary, vol }) {
      if (type === 'go') { this.tone(t, { f: 2500 * vary, to: 2300, gain: 0.11 * vol, dur: 0.05, pan }); this.tone(t, { f: 5300 * vary, gain: 0.05 * vol, dur: 0.03, pan }); }
      else if (type === 'die') for (const [d, f] of [[0, 1150], [0.055, 1500], [0.1, 980], [0.13, 1700]]) this.wood(t + d, { f: f * vary, gain: 0.15 * vol, pan });
      else if (type === 'domino') { this.wood(t, { f: 1250 * vary, gain: 0.26 * vol, pan }); this.wood(t + 0.045, { f: 800 * vary, gain: 0.16 * vol, pan }); }
      else if (type === 'stack' || type === 'disc') { this.wood(t, { f: 560 * vary, gain: 0.3 * vol, pan }); if (type === 'stack') this.wood(t + 0.08, { f: 680 * vary, gain: 0.24 * vol, pan }); }
      else { this.tone(t, { f: 700 * vary, to: 1050, gain: 0.2 * vol, dur: 0.07, pan }); this.wood(t, { f: 740 * vary, gain: 0.2 * vol, pan }); }
    }
    _topple(t, { pan, vary, vol }) { this.wood(t + 0.05, { f: 1000 * vary, gain: 0.2 * vol, pan }); }
    _capture(t, { pan }) {
      this.noise(t, { f: 600, to: 3200, q: 1.3, gain: 0.22, attack: 0.16, dur: 0.1, pan });
      const hit = t + 0.23;
      this.wood(hit, { f: 300, gain: 0.8, pan, room: 0.3 });
      this.tone(hit, { f: 160, to: 46, gain: 0.7, dur: 0.3, pan, room: 0.35 });
      [74, 81, 86].forEach((n, k) => this.bell(hit + 0.03 + k * 0.03, { f: note(n), gain: 0.1, dur: 0.8, pan }));
    }
    _leak(t, { pan }) {
      this.tone(t, { f: 95, to: 38, gain: 0.85, dur: 0.5, pan, room: 0.4 });
      this.noise(t, { f: 700, to: 120, q: 0.6, gain: 0.3, dur: 0.35, pan, room: 0.4 });
      [50, 51, 56].forEach((n) => this.tone(t, { f: note(n), type: 'triangle', gain: 0.13, dur: 0.9, pan, room: 0.6 }));
    }

    // Ablauf
    _hurry(t) { this.wood(t, { f: 780, gain: 0.24 }); }
    // Sirene: zweimal auf- und abschwellend, dann ein tiefer Schlag
    _wave(t) {
      const { ctx } = this;
      for (const [k, detune] of [[1, -7], [1, 7], [1.5, 0]]) {
        const s = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), send = ctx.createGain();
        s.type = 'sawtooth'; s.detune.value = detune;
        s.frequency.setValueAtTime(290 * k, t);
        for (const [at, hz] of [[0.6, 640], [1.05, 400], [1.6, 680], [2.15, 330]]) s.frequency.exponentialRampToValueAtTime(hz * k, t + at);
        f.type = 'lowpass'; f.frequency.value = 1500; f.Q.value = 0.8;
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(k > 1 ? 0.04 : 0.11, t + 0.12);
        g.gain.setValueAtTime(k > 1 ? 0.04 : 0.11, t + 1.7); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.25);
        send.gain.value = 0.5;
        s.connect(f); f.connect(g); g.connect(this.sfx); g.connect(send); send.connect(this.hallSfx);
        this.run(s, t, 2.25);
      }
      this.tone(t + 1.95, { f: 73.4, to: 60, gain: 0.45, attack: 0.01, dur: 1.2, room: 0.5 });
      this.noise(t + 1.95, { f: 380, to: 160, q: 0.7, gain: 0.2, dur: 0.3, room: 0.5 });
    }
    _clear(t) { [69, 74, 77, 81].forEach((n, k) => this.bell(t + 0.1 + k * 0.11, { f: note(n), gain: 0.13, dur: 1.3 })); }
    _won(t) {
      [[0, 62], [0, 66], [0, 69], [0.32, 69], [0.32, 74], [0.64, 74], [0.64, 78], [0.96, 74], [0.96, 78], [0.96, 81], [0.96, 86]].forEach(([d, n]) => this.bell(t + d, { f: note(n), gain: 0.15, dur: d > 0.9 ? 3 : 1.2 }));
      this.tone(t + 0.96, { f: note(38), gain: 0.4, attack: 0.02, dur: 2.2, room: 0.5 });
    }
    _lost(t) {
      [[0, 69], [0.4, 65], [0.8, 62], [1.3, 57]].forEach(([d, n]) => this.bell(t + d, { f: note(n), gain: 0.16, dur: 1.8 }));
      [38, 44, 50].forEach((n) => this.tone(t + 1.3, { f: note(n), type: 'triangle', gain: 0.2, attack: 0.05, dur: 2.4, room: 0.7 }));
      this.wood(t + 1.75, { f: 240, gain: 0.5, room: 0.4 }); this.wood(t + 1.95, { f: 270, gain: 0.2, room: 0.4 });
    }

    // ---- Musik: kurz im Voraus planen, damit Tempowechsel sofort greifen ----
    // damage: 0 (König unversehrt) bis 1. Danach richten sich Tempo und Besetzung.
    setMood(battle, damage, slow, wait) {
      Object.assign(this, { damage, slow });
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      if (slow !== this.veiled) { this.veiled = slow; this.veil.frequency.setTargetAtTime(slow ? 600 : 7000, t, 0.12); }
      if (battle === this.battle) return;
      this.battle = battle;
      // Ausklingen lassen und nach der Pause mit dem ersten Takt beginnen
      this.calmBus.gain.cancelScheduledValues(t); this.battleBus.gain.cancelScheduledValues(t);
      const [old, now] = battle ? [this.calmBus, this.battleBus] : [this.battleBus, this.calmBus];
      old.gain.setTargetAtTime(0, t, battle ? 0.35 : 0.25);
      now.gain.setTargetAtTime(1, t + Math.max(0, wait - 0.3), 0.05);
      this.beat = 0; this.next = t + wait;
    }
    // Schläge pro Minute: Kampf von 104 bis 164
    get tempo() { return this.battle ? (104 + 60 * this.damage) * (this.slow ? 0.55 : 1) : 66; }

    compose(until = this.ctx.currentTime + 0.35) {
      const { ctx } = this;
      // Nach einer Unterbrechung nicht alles auf einmal nachholen
      if (this.next < ctx.currentTime) this.next = ctx.currentTime + 0.03;
      while (this.next < until) {
        if (ctx.state === 'running' || ctx.startRendering) this[this.battle ? 'fight' : 'calm'](this.next, this.beat);
        this.beat++; this.next += 60 / this.tempo / (this.battle ? 4 : 2);
      }
    }

    // Aufbau: Harfe und Flächen, in Achteln
    calm(t, i) {
      const [bass, tones] = CHORDS[Math.floor(i / 16) % CHORDS.length], step = i % 16, beat = 60 / 66, music = this.calmBus;
      if (step === 0) {
        for (const [k, n] of tones.entries()) for (const cents of [-5, 6]) {
          this.tone(t, { f: note(n) * 2 ** (cents / 1200), type: 'triangle', gain: 0.032, attack: 2.2, dur: beat * 8.5, pan: (k - 1.5) * 0.35, room: 0.5, music });
        }
        this.tone(t, { f: note(bass), gain: 0.2, attack: 0.25, dur: beat * 7, room: 0.1, music });
      }
      if (Math.random() < (step % 4 === 0 ? 0.75 : step % 2 ? 0.1 : 0.3)) {
        const n = tones[Math.floor(Math.random() * 4)] + (Math.random() < 0.4 ? 24 : 12), pan = Math.random() - 0.5, gain = 0.085 + Math.random() * 0.035;
        this.tone(t, { f: note(n), type: 'triangle', gain, attack: 0.004, dur: 1.5, pan, room: 0.6, music });
        this.tone(t, { f: note(n) * 2, gain: gain * 0.35, attack: 0.002, dur: 0.5, pan, room: 0.6, music });
      }
    }

    // Kampf: treibende Streicher, Bass, Trommeln und ein Hornthema, in Sechzehnteln
    fight(t, i) {
      const bar = Math.floor(i / 16), step = i % 16, [bass, tones] = BATTLE[bar % 8], music = this.battleBus, { damage } = this;
      const sixteenth = 60 / this.tempo / 4;
      // Trommeln
      const kick = step === 0 || step === 8 || step === 6 || (damage >= 0.5 && step % 4 === 0) || (bar % 4 === 3 && step > 11);
      if (kick) {
        const g = step === 0 ? 0.42 : 0.3;
        this.tone(t, { f: 120, to: 46, glide: 0.09, gain: g, dur: 0.2, room: 0.12, music });
        this.noise(t, { f: 420, q: 0.8, gain: g * 0.3, dur: 0.04, room: 0.12, music });
      }
      if (step === 4 || step === 12) {
        this.noise(t, { f: 1900, q: 0.6, gain: 0.15, dur: 0.11, room: 0.3, music });
        this.tone(t, { f: 210, to: 150, type: 'triangle', gain: 0.13, dur: 0.09, room: 0.2, music });
      }
      if (step % 2 === 0 || damage >= 0.3) this.noise(t, { f: 7500, q: 1.2, gain: step % 4 === 2 ? 0.045 : 0.024, dur: 0.03, pan: 0.3, room: 0.05, music });
      // Bass
      if ([0, 3, 6, 8, 11, 14].includes(step)) this.tone(t, { f: note(bass + (step === 11 ? 12 : 0)), type: 'sawtooth', cut: 520, gain: 0.2, attack: 0.005, dur: sixteenth * 2, room: 0.05, music });
      // Kurze Streicher, auf und ab durch den Akkord
      if (step % 2 === 0) {
        const n = tones[[0, 1, 2, 1, 0, 2, 1, 2][step / 2]], accent = step % 8 === 0 ? 1.4 : 1;
        for (const [shift, pan] of [[0, -0.35], [12, 0.35]]) this.tone(t, { f: note(n + shift), type: 'sawtooth', cut: 1900 + damage * 1500, gain: 0.05 * accent, attack: 0.008, dur: 0.15, pan, room: 0.3, music });
      }
      // Hornthema in jedem zweiten Durchgang, bei Schaden immer
      if (Math.floor(bar / 8) % 2 === 1 || damage >= 0.3) for (const [at, n, length] of THEME[bar % 8]) if (at === step) {
        for (const cents of [-6, 6]) this.tone(t, { f: note(n) * 2 ** (cents / 1200), type: 'sawtooth', cut: 1100, gain: 0.07, attack: 0.05, dur: sixteenth * length * 1.5, room: 0.45, music });
      }
      // Ab der Hälfte der Leben: unruhige hohe Stimme
      if (damage >= 0.5) this.tone(t, { f: note(step % 4 < 2 ? tones[2] + 24 : tones[1] + 24), type: 'triangle', gain: 0.03 + (damage - 0.5) * 0.03, attack: 0.002, dur: 0.07, pan: step % 2 ? 0.5 : -0.5, room: 0.3, music });
    }
  };
})();
