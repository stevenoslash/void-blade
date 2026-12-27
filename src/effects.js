// Cursor energy trail (CPU ribbon) and damped camera shake.

const POINTS = 96;

export class Trail {
  constructor(theme) {
    this.cfg = theme.trail;
    this.x = new Float32Array(POINTS); this.y = new Float32Array(POINTS);
    this.power = new Float32Array(POINTS); this.age = new Float32Array(POINTS);
    this.head = 0; this.count = 0;
    this.vertices = new Float32Array(POINTS * 2 * 4);
    this.vertexCount = 0;
    this.lx = 0; this.ly = 0; this.tx = 0; this.ty = 0; this.primed = false;
  }

  reset() { this.primed = false; }

  update(dt, pointer, scale) {
    const { life, width, minSpeed, maxSpeed } = this.cfg;
    for (let i = 0; i < this.count; i++) this.age[(this.head - i + POINTS) % POINTS] += dt;
    while (this.count && this.age[(this.head - this.count + 1 + POINTS) % POINTS] > life) this.count--;

    if (pointer.inside) {
      if (!this.primed) { this.lx = this.tx = pointer.rawX; this.ly = this.ty = pointer.rawY; this.primed = true; }
      // substeps along a chasing point turn coarse mouse samples into a smooth curve
      const steps = 3, h = dt / steps, k = 1 - Math.exp(-34 * h);
      for (let i = 1; i <= steps; i++) {
        const gx = this.tx + ((pointer.rawX - this.tx) * i) / steps, gy = this.ty + ((pointer.rawY - this.ty) * i) / steps;
        const nx = this.lx + (gx - this.lx) * k, ny = this.ly + (gy - this.ly) * k;
        const d = Math.hypot(nx - this.lx, ny - this.ly);
        this.lx = nx; this.ly = ny;
        if (d < 0.004) continue;
        const v = Math.min(1, Math.max(0, (d / h - minSpeed) / (maxSpeed - minSpeed)));
        const last = this.count ? this.power[this.head] : 0;
        this.head = (this.head + 1) % POINTS;
        this.count = Math.min(POINTS, this.count + 1);
        this.x[this.head] = nx; this.y[this.head] = ny; this.age[this.head] = 0;
        this.power[this.head] = last + (Math.sqrt(v) - last) * 0.35;
      }
      this.tx = pointer.rawX; this.ty = pointer.rawY;
    }

    const v = this.vertices;
    let o = 0;
    if (this.count > 2) for (let i = 0; i < this.count; i++) {
      const a = (this.head - i + POINTS) % POINTS;
      const n = (this.head - Math.min(i + 1, this.count - 1) + POINTS) % POINTS;
      const p = (this.head - Math.max(i - 1, 0) + POINTS) % POINTS;
      let dx = this.x[p] - this.x[n], dy = this.y[p] - this.y[n];
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const q = 1 - this.age[a] / life;
      const tail = 1 - i / (this.count - 1 || 1);
      const k = this.power[a] * q * Math.sqrt(q) * Math.min(1, tail * 3) * Math.min(1, i / 2 + 0.35) * scale;
      const w = width * (0.3 + 0.7 * q) * (0.35 + 0.65 * this.power[a]) * Math.min(1, (i + 0.4) / 5);
      for (const side of SIDES) {
        v[o++] = this.x[a] - dy * w * side; v[o++] = this.y[a] + dx * w * side; v[o++] = side; v[o++] = k;
      }
    }
    this.vertexCount = o / 4;
  }
}
const SIDES = [-1, 1];

export class Shake {
  constructor() { this.offset = new Float32Array(2); this.t = 9; this.amp = 0; }
  kick(amp) { this.amp = amp; this.t = 0; }
  update(dt) {
    this.t += dt;
    const a = this.t > 0.6 ? 0 : this.amp * Math.exp(-this.t * 9);
    this.offset[0] = a * Math.sin(this.t * 71); this.offset[1] = a * Math.cos(this.t * 57 + 0.6);
  }
}
