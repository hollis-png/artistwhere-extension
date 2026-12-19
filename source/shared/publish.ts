// 私人卡片「公開到網站」的純邏輯：預設要新建、補充到哪張、還是略過；送出的內容；伺服器回應怎麼解讀。
// 連網在 extension/popup/publish-api.ts，畫面在 extension/popup/publish-ui.ts。
//
// 伺服器規則（src/routes/artists.ts、src/services/artist.ts），這裡要配合：
// - 跟網站上某張卡有相同連結時，一般使用者不能「另建新卡」（只有管理員可以），只能補充到那張或略過。
// - 只有同名、沒有共同連結時，可以另建（要送 forceNew），伺服器沒帶 forceNew 會回 409 NAME_EXISTS。
// - 沒帶頭像也沒帶 extraLinks 時伺服器會自己去抓那個網址；所以 extraLinks 一律帶（空陣列也算有帶）。
import type { PrivateCard } from './private-cards';

/** 一次最多公開幾張：查重複＋送出各一次，遠低於網站每小時的額度；復原每分鐘 30 次，一批剛好一分鐘內撤得完 */
export const MAX_BATCH = 30;

export interface PublishCandidate {
  id: string;
  name: string;
  avatarUrl?: string;
  accounts: { url: string; platformName: string; name?: string }[];
  /** 這張私人卡的連結中，已經在這張網站卡上的 */
  sharedLinks: string[];
}

export type Decision =
  | { kind: 'new' }
  | { kind: 'merge'; into: string }
  | { kind: 'skip' };

export interface PlanRow {
  cardId: string;
  candidates: PublishCandidate[];
  decision: Decision;
  /** 能不能另建新卡：有共同連結時不行 */
  allowNew: boolean;
  /** 為什麼預設成這樣（顯示給使用者看） */
  reason: string;
}

type KeyOf = (url: string) => string;

/** 私人卡上、這張網站卡還沒有的連結 */
export function newLinksFor(card: PrivateCard, cand: PublishCandidate, keyOf: KeyOf): string[] {
  const have = new Set(cand.accounts.map(a => keyOf(a.url)));
  return card.links.map(l => l.url).filter(u => !have.has(keyOf(u)));
}

/** 依查重複的結果，決定這張預設怎麼處理 */
export function planFor(card: PrivateCard, candidates: readonly PublishCandidate[], keyOf: KeyOf): PlanRow {
  const base = { cardId: card.id, candidates: [...candidates] };
  const published = card.publishedId ? candidates.find(c => c.id === card.publishedId) : undefined;
  if (published) {
    const n = newLinksFor(card, published, keyOf).length;
    return n
      ? { ...base, decision: { kind: 'merge', into: published.id }, allowNew: false, reason: `已公開過，有 ${n} 條新連結可以同步` }
      : { ...base, decision: { kind: 'skip' }, allowNew: false, reason: '已公開過，網站上已經有全部連結' };
  }
  const linked = candidates.filter(c => c.sharedLinks.length > 0).sort((a, b) => b.sharedLinks.length - a.sharedLinks.length);
  if (linked.length) {
    const best = linked[0];
    const n = newLinksFor(card, best, keyOf).length;
    return n
      ? { ...base, decision: { kind: 'merge', into: best.id }, allowNew: false, reason: `網站上的「${best.name}」有 ${best.sharedLinks.length} 條相同連結，會補上 ${n} 條新連結` }
      : { ...base, decision: { kind: 'skip' }, allowNew: false, reason: `網站上的「${best.name}」已經有全部連結` };
  }
  if (candidates.length) {
    return { ...base, decision: { kind: 'skip' }, allowNew: true, reason: '網站上有同名的繪師，請確認是不是同一位' };
  }
  return { ...base, decision: { kind: 'new' }, allowNew: true, reason: '網站上還沒有這位' };
}

export interface SubmitBody {
  name: string;
  url: string;
  extraLinks: string[];
  names?: Record<string, string>;
  avatarUrl?: string;
  types?: string[];
  mergeInto?: string;
  forceNew?: true;
}

const isWeb = (u: string | undefined): u is string => {
  if (!u) return false;
  try { const p = new URL(u).protocol; return p === 'https:' || p === 'http:'; } catch { return false; }
};

/** 送到 POST /api/artists 的內容。決定是略過時回傳 null */
export function submitBody(card: PrivateCard, row: PlanRow): SubmitBody | null {
  if (row.decision.kind === 'skip' || card.links.length === 0) return null;
  const [first, ...rest] = card.links;
  const names = Object.fromEntries(card.links.filter(l => l.name).map(l => [l.url, l.name as string]));
  return {
    name: card.name,
    url: first.url,
    extraLinks: rest.map(l => l.url), // 一律帶，空陣列也帶：伺服器才不會自己去抓外站
    ...(Object.keys(names).length ? { names } : {}),
    ...(isWeb(card.avatarSrc) ? { avatarUrl: card.avatarSrc } : {}),
    ...(card.types?.length ? { types: card.types } : {}),
    ...(row.decision.kind === 'merge' ? { mergeInto: row.decision.into } : {}),
    // 只有同名候選時選了新建：告訴伺服器「確定是不同人」
    ...(row.decision.kind === 'new' && row.candidates.length ? { forceNew: true as const } : {}),
  };
}

export type SubmitResult =
  | { state: 'ok'; artistId: string; undoId?: number; held: number }
  | { state: 'choose'; candidates: PublishCandidate[]; message: string }
  | { state: 'rate_limited'; message: string }
  | { state: 'login'; message: string }
  | { state: 'error'; message: string };

/** 解讀 POST /api/artists 的回應。held：送出的連結中沒出現在回傳卡片上的（等審核，或被擋下） */
export function readSubmit(status: number, json: unknown, sent: readonly string[], keyOf: KeyOf): SubmitResult {
  const j = (json ?? {}) as Record<string, unknown>;
  const msg = typeof j.error === 'string' ? j.error : `失敗（HTTP ${status}）`;
  if (status === 201 || status === 200) {
    if (typeof j.id !== 'string') return { state: 'error', message: '網站回應格式不對' };
    const shown = new Set((Array.isArray(j.accounts) ? j.accounts : []).map(a => keyOf(String((a as { url?: unknown }).url ?? ''))));
    return { state: 'ok', artistId: j.id, ...(typeof j.undoId === 'number' ? { undoId: j.undoId } : {}), held: sent.filter(u => !shown.has(keyOf(u))).length };
  }
  if (status === 401) return { state: 'login', message: '登入已過期，請到網站重新登入' };
  if (status === 429) return { state: 'rate_limited', message: msg };
  if (status === 409 && j.error === 'NAME_EXISTS' && Array.isArray(j.candidates)) {
    return { state: 'choose', candidates: j.candidates as PublishCandidate[], message: '網站上有同名或相同連結的繪師，請選要補充到哪張' };
  }
  return { state: 'error', message: msg };
}
