import { parseNameExists, candidateLabel, candidateReason, withChoice, isSameArtist, defaultChoice, choiceStillValid, planMerge, submitLabel, type NameChoice, type NameCandidate } from './name-choice';
import { brandIconSvg } from '../shared/platform-icons';
import { brandColor } from '../shared/brand-color';
import { displayAvatar as displayAvatarUrl } from './avatar-url';
import { grantBase, grantPatterns } from '../shared/grant';
import { initPanel, refreshPrivateViews, setPanelMode, QUICK_LIST_KEY, panelToast } from './panel';
import { initPanelPrefs } from './panel-prefs';
import { savePrivate, type PrivateCard } from '../shared/private-cards';
import { loadPrivate, storePrivate, makeThumb, loadPrivateLists } from './private-store';
import { privateCard, openPrivateCard } from './private-panel';
import { identifyPlatform } from '../vendor/platforms';
import type { ProfileData } from '../shared/types';
import { DEFAULT_CONFIG, loadConfig, isNonAccountByRules, type LinkCategory } from '../shared/config';
import { isProfilePageUrl } from '../shared/profile-page';
import { loadAutoDetect, saveAutoDetect } from '../shared/settings';
import { stripParams } from '../shared/strip-params';
// 「是不是同一個帳號」的比對一律用網站端同一把鍵（大小寫、Facebook /p/ 與 profile.php?id=、Twitch 分頁等寫法都收成一樣），
// 不然彈窗說「新增」、網站其實已經有，或該預選的卡沒被預選
import { normalizeUrlKey } from '../vendor/public/search';

declare const __API_BASE__: string;
const API_BASE = __API_BASE__;
// 「前往登入」「前往查看」要跟著建置時的網站位址走，不能寫死 localhost
document.querySelectorAll<HTMLAnchorElement>('a[data-site]').forEach(a => { a.href = API_BASE; });
const MAX_EXPAND_ROUNDS = 10;
// 抓取規則由網站端下發（見 shared/config.ts），init() 一開始載入；載入前用內建預設
let cfg = DEFAULT_CONFIG;
// 開啟彈窗時自動「偵測全部」（使用者可在彈窗上方關閉，存在 chrome.storage.local）
let autoDetect = false;
// 存到哪裡：網站，或只存在這台瀏覽器（私人卡片，不送任何資料到網站）。沒登入只能存本機
type SaveTarget = 'site' | 'local';
let saveTarget: SaveTarget = 'site';
let loggedIn = true;

const $ = (id: string) => document.getElementById(id)!;

// 商品頁、貼文、雲端硬碟、網站首頁等「不是帳號」的連結（規則由網站端下發）：歸在這一類，預設不勾選也不能勾選
const NON_ACCOUNT: LinkCategory = { id: 'nonaccount', label: '不是帳號', emoji: '🚫', domains: [] };
const isNonAccount = (url: string): boolean => isNonAccountByRules(url, cfg);

function classifyUrl(url: string): LinkCategory {
  if (isNonAccount(url)) return NON_ACCOUNT;
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, '').replace(/^m\./, '');
    for (const cat of cfg.categories) {
      if (cat.domains.some(d => hostname === d || hostname.endsWith('.' + d))) return cat;
    }
  } catch { /* ignore */ }
  return { id: 'other', label: '其他', emoji: '📎', domains: [] };
}

// 頁面作者可以放任何字串當「連結」（javascript:、file:、chrome:…）。進到清單與開分頁之前一律只放行 http(s)。
function isWebUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch { return false; }
}

function webLinksOnly(urls: readonly string[]): string[] {
  return urls.filter(u => typeof u === 'string' && isWebUrl(u));
}

const displayAvatar = (url: string): string => displayAvatarUrl(url, API_BASE);

function openTab(url: string): void {
  if (isWebUrl(url)) chrome.tabs.create({ url, active: false });
}

// 連結前的小圖示：內建的品牌圖示；沒收錄的網站用名稱第一個字母＋依網域固定的顏色。都不對外發請求
function letterIcon(hostname: string, small = false): HTMLElement | SVGSVGElement {
  const brand = brandIconSvg(hostname, small ? 14 : 16);
  if (brand) return brand;
  const host = hostname.replace(/^www\./, '');
  let hash = 0;
  for (const ch of host) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  const el = document.createElement('span');
  el.className = 'letter-icon' + (small ? ' small' : '');
  el.style.background = `hsl(${hash} 45% 38%)`;
  el.textContent = host.charAt(0) || '?';
  el.setAttribute('aria-hidden', 'true');
  return el;
}

function faviconDomain(hostname: string): string {
  if (hostname.endsWith('.fanbox.cc')) return 'fanbox.cc';
  if (hostname.endsWith('.gumroad.com')) return 'gumroad.com';
  return hostname;
}

interface AuthUser { id: string; username: string; avatarUrl: string; isAdmin: boolean; }

interface LinkTree {
  url: string;
  children: LinkTree[];
  expanded: boolean;
}

interface SavedState {
  profile: ProfileData;
  linkTrees: LinkTree[];
  discoveredUrls: string[];
  uncheckedUrls: string[];
  expandedUrls: string[];
  /** 各網址在該網站上的名稱；重開彈窗還原時要一起還原，不然展開時抓到的名稱會在送出時消失 */
  names?: [string, string][];
}

const EMBED_SKIP_HOSTS = /(^|\.)(archive\.org|archive\.ph|archive\.is|translate\.goog|webcache\.googleusercontent\.com)$/i;

// 有人在「帳號」欄位貼整串網址，網站就把它接在網域後面（instagram.com/https%3A%2F%2F…）；路徑裡有一段本身是完整網址就用它
function unwrapEmbeddedUrl(url: string): string {
  try {
    const u = new URL(url);
    if (EMBED_SKIP_HOSTS.test(u.hostname)) return url;
    for (const seg of u.pathname.split('/')) {
      let decoded: string;
      try { decoded = decodeURIComponent(seg); } catch { continue; }
      if (/^https?:\/\/[^\s/]+/i.test(decoded) && decoded !== url) return decoded;
    }
  } catch { /* 原樣 */ }
  return url;
}

// BOOTH 的 店名.booth.pm/items/123 是商品頁，店鋪首頁 店名.booth.pm 才是身分：十幾件商品收成一條連結
const BOOTH_NON_SHOP = new Set(['www', 'static', 'asset', 'assets', 'accounts', 'api', 'manage', 'help', 'img', 's', 's2', 'booth']);
function boothShopUrl(hostname: string): string | null {
  const m = hostname.toLowerCase().match(/^([a-z0-9][a-z0-9-]*)\.booth\.pm$/);
  return m && !BOOTH_NON_SHOP.has(m[1]) ? `https://${m[1]}.booth.pm` : null;
}

function normalizeUrl(url: string): string {
  try {
    const u = new URL(unwrapEmbeddedUrl(url));
    const shop = boothShopUrl(u.hostname);
    if (shop) return shop;
    // http 與 https 是同一個帳號，不統一的話同一個 YouTube 會被當成兩條連結
    if (u.protocol === 'http:') u.protocol = 'https:';
    u.hostname = u.hostname.replace(/^www\./, '');
    u.pathname = u.pathname.replace(/\/$/, '');
    stripParams(u, ['fbclid', 'ref', 'ref_src', 'ref_url', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'locale']);
    u.hash = '';
    if (u.hostname === 'discord.com' && u.pathname.startsWith('/invite/')) {
      return `https://discord.gg/${u.pathname.slice(8)}`;
    }
    if (u.hostname === 'twitter.com') {
      u.hostname = 'x.com';
    }
    if (u.hostname === 'pixiv.me') {
      return `https://pixiv.net/users/${u.pathname.slice(1)}`;
    }
    if (u.hostname === 'pixiv.net' && u.pathname.includes('member.php')) {
      const id = u.searchParams.get('id');
      if (id) return `https://pixiv.net/users/${id}`;
    }
    if (u.hostname === 'm.facebook.com') {
      u.hostname = 'facebook.com';
    }
    return u.toString();
  } catch {
    return url;
  }
}

let currentProfile: ProfileData | null = null;
const allDiscoveredUrls = new Set<string>();
const uncheckedUrls = new Set<string>();
const expandedUrls = new Set<string>();
// 各網址在該網站上顯示的名稱，送出時一併帶給伺服器，供瀏覽者挑選卡片顯示哪個名字
const nameByUrl = new Map<string, string>();
let linkTrees: LinkTree[] = [];

function getStorageKey(profileUrl: string): string {
  return 'state_' + normalizeUrl(profileUrl);
}

async function saveState(): Promise<void> {
  if (!currentProfile) return;
  const state: SavedState = {
    profile: currentProfile,
    linkTrees,
    discoveredUrls: [...allDiscoveredUrls],
    uncheckedUrls: [...uncheckedUrls],
    expandedUrls: [...expandedUrls],
    names: [...nameByUrl],
  };
  await chrome.storage.session.set({ [getStorageKey(currentProfile.profileUrl)]: state });
}

async function loadState(profileUrl: string): Promise<SavedState | null> {
  const key = getStorageKey(profileUrl);
  const result = await chrome.storage.session.get(key);
  return result[key] ?? null;
}

// 'error'＝連不上網站或網站出錯，跟「沒登入」要分開，不然使用者會一直被叫去登入
async function checkAuth(): Promise<AuthUser | null | 'error'> {
  try {
    const res = await fetch(`${API_BASE}/auth/me`, { credentials: 'include' });
    if (!res.ok) return 'error';
    return await res.json();
  } catch { return 'error'; }
}

