# You Are Here

There is a model of this room on the table. Go into it and you are in the same room, with a model on the table.

![The room, with its model on the table](docs/room.jpg)

| Look behind you | Switch off the lamp |
| --- | --- |
| ![A row of enormous eyes looking down](docs/behind.jpg) | ![The room lit only by its lantern](docs/dark.jpg) |

## What to do

Open `index.html` in a browser with WebGL 2.

- **Go in**, **Go out**: or scroll, or pinch. There is no bottom and no top.
- **Drop the marble** into the model, and wait.
- **Look behind you.** Do it more than once.
- **Switch the lamp**, and watch it go out in one room after another.
- Drag to look around. You can also tap the marble, the lamp or the model.

Keys: `W` `S` in and out, arrows to look, `B` behind, `M` marble, `L` lamp.

## How it works

There is only one room. A ray of light that reaches the model on the table is moved into the room, made about seven times bigger, and carries on. A ray that leaves through the open front or top is moved to the table of the room outside. Every other copy you see comes from that, and so do some things nobody drew: the desk lamp of the room outside is what lights this one, and it shines through the model's little window onto the table.

What you do reaches the other rooms late, and later the further away they are. That is why the big one is still looking at you when you turn round.

| File | What it does |
| --- | --- |
| `world.js` | Where the model sits, the way in, the marble's fall |
| `you.js` | Where everything is, in every room, at one moment |
| `shaders.js` | The room, its materials and its light |
| `room.js` | Runs the shaders |
| `sound.js` | The marble, the switch, and a note that rises for ever |
| `main.js` | Touch, words, and drawing less on slower machines |

Light bouncing around the room is collected live on a coarse grid, so shadows and colours follow whatever moves. When nothing moves, the picture keeps sharpening for a while and then stops drawing.

## Checks

From the top of the repository, `npm test`. One test compares the picture just before and just after you pass from one room into the next, which should look the same.
