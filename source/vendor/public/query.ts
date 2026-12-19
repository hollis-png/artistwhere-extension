// 搜尋欄的條件語法：一般文字照舊比對名稱與網址，另外可以混入條件，空白隔開、全部要同時符合。
//   link>2  link>=5  連結<=3  連結=1      連結數（比較符：> >= < <= =）
//   event:ff47  活動:ff47|ff46            參加過其中任何一場
//   -event:ff46  -活動:ff46               沒參加過
//   site:pixiv  網站:x|plurk              有該網站的帳號（可寫多個 site:，每個都要有）
//   -site:facebook  -網站:facebook        沒有該網站的帳號
//   type:coser  類型:繪師|vtuber  -type:vtuber  繪師類型（繪師 coser vtuber 手工藝 其他 未標示；一張卡可有多個類型）
//   list:最愛  分類:最愛|待追  -list:黑名單   在（或不在）我的自訂分類裡（名稱的空白省略不寫；要登入）
//   dead:x  陣亡:x|pixiv                  該網站有「已陣亡」的帳號（-dead:x＝該網站沒有陣亡帳號）
//   alive:pixiv  存活:pixiv               該網站有「還在」的帳號；dead:x alive:pixiv 可找 X 沒了但 Pixiv 還在的
//   dead>=1  陣亡>0  陣亡=2               陣亡的連結數
//   work:蔚藍檔案  作品:blue archive|原神   二創參考作品（各種寫法都找得到；-work: 是不是這個作品）
//   state:lost  狀態:部分失效|全失效       整體狀態：正常 ok、部分失效 partial、全失效 lost
//   avatar:none  頭像:無  -avatar:none     沒有頭像（沒存，或只有各站的預設圖）；-avatar:none 或 avatar:有 ＝有頭像
//   changed:7  變化:30                    最近 N 天內有連結失效或恢復
//   added:30  加入:7                      最近 N 天內加入的卡片
//   claimed:yes  認領:是|否  -claimed:yes  繪師本人認領過（或沒有）
//   archive:yes  存檔:有                   有「最後樣貌」可看（要登入）
// 網址裡的冒號（https://…）與 @帳號 都不是條件，照一般文字處理。
import type { SearchableArtist } from './search';
import { typeFromSearch, hasType, type ArtistType } from './artist-types';
import { artistState, type ArtistState } from './artist-state';
import { lacksAvatar } from './avatar';

export interface QueryArtist extends Omit<SearchableArtist, 'accounts'> {
  events?: readonly string[];
  /** 這位繪師所在的、目前使用者的自訂分類名稱 */
  lists?: readonly string[];
  /** 繪師類型 id（artist／coser…）；空或沒有＝未標示 */
  types?: readonly string[];
  /** 二創參考作品；alts 是其他寫法 */
  works?: readonly { name: string; alts?: readonly string[] }[];
  accounts: { url: string; platformName?: string; status?: string }[];
  avatarUrl?: string;
  avatar_url?: string;
  /** 毫秒時間戳 */
  changedAt?: number;
  createdAt?: number;
  claimed?: boolean;
  /** 有「最後樣貌」可看 */
  hasArchive?: boolean;
}

type Compare = '>' | '>=' | '<' | '<=' | '=';

export interface ParsedQuery {
  /** 去掉條件後剩下的文字，交給一般的名稱／網址比對 */
  text: string;
  links: { op: Compare; n: number }[];
  events: { values: string[]; negate: boolean }[];
  sites: { values: string[]; negate: boolean }[];
  lists: { values: string[]; negate: boolean }[];
  dead: { values: string[]; negate: boolean }[];
  alive: { values: string[]; negate: boolean }[];
  deadCount: { op: Compare; n: number }[];
  states: { values: ArtistState[]; negate: boolean }[];
  works: { values: string[]; negate: boolean }[];
  types: { values: (ArtistType | 'unlabeled')[]; negate: boolean }[];
  /** 頭像：none＝只要沒有頭像的，has＝只要有頭像的 */
  avatars: ('none' | 'has')[];
  /** 最近 N 天內有變化／加入 */
  changedDays: number[];
  addedDays: number[];
  claimed: boolean[];
  archive: boolean[];
  /** 看不懂的條件，顯示給使用者而不是悄悄忽略 */
  errors: string[];
}

