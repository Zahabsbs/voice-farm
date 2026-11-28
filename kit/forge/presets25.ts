// «Кузница 2.5D» — presets. Parametric models so an asset is a ~5-line call instead of blind coordinates.
//   const hero = presets.humanoid(S, { height: 24, shirt: '#3a7ad0', hat: 'cap', hatColor: '#e86a2a' });
//   const set  = bakeHumanoid(S, hero, { dirs: 8, anims: ['idle', 'walk', 'run'] });   // set.dirs, set.walk, set.run … (Baked)
//   const car  = presets.car(S, { style: 'hatch', color: '#c8342c' });  directions(S, car, { n: 16 })
// Characters: faces/eyes are readable by default (no cast shadow on the face, eyes ≥ 1 px in every facing that sees them),
// cycles are rigid parts only, legs are solved by 2-bone IK so the stance foot stays planted (no anchor drift, no sliding in place).
// Colours are plain hex: `tint(S, hex)` registers a hue-shifted ramp for it on the fly.
import { Style, Mat, TEX, ramp, hexRGB } from './core';
import { V, O, Vol, V3, Spec3, Part3, View, VIEW, Baked, Pose, animate, bake, cachedBake } from './vol';
import { snapRamp } from './palette25';

const r2 = (v: number) => Math.round(v * 100) / 100;
/** a ramp for any hex colour (cached in the style). n steps (4), base at `at` (2). On a palette style the ramp snaps to the palette. */
export function tint(S: Style, hex: string, o: { n?: number; at?: number } = {}): string {
  const n = o.n ?? 4, at = o.at ?? 2; const key = hex.toLowerCase() + (n !== 4 || at !== 2 ? `/${n}/${at}` : '');
  if (!S.ramps[key]) { let R = ramp(hex, { n, at, light: n - 1 - at <= 1 ? 0.36 : 0.5 }); const fixed: string[] | undefined = (S as any).fixed; if (fixed) R = snapRamp(fixed, R);
    S.ramps[key] = R; for (const c of R) if (!S.rgb.has(c)) { S.palette.push(c); S.rgb.set(c, hexRGB(c)); } }
  return key;
}
const M = (S: Style, hex: string, extra: Partial<Mat> = {}, n?: number, at?: number): Mat => ({ ramp: tint(S, hex, { n, at }), ...extra });

// ================================================================================================ humanoid
export interface HumanoidOpts {
  /** top of the head in units (24 ≈ adult hero, 17 ≈ kid) */ height?: number; /** head size multiplier (1; kid 1.3, chibi 1.5) */ headScale?: number;
  build?: 'slim' | 'normal' | 'stocky' | 'heavy'; /** px per unit (1.5) */ scale?: number;
  skin?: string; shirt?: string; pants?: string; shoes?: string; hair?: string; hairStyle?: 'short' | 'long' | 'bun' | 'bald';
  hat?: 'none' | 'cap' | 'beanie' | 'brim'; hatColor?: string; /** true = hair colour, or a colour */ beard?: boolean | string;
  /** open jacket / apron colour over the shirt */ jacket?: string; eyes?: string; seed?: number;
}
export interface Rig { H: number; k: number; hipZ: number; ankleZ: number; thigh: number; shin: number; legX: number; shZ: number; armX: number; upper: number; fore: number; ar: number; headC: number; r: number }
export type HumanoidSpec = Spec3 & { rig: Rig; opts: HumanoidOpts };
const BUILD = { slim: 0.84, normal: 1, stocky: 1.17, heavy: 1.3 };

