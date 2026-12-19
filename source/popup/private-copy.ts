// 把拖進來的東西存成私人卡片：網站繪師、網頁連結，或把連結補進某張私人卡片。側邊欄和整理頁共用。
// 只寫 chrome.storage.local；頭像會從原網址下載縮圖（跟「這一頁」存私人卡片一樣），不經過網站。
import { savePrivate, type PrivateCard, type PrivateLink } from '../shared/private-cards';
import { nameFromUrl, type DragSiteArtist } from '../shared/card-drag';
import { normalizeUrlKey } from '../vendor/public/search';
import { identifyPlatform, cleanLink, isOwnSite } from '../vendor/platforms';
import { loadPrivate, storePrivate, makeThumb, makeThumbFromSite } from './private-store';

const newId = (): string => `local_${crypto.randomUUID()}`;

/** 先用 fetch 讀（有網站權限的網域不受跨網域限制，例如本站頭像），讀不到再用圖片載入 */
async function thumbOf(url: string | undefined): Promise<string | undefined> {
  if (!url) return undefined;
  return (await makeThumbFromSite(url)) ?? (await makeThumb(url));
}

function withList(card: PrivateCard, listId: string | undefined): PrivateCard {
  if (!listId || (card.listIds ?? []).includes(listId)) return card;
  return { ...card, listIds: [...(card.listIds ?? []), listId] };
}

/** 存一張並（選擇性）放進收藏夾；有相同連結的私人卡片就併進去 */
async function saveOne(input: { name: string; avatar?: string; links: PrivateLink[]; types?: string[]; publishedId?: string }, listId?: string): Promise<{ card: PrivateCard; merged: boolean }> {
  const result = savePrivate(await loadPrivate(), input, normalizeUrlKey, Date.now(), newId);
  const card = withList(result.saved, listId);
  await storePrivate(result.cards.map(c => (c.id === card.id ? card : c)));
  return { card, merged: result.merged };
}

/**
 * 網站繪師 → 私人卡片。私人卡片沒有失效偵測，所以只存還在的連結（全部失效才全存，至少留得住舊網址）。
 * 回傳給提示用的文字。
 */
export async function siteArtistsToPrivate(artists: readonly DragSiteArtist[], listId?: string): Promise<{ saved: number; merged: number; names: string[] }> {
  let merged = 0;
  const names: string[] = [];
  for (const a of artists) {
    const alive = a.accounts.filter(x => x.status === 'alive');
    const links = (alive.length ? alive : a.accounts).map(x => ({ url: x.url, platformName: x.platformName, ...(x.name ? { name: x.name } : {}) }));
    const avatar = await thumbOf(a.avatarUrl);
    // 從網站複製來的：記下網站卡片 id，之後「公開到網站」會變成只同步新連結，不會另建一張
    const r = await saveOne({ name: a.name, ...(avatar ? { avatar } : {}), links, ...(a.types?.length ? { types: a.types } : {}), publishedId: a.id }, listId);
    if (r.merged) merged++;
    names.push(r.card.name);
  }
  return { saved: artists.length, merged, names };
}

/** 網址清理：去追蹤參數、排除本站網址 */
function cleanUrls(urls: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of urls) {
    let url: string;
    try { url = cleanLink(raw); } catch { continue; }
    if (isOwnSite(url)) continue;
    out.push(url);
  }
  return out;
}

const toLink = (url: string): PrivateLink => ({ url, platformName: identifyPlatform(url).name });

/** 拖進來的網頁連結 → 一張新的私人卡片（多條連結算同一位）。名稱先用網址猜，之後可改 */
export async function urlsToPrivate(urls: readonly string[], listId?: string): Promise<{ card: PrivateCard; merged: boolean } | null> {
  const clean = cleanUrls(urls);
  if (!clean.length) return null;
  return saveOne({ name: nameFromUrl(clean[0]), links: clean.map(toLink) }, listId);
}

/** 把連結補進指定的私人卡片；回傳實際新增幾條 */
export async function addUrlsToCard(cardId: string, urls: readonly string[]): Promise<{ name: string; added: number } | null> {
  const clean = cleanUrls(urls);
  const cards = await loadPrivate();
  const target = cards.find(c => c.id === cardId);
  if (!target || !clean.length) return null;
  const have = new Set(target.links.map(l => normalizeUrlKey(l.url)));
  const fresh = clean.filter(u => !have.has(normalizeUrlKey(u)));
  if (!fresh.length) return { name: target.name, added: 0 };
  const next = { ...target, links: [...target.links, ...fresh.map(toLink)], updatedAt: Date.now() };
  await storePrivate(cards.map(c => (c.id === cardId ? next : c)));
  return { name: target.name, added: fresh.length };
}

/** 私人卡片放進收藏夾（已在裡面的不動）；回傳實際放進幾張 */
export async function privateIntoList(ids: readonly string[], listId: string): Promise<number> {
  const cards = await loadPrivate();
  let n = 0;
  const next = cards.map(c => {
    if (!ids.includes(c.id) || (c.listIds ?? []).includes(listId)) return c;
    n++;
    return { ...c, listIds: [...(c.listIds ?? []), listId], updatedAt: Date.now() };
  });
  if (n) await storePrivate(next);
  return n;
}

/** 刪除私人卡片；回傳被刪掉的卡，讓提示可以「復原」 */
export async function deletePrivateCards(ids: readonly string[]): Promise<PrivateCard[]> {
  const cards = await loadPrivate();
  const removed = cards.filter(c => ids.includes(c.id));
  if (removed.length) await storePrivate(cards.filter(c => !ids.includes(c.id)));
  return removed;
}

/** 復原刪除：放回去（同 id 已經存在的不重複放） */
export async function restorePrivateCards(removed: readonly PrivateCard[]): Promise<void> {
  const cards = await loadPrivate();
  const have = new Set(cards.map(c => c.id));
  await storePrivate([...cards, ...removed.filter(c => !have.has(c.id))]);
}
