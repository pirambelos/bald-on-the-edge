// Photo mode rendering: the scene from the photo camera through a small
// post-processing chain - depth of field focused on the climber (BokehPass),
// tone mapping (OutputPass), then a colour filter and a frame (one shader) -
// and saving it as a PNG at the screen's resolution or a multiple of it.
// Built on first use; the normal game keeps rendering without it.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { PHOTO } from '../config.js';
import { PHOTO_VIEW as V } from '../viewConfig.js';

const FilterFrameShader = {
  uniforms: {
    tDiffuse: { value: null },
    filterId: { value: 0 },
    frameId: { value: 0 },
    aspect: { value: 1 },
    border: { value: V.border },
    film: { value: V.film },
    vignette: { value: V.vignette },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform int filterId;
    uniform int frameId;
    uniform float aspect, border, film, vignette;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      if (filterId == 1) col = vec3(l);                                                           // mono
      else if (filterId == 2) col = vec3(l * 1.07 + 0.06, l * 0.92 + 0.03, l * 0.72);            // sepia
      else if (filterId == 3) col = col * vec3(1.08, 1.0, 0.86) + vec3(0.02, 0.01, 0.0);        // warm
      else if (filterId == 4) col = col * vec3(0.88, 0.98, 1.1);                                 // cool
      else if (filterId == 5) col = clamp(mix(vec3(l), col, 1.45) * 1.05 - 0.02, 0.0, 1.0);     // vivid
      vec2 d = vUv - 0.5;
      if (frameId == 1) {                                                                          // border
        float bx = border / aspect;
        float by = border;
        if (aspect < 1.0) { bx = border; by = border * aspect; }
        if (vUv.x < bx || vUv.x > 1.0 - bx || vUv.y < by || vUv.y > 1.0 - by) col = vec3(0.97, 0.96, 0.93);
      } else if (frameId == 2) {                                                                   // film
        if (vUv.y < film || vUv.y > 1.0 - film) col = vec3(0.0);
      } else if (frameId == 3) {                                                                   // vignette
        col *= 1.0 - vignette * smoothstep(0.25, 0.75, length(d * vec2(aspect, 1.0)) / max(aspect, 1.0) * 1.2);
      }
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class PhotoRenderer {
  constructor(stage) {
    this.stage = stage;
    this.composer = null;
    this.dof = true; // depth of field allowed (off at the Low graphics level)
  }

  #build(camera) {
    const { renderer, scene } = this.stage;
    const composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.bokeh = new BokehPass(scene, camera, { focus: 5, aperture: 0, maxblur: V.maxBlur });
    this.output = new OutputPass();
    this.filter = new ShaderPass(FilterFrameShader);
    composer.addPass(this.renderPass);
    composer.addPass(this.bokeh);
    composer.addPass(this.output);
    composer.addPass(this.filter);
    this.composer = composer;
  }

  #setup(camera, shot, focus) {
    if (!this.composer) this.#build(camera);
    this.renderPass.camera = camera;
    this.bokeh.camera = camera;
    this.bokeh.enabled = this.dof && shot.dof > 0;
    const u = this.bokeh.uniforms;
    u.focus.value = focus;
    u.aperture.value = shot.dof * V.maxAperture;
    u.maxblur.value = V.maxBlur;
    u.nearClip.value = camera.near;
    u.farClip.value = camera.far;
    u.aspect.value = camera.aspect;
    const f = this.filter.uniforms;
    f.filterId.value = PHOTO.filters.indexOf(shot.filter);
    f.frameId.value = PHOTO.frames.indexOf(shot.frame);
    f.aspect.value = camera.aspect;
  }

  /** Draw the shot on screen. */
  render(camera, shot, focus) {
    const r = this.stage.renderer;
    this.#setup(camera, shot, focus);
    const size = r.getSize(new THREE.Vector2());
    this.composer.setPixelRatio(r.getPixelRatio());
    this.composer.setSize(size.x, size.y);
    this.composer.render();
  }

  /** The largest picture size this GPU allows for `scale` (the screen's resolution times scale). */
  pictureSize(scale) {
    const r = this.stage.renderer;
    const base = r.getDrawingBufferSize(new THREE.Vector2());
    const gl = r.getContext();
    const limit = Math.min(V.maxSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), r.capabilities.maxTextureSize);
    const k = Math.min(scale, limit / Math.max(base.x, base.y));
    return { width: Math.round(base.x * k), height: Math.round(base.y * k) };
  }

  /**
   * Render the shot at `scale` times the screen's resolution and return it as
   * a PNG data URL with its size; the screen is restored afterwards.
   */
  capture(camera, shot, focus, scale) {
    const r = this.stage.renderer;
    const css = r.getSize(new THREE.Vector2());
    const ratio = r.getPixelRatio();
    const { width, height } = this.pictureSize(scale);
    this.#setup(camera, shot, focus);
    r.setPixelRatio(1);
    r.setSize(width, height, false); // the canvas keeps its size on the page
    this.composer.setPixelRatio(1);
    this.composer.setSize(width, height);
    this.composer.render();
    const url = r.domElement.toDataURL('image/png');
    r.setPixelRatio(ratio);
    r.setSize(css.x, css.y, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(css.x, css.y);
    return { url, width, height };
  }
}