export function humanoid(S: Style, o: HumanoidOpts = {}): HumanoidSpec {
  const H = o.height ?? 24, hs = o.headScale ?? 1, bw = BUILD[o.build ?? 'normal'], k = o.scale ?? 1.5;
  const r = 0.185 * H * hs, headC = H - r, top = H - 2 * r * 0.99;              // head radius/centre, top of the torso
  const hipZ = top * 0.5, sh = 0.075 * H, ankleZ = sh * 0.6, L = hipZ - ankleZ, thigh = L / 2, shin = L / 2;
  const W = 0.29 * 24 * bw * Math.pow(H / 24, 0.75), D = W * 0.62, lr = 0.19 * W * (o.build === 'heavy' ? 0.92 : 1), legX = 0.23 * W, ar = 0.16 * W;
  const armX = W / 2 + ar * 0.55, shZ = top - ar * 1.1, armL = (shZ - hipZ) * 0.92, upper = armL * 0.5, fore = armL * 0.5;
  const skin = M(S, o.skin ?? '#f2c08e'), shirt = M(S, o.shirt ?? '#3a7ad0'), pants = M(S, o.pants ?? '#3a4a78'), shoes = M(S, o.shoes ?? '#3a3036', {}, 3, 1);
  const hairC = o.hair ?? '#5a3a24', hair = M(S, hairC), hatM = M(S, o.hatColor ?? '#e86a2a'), eye = o.eyes ?? '#1a1420';
  const parts: Part3[] = [];
  for (const [s, sx] of [['l', -1], ['r', 1]] as const) {
    const x = sx * legX;
    parts.push({ name: 'thigh_' + s, vol: V.rod([x, 0, hipZ], [x, 0, hipZ - thigh], lr), mat: pants });
    parts.push({ name: 'shin_' + s, vol: V.rod([x, 0, hipZ - thigh], [x, 0, ankleZ], lr * 0.92), mat: pants });
    parts.push({ name: 'shoe_' + s, vol: V.box(x, -0.12 * H * 0.5, 0, lr * 2.05, 0.165 * H, sh, Math.min(0.7, sh * 0.4)), mat: shoes });
    const ax = sx * armX;
    parts.push({ name: 'upper_' + s, vol: V.rod([ax, 0, shZ], [ax, 0, shZ - upper], ar), mat: o.jacket ? M(S, o.jacket) : shirt });
    parts.push({ name: 'fore_' + s, vol: V.rod([ax, 0, shZ - upper], [ax, 0, shZ - armL], ar * 0.92), mat: o.jacket ? M(S, o.jacket) : shirt });
    parts.push({ name: 'hand_' + s, vol: V.ball(ax, 0, shZ - armL - ar * 0.3, ar * 0.98), mat: skin });
  }
  parts.push({ name: 'torso', vol: V.box(0, 0, hipZ - 0.8, W, D, top - hipZ + 0.8, Math.min(W, D) * 0.3), mat: o.jacket ? M(S, o.jacket) : shirt });
  if (o.jacket) parts.push({ name: 'torso_shirt', vol: V.box(0, -D / 2 + 0.05, hipZ + 0.6, W * 0.3, 0.5, top - hipZ - 1.2, 0.2), mat: shirt });
  if (o.build === 'heavy') parts.push({ name: 'torso_belly', vol: V.ellipsoid(0, -D * 0.3, hipZ + (top - hipZ) * 0.42, W * 0.44, D * 0.5, (top - hipZ) * 0.36), mat: o.jacket ? M(S, o.jacket) : shirt });
  // head group: everything that moves with the head. Head, nose and beard are readable (never shadowed); eyes are pinned.
  parts.push({ name: 'head', vol: V.ball(0, 0, headC, r), mat: skin, role: 'face' });
  if (r * k >= 5) parts.push({ name: 'head_nose', vol: V.ball(0, -r * 0.96, headC - r * 0.42, r * 0.16), mat: skin, role: 'face' });
  const ez = headC - r * 0.2, ex = r * 0.36, ey = -Math.sqrt(Math.max(0, r * r - ex * ex - (ez - headC) ** 2));
  for (const [s, sx] of [['l', -1], ['r', 1]] as const)
    parts.push({ name: 'head_eye_' + s, vol: V.box(sx * ex, ey + 0.08, ez - 0.75 / k, Math.max(0.9 / k, r * 0.17), 0.34, Math.max(1.5 / k, r * 0.3), 0.12), mat: skin, color: eye, role: 'eye',
      pins: [[sx * ex, ey + 0.12, ez]] });
  const hs2 = o.hairStyle ?? (o.hat && o.hat !== 'none' ? 'short' : 'short');
  if (hs2 !== 'bald') {
    const mask = O.union(V.box(0, 0, headC + r * 0.42, r * 3, r * 3, r * 2), V.box(0, r * 0.95, headC - r * 0.75, r * 3, r * 1.8, r * 2.2), V.box(0, r * 1.1, headC - r * 0.3, r * 3, r * 2.2, r * 2.2));
    let hv: Vol = O.inter(V.ball(0, r * 0.06, headC + r * 0.04, r * 1.07), mask);
    if (hs2 === 'long') hv = O.union(hv, V.ellipsoid(0, r * 0.45, headC - r * 0.85, r * 0.95, r * 0.6, r * 1.0));
    if (hs2 === 'bun') hv = O.union(hv, V.ball(0, r * 0.55, headC + r * 0.85, r * 0.42));
    parts.push({ name: 'head_hair', vol: hv, mat: hair });
  }
  if (o.beard) parts.push({ name: 'head_beard', vol: V.ellipsoid(0, -r * 0.6, headC - r * 0.78, r * 0.62, r * 0.45, r * 0.45),
    mat: M(S, typeof o.beard === 'string' ? o.beard : hairC), role: 'face' });
  const hat = o.hat ?? 'none';
  if (hat === 'cap') { parts.push({ name: 'head_hat', vol: O.inter(V.ball(0, r * 0.05, headC + r * 0.06, r * 1.1), V.box(0, 0, headC + r * 0.42, r * 3, r * 3, r * 2)), mat: hatM });
    parts.push({ name: 'head_visor', vol: V.box(0, -r * 0.95, headC + r * 0.42, r * 1.05, r * 0.7, Math.max(0.5, r * 0.12), 0.2), mat: hatM, readable: true }); }
  if (hat === 'beanie') parts.push({ name: 'head_hat', vol: O.union(O.inter(V.ball(0, r * 0.04, headC + r * 0.1, r * 1.12), V.box(0, 0, headC + r * 0.4, r * 3, r * 3, r * 2)),
    V.ball(0, r * 0.05, headC + r * 1.18, r * 0.24)), mat: hatM });
  if (hat === 'brim') { parts.push({ name: 'head_hat', vol: V.cyl(0, 0, headC + r * 0.45, r * 0.82, r * 0.85, r * 0.15), mat: hatM });
    parts.push({ name: 'head_brim', vol: V.cyl(0, 0, headC + r * 0.42, r * 1.3, Math.max(0.55, r * 0.14), 0.1), mat: hatM }); }
  return { scale: k, seed: o.seed ?? 1, edges: true, parts, key: JSON.stringify(['humanoid', o]), rig: { H, k, hipZ, ankleZ, thigh, shin, legX, shZ, armX, upper, fore, ar, headC, r }, opts: o };
}

