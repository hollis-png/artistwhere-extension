// 私人卡片：使用者自己整理、只存在這台瀏覽器（chrome.storage.local）。只有使用者按「公開到網站」才會送出（extension/shared/publish.ts）。
// 這裡只放純函式（合併、驗證匯入檔），讀寫 storage 由呼叫端負責，方便測試。

export const PRIVATE_CARDS_KEY = 'privateCards';
export const PRIVATE_LISTS_KEY = 'privateLists';
export const MAX_PRIVATE_LISTS = 50;
export const EXPORT_FORMAT = 'deadlive-private-cards';
const MAX_CARDS = 5000;
const MAX_LINKS = 200;
const MAX_TEXT = 200;
const MAX_URL = 2048;
// 頭像是壓過的小圖 data URL；太大就不收，避免一個匯入檔吃光 10MB 配額
const MAX_AVATAR = 60_000;

/** dead：使用者手動標失聯（私人卡片不自己偵測，見 private-status.ts） */
export interface PrivateLink { url: string; platformName: string; name?: string; dead?: true; deadAt?: number }
export interface PrivateCard {
  id: string;
  name: string;
  /** 96px 小圖的 data:image/jpeg URL；沒有就顯示名字第一個字 */
  avatar?: string;
  links: PrivateLink[];
  types?: string[];
  /** 放在哪些私人分類（PrivateList.id）；沒有＝未分類 */
  listIds?: string[];
  /** 原始頭像網址（只記在本機）：公開到網站時一起送，網站才有頭像；縮圖 data URL 網站不收 */
  avatarSrc?: string;
  /** 已公開到網站：對應的網站卡片 id 與時間。從網站複製來的卡也會記，之後「同步」只補新連結 */
  publishedId?: string;
  publishedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface PrivateList { id: string; name: string; createdAt: number }

export interface PrivateInput {
  name: string;
  avatar?: string;
  links: PrivateLink[];
  types?: string[];
  avatarSrc?: string;
  publishedId?: string;
}

/**
 * 存一張私人卡片。已有卡片含任一條相同連結（用 keyOf 比對）就併進那張：補上沒有的連結、
 * 有新頭像就換、名稱以這次為準；否則新增一張。回傳新的陣列與存到哪張，不改動傳入的陣列。
 */
export function savePrivate(
  cards: readonly PrivateCard[],
  input: PrivateInput,
  keyOf: (url: string) => string,
  now: number,
  newId: () => string,
): { cards: PrivateCard[]; saved: PrivateCard; merged: boolean } {
  const inputKeys = new Set(input.links.map(l => keyOf(l.url)));
  const target = cards.find(c => c.links.some(l => inputKeys.has(keyOf(l.url))));
  if (!target) {
    const saved: PrivateCard = {
      id: newId(),
      name: input.name,
      ...(input.avatar ? { avatar: input.avatar } : {}),
      links: dedupeLinks(input.links, keyOf),
      ...(input.types?.length ? { types: [...input.types] } : {}),
      ...(input.avatarSrc ? { avatarSrc: input.avatarSrc } : {}),
      ...(input.publishedId ? { publishedId: input.publishedId } : {}),
      createdAt: now,
      updatedAt: now,
    };
    return { cards: [...cards, saved], saved, merged: false };
  }
  const saved: PrivateCard = {
    ...target,
    name: input.name || target.name,
    ...(input.avatar ? { avatar: input.avatar } : {}),
    links: dedupeLinks([...target.links, ...input.links], keyOf),
    ...(input.types?.length ? { types: [...new Set([...(target.types ?? []), ...input.types])] } : {}),
    ...(input.avatarSrc ? { avatarSrc: input.avatarSrc } : {}),
    ...(input.publishedId && !target.publishedId ? { publishedId: input.publishedId } : {}),
    updatedAt: now,
  };
  return { cards: cards.map(c => (c.id === target.id ? saved : c)), saved, merged: true };
}

function dedupeLinks(links: readonly PrivateLink[], keyOf: (url: string) => string): PrivateLink[] {
  const seen = new Set<string>();
  const out: PrivateLink[] = [];
  for (const l of links) {
    const k = keyOf(l.url);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ ...l });
  }
  return out;
}

