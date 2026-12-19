// 側邊欄的個人化：文字大小（整個側邊欄一起縮放）、亮暗主題，存在這台瀏覽器。
import { initTheme, setThemePref, getThemePref, type ThemePref } from '../shared/theme';
// 頭部 ⚙ 打開設定列；在側邊欄裡按住 Ctrl 滾滾輪（或觸控板捏合）也能調。
const KEY = 'panelScale';
const MIN = 70;
const MAX = 160;
const STEP = 10;

let scale = 100;

const clamp = (n: number): number => Math.min(MAX, Math.max(MIN, Math.round(n / STEP) * STEP));

function apply(): void {
  // zoom 讓字、間距、按鈕一起縮放；寬度仍跟著側邊欄走
  document.body.style.zoom = scale === 100 ? '' : String(scale / 100);
  const label = document.getElementById('panelScaleValue');
  if (label) label.textContent = `${scale}%`;
}

function setScale(n: number): void {
  const next = clamp(n);
  if (next === scale) return;
  scale = next;
  apply();
  void chrome.storage.local.set({ [KEY]: scale });
}

/** 主題三顆按鈕：亮起的是目前設定 */
function paintTheme(pref: ThemePref): void {
  document.querySelectorAll<HTMLButtonElement>('[data-theme-pref]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themePref === pref)));
}

export async function initPanelPrefs(): Promise<void> {
  await initTheme(paintTheme);
  paintTheme(getThemePref());
  document.querySelectorAll<HTMLButtonElement>('[data-theme-pref]').forEach(b => b.addEventListener('click', () => {
    const pref = b.dataset.themePref as ThemePref;
    paintTheme(pref);
    void setThemePref(pref);
  }));
  const saved = (await chrome.storage.local.get(KEY))[KEY];
  scale = typeof saved === 'number' && Number.isFinite(saved) ? clamp(saved) : 100;
  apply();

  const btn = document.getElementById('btnPanelPrefs');
  const box = document.getElementById('panelPrefs');
  if (btn && box) {
    btn.addEventListener('click', () => {
      box.hidden = !box.hidden;
      btn.setAttribute('aria-pressed', String(!box.hidden));
    });
  }
  document.getElementById('panelScaleDown')?.addEventListener('click', () => setScale(scale - STEP));
  document.getElementById('panelScaleUp')?.addEventListener('click', () => setScale(scale + STEP));
  document.getElementById('panelScaleReset')?.addEventListener('click', () => setScale(100));
  document.getElementById('btnGrantSettings')?.addEventListener('click', () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL('welcome/welcome.html') });
  });

  document.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setScale(scale + (e.deltaY < 0 ? STEP : -STEP));
  }, { passive: false });
}
