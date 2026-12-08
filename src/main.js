import './style.css';
import { applyTheme } from './theme.js';
import { TEXT } from './strings.js';
import { showFatal } from './hud.js';
import { webglAvailable } from './view/scene.js';
import { Game } from './game.js';

applyTheme();

/** Make an error message safe to put into the fatal-message HTML. */
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

const params = new URLSearchParams(window.location.search);
const seed = params.get('seed')?.trim() || null;

if (!webglAvailable()) {
  showFatal(TEXT.noWebGL);
} else {
  try {
    const game = new Game(document.getElementById('app'), { seed });
    game.run();
    // Handle for debugging and automated play-testing from the browser console.
    window.__bote = game;
  } catch (err) {
    console.error(err);
    // only blame WebGL when it really failed; anything else is shown as it is
    showFatal(webglAvailable() ? TEXT.startupError(escapeHtml(err?.message ?? String(err))) : TEXT.noWebGL);
  }
}