// ---- gait: rigid parts + 2-bone IK. Frame data is computed once per t.
export type HumanoidAnim = 'idle' | 'walk' | 'run' | 'carry';
export const ANIM_FRAMES: Record<HumanoidAnim, number> = { idle: 4, walk: 8, run: 8, carry: 8 };
/** gait per animation (S = half stride, lift, bob as fractions of leg length; arm swing / elbow bend / lean in degrees — kept small on purpose) */
export const GAIT: Record<HumanoidAnim, { S: number; lift: number; arm: number; bend: number; lean: number; bob: number }> = {
  idle: { S: 0, lift: 0, arm: 0, bend: 6, lean: 0, bob: 0 }, walk: { S: 0.36, lift: 0.28, arm: 28, bend: 14, lean: 0, bob: 0 },
  run: { S: 0.46, lift: 0.45, arm: 36, bend: 80, lean: 7, bob: 0.1 }, carry: { S: 0.26, lift: 0.2, arm: 0, bend: 0, lean: -3, bob: 0 } };
const ik = (hy: number, hz: number, ty: number, tz: number, a: number, b: number): [number, number] => {   // → knee (y,z), knee bends forward (−y)
  let dy = ty - hy, dz = tz - hz; let d = Math.hypot(dy, dz); const dm = (a + b) * 0.9995; if (d > dm) { dy *= dm / d; dz *= dm / d; d = dm; }
  const al = Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)))); const ps = Math.atan2(dz, dy);
  const k1: [number, number] = [hy + a * Math.cos(ps + al), hz + a * Math.sin(ps + al)], k2: [number, number] = [hy + a * Math.cos(ps - al), hz + a * Math.sin(ps - al)];
  return k1[0] < k2[0] ? k1 : k2; };