// 只在使用者點開擴充功能時才讀頁面：有專屬腳本的網站（X、Facebook、Pixiv、Instagram）由 manifest 載入，
// 其他網站由這裡用 activeTab 當下授權的權限，把通用偵測腳本注入目前分頁。
const SPECIALIZED_SCRIPTS: { host: string; file: string }[] = [
  { host: 'twitter.com', file: 'content/twitter.js' },
  { host: 'x.com', file: 'content/twitter.js' },
  { host: 'facebook.com', file: 'content/facebook.js' },
  { host: 'pixiv.net', file: 'content/pixiv.js' },
  { host: 'instagram.com', file: 'content/instagram.js' },
];

function scriptFileFor(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const hit = SPECIALIZED_SCRIPTS.find(s => host === s.host || host.endsWith('.' + s.host));
    return hit ? hit.file : 'content/generic.js';
  } catch { return 'content/generic.js'; }
}

function askProfile(tabId: number): Promise<ProfileData | null> {
  return new Promise(resolve => {
    chrome.tabs.sendMessage(tabId, { type: 'GET_PROFILE' }, (response: { type?: string; data?: ProfileData } | undefined) => {
      if (chrome.runtime.lastError || !response || response.type !== 'PROFILE_DATA') resolve(null);
      else resolve(response.data as ProfileData);
    });
  });
}

async function injectScript(tabId: number, file: string): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [file] });
    return true;
  } catch {
    // chrome://、商店頁、PDF 等頁面不允許注入
    return false;
  }
}

// 側邊欄開著時切到別的網站，點圖示時給的臨時權限（activeTab）不會跟過去：沒有專屬腳本、也不在網站權限清單的網站
// 注入會被擋。這時記下網站來源，停止重試，畫面請使用者按「允許讀取」（選用權限，只針對這一個網站）。
let needsGrant: string | null = null;
async function lacksAccess(url: string): Promise<string | null> {
  try {
    const has = await chrome.permissions.contains({ origins: [`${new URL(url).origin}/*`] });
    return has ? null : grantBase(url);
  } catch { return null; }
}

async function fetchProfile(): Promise<ProfileData | null> {
  const tabs: { id?: number; url?: string }[] = await new Promise(r => chrome.tabs.query({ active: true, currentWindow: true }, r));
  const tab = tabs[0];
  if (!tab?.id || !tab.url || !isWebUrl(tab.url)) return null;
  // 只在個人主頁上使用：首頁、貼文、搜尋、子分頁等直接當成「不是主頁」，不注入腳本
  if (!isProfilePageUrl(tab.url) || isNonAccount(tab.url)) return null;
  const file = scriptFileFor(tab.url);
  // 專屬腳本的網站通常已經載入好了，先直接問；問不到（例如安裝前就開著的分頁）或通用腳本，就注入再問
  if (file !== 'content/generic.js') {
    const direct = await askProfile(tab.id);
    if (direct) return direct;
  }
  if (!(await injectScript(tab.id, file))) { needsGrant = await lacksAccess(tab.url); return null; }
  return askProfile(tab.id);
}

// 側邊欄常常比網頁先準備好（尤其 X 這類切頁不重新載入的網站）：第一次問不到、或問到了但頭像還沒載出來，
// 都不代表最終結果。在個人頁網址上每 1.5 秒再問一次，直到拿到頭像為止，最多 30 秒；
// 時間到還是沒有頭像（有些頁面本來就沒有），就用最後一次抓到的資料。不是個人頁的網址不重試。
const PROFILE_RETRY_MS = 1500;
const PROFILE_RETRY_TIMES = 20;
async function fetchProfileWithRetry(): Promise<ProfileData | null> {
  let best: ProfileData | null = null;
  for (let attempt = 1; attempt <= PROFILE_RETRY_TIMES; attempt++) {
    const found = await fetchProfile();
    if (found) best = found;
    if (!found && needsGrant) return null;
    if (found?.avatarUrl) return found;
    const [tab]: { url?: string }[] = await new Promise(r => chrome.tabs.query({ active: true, currentWindow: true }, r));
    if (!tab?.url || !isProfilePageUrl(tab.url) || isNonAccount(tab.url)) return best;
    if (attempt === PROFILE_RETRY_TIMES) return best;
    $('loadingText').textContent = best ? `等待頭像載入…（第 ${attempt + 1} 次）` : `偵測中…（第 ${attempt + 1} 次）`;
    await new Promise(r => setTimeout(r, PROFILE_RETRY_MS));
  }
  return best;
}

// DLsite 商品頁（/product_id/RJxxxx）不是繪師的身分，社團頁（/circle/profile/=/maker_id/RGxxxx）才是。
// 由使用者的瀏覽器讀商品頁找出社團連結，伺服器不碰 DLsite。找不到就保留原連結。
const DLSITE_PRODUCT = /^https:\/\/(?:www\.)?dlsite\.com\/[^/]+\/(?:work|announce)\/=\/product_id\/RJ\d+/i;
async function dlsiteCircleOf(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) return null;
    const m = (await res.text()).match(/https?:\/\/(?:www\.)?dlsite\.com\/[^/"']+\/circle\/profile\/=\/maker_id\/(RG\d+)\.html/i);
    return m ? `https://www.dlsite.com/maniax/circle/profile/=/maker_id/${m[1]}.html` : null;
  } catch { return null; }
}

const dlsiteCache = new Map<string, string | null>();

// 把一組網址裡的 DLsite 商品頁換成社團頁並去重；其他網址原樣保留
async function resolveDlsiteLinks(urls: string[]): Promise<string[]> {
  const resolved = await Promise.all(urls.map(async raw => {
    const url = normalizeUrl(raw);
    if (!DLSITE_PRODUCT.test(url)) return raw;
    if (!dlsiteCache.has(url)) dlsiteCache.set(url, await dlsiteCircleOf(url));
    return dlsiteCache.get(url) ?? raw;
  }));
  return [...new Set(resolved)];
}

async function resolveDlsiteCircles(profile: ProfileData): Promise<ProfileData> {
  const [profileUrl] = await resolveDlsiteLinks([profile.profileUrl]);
  return { ...profile, profileUrl, bioLinks: await resolveDlsiteLinks(webLinksOnly(profile.bioLinks)) };
}

function showView(viewId: string): void {
  for (const id of ['loading', 'needsGrant', 'notProfilePage', 'notLoggedIn', 'profilePreview', 'successView', 'errorView', 'nameChoiceView']) {
    $(id).style.display = id === viewId ? '' : 'none';
  }
}

function formatUrl(url: string): string {
  try { const u = new URL(url); return u.hostname + u.pathname; }
  catch { return url; }
}

function isUnscrapeable(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, '');
    return cfg.unscrapeAble.some(d => hostname === d || hostname.endsWith('.' + d));
  } catch { return false; }
}

function isIgnored(url: string): boolean {
  try {
    const u = new URL(url);
    const hostname = u.hostname.replace(/^www\./, '');
    if (cfg.ignoreDomains.some(d => hostname === d || hostname.endsWith('.' + d))) return true;
    if (hostname.includes('myacg.com.tw') && !u.pathname.includes('seller_market')) return true;
    // 嵌入播放器網址不是頻道
    if (hostname === 'youtube.com' && u.pathname.startsWith('/embed')) return true;
    return false;
  } catch { return false; }
}

function addDiscoveredUrl(url: string): void {
  if (!isWebUrl(url)) return;
  const normalized = normalizeUrl(url);
  if (isIgnored(normalized)) return;
  if (!allDiscoveredUrls.has(normalized)) {
    allDiscoveredUrls.add(normalized);
    // 不是帳號的連結一律不加入（使用者無法勾選），伺服器也會再擋一次
    if (isNonAccount(normalized)) uncheckedUrls.add(normalized);
  }
}

// 文字按鈕開關（專案規則：不用勾選框，見 CLAUDE.md）。沿用 checkbox 的 checked / indeterminate / disabled
// 介面與 change 事件，連結樹與分組的同步邏輯不必重寫。亮起＝加入，灰＝略過，「部分」＝底下有的加入有的略過。
type Toggle = HTMLButtonElement & { checked: boolean; indeterminate: boolean };
function createToggle(): Toggle {
  const btn = document.createElement('button') as Toggle;
  btn.type = 'button';
  btn.className = 'toggle-btn';
  let checked = false;
  let mixed = false;
  const paint = (): void => {
    btn.setAttribute('aria-pressed', mixed ? 'mixed' : String(checked));
    btn.textContent = mixed ? '部分' : checked ? '加入' : '略過';
  };
  Object.defineProperty(btn, 'checked', { get: () => checked, set: (v: boolean) => { checked = v; paint(); } });
  Object.defineProperty(btn, 'indeterminate', { get: () => mixed, set: (v: boolean) => { mixed = v; paint(); } });
  btn.addEventListener('click', () => {
    checked = mixed ? true : !checked;
    mixed = false;
    paint();
    btn.dispatchEvent(new Event('change'));
  });
  paint();
  return btn;
}

function collectSubtreeUrls(tree: LinkTree): string[] {
  const urls = [normalizeUrl(tree.url)];
  for (const child of tree.children) {
    urls.push(...collectSubtreeUrls(child));
  }
  return urls;
}

