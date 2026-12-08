import { describe, it, expect } from 'vitest';
import { RaceInput } from '../src/raceInput.js';

describe('race input', () => {
  it('W A D drive player 1 and the arrows player 2, independently', () => {
    const inp = new RaceInput({ maxAim: 1, keyRate: 1 });
    inp.keyDown('KeyW');
    inp.keyDown('ArrowRight');
    inp.update(0.5);
    expect(inp.held(0)).toBe(true);
    expect(inp.held(1)).toBe(false);
    expect(inp.aim(0)).toBe(0);
    expect(inp.aim(1)).toBeCloseTo(-0.5); // right = negative yaw
    expect(inp.drainEvents(0).map((e) => e.type)).toEqual(['press']);
    expect(inp.drainEvents(1)).toEqual([]);
    inp.keyUp('KeyW');
    inp.keyDown('KeyA');
    inp.update(0.25);
    expect(inp.drainEvents(0).map((e) => e.type)).toEqual(['release']);
    expect(inp.aim(0)).toBeCloseTo(0.25);
    expect(inp.keyDown('Space')).toBe(false); // not a race control
  });

  it('gamepads: stick aims, the A button charges, one pad per player', () => {
    const inp = new RaceInput({ maxAim: 1, keyRate: 1, deadzone: 0.2 });
    const pad = (x, pressed) => ({ connected: true, axes: [x, 0], buttons: [{ pressed }] });
    inp.readPads([pad(-1, true), pad(0.1, false)]);
    inp.update(0.5);
    expect(inp.held(0)).toBe(true);
    expect(inp.aim(0)).toBeCloseTo(0.5); // pushed left
    expect(inp.aim(1)).toBe(0); // inside the deadzone
    inp.readPads([null, pad(0, true)]);
    inp.update(0.1);
    expect(inp.held(0)).toBe(false);
    expect(inp.held(1)).toBe(true);
  });

  it('losing focus cancels holds instead of releasing them', () => {
    const inp = new RaceInput();
    inp.keyDown('ArrowUp');
    inp.update(0.01);
    inp.drainEvents(1);
    inp.clearHeld();
    expect(inp.drainEvents(1).map((e) => e.type)).toEqual(['cancel']);
    inp.update(0.01);
    expect(inp.drainEvents(1)).toEqual([]);
  });
});