const ang = (fy: number, fz: number, ty: number, tz: number) => Math.atan2(ty - fy, -(tz - fz)) * 180 / Math.PI;   // rotX angle turning "straight down" onto from→to
/** the pose of every part at phase t (0..1) for an animation; pitch is used to snap the body bob to whole pixels */
export function humanoidPose(h: HumanoidSpec, anim: HumanoidAnim, pitch = 35): (t: number, p: Part3) => Pose | null {
  const R = h.rig; const L = R.thigh + R.shin; const cp = Math.cos(pitch * Math.PI / 180) * R.k; const cache = new Map<number, Record<string, Pose>>();
  const G = GAIT[anim]; const P = { ...G, S: G.S * L, lift: G.lift * L, bob: G.bob * L };
  const frame = (t: number) => {
    const out: Record<string, Pose> = {};
    const foot = (ph: number): [number, number] => { ph = ((ph % 1) + 1) % 1; if (ph < 0.5) { const u = ph / 0.5; return [-P.S + 2 * P.S * u, R.ankleZ]; }
      const u = (ph - 0.5) / 0.5; return [P.S - 2 * P.S * (1 - Math.cos(Math.PI * u)) / 2, R.ankleZ + P.lift * Math.sin(Math.PI * u)]; };
    const fl = foot(t), fr = foot(t + 0.5); const st = t % 1 < 0.5 ? fl : fr;
    // hip height: the stance foot must be reachable with a slightly bent knee; run adds a bob at mid-stance. Snapped to whole px (ceil → never floats)
    let hip = Math.min(R.hipZ, R.ankleZ + Math.sqrt(Math.max(0, (L * 0.985) ** 2 - st[0] ** 2))) - P.bob * Math.sin(Math.PI * ((t * 2) % 1));
    if (anim === 'idle') hip = R.hipZ - (t >= 0.5 ? 1 / cp : 0);      // breathing: the body sinks 1 px for half the loop, feet stay
    let drop = R.hipZ - hip; drop = Math.ceil(drop * cp - 0.2) / cp; hip = R.hipZ - drop;
    for (const [s, f] of [['l', fl], ['r', fr]] as const) {
      const [ky, kz] = ik(0, hip, f[0], f[1], R.thigh, R.shin);
      out['thigh_' + s] = { rx: ang(0, hip, ky, kz), pivot: [0, 0, R.hipZ], dz: -drop };
      out['shin_' + s] = { rx: ang(ky, kz, f[0], f[1]), pivot: [0, 0, R.hipZ - R.thigh], dy: ky, dz: kz - (R.hipZ - R.thigh) };
      out['shoe_' + s] = { dy: f[0], dz: f[1] - R.ankleZ };
    }
    // upper body: lean around the hip, bob with the hip (idle sinks the head group too)
    const lean = P.lean, lr = lean * Math.PI / 180; const up: Pose = lean ? { rx: lean, pivot: [0, 0, R.hipZ], dz: -drop } : { dz: -drop };
    out.torso = up;
    // the head stays upright (only carried by the leaning neck) → the face never tips under the cap
    const nh = R.headC - R.hipZ; out.head = { dy: -Math.sin(lr) * nh, dz: (Math.cos(lr) - 1) * nh - drop };
    // arms: swing opposite to the same-side leg, elbow bend; shoulder follows the lean
    const shY = -Math.sin(lr) * (R.shZ - R.hipZ), shZn = R.hipZ + Math.cos(lr) * (R.shZ - R.hipZ) - drop;
    for (const [s, f] of [['l', fl], ['r', fr]] as const) {
      const sw = P.S ? (f[0] / P.S) * P.arm : 0; let au = sw - lean * 0.4, af = au - P.bend;
      if (anim === 'carry') { au = -38; af = -88; }
      const ar = au * Math.PI / 180, afr = af * Math.PI / 180;
      const ey = shY + R.upper * Math.sin(ar), ez = shZn - R.upper * Math.cos(ar); const wy = ey + R.fore * Math.sin(afr), wz = ez - R.fore * Math.cos(afr);
      out['upper_' + s] = { rx: au, pivot: [0, 0, R.shZ], dy: shY, dz: shZn - R.shZ };
      out['fore_' + s] = { rx: af, pivot: [0, 0, R.shZ - R.upper], dy: ey, dz: ez - (R.shZ - R.upper) };
      const hz0 = R.shZ - R.upper - R.fore - R.ar * 0.3; const hy = wy + Math.sin(afr) * 0.3 * R.ar, hz = wz - Math.cos(afr) * 0.3 * R.ar;
      out['hand_' + s] = { dy: hy, dz: hz - hz0 };
    }
    return out;
  };
  return (t, p) => { let f = cache.get(t); if (!f) { f = frame(t); cache.set(t, f); } const nm = p.name ?? ''; return f[nm] ?? f[nm.split('_')[0]] ?? null; };
}
export interface HumanoidSet { dirs: Baked; idle?: Baked; walk?: Baked; run?: Baked; carry?: Baked; /** in-game speed that matches the feet (px per second at the given fps) */ speed: Record<string, number> }
/** bake a character: facings + animation cycles (frames view-major: dir d, frame f = d * per + f). Cached by the CLI. */
export function bakeHumanoid(S: Style, h: HumanoidSpec, o: { dirs?: 4 | 8; view?: View; anims?: HumanoidAnim[]; frames?: Partial<Record<HumanoidAnim, number>>; fps?: number } = {}): HumanoidSet {
  const n = o.dirs ?? 8, b = o.view ?? VIEW.three4; const views = Array.from({ length: n }, (_, i) => ({ pitch: b.pitch ?? 35, yaw: ((b as View).yaw ?? 0) + i * 360 / n }));
  const set: HumanoidSet = { dirs: bake(S, h, views), speed: {} }; const fps = o.fps ?? 10;
  for (const a of o.anims ?? ['idle', 'walk', 'run']) { const nf = o.frames?.[a] ?? ANIM_FRAMES[a];
    set[a] = animate(S, h, views[0], nf, humanoidPose(h, a, b.pitch ?? 35), views, { key: JSON.stringify([h.key, a, b]) });
    const L = h.rig.thigh + h.rig.shin; const Sx = GAIT[a].S * L;
    set.speed[a] = r2(4 * Sx * h.rig.k * fps / nf); set[a]!.meta = { fps, speed: set.speed[a] }; }
  return set;
}

