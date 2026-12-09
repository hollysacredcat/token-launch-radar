# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/hollysacredcat/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/hollysacredcat/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks the DeFi protocols that record no token by what a token would be worth if their record stayed as it is — a comps multiple read from tokenized peers in the same category, adjusted for seven-day growth and age — and gives each one a concrete farm plan with costs and times.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json
```

Node 22.18 or later, standard library only, nothing to install. The snapshot is the competition kit's sealed `input/snapshot.json` (DefiLlama protocols, fetched 2026-11-14); the program reads it and writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`. Run it twice: both runs write the same bytes.

## The model (radar-2)

`implied value = TVL × category multiple × growth factor × age factor.`

- **Category multiple.** The median market-cap-to-TVL ratio of the tokenized protocols in the same category. A category with fewer than three tokenized peers uses the global median instead. Capped at 3×.
- **Growth factor.** 1 + 0.5 × the protocol's seven-day TVL change, with the change read only between −50% and +100%.
- **Age factor.** 1 + 0.05 per year since DefiLlama began tracking the protocol, up to five years.

The board ranks only protocols that pass the snapshot watchlist's own screen: they record no token, and they are not a wrapped, staked or bridged product, a versioned pool, or an exchange. The board says a protocol *records* no token, never that it has none, and the implied value is this entry's own claim, not a prediction of a launch.

## Layout

- `main.ts` — the entrypoint: reads the snapshot, scores the board, writes the outputs.
- `lib/model.ts` — the snapshot parser, the screen, the comps multiples, the model, the farm plans, the board validation.
- `vendor/makefun-board.ts` — make.fun's dossier library, copied from the competition kit.
- `dashboard/` — the static page: sortable and filterable board, per-protocol detail view with the model's arithmetic and the farm plan, the comparables table, and the already-trading protocols kept off the board. No network, no framework.
- `screenshots/` — the three screenshots: the board, a detail view, and a filtered view.
- `data.js` — the generated board data the dashboard reads (written by `main.ts`, kept at the repository root so the page renders from a static host).

## Screenshots

The three screenshots in `screenshots/` are captures of this dashboard: `1-board.png` (the board), `2-detail.png` (one protocol's detail view), `3-filtered.png` (a filtered view).

---

<sub>Entered on [make.fun](https://make.fun/?ref=6dg75gff&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
