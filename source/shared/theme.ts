// 亮暗主題：側邊欄、整理頁、說明頁共用同一個設定（存在這台瀏覽器）。
// 'auto' 跟著系統；在 <html data-theme="light|dark"> 上切換，CSS 依這個屬性換顏色。
export type ThemePref = 'auto' | 'light' | 'dark';
export const THEME_KEY = 'panelTheme';

const media = (): MediaQueryList => matchMedia('(prefers-color-scheme: dark)');

export function resolveTheme(pref: ThemePref, systemDark: boolean): 'light' | 'dark' {
  return pref === 'auto' ? (systemDark ? 'dark' : 'light') : pref;
}

export function parseThemePref(v: unknown): ThemePref {
  return v === 'light' || v === 'dark' ? v : 'auto';
}

let current: ThemePref = 'auto';

function apply(): void {
  const t = resolveTheme(current, media().matches);
  document.documentElement.dataset.theme = t;
  document.documentElement.style.colorScheme = t;
}

export function getThemePref(): ThemePref { return current; }

export async function setThemePref(pref: ThemePref): Promise<void> {
  current = pref;
  apply();
  await chrome.storage.local.set({ [THEME_KEY]: pref });
}

/** 頁面一開就呼叫：套用設定，並跟著系統切換、跟著其他頁面（例如側邊欄改了設定）同步 */
export async function initTheme(onChange?: (pref: ThemePref) => void): Promise<void> {
  current = parseThemePref((await chrome.storage.local.get(THEME_KEY))[THEME_KEY]);
  apply();
  media().addEventListener('change', apply);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(THEME_KEY in changes)) return;
    current = parseThemePref(changes[THEME_KEY].newValue);
    apply();
    onChange?.(current);
  });
}
