// Game actions (rebindable; the starter adds «menu» P/Esc and «fps» F3), ads rules, purchases, the menu scene. KeyboardEvent.code.
import type { ActionDef } from '@shared/starter/runtime';
export const ACTIONS: Record<string, ActionDef> = {
  up: { keys: ['KeyW', 'ArrowUp'], label: ['Вверх', 'Up'] },
  down: { keys: ['KeyS', 'ArrowDown'], label: ['Вниз', 'Down'] },
  left: { keys: ['KeyA', 'ArrowLeft'], label: ['Влево', 'Left'] },
  right: { keys: ['KeyD', 'ArrowRight'], label: ['Вправо', 'Right'] },
  act: { keys: ['KeyE', null], label: ['Действие (грядка, зверь, дверь)', 'Interact'] },
  attack: { keys: ['Space', 'KeyJ'], label: ['Удар / атака', 'Attack'] },
  make: { keys: ['KeyT', null], label: ['Создать с ИИ', 'Create with AI'] },
  inv: { keys: ['KeyI', 'Tab'], label: ['Инвентарь', 'Inventory'] },
  opts: { keys: ['KeyO', null], label: ['Нейросеть и враги', 'AI settings'] },
  swap: { keys: ['KeyF', 'KeyQ'], label: ['Сменить оружие', 'Swap weapon'] },
  ab1: { keys: ['KeyZ', null], label: ['Способность 1', 'Ability 1'] },
  ab2: { keys: ['KeyX', null], label: ['Способность 2', 'Ability 2'] },
  ab3: { keys: ['KeyC', null], label: ['Способность 3', 'Ability 3'] },
  ab4: { keys: ['KeyV', null], label: ['Способность 4', 'Ability 4'] },
  potion: { keys: ['KeyH', null], label: ['Выпить зелье', 'Potion'] },
  bomb: { keys: ['KeyB', null], label: ['Бомба', 'Bomb'] },
  forge: { keys: ['KeyK', null], label: ['Пиксель-кузница', 'Forge'] },
  cmd: { keys: ['Enter', 'Slash'], label: ['Команда текстом', 'Text command'] },
};
/** rewarded: per placement per day · interstitial: ≥ gap s apart, none in the first `first` s (only at natural breaks) */
export const ADS = { interstitial: { gap: 180, first: 180 }, rewarded: {} };
/** purchases: key → product id in the Yandex console (empty = no shop) */
export const PRODUCTS: Record<string, string> = {};
