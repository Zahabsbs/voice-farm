// «Кузница 2.5D» — RIG: a ready skeleton («каркас») for any character or creature. A body is bones + joints + sockets,
// skins dress the bones, items ride in the hands, add-ons attach to any bone, actions are written in SEMANTIC degrees.
//   const c   = archetype(S, 'skeleton_warrior');                       // or rig.humanoid(S, { skin: 'bones', items: { hand_r: 'sword' } })
//   const set = bakeRig(S, c, { dirs: 8, actions: ['idle', 'walk', 'slash', 'hit', 'death'] });  // set.slash (Baked) + set.slash.meta
//   export default { title: 'x', bakeMs: set.ms, items: set.items() };
// Everything is rigid: parts rotate about their bone's joint and move with it (no stretching); legs are 2-bone IK so the feet stay planted.
import { Style, style as mkStyle, Mat, poly } from './core';
import { V, O, Vol, V3, Spec3, Part3, View, VIEW, Baked, Pose, animate } from './vol';
import { tint } from './presets25';

export const RIG_VERSION = 'rig25.1';
// ================================================================================================ THE sign convention (only here)
// Model front = −y, up = +z, side 'r' = +x (screen right at dir 0). vol.ts O.rotX(+a) turns +y toward +z, so a HANGING limb's end
// swings BACK (+y) for +rx — the bug that made an attack swing backwards. Nothing outside this block uses raw rx/ry/rot:
// actions say fwd / up / out / turn in degrees and bendM() turns them into a rotation for a bone of any rest direction.
//   fwd  : the bone's END moves toward the front (−y)          (vertical bones: arms, legs, spine, head)
//   up   : the bone's END moves up (+z)                        (horizontal bones: necks, quadruped heads, tails, jaws)
//   out  : the END moves away from the body's centre line (side 'r' → +x, side 'l' → −x; centre bones → +x)
//   turn : yaw about the vertical, + turns the front (−y) toward +x
//   aim  : an item's tip direction in the body frame: 0 = down, 90 = forward, 180 = up, 270 = back
type M3 = number[];
const D2R = Math.PI / 180;
const I3: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mul = (A: M3, B: M3): M3 => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]; return o; };
const mv = (A: M3, v: V3): V3 => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
const tr = (A: M3): M3 => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.sqrt(dot(a, a));
const nrm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// the same matrices vol.ts applies (posePart: rx, then ry, then rot → R = Rz·Ry·Rx)
const Rx = (d: number): M3 => { const c = Math.cos(d * D2R), s = Math.sin(d * D2R); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const Ry = (d: number): M3 => { const c = Math.cos(d * D2R), s = Math.sin(d * D2R); return [c, 0, -s, 0, 1, 0, s, 0, c]; };
const Rz = (d: number): M3 => { const c = Math.cos(d * D2R), s = Math.sin(d * D2R); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
/** R (= Rz·Ry·Rx in vol.ts conventions) → the rx/ry/rot degrees posePart needs */
function euler(R: M3): [number, number, number] {
  const sb = Math.max(-1, Math.min(1, R[6])); const b = Math.asin(sb);
  if (Math.abs(Math.cos(b)) < 1e-6) return [Math.atan2(-R[5], R[4]) / D2R, b / D2R, 0];
  return [Math.atan2(R[7], R[8]) / D2R, b / D2R, Math.atan2(R[3], R[0]) / D2R];
}
export interface J { fwd?: number; up?: number; out?: number; turn?: number }
const sg = (v: number) => (Math.abs(v) < 0.3 ? 0 : Math.sign(v));
/** semantic joint degrees → rotation for a bone whose rest direction is `dir`; side +1 (r, +x) / −1 (l) / 0 (centre) */
export function bendM(dir: V3, j: J | undefined, side = 0): M3 {
  if (!j) return I3; const s = side || 1;
  const ax = (j.fwd ?? 0) * sg(dir[2]) + (j.up ?? 0) * sg(dir[1]);
  const ay = (j.out ?? 0) * s * (sg(dir[2]) ? -sg(dir[2]) : sg(dir[0]) || 1);
  return mul(Rz(j.turn ?? 0), mul(Ry(ay), Rx(ax)));
}
/** world direction for an item aim (degrees, see above) + optional yaw */
const aimDir = (aim: number, turn = 0): V3 => { const d: V3 = [0, -Math.sin(aim * D2R), -Math.cos(aim * D2R)]; return mv(Rz(turn), d); };
/** rotation that takes "straight down" (0,0,−1) onto d, with no twist relative to the reference x axis */
function frameDown(d: V3, xref: V3): M3 {
  const z = scl(nrm(d), -1); let x = sub(xref, scl(z, dot(xref, z))); if (len(x) < 1e-3) { x = sub([0, 1, 0], scl(z, z[1])); } x = nrm(x); const y = cross(z, x);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}
/** for hand-made poses on plain presets: degrees "forward" for a HANGING limb → the rx vol.ts wants */
export const fwdRx = (deg: number) => -deg;

// ================================================================================================ geometry with hulls
type Hull = [number, number, number, number][];   // points + radius (for ground clamping when lying / landing)
interface G { vol: Vol; hull: Hull }
const corners = (v: Vol, k = 0.85): Hull => { const c = [(v.lo[0] + v.hi[0]) / 2, (v.lo[1] + v.hi[1]) / 2, (v.lo[2] + v.hi[2]) / 2]; const out: Hull = [];
  for (const x of [v.lo[0], v.hi[0]]) for (const y of [v.lo[1], v.hi[1]]) for (const z of [v.lo[2], v.hi[2]]) out.push([c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k, c[2] + (z - c[2]) * k, 0]); return out; };
const g = {
  rod: (a: V3, b: V3, r: number, r2 = r): G => ({ vol: V.rod(a, b, r, r2), hull: [[...a, r], [...b, r2]] as Hull }),
  ball: (c: V3, r: number): G => ({ vol: V.ball(c[0], c[1], c[2], r), hull: [[...c, r]] as Hull }),
  ell: (c: V3, rx: number, ry: number, rz: number): G => { const h: Hull = []; for (const [a, b, d] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) for (const s of [-1, 1]) h.push([c[0] + a * s * rx, c[1] + b * s * ry, c[2] + d * s * rz, 0]);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) h.push([c[0] + sx * rx * 0.577, c[1] + sy * ry * 0.577, c[2] + sz * rz * 0.577, 0]); return { vol: V.ellipsoid(c[0], c[1], c[2], rx, ry, rz), hull: h }; },
  box: (cx: number, cy: number, z0: number, sx: number, sy: number, sz: number, r = 0): G => { const h: Hull = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [0, 1]) h.push([cx + x * (sx / 2 - r), cy + y * (sy / 2 - r), z0 + r + z * (sz - 2 * r), r]); return { vol: V.box(cx, cy, z0, sx, sy, sz, r), hull: h }; },
  /** polyline tube (horns, tails, limbs of wings): radius tapers r0 → r1 */
  tube: (pts: V3[], r0: number, r1: number): G => { const vs: Vol[] = []; const h: Hull = []; const n = pts.length - 1;
    for (let i = 0; i < n; i++) { const ra = r0 + (r1 - r0) * i / n, rb = r0 + (r1 - r0) * (i + 1) / n; vs.push(V.rod(pts[i], pts[i + 1], ra, rb)); h.push([...pts[i], ra] as any); } h.push([...pts[n], r1] as any);
    return { vol: vs.length === 1 ? vs[0] : O.union(...vs), hull: h }; },
  /** a flat polygon (u,v in a plane through o spanned by U,W) with thickness: wings, capes, ears */
  plate: (o: V3, U: V3, W: V3, pts: [number, number][], th: number): G => { const u = nrm(U), w = nrm(W), n = nrm(cross(u, w)); const f = poly(pts);
    const P = pts.map(([a, b]) => add(o, add(scl(u, a), scl(w, b)))); const lo: V3 = [0, 1, 2].map(i => Math.min(...P.map(p => p[i])) - th) as V3, hi: V3 = [0, 1, 2].map(i => Math.max(...P.map(p => p[i])) + th) as V3;
    return { vol: { d: (x, y, z) => { const q: V3 = [x - o[0], y - o[1], z - o[2]]; return Math.max(f(dot(q, u), dot(q, w)), Math.abs(dot(q, n)) - th / 2); }, lo, hi }, hull: P.map(p => [...p, 0] as any) }; },
  u: (...gs: G[]): G => ({ vol: gs.length === 1 ? gs[0].vol : O.union(...gs.map(q => q.vol)), hull: gs.flatMap(q => q.hull) }),
  cut: (a: G, ...b: Vol[]): G => ({ vol: O.cut(a.vol, ...b), hull: a.hull }),
  any: (v: Vol, hull?: Hull): G => ({ vol: v, hull: hull ?? corners(v) }),
};
const M = (S: Style, hex: string, extra: Partial<Mat> = {}, n?: number, at?: number): Mat => ({ ramp: tint(S, hex, { n, at }), ...extra });

// ================================================================================================ types
export interface RigPart extends Part3 { bone: string; hull: Hull; /** shown only on frames whose pose lists this tag (arrow, spell) */ tag?: string }
export interface Bone { name: string; parent: string | null; at: V3; end?: V3 }
export interface LegDef { name: string; chain: string[]; foot: string; target: V3; pole: V3; digi?: V3 }
export interface ArmDef { name: 'r' | 'l'; side: 1 | -1; upper: string; fore: string; hand: string }
export interface HeldItem { name: string; def: ItemDef; tip: V3; grip: V3 }
export interface Char extends Spec3 {
  kind: 'humanoid' | 'quadruped'; parts: RigPart[]; bones: Bone[]; legs: LegDef[]; arms: ArmDef[];
  sockets: Record<string, { bone: string; at: V3 }>; held: Record<string, HeldItem>; dims: Record<string, any>; opts: any;
}
export interface ArmP extends J { elbow?: number; aim?: number; aimTurn?: number; reach?: V3 | { hand: 'r' | 'l'; along?: number | 'support'; off?: V3 } }
export interface LegP { foot?: [number, number]; fwd?: number; knee?: number; out?: number }
/** one frame of an action, in semantic terms (see the sign convention) */
export interface BodyPose {
  root?: J & { dy?: number; dz?: number; pivotZ?: number; ground?: boolean };
  hip?: { dx?: number; dy?: number; dz?: number }; pelvis?: J; spine?: J; head?: J; neck?: J; tail?: J; jaw?: number;
  arm_r?: ArmP; arm_l?: ArmP; legs?: Record<string, LegP>; show?: string[];
}

// ================================================================================================ items (built in the ITEM frame:
// grip at the origin, tip along −z, the leading edge / head along +y, thin side along x). The hand's `aim` points the tip.
export interface ItemDef { build: (S: Style, u: number, o: any) => { parts: { g: G; mat: Mat | string; color?: string; tag?: string; name?: string }[]; tip: V3 };
  hold: ArmP; /** distance along the tip where the other hand grips (two-handed) */ support?: number; kind: 'blade' | 'pole' | 'bow' | 'shield' | 'light' | 'focus' | 'tool' }
