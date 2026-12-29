# Tributary

A logic puzzle about rivers. Draw the streams so that every cell drains to the sea and every number reads true. When you finish, the land around your rivers appears as a survey map.

| In play | Finished |
| --- | --- |
| ![A half-drawn puzzle with a hint showing](docs/play.jpg) | ![The finished sheet as a contour map](docs/map.jpg) |

## Play

Open [`dist/tributary.html`](dist/tributary.html) in a browser. It is one file and needs no server. It loads two typefaces from Google Fonts when it is online and uses system fonts when it is not.

There are four new sheets a day, the same for everyone, and as many more as you like in sizes from 5×5 to 9×9. Progress and finished maps are kept in the browser.

## Rules

1. Each cell sends its water to one neighbour, and all of it must reach the sea at a river mouth.
2. A number says how many cells drain through that cell, counting itself.
3. Streams never run in a loop.

Every puzzle has exactly one solution and can be finished by reasoning, without guessing.

I looked for an existing puzzle with these rules and did not find one. That was two web searches, not a proof.

## In the terminal

```bash
node bin/tributary.js new --size 7 --grade hard --seed anything --solution --explain
```

`--explain` prints the full reasoning, one stream at a time.

## How it works

There are no dependencies. You need Node 20 or later to run the tools.

| File | What it does |
| --- | --- |
| `src/core/solver.js` | Complete solver, by propagation and search. It is the referee: it counts solutions. |
| `src/core/logic.js` | Solver that reasons as a person would. Every conclusion records the facts it rests on. |
| `src/core/generate.js` | Draws a random river system, then removes numbers while the rest can still be reasoned out. |
| `src/core/hint.js` | Finds the easiest next stream and puts the reasons into words. |
| `src/core/terrain.js` | Works the hills back from the rivers, and traces the contours. |
| `src/web/` | The page: game state, map painting, input, saved games. |
| `scripts/build.js` | Joins the modules into the single page in `dist/`. |

### Difficulty

A puzzle's grade is the hardest kind of rule it needs.

| Grade | Needs |
| --- | --- |
| Easy | Sums and limits around one cell, with extra numbers left in |
| Medium | The same rules, with as few numbers as they allow |
| Hard | Regions: pockets with one way out, and big flows that must share a river |
| Expert | Weighing every mix of neighbours that could feed a cell |

### The hills

The puzzle fixes only the rivers. Each stream's bed climbs from the sea, steeply where it carries little water and gently where it carries much, which is how real rivers behave (Flint's law). The ground rises from the nearest bed, and ridges form where two valleys meet.

## Checks

```bash
npm test
```

- The complete solver is compared with plain enumeration, and on blank boards with the exact count given by Kirchhoff's matrix-tree theorem.
- Every fact the reasoning solver derives is tested against all river systems of a small board, keeping only the numbers its explanation cites. This catches wrong rules and also hints that leave out a reason.
- Following hints and nothing else must solve every puzzle.
- The built page is played in a real browser by mouse, touch and keyboard. These tests need Playwright and are skipped without it.

To make a batch of puzzles and check that each has one solution:

```bash
npm run survey -- 200 7
```

## Changing it

`npm start` serves the page at `http://127.0.0.1:8080`, rebuilt on each load. Run `npm run build` before committing; a test checks that `dist/` is up to date.

Changing the generator changes which puzzle each seed gives, including the daily ones. A test pins one known seed so that this cannot happen by accident.
