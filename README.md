# Flyer-Tracker

- `docs/` die App (ohne Build-Schritt), `docs/core.js` ist die Auswertung. `test/demo.js` simuliert einen Verteiler für Tests und Vorschau.
- Tests: `npm test`
- iPhone / Web: GitHub Pages liefert `docs/` aus (Settings, Pages, Branch `main`, Ordner `/docs`), in Safari öffnen, Teilen, „Zum Home-Bildschirm“.
- Android: `npx cap sync android`, dann `cd android && ./gradlew assembleRelease` (Node 24, JDK 21, Android SDK 37).
- `android/app/flyer.keystore` und `flyer.keystore.properties` aufbewahren: Updates lassen sich nur installieren, wenn sie damit signiert sind. Beide sind nicht in Git.
