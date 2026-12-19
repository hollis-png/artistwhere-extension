// 側邊欄的三個分頁：「這一頁」（原本的新增流程，在 popup.ts）、「搜尋」、「收藏」。
// 搜尋與收藏都只用網站現有的 API（/api/artists 整份清單、/api/lists 系列），用登入的 cookie 呼叫。
import { matchArtist, normalizeUrlKey } from '../vendor/public/search';
import { parseQuery, matchesConditions, hasConditions } from '../vendor/public/query';
import { toggleFilterPopover, injectFilterCss } from '../vendor/public/filter-builder';
import { brandColor } from '../shared/brand-color';
import { isProfilePageUrl } from '../shared/profile-page';
import { displayAvatar } from './avatar-url';
import { renderPrivateSection, searchPrivate, privateCard } from './private-panel';
import { loadPrivateLists, loadPrivate } from './private-store';
import { openPublish } from './publish-ui';
import { loadSiteStatus } from './site-status';
import { siteArtistsToPrivate, urlsToPrivate, privateIntoList, deletePrivateCards, restorePrivateCards } from './private-copy';
import { setDragBubble } from '../shared/drag-bubble';
import { setCardDrag, readCardDrag, droppedUrls, dragKind, type DragSiteArtist } from '../shared/card-drag';

declare const __API_BASE__: string;
const API_BASE = __API_BASE__;

interface PanelAccount { url: string; status: 'alive' | 'dead'; platformName: string; name?: string }
interface PanelArtist { id: string; name: string; avatarUrl: string; aliases?: string[]; types?: string[]; accounts: PanelAccount[] }
interface PanelList { id: string; name: string; isDefault?: boolean; shareToken?: string | null; artistIds: string[] }

type Tab = 'here' | 'search';
const TAB_KEY = 'panelTab';
/** 「按書籤直接加入」的收藏 id（沒設＝我的最愛） */
export const QUICK_LIST_KEY = 'quickListId';
let quickListId: string | null = null;
/** 書籤（☆）會加進的收藏：選了就用它，沒選或已刪除就用「我的最愛」 */
const quickTarget = (): PanelList | undefined => lists.find(l => l.id === quickListId) ?? lists.find(l => l.isDefault);

export { panelToast } from './toast';
import { panelToast } from './toast';
const SEARCH_LIMIT = 30;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const byId = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

// ── 資料：整份繪師清單（約 1.8MB）用訪客版：Cloudflare 有快取、伺服器不用為每個人重算。
// 抓到後放在 storage.session（關掉瀏覽器就清）10 分鐘，側邊欄換頁重讀時不會再下載。
// 代價：自己回報、還在等確認的失效，要等確認後這裡才看得到。分類清單每次切到收藏時重抓（很小）。
const ARTISTS_CACHE_KEY = 'panelArtistsCache';
const ARTISTS_TTL_MS = 10 * 60 * 1000;
let artistsPromise: Promise<PanelArtist[]> | null = null;
async function fetchArtists(): Promise<PanelArtist[]> {
  const cached = (await chrome.storage.session.get(ARTISTS_CACHE_KEY).catch(() => ({})) as Record<string, { at: number; data: PanelArtist[] } | undefined>)[ARTISTS_CACHE_KEY];
  if (cached && Date.now() - cached.at >= 0 && Date.now() - cached.at < ARTISTS_TTL_MS && Array.isArray(cached.data)) return cached.data;
  const r = await fetch(`${API_BASE}/api/artists`, { credentials: 'omit' });
  if (!r.ok) throw new Error(String(r.status));
  const data = (await r.json()) as PanelArtist[];
  await chrome.storage.session.set({ [ARTISTS_CACHE_KEY]: { at: Date.now(), data } }).catch(() => { /* 存不下就下次再抓 */ });
  return data;
}
function loadArtists(): Promise<PanelArtist[]> {
  artistsPromise ??= fetchArtists().catch(err => { artistsPromise = null; throw err; });
  return artistsPromise;
}

let lists: PanelList[] = [];
async function loadLists(): Promise<PanelList[] | 'login'> {
  const r = await fetch(`${API_BASE}/api/lists`, { credentials: 'include' });
  if (r.status === 401) return 'login';
  if (!r.ok) throw new Error(String(r.status));
  lists = (await r.json()) as PanelList[];
  return lists;
}

async function api(path: string, method: string, body?: unknown): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method,
    credentials: 'include',
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
}

async function errorText(r: Response): Promise<string> {
  try { const j = (await r.json()) as { error?: string }; return j.error ?? `失敗（${r.status}）`; } catch { return `失敗（${r.status}）`; }
}

const deadCount = (a: PanelArtist): number => a.accounts.filter(x => x.status === 'dead').length;