// 子連結的勾選狀態改變時，往上同步祖先節點的勾選框：全勾→勾選、全不勾→不勾選、
// 部分勾選→indeterminate（跟下面「將加入的連結」分類群組已有的邏輯一致）。
function updateAncestorCheckboxes(node: HTMLElement): void {
  let current = node.parentElement?.closest<HTMLElement>('.link-node') ?? null;
  while (current) {
    const parentCheckbox = current.querySelector<Toggle>(':scope > .link-row > .link-checkbox');
    const childCheckboxes = current.querySelectorAll<Toggle>(':scope > .child-links > .link-node > .link-row > .link-checkbox');
    if (parentCheckbox && childCheckboxes.length > 0) {
      const checkedCount = [...childCheckboxes].filter(cb => cb.checked).length;
      parentCheckbox.checked = checkedCount === childCheckboxes.length;
      parentCheckbox.indeterminate = checkedCount > 0 && checkedCount < childCheckboxes.length;
    }
    current = current.parentElement?.closest<HTMLElement>('.link-node') ?? null;
  }
}

// 從已儲存的狀態還原樹狀列表時，每個節點的勾選框只會反映自己的狀態，父層的
// indeterminate（部分子連結未勾選）不會自動算出來，所以整棵樹蓋好後由下往上算一次。
// querySelectorAll 回傳的是先序（node 一定排在其所有子孫之前），反過來處理
// 就保證每個節點在它的子孫都算完之後才被計算，等同後序處理。
function syncCheckboxStatesBottomUp(root: HTMLElement): void {
  const nodes = [...root.querySelectorAll<HTMLElement>('.link-node')].reverse();
  for (const current of nodes) {
    const parentCheckbox = current.querySelector<Toggle>(':scope > .link-row > .link-checkbox');
    const childCheckboxes = current.querySelectorAll<Toggle>(':scope > .child-links > .link-node > .link-row > .link-checkbox');
    if (parentCheckbox && childCheckboxes.length > 0) {
      const checkedCount = [...childCheckboxes].filter(cb => cb.checked).length;
      parentCheckbox.checked = checkedCount === childCheckboxes.length;
      parentCheckbox.indeterminate = checkedCount > 0 && checkedCount < childCheckboxes.length;
    }
  }
}

function createLinkNode(tree: LinkTree, depth: number): HTMLDivElement {
  const normalized = normalizeUrl(tree.url);
  if (!isIgnored(normalized)) addDiscoveredUrl(normalized);

  const node = document.createElement('div');
  node.className = 'link-node';
  node.dataset.depth = String(depth);
  node.dataset.url = normalized;

  const row = document.createElement('div');
  row.className = 'link-row';

  const checkbox = createToggle();
  checkbox.classList.add('link-checkbox');
  checkbox.checked = !uncheckedUrls.has(normalized) && !isNonAccount(normalized);
  if (isNonAccount(normalized)) { checkbox.disabled = true; checkbox.title = '不是帳號，不會加入'; }
  checkbox.addEventListener('change', () => {
    // 取消勾選「來源」連結時，底下所有子連結（不限層級）都一併取消加入；
    // 反過來勾選時也一併把子連結都納入，維持跟父層一致的狀態。
    for (const url of collectSubtreeUrls(tree)) {
      if (isNonAccount(url)) continue;
      if (checkbox.checked) uncheckedUrls.delete(url);
      else uncheckedUrls.add(url);
    }
    node.querySelectorAll<Toggle>('.link-checkbox').forEach(cb => {
      if (cb.disabled) return;
      cb.checked = checkbox.checked;
      cb.indeterminate = false;
    });
    updateAncestorCheckboxes(node);
    updatePreview();
    saveState();
  });
  row.appendChild(checkbox);

  let favicon: HTMLElement | SVGSVGElement;
  try { favicon = letterIcon(new URL(normalized).hostname); } catch { favicon = letterIcon('?'); }
  favicon.classList.add('link-favicon');

  const link = document.createElement('a');
  link.href = normalized;
  link.textContent = formatUrl(normalized);
  link.addEventListener('click', (e) => {
    e.preventDefault();
    openTab(normalized);
  });

  row.appendChild(favicon);
  row.appendChild(link);

  if (isUnscrapeable(normalized)) {
    const badge = document.createElement('span');
    badge.className = 'btn-no-scrape';
    badge.textContent = '🚫';
    badge.title = '此平台無法抓取內嵌連結';
    row.appendChild(badge);
  } else if (!tree.expanded && expandedUrls.has(normalized)) {
    const badge = document.createElement('span');
    badge.className = 'btn-expand done';
    badge.textContent = '✓';
    badge.title = '已在其他節點展開過';
    row.appendChild(badge);
  } else if (tree.expanded && tree.children.length === 0) {
    const badge = document.createElement('span');
    badge.className = 'btn-expand done';
    badge.textContent = '—';
    row.appendChild(badge);
  } else if (tree.expanded) {
    const badge = document.createElement('span');
    badge.className = 'btn-expand done';
    badge.textContent = `${tree.children.length}`;
    row.appendChild(badge);
  } else {
    const expandBtn = document.createElement('button');
    expandBtn.className = 'btn-expand';
    expandBtn.textContent = '↓';
    expandBtn.title = '抓取內嵌連結';
    expandBtn.addEventListener('click', () => onExpand(expandBtn, node, tree, depth));
    row.appendChild(expandBtn);
  }

  node.appendChild(row);

  if (tree.children.length > 0) {
    const childContainer = document.createElement('div');
    childContainer.className = 'child-links';
    for (const child of tree.children) {
      childContainer.appendChild(createLinkNode(child, depth + 1));
    }
    node.appendChild(childContainer);
  }

  return node;
}

// 伺服器抓不到的網站（Booth 擋機器人、Ganknow 是單頁應用、NekoLive 要專屬選擇器）：
// 在背景分頁打開，讓擴充的內容腳本抽取，再關掉分頁。不經過伺服器。
const TAB_EXPAND_HOSTS = ['booth.pm', 'nekolive.net', 'ganknow.com'];
function needsTabExpand(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return TAB_EXPAND_HOSTS.some(d => host === d || host.endsWith('.' + d));
  } catch { return false; }
}

// 背景分頁展開的安全閥：同時最多 2 個、一次開啟 popup 最多 8 個，避免惡意頁面放一堆連結誘導開出大量分頁
const MAX_CONCURRENT_TABS = 2;
const MAX_TABS_PER_SESSION = 8;
let activeTabCount = 0;
let tabsOpenedThisSession = 0;
const activeTabIds = new Set<number>();
const OPEN_TABS_KEY = 'openExpandTabs';

async function persistOpenTabs(): Promise<void> {
  try { await chrome.storage.session.set({ [OPEN_TABS_KEY]: [...activeTabIds] }); } catch { /* 存不了就算了 */ }
}

// popup 被提前關閉時 finally 不會執行；下次開啟時把上次殘留的背景分頁關掉
async function cleanupLeftoverTabs(): Promise<void> {
  try {
    const stored = await chrome.storage.session.get(OPEN_TABS_KEY);
    const ids = (stored[OPEN_TABS_KEY] as number[] | undefined) ?? [];
    for (const id of ids) await chrome.tabs.remove(id).catch(() => {});
    await chrome.storage.session.remove(OPEN_TABS_KEY);
  } catch { /* 沒有就算了 */ }
}

window.addEventListener('pagehide', () => {
  for (const id of activeTabIds) chrome.tabs.remove(id).catch(() => {});
});

async function expandViaTab(url: string): Promise<{ links: string[]; name: string } | null> {
  if (!isWebUrl(url) || !needsTabExpand(url)) return null;
  if (tabsOpenedThisSession >= MAX_TABS_PER_SESSION) return null;
  // 等有空位再開（同時最多 MAX_CONCURRENT_TABS 個）
  while (activeTabCount >= MAX_CONCURRENT_TABS) await new Promise(r => setTimeout(r, 300));
  activeTabCount++;
  tabsOpenedThisSession++;
  let tabId: number | undefined;
  try {
    const tab = await chrome.tabs.create({ url, active: false });
    tabId = tab.id;
    if (tabId === undefined) return null;
    activeTabIds.add(tabId);
    await persistOpenTabs();
    // 單頁應用需要時間渲染：最多等 ~8 秒，每秒看一次；分頁載入完成後注入通用腳本（只有 booth.pm、nekolive.net、
    // ganknow.com 有主機權限），再每秒問一次，拿到有連結的結果就收
    let injected = false;
    let answered = false;   // 頁面有回過話（即使沒有連結）才算真的讀過；一次都沒回就是沒載入或沒渲染，不能當成「沒有連結」
    for (let i = 0; i < 8; i++) {
      await new Promise(r => setTimeout(r, 1000));
      const id = tabId;
      if (!injected) {
        const info: { status?: string } | undefined = await new Promise(r => chrome.tabs.get(id, (t: { status?: string }) => r(chrome.runtime.lastError ? undefined : t)));
        if (info?.status !== 'complete') continue;
        injected = await injectScript(id, 'content/generic.js');
        if (!injected) break;
      }
      const res = await askProfile(id);
      if (res) answered = true;
      if (res && res.bioLinks.length > 0) return { links: webLinksOnly(res.bioLinks), name: res.name };
    }
    return answered ? { links: [], name: '' } : null;
  } finally {
    activeTabCount--;
    if (tabId !== undefined) {
      activeTabIds.delete(tabId);
      chrome.tabs.remove(tabId).catch(() => {});
      await persistOpenTabs();
    }
  }
}

