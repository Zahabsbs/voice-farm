// Voice Farm 2.0 — вход. Атласы Кузницы раскодируются ДО старта Phaser, меню сразу показывает живую ферму.
import { startGame } from '@shared/starter/runtime';
import { GameScene } from './scenes/GameScene';
import { HudScene } from './scenes/HudScene';
import { newSave } from './sim/sim';
import { installArt, decodeArt } from './gfx/art';
import { menuBg } from './gfx/menu';
import { ACTIONS, ADS, PRODUCTS } from './config';
import { STRINGS } from './strings';
import { openSettings } from './ui/settings';
import { openForge } from './ui/forge';

decodeArt().then(() => startGame({
  id: 'voicefarm2', title: ['Voice Farm', 'Voice Farm'], subtitle: ['Ферма, где нейросеть создаёт что угодно', 'A farm where AI creates anything'],
  about: ['Voice Farm 2.0. Мир, звери и всё созданное запекаются Кузницей 2.5D. Автор: @SkyForgeOfficial.', 'Voice Farm 2.0. Built with Forge 2.5D.'],
  actions: ACTIONS, strings: STRINGS, ads: ADS, products: PRODUCTS, bg: '#0c0a12',
  scenes: [GameScene, HudScene], newGame: () => newSave(Date.now() % 100000), textures: (s) => installArt(s),
  menu: { music: [60, 0, 64, 0, 67, 0, 72, 0, 67, 0, 64, 0], background: menuBg, listY: 0.42,
    items: () => [{ label: () => 'Пиксель-кузница', act: () => openForge({ onSettings: () => openSettings({ foes: () => [], eggs: () => 0 }) }) }, { label: () => 'Нейросеть и враги', act: () => openSettings({ foes: () => [], eggs: () => 0 }) }] },
}));