// ── 共用的畫面零件 ──
function avatar(a: PanelArtist, size: number): HTMLElement {
  const box = el('div', 'pn-av');
  box.style.width = box.style.height = `${size}px`;
  const initial = el('span', '', [...a.name][0] ?? '?');
  box.appendChild(initial);
  if (a.avatarUrl) {
    const img = el('img');
    img.alt = '';
    img.hidden = true;
    img.addEventListener('load', () => { initial.hidden = true; img.hidden = false; });
    img.addEventListener('error', () => img.remove());
    img.src = displayAvatar(a.avatarUrl, API_BASE);
    box.appendChild(img);
  }
  return box;
}

function statLine(a: PanelArtist): HTMLElement {
  const line = el('div', 'pn-stat');
  const dead = deadCount(a);
  line.appendChild(el('span', 'pn-ok', `● ${a.accounts.length - dead} 存活`));
  if (dead > 0) line.appendChild(el('span', 'pn-bad', `● ${dead} 失效`));
  return line;
}

function linkRows(a: PanelArtist): HTMLElement {
  const box = el('div', 'pn-links');
  for (const acc of a.accounts) {
    const row = el('a', 'pn-ln' + (acc.status === 'dead' ? ' dead' : ''));
    row.href = acc.url;
    row.target = '_blank';
    row.rel = 'noopener noreferrer';
    row.style.borderLeftColor = brandColor(acc.url);
    row.append(
      el('span', 'pn-p', acc.platformName),
      el('span', 'pn-u', acc.name ?? acc.url.replace(/^https?:\/\/(www\.)?/, '')),
      el('span', 'pn-s ' + (acc.status === 'dead' ? 'pn-bad' : 'pn-ok'), acc.status === 'dead' ? '失效' : '存活'),
    );
    box.appendChild(row);
  }
  return box;
}

// 每個清單一顆開關鈕：亮＝這位在清單裡
function listChips(artistId: string, onChange?: () => void): HTMLElement {
  const row = el('div', 'pn-row');
  for (const l of lists) {
    const btn = el('button', 'list-btn');
    btn.type = 'button';
    const on = (): boolean => l.artistIds.includes(artistId);
    const paint = (): void => { btn.setAttribute('aria-pressed', String(on())); btn.textContent = `${on() ? '★' : '☆'} ${l.name}`; };
    paint();
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      const adding = !on();
      btn.disabled = true;
      try {
        const r = await api(`/api/lists/${encodeURIComponent(l.id)}/artists/${encodeURIComponent(artistId)}`, adding ? 'PUT' : 'DELETE');
        if (r.ok) l.artistIds = adding ? [...l.artistIds, artistId] : l.artistIds.filter(x => x !== artistId);
      } catch { /* 失敗就維持原樣，可再按一次 */ }
      btn.disabled = false;
      paint();
      onChange?.();
    });
    row.appendChild(btn);
  }
  return row;
}

function siteButton(artistId: string): HTMLAnchorElement {
  const a = el('a', 'btn secondary pn-small', '在網站上開啟');
  a.href = `${API_BASE}/a/${encodeURIComponent(artistId)}`;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

function message(box: HTMLElement, text: string, login = false): void {
  box.textContent = '';
  const m = el('div', 'pn-msg', text);
  if (login) {
    const a = el('a', 'btn primary pn-small', '前往登入');
    a.href = API_BASE;
    a.target = '_blank';
    a.rel = 'noopener';
    m.append(el('br'), a);
  }
  box.appendChild(m);
}

// ── 搜尋 ──
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let expandedId: string | null = null;

// 搜尋框可混入條件語法（state:lost site:x …，與網站相同）；文字部分照舊比對名稱、別名、網址
function matchAll(all: PanelArtist[], q: string): PanelArtist[] {
  const parsed = parseQuery(q);
  const text = parsed.text.trim();
  const cond = hasConditions(parsed);
  const listsOf = (id: string): string[] => lists.filter(l => l.artistIds.includes(id)).map(l => l.name);
  return all.filter(a =>
    (!text || matchArtist(a, text).matched) &&
    (!cond || matchesConditions({ ...a, lists: listsOf(a.id) }, parsed)));
}

function rankResults(found: PanelArtist[], q: string): PanelArtist[] {
  const needle = parseQuery(q).text.trim().toLowerCase();
  return [...found]
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(needle)) - Number(!b.name.toLowerCase().startsWith(needle)))
    .slice(0, SEARCH_LIMIT);
}

