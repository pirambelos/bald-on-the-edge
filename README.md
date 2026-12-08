# Bald on the Edge

A Three.js game about a bald climber leaping between cliffs and stone pillars.
Hold to charge, aim, release to leap. Mind the wind, the slippery rims and the
ledges that crumble.

## How a run works

Each ledge you reach adds one to your score. Hold longer for a stronger jump,
then release when your aim lines up. Wind can push you off course; a well-timed
rope swing can carry you past a gap. A fall ends the run.

- **Daily climb:** everyone gets the same course for the UTC date and three attempts.
- **Ghost and replay:** race alongside your personal best, or scrub through a fall
  in slow motion to see where the jump went wrong.
- **Checkpoint practice:** retry a tricky section without changing your best score or ghost.
- **Controls and language:** play with mouse, keyboard or touch, in English or Brazilian Portuguese.

## Run

```sh
npm install
npm run dev       # dev server (http://localhost:5173)
npm test          # headless unit tests (Vitest)
npm run build     # static build in dist/ (works from any web server)
npm run preview   # serve dist/ locally
```

`?seed=anything` in the URL fixes the course seed.

## Controls

| Action | Mouse | Keyboard | Touch |
| --- | --- | --- | --- |
| Charge / leap | hold / release button | hold / release Space | hold / lift finger |
| Aim | move cursor left/right | Left/Right or A/D | drag sideways while holding |
| Hook / let go of a rope anchor (in the air) | hold / release button | hold / release Space | hold / lift finger |
| Start / restart | click | Space, Enter, R | tap |
| Daily climb (same course for everyone, 3 attempts a day) | start-screen button | - | start-screen button |
| Restart from the last checkpoint (after a fall) | game-over button | C | game-over button |
| Watch the fall (game over): pause / scrub / close | buttons and slider | Space / arrows / Esc | buttons and slider |
| Mute / volume | start-screen button and slider | M | start-screen button and slider |
| Show / hide the ghost of your best run | start-screen button | G (start / game-over screen) | start-screen button |

