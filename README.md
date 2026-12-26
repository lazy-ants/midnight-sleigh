# Midnight Sleigh

[![ci](https://github.com/lazy-ants/midnight-sleigh/actions/workflows/ci.yml/badge.svg)](https://github.com/lazy-ants/midnight-sleigh/actions/workflows/ci.yml)

It is 23:58:30 on New Year's Eve. Fly the sleigh over a snowy village and drop presents down the chimneys before midnight strikes. A small browser game whose rules are written in Go and run as WebAssembly.

**Play:** https://lazy-ants.github.io/midnight-sleigh/

## How to play

- `W` / `S` or `↑` / `↓` fly up and down. `Space` drops a present. On a phone, drag to fly and tap to drop.
- A present that lands in a chimney scores 100. Land it in the middle for a perfect delivery (+50) and three presents back in the sack.
- Chained deliveries raise the multiplier up to ×5. A miss or a hit resets the chain.
- The dotted line shows where a present would land. The wind bends it, and the wind changes.
- The Grinch runs along the snow with a sack of stolen presents and leaps at the sleigh. If he touches you it costs a life, so fly out of the way after he jumps. A present dropped on him melts his heart: he goes away happy and you get 25 points.
- The panel at the bottom left shows the presents you have left, the one at the bottom right shows the wind.
- The sack holds 8 presents and refills slowly. Chimneys get narrower and the night gets faster as midnight gets closer.
- Reach 00:00:00 with lives left for 500 points each.

## Run it locally

Go 1.26 or newer is all you need.

```sh
make serve    # builds dist/ and serves it on http://localhost:8080
make test     # go vet and go test -race
```

## How it is built

- `internal/game` holds every rule: movement, wind, falling presents, chimneys, the Grinch, scoring and the clock. It has no rendering and no real clock, so the same seed and input always give the same night, and it is covered by unit tests.
- `cmd/wasm` compiles that package to WebAssembly and exposes `newGame(seed)` and `step(dt, up, down, drop)`.
- `web/` draws the view returned by `step` on a canvas and plays the sounds. It contains no game rules.

## License

MIT © Lazy Ants
