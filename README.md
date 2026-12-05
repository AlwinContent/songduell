# Songduell

Song-Battle für Freunde, Discord und Streams. Der Host erstellt ein Spiel, alle anderen machen über den Link mit, ohne Konto. Die Songs treten im K.-o.-Turnier 1 gegen 1 an, alle stimmen am eigenen Gerät ab, bis ein Sieger feststeht.

Es gibt keine Abhängigkeiten, du brauchst nur Node.js 18 oder neuer.

## Lokal starten

```
node server.js
```

Dann http://localhost:3000 öffnen. Im selben WLAN können andere über `http://DEINE-IP:3000` mitspielen.

## Kostenlos online stellen (Render)

1. Lade diesen Ordner als Repository auf GitHub hoch.
2. Auf https://render.com mit GitHub anmelden und **New → Web Service** wählen, dann das Repository auswählen.
3. Einstellungen:
   - Runtime: **Node**
   - Build Command: `npm install` (es wird nichts installiert, das Feld darf aber nicht leer sein)
   - Start Command: `node server.js`
   - Instance Type: **Free**
4. Auf **Deploy** klicken. Danach bekommst du eine öffentliche Adresse wie `https://songduell-xyz.onrender.com`.

Andere Anbieter wie Railway, Fly.io oder ein eigener VPS funktionieren genauso: Start-Befehl `node server.js`, den Port liest der Server aus der Variablen `PORT`.

## Gut zu wissen

- Die Spiele liegen im Arbeitsspeicher. Startet der Server neu, sind laufende Spiele weg. Ungenutzte Spiele werden nach 8 Stunden gelöscht.
- Bei Render Free schläft der Server nach etwa 15 Minuten ohne Besucher ein. Der erste Aufruf danach dauert dann bis zu einer Minute.
- Der Server läuft als einzelne Instanz. Bitte nicht auf mehrere Instanzen skalieren.
- Münzwurf: Der Host kann ein Duell per Münze entscheiden lassen. Alle sehen die Animation, danach geht es automatisch weiter. Bei Gleichstand wird der Button rot hervorgehoben.
- Eingebettete Player gibt es für YouTube, Spotify, SoundCloud, Apple Music und Suno. Bei Spotify und Apple Music hört man ohne Login nur eine Vorschau, über „Anhören ↗“ geht der ganze Song.
