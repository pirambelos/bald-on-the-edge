# Bald on the Edge

A Three.js game about a bald climber leaping between cliffs and stone pillars.
Hold to charge, aim, release to leap. Mind the wind, the slippery rims and the
ledges that crumble.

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