const steelC = '#a8b4c4', woodC = '#7a4a2a', goldC = '#e0b040';
export const ITEMS: Record<string, ItemDef> = {
  sword: { kind: 'blade', hold: { fwd: 18, elbow: 40, aim: 55 }, build: (S, u, o) => { const BL = 8 * u * (o.length ?? 1); const st = M(S, o.color ?? steelC, { gloss: 1.4 }), h = M(S, woodC);
    return { tip: [0, 0, -1.1 * u - BL], parts: [
      { name: 'blade', g: g.u(g.box(0, 0, -1.1 * u - BL + 0.6 * u, 0.5 * u, 1.3 * u, BL - 0.6 * u, 0.12 * u), g.rod([0, 0, -1.1 * u - BL + 0.7 * u], [0, 0, -1.1 * u - BL], 0.55 * u, 0.1 * u)), mat: st },
      { name: 'guard', g: g.box(0, 0, -1.1 * u, 0.8 * u, 3.2 * u, 0.6 * u, 0.2 * u), mat: h }, { name: 'grip', g: g.rod([0, 0, 0.9 * u], [0, 0, -0.9 * u], 0.36 * u), mat: h } ] }; } },
  dagger: { kind: 'blade', hold: { fwd: 18, elbow: 40, aim: 55 }, build: (S, u, o) => ITEMS.sword.build(S, u, { ...o, length: 0.5 }) },
  axe: { kind: 'blade', hold: { fwd: 18, elbow: 40, aim: 60 }, build: (S, u, o) => { const L = 9 * u; return { tip: [0, 1.4 * u, -L], parts: [
    { name: 'handle', g: g.rod([0, 0, 1 * u], [0, 0, -L], 0.4 * u), mat: M(S, woodC) },
    { name: 'head', g: g.u(g.box(0, 1.2 * u, -L + 0.2 * u, 0.6 * u, 2.4 * u, 2.2 * u, 0.2 * u), g.ell([0, 2.4 * u, -L + 1.3 * u], 0.35 * u, 0.7 * u, 1.9 * u)), mat: M(S, o.color ?? steelC, { gloss: 1.3 }) } ] }; } },
  greataxe: { kind: 'blade', support: 4, hold: { fwd: 25, elbow: 70, aim: 150 }, build: (S, u, o) => { const L = 14 * u; return { tip: [0, 0, -L - 1.5 * u], parts: [
    { name: 'handle', g: g.rod([0, 0, 2.5 * u], [0, 0, -L - 1.5 * u], 0.45 * u), mat: M(S, woodC) },
    { name: 'head', g: g.u(g.ell([0, 2.2 * u, -L + 0.8 * u], 0.4 * u, 2.2 * u, 2.9 * u), g.ell([0, -1.8 * u, -L + 0.8 * u], 0.4 * u, 1.7 * u, 2.3 * u), g.box(0, 0, -L - 0.4 * u, 0.9 * u, 1.6 * u, 2.4 * u, 0.3 * u)), mat: M(S, o.color ?? '#8a94a4', { gloss: 1.2 }) } ] }; } },
  spear: { kind: 'pole', support: 4, hold: { fwd: 10, elbow: 50, aim: 170 }, build: (S, u, o) => { const L = 11 * u; return { tip: [0, 0, -L - 2.6 * u], parts: [
    { name: 'shaft', g: g.rod([0, 0, 5 * u], [0, 0, -L], 0.36 * u), mat: M(S, woodC) },
    { name: 'point', g: g.rod([0, 0, -L + 0.3 * u], [0, 0, -L - 2.6 * u], 0.75 * u, 0.08 * u), mat: M(S, o.color ?? steelC, { gloss: 1.4 }) } ] }; } },
  trident: { kind: 'pole', support: 4.5, hold: { fwd: 10, elbow: 50, aim: 170 }, build: (S, u, o) => { const L = 12 * u, m = M(S, o.color ?? '#c8a040', { gloss: 1.3 });
    const prong = (y: number, l: number) => g.u(g.rod([0, y, -L - 0.4 * u], [0, y, -L - l], 0.32 * u), g.rod([0, y, -L - l], [0, y * 0.9, -L - l - 1.2 * u], 0.38 * u, 0.05 * u));
    return { tip: [0, 0, -L - 4.2 * u], parts: [
      { name: 'shaft', g: g.rod([0, 0, 5 * u], [0, 0, -L], 0.4 * u), mat: M(S, o.shaft ?? '#4a3a3a') },
      { name: 'head', g: g.u(g.rod([0, -1.6 * u, -L - 0.4 * u], [0, 1.6 * u, -L - 0.4 * u], 0.42 * u), prong(-1.6 * u, 2.4 * u), prong(0, 3 * u), prong(1.6 * u, 2.4 * u)), mat: m } ] }; } },
  staff: { kind: 'pole', hold: { fwd: 10, elbow: 50, aim: 172 }, build: (S, u, o) => { const L = 11 * u; return { tip: [0, 0, -L - 1.6 * u], parts: [
    { name: 'shaft', g: g.tube([[0, 0, 4.5 * u], [0, 0.15 * u, -L * 0.5], [0, 0, -L]], 0.42 * u, 0.36 * u), mat: M(S, '#6a4a2e') },
    { name: 'claw', g: g.u(g.rod([0, 0, -L], [0, 0.8 * u, -L - 1.2 * u], 0.25 * u), g.rod([0, 0, -L], [0, -0.8 * u, -L - 1.2 * u], 0.25 * u)), mat: M(S, '#6a4a2e') },
    { name: 'gem', g: g.ball([0, 0, -L - 0.9 * u], 0.85 * u), mat: M(S, o.color ?? '#60d0ff', { emissive: true }, 3, 1) } ] }; } },
  torch: { kind: 'light', hold: { fwd: 22, elbow: 65, aim: 160 }, build: (S, u) => ({ tip: [0, 0, -4.5 * u], parts: [
    { name: 'stick', g: g.rod([0, 0, 1.2 * u], [0, 0, -3.2 * u], 0.4 * u, 0.5 * u), mat: M(S, woodC) },
    { name: 'flame', g: g.u(g.ball([0, 0, -3.8 * u], 0.8 * u), g.rod([0, 0, -3.8 * u], [0, 0, -5.4 * u], 0.6 * u, 0.1 * u)), mat: M(S, '#ffb030', { emissive: true }, 3, 1) } ] }) },
  lantern: { kind: 'light', hold: { fwd: 25, elbow: 55, aim: 0 }, build: (S, u) => ({ tip: [0, 0, -3.6 * u], parts: [
    { name: 'bail', g: g.rod([0, 0, 0.3 * u], [0, 0, -1 * u], 0.2 * u), mat: M(S, '#4a4450') },
    { name: 'body', g: g.box(0, 0, -3.6 * u, 1.8 * u, 1.8 * u, 2.6 * u, 0.3 * u), mat: M(S, '#4a4450') },
    { name: 'light', g: g.box(0, 0, -3.2 * u, 1.9 * u, 1.3 * u, 1.6 * u, 0.2 * u), mat: M(S, '#ffd060', { emissive: true }, 3, 1) } ] }) },
  pickaxe: { kind: 'tool', hold: { fwd: 18, elbow: 40, aim: 60 }, build: (S, u) => ({ tip: [0, 3 * u, -8 * u], parts: [
    { name: 'handle', g: g.rod([0, 0, 1 * u], [0, 0, -8.3 * u], 0.38 * u), mat: M(S, woodC) },
    { name: 'head', g: g.tube([[0, -3 * u, -7.2 * u], [0, -1.2 * u, -8.2 * u], [0, 1.2 * u, -8.2 * u], [0, 3 * u, -7.2 * u]], 0.55 * u, 0.15 * u), mat: M(S, '#8a94a4', { gloss: 1.2 }) } ] }) },
  hammer: { kind: 'tool', hold: { fwd: 18, elbow: 40, aim: 60 }, build: (S, u) => ({ tip: [0, 1.2 * u, -6.5 * u], parts: [
    { name: 'handle', g: g.rod([0, 0, 1 * u], [0, 0, -6.5 * u], 0.36 * u), mat: M(S, woodC) },
    { name: 'head', g: g.box(0, 0, -7.4 * u, 1.3 * u, 3.2 * u, 1.6 * u, 0.25 * u), mat: M(S, '#7a8494', { gloss: 1.1 }) } ] }) },
  bow: { kind: 'bow', hold: { fwd: 6, elbow: 25, aim: 90 }, build: (S, u, o) => { const s = 6.5 * u * (o.length ?? 1); const lim = (k: number) => g.tube([[0, 0, -0.5 * u], [0, k * s * 0.35, -0.3 * u], [0, k * s * 0.7, 0.4 * u], [0, k * s, 1.6 * u]], 0.42 * u, 0.22 * u);
    return { tip: [0, 0, -0.9 * u], parts: [{ name: 'limbs', g: g.u(lim(1), lim(-1)), mat: M(S, o.color ?? '#8a5a2e') },
      { name: 'string', g: g.rod([0, s, 1.6 * u], [0, -s, 1.6 * u], 0.16 * u), mat: M(S, '#e8e0c8'), color: '#d8d0b8' }] }; } },
  shield: { kind: 'shield', hold: { fwd: 12, elbow: 30, out: 6, aim: 180 }, build: (S, u, o) => { const R = 3.8 * u * (o.size ?? 1);
    return { tip: [0, 1 * u, -2 * u], parts: [
      { name: 'face', g: g.any(V.wheel(0, 0.9 * u, -2 * u, R, 0.7 * u, 'y', 0.25 * u), [[0, 0.9 * u, -2 * u + R, 0], [0, 0.9 * u, -2 * u - R, 0], [R, 0.9 * u, -2 * u, 0], [-R, 0.9 * u, -2 * u, 0]]), mat: M(S, o.color ?? '#3a5a9a') },
      { name: 'rim', g: g.any(O.cut(V.wheel(0, 0.85 * u, -2 * u, R + 0.35 * u, 0.9 * u, 'y', 0.2 * u), V.wheel(0, 0.85 * u, -2 * u, R - 0.4 * u, 2 * u, 'y', 0))), mat: M(S, steelC, { gloss: 1.2 }) },
      { name: 'boss', g: g.ball([0, 1.3 * u, -2 * u], 1 * u), mat: M(S, goldC, { gloss: 1.4 }) } ] }; } },
  // internal: the drawn arrow (shown only while nocked) and a spell orb
  arrow: { kind: 'tool', hold: {}, build: (S, u) => ({ tip: [0, 0, -9.5 * u], parts: [
    { name: 'shaft', g: g.rod([0, 0, 0.6 * u], [0, 0, -8.6 * u], 0.2 * u), mat: M(S, '#c8a878'), tag: 'arrow' },
    { name: 'head', g: g.rod([0, 0, -8.4 * u], [0, 0, -9.6 * u], 0.45 * u, 0.06 * u), mat: M(S, steelC), tag: 'arrow' } ] }) },
  orb: { kind: 'focus', hold: {}, build: (S, u, o) => ({ tip: [0, 0, -2.2 * u], parts: [
    { name: 'orb', g: g.ball([0, 0, -2.4 * u], 1.3 * u), mat: M(S, o.color ?? '#80e0ff', { emissive: true }, 3, 1), tag: 'fx' } ] }) },
};
export type ItemName = keyof typeof ITEMS;

// ================================================================================================ humanoid body
export type Skin = 'clothed' | 'bones' | 'armor' | 'zombie' | 'robot' | 'demon';
export interface AddOn { kind: 'horns' | 'wings' | 'tail' | 'spikes' | 'crown' | 'helmet' | 'cape' | 'ears' | 'hood' | 'wizard_hat' | 'quiver' | 'robe';
  style?: string; color?: string; size?: number; on?: string }
export interface RigHumanoidOpts {
  /** body height before size (24 adult, 17 kid/goblin) */ height?: number; /** overall multiplier: 2.5 = giant */ size?: number; headScale?: number;
  build?: 'slim' | 'normal' | 'stocky' | 'heavy' | 'brute'; /** arm length × (1.3 = long, ape-like) */ arms?: number; legs?: 'plantigrade' | 'digitigrade';
  skin?: Skin; flesh?: string; shirt?: string; pants?: string; shoes?: string; hair?: string; hairStyle?: 'short' | 'long' | 'bun' | 'bald';
  beard?: boolean | string; eyes?: string; metal?: string; accent?: string; /** px per unit (1.5) */ scale?: number;
  items?: { hand_r?: ItemName | { name: ItemName; color?: string; length?: number }; hand_l?: ItemName | { name: ItemName; color?: string; length?: number } };
  add?: AddOn[]; /** extra parts on any bone: { bone: 'head'|'spine'|'hand_r'|…, parts: Part3[] } (object space, rest pose) */ attach?: { bone: string; parts: Part3[] }[];
  /** 'zombie' = arms reach forward in idle/walk; 'hunch' = bent forward */ stance?: 'normal' | 'zombie' | 'hunch'; seed?: number;
}
const BUILD = { slim: 0.84, normal: 1, stocky: 1.17, heavy: 1.3, brute: 1.45 };
const SKIN_DEF: Record<Skin, any> = {
  clothed: {}, bones: { flesh: '#e6dcc0', eyes: '#ff4030' }, armor: { metal: '#a8b4c4', accent: '#c8342c' },
  zombie: { flesh: '#8aa070', shirt: '#5a6a5a', pants: '#4a4058', eyes: '#f0e060', hair: '#3a3a2a' },
  robot: { metal: '#8e9aac', accent: '#ffb030', eyes: '#60f0ff' }, demon: { flesh: '#a8342c', eyes: '#ffe040', pants: '#2e2430', metal: '#3a2e34' } };

function humanoidDims(o: RigHumanoidOpts) {
  const h0 = o.height ?? 24, sz = o.size ?? 1, H = h0 * sz, hs = o.headScale ?? (sz >= 1.6 ? 0.8 : 1), bw = BUILD[o.build ?? 'normal'], k = o.scale ?? 1.5, u = H / 24;
  const r = 0.185 * h0 * hs * sz, headC = H - r, top = H - 2 * r * 0.99, hipZ = top * (o.legs === 'digitigrade' ? 0.56 : 0.5), sh = 0.075 * H, ankleZ = sh * 0.6;
  const W = 0.29 * 24 * bw * Math.pow(h0 / 24, 0.75) * sz, Dp = W * 0.62, lr = 0.19 * W * (bw >= 1.3 ? 0.92 : 1), legX = 0.23 * W, ar = 0.16 * W * (o.build === 'brute' ? 1.12 : 1);
  const armX = W / 2 + ar * 0.55, shZ = top - ar * 1.1, armL = (shZ - hipZ) * 0.92 * (o.arms ?? 1), upper = armL / 2, fore = armL / 2;
  return { H, u, k, r, headC, top, hipZ, sh, ankleZ, W, Dp, lr, legX, ar, armX, shZ, armL, upper, fore, L: hipZ - ankleZ, neckZ: top - 0.2 * u, handZ: shZ - armL - ar * 0.3 };
}

