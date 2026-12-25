// Alle Spielwerte an einer Stelle. Hier darf gern experimentiert werden.
globalThis.TD = globalThis.TD || {};

TD.CONFIG = {
  // Verteidiger: cost = Preis, dmg = Schaden, rate = Sekunden zwischen Schüssen
  pieces: {
    pawn:   { name: 'Bauer',    cost: 1, dmg: 1, rate: 1.0, text: 'Schießt ein Feld diagonal' },
    knight: { name: 'Springer', cost: 3, dmg: 4, rate: 2.0, splash: 2, text: 'Trifft über Löcher hinweg, auch Nachbarn' },
    bishop: { name: 'Läufer',   cost: 3, dmg: 1, rate: 0.4, text: 'Schießt schnell über die ganze Diagonale' },
    rook:   { name: 'Turm',     cost: 5, dmg: 4, rate: 2.0, pierce: true, text: 'Durchschlägt die ganze Bahn' },
    queen:  { name: 'Dame',     cost: 9, dmg: 4, rate: 1.0, max: 1, text: 'Schießt in alle acht Richtungen, nur einmal erlaubt' },
  },

  // Verbessern: Schaden = Grundschaden x Stufe. price = Preis der Stufe als
  // Vielfaches des Kaufpreises. Statt Stufe 3 wird der Bauer umgewandelt.
  upgrades: {
    price: { 2: 1, 3: 2 },
    promotion: { from: 'pawn', level: 3, cost: 2, to: ['knight', 'bishop'] },
  },

  // Angreifer: speed = Felder pro Sekunde, loot = Punkte, harm = Schaden am König,
  // short = Name in der Vorschau, weight = Anteil am Wellenbudget
  enemies: {
    cone:   { name: 'Spielkegel', short: 'Kegel', hp: 4, speed: 0.8, loot: 0.5, harm: 1, weight: 4 },
    go:     { name: 'Go-Steine', short: 'Go-Steine', hp: 1, speed: 1.4, loot: 0.5, lootEvery: 3, harm: 1, weight: 5,
              group: 3, spacing: 0.35, text: 'ein schneller Schwarm' },
    die:    { name: 'Würfel', short: 'Würfel', hp: 6, speed: 0.7, loot: 1, harm: 2, weight: 6,
              text: 'die Augenzahl zeigt seine Kraft' },
    stack:  { name: 'Damestein-Stapel', short: 'Stapel', hp: 6, speed: 0.7, loot: 0.5, harm: 2, weight: 12,
              splits: 'disc', text: 'zerfällt in zwei Steine, ein Schlagzug nimmt den ganzen Stapel' },
    disc:   { name: 'Damestein', short: 'Damesteine', hp: 3, speed: 0.8, loot: 0.5, harm: 1 },
    domino: { name: 'Dominosteine', short: 'Dominos', hp: 5, speed: 0.75, loot: 0.5, harm: 1, weight: 15,
              group: 4, spacing: 0.6, topple: 0.6, text: 'wer fällt, reißt den nächsten mit' },
    tower:  { name: 'Holzturm', short: 'Holzturm', hp: 34, speed: 0.4, loot: 4, harm: 5, weight: 34, boss: true,
              text: 'langsam und zäh, verliert Schicht um Schicht' },
    blackKnight: { name: 'Schwarzer Springer', short: 'Schwarzer Springer', hp: 13, speed: 0.5, loot: 5, harm: 10, boss: true,
              leap: { every: 3.2, cells: 2, time: 0.5 }, text: 'springt über Felder und ist im Sprung nicht zu treffen' },
    blackRook:   { name: 'Schwarzer Turm', short: 'Schwarzer Turm', hp: 34, speed: 0.38, loot: 6, harm: 10, boss: true,
              armor: { pawn: 0.5 }, text: 'gepanzert, Bauern richten nur halben Schaden an' },
    blackQueen:  { name: 'Schwarze Dame', short: 'Schwarze Dame', hp: 25, speed: 0.36, loot: 8, harm: 10, boss: true,
              summon: { every: 7, count: 2, types: ['cone', 'go', 'die'] }, text: 'ruft unterwegs Verstärkung' },
  },

  // Bretter: path = erlaubte Länge des Hauptwegs, budget = Lebenspunkte aller
  // Gegner in Welle 1, growth = Zuwachs der Anzahl,
  // tough = Zuwachs der Zähigkeit pro Welle. Eine Welle kommt immer in etwa
  // spawnTime Sekunden aufs Brett, größere Wellen sind also dichter.
  spawnTime: 26,
  sizes: {
    S: { label: 'Klein',  n: 8,  path: [11, 24], entries: 2, forks: 1, waves: 5, start: 4, budget: 32, growth: 1.2, tough: 1.45, extraMoves: 0, maxRoutes: 2 },
    M: { label: 'Mittel', n: 14, path: [24, 52], entries: 2, forks: 2, waves: 7, start: 8, budget: 40, growth: 1.2, tough: 1.42, extraMoves: 1, maxRoutes: 2 },
    L: { label: 'Groß',   n: 20, path: [40, 85], entries: 3, forks: 3, waves: 8, start: 12, budget: 54, growth: 1.15, tough: 1.33, extraMoves: 2, maxRoutes: 3 },
  },

  // Schlagzug gegen Bosse: Anteil der vollen Leben statt sofortigem Sieg
  bossCapture: 0.12,

  // Endlosmodus: immer neue Wellen, alle fünf Wellen ein Boss
  endless: { label: 'Endlos', n: 14, path: [24, 52], entries: 2, forks: 2, waves: Infinity, start: 8, budget: 36, growth: 1.09, tough: 1.27, extraMoves: 1, maxRoutes: 2 },

  // Schwierigkeitsgrad: moves = Züge pro Welle (große Bretter: plus extraMoves),
  // tough = Gegner-Leben ab Welle 1, growth = zusätzlicher Zuwachs pro Welle
  difficulties: {
    leicht: { moves: 3, tough: 1.2, growth: 1.11 },
    normal: { moves: 2, tough: 1.35, growth: 1.13 },
    schwer: { moves: 2, tough: 1.5, growth: 1.18 }, // ohne Garantie: Karten werden nur bis "normal" geprüft
  },

  lives: 10,
  prepTime: 30,        // Sekunden Vorbereitung
  firstPrepTime: 60,   // vor der ersten Welle etwas länger
  alarmTime: 2.2,      // Sirene, danach kommt der erste Angreifer
  earlyBonusEvery: 15, // je 15 gesparte Sekunden 1 Punkt, höchstens prepTime zählt
  slowMotion: 0.12,    // Tempo in Zeitlupe, wenn in der Welle eine Figur gewählt ist
  slowTime: 2,         // so viele Sekunden reicht die Zeitlupe
  slowRefill: 8,       // Sekunden, bis sie wieder ganz aufgeladen ist
};
