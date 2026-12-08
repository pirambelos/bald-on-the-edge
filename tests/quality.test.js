import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { QUALITY } from "../src/config.js";
import { QUALITY_VIEW } from "../src/viewConfig.js";
import {
  FrameRateProbe,
  decideQuality,
  effectiveQuality,
  isSoftwareRenderer,
  QUALITY_LEVELS,
} from "../src/core/quality.js";
import { SettingsStore } from "../src/core/settings.js";
import { Session } from "../src/core/session.js";
import { Course } from "../src/core/world.js";
import { Scoreboard, createMemoryStorage } from "../src/core/scoring.js";
import { RainView, WindStreaks, SnowView } from "../src/view/effects.js";
import { solveSoon } from "./helpers.js";

const current = (store) => ({
  quality: store.values.quality,
  source: store.values.qualitySource,
});
const fps = (rate, seconds = QUALITY.warmup + QUALITY.window + 0.5) => {
  const p = new FrameRateProbe();
  for (let t = 0; t < seconds && !p.done; t += 1 / rate) p.feed(1 / rate);
  return p;
};

describe("graphics quality: the automatic choice", () => {
  it("recognises software renderers and a failed hardware check", () => {
    expect(
      isSoftwareRenderer(
        "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)",
      ),
    ).toBe(true);
    expect(isSoftwareRenderer("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(isSoftwareRenderer("Microsoft Basic Render Driver")).toBe(true);
    expect(
      isSoftwareRenderer(
        "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)",
      ),
    ).toBe(false);
    expect(isSoftwareRenderer("Apple M2", true)).toBe(true); // no hardware acceleration
    expect(isSoftwareRenderer("")).toBe(false);
  });

  it("measures the frame rate only after the warm-up, over the window", () => {
    const p = new FrameRateProbe();
    p.feed(QUALITY.warmup); // a slow first frame (loading) is not counted
    expect(p.fps).toBeNull();
    expect(fps(20).fps).toBeCloseTo(20, 0);
    expect(fps(60).fps).toBeCloseTo(60, 0);
    expect(fps(60, QUALITY.warmup + QUALITY.window / 2).done).toBe(false);
  });

  it("software renderer: Low at once; otherwise the measured fps decides", () => {
    const none = { quality: null, source: null };
    expect(decideQuality(none, { software: true })).toEqual({
      quality: "low",
      source: "auto",
    });
    expect(decideQuality(none, {})).toBeNull(); // still measuring
    expect(decideQuality(none, { fps: fps(20).fps })).toEqual({
      quality: "low",
      source: "auto",
    });
    expect(decideQuality(none, { fps: QUALITY.minFps - 0.5 }).quality).toBe(
      "low",
    );
    expect(decideQuality(none, { fps: fps(60).fps })).toEqual({
      quality: "high",
      source: "auto",
    });
    expect(effectiveQuality(none)).toBe(QUALITY.meanwhile);
  });

  it("a level the player picked is never overridden", () => {
    const store = new SettingsStore();
    expect(store.setQuality("high")).toBe(true);
    expect(decideQuality(current(store), { software: true })).toBeNull();
    expect(decideQuality(current(store), { fps: 5 })).toBeNull();
    expect(store.setAutoQuality("low")).toBe(false);
    expect(store.values).toMatchObject({
      quality: "high",
      qualitySource: "user",
    });
    expect(store.setQuality("ultra")).toBe(false);
  });

  it("the choice, automatic or picked, is saved and restored (and not decided again)", () => {
    const storage = createMemoryStorage();
    const a = new SettingsStore(storage);
    expect(a.values.quality).toBeNull();
    a.setAutoQuality("low");
    const b = new SettingsStore(storage);
    expect(b.values).toMatchObject({ quality: "low", qualitySource: "auto" });
    expect(decideQuality(current(b), { fps: 120 })).toBeNull(); // decided on the first launch
    b.setQuality("medium");
    const c = new SettingsStore(storage);
    expect(c.values).toMatchObject({
      quality: "medium",
      qualitySource: "user",
    });
    storage.setItem(
      QUALITY_KEY(c),
      JSON.stringify({ ...c.values, quality: "ultra", qualitySource: "user" }),
    );
    expect(new SettingsStore(storage).values.quality).toBeNull(); // junk is dropped
  });
});
const QUALITY_KEY = (store) => store.key;

describe("graphics quality: what it changes", () => {
  it("every level is described, Low being the lightest", () => {
    for (const q of QUALITY_LEVELS) expect(QUALITY_VIEW[q]).toBeDefined();
    const { low, medium, high } = QUALITY_VIEW;
    expect(low).toMatchObject({
      shadows: false,
      bloom: false,
      dof: false,
      mountains: "simple",
    });
    expect(low.particles).toBeLessThan(medium.particles);
    expect(low.pixelScale).toBeLessThan(high.pixelScale);
    expect(high).toMatchObject({
      shadows: true,
      bloom: true,
      dof: true,
      mountains: "full",
      particles: 1,
    });
  });

  it("particles are cut to the level’s share at once, and restored", () => {
    for (const P of [RainView, WindStreaks, SnowView]) {
      const p = new P();
      const total = p.positions.length / 6;
      p.setQuality(QUALITY_VIEW.low.particles);
      expect(p.active).toBe(Math.round(total * QUALITY_VIEW.low.particles));
      expect(p.lines.geometry.drawRange.count).toBe(p.active * 2);
      p.update(1 / 60, 0, 0, 0, { x: 1, y: 0, z: 0 }, 1, 0);
      p.setQuality(1);
      expect(p.active).toBe(total);
    }
  });

  it("only presentation knows about the level: no game rule or play object reads it", () => {
    const core = readdirSync("src/core").filter(
      (f) => !["quality.js", "settings.js"].includes(f),
    );
    for (const f of core)
      expect(readFileSync(`src/core/${f}`, "utf8"), f).not.toMatch(/quality/i);
    for (const f of ["worldView.js", "rocks.js", "wildlife.js", "player.js"]) {
      let src = "";
      try {
        src = readFileSync(`src/view/${f}`, "utf8");
      } catch {
        continue;
      }
      expect(src, f).not.toMatch(/QUALITY/);
    }
  });

  it("play is the same at every level, switched mid-run too, through the crags, snow and summit", () => {
    const play = (levels) => {
      const store = new SettingsStore();
      const s = new Session({
        scoreboard: new Scoreboard(createMemoryStorage(), "best"),
      });
      const trace = [];
      for (const startIndex of [0, 60, 120]) {
        s.start("quality-same", { startIndex }); // crags, snow, summit
        for (let n = 0; n < 3; n++) {
          store.setQuality(levels[n % levels.length]); // what the Game applies to the view
          const sol = solveSoon(s);
          if (!sol) break;
          s.jump(sol.power, sol.aimOffset);
          for (
            let t = 0;
            t < 12 && s.state !== "ready" && s.state !== "over";
            t += 1 / 60
          )
            s.update(1 / 60);
          trace.push([
            startIndex,
            s.state,
            s.score,
            s.tick,
            s.player.pos.x,
            s.player.pos.y,
            s.player.pos.z,
          ]);
        }
      }
      return trace;
    };
    const low = play(["low"]);
    expect(
      new Set(low.filter((t) => t[1] === "ready").map((t) => t[0])).size,
    ).toBe(3);
    expect(play(["high"])).toEqual(low);
    expect(play(["high", "low", "medium"])).toEqual(low);
    // the course itself (ledges, rims, hazards, rocks, goats) never depends on it
    const plain = (c) =>
      c.ledges.slice(0, 140).map((l) =>
        Object.fromEntries(
          Object.entries(l)
            .filter(
              ([, v]) =>
                v === null || typeof v !== "object" || Array.isArray(v),
            )
            .map(([k, v]) => [k, JSON.stringify(v)]),
        ),
      );
    const a = new Course("quality-course");
    a.ensure(140);
    const b = new Course("quality-course");
    b.ensure(140);
    expect(plain(b)).toEqual(plain(a));
  });
});
