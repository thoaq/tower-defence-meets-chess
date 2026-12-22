// Die Kampagne: 20 Level in fünf Kapiteln. Karten entstehen zufällig, der
// Startwert "seed" legt fest, welche Karte ein Level beim ersten Versuch zeigt.
// Diese 20 Karten sind geprüft ("first" = Nummer des passenden Versuchs) und
// laden ohne erneute Prüfung. Nach Änderungen an den Spielwerten neu prüfen.
globalThis.TD = globalThis.TD || {};

(() => {
  // Grundwerte je Kapitel
  const CHAPTERS = [
    { name: 'Das stille Brett', n: 8, path: [10, 22], entries: 2, forks: 0, maxRoutes: 1, extraMoves: 0, pieces: ['pawn'], enemies: ['cone'] },
    { name: 'Würfelglück', n: 10, path: [14, 30], entries: 2, forks: 1, maxRoutes: 2, extraMoves: 0, pieces: ['pawn', 'knight'], enemies: ['cone', 'go'] },
    { name: 'Hohe Stapel', n: 13, path: [22, 46], entries: 2, forks: 2, maxRoutes: 2, extraMoves: 1, pieces: ['pawn', 'knight', 'bishop'], enemies: ['cone', 'go', 'die'] },
    { name: 'Dominoeffekt', n: 16, path: [30, 62], entries: 2, forks: 2, maxRoutes: 2, extraMoves: 1, pieces: ['pawn', 'knight', 'bishop', 'rook'], enemies: ['cone', 'go', 'die', 'stack'] },
    { name: 'Die letzte Partie', n: 20, path: [40, 85], entries: 3, forks: 3, maxRoutes: 3, extraMoves: 2, pieces: ['pawn', 'knight', 'bishop', 'rook', 'queen'], enemies: ['cone', 'go', 'die', 'stack', 'domino'] },
  ];

  // show: was die Einführungskarte zeigt, debut: neue Gegnerart
  const LEVELS = [
    // I
    { name: 'Der erste Zug', seed: 100, entries: 1, waves: 3, start: 4, budget: 16, growth: 1.25, tough: 1.15, show: 'pawn', text: 'Bauern schießen ein Feld weit diagonal. Stelle sie dicht an den Weg, am besten in die Kurven.' },
    { name: 'Zwei Wege', seed: 212, waves: 3, start: 4, budget: 20, growth: 1.25, tough: 1.25, show: 'pawn', text: 'Die Angreifer kommen jede Welle anders. Ziehe deine Figuren dorthin, wo du sie brauchst, oder verbessere sie mit Punkten.' },
    { name: 'Kieselregen', seed: 327, waves: 4, start: 4, budget: 22, growth: 1.2, tough: 1.25, debut: 'go', show: 'go', text: 'Go-Steine sind schwach, aber schnell. Viele günstige Bauern helfen mehr als wenige starke.' },
    { name: 'Die schwarze Flut', seed: 438, waves: 4, start: 5, budget: 26, growth: 1.25, tough: 1.25, enemies: ['cone', 'go'], finale: { only: 'go' }, show: 'go', text: 'Die letzte Welle besteht nur aus Go-Steinen. Halte dir Züge für den Notfall frei: Ein Schlagzug fegt einen Gegner sofort vom Brett.' },
    // II
    { name: 'Rösselsprung', seed: 540, waves: 4, start: 6, budget: 30, growth: 1.2, tough: 1.3, show: 'knight', text: 'Der Springer trifft über Löcher und Figuren hinweg und beschädigt auch Gegner auf den Nachbarfeldern.' },
    { name: 'Sechs Augen', seed: 631, waves: 4, start: 6, budget: 32, growth: 1.2, tough: 1.32, debut: 'die', show: 'die', text: 'Die Augenzahl zeigt, wie viel Kraft ein Würfel noch hat. Er macht doppelten Schaden am König.' },
    { name: 'Wechselnde Tore', seed: 754, enemies: ['cone', 'go', 'die'], waves: 5, start: 6, budget: 32, growth: 1.2, tough: 1.34, show: 'die', text: 'Jetzt greifen sie auf zwei Wegen zugleich an. Achte vor jeder Welle auf die Pfeile.' },
    { name: 'Der schwarze Springer', seed: 811, enemies: ['cone', 'go', 'die'], waves: 5, start: 7, budget: 34, growth: 1.18, tough: 1.34, finale: { boss: 'blackKnight' }, show: 'blackKnight', text: 'Er überspringt Felder und ist im Sprung nicht zu treffen. Erreicht er den König, ist es schachmatt.' },
    // III
    { name: 'Lange Diagonalen', seed: 934, waves: 5, start: 8, budget: 36, growth: 1.18, tough: 1.36, show: 'bishop', text: 'Der Läufer schießt schnell über ganze Diagonalen, bis ein Loch oder eine eigene Figur im Weg steht.' },
    { name: 'Doppelt gestapelt', seed: 1012, first: 1, waves: 5, start: 8, budget: 38, growth: 1.18, tough: 1.37, debut: 'stack', show: 'stack', text: 'Ein Damestein-Stapel zerfällt in zwei Steine. Ein Schlagzug nimmt dagegen den ganzen Stapel mit.' },
    { name: 'Am Scheideweg', seed: 1112, first: 1, enemies: ['cone', 'go', 'die', 'stack'], forks: 3, waves: 6, start: 9, budget: 38, growth: 1.18, tough: 1.37, show: 'stack', text: 'Die Wege verzweigen sich. Suche Plätze, die mehrere davon zugleich abdecken.' },
    { name: 'Der Holzturm', seed: 1259, first: 2, enemies: ['cone', 'go', 'die', 'stack'], waves: 6, start: 9, budget: 38, growth: 1.18, tough: 1.37, finale: { boss: 'tower' }, show: 'tower', text: 'Langsam, aber sehr zäh. Er verliert Schicht um Schicht und kostet den König fünf Leben.' },
    // IV
    { name: 'Freie Bahn', seed: 1304, waves: 6, start: 10, budget: 42, growth: 1.17, tough: 1.36, show: 'rook', text: 'Der Turm durchschlägt alle Gegner in seiner Bahn. Stelle ihn an das Ende langer Geraden.' },
    { name: 'Dominoeffekt', seed: 1427, waves: 6, start: 10, budget: 44, growth: 1.17, tough: 1.36, debut: 'domino', show: 'domino', text: 'Fällt ein Dominostein, reißt er den nächsten mit. Triff den vordersten zuerst.' },
    { name: 'Von allen Seiten', seed: 1503, first: 1, enemies: ['cone', 'go', 'die', 'stack', 'domino'], entries: 3, waves: 7, start: 11, budget: 44, growth: 1.16, tough: 1.35, show: 'domino', text: 'Drei Eingänge, ein König. Verteile deine Figuren gut und spare Züge auf.' },
    { name: 'Der schwarze Turm', seed: 1659, enemies: ['cone', 'go', 'die', 'stack', 'domino'], waves: 7, start: 11, budget: 44, growth: 1.16, tough: 1.35, finale: { boss: 'blackRook' }, show: 'blackRook', text: 'Seine Panzerung halbiert den Schaden von Bauern. Setze auf Türme, Läufer und Springer.' },
    // V
    { name: 'Die Dame', seed: 1728, waves: 7, start: 14, budget: 52, growth: 1.15, tough: 1.33, show: 'queen', text: 'Deine stärkste Figur schießt in alle acht Richtungen. Du darfst nur eine haben, also wähle ihren Platz mit Bedacht.' },
    { name: 'Spieleabend', seed: 1846, first: 1, waves: 7, start: 14, budget: 54, growth: 1.15, tough: 1.33, show: 'queen', text: 'Alle Spiele sind gekommen. Jetzt zählt, was du gelernt hast.' },
    { name: 'Belagerung', seed: 1907, first: 1, waves: 8, start: 15, budget: 56, growth: 1.15, tough: 1.33, finale: { boss: 'tower' }, show: 'tower', text: 'Acht Wellen, und am Ende rollt noch einmal der Holzturm heran.' },
    { name: 'Die schwarze Dame', seed: 2004, first: 6, waves: 8, start: 15, budget: 56, growth: 1.15, tough: 1.33, finale: { boss: 'blackQueen' }, show: 'blackQueen', text: 'Sie ruft unterwegs Verstärkung. Besiege sie, und das Schachbrett gehört wieder dir.' },
  ];

  TD.CHAPTERS = CHAPTERS;
  TD.LEVELS = LEVELS.map((level, i) => ({ ...CHAPTERS[Math.floor(i / 4)], chapter: Math.floor(i / 4), number: i + 1, label: `Level ${i + 1}`, ...level }));

  TD.generateLevel = (number, seed) => {
    const spec = TD.LEVELS[number - 1];
    return seed === undefined ? TD.generateMap(spec.seed, 'K', spec, spec.first || 0) : TD.generateMap(seed, 'K', spec);
  };

  // Drei Sterne ohne nennenswerten Schaden, zwei mit mindestens sechs Leben
  TD.starsFor = (lives) => (lives >= 9 ? 3 : lives >= 6 ? 2 : 1);
})();
