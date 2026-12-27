// Embers. Fixed-size pool in typed arrays; no allocation after construction.

const STRIDE = 8; // GPU: x y z size | vx vy brightness heat

export class Particles {
  constructor(theme, amount) {
    this.max = Math.round(theme.particles.max * amount);
    this.ambient = Math.round(theme.particles.ambient * amount);
    this.gpu = new Float32Array(this.max * STRIDE);
    // px py pz vx vy vz age life size heat seed kind
    this.state = new Float32Array(this.max * 12);
    this.alive = 0;
    this.calm = 0;
    this.debt = 0;
  }

  spawn(x, y, z, vx, vy, vz, life, size, heat, kind = 0) {
    if (this.alive >= this.max) return;
    const s = this.state;
    const i = this.alive++ * 12;
    s[i] = x; s[i + 1] = y; s[i + 2] = z;
    s[i + 3] = vx; s[i + 4] = vy; s[i + 5] = vz;
    s[i + 6] = 0; s[i + 7] = life; s[i + 8] = size; s[i + 9] = heat;
    s[i + 10] = Math.random() * 6.283; s[i + 11] = kind;
    if (kind === 0) this.calm++;
  }

  kill(n) {
    const s = this.state;
    if (s[n * 12 + 11] === 0) this.calm--;
    this.alive--;
    if (n !== this.alive) s.copyWithin(n * 12, this.alive * 12, this.alive * 12 + 12);
  }

  // seg: blade base/tip in world space
  update(dt, time, world) {
    const { seg, pointer, energy, charge, reveal } = world;
    const s = this.state;
    const dx = seg[2] - seg[0], dy = seg[3] - seg[1];
    const len2 = dx * dx + dy * dy, len = Math.sqrt(len2);

    // ambient embers shed by the blade
    this.debt = Math.min(this.debt + dt * this.ambient * 0.28 * (0.6 + energy * 0.7) * reveal, 8);
    while (this.debt >= 1) {
      this.debt--;
      if (this.calm >= this.ambient) continue;
      const t = Math.random() ** 0.85;
      const far = Math.random() < 0.2;
      const spread = far ? 1.6 : 0.1;
      const off = (Math.random() - 0.62) * spread;
      this.spawn(
        seg[0] + dx * t + (dy / len) * -off, seg[1] + dy * t + (dx / len) * off,
        far ? (Math.random() - 0.35) * 5 : (Math.random() - 0.5) * 0.5,
        (dx / len) * (0.05 + Math.random() * 0.12), 0.03 + Math.random() * 0.12, 0,
        2.6 + Math.random() * 4, 0.006 + Math.random() ** 3 * 0.015, 0.25 + Math.random() * 0.5, 0,
      );
    }

    // charge: motes drawn in from the surrounding void
    if (charge > 0.02) {
      const n = Math.min(6, Math.floor(dt * (60 + 260 * charge) + Math.random()));
      for (let k = 0; k < n; k++) {
        const t = 0.05 + Math.random() * 0.9, a = Math.random() * 6.283, r = 0.8 + Math.random() * 1.8;
        this.spawn(seg[0] + dx * t + Math.cos(a) * r, seg[1] + dy * t + Math.sin(a) * r, (Math.random() - 0.5) * 1.4,
          -Math.sin(a) * 0.9, Math.cos(a) * 0.9, 0, 1.1, 0.007 + Math.random() * 0.009, 0.45 + charge * 0.3, 1);
      }
    }

    const g = this.gpu;
    for (let n = this.alive - 1; n >= 0; n--) {
      const i = n * 12;
      s[i + 6] += dt;
      if (s[i + 6] >= s[i + 7]) { this.kill(n); continue; }
      const x = s[i], y = s[i + 1], kind = s[i + 11];
      const t = Math.min(1, Math.max(0, ((x - seg[0]) * dx + (y - seg[1]) * dy) / len2));
      const bx = seg[0] + dx * t - x, by = seg[1] + dy * t - y;
      const bd = Math.hypot(bx, by) + 1e-3;
      let ax = 0, ay = 0, drag = 0.7;

      if (kind === 0) {
        const p = s[i + 10];
        ax += Math.sin(y * 1.7 + time * 0.5 + p) * 0.09 + (dx / len) * 0.03;
        ay += Math.cos(x * 1.4 - time * 0.4 + p) * 0.08 + 0.035;
        if (charge > 0.02) { ax += (bx / bd) * charge * 2.2; ay += (by / bd) * charge * 2.2; }
      } else if (kind === 1) {
        const pull = 5 + charge * 9;
        ax += (bx / bd) * pull; ay += (by / bd) * pull; drag = 2.4;
        if (bd < 0.07) { this.kill(n); continue; }
      } else {
        drag = 2.6; ay -= 0.5;
        ax += Math.sin(y * 4 + s[i + 10]) * 0.8;
      }

      // the cursor stirs nearby embers: swirl plus a slight push along its motion
      const mx = x - pointer.x, my = y - pointer.y, md2 = mx * mx + my * my;
      const f = pointer.presence * Math.exp(-md2 * 1.3);
      if (f > 0.01) {
        const md = Math.sqrt(md2) + 0.05;
        const push = f * (0.35 + pointer.speed * 0.09);
        ax += (-my / md) * f * 1.5 + pointer.vx * push * 0.45 + (mx / md) * f * 0.5;
        ay += (mx / md) * f * 1.5 + pointer.vy * push * 0.45 + (my / md) * f * 0.5;
      }

      const k = Math.exp(-drag * dt);
      s[i + 3] = (s[i + 3] + ax * dt) * k;
      s[i + 4] = (s[i + 4] + ay * dt) * k;
      s[i] += s[i + 3] * dt; s[i + 1] += s[i + 4] * dt; s[i + 2] += s[i + 5] * dt;
    }

    for (let n = 0; n < this.alive; n++) {
      const i = n * 12, o = n * STRIDE;
      const q = s[i + 6] / s[i + 7], kind = s[i + 11];
      const fade = kind === 2 ? (1 - q) ** 1.5 : Math.min(1, q * 5) * (1 - q) ** 0.8;
      const flicker = 0.78 + 0.22 * Math.sin(time * (3 + s[i + 10]) + s[i + 10] * 9);
      g[o] = s[i]; g[o + 1] = s[i + 1]; g[o + 2] = s[i + 2]; g[o + 3] = s[i + 8];
      g[o + 4] = s[i + 3]; g[o + 5] = s[i + 4];
      g[o + 6] = fade * flicker * (kind === 0 ? 0.75 + energy * 0.5 : 1.3);
      g[o + 7] = Math.max(0, s[i + 9] - q * 0.45 + (kind === 0 ? f0(energy) : 0));
    }
  }
}

const f0 = (e) => Math.min(0.3, e * 0.12);
