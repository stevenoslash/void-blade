// Original katana, modelled procedurally in local space:
//   +x toward the tip, +y toward the spine, z = thickness.
// Vertex layout: position 3, normal 3, tangent(+x-ish) 3, uv 2, material 1.

export const BLADE = { base: -1.9, length: 6.4, tail: -4.62 };
export const MAT = { blade: 0, metal: 1, wrap: 2, glow: 3 };

const mix = (a, b, t) => a + (b - a) * t;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ramp = (a, b, x) => clamp((x - a) / (b - a));

export const curve = (x) => 0.0185 * (x + 0.6) ** 2 - 0.16;
export const bladeWidth = (s) => mix(0.48, 0.335, s / BLADE.length);

function profile(s, u) {
  const L = BLADE.length;
  const x = BLADE.base + s;
  const w = bladeWidth(s);
  const k = clamp((s - (L - 0.78)) / 0.78);
  const spine = curve(x) + w * 0.5 - 0.05 * k * k;
  const edge = curve(x) - w * 0.5 + w * (0.22 * k + 0.78 * k * k);
  const W = Math.max(spine - edge, 0.0004);
  // raised machined rail along the lower spine, ending in angled steps
  const rail = 0.05 * ramp(0.5, 0.56, s) * (1 - ramp(2.15, 2.29, s))
    - 0.03 * ramp(2.29, 2.31, s) * (1 - ramp(2.4, 2.5, s));
  const T = 0.092 * mix(1, 0.72, s / L) * (W / w) ** 0.8;
  const stations = [[0, 0.02], [0.23, 0.46], [0.62, 1], [0.95, 0.72], [1, 0]];
  let i = 0;
  while (i < 3 && u > stations[i + 1][0]) i++;
  const [u0, z0] = stations[i], [u1, z1] = stations[i + 1];
  const f = clamp((u - u0) / (u1 - u0));
  const lift = u >= 0.62 ? rail * clamp((u - 0.62) / 0.33) : 0;
  return [x, edge + W * u + lift, T * mix(z0, z1, f)];
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function buildKatana() {
  const verts = [];
  const index = [];
  let count = 0;

  const push = (p, n, t, u, v, m) => { verts.push(...p, ...n, ...t, u, v, m); return count++; };

  // Smooth parametric patch; normals from finite differences, oriented away from `inside`.
  function patch(fn, a0, a1, na, b0, b1, nb, mat, inside, uv) {
    const start = count;
    const da = (a1 - a0) * 1e-3, db = (b1 - b0) * 1e-2;
    for (let i = 0; i <= na; i++) {
      for (let j = 0; j <= nb; j++) {
        const a = mix(a0, a1, i / na), b = mix(b0, b1, j / nb);
        const ac = clamp(a, a0 + da * 3, a1 - da * 3), bc = clamp(b, b0 + db, b1 - db);
        const ta = sub(fn(ac + da, bc), fn(ac - da, bc));
        const tb = sub(fn(ac, bc + db), fn(ac, bc - db));
        let n = norm(cross(ta, tb));
        const c = fn(ac, bc);
        if (dot(n, sub(c, inside(c, ac))) < 0) n = [-n[0], -n[1], -n[2]];
        const t = norm(ta);
        const [u, v] = uv ? uv(a, b) : [a, b];
        push(fn(a, b), n, t[0] < 0 ? [-t[0], -t[1], -t[2]] : t, u, v, mat);
      }
    }
    for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
      const a = start + i * (nb + 1) + j, b = a + nb + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }

  // Hard-edged prism: a y/z outline swept through stations {x, k (scale), slant}.
  function prism(outline, stations, mat) {
    const at = (st, [y, z]) => {
      const x = st.x + (st.slant || 0) * y;
      return [x, curve(x) + y * (st.ky ?? st.k ?? 1) + (st.dy || 0), z * (st.kz ?? st.k ?? 1)];
    };
    const flat = (pts, away, v0) => {
      let n = [0, 0, 0];
      for (let i = 0; i < pts.length; i++) {
        const c = cross(pts[i], pts[(i + 1) % pts.length]);
        n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]];
      }
      n = norm(n);
      if (dot(n, away) < 0) n = [-n[0], -n[1], -n[2]];
      const t = Math.abs(n[0]) > 0.8 ? [0, 1, 0] : norm(sub([1, 0, 0], [n[0] * n[0], n[0] * n[1], n[0] * n[2]]));
      const first = count;
      pts.forEach((p) => push(p, n, t, p[0], p[1] + v0, mat));
      for (let i = 1; i < pts.length - 1; i++) index.push(first, first + i, first + i + 1);
    };
    const N = outline.length;
    for (let s = 0; s < stations.length - 1; s++) for (let i = 0; i < N; i++) {
      const a = outline[i], b = outline[(i + 1) % N];
      const pts = [at(stations[s], a), at(stations[s + 1], a), at(stations[s + 1], b), at(stations[s], b)];
      const mid = [0, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const k0 = stations[s].k ?? 1, k1 = stations[s + 1].k ?? 1;
      const dx = stations[s + 1].x - stations[s].x;
      flat(pts, Math.abs(dx) < 0.004 ? [k0 - k1, 0, 0] : [(k0 - k1) * 0.5 * Math.sign(dx), mid[1] * 4, mid[2] * 4], 0);
    }
    const first = stations[0], last = stations[stations.length - 1];
    const dir = Math.sign(last.x - first.x);
    flat(outline.map((o) => at(first, o)), [-dir, 0, 0], 0);
    flat(outline.map((o) => at(last, o)), [dir, 0, 0], 0);
  }

  // --- blade: four facets per side, hard creases between them
  const L = BLADE.length;
  const us = [0, 0.23, 0.62, 0.95, 1];
  for (const side of [1, -1]) for (let f = 0; f < 4; f++) {
    const fn = (s, u) => { const p = profile(s, clamp(u, us[f], us[f + 1])); p[2] *= side; return p; };
    patch(fn, 0, L, 420, us[f], us[f + 1], 3, MAT.blade, (p, s) => {
      const m = profile(clamp(s, 0, L), 0.5); return [p[0], m[1], 0];
    });
  }

  const box = (h, d, c) => [[-h + c, -d], [h - c, -d], [h, -d + c], [h, d - c], [h - c, d], [-h + c, d], [-h, d - c], [-h, -d + c]];
  const B = BLADE.base;

  // --- habaki: machined collar with a slanted leading face
  prism(box(0.272, 0.118, 0.05), [{ x: B - 0.02 }, { x: B + 0.33, slant: 0.42 }, { x: B + 0.36, slant: 0.42, k: 0.93 }], MAT.metal);
  prism(box(0.254, 0.108, 0.045), [{ x: B + 0.36, slant: 0.42 }, { x: B + 0.385, slant: 0.42 }], MAT.glow);
  prism(box(0.264, 0.113, 0.045), [{ x: B + 0.385, slant: 0.42 }, { x: B + 0.52, slant: 0.42 }, { x: B + 0.56, slant: 0.42, k: 0.92 }], MAT.metal);

  // --- tsuba: asymmetric faceted plate in two layers
  const guard = [[-0.66, -0.07], [-0.5, -0.24], [-0.1, -0.35], [0.24, -0.33], [0.46, -0.19], [0.55, -0.06],
    [0.55, 0.06], [0.46, 0.19], [0.24, 0.33], [-0.1, 0.35], [-0.5, 0.24], [-0.66, 0.07]];
  prism(guard, [{ x: B - 0.005, k: 0.9 }, { x: B - 0.035, k: 1 }, { x: B - 0.075, k: 1 }, { x: B - 0.095, k: 0.95 }], MAT.metal);
  prism(guard, [{ x: B - 0.095, k: 0.8 }, { x: B - 0.115, k: 0.8 }], MAT.glow);
  prism(guard, [{ x: B - 0.115, k: 0.84 }, { x: B - 0.13, k: 0.88 }, { x: B - 0.165, k: 0.88 }, { x: B - 0.19, k: 0.78 }], MAT.metal);

  // --- collar, grip, pommel
  prism(box(0.222, 0.165, 0.075), [{ x: B - 0.19, k: 0.96 }, { x: B - 0.21 }, { x: B - 0.36 }, { x: B - 0.39, k: 0.93 }], MAT.metal);
  const g0 = B - 0.38, gl = 2.06;
  const PITCH = gl / 7;
  const grip = (s, phi) => {
    const waist = 1 - 0.09 * Math.sin((s / gl) * Math.PI);
    const c = Math.cos(phi), n = Math.sin(phi);
    const e = (v) => Math.sign(v) * Math.abs(v) ** 0.82;
    const a = s / PITCH + phi / Math.PI, b = s / PITCH - phi / Math.PI;
    const band = (q) => { const d = Math.abs(q - Math.floor(q) - 0.5); return 1 - smooth(0.27, 0.36, d); };
    const crown = (q) => { const d = Math.abs(q - Math.floor(q) - 0.5) / 0.36; return 1 - 0.35 * d * d; };
    const h = Math.max(band(a) * crown(a), band(b) * crown(b));
    const r = 0.034 * h;
    const x = g0 - s;
    return [x, curve(x) + e(n) * (0.172 * waist + r), e(c) * (0.122 * waist + r)];
  };
  patch(grip, 0, gl, 420, 0, Math.PI * 2, 112, MAT.wrap, (p) => [p[0], curve(p[0]), 0],
    (s, phi) => [s / PITCH, phi / Math.PI]);

  const e0 = g0 - gl;
  prism(box(0.204, 0.15, 0.065), [{ x: e0 + 0.03, k: 0.92 }, { x: e0 }, { x: e0 - 0.05 }, { x: e0 - 0.06, k: 0.94 }], MAT.metal);
  prism(box(0.186, 0.134, 0.055), [{ x: e0 - 0.06 }, { x: e0 - 0.08 }], MAT.glow);
  prism(box(0.21, 0.154, 0.07), [{ x: e0 - 0.08, k: 0.95 }, { x: e0 - 0.095 }, { x: e0 - 0.2, slant: 0.2 }, { x: e0 - 0.26, k: 0.7, slant: 0.2 }], MAT.metal);

  return { vertices: new Float32Array(verts), indices: new Uint32Array(index) };
}
