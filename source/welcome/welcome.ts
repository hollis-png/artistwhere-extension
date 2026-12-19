// 安裝後的說明頁：讓使用者自己選要不要先允許網站權限（manifest 的 optional_host_permissions），
// 之後在側邊欄就不用一個網站一個網站按「允許讀取」。也提供撤銷。
import { COMMON_SITES, ALL_SITES, grantPatterns } from '../shared/grant';
import { initTheme } from '../shared/theme';

void initTheme();

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const commonOrigins = COMMON_SITES.flatMap(s => grantPatterns(s.base));
// manifest 本來就有的網站（網站權限與內容腳本：artistwhere.com、BOOTH、X、Pixiv 等）也會出現在 getAll 裡，不算使用者另外允許的，也不能撤銷
const manifest = chrome.runtime.getManifest();
const required = new Set([...(manifest.host_permissions ?? []), ...(manifest.content_scripts ?? []).flatMap(c => c.matches ?? [])]);

$('siteList').textContent = COMMON_SITES.map(s => s.label).join('、');

async function paint(): Promise<void> {
  const all = await chrome.permissions.contains({ origins: ALL_SITES });
  const common = all || await chrome.permissions.contains({ origins: commonOrigins });
  const granted = (await chrome.permissions.getAll()).origins ?? [];
  const extra = granted.filter(o => !required.has(o));
  // 每個網域請求 http 與 https 兩條，所以除以 2 才是網站數
  $('status').textContent = all ? '✓ 已允許所有網站' : common ? '✓ 已允許常見繪師網站' : extra.length ? `✓ 已允許 ${Math.ceil(extra.length / 2)} 個網站` : '';
  ($('grantAll') as HTMLButtonElement).disabled = all;
  ($('grantCommon') as HTMLButtonElement).disabled = common;
  $('revoke').hidden = extra.length === 0;
}

// permissions.request 一定要在 click 裡直接呼叫（使用者手勢），前面不能先 await 別的東西
const ask = (origins: string[]): void => {
  chrome.permissions.request({ origins }, granted => {
    if (!granted) $('status').textContent = '沒有允許也沒關係，之後遇到時側邊欄會再問。';
    else void paint();
  });
};
$('grantCommon').addEventListener('click', () => ask(commonOrigins));
$('grantAll').addEventListener('click', () => ask(ALL_SITES));
$('revoke').addEventListener('click', async () => {
  const extra = ((await chrome.permissions.getAll()).origins ?? []).filter(o => !required.has(o));
  if (extra.length) await chrome.permissions.remove({ origins: extra });
  await paint();
  $('status').textContent = '已取消，之後遇到時側邊欄會再問。';
});

void paint();