const LINK_KEYS = new Set(['link', 'links', '連結', '連結數']);
const EVENT_KEYS = new Set(['event', 'events', '活動']);
const TYPE_KEYS = new Set(['type', 'types', '類型', '種類']);
const LIST_KEYS = new Set(['list', 'lists', '收藏', '分類', '清單']);
const SITE_KEYS = new Set(['site', 'sites', 'platform', '網站', '平台']);
const DEAD_KEYS = new Set(['dead', '陣亡', '失聯', '失效', '死亡']);
const ALIVE_KEYS = new Set(['alive', '存活', '還在', '服役']);
const WORK_KEYS = new Set(['work', 'works', '作品', '二創']);
const STATE_KEYS = new Set(['state', 'status', '狀態']);
const AVATAR_KEYS = new Set(['avatar', 'avatars', '頭像']);
const AVATAR_NONE = new Set(['none', 'no', 'missing', '無', '沒有', '沒', '缺']);
const AVATAR_HAS = new Set(['has', 'yes', 'ok', '有']);
const CHANGED_KEYS = new Set(['changed', 'change', '變化', '異動']);
const ADDED_KEYS = new Set(['added', 'new', '加入', '新增']);
const CLAIMED_KEYS = new Set(['claimed', 'claim', '認領']);
const ARCHIVE_KEYS = new Set(['archive', 'archived', '存檔', '最後樣貌']);
const YES = new Set(['yes', 'y', 'true', '是', '有', '已']);
const NO = new Set(['no', 'n', 'false', '否', '沒有', '無', '未']);
const DAY_MS = 86_400_000;
const STATE_VALUES: Record<string, ArtistState> = {
  ok: 'ok', 正常: 'ok',
  partial: 'partial', 部分: 'partial', 部分失聯: 'partial', 部分失效: 'partial',
  lost: 'lost', 全失聯: 'lost', 全部失聯: 'lost', 全失效: 'lost', 全部失效: 'lost',
};

// 常見縮寫與別名 → 平台名稱（比對時已去掉括號並轉小寫）
const SITE_ALIASES: Record<string, string> = {
  x: 'twitter', twitter: 'twitter', 推特: 'twitter', fb: 'facebook', 臉書: 'facebook', ig: 'instagram', yt: 'youtube',
  巴哈: '巴哈姆特', bahamut: '巴哈姆特', 噗浪: 'plurk', 可洛斯: 'clibo',
};

/** 分類名稱比對：不分大小寫、忽略空白（搜尋欄裡空白會把條件切開，所以名稱裡的空白不用打） */
export const listKey = (s: string): string => s.toLowerCase().replace(/\s+/g, '');

const normSite = (s: string): string => {
  const v = s.toLowerCase().replace(/\s*\(.*?\)\s*/g, '').trim();
  return SITE_ALIASES[v] ?? v;
};