export function humanoid(S: Style, o0: RigHumanoidOpts = {}): Char {
  const skin = o0.skin ?? 'clothed'; const o: RigHumanoidOpts = { ...SKIN_DEF[skin], ...o0 }; const d = humanoidDims(o); const { u, r, headC, hipZ, ankleZ, W, Dp, lr, legX, ar, armX, shZ, upper, fore, armL } = d;
  const digi = o.legs === 'digitigrade'; (d as any).fleshHex = o.flesh;
  const bones: Bone[] = [{ name: 'root', parent: null, at: [0, 0, 0] }, { name: 'pelvis', parent: 'root', at: [0, 0, hipZ] }, { name: 'spine', parent: 'pelvis', at: [0, 0, hipZ], end: [0, 0, d.top] },
    { name: 'head', parent: 'spine', at: [0, 0, d.neckZ], end: [0, 0, d.H] }, { name: 'tail', parent: 'pelvis', at: [0, Dp * 0.42, hipZ - lr * 0.6], end: [0, Dp * 2, hipZ - lr * 3] }];
  const legs: LegDef[] = [], arms: ArmDef[] = [];
  for (const [s, sx] of [['l', -1], ['r', 1]] as const) {
    const x = sx * legX;
    if (!digi) { const knee: V3 = [x, 0, hipZ - d.L / 2], ank: V3 = [x, 0, ankleZ];
      bones.push({ name: 'thigh_' + s, parent: 'pelvis', at: [x, 0, hipZ], end: knee }, { name: 'shin_' + s, parent: 'thigh_' + s, at: knee, end: ank }, { name: 'foot_' + s, parent: 'shin_' + s, at: ank });
      legs.push({ name: s, chain: ['thigh_' + s, 'shin_' + s], foot: 'foot_' + s, target: ank, pole: [0, -1, 0] });
    } else {
      const th = 24 * D2R, m = d.L * 0.36 / Math.cos(th); const ball: V3 = [x, -0.05 * d.H, ankleZ]; const off: V3 = [0, m * Math.sin(th), m * Math.cos(th)]; const hock = add(ball, off);
      const hip: V3 = [x, 0, hipZ]; const dd = len(sub(hock, hip)); const a = dd * 0.57; const kn = ik2(hip, hock, a, a, [0, -1, 0]).K;
      bones.push({ name: 'thigh_' + s, parent: 'pelvis', at: hip, end: kn }, { name: 'shin_' + s, parent: 'thigh_' + s, at: kn, end: hock }, { name: 'meta_' + s, parent: 'shin_' + s, at: hock, end: ball }, { name: 'foot_' + s, parent: 'meta_' + s, at: ball });
      legs.push({ name: s, chain: ['thigh_' + s, 'shin_' + s, 'meta_' + s], foot: 'foot_' + s, target: ball, pole: [0, -1, 0], digi: off });
    }
    const ax = sx * armX; bones.push({ name: 'upper_' + s, parent: 'spine', at: [ax, 0, shZ], end: [ax, 0, shZ - upper] }, { name: 'fore_' + s, parent: 'upper_' + s, at: [ax, 0, shZ - upper], end: [ax, 0, shZ - armL] },
      { name: 'hand_' + s, parent: 'fore_' + s, at: [ax, 0, shZ - armL], end: [ax, 0, shZ - armL - ar] });
    arms.push({ name: s, side: sx, upper: 'upper_' + s, fore: 'fore_' + s, hand: 'hand_' + s });
  }
  const parts: RigPart[] = []; const P = (bone: string, name: string, q: G, mat: Mat | string, x: Partial<RigPart> = {}) => { parts.push({ name, bone, vol: q.vol, hull: q.hull, mat, ...x }); };
  skinParts(S, skin, o, d, bones, P, digi);
  for (const a of o.add ?? []) addOn(S, a, d, P, 'humanoid');
  const c: Char = { kind: 'humanoid', scale: d.k, seed: o.seed ?? 1, edges: true, parts, bones, legs, arms, dims: d, opts: o, held: {},
    sockets: { hand_r: { bone: 'hand_r', at: [armX, 0, d.handZ] }, hand_l: { bone: 'hand_l', at: [-armX, 0, d.handZ] }, head: { bone: 'head', at: [0, 0, d.H] },
      back: { bone: 'spine', at: [0, Dp / 2, (hipZ + shZ) / 2] }, hip: { bone: 'pelvis', at: [W / 2, 0, hipZ - lr] }, chest: { bone: 'spine', at: [0, -Dp / 2, (hipZ + shZ) / 2 + ar] } } };
  for (const s of ['hand_r', 'hand_l'] as const) { const it = o.items?.[s]; if (!it) continue; const nm = typeof it === 'string' ? it : it.name; holdItem(S, c, s, nm, typeof it === 'string' ? {} : it); }
  if (c.held.hand_l?.def.kind === 'bow' && !c.held.hand_r) holdItem(S, c, 'hand_r', 'arrow', {}, true);
  if (!c.held.hand_l) holdItem(S, c, 'hand_l', 'orb', {}, true);
  for (const at of o.attach ?? []) for (const p of at.parts) parts.push({ ...p, bone: at.bone, hull: corners(p.vol) });
  c.key = o.attach ? undefined : JSON.stringify([RIG_VERSION, 'humanoid', o]);
  return c;
}
function holdItem(S: Style, c: Char, socket: 'hand_r' | 'hand_l', name: string, io: any, fx = false) {
  const def = ITEMS[name]; if (!def) throw new Error('rig: unknown item ' + name); const s = c.sockets[socket]; const b = def.build(S, c.dims.u, io);
  for (const q of b.parts) { const mv3 = (v: V3): V3 => add(v, s.at); c.parts.push({ name: socket + '_' + (q.name ?? name), bone: s.bone, vol: O.move(q.g.vol, ...s.at), hull: q.g.hull.map(h => [...mv3([h[0], h[1], h[2]]), h[3]] as any), mat: q.mat, color: q.color, tag: q.tag }); }
  if (!fx) c.held[socket] = { name, def, tip: add(b.tip, s.at), grip: s.at }; else c.held[socket + '_fx'] = { name, def, tip: add(b.tip, s.at), grip: s.at };
}

function skinParts(S: Style, skin: Skin, o: RigHumanoidOpts, d: ReturnType<typeof humanoidDims>, bones: Bone[], P: (b: string, n: string, q: G, m: Mat | string, x?: Partial<RigPart>) => void, digi: boolean) {
  const { u, r, headC, hipZ, ankleZ, W, Dp, lr, legX, ar, armX, shZ, top, k } = d; const B = (n: string) => bones.find(b => b.name === n)!;
  const flesh = M(S, o.flesh ?? '#f2c08e'), shirt = M(S, o.shirt ?? '#3a7ad0'), pants = M(S, o.pants ?? '#3a4a78'), shoes = M(S, o.shoes ?? '#3a3036', {}, 3, 1);
  const metal = M(S, o.metal ?? '#a8b4c4', { gloss: 1.2 }), accent = M(S, o.accent ?? '#c8342c'), eyeC = o.eyes ?? '#1a1420', dark = M(S, '#3a3036', {}, 3, 1);
  const bone = skin === 'bones'; const mats = {
    clothed: { torso: shirt, upper: shirt, fore: shirt, hand: flesh, thigh: pants, shin: pants, foot: shoes, pelvis: pants },
    zombie: { torso: shirt, upper: shirt, fore: flesh, hand: flesh, thigh: pants, shin: pants, foot: shoes, pelvis: pants },
    armor: { torso: metal, upper: metal, fore: metal, hand: metal, thigh: M(S, '#6a6a7a'), shin: metal, foot: metal, pelvis: M(S, '#5a5a6a') },
    robot: { torso: metal, upper: metal, fore: metal, hand: dark, thigh: metal, shin: metal, foot: dark, pelvis: dark },
    demon: { torso: flesh, upper: flesh, fore: flesh, hand: M(S, '#3a2024', {}, 3, 1), thigh: flesh, shin: flesh, foot: M(S, '#2a1e22', {}, 3, 1), pelvis: pants },
    bones: { torso: flesh, upper: flesh, fore: flesh, hand: flesh, thigh: flesh, shin: flesh, foot: flesh, pelvis: flesh } }[skin];
  const thin = bone ? 0.5 : 1;
  // legs
  for (const s of ['l', 'r']) { const t = B('thigh_' + s), sh = B('shin_' + s), f = B('foot_' + s); const x = t.at[0];
    if (skin === 'robot') { P(t.name, t.name, g.rod(t.at, t.end!, lr * 0.85), mats.thigh); P(sh.name, sh.name, g.u(g.box(x, 0, ankleZ + 0.4 * u, lr * 2.1, lr * 2.1, sh.at[2] - ankleZ - 0.4 * u, 0.3 * u), g.ball(sh.at, lr * 0.9)), mats.shin); }
    else { P(t.name, t.name, bone ? g.u(g.rod(t.at, t.end!, lr * 0.55), g.ball(t.end!, lr * 0.75)) : g.rod(t.at, t.end!, lr * (digi ? 1.15 : 1), lr * (digi ? 0.95 : 1)), mats.thigh); P(sh.name, sh.name, g.rod(sh.at, sh.end!, lr * 0.92 * (bone ? 0.5 : 1)), mats.shin); }
    if (skin === 'armor') P(sh.name, sh.name + '_greave', g.rod(add(sh.at, [0, -0.2 * u, -0.6 * u]), add(sh.end!, [0, -0.2 * u, 0.6 * u]), lr * 1.12), metal);
    if (digi) { const m = B('meta_' + s); P(m.name, m.name, g.rod(m.at, m.end!, lr * 0.62), mats.shin);
      P(f.name, f.name, g.u(g.box(x, f.at[1] - 0.6 * u, 0, lr * 1.9, lr * 2.4, ankleZ * 1.6, 0.25 * u)), mats.foot); }
    else P(f.name, f.name, bone ? g.box(x, -0.5 * u, 0, lr * 1.3, 0.14 * d.H, d.sh * 0.8, 0.2 * u) : g.box(x, -0.06 * d.H, 0, lr * 2.05, 0.165 * d.H, d.sh, Math.min(0.7, d.sh * 0.4)), mats.foot);
  }
  // arms
  for (const s of ['l', 'r']) { const up = B('upper_' + s), fo = B('fore_' + s), ha = B('hand_' + s); const sx = s === 'r' ? 1 : -1;
    if (skin === 'robot') { P(up.name, up.name, g.u(g.ball(up.at, ar * 1.25), g.box(up.at[0], 0, up.end![2], ar * 1.8, ar * 1.8, up.at[2] - up.end![2], 0.2 * u)), mats.upper); P(fo.name, fo.name, g.box(fo.at[0], 0, fo.end![2], ar * 1.7, ar * 1.7, fo.at[2] - fo.end![2], 0.2 * u), mats.fore); }
    else { P(up.name, up.name, bone ? g.u(g.rod(up.at, up.end!, ar * 0.5), g.ball(up.at, ar * 0.85)) : g.rod(up.at, up.end!, ar), mats.upper); P(fo.name, fo.name, g.rod(fo.at, fo.end!, ar * 0.92 * thin), mats.fore); }
    P(ha.name, ha.name, skin === 'robot' ? g.box(ha.at[0], 0, ha.at[2] - ar * 1.4, ar * 1.6, ar * 1.4, ar * 1.4, 0.25 * u) : g.ball(add(ha.at, [0, 0, -ar * 0.3]), ar * (bone ? 0.7 : 0.98)), mats.hand);
    if (skin === 'armor') P(up.name, up.name + '_pauldron', g.ell(add(up.at, [sx * ar * 0.2, 0, ar * 0.1]), ar * 1.55, ar * 1.5, ar * 1.2), metal);
    if (skin === 'demon') P(up.name, up.name + '_delt', g.ball(add(up.at, [sx * ar * 0.1, 0, -ar * 0.3]), ar * 1.3), flesh);
  }
  // torso + pelvis
  const tz = top - hipZ;
  if (bone) { const cz = hipZ + tz * 0.62, Wc = armX * 1.5; let cage = O.cut(V.ellipsoid(0, 0, cz, Wc * 0.5, Wc * 0.36, (top - cz) * 1.05), V.ellipsoid(0, 0, cz, Wc * 0.38, Wc * 0.25, (top - cz) * 0.95));
    for (let i = 0; i < 3; i++) cage = O.cut(cage, V.box(0, 0, cz - (top - cz) * 0.75 + i * 1.6 * u, Wc * 2, Wc * 2, 0.55 * u));
    P('spine', 'torso_cage', g.any(cage, g.ell([0, 0, cz], Wc * 0.5, Wc * 0.36, (top - cz) * 1.05).hull), flesh);
    P('spine', 'torso_spine', g.rod([0, Dp * 0.15, hipZ], [0, Dp * 0.15, top], ar * 0.55), flesh);
    P('spine', 'torso_collar', g.rod([-armX, 0, shZ + 0.4 * u], [armX, 0, shZ + 0.4 * u], ar * 0.4), flesh);
    P('pelvis', 'pelvis', g.cut(g.box(0, 0, hipZ - 0.9 * u, legX * 2 + lr * 1.6, Dp * 0.55, 1.9 * u, 0.6 * u), V.box(0, -Dp * 0.3, hipZ - 0.6 * u, legX * 1.2, Dp * 0.5, 2 * u)), flesh);
  } else if (skin === 'robot') {
    P('spine', 'torso', g.box(0, 0, hipZ + 0.6 * u, W * 1.05, Dp * 1.05, tz - 0.6 * u, 0.5 * u), metal);
    P('spine', 'torso_panel', g.box(0, -Dp * 0.5, hipZ + tz * 0.45, W * 0.45, 0.6 * u, tz * 0.3, 0.15 * u), M(S, o.accent ?? '#ffb030', { emissive: true }, 3, 1));
    P('pelvis', 'pelvis', g.box(0, 0, hipZ - lr * 1.3, W * 0.8, Dp * 0.8, lr * 1.6 + 0.6 * u, 0.3 * u), dark);
  } else if (skin === 'demon') {   // V-shaped brute: big chest, narrower waist, loincloth flaps (legs stay visible)
    P('spine', 'torso', g.u(g.ell([0, 0, hipZ + tz * 0.66], W * 0.64, Dp * 0.62, tz * 0.42), g.box(0, 0, hipZ - 0.2 * u, W * 0.62, Dp * 0.72, tz * 0.6, Dp * 0.3)), flesh);
    P('spine', 'torso_abs', g.box(0, -Dp * 0.34, hipZ + tz * 0.08, W * 0.36, Dp * 0.25, tz * 0.4, 0.4 * u), M(S, o.flesh ?? '#a8342c'), { tone: 1 });
    P('pelvis', 'pelvis', g.box(0, 0, hipZ - lr * 1.3, W * 0.62, Dp * 0.74, lr * 1.6, 0.4 * u), flesh);
    P('pelvis', 'pelvis_cloth', g.u(g.box(0, -Dp * 0.38, hipZ - lr * 2.6, W * 0.34, 0.5 * u, lr * 2.5, 0.2 * u), g.box(0, Dp * 0.38, hipZ - lr * 2.4, W * 0.4, 0.5 * u, lr * 2.3, 0.2 * u), g.box(0, 0, hipZ - 0.4 * u, W * 0.66, Dp * 0.8, 0.9 * u, 0.3 * u)), mats.pelvis);
  } else {
    P('spine', 'torso', g.box(0, 0, hipZ - 0.3 * u, W, Dp, tz + 0.3 * u, Math.min(W, Dp) * 0.3), mats.torso);
    if (o.build === 'heavy' || o.build === 'brute') P('spine', 'torso_belly', g.ell([0, -Dp * 0.3, hipZ + tz * 0.42], W * 0.44, Dp * 0.5, tz * 0.36), mats.torso);
    P('pelvis', 'pelvis', g.box(0, 0, hipZ - lr * 1.2, W * 0.9, Dp * 0.86, lr * 1.6, Math.min(W, Dp) * 0.25), mats.pelvis);
    if (skin === 'armor') { P('spine', 'torso_tabard', g.box(0, -Dp * 0.5, hipZ - lr * 1.6, W * 0.5, 0.5 * u, tz * 0.85, 0.15 * u), accent); P('pelvis', 'pelvis_belt', g.box(0, 0, hipZ - 0.2 * u, W * 1.04, Dp * 1.04, 1 * u, 0.3 * u), M(S, '#6a4a2a')); }
    if (skin === 'zombie') P('spine', 'torso_rip', g.box(W * 0.2, -Dp * 0.5, hipZ + tz * 0.3, W * 0.25, 0.4 * u, tz * 0.25, 0.1 * u), flesh);
  }
  // head
  const face = { role: 'face' as const };
  const eye = (sx: number, z: number, col: string, w: number, h: number, extra: Partial<RigPart> = {}) => { const ex = sx * r * 0.36, ey = -Math.sqrt(Math.max(0, r * r - ex * ex - (z - headC) ** 2));
    P('head', 'head_eye_' + (sx > 0 ? 'r' : 'l'), g.box(ex, ey + 0.08, z - h / 2, w, 0.4, h, 0.12), flesh, { color: col, role: 'eye', pins: [[ex, ey + 0.12, z]], ...extra }); };
  if (bone) { // skull: cranium + cheekbones + jaw; deep sockets with a glowing pupil (pins keep both visible in front and ¾ views)
    P('head', 'head', g.u(g.ell([0, r * 0.05, headC + r * 0.12], r * 0.95, r, r * 0.92), g.box(0, -r * 0.28, headC - r * 0.62, r * 1.25, r * 1.2, r * 0.55, 0.35 * u)), flesh, face);
    P('head', 'head_jaw', g.box(0, -r * 0.42, headC - r * 1.05, r * 0.9, r * 0.9, r * 0.42, 0.3 * u), flesh, face);
    P('head', 'head_teeth', g.box(0, -r * 0.88, headC - r * 0.72, r * 0.72, 0.4 * u, 0.3 * u, 0.1), M(S, '#2a2024', {}, 3, 1), { color: '#2a1418' });
    for (const sx of [-1, 1]) { const ex = sx * r * 0.36, ez = headC + r * 0.02; const ey = r * 0.05 - r * Math.sqrt(Math.max(0, 1 - (ex / (0.95 * r)) ** 2 - ((ez - headC - 0.12 * r) / (0.92 * r)) ** 2));
      P('head', 'head_socket' + sx, g.box(ex, ey + 0.1, ez - r * 0.24, r * 0.42, 0.7, r * 0.48, 0.25), flesh, { color: '#24141a', role: 'eye', pins: [[ex - sx * 0.4, ey - 0.25, ez + r * 0.12]] });
      P('head', 'head_glow' + sx, g.box(ex, ey - 0.32, ez - 0.4, 0.8, 0.4, 0.8, 0.1), flesh, { color: eyeC, pins: [[ex, ey - 0.4, ez]] }); }   // pinned but not role 'eye': the eye-contrast pass would darken red next to bone
    P('head', 'head_nose', g.box(0, -r * 0.98, headC - r * 0.42, r * 0.24, 0.5, r * 0.24, 0.1), flesh, { color: '#24141a' });
  } else if (skin === 'robot') {
    P('head', 'head', g.box(0, 0, headC - r * 0.9, r * 1.8, r * 1.7, r * 1.8, 0.4 * u), metal, face);
    P('head', 'head_visor', g.box(0, -r * 0.86, headC - r * 0.25, r * 1.5, 0.4 * u, r * 0.55, 0.15 * u), dark, { color: '#1a1a24' });
    for (const sx of [-1, 1]) P('head', 'head_eye' + sx, g.box(sx * r * 0.4, -r * 0.92, headC - r * 0.15, r * 0.34, 0.35 * u, r * 0.3, 0.1), flesh, { color: eyeC, role: 'eye', pins: [[sx * r * 0.4, -r * 0.95, headC - r * 0.02]] });
    P('head', 'head_antenna', g.u(g.rod([r * 0.5, 0, headC + r * 0.85], [r * 0.6, 0, headC + r * 1.5], 0.2 * u), g.ball([r * 0.6, 0, headC + r * 1.55], 0.45 * u)), M(S, o.accent ?? '#ffb030', { emissive: true }, 3, 1));
  } else {
    P('head', 'head', g.ball([0, 0, headC], r), flesh, face);
    if (r * k >= 5) P('head', 'head_nose', g.ball([0, -r * 0.96, headC - r * 0.42], r * 0.16), flesh, face);
    const glow = skin === 'demon' || skin === 'zombie'; const ez = headC - r * (0.2 - 0.25 * Math.max(0, Math.min(0.4, (o.headScale ?? 1) - 1)));   // big (chibi) heads: eyes a bit higher so the ¾ view keeps them
    for (const sx of [-1, 1]) eye(sx, ez, eyeC, Math.max(0.9 / k, r * (glow ? 0.22 : 0.17)), Math.max(1.5 / k, r * (glow ? 0.22 : 0.3)));
    if (skin === 'demon') { P('head', 'head_brow', g.box(0, -r * 0.82, headC + r * 0.02, r * 1.1, r * 0.4, r * 0.2, 0.2 * u), flesh, { role: 'face', tone: -1 });
      P('head', 'head_jaw', g.box(0, -r * 0.35, headC - r * 0.95, r * 1.1, r * 1.0, r * 0.5, 0.4 * u), flesh, face); }
    const hs = o.hairStyle ?? 'short';
    if (hs !== 'bald' && skin !== 'demon') { const mask = O.union(V.box(0, 0, headC + r * 0.42, r * 3, r * 3, r * 2), V.box(0, r * 0.95, headC - r * 0.75, r * 3, r * 1.8, r * 2.2), V.box(0, r * 1.1, headC - r * 0.3, r * 3, r * 2.2, r * 2.2));
      let hv: Vol = O.inter(V.ball(0, r * 0.06, headC + r * 0.04, r * 1.07), mask);
      if (hs === 'long') hv = O.union(hv, V.ellipsoid(0, r * 0.45, headC - r * 0.85, r * 0.95, r * 0.6, r * 1.0)); if (hs === 'bun') hv = O.union(hv, V.ball(0, r * 0.55, headC + r * 0.85, r * 0.42));
      P('head', 'head_hair', g.any(hv), M(S, o.hair ?? '#5a3a24')); }
    if (o.beard) P('head', 'head_beard', g.ell([0, -r * 0.6, headC - r * 0.78], r * 0.62, r * 0.45, r * 0.45), M(S, typeof o.beard === 'string' ? o.beard : o.hair ?? '#5a3a24'), face);
  }
}

