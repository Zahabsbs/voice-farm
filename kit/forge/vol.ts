// «Кузница 2.5D» — volumes. An object is described ONCE as a small 3D sculpture (boxes, cylinders, balls, roofs, lathes,
// extrusions) with the same materials and ramps as the flat forge. The forge then BAKES any view of it offline:
//   bake(S, spec, [VIEW.iso])                 → one sprite (+ normal map + depth) in isometric
//   directions(S, spec, { n: 8 })             → 8 facings for a character / car, same canvas & anchor (no jitter)
//   turntable(S, spec, { n: 32 })             → a smooth 360° spin (pre-baked «sprite stacking»)
//   animate(S, spec, view, 4, pose)           → rigid-part animation (parts move as whole pieces, nothing tears)
// Light stays top-left ON SCREEN for every view (the pixel-art convention, so all facings read the same), casts real
// shadows (on the ground and from part to part), textures are mapped onto surfaces and travel with them, the outline,
// occlusion seams and palette snapping are the same as the flat forge. The game only plays the baked atlas: zero 3D at runtime.
// Units: 1 unit = 1 px at scale 1. Axes: x right, y away from the viewer (into the screen at yaw 0), z up; ground is z = 0.
import { Style, Sprite, blank, hexRGB, nearest, resolveMat, Mat, poly, contrast } from './core';

export type V3 = [number, number, number];
export interface Vol { d: (x: number, y: number, z: number) => number; lo: V3; hi: V3 }
const vol = (d: Vol['d'], lo: V3, hi: V3): Vol => ({ d, lo, hi });
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Math.hypot is ~10× slower in V8 and this is the hot path of every SDF */
const hyp = (a: number, b: number, c = 0) => Math.sqrt(a * a + b * b + c * c);

