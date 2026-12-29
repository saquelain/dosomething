# Tongue Tied

A one-button game about a round frog who swings by his tongue.

| | | |
| --- | --- | --- |
| ![Swinging through the swamp in the morning](docs/morning.jpg) | ![Full of flies at sunset](docs/sunset.jpg) | ![The swamp at night](docs/night.jpg) |

## Play

Open `index.html` in a browser. There is nothing to install or build. It works with a mouse, a finger, or the space bar.

- **Hold** to grab the ringed flower. **Let go** to fly.
- Eat flies. Eight fill him up, and a full frog burps himself out of the pond once.
- Lily pads bounce you, then sink.
- Pink buds snap if you hang on for a second. Dragonflies carry you along.

The swamp is different every time and gets harder as you go. Your best distance is kept in the browser.

## Files

| File | What it does |
| --- | --- |
| `world.js` | The game itself: physics, level making, rules. No drawing, no browser. |
| `draw.js` | Paints the frog and the swamp. There are no image files. |
| `sound.js` | Makes the sounds from tones and noise. There are no audio files. |
| `main.js` | Input, score, pausing. |

## Checks

From the top of the repository:

```bash
npm test
```

A bot that looks ahead must cross every test swamp to 300 m without falling, so the levels are possible. The page is also played in a real browser if Playwright is installed.

To see how far players of different skill get:

```bash
npm run playtest
```