// ================================================================================================ car
export interface CarOpts { length?: number; style?: 'sedan' | 'hatch' | 'van' | 'pickup'; color?: string; glass?: string; roof?: string; scale?: number; seed?: number; /** v2 detail (arches, seams, mirrors, grille, trim); default on */ detail?: boolean }
export function car(S: Style, o: CarOpts = {}): Spec3 {
  const L = o.length ?? 34, st = o.style ?? 'sedan', Wd = 0.44 * L, wr = 0.1 * L, z0 = 0.07 * L; const bh = 0.19 * L, det = o.detail !== false;
  const paint = M(S, o.color ?? '#c8342c', { gloss: 1.1 }, 5, 3), glass = M(S, o.glass ?? '#6aa0d0', { gloss: 2.0 }, 4, 1), rubber = M(S, '#2e2a36', {}, 3, 1), chrome = M(S, '#d0d8e4', { gloss: 1.8 }, 4, 2);
  const dark = M(S, '#24202c', {}, 3, 1), roofM = o.roof ? M(S, o.roof, { gloss: 1.0 }, 5, 3) : paint;
  const lamp = M(S, '#fff0a0', { emissive: true }, 3, 1); const parts: Part3[] = [];
  const wx = 0.31 * L, wy = Wd / 2 - 0.08 * L * 0.5;
  const arches = (v: Vol) => det ? O.cut(v, O.mirrorX(V.wheel(wx, 0, wr + z0 * 0.15, wr * 1.18, Wd + 2, 'y', 0.4))) : v;
  const seam = (x: number, zLo: number, zHi: number) => O.mirrorY(V.box(x, Wd / 2, zLo, Math.max(0.7, 0.014 * L), 0.9, zHi - zLo, 0));
  if (st === 'van') { parts.push({ name: 'body', vol: arches(V.box(0, 0, z0, L, Wd, 0.36 * L, 0.06 * L)), mat: paint });
    parts.push({ name: 'glass', vol: V.box(0.06 * L, 0, z0 + 0.19 * L, L * 0.8, Wd + 0.3, 0.1 * L, 0.3), mat: glass });
    parts.push({ name: 'windshield', vol: V.box(L / 2 - 0.02 * L, 0, z0 + 0.19 * L, 0.3, Wd * 0.84, 0.12 * L, 0.1), mat: glass }); }
  else {
    const cabL = st === 'hatch' ? 0.52 * L : st === 'pickup' ? 0.3 * L : 0.46 * L, cabX = st === 'hatch' ? -0.12 * L : st === 'pickup' ? 0.12 * L : 0.0 * L, ch = 0.15 * L;
    // three-box body: a slightly lower hood and trunk around a full-height waist, softened together
    let body: Vol = st === 'hatch' ? V.box(0, 0, z0, L * 0.92, Wd, bh, 0.06 * L) : V.box(0, 0, z0, L, Wd, bh, 0.06 * L);
    if (det && st === 'sedan') body = O.smooth(0.05 * L, V.box(0, 0, z0, L * 0.98, Wd, bh * 0.86, 0.07 * L), V.box(cabX, 0, z0, cabL * 1.25, Wd, bh, 0.05 * L));
    if (st === 'pickup') body = O.cut(body, V.box(-0.24 * L, 0, z0 + bh * 0.35, 0.44 * L, Wd - 1.6, bh));
    if (det) { const doorF = cabX + cabL * 0.5, doorM = cabX - (st === 'hatch' ? 0.02 : 0.02) * L, doorB = cabX - cabL * 0.5;
      body = O.cut(arches(body), seam(doorF, z0 + bh * 0.2, z0 + bh), seam(doorM, z0 + bh * 0.2, z0 + bh), seam(doorB, z0 + bh * 0.2, z0 + bh)); }
    parts.push({ name: 'body', vol: body, mat: paint });
    // greenhouse: tapered glass (narrower at the top) + a roof cap
    const gl = det ? O.inter(V.box(cabX, 0, z0 + bh - 0.3, cabL, 0.86 * Wd, ch + 0.3, 0.07 * L), V.roof(cabX, 0, z0 + bh - 0.3, cabL, Wd * 1.6, ch * 2.6, 'x')) : V.box(cabX, 0, z0 + bh, cabL, 0.84 * Wd, ch, 0.05 * L);
    parts.push({ name: 'glass', vol: gl, mat: glass });
    parts.push({ name: 'roof', vol: V.box(cabX, 0, z0 + bh + ch * 0.86, cabL * (det ? 0.8 : 0.94), (det ? 0.7 : 0.82) * Wd, 0.055 * L, 0.03 * L), mat: roofM });
    parts.push({ name: 'pillar', vol: O.move(O.mirrorY(O.mirrorX(V.rod([cabL * 0.47, 0.4 * Wd, z0 + bh + 0.2], [cabL * 0.4, 0.36 * Wd, z0 + bh + ch * 0.9], 0.022 * L), 0), 0), cabX, 0, 0), mat: roofM });
    if (det) {
      parts.push({ name: 'beltline', vol: O.mirrorY(V.box(cabX, Wd / 2 - 0.1, z0 + bh - 0.35, cabL * 1.05, 0.7, 0.55, 0.2)), mat: chrome });
      parts.push({ name: 'mirrors', vol: O.mirrorY(V.box(cabX + cabL * 0.42, Wd / 2 + 0.02 * L, z0 + bh, 0.04 * L, 0.045 * L, 0.035 * L, 0.2)), mat: paint });
      parts.push({ name: 'rocker', vol: O.mirrorY(V.box(0, Wd / 2 - 0.2, z0 - 0.2, L * 0.36, 0.8, 0.05 * L, 0.2)), mat: dark });
      parts.push({ name: 'handles', vol: O.mirrorY(O.union(V.box(cabX + cabL * 0.3, Wd / 2 + 0.1, z0 + bh * 0.72, 0.05 * L, 0.5, 0.5, 0.1), V.box(cabX - cabL * 0.18, Wd / 2 + 0.1, z0 + bh * 0.72, 0.05 * L, 0.5, 0.5, 0.1))), mat: chrome });
    }
  }
  parts.push({ name: 'wheels', vol: O.mirrorY(O.mirrorX(V.wheel(wx, wy, wr, wr, 0.08 * L, 'y', 0.8))), mat: rubber });
  parts.push({ name: 'hubs', vol: O.mirrorY(O.mirrorX(V.wheel(wx, wy + 0.03 * L, wr, wr * 0.55, 0.035 * L, 'y', 0.4))), mat: chrome });
  if (det) parts.push({ name: 'hubcaps', vol: O.mirrorY(O.mirrorX(V.wheel(wx, wy + 0.045 * L, wr, wr * 0.2, 0.03 * L, 'y', 0.2))), mat: dark });
  const fx = (st === 'hatch' ? 0.46 : 0.49) * L;
  parts.push({ name: 'bumper', vol: O.mirrorX(V.box(fx + 0.006 * L, 0, z0 + 0.012 * L, 0.045 * L, Wd * 1.04, 0.05 * L, 0.5)), mat: chrome });
  if (det) parts.push({ name: 'grille', vol: V.box(fx + 0.004 * L, 0, z0 + bh * 0.32, 0.03 * L, Wd * 0.42, bh * 0.36, 0.2), mat: dark });
  parts.push({ name: 'lights', vol: O.mirrorY(V.ball(fx, Wd * 0.34, z0 + bh * (det && st === 'sedan' ? 0.55 : 0.62), 0.04 * L)), mat: lamp });
  parts.push({ name: 'tail', vol: O.mirrorY(V.box(-fx, Wd * 0.33, z0 + bh * 0.5, 0.03 * L, 0.1 * L, 0.045 * L, 0.3)), mat: M(S, '#c8342c', {}, 5, 3), color: '#f84030' });
  return { scale: o.scale ?? 1, seed: o.seed ?? 1, edges: true, parts, key: JSON.stringify(['car2', o]) };
}