// ------------------------------------------------------------------------------------------------ primitives (z0 = bottom)
export const V = {
  /** box standing on z0, centred on cx/cy; r = rounded edges */
  box: (cx: number, cy: number, z0: number, sx: number, sy: number, sz: number, r = 0): Vol => {
    const cz = z0 + sz / 2, hx = sx / 2 - r, hy = sy / 2 - r, hz = sz / 2 - r;
    return vol((x, y, z) => { const qx = Math.abs(x - cx) - hx, qy = Math.abs(y - cy) - hy, qz = Math.abs(z - cz) - hz;
      return hyp(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r; },
    [cx - sx / 2, cy - sy / 2, z0], [cx + sx / 2, cy + sy / 2, z0 + sz]);
  },
  ball: (cx: number, cy: number, cz: number, r: number): Vol => vol((x, y, z) => hyp(x - cx, y - cy, z - cz) - r, [cx - r, cy - r, cz - r], [cx + r, cy + r, cz + r]),
  ellipsoid: (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Vol =>
    vol((x, y, z) => (hyp((x - cx) / rx, (y - cy) / ry, (z - cz) / rz) - 1) * Math.min(rx, ry, rz), [cx - rx, cy - ry, cz - rz], [cx + rx, cy + ry, cz + rz]),
  /** vertical cylinder on z0 */
  cyl: (cx: number, cy: number, z0: number, r: number, h: number, round = 0): Vol => {
    const cz = z0 + h / 2; return vol((x, y, z) => { const a = hyp(x - cx, y - cy) - (r - round), b = Math.abs(z - cz) - (h / 2 - round);
      return Math.min(Math.max(a, b), 0) + hyp(Math.max(a, 0), Math.max(b, 0)) - round; }, [cx - r, cy - r, z0], [cx + r, cy + r, z0 + h]);
  },
  /** horizontal disc (wheel, log end): axis 'x' or 'y', centred on (cx,cy,cz) */
  wheel: (cx: number, cy: number, cz: number, r: number, width: number, axis: 'x' | 'y' = 'y', round = 0.6): Vol => vol((x, y, z) => {
    const ax = axis === 'y' ? y - cy : x - cx, rr = axis === 'y' ? hyp(x - cx, z - cz) : hyp(y - cy, z - cz);
    const a = rr - (r - round), b = Math.abs(ax) - (width / 2 - round); return Math.min(Math.max(a, b), 0) + hyp(Math.max(a, 0), Math.max(b, 0)) - round;
  }, axis === 'y' ? [cx - r, cy - width / 2, cz - r] : [cx - width / 2, cy - r, cz - r], axis === 'y' ? [cx + r, cy + width / 2, cz + r] : [cx + width / 2, cy + r, cz + r]),
  /** rod between two points (limbs, poles, pipes); r2 = radius at b */
  rod: (a: V3, b: V3, r: number, r2 = r): Vol => vol((x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2], vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2];
    const t = clamp((px * vx + py * vy + pz * vz) / (vx * vx + vy * vy + vz * vz || 1), 0, 1); return hyp(px - vx * t, py - vy * t, pz - vz * t) - (r + (r2 - r) * t);
  }, [Math.min(a[0], b[0]) - Math.max(r, r2), Math.min(a[1], b[1]) - Math.max(r, r2), Math.min(a[2], b[2]) - Math.max(r, r2)], [Math.max(a[0], b[0]) + Math.max(r, r2), Math.max(a[1], b[1]) + Math.max(r, r2), Math.max(a[2], b[2]) + Math.max(r, r2)]),
  /** gable roof / prism: base ly wide on z0, ridge h high, running along `axis` for length l */
  roof: (cx: number, cy: number, z0: number, l: number, ly: number, h: number, axis: 'x' | 'y' = 'x'): Vol => {
    const tri = poly([[-ly / 2, 0], [ly / 2, 0], [0, h]]);
    return vol((x, y, z) => { const [u, w] = axis === 'x' ? [y - cy, x - cx] : [x - cx, y - cy]; return Math.max(tri(u, z - z0), Math.abs(w) - l / 2); },
      axis === 'x' ? [cx - l / 2, cy - ly / 2, z0] : [cx - ly / 2, cy - l / 2, z0], axis === 'x' ? [cx + l / 2, cy + ly / 2, z0 + h] : [cx + ly / 2, cy + l / 2, z0 + h]);
  },
  /** any flat forge shape (core SDF in x/y) extruded up from z0 by h; give its x/y bounds */
  extrude: (f: (x: number, y: number) => number, z0: number, h: number, b: [number, number, number, number]): Vol =>
    vol((x, y, z) => Math.max(f(x, y), Math.abs(z - (z0 + h / 2)) - h / 2), [b[0], b[1], z0], [b[2], b[3], z0 + h]),
  /** lathe: a profile in (radius, z) spun around a vertical axis (barrels, samovars, vases, lamp posts) */
  lathe: (cx: number, cy: number, profile: (r: number, z: number) => number, rmax: number, z0: number, z1: number): Vol =>
    vol((x, y, z) => profile(hyp(x - cx, y - cy), z), [cx - rmax, cy - rmax, z0], [cx + rmax, cy + rmax, z1]),
  /** truncated cone on z0 (r0 at the bottom, r1 at the top) */
  cone: (cx: number, cy: number, z0: number, r0: number, r1: number, h: number): Vol =>
    V.lathe(cx, cy, poly([[-0.01, z0], [r0, z0], [r1, z0 + h], [-0.01, z0 + h]]), Math.max(r0, r1), z0, z0 + h),
};
// ------------------------------------------------------------------------------------------------ operations
export const O = {
  union: (...v: Vol[]): Vol => vol((x, y, z) => { let m = Infinity; for (const q of v) m = Math.min(m, q.d(x, y, z)); return m; },
    [Math.min(...v.map(q => q.lo[0])), Math.min(...v.map(q => q.lo[1])), Math.min(...v.map(q => q.lo[2]))], [Math.max(...v.map(q => q.hi[0])), Math.max(...v.map(q => q.hi[1])), Math.max(...v.map(q => q.hi[2]))]),
  /** a minus b… (doors, windows, dents) */
  cut: (a: Vol, ...b: Vol[]): Vol => vol((x, y, z) => { let m = a.d(x, y, z); for (const q of b) m = Math.max(m, -q.d(x, y, z)); return m; }, a.lo, a.hi),
  inter: (a: Vol, b: Vol): Vol => vol((x, y, z) => Math.max(a.d(x, y, z), b.d(x, y, z)), a.lo, a.hi),
  smooth: (k: number, ...v: Vol[]): Vol => { const u = O.union(...v); return vol((x, y, z) => v.map(q => q.d(x, y, z)).reduce((a, b) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; }), u.lo, u.hi); },
  move: (v: Vol, dx: number, dy: number, dz: number): Vol => vol((x, y, z) => v.d(x - dx, y - dy, z - dz), [v.lo[0] + dx, v.lo[1] + dy, v.lo[2] + dz], [v.hi[0] + dx, v.hi[1] + dy, v.hi[2] + dz]),
  /** rotate around a vertical axis through (px,py) */
  rotZ: (v: Vol, deg: number, px = 0, py = 0): Vol => {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const cs = [[v.lo[0], v.lo[1]], [v.hi[0], v.lo[1]], [v.lo[0], v.hi[1]], [v.hi[0], v.hi[1]]].map(([x, y]) => [px + (x - px) * c - (y - py) * s, py + (x - px) * s + (y - py) * c]);
    return vol((x, y, z) => { const X = x - px, Y = y - py; return v.d(px + X * c + Y * s, py - X * s + Y * c, z); },
      [Math.min(...cs.map(q => q[0])), Math.min(...cs.map(q => q[1])), v.lo[2]], [Math.max(...cs.map(q => q[0])), Math.max(...cs.map(q => q[1])), v.hi[2]]);
  },
  /** rotate around a horizontal x-axis line through (py,pz): +deg turns +y toward +z (legs/arms swinging forward-back) */
  rotX: (v: Vol, deg: number, py = 0, pz = 0): Vol => {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const cs = [[v.lo[1], v.lo[2]], [v.hi[1], v.lo[2]], [v.lo[1], v.hi[2]], [v.hi[1], v.hi[2]]].map(([y, z]) => [py + (y - py) * c - (z - pz) * s, pz + (y - py) * s + (z - pz) * c]);
    return vol((x, y, z) => { const Y = y - py, Z = z - pz; return v.d(x, py + Y * c + Z * s, pz - Y * s + Z * c); },
      [v.lo[0], Math.min(...cs.map(q => q[0])), Math.min(...cs.map(q => q[1]))], [v.hi[0], Math.max(...cs.map(q => q[0])), Math.max(...cs.map(q => q[1]))]);
  },
  /** rotate around a horizontal y-axis line through (px,pz): +deg turns +x toward +z (side sway, tilt) */
  rotY: (v: Vol, deg: number, px = 0, pz = 0): Vol => {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const cs = [[v.lo[0], v.lo[2]], [v.hi[0], v.lo[2]], [v.lo[0], v.hi[2]], [v.hi[0], v.hi[2]]].map(([x, z]) => [px + (x - px) * c - (z - pz) * s, pz + (x - px) * s + (z - pz) * c]);
    return vol((x, y, z) => { const X = x - px, Z = z - pz; return v.d(px + X * c + Z * s, y, pz - X * s + Z * c); },
      [Math.min(...cs.map(q => q[0])), v.lo[1], Math.min(...cs.map(q => q[1]))], [Math.max(...cs.map(q => q[0])), v.hi[1], Math.max(...cs.map(q => q[1]))]);
  },
  /** symmetry: what is modelled on the +x side of cx appears on both sides (wheels, headlights, ears) */
  mirrorX: (v: Vol, cx = 0): Vol => { const e = Math.max(Math.abs(v.lo[0] - cx), Math.abs(v.hi[0] - cx)); return vol((x, y, z) => v.d(cx + Math.abs(x - cx), y, z), [cx - e, v.lo[1], v.lo[2]], [cx + e, v.hi[1], v.hi[2]]); },
  mirrorY: (v: Vol, cy = 0): Vol => { const e = Math.max(Math.abs(v.lo[1] - cy), Math.abs(v.hi[1] - cy)); return vol((x, y, z) => v.d(x, cy + Math.abs(y - cy), z), [v.lo[0], cy - e, v.lo[2]], [v.hi[0], cy + e, v.hi[2]]); },
};

