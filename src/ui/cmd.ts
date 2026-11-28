// Строка команд: Enter открывает, пишешь как говоришь («посади 3 морковки», «создай дракона», «иди в шахту»).
import { css } from './style';
export function openCmd(onRun: (t: string) => void, onClose: () => void) {
  css(); if (document.getElementById('vf-cmd')) return;
  const el = document.createElement('form'); el.id = 'vf-cmd'; el.autocomplete = 'off';
  el.innerHTML = '<input placeholder="Команда: посади 3 морковки · полей всё · создай дракона · иди в шахту · помощь" maxlength="140"><button class="go" style="background:#f2cd5c;border:2px solid #1a1420;border-radius:6px;font:800 14px system-ui;padding:0 12px">OK</button>';
  document.body.appendChild(el); const inp = el.querySelector('input')!;
  const close = () => { el.remove(); onClose(); };
  el.onsubmit = (e) => { e.preventDefault(); const t = inp.value.trim(); close(); if (t) onRun(t); };
  inp.addEventListener('keydown', (e) => { if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } });
  inp.addEventListener('blur', () => setTimeout(() => document.getElementById('vf-cmd') && close(), 150));
  setTimeout(() => inp.focus(), 20);
}