// ================================================================================================ building
export interface BuildingOpts { w?: number; d?: number; floors?: number; floorH?: number; wall?: string; roof?: string; roofType?: 'flat' | 'gable';
  wallTex?: 'ribs' | 'planks' | 'brick' | 'plain'; garageDoor?: boolean | string; door?: boolean | string; windows?: boolean; glass?: string; scale?: number; seed?: number }
export function building(S: Style, o: BuildingOpts = {}): Spec3 {
  const w = o.w ?? 30, d = o.d ?? 24, fl = o.floors ?? 1, fh = o.floorH ?? 11, Hh = fl * fh; const tx = o.wallTex ?? 'plain';
  const wall = M(S, o.wall ?? '#9a8a7a', { tex: tx === 'ribs' ? TEX.planks(3, true) : tx === 'planks' ? TEX.planks(4) : tx === 'brick' ? TEX.stone(4) : undefined }, 5, 3);
  const roofM = M(S, o.roof ?? '#5a5a6a', { tex: TEX.planks(4, true) }, 4, 2), glass = M(S, o.glass ?? '#7ab0d8', { gloss: 1.8 }, 4, 1), trim = M(S, '#ece8dc', {}, 3, 1);
  const parts: Part3[] = []; const holes: Vol[] = [];
  const gd = o.garageDoor; const gw = Math.min(w * 0.72, 22), gh = Math.min(fh * 0.85, 16);
  if (gd) holes.push(V.box(0, -d / 2, 0, gw, 2.2, gh));
  parts.push({ name: 'walls', vol: holes.length ? O.cut(V.box(0, 0, 0, w, d, Hh, 0.4), ...holes) : V.box(0, 0, 0, w, d, Hh, 0.4), mat: wall });
  if (gd) { parts.push({ name: 'gdoor', vol: V.box(0, -d / 2 + 0.8, 0, gw, 1, gh), mat: M(S, typeof gd === 'string' ? gd : '#8a6a4a', { tex: TEX.planks(3, true) }, 5, 3) });
    parts.push({ name: 'handle', vol: V.box(gw * 0.2, -d / 2 + 0.1, gh * 0.42, 2.2, 0.8, 0.9), mat: M(S, '#c8d0dc', { gloss: 1.6 }) }); }
  if (o.door) { const dx = gd ? w * 0.42 : w * 0.22; parts.push({ name: 'door', vol: V.box(Math.min(dx, w / 2 - 3), -d / 2 - 0.2, 0, 4.5, 0.8, 8.5, 0.3), mat: M(S, typeof o.door === 'string' ? o.door : '#7a4a2e', { tex: TEX.planks(3, true) }) }); }
  if (o.windows !== false) { const win: Vol[] = []; const nW = Math.max(1, Math.floor(w / 9));
    for (let f = 0; f < fl; f++) { if (f === 0 && gd) continue; const z = f * fh + fh * 0.38;
      for (let i = 0; i < nW; i++) { const x = -w / 2 + (i + 0.5) * w / nW; if (f === 0 && o.door && Math.abs(x - Math.min(gd ? w * 0.42 : w * 0.22, w / 2 - 3)) < 4.5) continue; win.push(V.box(x, -d / 2 - 0.15, z, 4, 0.6, 4.6, 0.2)); }
      for (let i = 0; i < Math.max(1, Math.floor(d / 10)); i++) win.push(V.box(w / 2 + 0.15, -d / 2 + (i + 0.5) * d / Math.max(1, Math.floor(d / 10)), z, 0.6, 4, 4.6, 0.2)); }
    if (win.length) { parts.push({ name: 'windows', vol: O.union(...win), mat: glass });
      parts.push({ name: 'sills', vol: O.union(...win.map(v => V.box((v.lo[0] + v.hi[0]) / 2, (v.lo[1] + v.hi[1]) / 2, v.lo[2] - 0.7, v.hi[0] - v.lo[0] + 1.2, v.hi[1] - v.lo[1] + 0.6, 0.7, 0.2))), mat: trim }); } }
  if ((o.roofType ?? 'flat') === 'gable') parts.push({ name: 'roof', vol: V.roof(0, 0, Hh - 0.2, w + 2, d + 2, d * 0.42, 'x'), mat: roofM });
  else parts.push({ name: 'roof', vol: V.box(0, 0.5, Hh, w + 2, d + 2, 1.6, 0.4), mat: roofM });
  parts.push({ name: 'base', vol: V.box(0, 0, 0, w + 1, d + 1, 1.2), mat: M(S, '#9a948a', {}, 5, 3) });
  return { scale: o.scale ?? 1, seed: o.seed ?? 1, edges: true, parts, key: JSON.stringify(['building', o]) };
}

