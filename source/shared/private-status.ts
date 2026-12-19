// 私人卡片連結的失聯狀態。私人卡片自己不偵測（不送資料、不替使用者去打外站），狀態來自兩處：
// 1. 使用者手動標的（PrivateLink.dead），優先；
// 2. 網站公開清單（/api/artists）裡同一條連結的偵測結果，在本機比對，什麼都不送出去。
// 兩邊都沒有就是「沒有偵測」，畫面當作還在。
import type { PrivateCard, PrivateLink } from './private-cards';

export type SiteStatus = ReadonlyMap<string, 'alive' | 'dead'>;
export interface LinkState { dead: boolean; source: 'manual' | 'site' | 'none' }
type KeyOf = (url: string) => string;

/** 網站清單 → 連結狀態對照。同一條連結出現在多張卡上時，只要有一張說還在就算還在 */
export function siteStatusMap(artists: readonly { accounts: readonly { url: string; status: string }[] }[], keyOf: KeyOf): Map<string, 'alive' | 'dead'> {
  const map = new Map<string, 'alive' | 'dead'>();
  for (const a of artists) for (const x of a.accounts ?? []) {
    const k = keyOf(x.url);
    if (x.status === 'alive') map.set(k, 'alive');
    else if (x.status === 'dead' && !map.has(k)) map.set(k, 'dead');
  }
  return map;
}

export function linkState(l: PrivateLink, site: SiteStatus, keyOf: KeyOf): LinkState {
  if (l.dead) return { dead: true, source: 'manual' };
  const s = site.get(keyOf(l.url));
  return s ? { dead: s === 'dead', source: 'site' } : { dead: false, source: 'none' };
}

export function deadLinks(card: PrivateCard, site: SiteStatus, keyOf: KeyOf): number {
  return card.links.filter(l => linkState(l, site, keyOf).dead).length;
}

/** 給搜尋條件（dead:x、alive:pixiv…）用的帳號狀態 */
export function queryAccounts(card: PrivateCard, site: SiteStatus, keyOf: KeyOf): { url: string; platformName: string; status: 'alive' | 'dead' }[] {
  return card.links.map(l => ({ url: l.url, platformName: l.platformName, status: linkState(l, site, keyOf).dead ? 'dead' as const : 'alive' as const }));
}

/** 手動標失聯／取消（不可變更新） */
export function toggleLinkDead(card: PrivateCard, url: string, now: number): PrivateCard {
  return {
    ...card,
    links: card.links.map(l => (l.url !== url ? l : l.dead ? { url: l.url, platformName: l.platformName, ...(l.name ? { name: l.name } : {}) } : { ...l, dead: true as const, deadAt: now })),
    updatedAt: now,
  };
}