// ------------------------------------------------------------------------------------------------ add-ons (attach anywhere)
function addOn(S: Style, a: AddOn, d: any, P: (b: string, n: string, q: G, m: Mat | string, x?: Partial<RigPart>) => void, kind: 'humanoid' | 'quadruped') {
  const sz = a.size ?? 1; const hc: V3 = d.headCenter ?? [0, 0, d.headC]; const r = d.r; const u = d.u;
  if (a.kind === 'horns') { const m = M(S, a.color ?? '#e8dcc0', {}, 4, 2); const L = r * 1.1 * sz;
    for (const sx of [-1, 1]) { const b: V3 = add(hc, [sx * r * 0.5, -r * 0.05, r * 0.72]); let pts: V3[];
      if (a.style === 'straight') pts = [b, add(b, [sx * 0.3 * L, 0.05 * L, 0.6 * L]), add(b, [sx * 0.42 * L, 0.12 * L, 1.15 * L])];
      else if (a.style === 'ram') { const c = add(hc, [sx * r * 0.98, r * 0.18, r * 0.05]), R0 = r * 0.62 * sz; pts = [];
        for (let i = 0; i <= 8; i++) { const t = 100 - i * 37, rr = R0 * (1 - i * 0.07); pts.push(add(c, [sx * i * 0.06 * r, Math.cos(t * D2R) * rr * -1 * -1, Math.sin(t * D2R) * rr])); } pts = pts.map(p => [p[0], p[1], p[2]]); pts.unshift(add(hc, [sx * r * 0.55, -r * 0.1, r * 0.6])); }
      else pts = [b, add(b, [sx * 0.32 * L, 0.0, 0.5 * L]), add(b, [sx * 0.5 * L, 0.3 * L, 0.95 * L]), add(b, [sx * 0.56 * L, 0.75 * L, 1.15 * L])];
      P('head', 'head_horn' + sx, g.tube(pts, r * 0.24 * sz, r * 0.05), m); } }
  if (a.kind === 'ears') { const m = M(S, a.color ?? d.fleshHex ?? '#7ab04a'); for (const sx of [-1, 1]) {
    if (a.style === 'floppy') P('head', 'head_ear' + sx, g.ell(add(hc, [sx * r * 0.95, r * 0.1, -r * 0.1]), r * 0.22, r * 0.4, r * 0.7), m);
    else P('head', 'head_ear' + sx, g.tube([add(hc, [sx * r * 0.85, 0, r * 0.05]), add(hc, [sx * r * 1.45 * sz, r * 0.25, r * 0.4])], r * 0.28, r * 0.05), m, { role: 'face' }); } }
  if (a.kind === 'crown') { const m = M(S, a.color ?? goldC, { gloss: 1.4 }); const z = hc[2] + r * 0.6;
    P('head', 'head_crown', g.u(g.any(O.cut(V.cyl(0, 0, z, r * 0.78, r * 0.38), V.cyl(0, 0, z - 1, r * 0.62, r * 2))), ...[0, 72, 144, 216, 288].map(t => g.rod([Math.sin(t * D2R) * r * 0.7, Math.cos(t * D2R) * r * 0.7, z + r * 0.3], [Math.sin(t * D2R) * r * 0.74, Math.cos(t * D2R) * r * 0.74, z + r * 0.8], r * 0.13, 0.05))), m); }
  if (a.kind === 'helmet') { const m = M(S, a.color ?? '#a8b4c4', { gloss: 1.3 });
    P('head', 'head_helmet', g.any(O.inter(V.ball(hc[0], hc[1] + r * 0.04, hc[2] + r * 0.05, r * 1.14), V.box(0, 0, hc[2] + r * 0.25, r * 3, r * 3, r * 2))), m);
    P('head', 'head_helmet_band', g.any(O.cut(V.cyl(0, 0.04 * r, hc[2] + r * 0.18, r * 1.17, r * 0.24), V.cyl(0, 0.04 * r, hc[2], r * 0.98, r))), m);
    P('head', 'head_helmet_nasal', g.box(0, -r * 1.1, hc[2] - r * 0.3, r * 0.16, r * 0.25, r * 0.6, 0.05), m, { readable: true });
    if (a.style === 'horned') addOn(S, { kind: 'horns', style: 'straight', color: '#e8dcc0', size: 0.8 }, d, P, kind); }
  if (a.kind === 'wizard_hat') { const m = M(S, a.color ?? '#4a3a9a'); const z = hc[2] + r * 0.45;
    P('head', 'head_hat', g.u(g.any(V.cyl(0, 0, z, r * 1.25, r * 0.12)), g.tube([[0, 0, z], [0, r * 0.15, z + r * 0.9], [0, r * 0.6, z + r * 1.7]], r * 0.85, r * 0.08)), m); }
  if (a.kind === 'hood') { const m = M(S, a.color ?? '#3e6a3a'); const sh = O.cut(V.ball(hc[0], hc[1] + r * 0.08, hc[2] + r * 0.05, r * 1.18), V.box(0, -r * 1.2, hc[2] - r * 1.4, r * 1.6, r * 1.5, r * 2.2));
    P('head', 'head_hood', g.any(O.union(sh, V.ellipsoid(0, r * 0.6, hc[2] - r * 0.85, r * 0.95, r * 0.5, r * 0.6))), m); }
  if (kind === 'quadruped') { if (a.kind === 'spikes') { const m = M(S, a.color ?? '#e8dcc0'); for (let i = 0; i < 5; i++) { const y = -d.len * 0.3 + i * d.len * 0.15; P('spine', 'spike' + i, g.rod([0, y, d.bodyZ + d.br * 0.8], [0, y + d.br * 0.3, d.bodyZ + d.br * 1.6], d.br * 0.22, 0.05), m); } } return; }
  const { W, Dp, shZ, hipZ, ar, lr, top } = d;
  if (a.kind === 'tail') { const m = M(S, a.color ?? d.fleshHex ?? '#a8342c'); const b: V3 = [0, Dp * 0.42, hipZ - lr * 0.6], T = d.H * 0.42 * sz;
    const pts: V3[] = [b, add(b, [0, T * 0.3, -T * 0.25]), add(b, [0, T * 0.62, -T * 0.42]), add(b, [0, T * 0.95, -T * 0.38]), add(b, [0, T * 1.15, -T * 0.18])];
    P('tail', 'tail', g.tube(pts, lr * 0.55, lr * 0.2), m);
    if ((a.style ?? 'devil') === 'devil') P('tail', 'tail_tip', g.ell(add(pts[4], [0, T * 0.06, T * 0.06]), lr * 0.22, lr * 0.75, lr * 0.75), M(S, '#2a1e22', {}, 3, 1)); }
  if (a.kind === 'spikes') { const m = M(S, a.color ?? '#e8dcc0', {}, 4, 2); const on = a.on ?? 'shoulders';
    if (on === 'shoulders') for (const sx of [-1, 1]) for (const [dy, dz] of [[-0.4, 0], [0.3, 0.1]]) { const b: V3 = [sx * d.armX, dy * ar, shZ + ar * 0.9]; P('upper_' + (sx > 0 ? 'r' : 'l'), 'spike', g.rod(b, add(b, [sx * ar * 0.6, dy * ar * 0.4, ar * 1.8 * sz]), ar * 0.42, 0.05), m); }
    if (on === 'back') for (let i = 0; i < 4; i++) { const z = hipZ + (top - hipZ) * (0.2 + i * 0.24); P('spine', 'spike_back' + i, g.rod([0, Dp * 0.45, z], [0, Dp * 0.45 + ar * 2 * sz, z + ar * 0.8], ar * 0.45, 0.05), m); }
    if (on === 'arms') for (const s of ['l', 'r']) { const sx = s === 'r' ? 1 : -1; const b: V3 = [sx * (d.armX + ar * 0.7), 0.2 * ar, shZ - d.upper - d.fore * 0.5]; P('fore_' + s, 'spike', g.rod(b, add(b, [sx * ar * 1.5 * sz, ar * 0.6, ar * 0.4]), ar * 0.35, 0.05), m); } }
  if (a.kind === 'cape') { const m = M(S, a.color ?? '#8a2a3a'); P('spine', 'cape', g.plate([0, Dp * 0.55, shZ + ar * 0.6], [1, 0, 0], [0, 0.2, -1], [[-W * 0.55, 0], [W * 0.55, 0], [W * 0.75, (shZ - hipZ) * 1.9], [-W * 0.75, (shZ - hipZ) * 1.9]], 0.6 * u), m); }
  if (a.kind === 'quiver') P('spine', 'quiver', g.u(g.rod([W * 0.25, Dp * 0.62, hipZ + 0.5 * u], [-W * 0.2, Dp * 0.7, shZ + ar * 1.6], ar * 0.75), g.rod([-W * 0.2, Dp * 0.7, shZ + ar * 1.6], [-W * 0.28, Dp * 0.72, shZ + ar * 2.6], ar * 0.45)), M(S, a.color ?? '#7a4a2a'));
  if (a.kind === 'robe') P('pelvis', 'robe', g.any(V.cone(0, 0, d.ankleZ + 0.6 * u, W * 0.8, W * 0.55, hipZ - d.ankleZ)), M(S, a.color ?? '#5a3a9a'));
  if (a.kind === 'wings') { const m = M(S, a.color ?? '#5a2030', {}, 4, 2), sp = M(S, '#2a1e22', {}, 3, 1); const span = d.H * 0.55 * sz;
    for (const sx of [-1, 1]) { const o: V3 = [sx * W * 0.22, Dp * 0.5, shZ - ar * 0.4]; const U: V3 = [sx, 0.55, 0], Wv: V3 = [0, 0.15, 1];
      const pts: [number, number][] = [[0, 0], [span * 0.55, span * 0.5], [span, span * 0.25], [span * 0.78, -span * 0.05], [span * 0.56, span * 0.08], [span * 0.38, -span * 0.16], [span * 0.18, -span * 0.05]].map(([a2, b2]) => [a2 * (sx > 0 ? 1 : 1), b2]);
      const q = g.plate(o, U, Wv, pts, 0.5 * u); P('spine', 'wing' + sx, q, m);
      const un = nrm(U), wn = nrm(Wv); const at2 = (a2: number, b2: number): V3 => add(o, add(scl(un, a2), scl(wn, b2)));
      P('spine', 'wing_bone' + sx, g.tube([at2(0, 0), at2(span * 0.55, span * 0.5), at2(span, span * 0.25)], ar * 0.5, ar * 0.2), sp); } }
}