// ------------------------------------------------------------------------------------------------ spec & views
export interface Part3 {
  name?: string; vol: Vol; mat: string | Mat;
  /** −1 darker, +1 lighter */ tone?: number; /** fixed colour (eyes, lamps): no light */ color?: string; hidden?: boolean;
  /** texture scale (px per texel), default 1 */ texScale?: number;
  /** casts shadows onto other parts / the ground (default true). Turn off for caps, visors, hair over a face */ cast?: boolean;
  /** 'face' (or readable: true) = key part that must always read: never receives cast shadows from other parts, AO is softened
   *  and its light never drops below the ramp base (front fill). 'eye' = must show ≥ 1 px in every facing that sees it, with contrast */
  role?: 'face' | 'eye' | string; readable?: boolean;
  /** points (object space) that must show at least 1 px when not hidden behind something (eyes); default for role 'eye': bbox centre */
  pins?: V3[];
}
export interface Spec3 {
  parts: Part3[]; seed?: number; /** px per unit (default 1): the same model renders crisply at any size */ scale?: number;
  outline?: boolean; /** ground shadow (default true) */ shadow?: boolean | { alpha?: number }; /** part-to-part shadows (default true) */ selfShadow?: boolean;
  ao?: number; rim?: boolean;
  /** t3ssel8r-style 1-px highlight on convex creases (normal discontinuities), default false */ edges?: boolean;
  /** narrow-band ordered (Bayer) dither between ramp steps on every material, default false */ dither?: boolean;
  /** lowest light level of readable/face parts in ramp half-ranges (0 = never below the base colour, default 0) */ faceFill?: number;
  /** grow the canvas automatically when a frame touches its border (default true) */ autoPad?: boolean;
  /** cache key (set by presets): when it FULLY determines the spec, unchanged assets are not re-baked by the CLI. Hand-made specs: leave empty */
  key?: string;
}
export interface View { yaw?: number; pitch?: number }
/** camera presets: side (platformers, street scenes), three4 (top-down RPG ¾), iso (2:1 pixel isometric), top */
export const VIEW = { side: { pitch: 12 }, low: { pitch: 22 }, three4: { pitch: 35 }, iso: { pitch: 30, yaw: 45 }, top: { pitch: 89 } } as const;

interface Cam { c: number; s: number; cp: number; sp: number; k: number; yaw: number; pitch: number }
const camOf = (v: View, k: number): Cam => { const y = (v.yaw ?? 0) * Math.PI / 180, p = clamp(v.pitch ?? 35, 0, 89.5) * Math.PI / 180; return { c: Math.cos(y), s: Math.sin(y), cp: Math.cos(p), sp: Math.sin(p), k, yaw: v.yaw ?? 0, pitch: v.pitch ?? 35 }; };
// object space → view-world (camera orbit by yaw = object turned by −yaw) and back
const toView = (C: Cam, x: number, y: number, z: number): V3 => [x * C.c + y * C.s, -x * C.s + y * C.c, z];
const toObj = (C: Cam, x: number, y: number, z: number): V3 => [x * C.c - y * C.s, x * C.s + y * C.c, z];
// screen coords of a view-world point: sx right, sy UP, depth along the view direction
const scr = (C: Cam, w: V3) => ({ sx: w[0], sy: w[1] * C.sp + w[2] * C.cp, dp: w[1] * C.cp - w[2] * C.sp });
/** the style's screen-space light (x right, y down, z to the viewer) → object space for this view */
function lightObj(S: Style, C: Cam): V3 { const [lx, ly, lz] = S.light; const w: V3 = [lx, -ly * C.sp - lz * C.cp, -ly * C.cp + lz * C.sp]; const o = toObj(C, ...w); const m = hyp(o[0], o[1], o[2]); return [o[0] / m, o[1] / m, o[2] / m]; }

export interface Fit { w: number; h: number; ax: number; ay: number }
/** one canvas that fits the object (and its shadow) in every given view → all facings share size and anchor (no jitter) */
export function fitFor(S: Style, specs: Spec3[], views: View[], pad = 2): Fit {
  let L = 0, R = 0, U = 0, D = 0; const k = specs[0].scale ?? 1;
  for (const spec of specs) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of spec.parts) if (!p.hidden) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p.vol.lo[a]); hi[a] = Math.max(hi[a], p.vol.hi[a]); }
    for (const v of views) {
      const C = camOf(v, k); const Lo = lightObj(S, C); const pts: V3[] = [];
      for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
        pts.push([x, y, z]); if (spec.shadow !== false && Lo[2] > 0.15) pts.push([x - Lo[0] * z / Lo[2], y - Lo[1] * z / Lo[2], 0]);
      }
      for (const p of pts) { const q = scr(C, toView(C, ...p)); L = Math.max(L, -q.sx); R = Math.max(R, q.sx); U = Math.max(U, q.sy); D = Math.max(D, -q.sy); }
    }
  }
  return { w: Math.ceil((L + R) * k) + pad * 2 + 2, h: Math.ceil((U + D) * k) + pad * 2 + 2, ax: Math.ceil(L * k) + pad + 1, ay: Math.ceil(U * k) + pad + 1 };
}

// ------------------------------------------------------------------------------------------------ the renderer
/** what the renderer measured about readability (used by lint25) */
export interface RenderStats { face: number; faceDark: number; eyes: number; eyesPinned: number; eyesFixed: number; /** gap between the model and the ground (units, ≈ 0 when standing; > ~0.5 = floating) */ minZ: number }
export interface Render { sprite: Sprite; normal: Sprite; /** view depth per px (NaN = empty) */ depth: Float32Array; /** surface height z per px */ height: Float32Array; owner: Int16Array; stats: RenderStats }
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
const NB4 = [[0, -1], [-1, 0], [1, 0], [0, 1]] as const, NB4o = [[0, 1], [0, -1], [1, 0], [-1, 0]] as const;
const put = (d: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number) => { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a; };

