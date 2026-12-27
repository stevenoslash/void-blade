// Arc slashes: timing, geometry and the spark burst that rides the leading edge.

const SLOTS = 4;
const easeOut = (t) => 1 - (1 - t) ** 3;

export class Slashes {
  constructor(theme) {
    this.cfg = theme.slash;
    this.slots = Array.from({ length: SLOTS }, () => ({
      active: false, t: 0, delay: 0, dur: 1, cx: 0, cy: 0, r: 1, span: 1, mid: 0, sign: 1, seed: 0,
      width: 0, power: 0, head: -1, age: 0, px: 0, py: 0,
    }));
    this.flash = new Float32Array(4); // x, y, intensity
    this.lastAt = -10;
    this.flip = 1;
  }

  // power 0 = click, 0..1 = charged release. Returns false while cooling down.
  trigger(x, y, now, power = 0) {
    if (now - this.lastAt < this.cfg.cooldown) return false;
    this.lastAt = now;
    this.flip *= -1;
    // cuts alternate between two diagonals that cross the blade's own angle
    const tilt = this.flip > 0 ? -0.62 + Math.random() * 0.3 : 2.62 + Math.random() * 0.3;
    this.add(x, y, tilt, power, 0);
    if (power > 0.35) this.add(x, y, tilt + 1.75 * this.flip, power * 0.8, 0.09);
    return true;
  }

  add(x, y, heading, power, delay) {
    let s = this.slots[0];
    for (const c of this.slots) { if (!c.active) { s = c; break; } if (c.t > s.t) s = c; }
    const sign = Math.random() < 0.5 ? 1 : -1;
    s.active = true; s.t = -delay; s.power = power;
    s.dur = this.cfg.duration * (1 + power * 0.17);
    s.r = 4.3 + power * 1.6 + Math.random() * 0.8;
    s.span = (3.7 + power * 1.0) / s.r;
    // travel direction is the tangent at the arc's middle, which passes through the click
    s.sign = sign;
    s.mid = heading - (Math.PI / 2) * sign;
    s.cx = x - Math.cos(s.mid) * s.r;
    s.cy = y - Math.sin(s.mid) * s.r;
    s.px = x; s.py = y;
    s.width = this.cfg.width * (1 + power * 0.9);
    s.seed = Math.random(); s.head = -1; s.age = 0;
  }

  update(dt, particles, amount) {
    let fi = 0, fx = this.flash[0], fy = this.flash[1];
    for (const s of this.slots) {
      if (!s.active) continue;
      s.t += dt;
      if (s.t < 0) continue;
      const q = s.t / s.dur;
      if (q >= 1) { s.active = false; continue; }
      const prev = s.head;
      s.head = -1 + 2.7 * easeOut(Math.min(1, s.t / (s.dur * 0.5)));
      s.age = Math.max(0, (q - 0.12) / 0.88);

      const from = Math.max(-0.85, prev), to = Math.min(0.92, s.head);
      if (to > from) {
        const n = Math.round((to - from) * (70 + 130 * s.power) * amount);
        for (let i = 0; i < n; i++) {
          const u = from + (to - from) * Math.random();
          const a = s.mid + u * s.span * s.sign;
          const ca = Math.cos(a), sa = Math.sin(a);
          const along = (2 + Math.random() * 7) * (1 + s.power * 0.6) * s.sign;
          const out = (Math.random() - 0.3) * 3.2;
          const fine = Math.random();
          particles.spawn(s.cx + ca * s.r, s.cy + sa * s.r, (Math.random() - 0.3) * 1.2,
            -sa * along + ca * out, ca * along + sa * out, 0,
            0.35 + fine * fine * 1.5, 0.006 + Math.random() ** 3 * 0.016, 0.6 + Math.random() * 0.45, 2);
        }
      }
      const f = Math.min(1, s.t / 0.05) * (1 - q) ** 2.6 * (0.8 + s.power * 0.7);
      if (f > fi) { fi = f; const u = Math.min(0.5, s.head) * s.span * s.sign + s.mid; fx = s.cx + Math.cos(u) * s.r; fy = s.cy + Math.sin(u) * s.r; }
    }
    this.flash[0] = fx; this.flash[1] = fy; this.flash[2] = fi;
  }
}
