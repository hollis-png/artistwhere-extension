// 網站公開清單裡的連結狀態，給私人卡片在本機比對失聯用。
// 跟側邊欄「瀏覽」共用同一份快取（chrome.storage.session，10 分鐘），所以通常不會多下載一次。
import { siteStatusMap, type SiteStatus } from '../shared/private-status';
import { normalizeUrlKey } from '../vendor/public/search';

const CACHE_KEY = 'panelArtistsCache';
const TTL_MS = 10 * 60 * 1000;

let current: SiteStatus = new Map();
let loading: Promise<SiteStatus> | null = null;

/** 目前已知的狀態（還沒載入完是空的，畫面當作「沒有偵測」） */
export function siteStatus(): SiteStatus { return current; }

export function loadSiteStatus(apiBase: string): Promise<SiteStatus> {
  loading ??= (async () => {
    type Cached = { at: number; data: { accounts: { url: string; status: string }[] }[] };
    const cached = (await chrome.storage.session.get(CACHE_KEY).catch(() => ({})) as Record<string, Cached | undefined>)[CACHE_KEY];
    let data = cached && Date.now() - cached.at < TTL_MS && Array.isArray(cached.data) ? cached.data : null;
    if (!data) {
      const r = await fetch(`${apiBase}/api/artists`, { credentials: 'omit' });
      if (!r.ok) throw new Error(String(r.status));
      data = (await r.json()) as Cached['data'];
      await chrome.storage.session.set({ [CACHE_KEY]: { at: Date.now(), data } }).catch(() => { /* 存不下就下次再抓 */ });
    }
    current = siteStatusMap(data, normalizeUrlKey);
    return current;
  })().catch(err => { loading = null; throw err; });
  return loading;
}