/** render one view of a spec into a fitted canvas */
export function render(S: Style, spec: Spec3, view: View, fit?: Fit): Render {
  const k = spec.scale ?? 1; const F = fit ?? fitFor(S, [spec], [view]); const { w, h, ax, ay } = F; const N = w * h; const C = camOf(view, k); const seed = spec.seed ?? 1;
  const parts = spec.parts.filter(p => !p.hidden).map(p => ({ ...p, m: resolveMat(S, p.mat) }));
  const P = parts.length; const Lo = lightObj(S, C); const [lx, ly, lz] = S.light;
  const RD = parts.map(p => p.role === 'face' || !!p.readable); const EYE = parts.map(p => p.role === 'eye');
  const LOs = parts.map(p => p.vol.lo), HIs = parts.map(p => p.vol.hi);
  // scene distance with bounding-box culling: a part whose box is farther than the best distance so far cannot be nearer
  const sceneD = (x: number, y: number, z: number, list: number[] = ALL): number => { let m = Infinity;
    for (const i of list) { const lo = LOs[i], hi = HIs[i]; const bx = Math.max(lo[0] - x, 0, x - hi[0]), by = Math.max(lo[1] - y, 0, y - hi[1]), bz = Math.max(lo[2] - z, 0, z - hi[2]);
      if (bx * bx + by * by + bz * bz >= m * m) continue; const d = parts[i].vol.d(x, y, z); if (d < m) m = d; } return m; };
  let zTop = 0; for (const p of parts) if (p.cast !== false) zTop = Math.max(zTop, p.vol.hi[2]);
  const ALL = parts.map((_, i) => i); const CAST = parts.map((p, i) => (p.cast === false ? -1 : i)).filter(i => i >= 0);
  // view direction in object space and the camera basis (for normals → screen space)
  const fv = toObj(C, 0, C.cp, -C.sp); const rv = toObj(C, 1, 0, 0), uv = toObj(C, 0, C.sp, C.cp);
  const owner = new Int16Array(N).fill(-1), depth = new Float32Array(N).fill(NaN), height = new Float32Array(N).fill(NaN);
  const nrm = new Float32Array(N * 3); const col = new Array<string | null>(N).fill(null);
  const T = 4000; const aoK = spec.ao ?? 1; const dith = !!spec.dither;
  // slab test: ray (o + dir t) against an AABB → [t0, t1] or null
  let sT0 = 0, sT1 = 0;
  const slab = (o: V3, d: V3, lo: V3, hi: V3, e = 0.6): boolean => { let t0 = -Infinity, t1 = Infinity;
    for (let a = 0; a < 3; a++) { if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] - e || o[a] > hi[a] + e) return false; continue; }
      let u = (lo[a] - e - o[a]) / d[a], v = (hi[a] + e - o[a]) / d[a]; if (u > v) { const q = u; u = v; v = q; } if (u > t0) t0 = u; if (v < t1) t1 = v; if (t0 > t1) return false; } sT0 = t0; sT1 = t1; return true; };
  const list = new Int32Array(Math.max(1, P)); const o: V3 = [0, 0, 0];
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const sx = (px + 0.5 - ax) / k, sy = (ay - (py + 0.5)) / k;
    // the view-world point on the screen plane through the origin, moved back along the view direction
    const vy = sy * C.sp, vz = sy * C.cp; o[0] = sx * C.c - vy * C.s - fv[0] * T; o[1] = sx * C.s + vy * C.c - fv[1] * T; o[2] = vz - fv[2] * T;
    let nl = 0; let tA = Infinity, tB = -Infinity;
    for (let i = 0; i < P; i++) if (slab(o, fv, LOs[i], HIs[i])) { list[nl++] = i; if (sT0 < tA) tA = sT0; if (sT1 > tB) tB = sT1; }
    if (!nl) continue;
    let t = Math.max(0, tA), hit = -1;
    for (let it = 0; it < 220 && t <= tB; it++) {
      const x = o[0] + fv[0] * t, y = o[1] + fv[1] * t, z = o[2] + fv[2] * t; let m = Infinity, mi = -1;
      for (let q = 0; q < nl; q++) { const i = list[q]; const d = parts[i].vol.d(x, y, z); if (d < m) { m = d; mi = i; } }
      if (m < 0.015) { hit = mi; break; } t += Math.max(m * 0.85, 0.012);
    }
    if (hit < 0) continue;
    const i = py * w + px; const x = o[0] + fv[0] * t, y = o[1] + fv[1] * t, z = o[2] + fv[2] * t; const p = parts[hit];
    owner[i] = hit; depth[i] = t - T; height[i] = z;
    // normal from the hit part's own field (crisp part edges)
    const e = 0.04; const f = p.vol.d; let nx = f(x + e, y, z) - f(x - e, y, z), ny = f(x, y + e, z) - f(x, y - e, z), nz = f(x, y, z + e) - f(x, y, z - e);
    const nm = hyp(nx, ny, nz) || 1; nx /= nm; ny /= nm; nz /= nm;
    // screen-space normal: x right, y DOWN, z to the viewer (same convention as the flat forge)
    const Nx = nx * rv[0] + ny * rv[1] + nz * rv[2], Nu = nx * uv[0] + ny * uv[1] + nz * uv[2], Nz = -(nx * fv[0] + ny * fv[1] + nz * fv[2]);
    nrm[i * 3] = Nx; nrm[i * 3 + 1] = Nu; nrm[i * 3 + 2] = Nz;
    if (p.color) { col[i] = p.color; continue; }
    const rd = RD[hit];
    const m = p.m; const R = S.ramps[m.ramp]; const n = R.length; const at = (R as any).at ?? Math.floor(n * 0.6);
    const dot = m.flat ? lz : Nx * lx + (-Nu) * ly + Nz * lz; const dd = dot - lz; let li = dd * (S.contrast ?? 2.2) * (dd < 0 ? 0.55 : 1);
    // ambient occlusion from the field (creases, the ground contact); softened on readable parts (faces)
    if (aoK) { let occ = 0; for (let s2 = 1; s2 <= 3; s2++) { const hh = s2 * 0.9; occ += (hh - Math.min(hh, sceneD(x + nx * hh, y + ny * hh, z + nz * hh), Math.max(0, z + nz * hh) + 0.0)) / (s2 * 2); }
      li -= Math.min(0.8, occ * 0.9) * aoK * (rd ? 0.3 : 1); }
    // part-to-part / self shadow: march toward the light. Readable parts (faces) never receive it — the fix for «the cap darkens the face»
    if (spec.selfShadow !== false && !rd) { let s2 = 0.6, lit = 1; const sMax = Lo[2] > 0.05 ? Math.min(80, (zTop - z) / Lo[2] + 0.5) : 80; for (let it = 0; it < 60 && s2 < sMax; it++) { const d = sceneD(x + nx * 0.3 + Lo[0] * s2, y + ny * 0.3 + Lo[1] * s2, z + nz * 0.3 + Lo[2] * s2, CAST); if (d < 0.05) { lit = 0; break; } s2 += Math.max(d * 0.9, 0.1); }
      if (!lit) li = Math.min(li, -0.25) - 0.18; }
    // front fill on readable parts: never below the ramp base (plus a touch of light where it faces the viewer)
    if (rd) li = Math.max(li, (spec.faceFill ?? 0) + (Nz > 0.85 ? 0.12 : 0));
    let lv = at + li * (n - 1) / 2 + (p.tone ?? 0);
    if (m.gloss && dot > 1 - m.gloss * 0.12) lv = n - 1 + 0.4;
    // texture mapped onto the surface (triplanar by the dominant axis) → planks stay on the plank when the object turns
    if (m.tex) { const ts = (p.texScale ?? 1) * k; const ax2 = Math.abs(nx), ay2 = Math.abs(ny), az2 = Math.abs(nz);
      const [u, v] = az2 >= ax2 && az2 >= ay2 ? [x, y] : ax2 >= ay2 ? [y, -z] : [x, -z];
      const tv = m.tex(Math.floor(u * ts + 1000) - 1000, Math.floor(v * ts + 1000) - 1000, -1, seed + hit * 17); if (typeof tv === 'string') { col[i] = tv; continue; } lv += tv; }
    if (m.dither || dith) { const fr = lv - Math.floor(lv); const b = BAYER[py & 3][px & 3] / 16; lv = fr > 0.35 && fr < 0.65 ? Math.floor(lv) + (fr > b ? 1 : 0) : Math.round(lv); } else lv = Math.round(lv);
    if (m.emissive) lv = Math.max(lv, n - 2);
    if (rd) lv = Math.max(lv, at);
    col[i] = R[clamp(lv, 0, n - 1)];
  }
  // eye pins: a key point (eye) that should be seen from this side but fell between pixels gets its 1 px back
  let eyes = 0, eyesPinned = 0, eyesFixed = 0;
  for (let pi = 0; pi < P; pi++) { const p = parts[pi]; if (!EYE[pi] && !p.pins) continue;
    const pins: V3[] = p.pins ?? [[(LOs[pi][0] + HIs[pi][0]) / 2, (LOs[pi][1] + HIs[pi][1]) / 2, (LOs[pi][2] + HIs[pi][2]) / 2]];
    for (const pin of pins) { const q = scr(C, toView(C, pin[0], pin[1], pin[2])); const X = Math.floor(ax + q.sx * k), Y = Math.floor(ay - q.sy * k);
      if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue; let seen = false;
      for (let oy = -1; oy <= 1 && !seen; oy++) for (let ox = -1; ox <= 1; ox++) if (owner[(Y + oy) * w + X + ox] === pi) { seen = true; break; }
      if (seen) { eyes++; continue; }
      const j = Y * w + X; if (owner[j] < 0 || !(depth[j] >= q.dp - 1.2)) continue;      // hidden behind the head / hair: correct to skip
      col[j] = p.color ?? S.ramps[p.m.ramp][0]; owner[j] = pi; depth[j] = q.dp; eyes++; eyesPinned++; } }
  // eye contrast: an eye pixel too close to the skin around it becomes the outline colour
  for (let i = 0; i < N; i++) { if (owner[i] < 0 || !EYE[owner[i]] || !col[i]) continue; const x = i % w; const me = S.rgb.get(col[i]!) || hexRGB(col[i]!); let low = 0, all = 0;
    for (const j of [i - 1, i + 1, i - w, i + w]) { if (j < 0 || j >= N || (j % w !== x && Math.abs((j % w) - x) !== 1) || owner[j] < 0 || EYE[owner[j]] || !col[j]) continue; all++; if (contrast(me, S.rgb.get(col[j]!) || hexRGB(col[j]!)) < 2.6) low++; }
    if (all && low * 2 >= all) { col[i] = S.outline; eyesFixed++; } }
  const rampOf = (i: number) => { const p = parts[owner[i]]; return p.color ? null : S.ramps[p.m.ramp]; };
  const step = (i: number, by: number) => { const R = rampOf(i); if (!R) return; const ix = R.indexOf(col[i]!); if (ix >= 0) col[i] = R[clamp(ix + by, 0, R.length - 1)]; };
  // occlusion seams: a pixel right behind a nearer surface (depth jump) or on another material's border gets one step darker
  const seam = new Uint8Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (owner[i] < 0) continue;
    for (const [ox, oy] of NB4) { const X = x + ox, Y = y + oy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (owner[j] < 0) continue;
      if (EYE[owner[j]] && RD[owner[i]]) continue;          // no dark ring around eyes
      const jump = depth[i] - depth[j]; const other = owner[j] !== owner[i] && rampOf(j) !== rampOf(i);
      if (jump > 2.2 / k || (other && jump > 0.8 / k)) { seam[i] = 1; break; } } }
  for (let i = 0; i < N; i++) if (seam[i]) step(i, -1);
  // rim: silhouette edge facing away from the light, one step up (backlit edge)
  if (spec.rim !== false) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (owner[i] < 0 || seam[i]) continue;
    const ex = x - Math.sign(lx), ey = y - Math.sign(ly); if (ex >= 0 && ey >= 0 && ex < w && ey < h && owner[ey * w + ex] < 0) { const R = rampOf(i); if (R) { const ix = R.indexOf(col[i]!); if (ix >= 0 && ix < 2) col[i] = R[ix + 1]; } } }
  // convex crease highlight (t3ssel8r): where the normal turns away going right/down inside one part, the upper/left pixel gets +1
  if (spec.edges) { const hl = new Uint8Array(N);
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const i = y * w + x; if (owner[i] < 0 || seam[i] || !rampOf(i)) continue;
      const r = i + 1, d = i + w; const cr = owner[r] === owner[i] && nrm[r * 3] - nrm[i * 3] > 0.5, cd = owner[d] === owner[i] && nrm[i * 3 + 1] - nrm[d * 3 + 1] > 0.5;
      if (cr || cd) hl[i] = 1; }
    for (let i = 0; i < N; i++) if (hl[i]) step(i, 1); }
  // orphan cleanup (rotated volumes can leave single stray pixels)
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; const c = col[i]; if (!c || !rampOf(i)) continue; const a0 = col[i - 1]; if (a0 && a0 !== c && col[i + 1] === a0 && col[i - w] === a0 && col[i + w] === a0 && rampOf(i - 1)) col[i] = a0; }
  // remove 1-px strands on the silhouette and fill 1-px holes (they flicker when the object turns)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; const A = (X: number, Y: number) => X >= 0 && Y >= 0 && X < w && Y < h && col[Y * w + X] !== null;
    if (col[i] && !A(x + 1, y) && !A(x - 1, y) && !A(x, y + 1) && !A(x, y - 1)) { col[i] = null; owner[i] = -1; depth[i] = NaN; }
    else if (!col[i] && A(x + 1, y) && A(x - 1, y) && A(x, y + 1) && A(x, y - 1)) { col[i] = col[i - 1]; owner[i] = owner[i - 1]; depth[i] = depth[i - 1]; height[i] = height[i - 1]; nrm.copyWithin(i * 3, (i - 1) * 3, i * 3); } }
  // readability stats
  // ground contact (geometric, hidden feet count too): the smallest scene distance on a 1-unit grid just above the ground
  let face = 0, faceDark = 0, minZ = Infinity; { let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity; for (const p of parts) if (p.vol.lo[2] < 1.5) { gx0 = Math.min(gx0, p.vol.lo[0]); gy0 = Math.min(gy0, p.vol.lo[1]); gx1 = Math.max(gx1, p.vol.hi[0]); gy1 = Math.max(gy1, p.vol.hi[1]); }
    for (let gx = gx0; gx <= gx1; gx += 0.5) for (let gy = gy0; gy <= gy1; gy += 0.5) { const d = sceneD(gx, gy, 0.2); if (d < minZ) minZ = d; } minZ = Math.max(0, minZ + 0.2); }
  for (let i = 0; i < N; i++) { if (owner[i] < 0 || !RD[owner[i]] || !col[i]) continue; const R = rampOf(i); if (!R) continue; face++; const at = (R as any).at ?? Math.floor(R.length * 0.6); const ix = R.indexOf(col[i]!); if (ix >= 0 && ix < at - 1) faceDark++; }
  // selective outline
  const final = col.slice(); const outl = new Uint8Array(N);
  if (spec.outline !== false) { const OL = hexRGB(S.outline);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (col[i]) continue; let src = -1;
      for (const [ox, oy] of NB4o) { const X = x + ox, Y = y + oy; if (X >= 0 && Y >= 0 && X < w && Y < h && col[Y * w + X]) { src = Y * w + X; break; } }
      if (src < 0) continue; const R = rampOf(src); const c = R ? hexRGB(R[0]) : OL; final[i] = R ? nearest(S, [c[0] + (OL[0] - c[0]) * 0.55, c[1] + (OL[1] - c[1]) * 0.55, c[2] + (OL[2] - c[2]) * 0.55]) : S.outline; outl[i] = 1;
      depth[i] = depth[src]; height[i] = height[src]; }
    // gaps narrower than the outline (arm ↔ body): a pixel boxed in on 4 sides becomes outline too (no 1-px holes)
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (final[i]) continue; if (final[i - 1] && final[i + 1] && final[i - w] && final[i + w]) { final[i] = S.outline; outl[i] = 1; } } }
  const sprite = blank(w, h), normal = blank(w, h);
  for (let i = 0; i < N; i++) { const c = final[i]; if (!c) continue; const rgb = S.rgb.get(c) || hexRGB(c); put(sprite.data, i * 4, rgb[0], rgb[1], rgb[2], 255);
    const a = outl[i] ? 0 : nrm[i * 3], b = outl[i] ? 0 : nrm[i * 3 + 1], cc = outl[i] ? 1 : nrm[i * 3 + 2];
    put(normal.data, i * 4, Math.round((a * 0.5 + 0.5) * 255), Math.round((b * 0.5 + 0.5) * 255), Math.round((clamp(cc, 0, 1) * 0.5 + 0.5) * 255), 255); }
  // ground shadow (real cast shadow along the light + soft contact), only on empty pixels
  if (spec.shadow !== false && C.sp > 0.05 && Lo[2] > 0.1) {
    const al = Math.round(((typeof spec.shadow === 'object' ? spec.shadow.alpha : undefined) ?? 0.38) * 255);
    let zMax = 0; for (const p of parts) zMax = Math.max(zMax, p.vol.hi[2]);
    // ground footprint of the shadow (every part box projected along the light, plus the contact margin): pixels outside it skip the march
    let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
    for (const p of parts) for (const X of [p.vol.lo[0], p.vol.hi[0]]) for (const Y of [p.vol.lo[1], p.vol.hi[1]]) for (const Z of [Math.max(0, p.vol.lo[2]), p.vol.hi[2]]) {
      const qx = X - Lo[0] * Z / Lo[2], qy = Y - Lo[1] * Z / Lo[2]; gx0 = Math.min(gx0, X, qx); gx1 = Math.max(gx1, X, qx); gy0 = Math.min(gy0, Y, qy); gy1 = Math.max(gy1, Y, qy); }
    gx0 -= 1.5; gy0 -= 1.5; gx1 += 1.5; gy1 += 1.5;
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) { const i = py * w + px; if (sprite.data[i * 4 + 3]) continue;
      const sx = (px + 0.5 - ax) / k, sy = (ay - (py + 0.5)) / k; const w0: V3 = [sx, sy * C.sp, sy * C.cp]; const tg = w0[2] / C.sp;   // view-world ray hits z = 0
      const g = toObj(C, w0[0], w0[1] + C.cp * tg, 0); if (g[0] < gx0 || g[0] > gx1 || g[1] < gy0 || g[1] > gy1) continue;
      let res = 1; const dg = sceneD(g[0], g[1], 0.05); if (dg < 1.4) res = Math.min(res, 0.25 + dg / 1.4 * 0.5);
      let s2 = 0.4; for (let it = 0; it < 64 && s2 < (zMax + 1) / Lo[2]; it++) { const d = sceneD(g[0] + Lo[0] * s2, g[1] + Lo[1] * s2, Lo[2] * s2, CAST); if (d < 0.02) { res = 0; break; } res = Math.min(res, 5 * d / s2); if (res < 0.3) break; s2 += Math.max(d * 0.9, 0.15); }
      if (res < 0.3) put(sprite.data, i * 4, 20, 14, 24, al); else if (res < 0.7 && ((px + py) & 1)) put(sprite.data, i * 4, 20, 14, 24, Math.round(al * 0.6)); }
  }
  return { sprite, normal, depth, height, owner, stats: { face, faceDark, eyes, eyesPinned, eyesFixed, minZ: Math.round(minZ * 100) / 100 } };
}


