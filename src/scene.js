// Owns the GL context, the world state and the frame.

import * as S from './shaders.js';
import { program, vertexArray, target, multisampleTarget, dispose } from './gl.js';
import { buildKatana, BLADE, curve } from './katana.js';
import { QUALITY } from './config.js';
import { Particles } from './particles.js';
import { Slashes } from './slash.js';
import { Trail, Shake } from './effects.js';
import { HALF_HEIGHT } from './interaction.js';

const CAM = 11.2;
const BLOOM_LEVELS = 6;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class Scene {
  constructor(canvas, theme, reduced) {
    this.canvas = canvas; this.theme = theme; this.reduced = reduced;
    const amount = reduced ? 0.4 : 1;
    this.particles = new Particles(theme, amount);
    this.slashes = new Slashes(theme);
    this.trail = new Trail(theme);
    this.shake = new Shake();
    this.amount = amount;
    this.time = 0; this.scale = 1;
    this.energy = 0; this.prox = 0;
    this.tiltX = 0; this.tiltY = 0; this.px = 0; this.py = 0;
    this.kick = 0; this.kickV = 0;
    this.rot = new Float32Array(9);
    this.pos = new Float32Array(3);
    this.seg = new Float32Array(4);
    this.cam = new Float32Array([CAM, HALF_HEIGHT, 1]);
    this.mouse = new Float32Array(4);
    this.flashColor = theme.linear.energy.map((c, i) => c * 0.75 + theme.linear.highlight[i] * 0.25);
    this.world = { seg: this.seg, pointer: null, energy: 0, charge: 0, reveal: 0 };

    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;
    this.init();
  }

  init() {
    const gl = this.gl;
    this.format = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float') ? gl.RGBA16F : gl.RGBA8;
    gl.getExtension('OES_texture_float_linear');
    const samples = gl.getInternalformatParameter(gl.RENDERBUFFER, this.format, gl.SAMPLES);
    this.samples = Math.min(QUALITY.msaa, samples?.length ? samples[0] : 0);

    this.prog = {
      smoke: program(gl, S.QUAD_VS, S.SMOKE_FS),
      backdrop: program(gl, S.QUAD_VS, S.BACKDROP_FS),
      katana: program(gl, S.KATANA_VS, S.KATANA_FS),
      particle: program(gl, S.PARTICLE_VS, S.PARTICLE_FS),
      trail: program(gl, S.TRAIL_VS, S.TRAIL_FS),
      slash: program(gl, S.QUAD_VS, S.SLASH_FS),
      down: program(gl, S.QUAD_VS, S.DOWN_FS),
      up: program(gl, S.QUAD_VS, S.UP_FS),
      composite: program(gl, S.QUAD_VS, S.COMPOSITE_FS),
    };
    // Theme colours never change at runtime: set them once per program.
    const c = this.theme.linear;
    const names = { uVoid: c.void, uObsidian: c.obsidian, uDeep: c.deep, uEnergyCol: c.energy, uMetal: c.metal, uHighlight: c.highlight, uFlashColor: this.flashColor };
    for (const k in this.prog) {
      const { p, u } = this.prog[k];
      gl.useProgram(p);
      for (const n in names) if (u[n]) gl.uniform3fv(u[n], names[n]);
    }

    const mesh = buildKatana();
    this.indexCount = mesh.indices.length;
    this.sword = vertexArray(gl, { data: mesh.vertices, usage: gl.STATIC_DRAW, attribs: [3, 3, 3, 2, 1], index: mesh.indices });
    this.sparks = vertexArray(gl, { data: this.particles.gpu.byteLength, usage: gl.DYNAMIC_DRAW, attribs: [4, 4], divisor: 1 });
    this.ribbon = vertexArray(gl, { data: this.trail.vertices.byteLength, usage: gl.DYNAMIC_DRAW, attribs: [4] });
    this.empty = gl.createVertexArray();
    this.targets = null;
  }

  resize(cssW, cssH, dpr) {
    this.css = [cssW, cssH, dpr];
    const ratio = Math.max(QUALITY.minDpr, Math.min(dpr, QUALITY.maxDpr));
    let w = cssW * ratio, h = cssH * ratio;
    const fit = Math.min(1, Math.sqrt(QUALITY.maxPixels / (w * h))) * this.scale;
    w = Math.max(2, Math.round(w * fit)); h = Math.max(2, Math.round(h * fit));
    const aspect = cssW / cssH;
    this.cam[2] = aspect;

    // Compose the diagonal for the viewport, from ultrawide to portrait phones.
    const W = 6 * aspect;
    this.angle = clamp(Math.atan2(3.95, W * 0.74), 0.42, 1.12);
    this.fit = Math.min(1.08, (W * 0.83) / (9.2 * Math.cos(this.angle)), 5.1 / (9.2 * Math.sin(this.angle)));

    if (this.targets && this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w; this.canvas.height = h;
    const gl = this.gl;
    this.freeTargets();
    const t = this.targets = {
      ms: multisampleTarget(gl, w, h, this.format, this.samples),
      scene: target(gl, w, h, this.format),
      smoke: target(gl, Math.max(2, Math.min(960, w >> 1)), Math.max(2, Math.round(Math.min(960, w >> 1) * h / w)), this.format),
      down: [], up: [],
    };
    // bloom chain is sized from a fixed base so the glow looks identical at any resolution
    let bh = Math.min(h >> 1, 720), bw = Math.round(bh * w / h);
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      t.down.push(target(gl, Math.max(2, bw), Math.max(2, bh), this.format));
      if (i < BLOOM_LEVELS - 1) t.up.push(target(gl, Math.max(2, bw), Math.max(2, bh), this.format));
      bw >>= 1; bh >>= 1;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.scene.fb);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error('Framebuffer incomplete');
  }

  freeTargets() {
    const t = this.targets, gl = this.gl;
    if (!t) return;
    [t.ms, t.scene, t.smoke, ...t.down, ...t.up].forEach((x) => dispose(gl, x));
    this.targets = null;
  }

  setScale(scale) { this.scale = scale; this.resize(...this.css); }

  slash(x, y, power) {
    if (!this.slashes.trigger(x, y, this.time, power)) return;
    if (!this.reduced) this.shake.kick(this.theme.slash.shake * (1 + power * 1.5));
    this.kickV += (this.slashes.flip) * (1.5 + power * 2.2) * (this.reduced ? 0.3 : 1);
  }

  update(dt, input, reveal, awake) {
    const { motion, energy } = this.theme;
    this.time += dt;
    const t = this.time, p = input.pointer, calm = this.reduced ? 0.25 : 1;
    this.world.pointer = p;

    // proximity to the blade segment drives the energy
    const [ax, ay, bx, by] = this.seg;
    const dx = bx - ax, dy = by - ay;
    const q = clamp(((p.x - ax) * dx + (p.y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const d = Math.hypot(p.x - ax - dx * q, p.y - ay - dy * q);
    this.prox = damp(this.prox, Math.exp(-d * d * 0.55) * p.presence, 5, dt);
    const breath = 0.86 + 0.14 * Math.sin(t * energy.pulseSpeed) + 0.05 * Math.sin(t * 2.3);
    const want = (energy.idle * breath + energy.proximity * this.prox + energy.charge * input.charge + this.slashes.flash[2] * 0.7) * awake;
    this.energy = damp(this.energy, want, want > this.energy ? 7 : 2.6, dt);

    // parallax: critically smooth, never locked to the cursor
    const nx = clamp(p.rawX / (HALF_HEIGHT * this.cam[2]), -1, 1) * p.presence, ny = clamp(p.rawY / HALF_HEIGHT, -1, 1) * p.presence;
    this.px = damp(this.px, nx, motion.damping * 0.5, dt); this.py = damp(this.py, ny, motion.damping * 0.5, dt);
    this.tiltX = damp(this.tiltX, this.px, motion.damping, dt); this.tiltY = damp(this.tiltY, this.py, motion.damping, dt);
    // spring recoil
    this.kickV += (-this.kick * 95 - this.kickV * 11) * dt; this.kick += this.kickV * dt;

    const tremble = input.charge * input.charge * 0.0045 * calm;
    this.place(
      this.tiltX * motion.parallax * 0.75 + this.kick * 0.25 + Math.sin(t * 61) * tremble,
      Math.sin(t * 0.62) * motion.bob * calm + this.tiltY * motion.parallax * 0.6 + Math.cos(t * 53) * tremble,
      this.angle + Math.sin(t * 0.37 + 1) * motion.sway * 0.35 * calm + this.kick * 0.045,
      0.13 + this.tiltX * 0.13 * calm + Math.sin(t * 0.31) * motion.sway * calm,
      -0.40 + this.tiltY * 0.20 * calm + Math.sin(t * 0.47 + 2) * motion.sway * 1.4 * calm + this.kick * 0.25,
    );

    this.shake.update(dt);
    this.trail.update(dt, p, this.reduced ? 0.4 : 1);
    this.slashes.update(dt, this.particles, this.amount);
    const w = this.world;
    w.energy = this.energy; w.charge = input.charge; w.reveal = awake;
    this.particles.update(dt, t, w);
    this.mouse[0] = p.x; this.mouse[1] = p.y; this.mouse[2] = p.presence * awake; this.mouse[3] = Math.min(1, p.speed / 14);
    this.charge = input.charge; this.reveal = reveal;
  }

  // R = Rz(roll on screen) * Ry(yaw) * Rx(twist around the sword's own axis)
  place(x, y, rz, ry, rx) {
    const cz = Math.cos(rz), sz = Math.sin(rz), cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
    const m = this.rot;
    m[0] = cz * cy; m[1] = sz * cy; m[2] = sy;
    m[3] = -cz * sy * sx - sz * cx; m[4] = -sz * sy * sx + cz * cx; m[5] = cy * sx;
    m[6] = -cz * sy * cx + sz * sx; m[7] = -sz * sy * cx - cz * sx; m[8] = cy * cx;
    this.pos[0] = x; this.pos[1] = y; this.pos[2] = 0;
    this.project(BLADE.base, 0); this.project(BLADE.base + BLADE.length, 2);
  }

  // blade end points as seen on the z = 0 plane
  project(lx, o) {
    const m = this.rot, f = this.fit, ly = curve(lx);
    const wx = (m[0] * lx + m[3] * ly) * f + this.pos[0], wy = (m[1] * lx + m[4] * ly) * f + this.pos[1], wz = (m[2] * lx + m[5] * ly) * f;
    const k = CAM / (CAM - wz);
    this.seg[o] = wx * k; this.seg[o + 1] = wy * k;
  }

  use(name) {
    const gl = this.gl, { p, u } = this.prog[name];
    gl.useProgram(p);
    if (u.uCam) gl.uniform3fv(u.uCam, this.cam);
    if (u.uShake) gl.uniform2fv(u.uShake, this.shake.offset);
    if (u.uTime) gl.uniform1f(u.uTime, this.time % 3600);
    if (u.uMouse) gl.uniform4fv(u.uMouse, this.mouse);
    if (u.uFlash) gl.uniform4fv(u.uFlash, this.slashes.flash);
    if (u.uEnergy) gl.uniform1f(u.uEnergy, this.energy);
    if (u.uReveal) gl.uniform1f(u.uReveal, this.reveal);
    if (u.uCharge) gl.uniform1f(u.uCharge, this.charge);
    return u;
  }

  into(t, tex) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
    gl.viewport(0, 0, t ? t.w : this.canvas.width, t ? t.h : this.canvas.height);
    if (tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.tex); }
  }

  quad() { this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); }

  render(fade) {
    const gl = this.gl, T = this.targets;
    if (!T || gl.isContextLost()) return;
    let u;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.empty);

    this.into(T.smoke); u = this.use('smoke');
    gl.uniform4fv(u.uSeg, this.seg); this.quad();

    this.into(T.ms, T.smoke);
    gl.depthMask(true); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    this.use('backdrop'); this.quad();

    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    u = this.use('katana');
    gl.uniformMatrix3fv(u.uRot, false, this.rot); gl.uniform3fv(u.uPos, this.pos);
    gl.uniform1f(u.uScale, this.fit); gl.uniform1f(u.uPx, 6 / this.canvas.height / this.fit); gl.uniform1f(u.uLen, BLADE.length);
    gl.bindVertexArray(this.sword.vao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    if (this.particles.alive) {
      u = this.use('particle'); gl.uniform1f(u.uPx, 6 / this.canvas.height);
      gl.bindVertexArray(this.sparks.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.sparks.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.particles.gpu, 0, this.particles.alive * 8);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.particles.alive);
    }
    gl.disable(gl.DEPTH_TEST);
    if (this.trail.vertexCount > 4) {
      this.use('trail');
      gl.bindVertexArray(this.ribbon.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbon.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.trail.vertices, 0, this.trail.vertexCount * 4);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.trail.vertexCount);
    }
    gl.bindVertexArray(this.empty);
    for (const s of this.slashes.slots) {
      if (!s.active || s.t < 0) continue;
      u = this.use('slash');
      gl.uniform4f(u.uArc, s.cx, s.cy, s.r, s.span);
      gl.uniform4f(u.uDir, Math.cos(s.mid), Math.sin(s.mid), s.sign, s.seed);
      gl.uniform4f(u.uState, s.head, s.age, s.width, s.power);
      this.quad();
    }
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.ms.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.scene.fb);
    gl.blitFramebuffer(0, 0, T.ms.w, T.ms.h, 0, 0, T.ms.w, T.ms.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);

    u = this.use('down');
    let src = T.scene;
    T.down.forEach((d, i) => {
      this.into(d, src);
      gl.uniform2f(u.uTexel, 1 / d.w * 0.75, 1 / d.h * 0.75); gl.uniform1f(u.uFirst, i ? 0 : 1);
      this.quad(); src = d;
    });
    u = this.use('up');
    for (let i = T.up.length - 1; i >= 0; i--) {
      const d = T.up[i];
      // up[i] = down[i] + blurred(coarser level)
      this.into(d, T.down[i]); gl.disable(gl.BLEND);
      gl.uniform2f(u.uTexel, 0, 0); gl.uniform1f(u.uWeight, 0.5); this.quad();
      gl.enable(gl.BLEND);
      this.into(d, src);
      gl.uniform2f(u.uTexel, 1 / src.w, 1 / src.h); gl.uniform1f(u.uWeight, 0.62); this.quad();
      src = d;
    }
    gl.disable(gl.BLEND);

    this.into(null, T.scene);
    u = this.use('composite');
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.activeTexture(gl.TEXTURE0);
    const { exposure, bloom, grain, distortion } = this.theme.post;
    gl.uniform1i(u.uScene, 0); gl.uniform1i(u.uBloom, 1);
    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform4f(u.uPost, exposure, bloom, grain, this.reduced ? 0 : distortion);
    gl.uniform1f(u.uFade, fade);
    this.quad();
  }
}
