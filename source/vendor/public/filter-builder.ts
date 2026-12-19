// 「篩選」小視窗：把常用的搜尋條件做成按鈕，選好按「套用」就寫回搜尋框（網站與擴充共用）。
// 條件語法見 query.ts；這裡只負責「選項 ↔ 條件字串」，比對仍由 parseQuery／matchesConditions 做。
import { parseQuery } from './query';

/** 一句網站條件：「[網站] 的帳號 [還在／已失效／沒有]」；多句要同時符合 */
export type SiteMode = 'alive' | 'dead' | 'none';
export interface SiteRule { site: string; mode: SiteMode }
export interface FilterSelection {
  /** 我的分類名稱（空白已去掉），多選＝其中任一 */
  lists: string[];
  /** 類型 id（artist／coser…／none＝未標示），多選＝其中任一 */
  types: string[];
  /** 二創作品名（空＝不限） */
  work: string;
  rules: SiteRule[];
  /** 0＝不限 */
  changedDays: number;
  addedDays: number;
  claimed: '' | 'yes' | 'no';
  archive: boolean;
  /** ''＝不限 */
  avatar: '' | 'has' | 'none';
}

/** 網站條件用的寫法（query.ts 的 normSite 認得）與顯示名稱 */
export const SITE_OPTIONS: [string, string][] = [
  ['x', 'X'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['pixiv', 'Pixiv'], ['plurk', 'Plurk'],
  ['threads', 'Threads'], ['bluesky', 'Bluesky'], ['youtube', 'YouTube'], ['巴哈', '巴哈姆特'], ['fanbox', 'FANBOX'],
  ['booth', 'BOOTH'], ['patreon', 'Patreon'], ['twitch', 'Twitch'], ['tiktok', 'TikTok'],
];
/** 條件句左側色條用的網站代表色（太暗的黑色改深灰，深色底才看得見） */
const SITE_COLORS: Record<string, string> = {
  x: '#5b6472', facebook: '#1877f2', instagram: '#e4405f', pixiv: '#0096fa', plurk: '#ff574d', threads: '#5b6472',
  bluesky: '#1185fe', youtube: '#ff0000', 巴哈: '#00b4d8', fanbox: '#e0b100', booth: '#fc4d50', patreon: '#ff424d',
  twitch: '#9146ff', tiktok: '#ee1d52',
};
export const MODE_OPTIONS: [SiteMode, string][] = [['alive', '還在'], ['dead', '已失效'], ['none', '沒有']];
export const TYPE_OPTIONS: [string, string][] = [['artist', '繪師'], ['coser', 'Coser'], ['vtuber', 'Vtuber'], ['craft', '手工藝／模型'], ['group', '團體'], ['other', '其他'], ['none', '未標示']];
const TYPE_ID: Record<string, string> = { unlabeled: 'none' };
export const DAY_OPTIONS: [number, string][] = [[0, '不限'], [7, '7 天內'], [30, '30 天內']];

const siteKey = (v: string): string | null => {
  const l = v.toLowerCase();
  const alias: Record<string, string> = { twitter: 'x', 推特: 'x', fb: 'facebook', 臉書: 'facebook', ig: 'instagram', 噗浪: 'plurk', 巴哈姆特: '巴哈', bahamut: '巴哈' };
  const k = alias[l] ?? l;
  return SITE_OPTIONS.some(([key]) => key === k) ? k : null;
};

export const emptySelection = (): FilterSelection => ({ lists: [], types: [], work: '', rules: [], changedDays: 0, addedDays: 0, claimed: '', archive: false, avatar: '' });

/** 常用組合：一鍵套用（會換掉小視窗管的條件，搜尋文字與其他條件保留） */
export const PRESETS: { label: string; sel: Partial<FilterSelection>; extra?: string[] }[] = [
  { label: 'X 沒了、還有別的帳號', sel: { rules: [{ site: 'x', mode: 'dead' }] }, extra: ['state:partial'] },
  { label: 'FB 沒了、還有別的帳號', sel: { rules: [{ site: 'facebook', mode: 'dead' }] }, extra: ['state:partial'] },
  { label: '全部失聯、待尋找', sel: {}, extra: ['state:lost'] },
  { label: '最近 7 天有變化', sel: { changedDays: 7 } },
  { label: '最近 30 天加入', sel: { addedDays: 30 } },
  { label: '本人認領', sel: { claimed: 'yes' } },
];

/** 搜尋框目前的內容 → 小視窗狀態。認不得的條件原樣留在 rest（例如 state:lost、event:ff47） */
export function selectionFromQuery(input: string): { text: string; sel: FilterSelection; rest: string[] } {
  const sel = emptySelection();
  const rest: string[] = [];
  const words: string[] = [];
  for (const token of input.split(/\s+/).filter(Boolean)) {
    const one = parseQuery(token);
    if (one.errors.length) { rest.push(token); continue; }
    if (one.text) { words.push(token); continue; }
    const single = (c: { values: string[]; negate: boolean }[], negate: boolean): string | null =>
      c.length === 1 && c[0].negate === negate && c[0].values.length === 1 ? siteKey(c[0].values[0]) : null;
    const alive = single(one.alive, false);
    const dead = single(one.dead, false);
    const none = single(one.sites, true);
    const site = alive ?? dead ?? none;
    if (site) { sel.rules = [...sel.rules, { site, mode: alive ? 'alive' : dead ? 'dead' : 'none' }]; continue; }
    if (one.lists.length === 1 && !one.lists[0].negate && sel.lists.length === 0) { sel.lists = one.lists[0].values; continue; }
    if (one.types.length === 1 && !one.types[0].negate && sel.types.length === 0) { sel.types = one.types[0].values.map(v => TYPE_ID[v] ?? v); continue; }
    if (one.works.length === 1 && !one.works[0].negate && one.works[0].values.length === 1 && !sel.work) { sel.work = one.works[0].values[0]; continue; }
    if (one.changedDays.length === 1 && !sel.changedDays) { sel.changedDays = one.changedDays[0]; continue; }
    if (one.addedDays.length === 1 && !sel.addedDays) { sel.addedDays = one.addedDays[0]; continue; }
    if (one.claimed.length === 1 && !sel.claimed) { sel.claimed = one.claimed[0] ? 'yes' : 'no'; continue; }
    if (one.archive.length === 1 && one.archive[0] && !sel.archive) { sel.archive = true; continue; }
    if (one.avatars.length === 1 && !sel.avatar) { sel.avatar = one.avatars[0]; continue; }
    rest.push(token);
  }
  return { text: words.join(' '), sel, rest };
}

/** 小視窗狀態 → 條件字串；每個條件都要同時符合 */
export function queryFromSelection(text: string, sel: FilterSelection, rest: string[] = []): string {
  const parts: string[] = [];
  if (text.trim()) parts.push(text.trim());
  if (sel.lists.length) parts.push(`list:${sel.lists.join('|')}`);
  if (sel.types.length) parts.push(`type:${sel.types.join('|')}`);
  // 作品名裡的空白會把條件切開；比對時本來就忽略空白，所以直接拿掉
  if (sel.work.trim()) parts.push(`work:${sel.work.replace(/\s+/g, '')}`);
  for (const r of sel.rules) parts.push(r.mode === 'alive' ? `alive:${r.site}` : r.mode === 'dead' ? `dead:${r.site}` : `-site:${r.site}`);
  if (sel.changedDays) parts.push(`changed:${sel.changedDays}`);
  if (sel.addedDays) parts.push(`added:${sel.addedDays}`);
  if (sel.claimed) parts.push(`claimed:${sel.claimed}`);
  if (sel.archive) parts.push('archive:yes');
  if (sel.avatar) parts.push(`avatar:${sel.avatar}`);
  return [...parts, ...rest].join(' ');
}

export interface FilterPopoverOptions {
  /** 套用後通知呼叫端重新搜尋 */
  onApply: () => void;
  /** 能不能用「有最後樣貌」（要登入） */
  archive?: boolean;
  /** 我的分類名稱（登入才有；空＝不顯示這一排） */
  lists?: string[];
}

const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function seg<T>(options: [T, string][], get: () => T, set: (v: T) => void): HTMLElement {
  const row = mk('div', 'fb-seg');
  const btns = options.map(([v, label]) => {
    const b = mk('button', 'fb-chip', label);
    b.type = 'button';
    b.dataset.v = String(v);
    b.addEventListener('click', () => { set(v); paint(); });
    return { b, v };
  });
  const paint = (): void => btns.forEach(({ b, v }) => b.setAttribute('aria-pressed', String(get() === v)));
  paint();
  row.append(...btns.map(x => x.b));
  (row as HTMLElement & { repaint?: () => void }).repaint = paint;
  return row;
}

/** 多選的一排按鈕 */
function seg2<T>(options: [T, string][], isOn: (v: T) => boolean, toggle: (v: T) => void): HTMLElement {
  const row = mk('div', 'fb-seg');
  for (const [v, label] of options) {
    const b = mk('button', 'fb-chip', label);
    b.type = 'button';
    const paint = (): void => { b.setAttribute('aria-pressed', String(isOn(v))); };
    b.addEventListener('click', () => { toggle(v); paint(); });
    paint();
    row.appendChild(b);
  }
  return row;
}

/** 在 anchor 下方開小視窗。常用組合按了直接套用；其餘調好按「套用」。再按 anchor、點外面或 Esc 就關（不套用） */
/** 目前開著的小視窗的「不套用、關掉」 */
let cancelOpen: (() => void) | null = null;

export function toggleFilterPopover(anchor: HTMLElement, input: HTMLInputElement, opts: FilterPopoverOptions): void {
  const existing = document.querySelector('.fb-pop');
  if (existing) { cancelOpen?.(); return; }
  const parsed = selectionFromQuery(input.value);
  let sel = parsed.sel;
  let rest = parsed.rest;
  const pop = mk('div', 'fb-pop');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', '篩選條件');

  const original = input.value;
  // 視窗裡每改一次，搜尋欄的條件文字就跟著改（還沒搜尋）；沒按套用就關掉時改回原本的文字
  const sync = (): void => { input.value = queryFromSelection(parsed.text, sel, rest); };
  const apply = (): void => {
    sync();
    close();
    opts.onApply();
  };

  // 視窗內容；「清除」後整個重畫
  const build = (): void => {
  pop.textContent = '';
    // 0. 我的分類（登入才有）
    const listNames = (opts.lists ?? []).map(n => n.replace(/\s+/g, ''));
    for (const n of sel.lists) if (!listNames.some(x => x.toLowerCase() === n.toLowerCase())) listNames.push(n);
    if (listNames.length) {
      pop.appendChild(mk('div', 'fb-title', '我的收藏'));
      const has = (v: string): boolean => sel.lists.some(x => x.toLowerCase() === v.toLowerCase());
      pop.appendChild(seg2(listNames.map(n => [n, n] as [string, string]), has, v => {
        sel = { ...sel, lists: has(v) ? sel.lists.filter(x => x.toLowerCase() !== v.toLowerCase()) : [...sel.lists, v] };
      }));
    }

    // 1. 常用組合
    pop.appendChild(mk('div', 'fb-title', '常用組合'));
    const presets = mk('div', 'fb-row');
    for (const p of PRESETS) {
      const b = mk('button', 'fb-chip fb-preset', p.label);
      b.type = 'button';
      b.addEventListener('click', () => {
        sel = { ...emptySelection(), ...p.sel };
        // 組合自帶的 state: 等條件換掉舊的同類條件
        rest = [...rest.filter(t => !/^-?(state|status|狀態):/i.test(t)), ...(p.extra ?? [])];
        apply();
      });
      presets.appendChild(b);
    }
    pop.appendChild(presets);

    // 2. 類型
    pop.appendChild(mk('div', 'fb-title', '類型（任一）'));
    pop.appendChild(seg2(TYPE_OPTIONS, v => sel.types.includes(v), v => {
      sel = { ...sel, types: sel.types.includes(v) ? sel.types.filter(x => x !== v) : [...sel.types, v] };
    }));

    // 3. 網站條件（一句一句）
    pop.appendChild(mk('div', 'fb-title', '網站帳號'));
    const rulesBox = mk('div', 'fb-rules');
    const paintRules = (): void => {
      rulesBox.textContent = '';
      sel.rules.forEach((r, i) => {
        const row = mk('div', 'fb-rule');
        const pick = mk('select', 'fb-select');
        pick.setAttribute('aria-label', `第 ${i + 1} 句的網站`);
        for (const [k, label] of SITE_OPTIONS) {
          const o = mk('option', undefined, label);
          o.value = k;
          pick.appendChild(o);
        }
        pick.value = r.site;
        row.style.setProperty('--site', SITE_COLORS[r.site] ?? '#8a93a3');
        pick.addEventListener('change', () => { sel = { ...sel, rules: sel.rules.map((x, j) => (j === i ? { ...x, site: pick.value } : x)) }; row.style.setProperty('--site', SITE_COLORS[pick.value] ?? '#8a93a3'); });
        row.dataset.mode = r.mode;
        const mode = seg(MODE_OPTIONS, () => sel.rules[i]?.mode, v => { sel = { ...sel, rules: sel.rules.map((x, j) => (j === i ? { ...x, mode: v } : x)) }; row.dataset.mode = v; });
        const del = mk('button', 'fb-del', '✕');
        del.type = 'button';
        del.setAttribute('aria-label', '刪掉這一句');
        del.addEventListener('click', () => { sel = { ...sel, rules: sel.rules.filter((_, j) => j !== i) }; paintRules(); });
        row.append(pick, mk('span', 'fb-word', '的帳號'), mode, del);
        rulesBox.appendChild(row);
      });
      const add = mk('button', 'fb-add', sel.rules.length ? '＋ 而且…' : '＋ 加一句網站條件');
      add.type = 'button';
      add.addEventListener('click', () => {
        const used = new Set(sel.rules.map(r => r.site));
        const next = SITE_OPTIONS.find(([k]) => !used.has(k))?.[0] ?? 'x';
        sel = { ...sel, rules: [...sel.rules, { site: next, mode: sel.rules.length ? 'alive' : 'dead' }] };
        paintRules();
      });
      rulesBox.appendChild(add);
    };
    paintRules();
    pop.appendChild(rulesBox);

    // 4. 其他條件
    const more = mk('div', 'fb-grid');
    const line = (label: string, ctl: HTMLElement): void => { more.append(mk('div', 'fb-label', label), ctl); };
    line('最近有變化', seg(DAY_OPTIONS, () => sel.changedDays, v => { sel = { ...sel, changedDays: v }; }));
    line('最近加入', seg(DAY_OPTIONS, () => sel.addedDays, v => { sel = { ...sel, addedDays: v }; }));
    line('本人認領', seg([['', '不限'], ['yes', '已認領'], ['no', '未認領']] as ['' | 'yes' | 'no', string][], () => sel.claimed, v => { sel = { ...sel, claimed: v }; }));
    line('頭像', seg([['', '不限'], ['has', '有頭像'], ['none', '沒有頭像']] as ['' | 'has' | 'none', string][], () => sel.avatar, v => { sel = { ...sel, avatar: v }; }));
    if (opts.archive) line('最後樣貌', seg([[false, '不限'], [true, '有存檔可看']] as [boolean, string][], () => sel.archive, v => { sel = { ...sel, archive: v }; }));
    pop.appendChild(more);

    const foot = mk('div', 'fb-foot');
    const clear = mk('button', 'fb-clear', '清除');
    clear.type = 'button';
    clear.addEventListener('click', () => {
      // 只清空視窗裡的選擇，要按「套用」才生效
      sel = emptySelection();
      rest = rest.filter(t => !/^-?(state|status|狀態):/i.test(t));
      build();
      pop.querySelector<HTMLButtonElement>('.fb-apply')?.focus();
    });
    const go = mk('button', 'fb-apply', '套用');
    go.type = 'button';
    go.addEventListener('click', apply);
    foot.append(clear, go);
    pop.appendChild(foot);
  };
  build();

  const close = (): void => {
    if (cancelOpen === cancel) cancelOpen = null;
    pop.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', outside, true);
    document.removeEventListener('keydown', esc, true);
  };
  const cancel = (): void => { input.value = original; close(); };
  cancelOpen = cancel;
  const outside = (e: MouseEvent): void => { if (!pop.contains(e.target as Node) && !anchor.contains(e.target as Node)) cancel(); };
  const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape') { cancel(); anchor.focus(); } };
  // 子元素的處理先跑（sel 已更新），冒泡到這裡再同步搜尋欄
  for (const ev of ['click', 'change', 'input']) pop.addEventListener(ev, () => { if (pop.isConnected) sync(); });
  document.addEventListener('mousedown', outside, true);
  document.addEventListener('keydown', esc, true);

  anchor.setAttribute('aria-expanded', 'true');
  anchor.insertAdjacentElement('afterend', pop);
}

/** 篩選小視窗的樣式：網站與擴充都直接注入，不必各自維護一份 CSS */
export const FILTER_POPOVER_CSS = `
.fb-pop { position: absolute; z-index: 60; top: calc(100% + 6px); right: 0; width: min(440px, calc(100vw - 1.5rem)); max-height: 75vh; overflow: auto; padding: 0.9rem; border-radius: 12px; background: var(--fb-bg, #fff); color: var(--fb-fg, #1f2430); border: 1px solid var(--fb-line, #d7dce3); box-shadow: 0 12px 32px rgba(0,0,0,0.15); text-align: left; font-size: 0.9rem; }
.fb-title { font-size: 0.78rem; font-weight: 700; opacity: 0.7; margin: 0.9rem 0 0.4rem; }
.fb-title:first-child { margin-top: 0; }
.fb-row, .fb-seg { display: flex; flex-wrap: wrap; gap: 0.3rem; }
.fb-chip { font: inherit; font-size: 0.82rem; padding: 0.25rem 0.65rem; border-radius: 999px; border: 1px solid var(--fb-line, #d7dce3); background: transparent; color: inherit; cursor: pointer; white-space: nowrap; }
.fb-chip[aria-pressed="true"] { background: var(--fb-accent, #1a6fe0); border-color: var(--fb-accent, #1a6fe0); color: #fff; }
.fb-preset:hover { border-color: var(--fb-accent, #1a6fe0); }
.fb-rules { display: flex; flex-direction: column; gap: 0.4rem; }
.fb-rule { display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; padding: 0.4rem 0.5rem; border: 1px solid var(--fb-line, #d7dce3); border-radius: 10px; }
.fb-select { font: inherit; font-size: 0.85rem; padding: 0.2rem 0.4rem; border-radius: 8px; border: 1px solid var(--fb-line, #d7dce3); background: var(--fb-bg, #fff); color: inherit; }
.fb-word { font-size: 0.82rem; opacity: 0.75; }
.fb-rule { border-left-width: 4px; }
.fb-rule { border-left-color: var(--site, #8a93a3); background: color-mix(in srgb, var(--site, #8a93a3) 8%, transparent); }
.fb-rule .fb-select { border-color: var(--site, #8a93a3); }
.fb-rule .fb-chip[data-v="alive"][aria-pressed="true"] { background: #1f9d55; border-color: #1f9d55; }
.fb-rule .fb-chip[data-v="dead"][aria-pressed="true"] { background: #d64545; border-color: #d64545; }
.fb-rule .fb-chip[data-v="none"][aria-pressed="true"] { background: #6b7383; border-color: #6b7383; }
.fb-del { margin-left: auto; font: inherit; border: none; background: none; color: inherit; opacity: 0.6; cursor: pointer; padding: 0.1rem 0.35rem; }
.fb-del:hover { opacity: 1; }
.fb-add { align-self: flex-start; font: inherit; font-size: 0.82rem; padding: 0.25rem 0.7rem; border-radius: 999px; border: 1px dashed var(--fb-line, #d7dce3); background: none; color: inherit; cursor: pointer; }
.fb-input { width: 100%; font: inherit; font-size: 0.88rem; padding: 0.35rem 0.6rem; border-radius: 8px; border: 1px solid var(--fb-line, #d7dce3); background: transparent; color: inherit; }
.fb-grid { display: grid; grid-template-columns: auto 1fr; gap: 0.45rem 0.8rem; align-items: center; margin-top: 0.9rem; padding-top: 0.8rem; border-top: 1px solid var(--fb-line, #d7dce3); }
.fb-label { font-size: 0.82rem; opacity: 0.75; white-space: nowrap; }
.fb-foot { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 0.9rem; padding-top: 0.7rem; border-top: 1px solid var(--fb-line, #d7dce3); }
.fb-clear, .fb-apply { font: inherit; font-size: 0.88rem; padding: 0.4rem 0.9rem; border-radius: 8px; cursor: pointer; border: 1px solid var(--fb-line, #d7dce3); background: transparent; color: inherit; }
.fb-apply { background: var(--fb-accent, #1a6fe0); border-color: var(--fb-accent, #1a6fe0); color: #fff; font-weight: 700; }
`;

export function injectFilterCss(): void {
  if (document.getElementById('fb-css')) return;
  const style = document.createElement('style');
  style.id = 'fb-css';
  style.textContent = FILTER_POPOVER_CSS;
  document.head.appendChild(style);
}