// ================================================================================================ quadruped body
export interface RigQuadOpts { kind?: 'wolf' | 'dog' | 'horse' | 'cat' | 'rat' | 'cow' | 'pig' | 'sheep'; size?: number; color?: string; belly?: string; eyes?: string; ears?: 'pointy' | 'floppy' | 'cat' | 'round'; tail?: 'bushy' | 'thin' | 'hair' | 'cat'; /** cat: tabby stripes colour */ stripes?: string | false;
  legLength?: number; scale?: number; add?: AddOn[]; seed?: number; /** extra parts riding a bone ('head' | 'spine' | 'neck'), object space, rest pose (sockets.head / sockets.back give the anchor points) */ attach?: { bone: string; parts: Part3[] }[] }
const QDIM = { wolf: { len: 15, leg: 8.5, br: 3.3, neck: 4.2, head: 3.1, snout: 3.0, tail: 7.5, ears: 'pointy', tailS: 'bushy', color: '#8a8a94', belly: '#c8c4bc', eyes: '#f0c040' },
  dog: { len: 12.5, leg: 6.8, br: 2.9, neck: 3.4, head: 3.0, snout: 2.2, tail: 5, ears: 'floppy', tailS: 'thin', color: '#b07840', belly: '#e8c89a', eyes: '#2a1a14' },
  horse: { len: 22, leg: 15, br: 4.2, neck: 8, head: 2.6, snout: 4.4, tail: 9, ears: 'pointy', tailS: 'hair', color: '#7a4a2a', belly: '#7a4a2a', eyes: '#1a1420' },
  // cat (31.10): short body, round big head, almost no snout, wide triangular ears, long tail held up in a hook — reads «кот», not fox/dog
  cat: { len: 9.5, leg: 5.6, br: 2.2, neck: 1.8, head: 2.5, snout: 0.55, tail: 9, ears: 'cat', tailS: 'cat', color: '#d88a3a', belly: '#f2e2c4', eyes: '#b8e040' },
  // rat: low long body, pointed snout, round ears, long bare tail
  // farm animals (27.11, Voice Farm): cow — long heavy body, black patches, short horns; pig — round low body, pink snout disc; sheep — wool lumps
  cow: { len: 17, leg: 7.6, br: 4.5, neck: 2.8, head: 3.0, snout: 2.3, tail: 7, ears: 'floppy', tailS: 'hair', color: '#f2eee4', belly: '#f2eee4', eyes: '#1a1420' },
  pig: { len: 11.5, leg: 3.8, br: 3.9, neck: 1.2, head: 3.0, snout: 1.1, tail: 3, ears: 'round', tailS: 'thin', color: '#f0a2aa', belly: '#f8c4c8', eyes: '#1a1420' },
  sheep: { len: 12, leg: 5.2, br: 4.4, neck: 2.0, head: 2.4, snout: 1.9, tail: 2.5, ears: 'floppy', tailS: 'thin', color: '#f2eee6', belly: '#e6e0d4', eyes: '#1a1420' },
  rat: { len: 6.5, leg: 2.4, br: 1.6, neck: 1.0, head: 1.45, snout: 1.7, tail: 8, ears: 'round', tailS: 'thin', color: '#6e6660', belly: '#a8a098', eyes: '#1a1420' } } as const;
export function quadruped(S: Style, o: RigQuadOpts = {}): Char {
  const Q = QDIM[o.kind ?? 'wolf']; const s = o.size ?? 1; const k = o.scale ?? 1.5;
  const len = Q.len * s, leg = Q.leg * s * (o.legLength ?? 1), br = Q.br * s, ankleZ = 0.6 * s, bodyZ = leg + br * 0.35, lr = br * 0.3, u = s * 0.7;
  const tabby = o.kind === 'cat' && o.stripes !== false ? ((x: number, y: number) => (((Math.floor((x * 0.9 + Math.sin(y * 0.45) * 1.6) / 2.4) % 3) + 3) % 3 === 0 ? -1 : 0)) : undefined;
  const spots = o.kind === 'cow' ? ((x: number, y: number) => { const v = Math.sin(x * 0.31 + Math.sin(y * 0.23) * 2.2) + Math.sin(y * 0.27 + Math.cos(x * 0.19) * 1.7); return v > 1.05 ? '#2a2428' : 0; }) : undefined;
  const wool = o.kind === 'sheep' ? ((x: number, y: number) => { const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5; const c = h - Math.floor(h); return (Math.floor(x / 2) + Math.floor(y / 2)) % 3 === 0 ? -1 : c > 0.8 ? 1 : 0; }) : undefined;
  const fur = M(S, o.color ?? Q.color, tabby ? { tex: tabby as any } : spots ? { tex: spots as any } : wool ? { tex: wool as any } : {}), belly = M(S, o.belly ?? Q.belly), dark = M(S, '#2a2024', {}, 3, 1);
  const bones: Bone[] = [{ name: 'root', parent: null, at: [0, 0, 0] }, { name: 'pelvis', parent: 'root', at: [0, 0, bodyZ] }, { name: 'spine', parent: 'pelvis', at: [0, 0, bodyZ], end: [0, -len / 2, bodyZ] }];
  const nb: V3 = [0, -len * 0.42, bodyZ + br * 0.35], ne: V3 = add(nb, [0, -Q.neck * s * 0.5, Q.neck * s * 0.85]); const hr = Q.head * s; const hc: V3 = add(ne, [0, -hr * 0.35, hr * 0.15]);
  bones.push({ name: 'neck', parent: 'spine', at: nb, end: ne }, { name: 'head', parent: 'neck', at: ne, end: add(ne, [0, -hr * 2, 0]) });
  const hinge: V3 = add(hc, [0, -hr * 0.25, -hr * 0.45]); const sn = Q.snout * s; const snTip: V3 = add(hc, [0, -hr * 0.55 - sn, -hr * 0.35]);
  bones.push({ name: 'jaw', parent: 'head', at: hinge, end: add(hinge, [0, -sn, 0]) });
  const tb: V3 = [0, len * 0.48, bodyZ + br * 0.4]; const T = Q.tail * s; bones.push({ name: 'tail', parent: 'pelvis', at: tb, end: add(tb, [0, T, -T * 0.3]) });
  const legs: LegDef[] = []; const parts: RigPart[] = []; const P = (bone: string, name: string, q: G, mat: Mat | string, x: Partial<RigPart> = {}) => { parts.push({ name, bone, vol: q.vol, hull: q.hull, mat, ...x }); };
  for (const [fb, y0] of [['f', -len * 0.32], ['h', len * 0.3]] as const) for (const [sd, sx] of [['l', -1], ['r', 1]] as const) {
    const x = sx * br * 0.55, nm = fb + sd; const hip: V3 = [x, y0, leg]; const paw: V3 = [x, y0 + (fb === 'f' ? -0.3 * s : 0.2 * s), ankleZ];
    if (fb === 'f') { const a = (leg - ankleZ) * 0.54; const kn = ik2(hip, paw, a, a, [0, 1, 0]).K;
      bones.push({ name: 'upper_' + nm, parent: 'pelvis', at: hip, end: kn }, { name: 'lower_' + nm, parent: 'upper_' + nm, at: kn, end: paw }, { name: 'paw_' + nm, parent: 'lower_' + nm, at: paw });
      legs.push({ name: nm, chain: ['upper_' + nm, 'lower_' + nm], foot: 'paw_' + nm, target: paw, pole: [0, 1, 0] });
      P('upper_' + nm, 'upper_' + nm, g.rod(hip, kn, lr * 1.25, lr), fur); P('lower_' + nm, 'lower_' + nm, g.rod(kn, paw, lr * 0.85, lr * 0.7), fur);
    } else { const th = 28 * D2R, m = leg * 0.33 / Math.cos(th); const off: V3 = [0, m * Math.sin(th), m * Math.cos(th)]; const hock = add(paw, off); const dd = len3(sub(hock, hip)); const a = dd * 0.58; const kn = ik2(hip, hock, a, a, [0, -1, 0]).K;
      bones.push({ name: 'upper_' + nm, parent: 'pelvis', at: hip, end: kn }, { name: 'lower_' + nm, parent: 'upper_' + nm, at: kn, end: hock }, { name: 'meta_' + nm, parent: 'lower_' + nm, at: hock, end: paw }, { name: 'paw_' + nm, parent: 'meta_' + nm, at: paw });
      legs.push({ name: nm, chain: ['upper_' + nm, 'lower_' + nm, 'meta_' + nm], foot: 'paw_' + nm, target: paw, pole: [0, -1, 0], digi: off });
      P('upper_' + nm, 'upper_' + nm, g.u(g.rod(hip, kn, lr * 1.5, lr * 1.05)), fur); P('lower_' + nm, 'lower_' + nm, g.rod(kn, hock, lr * 0.9, lr * 0.7), fur); P('meta_' + nm, 'meta_' + nm, g.rod(hock, paw, lr * 0.65), fur); }
    P('paw_' + nm, 'paw_' + nm, g.box(x, paw[1] - 0.35 * s, 0, lr * 2.3, lr * 2.8, ankleZ * 1.7, 0.3 * s), o.kind === 'horse' || o.kind === 'cow' || o.kind === 'sheep' ? dark : o.kind === 'pig' ? belly : fur);
  }
  // body
  P('spine', 'body', g.u(g.ell([0, 0, bodyZ], br * 0.92, len * 0.5, br * 0.92), g.ell([0, -len * 0.27, bodyZ + br * 0.05], br * 1.1, br * 1.05, br * 1.08), g.ball([0, len * 0.28, bodyZ], br * 0.95)), fur);
  P('spine', 'body_belly', g.ell([0, -len * 0.08, bodyZ - br * 0.3], br * 0.7, len * 0.36, br * 0.68), belly);
  P('neck', 'neck', g.rod(add(nb, [0, len * 0.05, -br * 0.3]), ne, br * 0.62, hr * 0.75), fur);
  P('head', 'head', g.u(g.ball(hc, hr), g.rod(add(hc, [0, -hr * 0.4, -hr * 0.1]), snTip, hr * 0.62, hr * 0.38)), fur, { role: 'face' });
  if (o.kind === 'cat') { P('head', 'head_cheeks', g.ell(add(hc, [0, -hr * 0.2, -hr * 0.28]), hr * 1.12, hr * 0.7, hr * 0.62), fur, { role: 'face' });
    P('head', 'head_muzzle', g.u(g.ball(add(snTip, [hr * 0.22, hr * 0.1, -hr * 0.05]), hr * 0.3), g.ball(add(snTip, [-hr * 0.22, hr * 0.1, -hr * 0.05]), hr * 0.3)), belly, { role: 'face' });
    P('head', 'head_nose', g.ball(add(snTip, [0, -hr * 0.05, hr * 0.14]), hr * 0.16), dark, { color: '#d87080' }); }
  else if (o.kind === 'pig') P('head', 'head_nose', g.ell(add(snTip, [0, -hr * 0.1, hr * 0.1]), hr * 0.5, hr * 0.22, hr * 0.4), M(S, '#e88a96', {}, 4, 2), { role: 'face' });
  else if (o.kind === 'cow') { P('head', 'head_nose', g.ell(add(snTip, [0, -hr * 0.05, hr * 0.05]), hr * 0.62, hr * 0.42, hr * 0.48), M(S, '#e8a8a8', {}, 4, 2), { role: 'face' });
    for (const sx of [-1, 1]) P('head', 'head_horn' + sx, g.tube([add(hc, [sx * hr * 0.55, hr * 0.1, hr * 0.7]), add(hc, [sx * hr * 1.05, hr * 0.0, hr * 1.15])], hr * 0.2, hr * 0.08), M(S, '#e8dcc0', {}, 4, 2)); }
  else if (o.kind === 'sheep') P('head', 'head_nose', g.ball(add(snTip, [0, -hr * 0.1, hr * 0.1]), hr * 0.28), dark, { color: '#2a2024' });
  else P('head', 'head_nose', g.ball(add(snTip, [0, -hr * 0.12, hr * 0.12]), hr * 0.3), dark, { color: '#1a1418' });
  P('jaw', 'jaw', g.rod(add(hinge, [0, -hr * 0.2, 0]), add(snTip, [0, hr * 0.1, -hr * 0.32]), hr * 0.42, hr * 0.26), belly, { role: 'face' });
  for (const sx of [-1, 1]) { const ex = sx * hr * 0.48, ez = hc[2] + hr * 0.28, ey = hc[1] - Math.sqrt(Math.max(0, hr * hr - ex * ex - (ez - hc[2]) ** 2));
    P('head', 'head_eye' + sx, g.box(ex, ey + 0.1, ez - hr * 0.16, hr * 0.3, 0.4, hr * 0.3, 0.1), fur, { color: o.eyes ?? Q.eyes, role: 'eye', pins: [[ex, ey, ez]] }); }
  const ears = o.ears ?? Q.ears; for (const sx of [-1, 1]) {
    if (ears === 'cat') { P('head', 'head_ear' + sx, g.tube([add(hc, [sx * hr * 0.55, hr * 0.05, hr * 0.55]), add(hc, [sx * hr * 0.72, hr * 0.12, hr * 1.45])], hr * 0.5, hr * 0.08), fur);
      P('head', 'head_earin' + sx, g.tube([add(hc, [sx * hr * 0.55, hr * 0.0 - hr * 0.12, hr * 0.62]), add(hc, [sx * hr * 0.7, hr * 0.06 - hr * 0.12, hr * 1.2])], hr * 0.26, hr * 0.05), M(S, '#e8a0a0', {}, 3, 1), { cast: false }); continue; }
    if (ears === 'round') { P('head', 'head_ear' + sx, g.ell(add(hc, [sx * hr * 0.62, hr * 0.2, hr * 0.75]), hr * 0.42, hr * 0.16, hr * 0.42), M(S, '#d8a0a0', {}, 3, 1)); continue; }
    if (ears === 'floppy') P('head', 'head_ear' + sx, g.ell(add(hc, [sx * hr * 0.92, hr * 0.15, -hr * 0.05]), hr * 0.2, hr * 0.42, hr * 0.75), M(S, o.color ?? Q.color), { tone: -1 });
    else P('head', 'head_ear' + sx, g.tube([add(hc, [sx * hr * 0.5, hr * 0.1, hr * 0.6]), add(hc, [sx * hr * 0.62, hr * 0.3, hr * 1.55])], hr * 0.4, hr * 0.06), fur); }
  const ts = o.tail ?? Q.tailS; const tp: V3[] = [tb, add(tb, [0, T * 0.45, -T * 0.05]), add(tb, [0, T * 0.85, -T * 0.35])];
  if (ts === 'cat') { P('tail', 'tail', g.tube([tb, add(tb, [T * 0.08, T * 0.36, T * 0.06]), add(tb, [T * 0.3, T * 0.55, T * 0.3]), add(tb, [T * 0.42, T * 0.5, T * 0.52])], br * 0.3, br * 0.22), fur); }
  else P('tail', 'tail', ts === 'bushy' ? g.u(g.tube(tp, br * 0.32, br * 0.3), g.ell(add(tb, [0, T * 0.62, -T * 0.2]), br * 0.42, T * 0.36, br * 0.45)) : ts === 'hair' ? g.tube([tb, add(tb, [0, T * 0.3, -T * 0.3]), add(tb, [0, T * 0.45, -T * 0.85])], br * 0.32, br * 0.2) : g.tube(tp, br * 0.2, br * 0.08), ts === 'hair' ? dark : fur);
  const d = { u, k, len, leg, br, bodyZ, ankleZ, lr, H: bodyZ + br, headC: hc[2], headCenter: hc, r: hr, L: leg - ankleZ, Dp: br * 1.6, s };
  for (const a of o.add ?? []) addOn(S, a, d, P, 'quadruped');
  for (const at of o.attach ?? []) for (const p of at.parts) parts.push({ ...p, bone: at.bone === 'back' ? 'spine' : at.bone, hull: corners(p.vol) } as any);
  return { kind: 'quadruped', scale: k, seed: o.seed ?? 1, edges: true, parts, bones, legs, arms: [], dims: d, opts: o, held: {}, key: o.attach?.length ? undefined : JSON.stringify([RIG_VERSION, 'quad', o]),
    sockets: { head: { bone: 'head', at: add(hc, [0, 0, hr]) }, back: { bone: 'spine', at: [0, 0, bodyZ + br] }, mouth: { bone: 'jaw', at: snTip } } };
}
const len3 = len;