export function exportPrivate(cards: readonly PrivateCard[], lists: readonly PrivateList[], now: number): string {
  return JSON.stringify({ format: EXPORT_FORMAT, version: 2, exportedAt: now, lists, cards }, null, 2);
}

// ── 私人分類：名稱不可空白、不可重複（不分大小寫），最多 MAX_PRIVATE_LISTS 個 ──
function checkListName(lists: readonly PrivateList[], name: string, exceptId?: string): string {
  const n = name.trim();
  if (!n) throw new Error('分類名稱不能空白');
  if (n.length > 40) throw new Error('分類名稱最多 40 字');
  if (lists.some(l => l.id !== exceptId && l.name.toLowerCase() === n.toLowerCase())) throw new Error('已經有同名的分類');
  return n;
}

export function addList(lists: readonly PrivateList[], name: string, now: number, newId: () => string): PrivateList[] {
  if (lists.length >= MAX_PRIVATE_LISTS) throw new Error(`分類最多 ${MAX_PRIVATE_LISTS} 個`);
  return [...lists, { id: newId(), name: checkListName(lists, name), createdAt: now }];
}

export function renameList(lists: readonly PrivateList[], id: string, name: string): PrivateList[] {
  const n = checkListName(lists, name, id);
  return lists.map(l => (l.id === id ? { ...l, name: n } : l));
}

/** 刪掉分類：卡片本身留著，只是不再屬於這個分類 */
export function removeList(lists: readonly PrivateList[], cards: readonly PrivateCard[], id: string): { lists: PrivateList[]; cards: PrivateCard[] } {
  return {
    lists: lists.filter(l => l.id !== id),
    cards: cards.map(c => (c.listIds?.includes(id) ? { ...c, listIds: c.listIds.filter(x => x !== id) } : c)),
  };
}

export function toggleCardList(card: PrivateCard, listId: string): PrivateCard {
  const now = card.listIds ?? [];
  return { ...card, listIds: now.includes(listId) ? now.filter(x => x !== listId) : [...now, listId] };
}

const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isWebUrl = (v: unknown): v is string => {
  if (!isStr(v, MAX_URL)) return false;
  try { const u = new URL(v); return u.protocol === 'https:' || u.protocol === 'http:'; } catch { return false; }
};

