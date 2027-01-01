# Midnight Sleigh

[![ci](https://github.com/lazy-ants/midnight-sleigh/actions/workflows/ci.yml/badge.svg)](https://github.com/lazy-ants/midnight-sleigh/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

It is 23:58:30 on New Year's Eve. Fly Santa's sleigh over a snowy village and drop presents down the chimneys before midnight strikes, while little Grinches on rocket packs try to snatch the presents. A small browser game whose rules are written in Go and run as WebAssembly.

![A sleigh full of presents flies over a village of lit houses and Christmas trees while a Grinch on a rocket pack flies towards it](docs/screenshot-night.jpg)

**Play it:** https://lazy-ants.github.io/midnight-sleigh/

## How to play

- **Keyboard:** `W` / `S` or `↑` / `↓` fly up and down, `Space` drops a present, `F` toggles full screen, `P` or `Esc` pauses, `M` switches the sound off. A mouse click also drops a present.
- **Phone or tablet:** hold **▲** or **▼** on the left to fly and tap **DROP** on the right. You can use both thumbs at once. The buttons in the top right corner enter full screen, pause and switch the sound off.
- **Landscape only:** the game asks you to turn an upright phone and pauses until you do. It also tries to lock the screen to landscape when it goes full screen. On an iPhone, Safari cannot go full screen from a page, so the start card has a **Play in full screen on iPhone** button that shows how: Share, then Add to Home Screen, and open the game from there.
- The game pauses by itself when its tab or window is in the background.
- The game fills the whole window: a wider screen shows more of the village, a taller one more sky.
- A present keeps the sleigh's forward speed, so it lands ahead of where you let it go: release it a little before the chimney.
- Grinches fly straight at the sleigh and drift towards your height. A touch costs a life, so change height in time. A present dropped on one melts his heart: he goes away happy.
- The sack at the bottom left shows the presents you have left. It holds 8 and refills slowly.

| Event | Score |
|---|---|
| Present down a chimney | 100 |
| Perfect delivery, dead centre | +50, and 3 presents back in the sack (2 for an ordinary hit) |
| Grinch won over with a present | 25 |
| Chain of deliveries | multiplier up to ×5; a miss or a hit resets it |
| Reaching 00:00:00 | 500 per life left |

You have 5 lives. The night gets faster and the chimneys narrower as midnight gets closer. Your best score is kept in your browser only, and a night that beats it says so on the end card. The end-of-night card also shows how many deliveries were dead centre and your longest chain.

If a phone shows a new page with old behaviour, the build number on the start card tells you which files it has: the build adds a checksum to every file URL, so a reload always fetches matching files.

## Run it locally

You need Go 1.26 or newer. There are no other dependencies.

```sh
make serve    # builds dist/ and serves it on http://localhost:8080
make test     # go vet and go test -race
make test-page  # tests the page script in Node (Node 18 or newer)
make smoke    # builds dist/ and plays a few frames of the wasm in Node (Node 18 or newer)
make web      # only builds dist/
```

## How it is built

- `internal/game` holds every rule: movement, falling presents, chimneys, Grinches, scoring and the clock. It has no rendering and no real clock, so a seed and an input always replay the same night.
- `cmd/wasm` compiles that package to WebAssembly and exposes `newGame(seed)`, `setViewWidth(w)` and `step(dt, up, down, drop)`, which returns the current view as JSON.
- `web/` draws that view on a canvas, plays the sounds and reads the keyboard, mouse and touch buttons. It also holds the web app manifest and icons, so the page can be added to a home screen. It contains no game rules.
- `.github/workflows` runs the tests and the WebAssembly build on every push and publishes the page to GitHub Pages.

## Tests

`go test ./...` covers scoring, chimneys, lives, the clock, determinism, the wide-screen village and the Grinch's behaviour. An autopilot test plays 20 whole nights with a crude bot and fails if the game becomes impossible to win, or if a night can be won without dropping a single present.

`scripts/page.test.mjs` runs `web/game.js` against a stub page and checks the keys, the cards over the game and what happens when the browser refuses to store the score.

## License

MIT © Lazy Ants