async function runSearch(): Promise<void> {
  const box = byId('pnResults');
  const hint = byId('pnSearchHint');
  const q = (byId('pnQuery') as HTMLInputElement).value;
  const mine = mode === 'local' ? await searchPrivate(q).catch(() => []) : [];
  const myLists = await loadPrivateLists().catch(() => []);
  privateKeys = new Set((await loadPrivate().catch(() => [])).flatMap(c => c.links.map(l => normalizeUrlKey(l.url))));
  const paintMine = (): void => {
    if (mine.length === 0) return;
    box.appendChild(el('div', 'pn-group-label', `🔒 我的私人卡片（${mine.length}）`));
    for (const c of mine) box.appendChild(privateCard(c, () => void runSearch(), myLists));
    box.appendChild(el('div', 'pn-group-label', '網站上的繪師'));
  };
  let all: PanelArtist[];
  try { all = await loadArtists(); } catch (err) {
    message(box, `讀取網站資料失敗：${(err as Error).message}`);
    paintMine();
    return;
  }
  if (lists.length === 0) await loadLists().catch(() => 'login');
  paintListBar(q);
  const matched = matchAll(all, q);
  const found = rankResults(matched, q);
  const total = matched.length;
  const errs = parseQuery(q).errors;
  const mineText = mine.length ? `，另有 ${mine.length} 張私人卡片` : '';
  hint.textContent = total > found.length ? `網站上共 ${total} 位，只列前 ${found.length} 位，請打更精確的字${mineText}` : `網站上共 ${total} 位${mineText}`;
  if (errs.length) hint.textContent = errs.join('；');
  box.textContent = '';
  paintMine();
  for (const a of found) box.appendChild(searchCard(a));
}

// 私人卡片裡已有的連結（正規化後）：網站繪師卡片上標「已存」，避免重複存
let privateKeys = new Set<string>();
const inPrivate = (a: PanelArtist): boolean => a.accounts.some(x => privateKeys.has(normalizeUrlKey(x.url)));

/** 拖曳和複製用：網站繪師的精簡資料，頭像補成完整網址 */
function dragArtist(a: PanelArtist): DragSiteArtist {
  return {
    id: a.id, name: a.name, accounts: a.accounts, ...(a.types?.length ? { types: a.types } : {}),
    ...(a.avatarUrl ? { avatarUrl: a.avatarUrl.startsWith('/') ? API_BASE + a.avatarUrl : a.avatarUrl } : {}),
  };
}

/** 把網站上的繪師複製成私人卡片（只存還在的連結）。有相同連結的私人卡片就併進去 */
async function copyToPrivate(a: PanelArtist): Promise<void> {
  const r = await siteArtistsToPrivate([dragArtist(a)]);
  for (const x of a.accounts) privateKeys.add(normalizeUrlKey(x.url));
  panelToast(r.merged ? `已併入私人卡片「${r.names[0]}」` : `已存成私人卡片：${a.name}`);
}

function privateButton(a: PanelArtist, onDone: () => void): HTMLButtonElement {
  const saved = inPrivate(a);
  const b = el('button', 'list-btn pn-star', saved ? '🔒 已存' : '🔒 ＋私人');
  b.type = 'button';
  b.title = saved ? '你的私人卡片已有這位（再按一次會把網站上的新連結補進去）' : '複製成私人卡片，只存在這台電腦';
  b.setAttribute('aria-pressed', String(saved));
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await copyToPrivate(a); } catch (err) { panelToast(`存不進去：${(err as Error).message}`); }
    b.disabled = false;
    onDone();
  });
  return b;
}

