# Cat-Tetris

A falling-cat puzzle race for phones: reach 6,000 points in the fastest time.

- `index.html`, `style.css`, `game.js`: the whole game, with no build step
- `img/`, `snd/`: pictures and sounds
- Easy settings (target score, points, speed) are at the top of `game.js`

The record book uses Firebase Firestore, collection `catTetrisV3`. The database needs the rules in `firestore-rules.txt`.
