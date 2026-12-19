// 拖曳卡片與連結的共用格式：側邊欄、整理頁（新分頁）都用同一種資料，所以兩邊可以互相拖。
// 純函式；實際存檔在 extension/popup/private-copy.ts。

/** 我們自己的拖曳資料型別。同一個擴充的頁面之間讀得到，一般網頁讀不到內容 */
export const CARD_DRAG = 'application/x-deadlive-card';

/** 網站繪師拖曳時帶的資料：夠存成私人卡片，不必再查網站。avatarUrl 是完整網址 */
export interface DragSiteArtist {
  id: string;
  name: string;
  avatarUrl?: string;
  types?: string[];
  accounts: { url: string; platformName: string; status: 'alive' | 'dead'; name?: string }[];
}

export type DragPayload =
  | { kind: 'site'; artists: DragSiteArtist[] }
  | { kind: 'private'; ids: string[] };

const MAX_DRAG_ITEMS = 50;
const MAX_URLS = 20;

interface DataLike { getData(type: string): string; readonly types: readonly string[] }

export function hasCardDrag(dt: DataLike | null | undefined): boolean {
  return !!dt && [...dt.types].includes(CARD_DRAG);
}

/** 從網頁拖進來的連結（不是我們自己的卡片） */
export function hasUrlDrag(dt: DataLike | null | undefined): boolean {
  if (!dt || hasCardDrag(dt)) return false;
  const t = [...dt.types];
  return t.includes('text/uri-list') || t.includes('text/plain');
}

const isWeb = (u: string): boolean => {
  try { const p = new URL(u).protocol; return p === 'http:' || p === 'https:'; } catch { return false; }
};

/** 讀我們的拖曳資料；格式不對（別人塞的、舊版）就回傳 null，不信任內容 */
export function readCardDrag(dt: DataLike | null | undefined): DragPayload | null {
  if (!hasCardDrag(dt)) return null;
  let raw: unknown;
  try { raw = JSON.parse(dt!.getData(CARD_DRAG)); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.kind === 'private' && Array.isArray(r.ids)) {
    const ids = r.ids.filter((x): x is string => typeof x === 'string' && x.length <= 100).slice(0, MAX_DRAG_ITEMS);
    return ids.length ? { kind: 'private', ids } : null;
  }
  if (r.kind === 'site' && Array.isArray(r.artists)) {
    const artists = r.artists.slice(0, MAX_DRAG_ITEMS).flatMap((a): DragSiteArtist[] => {
      if (!a || typeof a !== 'object') return [];
      const x = a as Record<string, unknown>;
      if (typeof x.id !== 'string' || typeof x.name !== 'string' || !Array.isArray(x.accounts)) return [];
      const accounts = x.accounts.flatMap(c => {
        const y = (c ?? {}) as Record<string, unknown>;
        if (typeof y.url !== 'string' || !isWeb(y.url)) return [];
        return [{ url: y.url, platformName: typeof y.platformName === 'string' ? y.platformName : '', status: y.status === 'dead' ? 'dead' as const : 'alive' as const, ...(typeof y.name === 'string' ? { name: y.name } : {}) }];
      });
      if (!accounts.length) return [];
      return [{
        id: x.id, name: x.name.slice(0, 200), accounts,
        ...(typeof x.avatarUrl === 'string' && isWeb(x.avatarUrl) ? { avatarUrl: x.avatarUrl } : {}),
        ...(Array.isArray(x.types) ? { types: x.types.filter((t): t is string => typeof t === 'string').slice(0, 10) } : {}),
      }];
    });
    return artists.length ? { kind: 'site', artists } : null;
  }
  return null;
}

/** 拖進來的網址：text/uri-list 一行一個（# 開頭是註解），沒有就看純文字裡的網址。只收 http(s)、去重、最多 20 條 */
export function droppedUrls(dt: DataLike | null | undefined): string[] {
  if (!dt) return [];
  const list = dt.getData('text/uri-list');
  const lines = list
    ? list.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'))
    : dt.getData('text/plain').split(/\s+/).map(s => s.trim());
  return [...new Set(lines.filter(isWeb))].slice(0, MAX_URLS);
}

const SKIP_SEGMENTS = new Set(['users', 'user', 'u', 'profile', 'profiles', 'channel', 'c', 'en', 'ja', 'zh', 'zh-tw', 'member', 'members', 'artist', 'artists', 'home']);

/** 從網址猜一個暫時的名稱（之後可以改）：x.com/abc → abc、pixiv.net/users/123 → pixiv 123、其他 → 網域 */
export function nameFromUrl(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return url.slice(0, 60); }
  const host = u.hostname.replace(/^www\./, '');
  const segs = u.pathname.split('/').map(s => decodeURIComponent(s).replace(/^@/, '')).filter(s => s && !SKIP_SEGMENTS.has(s.toLowerCase()));
  const last = segs[segs.length - 1];
  if (!last) return host;
  return /^\d+$/.test(last) ? `${host.split('.')[0]} ${last}` : last.slice(0, 60);
}

/**
 * 拖曳中（放開前）瀏覽器只讓頁面看到資料「型別」，看不到內容；所以另外放一個只有型別有意義的標記，
 * 讓接收的一方在拖進來時就知道要顯示哪些放置目標。
 */
const KIND_TYPE = (kind: DragPayload['kind']): string => `${CARD_DRAG}-${kind}`;

interface SettableData { setData(type: string, data: string): void; effectAllowed: string }

export function setCardDrag(dt: SettableData | null | undefined, payload: DragPayload): void {
  if (!dt) return;
  dt.setData(CARD_DRAG, JSON.stringify(payload));
  dt.setData(KIND_TYPE(payload.kind), '1');
  dt.effectAllowed = 'copyMove';
}

/** 正在拖的是什麼：網站繪師、私人卡片、網頁連結，或不相干的東西（null） */
export function dragKind(dt: DataLike | null | undefined): DragPayload['kind'] | 'url' | null {
  if (!dt) return null;
  const t = [...dt.types];
  if (t.includes(KIND_TYPE('site'))) return 'site';
  if (t.includes(KIND_TYPE('private'))) return 'private';
  if (t.includes(CARD_DRAG)) return null;
  return hasUrlDrag(dt) ? 'url' : null;
}