export function parseQuery(input: string): ParsedQuery {
  const out: ParsedQuery = { text: '', links: [], events: [], sites: [], lists: [], dead: [], alive: [], deadCount: [], states: [], works: [], types: [], avatars: [], changedDays: [], addedDays: [], claimed: [], archive: [], errors: [] };
  const rest: string[] = [];
  for (const token of input.split(/\s+/).filter(Boolean)) {
    // 連結數：key + 比較符 + 數字
    const cmp = /^([^\s<>=:|]+?)(>=|<=|>|<|=)(.*)$/.exec(token);
    if (cmp && LINK_KEYS.has(cmp[1].toLowerCase())) {
      if (/^\d+$/.test(cmp[3])) out.links.push({ op: cmp[2] as Compare, n: Number(cmp[3]) });
      else out.errors.push(`「${token}」：連結數要寫數字，例如 link>2`);
      continue;
    }
    if (cmp && DEAD_KEYS.has(cmp[1].toLowerCase())) {
      if (/^\d+$/.test(cmp[3])) out.deadCount.push({ op: cmp[2] as Compare, n: Number(cmp[3]) });
      else out.errors.push(`「${token}」：失效的連結數要寫數字，例如 dead>=1`);
      continue;
    }
    // 活動／網站：[-]key:value[|value]。網址（有 ://）與含斜線的字串不是條件。
    const kv = /^(-?)([^\s:/@|<>=]+):(.*)$/.exec(token);
    if (kv && !token.includes('/')) {
      const key = kv[2].toLowerCase();
      const negate = kv[1] === '-';
      if (TYPE_KEYS.has(key)) {
        const words = kv[3].split('|').map(v => v.trim()).filter(Boolean);
        const values = words.map(typeFromSearch);
        if (words.length === 0) out.errors.push(`「${token}」：冒號後面要寫類型，例如 ${kv[2]}:coser`);
        else if (values.includes(null)) out.errors.push(`「${token}」：不認得「${words[values.indexOf(null)]}」這個類型（可用 繪師、coser、vtuber、手工藝、其他、未標示）`);
        else out.types.push({ values: values as (ArtistType | 'unlabeled')[], negate: kv[1] === '-' });
        continue;
      }
      if (AVATAR_KEYS.has(key)) {
        const v = kv[3].trim().toLowerCase();
        const kind = AVATAR_NONE.has(v) ? 'none' : AVATAR_HAS.has(v) ? 'has' : null;
        if (!kind) out.errors.push(`「${token}」：頭像條件要寫 none（沒有頭像）或 has（有頭像），例如 ${kv[2]}:none`);
        else out.avatars.push(negate ? (kind === 'none' ? 'has' : 'none') : kind);
        continue;
      }
      if (CHANGED_KEYS.has(key) || ADDED_KEYS.has(key)) {
        const m = /^(\d+)(d|天)?$/i.exec(kv[3].trim());
        if (!m || Number(m[1]) < 1) out.errors.push(`「${token}」：冒號後面要寫天數，例如 ${kv[2]}:7`);
        else (CHANGED_KEYS.has(key) ? out.changedDays : out.addedDays).push(Number(m[1]));
        continue;
      }
      if (CLAIMED_KEYS.has(key) || ARCHIVE_KEYS.has(key)) {
        const v = kv[3].trim().toLowerCase();
        const yes = YES.has(v) ? true : NO.has(v) ? false : null;
        if (yes === null) out.errors.push(`「${token}」：要寫 yes 或 no，例如 ${kv[2]}:yes`);
        else (CLAIMED_KEYS.has(key) ? out.claimed : out.archive).push(negate ? !yes : yes);
        continue;
      }
      if (STATE_KEYS.has(key)) {
        const words = kv[3].split('|').map(v => v.trim().toLowerCase()).filter(Boolean);
        const bad = words.find(w => !Object.hasOwn(STATE_VALUES, w));
        if (words.length === 0) out.errors.push(`「${token}」：冒號後面要寫狀態，例如 ${kv[2]}:lost`);
        else if (bad) out.errors.push(`「${token}」：不認得「${bad}」這個狀態（可用 正常、部分失效、全失效，或 ok、partial、lost）`);
        else out.states.push({ values: words.map(w => STATE_VALUES[w]), negate });
        continue;
      }
      const target = EVENT_KEYS.has(key) ? out.events : SITE_KEYS.has(key) ? out.sites : LIST_KEYS.has(key) ? out.lists : DEAD_KEYS.has(key) ? out.dead : ALIVE_KEYS.has(key) ? out.alive : WORK_KEYS.has(key) ? out.works : null;
      if (!target) {
        // 不認得的 key：看起來像「條件:內容」就提醒，免得拼錯被當成名字搜不到
        if (/^[a-z\u4e00-\u9fff]{2,12}$/i.test(kv[2]) && kv[3] !== '') out.errors.push(`「${token}」：不認得「${kv[2]}」這個條件（可用 link、event、avatar、site、list、type、dead、alive、state、work、changed、added、claimed、archive）`);
        else rest.push(token);
        continue;
      }
      const values = kv[3].split('|').map(v => v.trim()).filter(Boolean);
      if (values.length === 0) { out.errors.push(`「${token}」：冒號後面要寫內容，例如 ${kv[2]}:ff47`); continue; }
      if (target === out.works && values.every(v => v.length < 2)) { out.errors.push(`「${token}」：作品名至少要兩個字，一個字會幾乎全部符合`); continue; }
      target.push({ values, negate });
      continue;
    }
    rest.push(token);
  }
  out.text = rest.join(' ');
  return out;
}

