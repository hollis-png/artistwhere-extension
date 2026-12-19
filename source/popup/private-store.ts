// 私人卡片的讀寫（chrome.storage.local，移除擴充時會被清空）與頭像縮圖
import { PRIVATE_CARDS_KEY, PRIVATE_LISTS_KEY, type PrivateCard, type PrivateList } from '../shared/private-cards';

export async function loadPrivate(): Promise<PrivateCard[]> {
  const got = (await chrome.storage.local.get(PRIVATE_CARDS_KEY))[PRIVATE_CARDS_KEY] as PrivateCard[] | undefined;
  return Array.isArray(got) ? got : [];
}

export async function storePrivate(cards: PrivateCard[]): Promise<void> {
  await chrome.storage.local.set({ [PRIVATE_CARDS_KEY]: cards });
}

export async function loadPrivateLists(): Promise<PrivateList[]> {
  const got = (await chrome.storage.local.get(PRIVATE_LISTS_KEY))[PRIVATE_LISTS_KEY] as PrivateList[] | undefined;
  return Array.isArray(got) ? got : [];
}

export async function storePrivateLists(lists: PrivateList[]): Promise<void> {
  await chrome.storage.local.set({ [PRIVATE_LISTS_KEY]: lists });
}

/** 私人卡片與分類一共用掉多少（配額是整個擴充的 storage.local 共用 10MB） */
export async function privateBytes(): Promise<number> {
  return chrome.storage.local.getBytesInUse([PRIVATE_CARDS_KEY, PRIVATE_LISTS_KEY]);
}

// 摺疊狀態：哪些區塊收起來了（整區用 'section'，分類用分類 id，未分類用 'none'）
const COLLAPSED_KEY = 'privateCollapsed';
export async function loadCollapsed(): Promise<Set<string>> {
  const got = (await chrome.storage.local.get(COLLAPSED_KEY))[COLLAPSED_KEY];
  return new Set(Array.isArray(got) ? got.filter((x): x is string => typeof x === 'string') : []);
}
export async function storeCollapsed(set: Set<string>): Promise<void> {
  await chrome.storage.local.set({ [COLLAPSED_KEY]: [...set] });
}

// 這些圖床有防盜連，擴充無法直接下載，要經過網站的圖片代理；私人卡片不想讓網站看到，所以乾脆不存頭像
const NO_DIRECT_AVATAR = /(^|\.)(pximg\.net|fanbox\.cc|cdninstagram\.com|fbcdn\.net)$/i;
const THUMB = 96;

/** 把頭像縮成 96px 的 JPEG data URL（約 5KB）。下載不了或圖床不允許讀取就回傳 undefined。 */
export function makeThumb(url: string | undefined): Promise<string | undefined> {
  if (!url) return Promise.resolve(undefined);
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || NO_DIRECT_AVATAR.test(u.hostname)) return Promise.resolve(undefined);
  } catch { return Promise.resolve(undefined); }
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(undefined), 8000);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = THUMB;
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        canvas.getContext('2d')?.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, THUMB, THUMB);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      } catch { resolve(undefined); } // 圖床沒給跨網域讀取權限，畫布被汙染就讀不出來
    };
    img.onerror = () => { clearTimeout(timer); resolve(undefined); };
    img.src = url;
  });
}

/**
 * 本站的頭像（/api/avatar/…）轉成縮圖。網站沒有給跨網域讀取的標頭，用 <img> 畫到畫布會被汙染讀不出來；
 * 擴充對 artistwhere.com 有網站權限，用 fetch 讀圖不受這個限制，再自己縮圖。失敗就回傳 undefined（卡片顯示名字首字）。
 */
export async function makeThumbFromSite(url: string): Promise<string | undefined> {
  try {
    const r = await fetch(url, { credentials: 'omit' });
    if (!r.ok || !(r.headers.get('content-type') ?? '').startsWith('image/')) return undefined;
    const bmp = await createImageBitmap(await r.blob());
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = THUMB;
    const side = Math.min(bmp.width, bmp.height);
    canvas.getContext('2d')?.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, THUMB, THUMB);
    bmp.close();
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch { return undefined; }
}