// ------------------------------------------------------------------------------------------------ baking sets of views
export interface Baked { frames: Sprite[]; normals: Sprite[]; fit: Fit; views: View[]; ms: number; /** footprint radius on screen (for y-sorting/collisions) */ foot: number;
  /** per-frame readability stats (faces, eyes) */ stats?: RenderStats[]; /** animations: frames per view (frames are view-major) */ per?: number; /** free metadata (stride, fps…) */ meta?: Record<string, any> }
function footOf(spec: Spec3) { let r = 0; for (const p of spec.parts) r = Math.max(r, Math.abs(p.vol.lo[0]), Math.abs(p.vol.hi[0]), Math.abs(p.vol.lo[1]), Math.abs(p.vol.hi[1])); return r * (spec.scale ?? 1); }
const touches = (s: Sprite) => { for (let x = 0; x < s.w; x++) if (s.data[x * 4 + 3] === 255 || s.data[((s.h - 1) * s.w + x) * 4 + 3] === 255) return true;
  for (let y = 0; y < s.h; y++) if (s.data[y * s.w * 4 + 3] === 255 || s.data[(y * s.w + s.w - 1) * 4 + 3] === 255) return true; return false; };
const grow = (F: Fit, g: number): Fit => ({ w: F.w + 2 * g, h: F.h + 2 * g, ax: F.ax + g, ay: F.ay + g });
// ---- bake cache: the CLI (forge.mjs bake25/sheet25) installs a disk cache on globalThis; in the game nothing is cached.
// A bake is reused only when its key (spec.key or an explicit key), the views, the style's colours/light and the forge source are unchanged.
export interface BakeCache { get(key: string): Baked | null; put(key: string, b: Baked): void }
export const R25_VERSION = 'r25.2';
const styleSig = (S: Style) => JSON.stringify([S.light, S.contrast ?? null, S.outline, S.ambient, S.palette, Object.entries(S.ramps).map(([k, v]) => [k, (v as any).at])]);
export function cachedBake(S: Style, key: unknown, views: View[], fn: () => Baked): Baked {
  const H: BakeCache | undefined = (globalThis as any).__forge25cache; if (!H || key == null || key === '') return fn();
  const k = JSON.stringify([R25_VERSION, (globalThis as any).__forge25src ?? '', key, views, styleSig(S)]); const hit = H.get(k); if (hit) return { ...hit, ms: 0 };
  const b = fn(); H.put(k, b); return b;
}
export function bake(S: Style, spec: Spec3, views: View[], fit?: Fit): Baked {
  if (spec.key && !fit) return cachedBake(S, ['bake', spec.key], views, () => bakeRaw(S, spec, views));
  return bakeRaw(S, spec, views, fit);
}
function bakeRaw(S: Style, spec: Spec3, views: View[], fit?: Fit): Baked {
  const t0 = Date.now(); let F = fit ?? fitFor(S, [spec], views); let rs = views.map(v => render(S, spec, v, F));
  if (!fit && spec.autoPad !== false && rs.some(r => touches(r.sprite))) { F = grow(F, 3); rs = views.map(v => render(S, spec, v, F)); }   // auto-pad
  return { frames: rs.map(r => r.sprite), normals: rs.map(r => r.normal), fit: F, views, ms: Date.now() - t0, foot: footOf(spec), stats: rs.map(r => r.stats) };
}
/** n facings (8 default) around a base view. Frame 0 faces the viewer (yaw 0 = front), then clockwise. */
export function directions(S: Style, spec: Spec3, o: { n?: number; view?: View } = {}): Baked {
  const n = o.n ?? 8, b = o.view ?? VIEW.three4; return bake(S, spec, Array.from({ length: n }, (_, i) => ({ pitch: b.pitch, yaw: ((b as View).yaw ?? 0) + i * 360 / n })));
}
/** a full spin in n steps (16–64): the baked equivalent of sprite stacking, crisp at every angle */
export function turntable(S: Style, spec: Spec3, o: { n?: number; pitch?: number } = {}): Baked {
  return directions(S, spec, { n: o.n ?? 32, view: { pitch: o.pitch ?? 30 } });
}
/** a rigid pose of one part: rotations about a pivot (rx: around x = swing forward/back, ry: around y = sway, rot: around z = turn),
 *  then a move. Parts move as WHOLE pieces → nothing stretches or tears. hide: drop the part for this frame (blink, props). */