// ================================================================================================ IK + FK solver
function ik2(Sp: V3, T: V3, a: number, b: number, pole: V3): { K: V3; T: V3 } {
  const v = sub(T, Sp); let dd = len(v); const uu = dd > 1e-6 ? scl(v, 1 / dd) : [0, 0, -1] as V3; dd = Math.max(Math.abs(a - b) + 1e-3, Math.min(dd, (a + b) * 0.9995));
  const ca = (a * a + dd * dd - b * b) / (2 * a * dd); const h = a * Math.sqrt(Math.max(0, 1 - ca * ca)); let pp = sub(pole, scl(uu, dot(pole, uu))); if (len(pp) < 1e-4) pp = [0, -1, 0]; pp = nrm(pp);
  return { K: add(add(Sp, scl(uu, a * ca)), scl(pp, h)), T: add(Sp, scl(uu, dd)) };
}
interface WT { R: M3; p: V3 }
const restDir = (b: Bone): V3 => nrm(b.end ? sub(b.end, b.at) : [0, 0, -1]);
/** solve one frame: bone → world transform (R about the bone's rest joint, p = its new position). Also returns the attack tip. */
export function solve(c: Char, P: BodyPose): Map<string, WT> {
  const W = new Map<string, WT>(); const B = new Map(c.bones.map(b => [b.name, b]));
  const rp = P.root ?? {}; const rootR = bendM([0, 0, 1], rp, 0); const piv: V3 = [0, 0, rp.pivotZ ?? 0];
  W.set('root', { R: rootR, p: add(sub(piv, mv(rootR, piv)), [0, rp.dy ?? 0, rp.dz ?? 0]) });
  const toW = (v: V3): V3 => add(W.get('root')!.p, mv(rootR, v)); const xref = mv(rootR, [1, 0, 0]);
  const legOf = new Map<string, LegDef>(); for (const l of c.legs) legOf.set(l.chain[0], l);
  const armOf = new Map<string, { a: ArmDef; p: ArmP }>(); for (const a of c.arms) { const p = (P as any)['arm_' + a.name] as ArmP | undefined; if (p) armOf.set(a.upper, { a, p }); }
  const deferred: { a: ArmDef; p: ArmP }[] = [];
  const childOf = (b: Bone, R: M3, off: V3 = [0, 0, 0]): WT => { const par = W.get(b.parent!)!; const pb = B.get(b.parent!)!; return { R, p: add(par.p, mv(par.R, add(sub(b.at, pb.at), off))) }; };
  const local = (b: Bone): { j?: J; off?: V3 } => { const n = b.name;
    if (n === 'pelvis') return { j: P.pelvis, off: [P.hip?.dx ?? 0, P.hip?.dy ?? 0, P.hip?.dz ?? 0] }; if (n === 'spine') return { j: P.spine }; if (n === 'head') return { j: P.head }; if (n === 'neck') return { j: P.neck };
    if (n === 'tail') return { j: P.tail }; if (n === 'jaw') return { j: { up: -(P.jaw ?? 0) } }; return {}; };
  const setChainDirs = (chain: string[], pts: V3[]) => { for (let i = 0; i < chain.length; i++) { const b = B.get(chain[i])!; const dir = sub(pts[i + 1], pts[i]);
    const R = mul(frameDown(dir, xref), tr(frameDown(restDir(b), [1, 0, 0]))); W.set(b.name, { R, p: pts[i] }); } };
  const handFor = (a: ArmDef, p: ArmP) => { const hb = B.get(a.hand)!; const fw = W.get(a.fore)!; let R = mul(fw.R, I3);
    const hp = add(fw.p, mv(fw.R, sub(hb.at, B.get(a.fore)!.at)));
    if (p.aim != null) { let aim = p.aim; const it = c.held[a.hand]; const parts = it && !rp.ground ? c.parts.filter(q => q.bone === a.hand && !q.tag && q.name !== a.hand) : [];
      for (let k = 0; k < 12; k++) { R = frameDown(mv(rootR, aimDir(aim, p.aimTurn ?? 0)), xref); if (!parts.length) break;
        // items never dig into the ground: lift the aim (toward forward/up) until the lowest hull point clears z = 0.3
        let mz = Infinity; for (const q of parts) for (const h of q.hull) mz = Math.min(mz, hp[2] + mv(R, sub([h[0], h[1], h[2]], hb.at))[2] - h[3]);
        if (mz >= 0.3 || aim >= 175 || aim <= -175) break; aim += aim < 180 ? 8 : -8; } }
    W.set(a.hand, { R, p: hp }); };
  const armIK = (a: ArmDef, p: ArmP) => { const ub = B.get(a.upper)!, fb = B.get(a.fore)!; const sh = childOf(ub, I3).p; let T: V3;
    const rc = p.reach!; if (Array.isArray(rc)) T = toW(rc as V3); else { const h = W.get('hand_' + rc.hand)!, it = c.held['hand_' + rc.hand]; const gp = add(h.p, mv(h.R, sub(it?.grip ?? B.get('hand_' + rc.hand)!.at, B.get('hand_' + rc.hand)!.at)));
      if (rc.along != null && it) { const td = nrm(mv(h.R, sub(it.tip, it.grip))); const want = rc.along === 'support' ? (it.def.support ?? 3) * c.dims.u : rc.along; const reach = (ub.at[2] - fb.end![2]) * 0.97;
        let best = want; for (let s2 = want; s2 >= -want; s2 -= 0.5 * c.dims.u) { if (len(sub(add(gp, scl(td, s2)), sh)) <= reach) { best = s2; break; } } T = add(gp, scl(td, best)); } else T = gp;
      if (rc.off) T = add(T, mv(rootR, rc.off)); }
    const aL = len(sub(ub.end!, ub.at)), bL = len(sub(fb.end!, fb.at)); const pole = mv(rootR, [a.side * 0.35, 0.5, -1]); const s = ik2(sh, T, aL, bL, pole);
    setChainDirs([a.upper, a.fore], [sh, s.K, s.T]); handFor(a, p); };
  for (const b of c.bones) { if (W.has(b.name)) continue;
    const lg = legOf.get(b.name); const lp = lg ? P.legs?.[lg.name] : undefined;
    if (lg && lp?.foot) { const hip = childOf(b, I3).p; const T = toW(add(lg.target, [0, lp.foot[0], lp.foot[1]])); const pole = mv(rootR, lg.pole);
      const ch = lg.chain; const a = len(sub(B.get(ch[0])!.end!, B.get(ch[0])!.at)), bb = len(sub(B.get(ch[1])!.end!, B.get(ch[1])!.at));
      if (lg.digi) { const hock = add(T, mv(rootR, lg.digi)); const s = ik2(hip, hock, a, bb, pole); setChainDirs(ch, [hip, s.K, s.T, add(s.T, sub(T, hock))]); }
      else { const s = ik2(hip, T, a, bb, pole); setChainDirs(ch, [hip, s.K, s.T]); }
      const last = W.get(ch[ch.length - 1])!, lb = B.get(ch[ch.length - 1])!; W.set(lg.foot, { R: rootR, p: add(last.p, mv(last.R, sub(B.get(lg.foot)!.at, lb.at))) }); continue; }
    if (lg && lp) { const side = Math.sign(b.at[0]) || 1; const ch = lg.chain; W.set(ch[0], childOf(b, mul(W.get(b.parent!)!.R, bendM(restDir(b), { fwd: lp.fwd, out: lp.out }, side))));
      for (let i = 1; i < ch.length; i++) { const bi = B.get(ch[i])!; W.set(ch[i], childOf(bi, mul(W.get(bi.parent!)!.R, bendM(restDir(bi), { fwd: i === 1 ? -(lp.knee ?? 0) : (lp.knee ?? 0) * 0.5 }, side)))); }
      continue; }
    const am = armOf.get(b.name);
    if (am) { if (am.p.reach) { deferred.push(am); W.set(b.name, childOf(b, W.get(b.parent!)!.R)); continue; }
      const { a, p } = am; W.set(a.upper, childOf(b, mul(W.get(b.parent!)!.R, bendM([0, 0, -1], p, a.side))));
      const fb = B.get(a.fore)!; W.set(a.fore, childOf(fb, mul(W.get(a.upper)!.R, bendM([0, 0, -1], { fwd: p.elbow ?? 0 }, a.side)))); handFor(a, p); continue; }
    if (!b.parent) continue; const l = local(b); W.set(b.name, childOf(b, mul(W.get(b.parent)!.R, bendM(restDir(b), l.j, 0)), l.off));
  }
  for (const d of deferred) armIK(d.a, d.p);
  if (rp.ground) { let mz = Infinity; const show = new Set(P.show ?? []);
    for (const p of c.parts) { if (p.tag && !show.has(p.tag)) continue; const w = W.get(p.bone); if (!w) continue; const at = B.get(p.bone)!.at; for (const h of p.hull) { const q = add(w.p, mv(w.R, sub([h[0], h[1], h[2]], at))); mz = Math.min(mz, q[2] - h[3]); } }
    if (isFinite(mz)) for (const [k2, w] of W) W.set(k2, { R: w.R, p: [w.p[0], w.p[1], w.p[2] - mz] }); }
  return W;
}
/** world position of a rest-space point carried by a bone */
const carry = (c: Char, W: Map<string, WT>, bone: string, pt: V3): V3 => { const w = W.get(bone)!; const at = c.bones.find(b => b.name === bone)!.at; return add(w.p, mv(w.R, sub(pt, at))); };

// ================================================================================================ action library
export interface ActionDef { frames: number; /** ms per frame (one number or one per frame) */ ms: number | number[]; loop: boolean;
  /** index of the frame where the blow lands (attacks) */ hit?: number; /** frames allowed off the ground */ air?: number[]; /** which hand's item (or 'mouth', 'fx') is the weapon */ by?: string;
  /** silhouette may legitimately change a lot (swings, falls) */ free?: boolean; skipEyes?: number[]; pose: (f: number, c: Char) => BodyPose; speed?: (c: Char, fps: number) => number }
const px1 = (c: Char) => 1 / (Math.cos(35 * D2R) * (c.scale ?? 1.5));
const stand = (c: Char, extra: Record<string, LegP> = {}) => Object.fromEntries(c.legs.map(l => [l.name, extra[l.name] ?? { foot: [0, 0] as [number, number] }]));
const item = (c: Char, s: 'r' | 'l') => c.held['hand_' + s];
/** the arm's resting pose: holding its item, reaching forward (zombie) or hanging */
function holdArm(c: Char, s: 'r' | 'l', sway = 0): ArmP { const it = item(c, s);
  if (it) return { ...it.def.hold, fwd: (it.def.hold.fwd ?? 0) + sway * 0.25 };
  if (c.opts.stance === 'zombie') return { fwd: 78 + sway * 0.15, elbow: 10, out: -4 };
  return { fwd: sway, elbow: 6 + Math.abs(sway) * 0.2, out: 3 }; }
