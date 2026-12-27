// Pointer, touch and keyboard input, converted to world units (viewport = 6 tall).

export const HALF_HEIGHT = 3;

export class Interaction {
  constructor(el, theme, on) {
    this.cfg = theme.charge;
    this.on = on;
    this.rect = { w: 1, h: 1 };
    this.pointer = { x: 0, y: 0, rawX: 0, rawY: 0, vx: 0, vy: 0, speed: 0, presence: 0, inside: false };
    this.held = false; this.heldFor = 0; this.charge = 0; this.sinceMove = 99;

    const move = (e) => {
      const p = this.pointer;
      p.rawX = ((e.clientX / this.rect.w) * 2 - 1) * HALF_HEIGHT * (this.rect.w / this.rect.h);
      p.rawY = (1 - (e.clientY / this.rect.h) * 2) * HALF_HEIGHT;
      if (!p.inside) {
        p.inside = true;
        if (p.presence < 0.05) { p.x = p.rawX; p.y = p.rawY; }
        on.enter();
      }
      this.sinceMove = 0;
    };
    const leave = () => { this.pointer.inside = false; };

    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      move(e);
      el.setPointerCapture?.(e.pointerId);
      this.press();
    });
    el.addEventListener('pointerup', (e) => {
      if (e.button !== 0) return;
      this.release();
      if (e.pointerType !== 'mouse') leave();
    });
    el.addEventListener('pointercancel', () => { this.cancel(); leave(); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.documentElement.addEventListener('pointerleave', leave);
    addEventListener('blur', () => { this.cancel(); leave(); });
    addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyF') on.fullscreen();
      if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); this.press(); }
    });
    addEventListener('keyup', (e) => { if (e.code === 'Space' && this.held) this.release(); });
  }

  press() { this.held = true; this.heldFor = 0; this.on.press(); }
  cancel() { this.held = false; }
  release() {
    if (!this.held) return;
    this.held = false;
    this.on.slash(this.pointer.rawX, this.pointer.rawY, this.heldFor > this.cfg.holdDelay ? this.charge : 0);
  }

  update(dt) {
    const p = this.pointer;
    this.sinceMove += dt;
    const k = 1 - Math.exp(-11 * dt);
    const ox = p.x, oy = p.y;
    p.x += (p.rawX - p.x) * k; p.y += (p.rawY - p.y) * k;
    const kv = 1 - Math.exp(-14 * dt);
    p.vx += ((p.x - ox) / dt - p.vx) * kv; p.vy += ((p.y - oy) / dt - p.vy) * kv;
    p.speed = Math.min(20, Math.hypot(p.vx, p.vy));
    const want = p.inside ? (this.sinceMove > 6 && !this.held ? 0.35 : 1) : 0;
    p.presence += (want - p.presence) * (1 - Math.exp(-3.2 * dt));

    if (this.held) this.heldFor += dt;
    if (this.held && this.heldFor > this.cfg.holdDelay) {
      const t = Math.min(1, (this.heldFor - this.cfg.holdDelay) / this.cfg.fullAfter);
      this.charge = t * t * (3 - 2 * t);
      this.on.activity();
    } else if (!this.held) this.charge *= Math.exp(-9 * dt);
  }
}