// 失敗不算展開過：不寫進狀態，按鈕保持可點，下次「偵測全部」或手動點擊都能重試
function markExpandFailed(btn: HTMLButtonElement, hint: string): void {
  btn.classList.remove('loading');
  btn.textContent = '✗';
  btn.title = hint;
  btn.dataset.failed = '1';
}

async function onExpand(btn: HTMLButtonElement, parentNode: HTMLDivElement, tree: LinkTree, depth: number): Promise<void> {
  if (btn.classList.contains('done') || btn.classList.contains('loading')) return;

  btn.classList.add('loading');
  btn.textContent = '⏳';

  const hint = document.createElement('div');
  hint.className = 'loading-hint';
  hint.textContent = '抓取中...';
  parentNode.appendChild(hint);

  try {
    let rawLinks: string[];
    if (needsTabExpand(tree.url)) {
      const viaTab = await expandViaTab(tree.url);
      hint.remove();
      if (viaTab === null) { markExpandFailed(btn, tabsOpenedThisSession >= MAX_TABS_PER_SESSION ? '本次開啟的背景分頁已達上限，重新開啟擴充後再試' : '頁面沒有載入或沒有回應，點擊重試'); return; }
      if (viaTab.name) nameByUrl.set(normalizeUrl(tree.url), viaTab.name);
      rawLinks = viaTab.links.filter(l => normalizeUrl(l) !== normalizeUrl(tree.url));
    } else {
      const res = await fetch(`${API_BASE}/api/artists/scrape-links`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: [tree.url] }),
      });

      hint.remove();

      if (!res.ok) {
        markExpandFailed(btn, res.status === 429 ? '太頻繁，稍後再試' : `抓取失敗（${res.status}），點擊重試`);
        return;
      }

      const data = await res.json();
      rawLinks = (data.extraLinks as string[]) ?? [];
      for (const [u, n] of Object.entries((data.names ?? {}) as Record<string, string>)) nameByUrl.set(normalizeUrl(u), n);
    }
    const extraLinks = await resolveDlsiteLinks(webLinksOnly(rawLinks));

    btn.classList.remove('loading');
    btn.classList.add('done');
    tree.expanded = true;
    expandedUrls.add(normalizeUrl(tree.url));

    if (extraLinks.length === 0) {
      btn.textContent = '—';
      saveState();
      return;
    }

    btn.textContent = `${extraLinks.length}`;

    const childContainer = document.createElement('div');
    childContainer.className = 'child-links';
    // 父連結已經取消勾選時，新展開出來的子連結也要是略過，跟「取消父層＝子層全部取消」的規則一致
    const parentToggle = parentNode.querySelector<Toggle>(':scope > .link-row > .link-checkbox');
    const parentSkipped = !!parentToggle && !parentToggle.checked && !parentToggle.indeterminate;
    for (const link of extraLinks) {
      const childTree: LinkTree = { url: normalizeUrl(link), children: [], expanded: false };
      if (parentSkipped && !isNonAccount(childTree.url)) uncheckedUrls.add(childTree.url);
      tree.children.push(childTree);
      childContainer.appendChild(createLinkNode(childTree, depth + 1));
    }
    parentNode.appendChild(childContainer);
    updatePreview();
    saveState();
  } catch {
    hint.remove();
    markExpandFailed(btn, '抓取失敗，點擊重試');
  }
}

async function smartDetectAll(): Promise<void> {
  const btn = $('btnSmartDetect') as HTMLButtonElement;
  if (btn.disabled) return; // 已經在偵測中（自動偵測與手動按鈕不重複跑）
  btn.disabled = true;
  let sawNothing = false;

  for (let round = 0; round < MAX_EXPAND_ROUNDS; round++) {
    const expandBtns = [...$('linksList').querySelectorAll('.btn-expand')]
      .filter(b => !b.classList.contains('done') && !b.classList.contains('loading')
        && !(round > 0 && (b as HTMLButtonElement).dataset.failed)) as HTMLButtonElement[];

    if (expandBtns.length === 0) {
      if (round === 0) sawNothing = true;
      break;
    }

    btn.textContent = `⏳ 第${round + 1}輪 (${expandBtns.length}個)`;

    for (const b of expandBtns) b.click();

    await new Promise<void>(resolve => {
      const check = () => {
        const pending = $('linksList').querySelectorAll('.btn-expand.loading');
        if (pending.length === 0) resolve();
        else setTimeout(check, 300);
      };
      setTimeout(check, 500);
    });
  }

  const failed = $('linksList').querySelectorAll('.btn-expand[data-failed]').length;
  btn.textContent = sawNothing ? '沒有可展開的連結' : failed > 0 ? `完成，${failed} 個失敗` : '✅ 完成';
  btn.disabled = false;
}

// 「將加入的連結」清單與上面的連結樹共用同一份 uncheckedUrls；在清單裡改了勾選，樹上的開關要跟著變，不然兩邊顯示不一致
function syncTreeToggles(): void {
  const linksList = document.getElementById('linksList');
  if (!linksList) return;
  linksList.querySelectorAll<HTMLElement>('.link-node').forEach(node => {
    const toggle = node.querySelector<Toggle>(':scope > .link-row > .link-checkbox');
    const url = node.dataset.url;
    if (!toggle || !url || toggle.disabled) return;
    toggle.checked = !uncheckedUrls.has(url);
    toggle.indeterminate = false;
  });
  syncCheckboxStatesBottomUp(linksList);
}

function updateCheckedCount(): void {
  $('previewCount').textContent = String([...allDiscoveredUrls].filter(u => !uncheckedUrls.has(u) && !isNonAccount(u)).length);
  applySiteMarks();
}

function updatePreview(): void {
  scheduleLookup();
  const list = $('previewList');
  list.innerHTML = '';
  updateCheckedCount();

  if (allDiscoveredUrls.size === 0) {
    $('previewSection').style.display = 'none';
    return;
  }

  $('previewSection').style.display = '';

  const grouped = new Map<string, { cat: LinkCategory; urls: string[] }>();
  for (const url of allDiscoveredUrls) {
    const cat = classifyUrl(url);
    if (!grouped.has(cat.id)) grouped.set(cat.id, { cat, urls: [] });
    grouped.get(cat.id)!.urls.push(url);
  }

  const order = ['social', 'subscribe', 'shop', 'media', 'aggregator', 'community', 'other', 'nonaccount'];
  const sorted = [...grouped.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));

  for (const [, { cat, urls }] of sorted) {
    const group = document.createElement('div');
    group.className = 'preview-group';

    const header = document.createElement('div');
    header.className = 'preview-group-header';

    const groupCheckbox = createToggle();
    const allChecked = urls.every(u => !uncheckedUrls.has(u));
    const noneChecked = urls.every(u => uncheckedUrls.has(u));
    groupCheckbox.checked = allChecked;
    groupCheckbox.indeterminate = !allChecked && !noneChecked;
    if (cat.id === NON_ACCOUNT.id) { groupCheckbox.checked = false; groupCheckbox.indeterminate = false; groupCheckbox.disabled = true; }

    const label = document.createElement('span');
    label.className = 'preview-group-label';
    label.textContent = `${cat.emoji} ${cat.label} (${urls.length})`;

    header.appendChild(groupCheckbox);
    header.appendChild(label);
    group.appendChild(header);

    const itemCheckboxes: Toggle[] = [];

    for (const url of urls) {
      const item = document.createElement('div');
      item.className = 'preview-item';
      item.dataset.url = url;

      const checkbox = createToggle();
      checkbox.checked = !uncheckedUrls.has(url);
      if (cat.id === NON_ACCOUNT.id) { checkbox.checked = false; checkbox.disabled = true; checkbox.title = '不是帳號，不會加入'; }
      itemCheckboxes.push(checkbox);

      checkbox.addEventListener('change', () => {
        if (checkbox.checked) uncheckedUrls.delete(url);
        else uncheckedUrls.add(url);
        const checked = itemCheckboxes.filter(c => c.checked).length;
        groupCheckbox.checked = checked === itemCheckboxes.length;
        groupCheckbox.indeterminate = checked > 0 && checked < itemCheckboxes.length;
        syncTreeToggles();
        updateCheckedCount();
        saveState();
      });

      let icon: HTMLElement | SVGSVGElement;
      try { icon = letterIcon(new URL(url).hostname, true); } catch { icon = letterIcon('?', true); }

      const link = document.createElement('a');
      link.href = url;
      link.textContent = formatUrl(url);
      link.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTab(url);
      });

      item.appendChild(checkbox);
      item.appendChild(icon);
      item.appendChild(link);
      const badge = document.createElement('span');
      badge.className = 'site-badge';
      item.appendChild(badge);
      group.appendChild(item);
    }

    groupCheckbox.addEventListener('change', () => {
      for (const cb of itemCheckboxes) {
        cb.checked = groupCheckbox.checked;
        const url = urls[itemCheckboxes.indexOf(cb)];
        if (groupCheckbox.checked) uncheckedUrls.delete(url);
        else uncheckedUrls.add(url);
      }
      groupCheckbox.indeterminate = false;
      syncTreeToggles();
      updateCheckedCount();
      saveState();
    });

    list.appendChild(group);
  }
  applySiteMarks();
}

