# Tower Defence Meets Chess

**[Jetzt im Browser spielen](https://thoaq.github.io/tower-defence-meets-chess/)**

![Eine laufende Welle: Schachfiguren verteidigen den goldenen König gegen Dominosteine, Go-Steine und Damesteine](screenshot.jpg)

Oder `index.html` im Browser öffnen. Es ist keine Installation nötig, das Spiel läuft auch ohne Internet (dann mit einer Ersatzschrift).

| Datei | Inhalt |
|---|---|
| `js/config.js` | Alle Spielwerte: Kosten, Schaden, Gegner, Brettgrößen, Schwierigkeit |
| `js/map.js` | Zufallskarten, Karten-Codes, Angriffswellen |
| `js/campaign.js` | Die 20 Level der Kampagne |
| `js/game.js` | Spielregeln und simulierter Spieler, ohne Grafik |
| `js/models.js` | 3D-Modelle der Figuren, Gegner und Brettteile |
| `js/render3d.js` | 3D-Grafik mit Licht und Schatten, Farben und Materialien |
| `js/render.js` | Kamera, Minikarte, Beschriftungen, einfache Ersatzgrafik |
| `js/sound.js` | Geräusche und Musik, im Browser erzeugt |
| `js/main.js` | Menü und Bedienung |
| `style.css` | Aussehen von Menüs und Leisten |

Ein Karten-Code gilt nur, solange die Werte in `config.js` gleich bleiben.

## Lizenz

[MIT](LICENSE)