function searchCard(a: PanelArtist): HTMLElement {
  const card = el('div', 'pn-card pn-click');
  // 可以拖到下方出現的收藏、私人收藏夾，或拖到旁邊分頁的整理頁
  card.draggable = true;
  card.addEventListener('dragstart', e => {
    setCardDrag(e.dataTransfer, { kind: 'site', artists: [dragArtist(a)] });
    setDragBubble(e.dataTransfer, a.name, card.querySelector('img')?.src);
    card.classList.add('pn-dragging');
  });
  card.addEventListener('dragend', () => card.classList.remove('pn-dragging'));
  const open = expandedId === a.id;
  card.setAttribute('role', 'button');
  card.tabIndex = 0;
  card.setAttribute('aria-expanded', String(open));
  const head = el('div', 'pn-head');
  const title = el('div', 'pn-title');
  title.append(el('div', 'pn-name', a.name), statLine(a));
  head.append(avatar(a, 40), title);
  // 私人模式：卡片右上是「存成私人卡片」，網站收藏用不到
  if (mode === 'local') head.appendChild(privateButton(a, () => { void runSearch(); }));
  const fav = mode === 'local' ? undefined : quickTarget();
  if (fav) {
    const star = el('button', 'list-btn pn-star');
    star.type = 'button';
    const paint = (): void => {
      const on = fav.artistIds.includes(a.id);
      star.setAttribute('aria-pressed', String(on));
      star.textContent = `${on ? '★' : '☆'} ${fav.name}`;
      star.title = on ? `從「${fav.name}」移除` : `加入「${fav.name}」`;
    };
    paint();
    star.addEventListener('click', async e => {
      e.stopPropagation();
      const adding = !fav.artistIds.includes(a.id);
      star.disabled = true;
      try {
        const r = await api(`/api/lists/${encodeURIComponent(fav.id)}/artists/${encodeURIComponent(a.id)}`, adding ? 'PUT' : 'DELETE');
        if (r.ok) {
          fav.artistIds = adding ? [...fav.artistIds, a.id] : fav.artistIds.filter(x => x !== a.id);
          panelToast(adding ? `已加入「${fav.name}」：${a.name}` : `已從「${fav.name}」移除：${a.name}`);
        } else panelToast(`沒加成功：${await errorText(r)}`);
      } catch { panelToast('沒加成功：連不上網站'); }
      star.disabled = false;
      paint();
      void refreshFavBadge();
    });
    head.appendChild(star);
  }
  card.appendChild(head);
  if (open) {
    card.classList.add('sel');
    card.appendChild(linkRows(a));
    const actions = el('div', 'pn-row');
    actions.appendChild(siteButton(a.id));
    if (mode === 'site') actions.appendChild(privateButton(a, () => card.replaceWith(searchCard(a))));
    card.append(actions, listChips(a.id, () => void refreshFavBadge()));
  }
  const toggle = (): void => {
    expandedId = open ? null : a.id;
    card.replaceWith(searchCard(a));
  };
  card.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('a, button')) toggle(); });
  card.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); toggle(); } });
  return card;
}

// ── 收藏（瀏覽分頁裡的「★ 收藏」面板與收藏操作列）──
let confirmDeleteId: string | null = null;

// 頭部的「網站／私人」：網站模式只看網站收藏；私人模式只看私人卡片（搜尋時私人卡片排在網站結果前）
type Mode = 'site' | 'local';
let mode: Mode = 'site';
export function setPanelMode(next: Mode): void {
  if (next === mode) return;
  mode = next;
  if (!byId('pnFav').hidden) void renderFav();
  if (current === 'search') void runSearch();
  void refreshFavBadge();
}

const LIST_TOKEN = /^-?(list|lists|分類|收藏|清單):/i;

/** 搜尋框換上（或拿掉）list: 條件並重新搜尋；空字串＝取消 */
function setListFilter(name: string): void {
  const q = byId('pnQuery') as HTMLInputElement;
  const kept = q.value.split(/\s+/).filter(t => t && !LIST_TOKEN.test(t));
  q.value = [...kept, ...(name ? [`list:${name.replace(/\s+/g, '')}`] : [])].join(' ');
  confirmDeleteId = null;
  void runSearch();
}

function toggleFavPop(open = byId('pnFav').hidden): void {
  const pop = byId('pnFav');
  pop.hidden = !open;
  byId('pnFavBtn').setAttribute('aria-expanded', String(open));
  if (open) void renderFav();
}

async function renderFav(): Promise<void> {
  const root = byId('pnFav');
  root.textContent = '';
  if (mode === 'local') { await renderPrivateSection(root); return; }
  let got: PanelList[] | 'login';
  try { got = await loadLists(); } catch (err) { message(root, `讀取收藏失敗：${(err as Error).message}`); return; }
  if (got === 'login') { message(root, '請先在「繪師去哪了」網站登入，才能管理收藏', true); return; }
  let all: PanelArtist[] = [];
  try { all = await loadArtists(); } catch { /* 沒有繪師資料仍可管理收藏名稱，只是看不到失效數 */ }
  const byArtist = new Map(all.map(a => [a.id, a]));
  paintFav(root, byArtist);
}