function renderFromState(state: SavedState): void {
  currentProfile = state.profile;
  linkTrees = state.linkTrees;
  allDiscoveredUrls.clear();
  uncheckedUrls.clear();
  expandedUrls.clear();
  for (const u of state.discoveredUrls) allDiscoveredUrls.add(u);
  for (const u of state.uncheckedUrls) uncheckedUrls.add(u);
  for (const u of (state.expandedUrls ?? [])) expandedUrls.add(u);
  nameByUrl.clear();
  for (const [u, n] of (state.names ?? [])) nameByUrl.set(u, n);
  if (state.profile.name && !nameByUrl.has(normalizeUrl(state.profile.profileUrl))) nameByUrl.set(normalizeUrl(state.profile.profileUrl), state.profile.name);

  const avatarImg = $('previewAvatar') as HTMLImageElement;
  if (state.profile.avatarUrl) {
    avatarImg.src = displayAvatar(state.profile.avatarUrl);
  } else {
    avatarImg.replaceWith(Object.assign(document.createElement('div'), {
      className: 'no-avatar', textContent: '無頭像',
    }));
  }

  ($('previewName') as HTMLInputElement).value = state.profile.name || '';
  $('previewUrl').textContent = formatUrl(state.profile.profileUrl);

  const linksList = $('linksList');
  linksList.innerHTML = '';

  if (linkTrees.length === 0) {
    $('linksSection').style.display = 'none';
  } else {
    $('linksSection').style.display = '';
    for (const tree of linkTrees) {
      linksList.appendChild(createLinkNode(tree, 0));
    }
    syncCheckboxStatesBottomUp(linksList);
  }

  showView('profilePreview');
  updatePreview();
}

function renderProfile(profile: ProfileData): void {
  currentProfile = profile;
  allDiscoveredUrls.clear();
  uncheckedUrls.clear();
  expandedUrls.clear();
  nameByUrl.clear();
  if (profile.name) nameByUrl.set(normalizeUrl(profile.profileUrl), profile.name);
  linkTrees = profile.bioLinks.map(url => ({
    url: normalizeUrl(url), children: [], expanded: false,
  }));

  const avatarImg = $('previewAvatar') as HTMLImageElement;
  if (profile.avatarUrl) {
    avatarImg.src = displayAvatar(profile.avatarUrl);
  } else {
    avatarImg.replaceWith(Object.assign(document.createElement('div'), {
      className: 'no-avatar', textContent: '無頭像',
    }));
  }

  ($('previewName') as HTMLInputElement).value = profile.name || '';
  $('previewUrl').textContent = formatUrl(profile.profileUrl);

  const linksList = $('linksList');
  linksList.innerHTML = '';

  if (linkTrees.length === 0) {
    $('linksSection').style.display = 'none';
  } else {
    $('linksSection').style.display = '';
    for (const tree of linkTrees) {
      linksList.appendChild(createLinkNode(tree, 0));
    }
  }

  showView('profilePreview');
  updatePreview();
  saveState();
}

// 顯示網站上已有的那張卡（頭像、名稱、連結、為何判斷可能是同一位），讓使用者核對再決定
function createCandidateCard(c: NameCandidate, reasonText?: string): HTMLElement {
  const card = document.createElement('div');
  card.className = 'candidate-card';

  const head = document.createElement('div');
  head.className = 'candidate-head';
  // 頭像是確認是不是同一位最直接的依據：沒有或載入失敗時用名字第一個字代替，版面不跳動
  const avatarBox = document.createElement('div');
  avatarBox.className = 'candidate-avatar';
  const initial = document.createElement('span');
  initial.textContent = [...c.name][0] ?? '?';
  avatarBox.appendChild(initial);
  if (c.avatarUrl) {
    const img = document.createElement('img');
    img.alt = '';
    img.addEventListener('load', () => { initial.hidden = true; img.hidden = false; });
    img.addEventListener('error', () => img.remove());
    img.hidden = true;
    img.src = displayAvatar(c.avatarUrl);
    avatarBox.appendChild(img);
  }
  head.appendChild(avatarBox);
  const title = document.createElement('div');
  const nameEl = document.createElement('div');
  nameEl.className = 'candidate-name';
  nameEl.textContent = c.name;
  const reason = document.createElement('div');
  reason.className = 'candidate-reason';
  reason.textContent = reasonText ?? candidateReason(c);
  title.append(nameEl);
  if (reason.textContent) title.append(reason);
  head.appendChild(title);
  card.appendChild(head);

  const shared = new Set((c.sharedLinks ?? []).map(normalizeUrlKey));
  const links = document.createElement('div');
  links.className = 'candidate-links';
  for (const acc of c.accounts ?? []) {
    const row = document.createElement('div');
    row.className = 'candidate-link' + (shared.has(normalizeUrlKey(acc.url)) ? ' shared' : '');
    row.style.borderLeftColor = brandColor(acc.url);
    const platform = document.createElement('span');
    platform.className = 'candidate-platform';
    platform.textContent = acc.platformName;
    const label = document.createElement('span');
    label.className = 'candidate-url';
    label.textContent = acc.name ?? formatUrl(acc.url);
    label.title = acc.url;
    row.append(platform, label);
    links.appendChild(row);
  }
  card.appendChild(links);
  return card;
}

// ── 打開彈窗就查：網站上是不是已經有這位。有的話先顯示現況，可以直接「加到這張」或加入我的分類 ──
interface MyList { id: string; name: string; artistIds: string[] }
let lookupSignature = '';
let lookupCandidates: NameCandidate[] = [];
// 使用者（或預設）在預覽裡選好的去向；送出時直接帶上，伺服器就不會再問一次
let pickedChoice: NameChoice | undefined;
const pickedCandidate = (): NameCandidate | undefined => {
  const pick = pickedChoice;
  return pick && 'mergeInto' in pick ? lookupCandidates.find(c => c.id === pick.mergeInto) : undefined;
};
let lookupTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleLookup(): void {
  if (!currentProfile) return;
  // 只存本機時不查網站：查詢會把正在看的帳號和連結送到伺服器
  if (saveTarget === 'local') {
    clearTimeout(lookupTimer);
    lookupSignature = '';
    lookupCandidates = [];
    pickedChoice = undefined;
    void refreshLocalMatch();
    return;
  }
  localMatch = null;
  const links = [...allDiscoveredUrls].filter(u => !uncheckedUrls.has(u) && !isNonAccount(u)).slice(0, 50);
  const signature = JSON.stringify([currentProfile.profileUrl, ($('previewName') as HTMLInputElement).value.trim(), links]);
  if (signature === lookupSignature) return;
  lookupSignature = signature;
  clearTimeout(lookupTimer);
  // 連結一直在變（展開、勾選）時合併成一次查詢
  lookupTimer = setTimeout(() => { void refreshExisting(links); }, 500);
}

// 私人模式：比對自己電腦裡的私人卡片（只比連結，跟存檔時併卡的規則一樣），不查網站。
// 有重疊就顯示那張卡，主按鈕改成「補充到「某某」」，連結清單標「已存過／新增」
let localMatch: PrivateCard | null = null;
async function refreshLocalMatch(): Promise<void> {
  const box = $('existingBox');
  if (!currentProfile) return;
  const checked = [...allDiscoveredUrls].filter(u => !uncheckedUrls.has(u) && !isNonAccount(u));
  const keys = new Set([currentProfile.profileUrl, ...checked].map(normalizeUrlKey));
  const matches = (await loadPrivate()).filter(c => c.links.some(l => keys.has(normalizeUrlKey(l.url))));
  localMatch = matches[0] ?? null;
  box.textContent = '';
  if (!localMatch) { box.style.display = 'none'; applySiteMarks(); return; }
  const same = localMatch.links.filter(l => keys.has(normalizeUrlKey(l.url))).length;
  const title = document.createElement('div');
  title.className = 'existing-title';
  title.textContent = '🔒 你的私人卡片裡已經有這位：';
  const note = document.createElement('p');
  note.className = 'existing-note';
  note.textContent = `有 ${same} 條相同的連結，存檔會補進這張卡，不會另開一張。${matches.length > 1 ? `另有 ${matches.length - 1} 張私人卡片也有相同連結。` : ''}`;
  box.append(title, privateCard(localMatch, () => void refreshLocalMatch(), await loadPrivateLists()), note);
  box.style.display = '';
  applySiteMarks();
}

async function refreshExisting(links: string[]): Promise<void> {
  const box = $('existingBox');
  if (!currentProfile) return;
  const sig = lookupSignature;
  try {
    const res = await fetch(`${API_BASE}/api/artists/lookup`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: currentProfile.profileUrl, name: ($('previewName') as HTMLInputElement).value.trim() || undefined, links: [...(currentProfile.alternateUrls ?? []), ...links].slice(0, 50) }),
    });
    if (!res.ok) throw new Error(String(res.status));
    const candidates = (await res.json()) as NameCandidate[];
    if (sig !== lookupSignature) return; // 期間連結又變了，交給下一次查詢
    let lists: MyList[] = [];
    if (candidates.length > 0) {
      const lr = await fetch(`${API_BASE}/api/lists`, { credentials: 'include' }).catch(() => null);
      if (lr?.ok) lists = (await lr.json()) as MyList[];
      if (sig !== lookupSignature) return;
    }
    lookupCandidates = candidates;
    if (candidates.length === 0 || !choiceStillValid(pickedChoice, candidates)) pickedChoice = defaultChoice(candidates, currentProfile.profileUrl, normalizeUrlKey);
    renderExisting(box, candidates, lists);
    applySiteMarks();
  } catch (err) {
    if (sig !== lookupSignature) return; // 期間連結又變了，交給下一次查詢
    lookupCandidates = [];
    pickedChoice = undefined;
    // 查詢失敗不影響原本的加入流程（伺服器仍會把關），但要讓使用者知道「沒查到」不等於「網站上沒有」
    renderLookupFailure(box, (err as Error).message);
    applySiteMarks();
  }
}

