// In-game debug hook for the automatic UI review (tools/shared/review/ui-review.mjs).
// installReviewHook(game, { protect }) puts window.__uiReview.snapshot() on the page: every visible BitmapText and every
// registered panel (kit Panel / markRect) of the active scenes, in CSS pixels of the page, plus "protect" rects —
// world objects the HUD must not cover. Cheap: nothing runs until the review calls snapshot().
import type Phaser from 'phaser';
import { REG, visibleDeep } from '../ui/kit';

export interface ReviewText { scene: string; /** scene render order (a modal window in a higher scene hides lower scenes) */ si?: number; text: string; x: number; y: number; w: number; h: number; tint: number; font: string; size: number; native: number; sx: number; sy: number; depth: number; alpha: number; skipContrast: boolean; title: boolean }
export interface ReviewPanel { scene: string; si?: number; kind: string; owner: string; x: number; y: number; w: number; h: number; depth: number; modal: boolean }
export interface ReviewSnap { gw: number; gh: number; k: number; dpr: number; vw: number; vh: number; vis: { x: number; y: number; w: number; h: number }; vv: { x: number; y: number; s: number } | null; texts: ReviewText[]; panels: ReviewPanel[]; protect: { name: string; x: number; y: number; w: number; h: number }[] }
export interface HookOpts {
  /** native size per bitmap font key, e.g. { px: 12, title: 8 }; fonts listed in `titleFonts` may use integer scales */
  fonts: Record<string, number>; titleFonts?: string[];
  /** world objects that must stay visible: rects in some scene's coordinates */
  protect?: () => { scene: string; name: string; x: number; y: number; w: number; h: number }[];
  // BitmapTexts with data 'uiDisabled' (inactive menu items) or 'uiBlink' (blinking cursors) skip the contrast/visibility checks
}
export function installReviewHook(game: Phaser.Game, o: HookOpts) {
  const snapshot = (): ReviewSnap => {
    const cv = game.canvas.getBoundingClientRect(); const gw = game.scale.gameSize.width, gh = game.scale.gameSize.height;
    const sx = cv.width / gw, sy = cv.height / gh; const dpr = window.devicePixelRatio || 1;
    const conv = (s: Phaser.Scene, x: number, y: number, w: number, h: number) => { const cam = s.cameras.main; const z = cam.zoom; return { x: cv.left + (cam.x + (x - cam.worldView.x) * z) * sx, y: cv.top + (cam.y + (y - cam.worldView.y) * z) * sy, w: w * z * sx, h: h * z * sy }; };
    const texts: ReviewText[] = [], panels: ReviewPanel[] = [];
    const scenes = game.scene.getScenes(true) as Phaser.Scene[];
    const order = new Map(scenes.map((s, i) => [s.sys.settings.key, i]));
    for (const s of scenes) {
      const key = s.sys.settings.key;
      const walk = (list: any[]) => { for (const ob of list) {
        if (ob.type === 'Container') { if (visibleDeep(ob)) walk(ob.list); continue; }
        if (ob.type !== 'BitmapText' || !ob.text || !visibleDeep(ob)) continue;
        const b = ob.getBounds(); if (b.width < 1 || b.height < 1) continue;
        let a = 1, q = ob; while (q) { a *= q.alpha ?? 1; q = q.parentContainer; }
        const font = ob.font; const tf = (o.titleFonts || []).includes(font);
        texts.push({ scene: key, si: order.get(key), text: String(ob.text).slice(0, 60), ...conv(s, b.x, b.y, b.width, b.height), tint: ob.tintTopLeft ?? 0xffffff, font, size: ob.fontSize, native: o.fonts[font] ?? ob.fontSize, sx: ob.scaleX, sy: ob.scaleY, depth: ob.depth + (ob.parentContainer ? ob.parentContainer.depth : 0), alpha: a, skipContrast: !!(ob.getData && (ob.getData('uiDisabled') || ob.getData('uiBlink'))), title: tf });
      } };
      walk(s.children.list as any[]);
    }
    for (const e of REG) {
      if (!e.scene.sys || !e.scene.sys.isActive()) continue; const r = e.get(); if (!r || !r.visible || r.w < 1) continue;
      panels.push({ scene: e.scene.sys.settings.key, si: order.get(e.scene.sys.settings.key), kind: e.meta.kind || 'panel', owner: e.meta.owner || '', ...conv(e.scene, r.x, r.y, r.w, r.h), depth: r.depth, modal: !!e.meta.modal });
    }
    const protect = (o.protect ? o.protect() : []).map(p => { const s = game.scene.getScene(p.scene); return { name: p.name, ...conv(s, p.x, p.y, p.w, p.h) }; });
    // what the player really sees: the layout viewport ∩ the (pinch-zoomed) visual viewport ∩ the canvas
    const vv = (window as any).visualViewport; const vx = Math.max(0, cv.left, vv ? vv.offsetLeft : 0), vy = Math.max(0, cv.top, vv ? vv.offsetTop : 0);
    const vx1 = Math.min(window.innerWidth, cv.right, vv ? vv.offsetLeft + vv.width : 1e9), vy1 = Math.min(window.innerHeight, cv.bottom, vv ? vv.offsetTop + vv.height : 1e9);
    return { gw, gh, k: cv.width * dpr / gw, dpr, vw: window.innerWidth, vh: window.innerHeight, vis: { x: vx, y: vy, w: vx1 - vx, h: vy1 - vy }, vv: vv ? { x: vv.offsetLeft, y: vv.offsetTop, s: vv.scale } : null, texts, panels, protect };
  };
  (window as any).__uiReview = { snapshot };
}