export function hasConditions(q: ParsedQuery): boolean {
  return q.links.length > 0 || q.events.length > 0 || q.sites.length > 0 || q.lists.length > 0 || q.types.length > 0 || q.dead.length > 0 || q.alive.length > 0 || q.deadCount.length > 0 || q.states.length > 0 || q.works.length > 0 || q.avatars.length > 0
    || q.changedDays.length > 0 || q.addedDays.length > 0 || q.claimed.length > 0 || q.archive.length > 0;
}

function compare(n: number, op: Compare, target: number): boolean {
  switch (op) {
    case '>': return n > target;
    case '>=': return n >= target;
    case '<': return n < target;
    case '<=': return n <= target;
    case '=': return n === target;
  }
}

/** 只判斷條件部分；文字部分由 matchArtist 處理。出錯的條件不參與判斷（錯誤另外顯示）。 */
export function matchesConditions(artist: QueryArtist, q: ParsedQuery, now = Date.now()): boolean {
  const count = artist.accounts.length;
  const within = (t: number | undefined, days: number): boolean => !!t && t <= now + DAY_MS && now - t < days * DAY_MS;
  if (!q.changedDays.every(d => within(artist.changedAt, d))) return false;
  if (!q.addedDays.every(d => within(artist.createdAt, d))) return false;
  if (!q.claimed.every(want => Boolean(artist.claimed) === want)) return false;
  if (!q.archive.every(want => Boolean(artist.hasArchive) === want)) return false;
  if (q.avatars.length > 0) {
    const none = lacksAvatar(artist.avatarUrl ?? artist.avatar_url ?? '');
    if (!q.avatars.every(a => (a === 'none') === none)) return false;
  }
  if (!q.links.every(c => compare(count, c.op, c.n))) return false;

  const events = new Set((artist.events ?? []).map(e => e.toLowerCase()));
  for (const c of q.events) {
    const has = c.values.some(v => events.has(v.toLowerCase()));
    if (has === c.negate) return false;
  }

  for (const c of q.types) {
    const has = c.values.some(v => hasType(artist.types, v));
    if (has === c.negate) return false;
  }

  const mine = new Set((artist.lists ?? []).map(listKey));
  for (const c of q.lists) {
    const has = c.values.some(v => mine.has(listKey(v)));
    if (has === c.negate) return false;
  }

  const siteMatch = (sites: Set<string>, v: string): boolean => {
    const want = normSite(v);
    return sites.has(want) || (want.length >= 3 && [...sites].some(s => s.startsWith(want)));
  };
  const siteSet = (accs: QueryArtist['accounts']): Set<string> => new Set(accs.map(a => normSite(a.platformName ?? 'Link')));

  const sites = siteSet(artist.accounts);
  for (const c of q.sites) {
    if (c.values.some(v => siteMatch(sites, v)) === c.negate) return false;
  }

  // 陣亡／還在：只看該狀態的帳號所屬的網站（沒有 status 欄位的視為還在）
  // 每次畫面更新都會對每位繪師判斷一次，沒用到的條件就不要算
  const isDead = (a: { status?: string }): boolean => a.status === 'dead';
  if (q.dead.length > 0) {
    const deadSites = siteSet(artist.accounts.filter(isDead));
    for (const c of q.dead) if (c.values.some(v => siteMatch(deadSites, v)) === c.negate) return false;
  }
  if (q.alive.length > 0) {
    const aliveSites = siteSet(artist.accounts.filter(a => !isDead(a)));
    for (const c of q.alive) if (c.values.some(v => siteMatch(aliveSites, v)) === c.negate) return false;
  }
  if (q.deadCount.length > 0) {
    const deadN = artist.accounts.filter(isDead).length;
    if (!q.deadCount.every(c => compare(deadN, c.op, c.n))) return false;
  }

  // 作品：比對作品名與其他寫法（不分大小寫、全半形，子字串即可；兩個字以上才算，避免一個字全中）
  const norm = (x: string): string => x.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  for (const c of q.works) {
    const has = c.values.some(v => {
      const want = norm(v);
      return want.length >= 2 && (artist.works ?? []).some(w => [w.name, ...(w.alts ?? [])].some(n => norm(n).includes(want)));
    });
    if (has === c.negate) return false;
  }

  if (q.states.length > 0) {
    const state = artistState(artist.accounts.map(a => ({ status: a.status ?? 'alive' })));
    for (const c of q.states) if (c.values.includes(state) === c.negate) return false;
  }
  return true;
}