function renderLookupFailure(box: HTMLElement, status: string): void {
  box.textContent = '';
  box.style.display = '';
  const title = document.createElement('div');
  title.className = 'existing-title';
  title.textContent = status === '401' ? '尚未登入，無法確認網站上是否已有這位。' : status === '429' ? '查詢太頻繁，請稍後再試。' : '暫時無法確認網站上是否已有這位。';
  box.appendChild(title);
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'pick-btn';
  retry.setAttribute('aria-pressed', 'false');
  retry.textContent = '重新查詢';
  retry.addEventListener('click', () => { lookupSignature = ''; scheduleLookup(); });
  box.appendChild(retry);
}

// 「加入我的分類」：每個分類一顆文字按鈕，亮起代表已在裡面，再按一次取消
function appendListButtons(parent: HTMLElement, artistId: string, lists: MyList[]): void {
  if (lists.length === 0) return;
  const label = document.createElement('div');
  label.className = 'group-label';
  label.textContent = '加入我的收藏：';
  parent.appendChild(label);
  for (const l of lists) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'list-btn';
    btn.textContent = l.name;
    const on = (): boolean => l.artistIds.includes(artistId);
    btn.setAttribute('aria-pressed', String(on()));
    btn.addEventListener('click', async () => {
      const adding = !on();
      btn.disabled = true;
      try {
        const r = await fetch(`${API_BASE}/api/lists/${encodeURIComponent(l.id)}/artists/${encodeURIComponent(artistId)}`, { method: adding ? 'PUT' : 'DELETE', credentials: 'include' });
        if (r.ok) l.artistIds = adding ? [...l.artistIds, artistId] : l.artistIds.filter(x => x !== artistId);
      } catch { /* 失敗就維持原樣，使用者可再按一次 */ }
      btn.setAttribute('aria-pressed', String(on()));
      btn.disabled = false;
    });
    parent.appendChild(btn);
  }
}

// 加入成功後：直接看加進去的卡片長怎樣，可以把這次新增的連結逐條移除（走網站的復原：新增後一小時內），
// 並可以順手加入我的分類。合併時卡片原本就有的連結不是這次加的，不給移除鈕。
interface AddedCard { id: string; name: string; avatarUrl?: string; undoId?: number; accounts?: { url: string; platformName?: string; name?: string }[] }

async function renderAdded(card: AddedCard | null, before: ReadonlySet<string> = new Set()): Promise<void> {
  const box = $('addedBox');
  box.textContent = '';
  if (!card || typeof card.id !== 'string') { box.style.display = 'none'; return; }
  const siteLink = document.querySelector<HTMLAnchorElement>('#successView a[data-site]');
  if (siteLink) siteLink.href = `${API_BASE}/a/${encodeURIComponent(card.id)}`;
  box.style.display = '';
  const title = document.createElement('div');
  title.className = 'existing-title';
  title.textContent = '加入後的卡片：';
  box.appendChild(title);

  const wrap = document.createElement('div');
  wrap.className = 'candidate-card';
  const head = createCandidateCard({ id: card.id, name: card.name, avatarUrl: card.avatarUrl ?? '', platforms: [], accounts: [], sharedLinks: [] }, '');
  head.querySelector('.candidate-links')?.remove();
  head.className = '';
  wrap.appendChild(head);
  const status = document.createElement('div');
  status.className = 'pn-hint';
  const links = document.createElement('div');
  links.className = 'candidate-links added-links';
  let accounts = [...(card.accounts ?? [])];
  const paint = (): void => {
    links.textContent = '';
    for (const acc of accounts) {
      const row = document.createElement('div');
      row.className = 'candidate-link';
      row.style.borderLeftColor = brandColor(acc.url);
      const platform = document.createElement('span');
      platform.className = 'candidate-platform';
      platform.textContent = acc.platformName ?? 'Link';
      const label = document.createElement('span');
      label.className = 'candidate-url';
      label.textContent = acc.name ?? formatUrl(acc.url);
      label.title = acc.url;
      row.append(platform, label);
      const mine = !before.has(normalizeUrlKey(acc.url));
      if (card.undoId && mine && accounts.length > 1) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'pn-link-btn';
        remove.textContent = '移除';
        remove.setAttribute('aria-label', `移除連結 ${acc.url}`);
        remove.addEventListener('click', async () => {
          remove.disabled = true;
          try {
            const r = await fetch(`${API_BASE}/api/undo/${encodeURIComponent(String(card.undoId))}/link`, {
              method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: acc.url }),
            });
            if (r.ok) { accounts = accounts.filter(a => a.url !== acc.url); status.textContent = '已移除'; paint(); return; }
            const j = (await r.json().catch(() => ({}))) as { error?: string };
            status.textContent = `移除失敗：${j.error ?? r.status}`;
          } catch (err) { status.textContent = `移除失敗：${(err as Error).message}`; }
          remove.disabled = false;
        });
        row.appendChild(remove);
      } else if (!mine) {
        const old = document.createElement('span');
        old.className = 'pn-sub';
        old.textContent = '原有';
        row.appendChild(old);
      }
      links.appendChild(row);
    }
    const count = document.createElement('div');
    count.className = 'pn-hint';
    count.textContent = `共 ${accounts.length} 個連結`;
    links.appendChild(count);
  };
  paint();
  wrap.append(links, status);
  box.appendChild(wrap);

  // 「加入我的分類」放在卡片外、類型的上方
  const actions = $('addedLists');
  actions.textContent = '';
  const lr = await fetch(`${API_BASE}/api/lists`, { credentials: 'include' }).catch(() => null);
  if (!lr?.ok) return;
  const myLists = (await lr.json()) as MyList[];
  // 有選「按書籤直接加入」的收藏時，新加的卡片自動放進去（跟網站的「新增繪師」一樣）
  const quickId = (await chrome.storage.local.get(QUICK_LIST_KEY))[QUICK_LIST_KEY] as string | undefined;
  const quick = myLists.find(l => l.id === quickId);
  if (quick && !quick.artistIds.includes(card.id)) {
    const r = await fetch(`${API_BASE}/api/lists/${encodeURIComponent(quick.id)}/artists/${encodeURIComponent(card.id)}`, { method: 'PUT', credentials: 'include' }).catch(() => null);
    if (r?.ok) { quick.artistIds = [...quick.artistIds, card.id]; panelToast(`已自動加入「${quick.name}」`); }
  }
  appendListButtons(actions, card.id, myLists);
}

function renderExisting(box: HTMLElement, candidates: NameCandidate[], lists: MyList[]): void {
  box.textContent = '';
  if (candidates.length === 0) { box.style.display = 'none'; return; }
  box.style.display = '';
  const title = document.createElement('div');
  title.className = 'existing-title';
  const sure = candidates.some(c => currentProfile && isSameArtist(c, currentProfile.profileUrl, normalizeUrlKey));
  title.textContent = sure ? '這個帳號已在網站上：' : '網站上已有名稱相近的繪師，請選擇：';
  box.appendChild(title);

  // 單選：只有被選的這張卡（或「另外建立新卡」鍵）亮起
  const select = (el: HTMLElement, value: string): void => {
    pickedChoice = value === 'new' ? { forceNew: true } : { mergeInto: value };
    box.querySelectorAll<HTMLElement>('.pick-btn, .pick-card').forEach(b => b.setAttribute('aria-pressed', String(b === el)));
    applySiteMarks();
  };

  const radio = (value: string, labelText: string, checked: boolean): HTMLElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pick-btn';
    btn.dataset.value = value;
    btn.setAttribute('aria-pressed', String(checked));
    btn.textContent = labelText;
    btn.addEventListener('click', () => select(btn, value));
    return btn;
  };

  for (const c of candidates) {
    const item = document.createElement('div');
    item.className = 'existing-item';
    const isSure = !!currentProfile && isSameArtist(c, currentProfile.profileUrl, normalizeUrlKey);
    // 整張卡就是選擇鍵：點卡片＝合併到這張。卡片裡的連結與按鈕照常各自運作，不算選擇
    const picked = !!pickedChoice && 'mergeInto' in pickedChoice && pickedChoice.mergeInto === c.id;
    const card = createCandidateCard(c);
    const hint = document.createElement('div');
    hint.className = 'pick-hint';
    hint.textContent = isSure ? '是這位：點卡片補充到這張' : '是同一位的話，點卡片加到這張';
    card.appendChild(hint);
    card.classList.add('pick-card');
    card.dataset.value = c.id;
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.setAttribute('aria-pressed', String(picked));
    card.setAttribute('aria-label', `合併到「${c.name}」`);
    const choose = (): void => select(card, c.id);
    card.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('a, button')) choose(); });
    card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
    item.appendChild(card);
    const actions = document.createElement('div');
    actions.className = 'existing-actions';
    const open = document.createElement('a');
    open.href = `${API_BASE}/a/${encodeURIComponent(c.id)}`;
    open.target = '_blank';
    open.rel = 'noopener';
    open.textContent = '在網站上開啟';
    actions.append(open);
    item.appendChild(actions);
    box.appendChild(item);
  }
  const other = document.createElement('div');
  other.className = 'existing-item';
  other.appendChild(radio('new', '不是同一位：另外建立新卡', !!pickedChoice && 'forceNew' in pickedChoice));
  box.appendChild(other);
  const summary = document.createElement('div');
  summary.id = 'mergeSummary';
  summary.className = 'merge-summary';
  box.appendChild(summary);
}