export interface Pose { dx?: number; dy?: number; dz?: number; rot?: number; px?: number; py?: number; rx?: number; ry?: number; pivot?: V3; tone?: number; hide?: boolean }
/** round an object-space offset so it moves the part by WHOLE pixels on screen in this view (no sub-pixel shimmer); depth is kept */
export function snapOffset(view: View, k: number, d: V3): V3 {
  const C = camOf(view, k); const w = toView(C, d[0], d[1], d[2]); const q = scr(C, w);
  const sx = Math.round(q.sx * k) / k, sy = Math.round(q.sy * k) / k; return toObj(C, sx, sy * C.sp + q.dp * C.cp, sy * C.cp - q.dp * C.sp);
}
export function posePart(p: Part3, q: Pose | null | undefined, snap?: { view: View; k: number }): Part3 {
  if (!q) return p; if (q.hide) return { ...p, hidden: true };
  let v = p.vol; const pv = q.pivot ?? [q.px ?? 0, q.py ?? 0, 0];
  if (q.rx) v = O.rotX(v, q.rx, pv[1], pv[2]); if (q.ry) v = O.rotY(v, q.ry, pv[0], pv[2]); if (q.rot) v = O.rotZ(v, q.rot, q.px ?? pv[0], q.py ?? pv[1]);
  let d: V3 = [q.dx ?? 0, q.dy ?? 0, q.dz ?? 0]; if (snap && !q.rx && !q.ry && !q.rot && (d[0] || d[1] || d[2])) d = snapOffset(snap.view, snap.k, d);
  if (d[0] || d[1] || d[2]) v = O.move(v, d[0], d[1], d[2]);
  // pins (eyes) travel with their part
  const pins = p.pins?.map(([x, y, z]): V3 => { const R = (u: number, w: number, deg: number, pu: number, pw: number): [number, number] => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [pu + (u - pu) * c - (w - pw) * s, pw + (u - pu) * s + (w - pw) * c]; };
    if (q.rx) [y, z] = R(y, z, q.rx, pv[1], pv[2]); if (q.ry) [x, z] = R(x, z, q.ry, pv[0], pv[2]); if (q.rot) [x, y] = R(x, y, q.rot, q.px ?? pv[0], q.py ?? pv[1]); return [x + d[0], y + d[1], z + d[2]]; });
  return { ...p, vol: v, tone: (p.tone ?? 0) + (q.tone ?? 0), ...(pins ? { pins } : {}) };
}
/** rigid animation: pose(t, part, i) → Pose moves a part as a WHOLE piece (no stretching → no tearing).
 *  Parts with the same `name` prefix before '_' can be moved together by matching in the pose function.
 *  views: several facings → frames are view-major (view 0 frames 0..n-1, then view 1 …). o.snap: whole-pixel moves for pure translations. */