function gait(c: Char, t: number, G: { S: number; lift: number; arm: number; bend: number; lean: number; bob: number }): BodyPose {
  const d = c.dims; const L = d.L; const S = G.S * L, lift = G.lift * L, bob = G.bob * L;
  const foot = (ph: number): [number, number] => { ph = ((ph % 1) + 1) % 1; if (ph < 0.5) { const u = ph / 0.5; return [-S + 2 * S * u, 0]; } const u = (ph - 0.5) / 0.5; return [S - 2 * S * (1 - Math.cos(Math.PI * u)) / 2, lift * Math.sin(Math.PI * u)]; };
  const fl = foot(t), fr = foot(t + 0.5); const st = t % 1 < 0.5 ? fl : fr;
  const lg = c.legs[0]; const a = d.L * 0.985; const ty = st[0] + (lg.digi ? lg.digi[1] : 0), tz = lg.target[2] + (lg.digi ? lg.digi[2] : 0);
  const chainL = lg.digi ? len(sub(c.bones.find(b => b.name === lg.chain[0])!.end!, c.bones.find(b => b.name === lg.chain[0])!.at)) * 2 * 0.985 : a;
  let hip = Math.min(d.hipZ, tz + Math.sqrt(Math.max(0, chainL * chainL - ty * ty))) - bob * Math.sin(Math.PI * ((t * 2) % 1));
  let drop = d.hipZ - hip; const cp = 1 / px1(c); drop = Math.ceil(drop * cp - 0.2) / cp;
  const sw = (f: [number, number]) => (S ? (f[0] / S) * G.arm : 0);
  const arm = (s: 'r' | 'l', f: [number, number]): ArmP => { const it = item(c, s); if (it || c.opts.stance === 'zombie') return holdArm(c, s, sw(f) * 0.6); return { fwd: sw(f) + G.lean, elbow: G.bend, out: 3 }; };
  return { hip: { dz: -drop }, spine: { fwd: G.lean + (c.opts.stance === 'hunch' ? 10 : 0) }, head: { fwd: -G.lean }, legs: { l: { foot: fl }, r: { foot: fr } }, arm_r: arm('r', fr), arm_l: arm('l', fl), tail: { turn: 10 * Math.sin(t * Math.PI * 2) } };
}
const GAITS = { walk: { S: 0.36, lift: 0.28, arm: 28, bend: 14, lean: 0, bob: 0 }, run: { S: 0.46, lift: 0.45, arm: 36, bend: 80, lean: 7, bob: 0.1 } };
const base = (c: Char): BodyPose => ({ legs: stand(c), arm_r: holdArm(c, 'r'), arm_l: holdArm(c, 'l'), spine: { fwd: c.opts.stance === 'hunch' ? 10 : 0 } });
const merge = (a: BodyPose, b: BodyPose): BodyPose => ({ ...a, ...b, legs: { ...a.legs, ...b.legs } });
// keyframe tables: [armFwd, elbow, out, aim, aimTurn, spineFwd, spineTurn, hipDz(× leg), hipDy(× u), ms]. aimTurn > 0 = tip toward +x (diagonal swings read in every view)
const SLASH = [[25, 40, 8, 60, 0, 0, 0, 0, 0, 90], [140, 50, 28, 190, 25, -5, 14, 0, 0.3, 110], [178, 30, 32, 235, 35, -8, 20, 0, 0.5, 80], [128, 14, 18, 150, 10, 2, 6, 0.02, -0.2, 50],
  [72, 4, 2, 70, -25, 10, -12, 0.06, -0.6, 110], [40, 10, -4, 35, -35, 8, -14, 0.06, -0.6, 90], [25, 35, 8, 62, 0, 2, 0, 0.01, 0, 110]];
const THRUST = [[30, 62, 5, 92, 0, 0, 0, 0, 0, 90], [-4, 96, 12, 93, 0, -4, 16, 0.02, 0.7, 120], [-10, 100, 13, 93, 0, -5, 20, 0.04, 0.9, 70], [78, 8, 4, 90, 0, 10, -12, 0.06, -1.1, 110],
  [72, 12, 4, 90, 0, 8, -10, 0.06, -0.9, 90], [30, 62, 5, 92, 0, 2, 0, 0.01, 0, 110]];
function table(T: number[][], f: number, c: Char, side: 'r' | 'l' = 'r'): BodyPose {
  const [af, el, out, aim, at, sf, st, hz, hy] = T[f]; const it = item(c, side); const two = it?.def.support != null;
  const other = side === 'r' ? 'l' : 'r'; const P: BodyPose = { ...base(c), spine: { fwd: sf, turn: st }, head: { fwd: -sf * 0.6, turn: -st * 0.7 }, hip: { dz: -hz * c.dims.L, dy: hy * c.dims.u } };
  (P as any)['arm_' + side] = { fwd: af, elbow: el, out, aim: it ? aim : undefined, aimTurn: at };
  if (two && it && !item(c, other)) (P as any)['arm_' + other] = { reach: { hand: side, along: 'support' } };
  else if (!item(c, other)) (P as any)['arm_' + other] = { fwd: 20 - af * 0.15, elbow: 30, out: 12 };
  return P; }
const durs = (T: number[][]) => T.map(r => r[r.length - 1]);
const HUMANOID: Record<string, ActionDef> = {
  idle: { frames: 4, ms: 220, loop: true, pose: (f, c) => ({ ...base(c), hip: { dz: f >= 2 ? -px1(c) : 0 }, tail: { turn: 6 * Math.sin(f / 4 * Math.PI * 2) },
    arm_r: holdArm(c, 'r', f >= 2 ? 2 : 0), arm_l: holdArm(c, 'l', f >= 2 ? 2 : 0) }) },
  walk: { frames: 8, ms: 100, loop: true, pose: (f, c) => gait(c, f / 8, GAITS.walk), speed: (c, fps) => 4 * GAITS.walk.S * c.dims.L * (c.scale ?? 1.5) * fps / 8 },
  run: { frames: 8, ms: 80, loop: true, pose: (f, c) => gait(c, f / 8, GAITS.run), speed: (c, fps) => 4 * GAITS.run.S * c.dims.L * (c.scale ?? 1.5) * fps / 8 },
  slash: { frames: 7, ms: durs(SLASH), loop: false, hit: 4, by: 'hand_r', free: true, skipEyes: [1, 2, 3], pose: (f, c) => table(SLASH, f, c) },
  thrust: { frames: 6, ms: durs(THRUST), loop: false, hit: 3, by: 'hand_r', free: true, pose: (f, c) => table(THRUST, f, c) },
  bow_shoot: { frames: 6, ms: [100, 110, 90, 240, 80, 140], loop: false, hit: 4, by: 'hand_l', free: true, pose: (f, c) => { const d = c.dims;
    const L: ArmP[] = [{ fwd: 25, elbow: 20, aim: 90 }, { fwd: 86, out: -14, elbow: 4, aim: 90 }, { fwd: 88, out: -14, elbow: 2, aim: 90 }, { fwd: 88, out: -14, elbow: 2, aim: 90 }, { fwd: 88, out: -14, elbow: 2, aim: 90 }, { fwd: 45, out: -6, elbow: 15, aim: 90 }];
    const chin: V3 = [-d.W * 0.1, -d.Dp * 0.35, d.shZ + d.ar * 0.6];
    const R: ArmP[] = [{ fwd: 10, elbow: 20 }, { reach: { hand: 'l', off: [0.6 * d.u, 1.2 * d.u, 0.2 * d.u] }, aim: 90 }, { reach: [chin[0] - d.W * 0.1, chin[1] - d.armL * 0.35, chin[2]], aim: 90 }, { reach: chin, aim: 90 },
      { reach: [chin[0] + d.W * 0.3, chin[1] + d.Dp * 0.8, chin[2] + d.ar], aim: 100 }, { fwd: 15, elbow: 30 }];
    return { ...base(c), spine: { turn: f && f < 5 ? 8 : 0 }, head: { turn: f && f < 5 ? -8 : 0 }, arm_l: L[f], arm_r: R[f], show: f >= 1 && f <= 3 ? ['arrow'] : [] }; } },
  cast: { frames: 6, ms: [90, 110, 160, 110, 120, 120], loop: false, hit: 3, by: 'cast', free: true, skipEyes: [1, 2], pose: (f, c) => { const st = !!item(c, 'r');
    const Rr: ArmP[] = [holdArm(c, 'r'), { fwd: 120, elbow: 30, out: 12, aim: st ? 172 : undefined }, { fwd: 150, elbow: 18, out: 14, aim: st ? 185 : undefined }, { fwd: 96, elbow: 4, out: 6, aim: st ? 118 : undefined }, { fwd: 92, elbow: 6, out: 6, aim: st ? 115 : undefined }, holdArm(c, 'r')];
    const Ll: ArmP[] = [holdArm(c, 'l'), { fwd: 100, elbow: 50, out: 16, aim: 160 }, { fwd: 128, elbow: 40, out: 16, aim: 175 }, { fwd: 90, elbow: 0, out: -4, aim: 90 }, { fwd: 88, elbow: 4, out: -4, aim: 90 }, holdArm(c, 'l')];
    const sp = [0, -6, -9, 9, 7, 1][f]; return { ...base(c), spine: { fwd: sp }, head: { fwd: -sp * 0.6 }, hip: { dz: f === 3 || f === 4 ? -0.04 * c.dims.L : 0 }, arm_r: Rr[f], arm_l: Ll[f], show: f >= 1 && f <= 4 ? ['fx'] : [] }; } },
  block: { frames: 5, ms: [80, 90, 300, 120, 120], loop: false, free: true, skipEyes: [1, 2, 3], pose: (f, c) => { const sh = item(c, 'l')?.def.kind === 'shield';
    const up = [0, 0.7, 1, 1, 0.4][f]; const P: BodyPose = { ...base(c), spine: { fwd: f === 3 ? -7 : -2 * up }, hip: { dy: f === 3 ? 0.6 * c.dims.u : 0, dz: -0.03 * c.dims.L * up } };
    if (sh) { const d = c.dims; P.arm_l = up < 0.5 ? { ...holdArm(c, 'l'), fwd: 12 + 40 * up } : { reach: [-d.W * (0.45 - 0.3 * up), -(d.Dp / 2 + (0.8 + 1.4 * up) * d.u), d.shZ - d.ar * 3.2], aim: 180 }; P.arm_r = item(c, 'r') ? { fwd: 10, elbow: 70, out: 8, aim: 75 } : holdArm(c, 'r'); }
    else { P.arm_r = { fwd: 18 + 52 * up, elbow: 40 + 40 * up, out: 8 - 20 * up, aim: item(c, 'r') ? 60 + 110 * up : undefined, aimTurn: -60 * up }; P.arm_l = { fwd: 20 + 50 * up, elbow: 40 + 50 * up, out: -10 * up }; }
    return P; } },
  hit: { frames: 4, ms: [70, 110, 110, 120], loop: false, free: true, pose: (f, c) => { const k = [0.8, 1, 0.5, 0.1][f];
    return { ...base(c), spine: { fwd: -16 * k }, head: { fwd: -10 * k }, hip: { dy: 0.8 * c.dims.u * k }, arm_r: { ...holdArm(c, 'r'), fwd: (holdArm(c, 'r').fwd ?? 0) - 20 * k, out: 18 * k }, arm_l: { ...holdArm(c, 'l'), fwd: (holdArm(c, 'l').fwd ?? 0) - 20 * k, out: 18 * k } }; } },
  death: { frames: 8, ms: [80, 100, 100, 90, 90, 100, 140, 600], loop: false, free: true, skipEyes: [3, 4, 5, 6, 7], pose: (f, c) => { const d = c.dims; const L = d.L;
    const ar = (fw: number, o: number, s2: 'r' | 'l' = 'l'): ArmP => ({ fwd: fw, out: o, elbow: 15, aim: item(c, s2) ? (f <= 2 ? 40 : 92) : undefined, aimTurn: item(c, s2) && f > 2 ? 50 * (s2 === 'r' ? 1 : -1) : 0 });
    if (f <= 2) { const dz = [0, 0.3, 0.55][f] * L; return { legs: stand(c), hip: { dz: -dz, dy: [0.6, 0.5, 0.8][f] * d.u }, spine: { fwd: [-16, -6, -22][f] }, head: { fwd: [-10, 12, 5][f] }, arm_r: ar(-15, 15 + f * 8, 'r'), arm_l: ar(-15, 15 + f * 8) }; }
    const k = Math.min(1, (f - 2) / 3); const spine = -30 - 62 * k; const legs = Object.fromEntries(c.legs.map(l => [l.name, { fwd: 80 + 8 * k, knee: 80 - 72 * k, out: 6 }]));
    return { root: { ground: true }, hip: { dz: -(d.hipZ - d.lr * 1.2), dy: 0.6 * d.u }, legs, spine: { fwd: spine }, head: { fwd: f >= 6 ? -8 : 0, turn: f >= 6 ? 20 : 0 }, arm_r: ar(-10 - 20 * k, 25 + 30 * k + (f >= 6 ? 8 : 0), 'r'), arm_l: ar(-10 - 20 * k, 25 + 30 * k) }; } },
  pickup: { frames: 6, ms: [80, 100, 120, 160, 110, 110], loop: false, free: true, pose: (f, c) => { const d = c.dims; const k = [0, 0.6, 1, 1, 0.5, 0][f];
    const P: BodyPose = { ...base(c), hip: { dz: -0.42 * d.L * k, dy: 0.5 * d.u * k }, spine: { fwd: 50 * k }, head: { fwd: -28 * k } };
    if (k > 0.8) P.arm_r = { reach: [d.armX * 0.7, -d.W * 0.95, d.ankleZ + 1.2 * d.u], aim: item(c, 'r') ? 60 : undefined }; else P.arm_r = { ...holdArm(c, 'r'), fwd: (holdArm(c, 'r').fwd ?? 0) + 40 * k };
    return P; } },
  jump: { frames: 6, ms: [100, 70, 110, 80, 100, 110], loop: false, air: [1, 2, 3], free: true, pose: (f, c) => { const d = c.dims; const L = d.L;
    if (f === 0 || f === 4) return { ...base(c), hip: { dz: -0.28 * L }, spine: { fwd: 12 }, head: { fwd: -10 }, arm_r: { ...holdArm(c, 'r'), fwd: -25 }, arm_l: { ...holdArm(c, 'l'), fwd: -25 } };
    if (f === 5) return base(c);
    const dz = [0, 0.18, 0.5, 0.24][f] * L, tuck = [0, 8, 55, 22][f]; const legs = Object.fromEntries(c.legs.map(l => [l.name, { fwd: tuck, knee: tuck * 1.4 }]));
    return { root: { dz }, legs, spine: { fwd: 4 }, arm_r: { ...holdArm(c, 'r'), fwd: 120 - f * 15, out: 20 }, arm_l: { ...holdArm(c, 'l'), fwd: 120 - f * 15, out: 20 } }; } },
};
// quadruped: gait with duty factor, legs fl/fr/hl/hr
function quadGait(c: Char, t: number, G: { S: number; lift: number; duty: number; bob: number; ph: Record<string, number> }): BodyPose {
  const d = c.dims; const S = G.S * d.L, lift = G.lift * d.L; const legs: Record<string, LegP> = {};
  for (const l of c.legs) { let ph = (((t + G.ph[l.name]) % 1) + 1) % 1; const b = G.duty;
    if (ph < b) legs[l.name] = { foot: [-S + 2 * S * ph / b, 0] }; else { const u2 = (ph - b) / (1 - b); legs[l.name] = { foot: [S - 2 * S * (1 - Math.cos(Math.PI * u2)) / 2, lift * Math.sin(Math.PI * u2)] }; } }
  const cp = 1 / px1(c); let drop = G.bob * d.L * (0.5 + 0.5 * Math.cos(t * Math.PI * 4)) + 0.04 * d.L; drop = Math.ceil(drop * cp - 0.2) / cp;
  return { legs, hip: { dz: -drop }, neck: { up: 4 * Math.sin(t * Math.PI * 4) }, tail: { turn: 14 * Math.sin(t * Math.PI * 2), up: 6 } };
}
const QWALK = { S: 0.3, lift: 0.22, duty: 0.66, bob: 0.02, ph: { hl: 0, fl: 0.25, hr: 0.5, fr: 0.75 } }, QRUN = { S: 0.42, lift: 0.32, duty: 0.55, bob: 0.05, ph: { fl: 0, hr: 0, fr: 0.5, hl: 0.5 } };
const QUAD: Record<string, ActionDef> = {
  idle: { frames: 4, ms: 220, loop: true, pose: (f, c) => ({ legs: stand(c), hip: { dz: f >= 2 ? -px1(c) : 0 }, tail: { turn: 12 * Math.sin(f / 4 * Math.PI * 2), up: 8 }, neck: { up: f >= 2 ? -2 : 0 } }) },
  walk: { frames: 8, ms: 100, loop: true, pose: (f, c) => quadGait(c, f / 8, QWALK), speed: (c, fps) => 2 * QWALK.S * c.dims.L * (c.scale ?? 1.5) * fps / (8 * QWALK.duty) },
  run: { frames: 8, ms: 75, loop: true, pose: (f, c) => quadGait(c, f / 8, QRUN), speed: (c, fps) => 2 * QRUN.S * c.dims.L * (c.scale ?? 1.5) * fps / (8 * QRUN.duty) },
  // sit (cats, dogs): pelvis tips the chest up, hind legs fold under, front legs stay straight; tail wraps on the ground; idles with a slow blink-free breath
  sit: { frames: 4, ms: [220, 260, 220, 260], loop: true, pose: (f, c) => { const d = c.dims; const tilt = 34; const yF = d.len * 0.32;
    return { legs: stand(c), pelvis: { fwd: tilt }, hip: { dz: -Math.sin(tilt * D2R) * yF - 0.04 * d.L - (f % 2 ? px1(c) * 0.5 : 0), dy: 0.06 * d.len }, neck: { up: -tilt * 0.9 + (f === 2 ? 4 : 0) }, head: { up: f === 2 ? -3 : 0, turn: f === 1 ? 8 : 0 }, tail: { up: -tilt - 30, turn: 40 + 6 * Math.sin(f * Math.PI / 2) } }; } },
  bite: { frames: 6, ms: [90, 110, 70, 120, 90, 120], loop: false, hit: 3, by: 'mouth', free: true, pose: (f, c) => { const u = c.dims.s;
    const dy = [0, 1.0, -1.5, -2.1, -1.9, 0][f] * u, nu = [0, 22, -14, -22, -18, 0][f], hu = [0, 10, -4, -2, -2, 0][f], jaw = [0, 14, 46, 0, 8, 0][f], tu = [0, 0, 0, 0, 14, 0][f];
    return { legs: stand(c), hip: { dy, dz: f === 1 ? -0.06 * c.dims.L : 0 }, neck: { up: nu }, head: { up: hu, turn: tu }, jaw, tail: { up: 10 } }; } },
  hit: { frames: 4, ms: [70, 110, 110, 120], loop: false, free: true, pose: (f, c) => { const k = [0.8, 1, 0.5, 0.1][f];
    return { legs: stand(c), hip: { dy: 1.0 * c.dims.s * k, dz: -0.05 * c.dims.L * k }, neck: { up: 16 * k }, head: { up: 6 * k, turn: -10 * k }, jaw: 12 * k, tail: { up: -10 * k } }; } },
  death: { frames: 7, ms: [80, 100, 100, 100, 110, 160, 600], loop: false, free: true, skipEyes: [3, 4, 5, 6], pose: (f, c) => { const d = c.dims;
    if (f <= 2) return { legs: stand(c), hip: { dz: -[0, 0.22, 0.45][f] * d.L, dy: 0.5 * d.s }, neck: { up: [14, 0, -10][f] }, jaw: 10 };
    const k = Math.min(1, (f - 2) / 3); const legs = Object.fromEntries(c.legs.map(l => [l.name, { fwd: (l.name[0] === 'f' ? 20 : -15) * k, knee: 10 }]));
    return { root: { out: 92 * k, pivotZ: d.bodyZ * 0.6, ground: true }, hip: { dz: -0.3 * d.L }, legs, neck: { up: -10 - 12 * k }, head: { up: -10 * k }, jaw: 14, tail: { up: -12 } }; } },
};
export const ACTIONS = { humanoid: HUMANOID, quadruped: QUAD };
/** your own action: ActionDef with semantic poses (fwd/up/out/turn, aim). Mark `hit` + `by` on attacks so lint checks the direction. */
export const defineAction = (a: ActionDef) => a;