// 依目前選擇更新：主按鈕文字、連結清單的「已在站上／新增」標記、類型按鈕標記、摘要
function applySiteMarks(): void {
  const label = submitLabel(lookupCandidates, pickedChoice);
  const btn = $('btnSubmit') as HTMLButtonElement;
  // 有候選卡時，點卡片只是選擇，真正送出要按這顆大確認鈕（避免誤觸就寫入）
  const confirmText = lookupCandidates.length > 0 && !label.disabled ? `確認：${label.text}` : label.text;
  if (btn.dataset.sending !== '1') {
    const local = saveTarget === 'local';
    btn.textContent = local ? (localMatch ? `補充到「${localMatch.name}」` : '存到我的電腦') : confirmText;
    btn.disabled = local ? false : label.disabled;
  }

  const cand = pickedCandidate();
  const checked = [...allDiscoveredUrls].filter(u => !uncheckedUrls.has(u) && !isNonAccount(u));
  const plan = cand ? planMerge(cand, checked, [], normalizeUrlKey) : null;
  const localMode = saveTarget === 'local';
  const have = localMode
    ? (localMatch ? new Set(localMatch.links.map(l => normalizeUrlKey(l.url))) : null)
    : cand ? new Set((cand.accounts ?? []).map(a => normalizeUrlKey(a.url))) : null;
  document.querySelectorAll<HTMLElement>('#previewList .preview-item').forEach(item => {
    const url = item.dataset.url ?? '';
    const badge = item.querySelector<HTMLElement>('.site-badge');
    if (!badge) return;
    const nonAccount = isNonAccount(url);
    const known = !!have && !nonAccount && have.has(normalizeUrlKey(url));
    const fresh = !!have && !nonAccount && !known;
    badge.textContent = known ? (localMode ? '已存過' : '已在站上') : fresh ? '新增' : '';
    badge.className = 'site-badge' + (known ? ' known' : fresh ? ' fresh' : '');
  });
  const summary = document.getElementById('mergeSummary');
  if (summary) {
    summary.textContent = cand && plan
      ? `站上已有 ${cand.accounts?.length ?? 0} 條連結；這次勾選 ${checked.length} 條，其中 ${plan.added.length} 條是新增` +
        ''
      : '';
  }
}

function showNameChoice(candidates: NameCandidate[]): void {
  const list = $('nameChoiceList');
  list.textContent = '';
  const add = (label: string, choice: NameChoice): void => {
    const btn = document.createElement('button');
    btn.className = 'btn secondary name-choice-btn';
    btn.textContent = label;
    btn.addEventListener('click', () => { showView('loading'); void submitArtist(choice); });
    list.appendChild(btn);
  };
  for (const c of candidates) {
    list.appendChild(createCandidateCard(c));
    add(candidateLabel(c), { mergeInto: c.id });
  }
  add('不是同一位：另外建立新卡', { forceNew: true });
  showView('nameChoiceView');
}

// 伺服器儲存的網址就是送出的網址，所以名稱要用同一個網址當鍵
function namesFor(urls: string[]): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const u of urls) {
    const n = nameByUrl.get(normalizeUrl(u));
    if (n) out[u] = n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function setSubmitting(submitting: boolean): void {
  const btn = $('btnSubmit') as HTMLButtonElement;
  if (submitting) { btn.dataset.sending = '1'; btn.disabled = true; btn.textContent = '送出中...'; return; }
  delete btn.dataset.sending;
  applySiteMarks();
}

// 繪師類型改到存好之後再選（選填，不擋送出），所以送出時不帶類型。
// 成功畫面的類型按鈕：存到網站的卡片用網站的類型投票（一人一類一票，再按收回）；私人卡片直接改本機資料
type TypeTarget = { kind: 'site'; id: string } | { kind: 'local'; id: string };
let typeTarget: TypeTarget | null = null;
function paintTypes(on: ReadonlySet<string>): void {
  document.querySelectorAll<HTMLElement>('#typePicker .type-btn').forEach(b => b.setAttribute('aria-pressed', String(on.has(b.dataset.type ?? ''))));
}
async function showTypePicker(target: TypeTarget): Promise<void> {
  typeTarget = target;
  $('typeStatus').textContent = '';
  paintTypes(new Set());
  if (target.kind === 'local') {
    paintTypes(new Set((await loadPrivate()).find(c => c.id === target.id)?.types ?? []));
    return;
  }
  const r = await fetch(`${API_BASE}/api/artists/${encodeURIComponent(target.id)}/types`, { credentials: 'include' }).catch(() => null);
  if (r?.ok) paintTypes(new Set(((await r.json()) as { type: string; myVote: number }[]).filter(t => t.myVote === 1).map(t => t.type)));
}
document.querySelectorAll<HTMLButtonElement>('#typePicker .type-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    const target = typeTarget;
    const type = btn.dataset.type ?? '';
    if (!target || !type) return;
    const turnOn = btn.getAttribute('aria-pressed') !== 'true';
    btn.disabled = true;
    try {
      if (target.kind === 'local') {
        const cards = await loadPrivate();
        await storePrivate(cards.map(c => c.id !== target.id ? c : {
          ...c, types: turnOn ? [...new Set([...(c.types ?? []), type])] : (c.types ?? []).filter(t => t !== type), updatedAt: Date.now(),
        }));
        btn.setAttribute('aria-pressed', String(turnOn));
      } else {
        const r = await fetch(`${API_BASE}/api/artists/${encodeURIComponent(target.id)}/types/vote`, {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, vote: turnOn ? 1 : 0 }),
        });
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? String(r.status));
        paintTypes(new Set(((await r.json()) as { type: string; myVote: number }[]).filter(t => t.myVote === 1).map(t => t.type)));
      }
    } catch (err) { $('typeStatus').textContent = `存不進去：${(err as Error).message}`; }
    btn.disabled = false;
  });
});

async function submitArtist(explicit?: NameChoice): Promise<void> {
  if (!currentProfile) return;
  const choice = explicit ?? pickedChoice;
  // 合併到既有卡片時，那張卡原本就有的連結不是這次新增的，成功畫面不給移除
  const mergeTarget = choice && 'mergeInto' in choice ? lookupCandidates.find(c => c.id === choice.mergeInto) : undefined;
  const before = new Set((mergeTarget?.accounts ?? []).map(a => normalizeUrlKey(a.url)));

  setSubmitting(true);

  const name = ($('previewName') as HTMLInputElement).value.trim() || undefined;
  const checkedLinks = [...allDiscoveredUrls].filter(u => !uncheckedUrls.has(u) && !isNonAccount(u));

  try {
    const res = await fetch(`${API_BASE}/api/artists`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(withChoice({
        name,
        url: currentProfile.profileUrl,
        // 只送 http(s) 的圖片網址；其他（空字串、相對路徑、data:）一律不送，伺服器會用別的網站的頭像或名字首字
        avatarUrl: currentProfile.avatarUrl && isWebUrl(currentProfile.avatarUrl) ? currentProfile.avatarUrl : undefined,
        extraLinks: checkedLinks.length > 0 ? checkedLinks : undefined,
        names: namesFor([currentProfile.profileUrl, ...checkedLinks]),
      }, choice)),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `伺服器回應異常（HTTP ${res.status}）` }));
      if (res.status === 401) throw new Error('登入已過期，請回網站重新登入後再按重試');
      // 已有同名繪師：不默默合併，讓使用者選「加到那張」或「另建新卡」
      const candidates = parseNameExists(res.status, err);
      if (candidates) {
        setSubmitting(false);
        showNameChoice(candidates);
        return;
      }
      throw new Error(err.error || `HTTP ${res.status}`);
    }

    const added = (await res.json().catch(() => null)) as AddedCard | null;
    await chrome.storage.session.remove(getStorageKey(currentProfile.profileUrl));
    $('successText').textContent = '已加入觀測！';
    (document.querySelector('#successView a[data-site]') as HTMLElement).style.display = '';
    showView('successView');
    void renderAdded(added, before);
    if (added?.id) void showTypePicker({ kind: 'site', id: added.id });
  } catch (err) {
    setSubmitting(false);
    $('errorText').textContent = (err as Error).message;
    showView('errorView');
  }
}