/** 收藏清單：點一個就只看它（寫成 list: 條件），面板收起 */
function paintFav(box: HTMLElement, byArtist: Map<string, PanelArtist>): void {
  box.textContent = '';
  const active = currentListName()?.toLowerCase();
  for (const l of lists) {
    const members = l.artistIds.map(id => byArtist.get(id)).filter((a): a is PanelArtist => !!a);
    const hurt = members.filter(a => deadCount(a) > 0).length;
    const on = active === l.name.replace(/\s+/g, '').toLowerCase();
    const row = el('button', 'pn-list' + (on ? ' sel' : ''));
    row.type = 'button';
    row.setAttribute('aria-pressed', String(on));
    row.append(el('span', 'pn-list-name', l.name));
    if (hurt > 0) row.append(el('span', 'pn-warn', `${hurt} 人有連結失效`));
    row.append(el('span', 'pn-count', `${l.artistIds.length} 位`));
    row.addEventListener('click', () => { setListFilter(on ? '' : l.name); toggleFavPop(false); });
    box.appendChild(row);
  }
  // 按書籤直接加入：搜尋結果卡片上的 ☆ 會加進這個收藏
  if (lists.length > 0) {
    box.appendChild(el('div', 'pn-group-label', '按 ☆ 直接加入'));
    const row = el('div', 'pn-row pn-quick');
    const target = quickTarget()?.id;
    for (const l of lists) {
      const b = el('button', 'list-btn', l.name);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(target === l.id));
      b.addEventListener('click', async () => {
        quickListId = l.id;
        await chrome.storage.local.set({ [QUICK_LIST_KEY]: l.id });
        panelToast(`之後按 ☆ 會直接加入「${l.name}」`);
        paintFav(box, byArtist);
        if (current === 'search') void runSearch();
      });
      row.appendChild(b);
    }
    box.appendChild(row);
  }
  box.appendChild(newListForm(box, byArtist));
}

/** 搜尋框裡剛好只有一個 list: 條件時，回傳那個收藏名稱 */
function currentListName(q = (byId('pnQuery') as HTMLInputElement).value): string | null {
  const p = parseQuery(q).lists;
  return p.length === 1 && !p[0].negate && p[0].values.length === 1 ? p[0].values[0] : null;
}

/** 只看一個收藏時，結果上方的操作列：分享、改名、刪除、✕ 取消 */
function paintListBar(q: string): void {
  const bar = byId('pnListBar');
  bar.textContent = '';
  const name = mode === 'site' ? currentListName(q) : null;
  const l = name ? lists.find(x => x.name.replace(/\s+/g, '').toLowerCase() === name.toLowerCase()) : undefined;
  bar.hidden = !l;
  if (!l) return;
  const status = el('div', 'pn-hint');
  const top = el('div', 'pn-list-top');
  const title = el('input', 'pn-input pn-list-title') as HTMLInputElement;
  title.value = l.name;
  title.setAttribute('aria-label', '收藏名稱（直接改就是改名）');
  title.disabled = !!l.isDefault;
  if (!l.isDefault) {
    title.addEventListener('change', async () => {
      const next = title.value.trim();
      if (!next || next === l.name) { title.value = l.name; return; }
      const r = await api(`/api/lists/${encodeURIComponent(l.id)}`, 'PATCH', { name: next });
      if (r.ok) { l.name = next; setListFilter(next); } else { title.value = l.name; status.textContent = await errorText(r); }
    });
  }
  const close = el('button', 'pn-link-btn', '✕');
  close.type = 'button';
  close.title = '不看這個收藏';
  close.addEventListener('click', () => setListFilter(''));
  top.append(title, close);

  const tools = el('div', 'pn-row');
  const share = el('button', 'list-btn');
  share.type = 'button';
  const shareUrl = el('div', 'pn-hint');
  const paintShare = (): void => {
    share.setAttribute('aria-pressed', String(!!l.shareToken));
    share.textContent = `分享連結：${l.shareToken ? '開' : '關'}`;
    shareUrl.textContent = l.shareToken ? `${API_BASE}/l/${l.shareToken}` : '';
  };
  paintShare();
  share.addEventListener('click', async () => {
    share.disabled = true;
    const r = await api(`/api/lists/${encodeURIComponent(l.id)}/share`, l.shareToken ? 'DELETE' : 'POST');
    if (r.ok) {
      const j = (await r.json()) as { shareToken?: string };
      l.shareToken = l.shareToken ? null : (j.shareToken ?? null);
    } else status.textContent = await errorText(r);
    share.disabled = false;
    paintShare();
  });
  tools.appendChild(share);
  if (!l.isDefault) {
    // 刪除要按兩次：第一次只把按鈕變成「再按一次確認」，不跳瀏覽器對話框
    const del = el('button', 'pn-link-btn pn-bad', confirmDeleteId === l.id ? '再按一次確認刪除' : '刪除收藏');
    del.type = 'button';
    del.addEventListener('click', async () => {
      if (confirmDeleteId !== l.id) { confirmDeleteId = l.id; paintListBar(q); return; }
      del.disabled = true;
      const r = await api(`/api/lists/${encodeURIComponent(l.id)}`, 'DELETE');
      if (r.ok) { lists = lists.filter(x => x.id !== l.id); setListFilter(''); void refreshFavBadge(); }
      else { del.disabled = false; status.textContent = await errorText(r); }
    });
    tools.appendChild(del);
  }
  bar.append(top, tools, shareUrl, status);
}

