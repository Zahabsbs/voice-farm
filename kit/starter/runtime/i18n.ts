// RU/EN strings. Every visible string is a [ru, en] pair. t('key', { n: 5 }) → current language; '{act:jump}' → the bound key name.
// The starter's own UI strings live in BASE; a game adds its own with addStrings({ ... }) (later keys win).
export type Lang = 'ru' | 'en';
export type Tr = [string, string];
let lang: Lang = 'ru';
let keyName: (action: string) => string = (a) => a;
const S: Record<string, Tr> = {};
export function setLang(l: Lang) { lang = l === 'en' ? 'en' : 'ru'; }
export function getLang(): Lang { return lang; }
export function setKeyResolver(f: (a: string) => string) { keyName = f; }
export function addStrings(o: Record<string, Tr>) { Object.assign(S, o); }
const fill = (s: string, v?: Record<string, any>) => s.replace(/\{(\w+)(?::(\w+))?\}/g, (m, a, b) => a === 'act' && b ? keyName(b) : v && v[a] !== undefined ? String(v[a]) : m);
/** a [ru, en] pair (or a plain string) → current language */
export function L(p: Tr | string, v?: Record<string, any>): string { return typeof p === 'string' ? fill(p, v) : fill(p[lang === 'en' ? 1 : 0] || p[0], v); }
/** registered string by key (unknown key → the key itself, so a missing string is visible, never a crash) */
export function t(key: string, v?: Record<string, any>): string { const p = S[key]; return p ? L(p, v) : key; }
export function hasString(key: string) { return !!S[key]; }
/** every registered string (tests: glyph coverage in both languages) */
export function allStrings(): Record<string, Tr> { return { ...S }; }
export const RU_LANGS = /^(ru|be|kk|uk|uz|ky|tt)$/;

addStrings({
  m_continue: ['Продолжить', 'Continue'], m_new: ['Новая игра', 'New game'], m_settings: ['Настройки', 'Settings'], m_keys: ['Клавиши', 'Controls'],
  m_full: ['Полный экран', 'Fullscreen'], m_about: ['Об игре', 'About'], m_menu: ['В главное меню', 'Main menu'], m_resume: ['Продолжить', 'Resume'],
  m_lan: ['Игра по сети', 'LAN game'], m_overwrite: ['Сохранение будет перезаписано. Начать заново?', 'Your save will be overwritten. Start over?'],
  pause: ['Пауза', 'Paused'], yes: ['Да', 'Yes'], no: ['Нет', 'No'], ok: ['OK', 'OK'], close: ['Закрыть', 'Close'], back: ['Назад', 'Back'],
  s_master: ['Громкость', 'Volume'], s_music: ['Музыка', 'Music'], s_sfx: ['Звуки', 'Sounds'], s_lang: ['Язык', 'Language'], s_fps: ['Показывать FPS', 'Show FPS'],
  s_full: ['Полный экран', 'Fullscreen'], s_keys: ['Переназначить клавиши', 'Rebind keys'], on: ['вкл', 'on'], off: ['выкл', 'off'], lang_name: ['Русский', 'English'],
  k_title: ['Клавиши', 'Controls'], k_reset: ['Сбросить по умолчанию', 'Reset to defaults'], k_press: ['Нажми клавишу… (Esc — отмена, Del — очистить)', 'Press a key… (Esc cancels, Del clears)'],
  k_swapped: ['Поменялись местами с «{a}»', 'Swapped with «{a}»'], k_risky: ['Сайт может перехватывать эту клавишу', 'The site may catch this key'],
  k_hint: ['↑↓ выбрать · ←→ слот · Enter изменить', '↑↓ select · ←→ slot · Enter change'],
  a_menu: ['Меню и пауза', 'Menu and pause'], a_close: ['Закрыть окно', 'Close window'], a_fps: ['Счётчик FPS', 'FPS counter'],
  a_up: ['Вверх', 'Up'], a_down: ['Вниз', 'Down'], a_left: ['Влево', 'Left'], a_right: ['Вправо', 'Right'], a_act: ['Действие', 'Action'],
  ad_mark: ['реклама', 'ad'], ad_none: ['Реклама сейчас недоступна', 'No ad available right now'], ad_limit: ['На сегодня всё, приходи завтра', 'That is all for today, come back tomorrow'],
});