// ================================================================================================ tree
export interface TreeOpts { height?: number; kind?: 'round' | 'pine' | 'birch' | 'bush'; leaf?: string; bark?: string; scale?: number; seed?: number }
export function tree(S: Style, o: TreeOpts = {}): Spec3 {
  const H = o.height ?? 26, kind = o.kind ?? 'round', sd = o.seed ?? 1; const rnd = (i: number) => { const x = Math.sin(sd * 91.7 + i * 37.3) * 43758.5; return x - Math.floor(x); };
  const leaf = M(S, o.leaf ?? (kind === 'pine' ? '#2e8a5a' : '#5ab848'), { tex: TEX.leaves(3), dither: true }, 5, 3);
  const bark = M(S, o.bark ?? (kind === 'birch' ? '#e8e4d8' : '#6a4a2a'), { tex: kind === 'birch' ? TEX.spots(0.12, undefined) : TEX.bark() }, 4, 2);
  const parts: Part3[] = [];
  if (kind === 'pine') { parts.push({ name: 'trunk', vol: V.cone(0, 0, 0, 1.6, 1.1, H * 0.35), mat: bark });
    for (let i = 0; i < 3; i++) parts.push({ name: 'crown' + i, vol: V.cone(0, 0, H * (0.18 + i * 0.24), H * (0.3 - i * 0.07), 0.3, H * 0.4), mat: leaf }); }
  else if (kind === 'bush') { for (let i = 0; i < 3; i++) parts.push({ name: 'crown' + i, vol: V.ball((i - 1) * H * 0.22, (rnd(i) - 0.5) * 3, H * 0.28 + rnd(i + 5) * 2, H * (0.3 - Math.abs(i - 1) * 0.06)), mat: leaf }); }
  else { const tr = kind === 'birch' ? 1.2 : 2.1; parts.push({ name: 'trunk', vol: V.cone(0, 0, 0, tr, tr * 0.7, H * 0.55), mat: bark });
    const n = kind === 'birch' ? 3 : 4; const R0 = H * (kind === 'birch' ? 0.22 : 0.29);
    parts.push({ name: 'crown0', vol: kind === 'birch' ? V.ellipsoid(0, 0, H * 0.68, R0, R0, R0 * 1.35) : V.ball(0, 0, H * 0.64, R0), mat: leaf });
    for (let i = 1; i < n; i++) { const a = rnd(i) * Math.PI * 2, rr = R0 * (0.55 + rnd(i + 9) * 0.25); parts.push({ name: 'crown' + i, vol: V.ball(Math.cos(a) * R0 * 0.6, Math.sin(a) * R0 * 0.5, H * 0.55 + rnd(i + 3) * H * 0.3, rr), mat: leaf }); } }
  return { scale: o.scale ?? 1, seed: sd, parts, key: JSON.stringify(['tree', o]) };
}

