// 繪師類型：一張卡可以同時屬於多種（例如繪師兼 Vtuber）；一個都沒有就是「未標示」。
// 前後端與匯入腳本共用，所以只放不依賴 DOM 與資料庫的純函式。
export const ARTIST_TYPES = ['artist', 'coser', 'vtuber', 'craft', 'group', 'other'] as const;
export type ArtistType = typeof ARTIST_TYPES[number];

export const TYPE_LABELS: Record<ArtistType, string> = {
  artist: '繪師', coser: 'Coser', vtuber: 'Vtuber', craft: '手工藝／模型', group: '團體', other: '其他',
};
// ── 類別由大家一起決定（只在內部投票，畫面上不顯示票數）：每人一票，累計分數達門檻才公開顯示 ──
/** 一般使用者一票的權重；管理員一票等於兩個人，所以管理員單獨就能決定 */
export const VOTE_WEIGHT = 1;
export const ADMIN_VOTE_WEIGHT = 2;
/** 認領本人的一票：他最清楚自己是什麼身分，所以單獨就能決定，高過一般使用者累計的票與匯入的基本分 */
export const CLAIMANT_VOTE_WEIGHT = 10;
/** 這張卡已有人認領時，管理員的一票要高過本人，才能糾正錯誤 */
export const ADMIN_VOTE_WEIGHT_CLAIMED = CLAIMANT_VOTE_WEIGHT + ADMIN_VOTE_WEIGHT;
/** 分數達到這個數字，標籤（或類別）才顯示在卡片上 */
export const TAG_SHOW_SCORE = 2;
/** 匯入或擴充勾選的類別的基本分：比門檻多 1，所以要兩位一般使用者反對才會隱藏（管理員一票就夠） */
export const SEED_SCORE = TAG_SHOW_SCORE + 1;

/** 沒有任何類型時的顯示與篩選名稱 */
export const UNLABELED = '未標示';

export const isArtistType = (v: unknown): v is ArtistType => typeof v === 'string' && (ARTIST_TYPES as readonly string[]).includes(v);

/** 只留合法的類型、去重、照固定順序；其他東西一律丟掉（伺服器收到使用者送來的類型時用）。 */
export function cleanTypes(input: unknown): ArtistType[] {
  if (!Array.isArray(input)) return [];
  const set = new Set(input.filter(isArtistType));
  return ARTIST_TYPES.filter(t => set.has(t));
}

// 表單裡常夾帶地區或備註，不是類型
const REGIONS = new Set(['日本', '香港', '韓國', '中國', '台灣', '臺灣', '澳門', '馬來西亞', '新加坡', '泰國', '美國', '海外', '大陸']);

/**
 * 把展覽表單「創作者類型」欄位的自由文字化成類型。
 * 例：「繪師，Vtuber」→ 繪師＋Vtuber；「Coser?」→ Coser；「繪師，日本」→ 繪師；「學生社團」→ 其他；空白 → 沒有（未標示）。
 */
export function normalizeCreatorTypes(raw: string): ArtistType[] {
  const found = new Set<ArtistType>();
  for (const part of raw.split(/[,，、/／;；\n+＋&]+/)) {
    const t = part.trim().replace(/[?？!！]+$/, '').trim();
    if (!t || REGIONS.has(t)) continue;
    const l = t.toLowerCase();
    let matched = false;
    if (/繪師|画師|畫師|插畫|漫畫家|illustrator/.test(l)) { found.add('artist'); matched = true; }
    if (/coser|cosplay/.test(l)) { found.add('coser'); matched = true; }
    if (/vtuber|vtube|虛擬|v-?tuber/.test(l)) { found.add('vtuber'); matched = true; }
    if (/手工|模型|娃|周邊|手作|craft/.test(l)) { found.add('craft'); matched = true; }
    if (!matched) found.add('other');
  }
  return ARTIST_TYPES.filter(t => found.has(t));
}

const SEARCH_ALIASES: Record<string, ArtistType | 'unlabeled'> = {
  artist: 'artist', 繪師: 'artist', 畫師: 'artist',
  coser: 'coser', cosplay: 'coser', cos: 'coser',
  vtuber: 'vtuber', v: 'vtuber', 虛擬: 'vtuber',
  craft: 'craft', 手工藝: 'craft', 模型: 'craft', '手工藝模型': 'craft', '手工藝／模型': 'craft',
  group: 'group', 團體: 'group', 社團: 'group', circle: 'group',
  other: 'other', 其他: 'other',
  none: 'unlabeled', 未標示: 'unlabeled', 未分類: 'unlabeled',
};

/** 搜尋條件 type: 後面的字 → 類型（找不到回 null，呼叫端提示使用者） */
export function typeFromSearch(word: string): ArtistType | 'unlabeled' | null {
  return SEARCH_ALIASES[word.trim().toLowerCase()] ?? null;
}

/** 這位繪師有沒有符合某個類型（'unlabeled' 代表一個類型都沒有） */
export function hasType(types: readonly string[] | undefined, want: ArtistType | 'unlabeled'): boolean {
  const list = types ?? [];
  return want === 'unlabeled' ? list.length === 0 : list.includes(want);
}