export function animate(S: Style, spec: Spec3, view: View, n: number, pose: (t: number, p: Part3, i: number) => Pose | null, views?: View[], o: { snap?: boolean; /** cache key incl. the pose (presets set it) */ key?: string } = {}): Baked {
  if (o.key) return cachedBake(S, ['anim', o.key, n, !!o.snap], views ?? [view], () => animate(S, spec, view, n, pose, views, { snap: o.snap }));
  const t0 = Date.now(); const k = spec.scale ?? 1; const vs = views ?? [view];
  const specsFor = (v?: View) => Array.from({ length: n }, (_, f) => ({ ...spec, parts: spec.parts.map((p, i) => posePart(p, pose(f / n, p, i), v && o.snap ? { view: v, k } : undefined)) }));
  const base = specsFor(); let F = fitFor(S, base, vs);
  const run = () => { const fr: Render[] = []; for (const v of vs) for (const sp of (o.snap ? specsFor(v) : base)) fr.push(render(S, sp, v, F)); return fr; };
  let rs = run(); if (spec.autoPad !== false && rs.some(r => touches(r.sprite))) { F = grow(F, 3); rs = run(); }
  return { frames: rs.map(r => r.sprite), normals: rs.map(r => r.normal), fit: F, views: vs, ms: Date.now() - t0, foot: footOf(spec), stats: rs.map(r => r.stats), per: n };
}