async function init(): Promise<void> {
  cfg = await loadConfig(API_BASE);
  autoDetect = await loadAutoDetect(chrome.storage.local);
  paintAutoDetect();
  await cleanupLeftoverTabs();
  setSubmitting(false);
  showView('loading');

  const user = await checkAuth();
  if (user === 'error') { $('errorText').textContent = '連不上網站，請確認網路連線後重試'; showView('errorView'); return; }
  loggedIn = !!user;
  const savedTarget = (await chrome.storage.local.get('saveTarget')).saveTarget;
  saveTarget = !loggedIn || savedTarget === 'local' ? 'local' : 'site';
  paintSaveTarget();
  $('statusBar').textContent = user ? `👤 ${user.username}` : '未登入';

  // 切回偵測過的分頁時直接用上次的結果，不必再等頁面、等頭像（↻ 重新偵測會清掉）
  const tabUrl = await currentTabUrl();
  const cacheKey = tabUrl ? 'profileOf_' + tabUrl : null;
  const cachedProfile = cacheKey ? ((await chrome.storage.session.get(cacheKey))[cacheKey] as ProfileData | undefined) : undefined;
  const found = cachedProfile ?? await fetchProfileWithRetry();
  if (!found && needsGrant) { showNeedsGrant(needsGrant); return; }
  if (!found) { showView('notProfilePage'); return; }
  if (cacheKey && !cachedProfile) void chrome.storage.session.set({ [cacheKey]: found });
  const profile = await resolveDlsiteCircles(found);

  const saved = await loadState(profile.profileUrl);
  const avatarChanged = saved && profile.avatarUrl && saved.profile.avatarUrl !== profile.avatarUrl;
  if (saved && saved.discoveredUrls.length > 0 && !avatarChanged) {
    saved.profile.avatarUrl = profile.avatarUrl || saved.profile.avatarUrl;
    saved.profile.name = profile.name || saved.profile.name;
    saved.profile.alternateUrls = profile.alternateUrls ?? saved.profile.alternateUrls;
    renderFromState(saved);
  } else {
    if (avatarChanged) await chrome.storage.session.remove(getStorageKey(profile.profileUrl));
    renderProfile(profile);
    // 第一次打開這個頁面才自動偵測；之前偵測過的（renderFromState）已經有結果，不重跑
    if (autoDetect) void smartDetectAll();
  }
}

document.addEventListener('click', (e) => {
  const btn = (e.target as Element).closest('.btn-collapse') as HTMLButtonElement | null;
  if (!btn) return;
  const targetId = btn.dataset.target;
  if (!targetId) return;
  $(targetId).classList.toggle('collapsed');
  btn.classList.toggle('collapsed');
});

// 改了名稱就重新查網站上有沒有同名的繪師（查詢本來就會帶名稱；連結變動時已經會查，名稱變動也要）
$('previewName').addEventListener('input', () => scheduleLookup());
$('btnSubmit').addEventListener('click', () => { void (saveTarget === 'local' ? savePrivateCard() : submitArtist()); });
// 存好之後回到這一頁的新增畫面：重讀側邊欄、重新偵測（剛存的那頁偵測快取已清掉）
$('btnBackToNew').addEventListener('click', () => window.location.reload());
function paintSaveTarget(): void {
  document.querySelectorAll<HTMLButtonElement>('#saveTarget button').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.target === saveTarget));
    if (b.dataset.target === 'site') { b.disabled = !loggedIn; b.title = loggedIn ? '卡片與收藏存在網站' : '登入後才能使用'; }
    else b.title = '只存在這台電腦，不送到網站';
  });
  setPanelMode(saveTarget);
}
document.querySelectorAll<HTMLButtonElement>('#saveTarget button').forEach(b => b.addEventListener('click', () => {
  const next = b.dataset.target === 'local' ? 'local' : 'site';
  if (next === saveTarget || (next === 'site' && !loggedIn)) return;
  saveTarget = next;
  void chrome.storage.local.set({ saveTarget });
  paintSaveTarget();
  scheduleLookup();
  applySiteMarks();
}));

// 存成私人卡片：所有資料只寫進 chrome.storage.local
async function savePrivateCard(): Promise<void> {
  if (!currentProfile) return;
  setSubmitting(true);
  try {
    const checkedLinks = [...allDiscoveredUrls].filter(u => !uncheckedUrls.has(u) && !isNonAccount(u));
    const urls = [...new Set([currentProfile.profileUrl, ...checkedLinks])];
    const names = namesFor(urls) ?? {};
    const links = urls.map(url => ({ url, platformName: identifyPlatform(url).name, ...(names[url] ? { name: names[url] } : {}) }));
    const name = ($('previewName') as HTMLInputElement).value.trim() || currentProfile.name || links[0]?.url || '未命名';
    const avatar = await makeThumb(currentProfile.avatarUrl);
    // 原始頭像網址只記在本機，公開到網站時才送（網站不收縮圖 data URL）
    const avatarSrc = currentProfile.avatarUrl && isWebUrl(currentProfile.avatarUrl) ? currentProfile.avatarUrl : undefined;
    const result = savePrivate(await loadPrivate(), { name, ...(avatar ? { avatar } : {}), ...(avatarSrc ? { avatarSrc } : {}), links }, normalizeUrlKey, Date.now(), () => `local_${crypto.randomUUID()}`);
    await storePrivate(result.cards);
    await chrome.storage.session.remove(getStorageKey(currentProfile.profileUrl));
    $('successText').textContent = result.merged ? `已併入你電腦裡的「${result.saved.name}」` : '已存到你的電腦';
    const box = $('addedBox');
    box.textContent = '';
    box.style.display = '';
    const paintSaved = async (): Promise<void> => {
      const now = (await loadPrivate()).find(c => c.id === result.saved.id);
      box.textContent = '';
      if (!now) { box.textContent = '這張私人卡片已刪除'; return; }
      openPrivateCard(now.id);
      box.appendChild(privateCard(now, () => { void paintSaved(); void refreshPrivateViews(); }, await loadPrivateLists()));
    };
    $('addedLists').textContent = '';
    await paintSaved();
    void showTypePicker({ kind: 'local', id: result.saved.id });
    (document.querySelector('#successView a[data-site]') as HTMLElement).style.display = 'none';
    showView('successView');
    void refreshPrivateViews();
  } catch (err) {
    setSubmitting(false);
    $('errorText').textContent = `存到本機失敗：${(err as Error).message}`;
    showView('errorView');
  }
}
$('btnRetry').addEventListener('click', init);
$('btnNameCancel').addEventListener('click', init);
$('btnSmartDetect').addEventListener('click', smartDetectAll);
function paintAutoDetect(): void {
  const btn = $('autoDetect');
  btn.setAttribute('aria-pressed', String(autoDetect));
  btn.textContent = `自動偵測：${autoDetect ? '開' : '關'}`;
  btn.title = '打開時自動展開簡介裡的全部連結';
}
$('autoDetect').addEventListener('click', () => {
  autoDetect = !autoDetect;
  paintAutoDetect();
  void saveAutoDetect(chrome.storage.local, autoDetect);
  // 現在才打開，而且正在看預覽、還沒偵測過：順手跑一次
  if (autoDetect && $('profilePreview').style.display !== 'none') void smartDetectAll();
});
// 只重新偵測「這一頁」：清掉偵測快取、重讀側邊欄，不重新整理網頁本身
$('btnRefresh').addEventListener('click', () => {
  void chrome.storage.session.clear().then(() => window.location.reload());
});

// 偵測一直等不到時：重新整理網頁本身，等它載完（最多 20 秒）再清快取、重讀側邊欄重新偵測
$('btnReloadPage').addEventListener('click', async () => {
  const btn = $('btnReloadPage') as HTMLButtonElement;
  btn.disabled = true;
  $('loadingText').textContent = '重新整理網頁中…';
  const [tab]: { id?: number }[] = await new Promise(r => chrome.tabs.query({ active: true, currentWindow: true }, r));
  if (tab?.id !== undefined) {
    const tabId = tab.id;
    await new Promise<void>(resolve => {
      const done = (): void => { chrome.tabs.onUpdated.removeListener(onUpdated); clearTimeout(timer); resolve(); };
      const onUpdated = (id: number, info: { status?: string }): void => { if (id === tabId && info.status === 'complete') done(); };
      const timer = setTimeout(done, 20_000);
      chrome.tabs.onUpdated.addListener(onUpdated);
      chrome.tabs.reload(tabId, { bypassCache: true });
    });
  }
  await chrome.storage.session.clear();
  window.location.reload();
});

function showNeedsGrant(base: string): void {
  $('grantHost').textContent = base;
  $('btnGrant').textContent = `允許讀取 ${base}`;
  showView('needsGrant');
}
// 一定要在按鈕的 click 裡直接呼叫 permissions.request（使用者手勢），中間不能先 await 別的東西
$('btnGrant').addEventListener('click', () => {
  const base = needsGrant;
  if (!base) return;
  // 整個網域一起允許（含子網域）：Fanbox 這類每位創作者一個子網域的網站，不會每換一位就再問
  chrome.permissions.request({ origins: grantPatterns(base) }, granted => {
    if (!granted) { $('grantHint').textContent = '沒有允許，這個網站就讀不到。想改變主意可以再按一次。'; return; }
    void chrome.storage.session.clear().then(() => window.location.reload());
  });
});

void initPanel().catch(err => console.error('[DeadLive] panel init failed', err));
void initPanelPrefs().catch(err => console.error('[DeadLive] panel prefs init failed', err));

init().catch(err => {
  console.error('[DeadLive] init failed', err);
  $('errorText').textContent = `載入失敗：${(err as Error).message}`;
  showView('errorView');
});

// 頭部標題點了開主站（新分頁；API_BASE 跟著開發／正式設定走）
document.getElementById('homeLink')?.addEventListener('click', e => {
  e.preventDefault();
  void chrome.tabs.create({ url: `${API_BASE}/` });
});

async function currentTabUrl(): Promise<string | null> {
  const [tab]: { url?: string }[] = await new Promise(r => chrome.tabs.query({ active: true, currentWindow: true }, r));
  return tab?.url ?? null;
}
