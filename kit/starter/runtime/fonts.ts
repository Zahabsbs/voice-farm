// Bitmap fonts (inlined PNG, full Cyrillic): 'px' = Ark Pixel 12 px (line 16) for all text, 'title' = Press Start 2P 8 px (×2/×3 integer only).
// NEVER scale 'px' (fractional bitmap scale drops pixel rows: «м»→«и»). Licenses: starter/assets/OFL-*.txt (the build copies them).
import Phaser from 'phaser';
import fontPng from '../assets/font.png?inline';
import fontJson from '../assets/font.json';
import titlePng from '../assets/font_title.png?inline';
import titleJson from '../assets/font_title.json';

function img(src: string): Promise<HTMLImageElement> { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
export async function decodeFonts() { return { font: await img(fontPng), title: await img(titlePng) }; }
function addFont(scene: Phaser.Scene, key: string, texKey: string, image: HTMLImageElement, fj: any) {
  const tx = scene.textures; tx.addImage(texKey, image); const texture = tx.get(texKey); const W = image.width, H = image.height; const chars: any = {};
  for (const code in fj.chars) {
    const [x, y, w, h, adv] = fj.chars[code]; const u0 = x / W, v0 = y / H, u1 = (x + w) / W, v1 = (y + h) / H;
    chars[code] = { x, y, width: w, height: h, centerX: w >> 1, centerY: h >> 1, xOffset: 0, yOffset: 0, xAdvance: adv, data: {}, kerning: {}, u0, v0, u1, v1 };
    const fr = texture.add(String.fromCharCode(+code), 0, x, y, w, h); if (fr) fr.setUVs(w, h, u0, v0, u1, v1);
  }
  scene.cache.bitmapFont.add(key, { data: { font: key, size: fj.size, lineHeight: fj.lineHeight, chars, retroFont: false }, texture: texKey, frame: null } as any);
}
export let GLYPHS = '';
export function installFonts(scene: Phaser.Scene, im: { font: HTMLImageElement; title: HTMLImageElement }) {
  if (scene.textures.exists('font_px')) return;
  addFont(scene, 'px', 'font_px', im.font, fontJson); addFont(scene, 'title', 'font_title', im.title, titleJson);
  GLYPHS = Object.keys((fontJson as any).chars).map(k => String.fromCharCode(+k)).join('');
}
/** characters the 'px' font cannot draw (tests: every string of the game must pass) */
export function missingGlyphs(s: string) { return [...new Set([...s].filter(ch => ch !== '\n' && !GLYPHS.includes(ch)))].join(''); }
export const FONT = { px: 12, lh: 16, title: 8 };