/** 檢查匯入檔：格式不對就丟錯；個別壞掉的卡片或連結直接略過，回傳能用的部分與略過數。 */
export function parseImport(text: string): { cards: PrivateCard[]; lists: PrivateList[]; skipped: number } {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('檔案不是 JSON'); }
  const root = data as { format?: unknown; cards?: unknown };
  if (root?.format !== EXPORT_FORMAT || !Array.isArray(root.cards)) throw new Error('不是「繪師去哪了」私人卡片的匯出檔');
  if (root.cards.length > MAX_CARDS) throw new Error(`卡片太多（上限 ${MAX_CARDS} 張）`);
  const rawLists = Array.isArray((root as { lists?: unknown }).lists) ? (root as { lists: unknown[] }).lists : [];
  const lists: PrivateList[] = [];
  for (const raw of rawLists.slice(0, MAX_PRIVATE_LISTS)) {
    const l = raw as Partial<PrivateList>;
    if (isStr(l?.id, 100) && l.id && isStr(l.name, 40) && l.name.trim() && !lists.some(x => x.id === l.id)) {
      lists.push({ id: l.id, name: l.name.trim(), createdAt: typeof l.createdAt === 'number' ? l.createdAt : 0 });
    }
  }
  const listIds = new Set(lists.map(l => l.id));
  const cards: PrivateCard[] = [];
  let skipped = 0;
  for (const raw of root.cards as unknown[]) {
    const c = raw as Partial<PrivateCard>;
    if (!isStr(c?.id, 100) || !c.id || !isStr(c.name, MAX_TEXT) || !Array.isArray(c.links)) { skipped++; continue; }
    const links = c.links.slice(0, MAX_LINKS)
      .filter((l): l is PrivateLink => isWebUrl(l?.url) && isStr(l.platformName, MAX_TEXT) && (l.name === undefined || isStr(l.name, MAX_TEXT)))
      .map(l => ({ url: l.url, platformName: l.platformName, ...(l.name ? { name: l.name } : {}), ...(l.dead === true ? { dead: true as const, ...(typeof l.deadAt === 'number' ? { deadAt: l.deadAt } : {}) } : {}) }));
    const avatar = isStr(c.avatar, MAX_AVATAR) && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(c.avatar) ? c.avatar : undefined;
    const types = Array.isArray(c.types) ? c.types.filter(t => isStr(t, 20)) : [];
    const createdAt = typeof c.createdAt === 'number' ? c.createdAt : 0;
    const avatarSrc = isWebUrl(c.avatarSrc) ? c.avatarSrc : undefined;
    const publishedId = isStr(c.publishedId, 100) && c.publishedId ? c.publishedId : undefined;
    const inLists = Array.isArray(c.listIds) ? [...new Set(c.listIds.filter(x => typeof x === 'string' && listIds.has(x)))] : [];
    cards.push({
      id: c.id,
      name: c.name,
      ...(avatar ? { avatar } : {}),
      links,
      ...(types.length ? { types } : {}),
      ...(inLists.length ? { listIds: inLists } : {}),
      ...(avatarSrc ? { avatarSrc } : {}),
      ...(publishedId ? { publishedId, ...(typeof c.publishedAt === 'number' ? { publishedAt: c.publishedAt } : {}) } : {}),
      createdAt,
      updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : createdAt,
    });
  }
  return { cards, lists, skipped };
}

/** 匯入分類：同 id 的保留現有名稱；新分類若跟現有的同名，就併進現有那個（卡片的分類 id 跟著換）。 */
export function mergeImportedLists(current: readonly PrivateList[], incoming: readonly PrivateList[], cards: readonly PrivateCard[]): { lists: PrivateList[]; cards: PrivateCard[] } {
  const lists = [...current];
  const remap = new Map<string, string>();
  for (const l of incoming) {
    if (lists.some(x => x.id === l.id)) continue;
    const same = lists.find(x => x.name.toLowerCase() === l.name.toLowerCase());
    if (same) { remap.set(l.id, same.id); continue; }
    if (lists.length >= MAX_PRIVATE_LISTS) { remap.set(l.id, ''); continue; }
    lists.push(l);
  }
  if (remap.size === 0) return { lists, cards: [...cards] };
  return {
    lists,
    cards: cards.map(c => {
      if (!c.listIds?.some(id => remap.has(id))) return c;
      const ids = [...new Set(c.listIds.map(id => remap.get(id) ?? id).filter(Boolean))];
      return { ...c, listIds: ids };
    }),
  };
}

/** 匯入：同 id 的以較新的 updatedAt 為準，其餘照舊並排在後面。 */
export function mergeImported(current: readonly PrivateCard[], incoming: readonly PrivateCard[]): { cards: PrivateCard[]; added: number; updated: number } {
  const byId = new Map(current.map(c => [c.id, c]));
  let added = 0;
  let updated = 0;
  for (const c of incoming) {
    const old = byId.get(c.id);
    if (!old) { byId.set(c.id, c); added++; }
    else if (c.updatedAt > old.updatedAt) { byId.set(c.id, c); updated++; }
  }
  return { cards: [...byId.values()], added, updated };
}
