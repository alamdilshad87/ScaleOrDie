# ScaleOrDie

A tower-defense game about system design. Wire up a system, then keep it alive through 10 waves of traffic.

**Play:** open `index.html` in a browser. Nothing to install. Progress saves in that browser between waves.

New to this? Choose "Teach me as I play". A coach gives you steps and reasons before each wave, the bar under the board explains what is happening, and the Guide covers every part and idea.

## Controls

| Action | How |
|---|---|
| Place a part | Click it in the bar (or press 1 to 7), then click the board. Shift places several |
| Wire two parts | Drag from one to the other, in the direction requests travel |
| Change a part or wire | Click it |
| Start, pause | Space |
| Speed | F |
| Guide | G |
| Sell or remove | Delete |
| Cancel | Escape |
| Undo, between waves | Ctrl+Z |

## Changing the game

- `src/config.js`: parts, prices, wiring rules, waves and postmortem advice
- `src/lessons.js`: the coach's steps, guide pages and questions

- `src/sim.js`: the rules, with no drawing code
- `src/render.js`: the board
- `src/coach.js`: works out the next step, mistakes and live explanations
- `src/ui.js`: panels and dialogs
- `src/main.js`: input, saving and the main loop

After changing numbers, check the game is still winnable but not trivial:

```
node --test tests/sim.test.js
node tests/strategies.js
```

The second command prints how three scripted players fare, wave by wave. One of them follows the coach exactly, and the tests require it to win.
