'use strict';
// The theme picked on this computer (system, light or dark). Loaded before the
// page is drawn, so a dark page never flashes white first.
const THEMES = ['system', 'light', 'dark'];
function theme() {
  try { const t = localStorage.getItem('ghr-theme'); return THEMES.includes(t) ? t : 'system'; } catch { return 'system'; }
}
function setTheme(t) {
  try { localStorage.setItem('ghr-theme', t); } catch { /* private window: this page only */ }
  document.documentElement.dataset.theme = t;
}
document.documentElement.dataset.theme = theme();