// ================================================================================================ baking
export interface RigSet { dirs: Baked; [action: string]: any; /** total bake ms */ ms: number; /** items for the forge.mjs spec: set.items('prefix') */ items: (prefix?: string) => { name: string; baked: Baked; kind: 'facings' | 'animation' }[] }
/** a pose function for animate(): every part follows its bone (rigid), tagged parts show only when listed */
export function rigPose(c: Char, act: ActionDef): { fn: (t: number, p: Part3) => Pose | null; frame: (f: number) => { W: Map<string, WT>; P: BodyPose } } {
  const cache = new Map<number, { W: Map<string, WT>; P: BodyPose; poses: Map<string, Pose | null> }>(); const B = new Map(c.bones.map(b => [b.name, b]));
  const frame = (f: number) => { let e = cache.get(f); if (!e) { const P = act.pose(f, c); const W = solve(c, P); const poses = new Map<string, Pose | null>();
      for (const [n, w] of W) { const at = B.get(n)!.at; const [rx, ry, rot] = euler(w.R); const dd = sub(w.p, at);
        poses.set(n, Math.abs(rx) + Math.abs(ry) + Math.abs(rot) < 1e-4 && Math.abs(dd[0]) + Math.abs(dd[1]) + Math.abs(dd[2]) < 1e-5 ? null : { rx, ry, rot, pivot: at, dx: dd[0], dy: dd[1], dz: dd[2] }); }
      e = { W, P, poses }; cache.set(f, e); } return e; };
  const n = act.frames;
  return { frame, fn: (t, p) => { const f = Math.round(t * n) % n; const e = frame(f); const rp = p as RigPart;
    if (rp.tag && !(e.P.show ?? []).includes(rp.tag)) return { hide: true }; return e.poses.get(rp.bone) ?? null; } };
}
/** tip of the weapon (or mouth / spell) and the chest, per frame, in object space: what lint checks */
function attackTrace(c: Char, act: ActionDef, frame: (f: number) => { W: Map<string, WT> }) {
  const tips: V3[] = [], body: V3[] = [];
  for (let f = 0; f < act.frames; f++) { const { W } = frame(f); const d = c.dims;
    body.push(c.kind === 'humanoid' ? carry(c, W, 'spine', [0, 0, (d.hipZ + d.shZ) / 2]) : carry(c, W, 'spine', [0, -d.len * 0.2, d.bodyZ]));
    let by = act.by!; if (by === 'cast') by = c.held.hand_r ? 'hand_r' : 'hand_l_fx';
    if (by === 'mouth') tips.push(carry(c, W, 'jaw', c.sockets.mouth.at));
    else { const it = c.held[by]; const hb = by.replace('_fx', ''); tips.push(it ? carry(c, W, hb, it.tip) : carry(c, W, hb, c.sockets[hb].at)); } }
  return { tips: tips.map(v => v.map(q => Math.round(q * 100) / 100)), body: body.map(v => v.map(q => Math.round(q * 100) / 100)) };
}
/** bake a character: facings (idle pose) + every action in `actions` (names from ACTIONS or your own defineAction) */
export function bakeRig(S: Style, c: Char, o: { dirs?: 4 | 8 | 16; view?: View; actions?: (string | [string, ActionDef])[] } = {}): RigSet {
  const t0 = Date.now(); const n = o.dirs ?? 8, b = o.view ?? VIEW.three4; const views = Array.from({ length: n }, (_, i) => ({ pitch: b.pitch ?? 35, yaw: ((b as View).yaw ?? 0) + i * 360 / n }));
  const lib = ACTIONS[c.kind]; const key = (a: string) => (c.key ? JSON.stringify([c.key, a, b, n]) : undefined);
  const idle = rigPose(c, { ...lib.idle, frames: 1 });
  const set: RigSet = { dirs: animate(S, c, views[0], 1, idle.fn, views, { key: key('dirs') }), ms: 0, items: () => [] } as any; set.dirs.per = 1; const names: string[] = [];
  for (const a0 of o.actions ?? ['idle', 'walk']) { const [name, act] = typeof a0 === 'string' ? [a0, lib[a0]] : a0; if (!act) throw new Error(`rig: no action '${name}' for ${c.kind} (have: ${Object.keys(lib).join(', ')})`);
    const rp = rigPose(c, act); const bk = animate(S, c, views[0], act.frames, rp.fn, views, { key: typeof a0 === 'string' ? key(name) : undefined });
    const ms = Array.isArray(act.ms) ? act.ms : Array(act.frames).fill(act.ms); const fps = Math.round(1000 / (ms.reduce((x, y) => x + y, 0) / ms.length));
    const meta: any = { action: name, loop: act.loop, fps, ms, kind: c.kind };
    if (act.speed) meta.speed = Math.round(act.speed(c, fps) * 100) / 100;
    if (act.hit != null && act.by) { const tr2 = attackTrace(c, act, rp.frame); meta.hit = act.hit; meta.attack = true; meta.tip = tr2.tips; meta.body = tr2.body; meta.margin = Math.round((c.dims.Dp ?? 4) * 0.5 * 100) / 100; }
    if (act.air) meta.air = act.air; if (act.free) meta.free = true; if (act.skipEyes) meta.skipEyes = act.skipEyes;
    bk.meta = meta; set[name] = bk; names.push(name); }
  set.ms = Date.now() - t0;
  set.items = (prefix = 'char') => [{ name: `${prefix}-dirs-${n}`, baked: set.dirs, kind: 'facings' as const }, ...names.map(nm => ({ name: `${prefix}-${nm}-${n}x${set[nm].per}`, baked: set[nm] as Baked, kind: 'animation' as const }))];
  return set;
}

// ================================================================================================ archetypes (one-liners)
export type ArchetypeName = 'skeleton_warrior' | 'zombie' | 'knight' | 'goblin' | 'archer' | 'mage' | 'wolf' | 'dog' | 'cat' | 'rat' | 'demon' | 'robot';
export const ARCHETYPES: Record<ArchetypeName, { body: 'humanoid' | 'quadruped'; opts: any }> = {
  skeleton_warrior: { body: 'humanoid', opts: { skin: 'bones', build: 'slim', headScale: 0.92, items: { hand_r: 'sword' } } },
  zombie: { body: 'humanoid', opts: { skin: 'zombie', stance: 'zombie', hairStyle: 'short' } },
  knight: { body: 'humanoid', opts: { skin: 'armor', build: 'stocky', items: { hand_r: 'sword', hand_l: 'shield' }, add: [{ kind: 'helmet' }], flesh: '#f2c08e' } },
  goblin: { body: 'humanoid', opts: { height: 17, headScale: 1.3, build: 'slim', skin: 'clothed', flesh: '#7ab04a', shirt: '#6a4a2a', pants: '#4a3a2a', hairStyle: 'bald', eyes: '#1a1420', items: { hand_r: 'dagger' }, add: [{ kind: 'ears', style: 'pointy', color: '#7ab04a' }] } },
  archer: { body: 'humanoid', opts: { skin: 'clothed', shirt: '#3a6a3a', pants: '#5a4a3a', hair: '#8a5a2a', items: { hand_l: 'bow' }, add: [{ kind: 'quiver' }] } },
  mage: { body: 'humanoid', opts: { skin: 'clothed', shirt: '#5a3a9a', pants: '#3a2a5a', hair: '#d8d8e0', beard: '#d8d8e0', items: { hand_r: 'staff' }, add: [{ kind: 'wizard_hat', color: '#4a3a9a' }, { kind: 'robe', color: '#5a3a9a' }] } },
  robot: { body: 'humanoid', opts: { skin: 'robot', build: 'stocky' } },
  demon: { body: 'humanoid', opts: { skin: 'demon', size: 2.5, build: 'brute', arms: 1.25, legs: 'digitigrade', headScale: 0.85, items: { hand_r: 'trident' },
    add: [{ kind: 'horns', style: 'curved' }, { kind: 'tail', style: 'devil' }, { kind: 'spikes', on: 'shoulders' }] } },
  wolf: { body: 'quadruped', opts: { kind: 'wolf' } }, dog: { body: 'quadruped', opts: { kind: 'dog' } }, cat: { body: 'quadruped', opts: { kind: 'cat' } }, rat: { body: 'quadruped', opts: { kind: 'rat' } },
};
/** a ready character in one call; `over` merges onto the archetype (arrays like `add` are appended) */
export function archetype(S: Style, name: ArchetypeName, over: any = {}): Char {
  const A = ARCHETYPES[name]; if (!A) throw new Error('rig: unknown archetype ' + name + ' (have: ' + Object.keys(ARCHETYPES).join(', ') + ')');
  const o = { ...A.opts, ...over, items: { ...A.opts.items, ...over.items }, add: [...(A.opts.add ?? []), ...(over.add ?? [])] };
  return A.body === 'humanoid' ? humanoid(S, o) : quadruped(S, o);
}
/** a neutral style for rigs (colours come from tint) */
export const rigStyle = () => mkStyle({ outline: '#1a1420', ramps: {}, extra: ['#1a1420', '#ffffff'] });
export const rig = { humanoid, quadruped, archetype, bake: bakeRig, style: rigStyle, items: ITEMS, actions: ACTIONS };