function newListForm(box: HTMLElement, byArtist: Map<string, PanelArtist>): HTMLElement {
  const form = el('form', 'pn-new');
  const input = el('input', 'pn-input') as HTMLInputElement;
  input.placeholder = '新收藏名稱';
  input.maxLength = 40;
  input.setAttribute('aria-label', '新收藏名稱');
  const add = el('button', 'btn primary pn-small', '＋ 新增收藏');
  add.type = 'submit';
  const status = el('div', 'pn-hint');
  form.append(input, add, status);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    add.disabled = true;
    const r = await api('/api/lists', 'POST', { name });
    add.disabled = false;
    if (!r.ok) { status.textContent = await errorText(r); return; }
    const created = (await r.json()) as PanelList;
    lists = [...lists, { ...created, artistIds: created.artistIds ?? [] }];
    paintFav(box, byArtist);
  });
  return form;
}

// 收藏分頁上的紅色數字：收藏的繪師裡，有連結失效的人數（同一人在多個分類只算一次）
async function refreshFavBadge(): Promise<void> {
  const badge = byId('pnFavBadge');
  if (mode === 'local') { badge.hidden = true; return; }
  try {
    if (lists.length === 0 && (await loadLists()) === 'login') { badge.hidden = true; return; }
    const all = await loadArtists();
    const ids = new Set(lists.flatMap(l => l.artistIds));
    const n = all.filter(a => ids.has(a.id) && deadCount(a) > 0).length;
    badge.textContent = String(n);
    badge.hidden = n === 0;
  } catch { badge.hidden = true; }
}

// ── 分頁切換 ──
let current: Tab = 'here';
let badgeStarted = false;
let hereStale = false;

function show(tab: Tab): void {
  current = tab;
  for (const t of ['here', 'search'] as const) {
    byId(`pnTab-${t}`).setAttribute('aria-pressed', String(t === tab));
    byId(`pnPanel-${t}`).hidden = t !== tab;
  }
  byId('autoDetect').hidden = tab !== 'here';
  void chrome.storage.local.set({ [TAB_KEY]: tab });
  if (tab === 'here' && hereStale) location.reload();
  if (tab === 'search') { (byId('pnQuery') as HTMLInputElement).focus(); void runSearch(); }
  // 紅色數字要整份清單才算得出來：第一次打開收藏或搜尋才算，只用「這一頁」的人完全不下載
  if (tab !== 'here' && !badgeStarted) { badgeStarted = true; void refreshFavBadge(); }
}

async function activeTabUrl(): Promise<string | null> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab?.url ?? null;
}

// 側邊欄一直開著：換分頁或網址變了，「這一頁」要重讀。正在看「瀏覽」時一律不打斷
function followTabs(): void {
  let lastUrl: string | null = null;
  void activeTabUrl().then(u => { lastUrl = u; });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = (): void => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const u = tab?.url ?? null;
      // 網頁還在載入就先不動，等載入完成的事件再來（太早重讀會問不到網頁資料）
      if (!u || u === lastUrl || tab?.status === 'loading') return;
      lastUrl = u;
      // 正在看「瀏覽」時不跳走：只記下「這一頁」過期了，等使用者自己切回「這一頁」才重讀。
      // 正在看「這一頁」時，切到繪師個人頁才換內容；切到一般網頁保留原本的結果
      if (current === 'here' && isProfilePageUrl(u)) location.reload();
      else hereStale = true;
    }, 400);
  };
  chrome.tabs.onActivated.addListener(check);
  chrome.tabs.onUpdated.addListener((_id, info, tab) => { if (tab.active && (info.url || info.status === 'complete')) check(); });
}

/** 「這位繪師」分頁存了私人卡片後，收藏或搜尋分頁正在顯示的話就重畫 */
export async function refreshPrivateViews(): Promise<void> {
  if (!byId('pnFav').hidden) await renderFav();
  if (current === 'search') await runSearch();
}

// ── 拖曳放置列：拖卡片或網頁連結進側邊欄時，底部出現可以放的目標 ──
let dragDepth = 0;
let dockKind: ReturnType<typeof dragKind> = null;

function dockTarget(label: string, onDrop: (e: DragEvent) => Promise<void>): HTMLElement {
  const t = el('div', 'pn-dock-t', label);
  t.addEventListener('dragover', e => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; t.classList.add('pn-drop'); });
  t.addEventListener('dragleave', () => t.classList.remove('pn-drop'));
  t.addEventListener('drop', e => {
    e.preventDefault();
    e.stopPropagation();
    closeDock();
    onDrop(e).catch(err => panelToast(`沒加成功：${(err as Error).message}`)).finally(() => void refreshPrivateViews());
  });
  return t;
}

