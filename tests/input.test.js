import { describe, it, expect } from 'vitest';
import { Input } from '../src/input.js';

describe('input', () => {
  it('space press/release produce one event each and ignore key repeat', () => {
    const inp = new Input();
    inp.keyDown('Space');
    inp.keyDown('Space', true);
    inp.keyUp('Space');
    expect(inp.drainEvents().map((e) => e.type)).toEqual(['press', 'release']);
  });

  it('arrows and A/D steer the aim within limits (left = positive yaw)', () => {
    const inp = new Input({ maxAim: 1, keyRate: 1 });
    inp.keyDown('ArrowLeft');
    inp.update(0.5);
    expect(inp.aim).toBeCloseTo(0.5);
    inp.update(5);
    expect(inp.aim).toBe(1);
    inp.keyUp('ArrowLeft');
    inp.keyDown('KeyD');
    inp.update(3);
    expect(inp.aim).toBe(-1);
  });

  it('mouse aims by cursor position and charges while held', () => {
    const inp = new Input({ maxAim: 1 });
    inp.pointerMove(1, 'mouse', 0.5);
    expect(inp.aim).toBeCloseTo(0);
    inp.pointerMove(1, 'mouse', 1);
    expect(inp.aim).toBeCloseTo(-1); // screen right aims right
    inp.pointerDown(1, 'mouse', 0.25);
    expect(inp.aim).toBeCloseTo(0.5);
    inp.pointerUp(1, 'mouse');
    expect(inp.drainEvents().map((e) => e.type)).toEqual(['press', 'release']);
  });

  it('touch aims by dragging relative to the touch start', () => {
    const inp = new Input({ maxAim: 1, touchGain: 1 });
    inp.pointerDown(7, 'touch', 0.8);
    expect(inp.aim).toBe(0);
    inp.pointerMove(7, 'touch', 0.7);
    expect(inp.aim).toBeCloseTo(0.2);
    inp.pointerMove(8, 'touch', 0.1); // other fingers are ignored
    expect(inp.aim).toBeCloseTo(0.2);
    inp.pointerUp(7, 'touch');
    expect(inp.drainEvents().map((e) => e.type)).toEqual(['press', 'release']);
  });

  it('losing focus cancels a held charge instead of releasing it (no jump on alt-tab)', () => {
    const inp = new Input();
    inp.keyDown('Space');
    inp.clearHeld();
    expect(inp.drainEvents().map((e) => e.type)).toEqual(['press', 'cancel']);
    expect(inp.held).toBe(false);
    inp.keyUp('Space'); // the key-up that arrives later does nothing
    expect(inp.drainEvents()).toEqual([]);
  });

  it('keyboard and mouse hold the charge independently', () => {
    const inp = new Input();
    inp.keyDown('Space');
    inp.pointerDown(1, 'mouse', 0.5);
    inp.keyUp('Space'); // mouse still held: no release yet
    expect(inp.held).toBe(true);
    inp.pointerUp(1, 'mouse');
    expect(inp.held).toBe(false);
    expect(inp.drainEvents().map((e) => e.type)).toEqual(['press', 'release']);
    // a stray key-up while only the mouse holds does not release it
    inp.pointerDown(2, 'mouse', 0.5);
    inp.keyUp('Space');
    expect(inp.held).toBe(true);
    expect(inp.drainEvents().map((e) => e.type)).toEqual(['press']);
  });

  it('G asks to toggle the ghost', () => {
    const inp = new Input();
    inp.keyDown('KeyG');
    inp.keyDown('KeyG', true);
    expect(inp.drainEvents()).toEqual([{ type: 'toggleGhost', source: 'key' }]);
  });

  it('M asks to toggle the sound', () => {
    const inp = new Input();
    inp.keyDown('KeyM');
    expect(inp.drainEvents()).toEqual([{ type: 'toggleMute', source: 'key' }]);
  });

  it('C asks to restart from the checkpoint', () => {
    const inp = new Input();
    inp.keyDown('KeyC');
    expect(inp.drainEvents()).toEqual([{ type: 'checkpoint', source: 'key' }]);
  });
});