// ================================================================================================ props
export interface PropOpts { kind: 'crate' | 'barrel' | 'lamp' | 'bench' | 'bin'; color?: string; size?: number; scale?: number; seed?: number }
export function prop(S: Style, o: PropOpts): Spec3 {
  const s = o.size ?? 1; const steel = M(S, '#8e9aac', { gloss: 1.2 }, 5, 2); const parts: Part3[] = [];
  if (o.kind === 'crate') { parts.push({ name: 'body', vol: V.box(0, 0, 0, 14 * s, 14 * s, 13 * s, 0.8), mat: M(S, o.color ?? '#a8703e', { tex: TEX.planks(4) }, 5, 3) });
    parts.push({ name: 'band', vol: V.box(0, 0, 5.5 * s, 14.8 * s, 14.8 * s, 2 * s, 0.4), mat: steel }); }
  if (o.kind === 'barrel') { const br = (z: number) => (5.6 + 1.1 * Math.sin(Math.PI * Math.max(0, Math.min(16, z)) / 16)) * s; const zz = (z: number) => z / s;
    parts.push({ name: 'body', vol: V.lathe(0, 0, (r, z) => Math.max(r - br(zz(z)), Math.abs(z - 8 * s) - 8 * s), 6.8 * s, 0, 16 * s), mat: M(S, o.color ?? '#9a5a3a', {}, 4, 2) });
    for (const zc of [3, 13]) parts.push({ name: 'ring', vol: V.lathe(0, 0, (r, z) => Math.max(r - br(zz(z)) - 0.45, Math.abs(z - zc * s) - 0.8), 7.3 * s, (zc - 1) * s, (zc + 1) * s), mat: steel }); }
  if (o.kind === 'lamp') { parts.push({ name: 'base', vol: V.cyl(0, 0, 0, 2 * s, 2 * s, 0.5), mat: steel }, { name: 'pole', vol: V.cyl(0, 0, 1.5 * s, 0.9 * s, 24 * s), mat: steel },
    { name: 'arm', vol: V.rod([0, 0, 25 * s], [0, -5 * s, 26.5 * s], 0.7 * s), mat: steel }, { name: 'head', vol: V.cone(0, -5.5 * s, 24.6 * s, 2.6 * s, 1.0 * s, 2.4 * s), mat: M(S, o.color ?? '#5a5a6a', {}, 4, 2) },
    { name: 'bulb', vol: V.ball(0, -5.5 * s, 24.6 * s, 1.3 * s), mat: M(S, '#f8e070', { emissive: true }, 3, 1) }); }
  if (o.kind === 'bench') { const wood = M(S, o.color ?? '#a8703e', { tex: TEX.planks(2) }, 5, 3);
    parts.push({ name: 'seat', vol: V.box(0, 0, 4.5 * s, 18 * s, 5 * s, 1.2 * s, 0.3), mat: wood }, { name: 'back', vol: V.box(0, 2.6 * s, 6 * s, 18 * s, 1 * s, 4.5 * s, 0.3), mat: wood },
      { name: 'legs', vol: O.mirrorX(V.box(7.5 * s, 0, 0, 1.2 * s, 5 * s, 4.5 * s, 0.2)), mat: steel }); }
  if (o.kind === 'bin') { parts.push({ name: 'body', vol: V.cone(0, 0, 0, 4.2 * s, 5 * s, 11 * s), mat: M(S, o.color ?? '#4a7a5a', { tex: TEX.planks(2, true) }, 4, 2) },
    { name: 'lid', vol: V.cyl(0, 0, 11 * s, 5.4 * s, 1.2 * s, 0.5), mat: steel }); }
  return { scale: o.scale ?? 1, seed: o.seed ?? 1, edges: true, parts, key: JSON.stringify(['prop', o]) };
}

export const presets = { humanoid, car, building, tree, prop };
export { bakeHumanoid as bakeCharacter };

// rig framework (rig25.ts): bodies with joints + sockets, skins, items, add-ons, semantic actions, archetypes
export { rig, archetype, bakeRig, defineAction, rigStyle, fwdRx, bendM, ITEMS, ACTIONS, ARCHETYPES } from './rig25';
export type { Char, BodyPose, ActionDef, RigHumanoidOpts, RigQuadOpts, AddOn, RigSet } from './rig25';