/** 放到網站收藏：只有網站繪師可以（私人卡片要先公開） */
async function dropToSiteList(l: PanelList, e: DragEvent): Promise<void> {
  const p = readCardDrag(e.dataTransfer);
  if (p?.kind !== 'site') return;
  let ok = 0;
  for (const a of p.artists) {
    if (l.artistIds.includes(a.id)) { ok++; continue; }
    const r = await api(`/api/lists/${encodeURIComponent(l.id)}/artists/${encodeURIComponent(a.id)}`, 'PUT');
    if (r.ok) { l.artistIds = [...l.artistIds, a.id]; ok++; } else panelToast(`沒加成功：${await errorText(r)}`);
  }
  if (ok) panelToast(`已加入「${l.name}」：${p.artists.map(a => a.name).join('、')}`);
  void refreshFavBadge();
}

/** 放到私人：網站繪師存成私人卡片、網頁連結建新卡、私人卡片放進收藏夾 */
async function dropToPrivate(listId: string | undefined, listName: string | undefined, e: DragEvent): Promise<void> {
  const where = listName ? `「${listName}」` : '私人卡片';
  const p = readCardDrag(e.dataTransfer);
  if (p?.kind === 'site') {
    const r = await siteArtistsToPrivate(p.artists, listId);
    for (const a of p.artists) for (const x of a.accounts) privateKeys.add(normalizeUrlKey(x.url));
    panelToast(`已存到${where}：${r.names.join('、')}${r.merged ? `（${r.merged} 張併入原本的卡）` : ''}`);
  } else if (p?.kind === 'private') {
    if (!listId) return;
    const n = await privateIntoList(p.ids, listId);
    panelToast(n ? `已放進${where}` : `本來就在${where}裡`);
  } else {
    const r = await urlsToPrivate(droppedUrls(e.dataTransfer), listId);
    if (!r) { panelToast('拖進來的不是可用的網址'); return; }
    panelToast(r.merged ? `連結已補進「${r.card.name}」` : `已新增私人卡片「${r.card.name}」，名稱可以點開修改`);
  }
}

/** 拖到垃圾桶：刪除私人卡片。拖放容易誤觸，所以提示上給「復原」 */
async function dropToTrash(e: DragEvent): Promise<void> {
  const p = readCardDrag(e.dataTransfer);
  if (p?.kind !== 'private') return;
  const removed = await deletePrivateCards(p.ids);
  if (!removed.length) return;
  panelToast(`已刪除「${removed.map(c => c.name).join('、')}」`, {
    label: '復原',
    run: () => void restorePrivateCards(removed).then(() => { panelToast('已復原'); void refreshPrivateViews(); }),
  });
}

/** 網址拖進來、網站模式：用網址搜尋網站上有沒有這位 */
function findOnSite(e: DragEvent): Promise<void> {
  const url = droppedUrls(e.dataTransfer)[0];
  if (!url) return Promise.resolve();
  if (current !== 'search') show('search');
  (byId('pnQuery') as HTMLInputElement).value = url;
  void runSearch().then(() => {
    if (byId('pnResults').querySelector('.pn-card')) return;
    const open = el('button', 'btn primary pn-small', '網站上沒有：打開這個頁面偵測 ↗');
    open.type = 'button';
    open.addEventListener('click', () => { void chrome.tabs.create({ url }); hereStale = true; show('here'); });
    byId('pnResults').appendChild(open);
  });
  return Promise.resolve();
}

async function openDock(dock: HTMLElement, kind: NonNullable<ReturnType<typeof dragKind>>): Promise<void> {
  dockKind = kind;
  dock.textContent = '';
  dock.hidden = false;
  const title = kind === 'url' ? '放開來新增這個連結' : kind === 'site' ? '拖到要加入的地方' : '拖到要放進的收藏夾';
  dock.appendChild(el('div', 'pn-dock-title', title));
  const row = el('div', 'pn-dock-row');
  if (mode === 'site' && kind === 'site') {
    if (lists.length === 0) await loadLists().catch(() => 'login');
    for (const l of lists) row.appendChild(dockTarget(`★ ${l.name}`, e => dropToSiteList(l, e)));
  }
  if (mode === 'site' && kind === 'url') row.appendChild(dockTarget('🔍 在網站上找這位', findOnSite));
  if (kind !== 'private') row.appendChild(dockTarget('🔒 存成私人卡片', e => dropToPrivate(undefined, undefined, e)));
  const folders = await loadPrivateLists().catch(() => []);
  for (const f of folders) row.appendChild(dockTarget(`🔒 📁 ${f.name}`, e => dropToPrivate(f.id, f.name, e)));
  if (kind === 'private' && folders.length === 0) row.appendChild(el('div', 'pn-dock-note', '還沒有私人收藏夾：在 ★ 收藏裡新增一個'));
  if (kind === 'private') {
    const trash = dockTarget('🗑 刪除這張卡', dropToTrash);
    trash.classList.add('pn-dock-trash');
    row.appendChild(trash);
  }
  if (dockKind !== kind) return; // 拖曳已經結束
  dock.appendChild(row);
}