/** grid atlas for Phaser: scene.textures.addSpriteSheet(key, canvas, { frameWidth: fit.w, frameHeight: fit.h }); origin = (ax/w, ay/h) */
export function atlas(b: Baked, cols = 8): { image: Sprite; normal: Sprite; meta: { frameWidth: number; frameHeight: number; count: number; cols: number; originX: number; originY: number; foot: number } } {
  const { w, h, ax, ay } = b.fit; const n = b.frames.length; const c = Math.min(cols, n), r = Math.ceil(n / c); const image = blank(w * c, h * r), normal = blank(w * c, h * r);
  b.frames.forEach((f, i) => { const X = (i % c) * w, Y = Math.floor(i / c) * h; for (let y = 0; y < h; y++) { image.data.set(f.data.subarray(y * w * 4, (y + 1) * w * 4), ((Y + y) * image.w + X) * 4); normal.data.set(b.normals[i].data.subarray(y * w * 4, (y + 1) * w * 4), ((Y + y) * image.w + X) * 4); } });
  return { image, normal, meta: { frameWidth: w, frameHeight: h, count: n, cols: c, originX: ax / w, originY: ay / h, foot: b.foot } };
}
/** runtime helper (pure math, no Phaser): movement angle on screen (Math.atan2(dy, dx), y down) → facing frame of a directions() bake.
 *  down (toward the viewer) = 0, left = n/4, up = n/2, right = 3n/4 */
export const facing = (angle: number, n = 8) => { const a = ((angle - Math.PI / 2) / (Math.PI * 2)) * n; return ((Math.round(a) % n) + n) % n; };