function closeDock(): void {
  dragDepth = 0;
  dockKind = null;
  const dock = document.getElementById('pnDock');
  if (dock) dock.hidden = true;
}

function setupDock(): void {
  const dock = el('div', 'pn-dock');
  dock.id = 'pnDock';
  dock.hidden = true;
  document.body.appendChild(dock);
  document.addEventListener('dragenter', e => {
    const kind = dragKind(e.dataTransfer);
    if (!kind) return;
    dragDepth++;
    if (dock.hidden) void openDock(dock, kind);
  });
  document.addEventListener('dragleave', e => {
    if (!dragKind(e.dataTransfer)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    // 拖出整個側邊欄時才收起；在元素之間移動會先進後出，計數不會歸零
    if (dragDepth === 0) setTimeout(() => { if (dragDepth === 0) closeDock(); }, 80);
  });
  // 擋住瀏覽器的預設行為：網址放在空白處會讓側邊欄整頁跳去那個網址
  document.addEventListener('dragover', e => { if (dragKind(e.dataTransfer)) e.preventDefault(); });
  document.addEventListener('drop', e => { if (dragKind(e.dataTransfer)) e.preventDefault(); closeDock(); });
  document.addEventListener('dragend', closeDock);
  document.addEventListener('dl-dock-close', closeDock);
}

/** 私人卡片的「公開到網站」：蓋在整個側邊欄上的畫面，關掉後重畫私人卡片 */
function setupPublish(): void {
  document.addEventListener('dl-publish', e => {
    const ids = ((e as CustomEvent<{ ids?: unknown }>).detail?.ids);
    if (!Array.isArray(ids) || !ids.length) return;
    const layer = el('div', 'pn-publish-layer');
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    document.body.appendChild(layer);
    openPublish(layer, {
      apiBase: API_BASE,
      cardIds: ids.filter((x): x is string => typeof x === 'string'),
      // 剛公開的卡要在瀏覽裡看得到：丟掉繪師清單的快取
      onClose: () => { layer.remove(); artistsPromise = null; void chrome.storage.session.remove(ARTISTS_CACHE_KEY).finally(() => void refreshPrivateViews()); },
    });
  });
}

export async function initPanel(): Promise<void> {
  // 私人卡片的失聯：在本機比對網站公開清單（不送資料）。載入後重畫私人卡片
  void loadSiteStatus(API_BASE).then(() => refreshPrivateViews()).catch(() => { /* 讀不到就都顯示成沒有偵測 */ });
  setupDock();
  setupPublish();
  // 整理頁（新分頁）改了私人卡片：側邊欄正開著的收藏面板或瀏覽結果跟著更新
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ('privateCards' in changes || 'privateLists' in changes) && mode === 'local') void refreshPrivateViews();
  });
  for (const t of ['here', 'search'] as const) byId(`pnTab-${t}`).addEventListener('click', () => show(t));
  byId('pnFavBtn').addEventListener('click', () => toggleFavPop());
  injectFilterCss();
  const filterBtn = byId('pnFilterBtn');
  filterBtn.addEventListener('click', () => toggleFilterPopover(filterBtn, byId('pnQuery') as HTMLInputElement, { lists: mode === 'site' ? lists.map(l => l.name) : [], onApply: () => void runSearch() }));
  byId('pnQuery').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => void runSearch(), 200); });
  followTabs();
  const url = await activeTabUrl().catch(() => null);
  // 舊版的「搜尋」「收藏」兩個分頁已合併成「瀏覽」
  const rawSaved = (await chrome.storage.local.get(TAB_KEY))[TAB_KEY] as string | undefined;
  const saved: Tab | undefined = rawSaved === 'here' ? 'here' : rawSaved ? 'search' : undefined;
  const start: Tab = url && isProfilePageUrl(url) ? 'here' : (saved ?? 'here');
  // 先用上次的模式畫；這一頁確認登入後若不同會再呼叫 setPanelMode 重畫
  mode = (await chrome.storage.local.get('saveTarget')).saveTarget === 'local' ? 'local' : 'site';
  quickListId = ((await chrome.storage.local.get(QUICK_LIST_KEY))[QUICK_LIST_KEY] as string | undefined) ?? null;
  show(start);
}
