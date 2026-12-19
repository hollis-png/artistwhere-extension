export interface Platform {
  id: string;
  name: string;
  domains: string[];
}

export interface User {
  id: string;
  username: string;
  avatarUrl: string;
}

export interface Account {
  url: string;
  status: 'alive' | 'dead';
  platformName: string;
  /** 該網站上顯示的名稱（可選；供瀏覽者挑選卡片要顯示哪個名字） */
  name?: string;
}

export interface Artist {
  id: string;
  name: string;
  avatarUrl: string;
  createdBy: string | null;
  createdAt?: number;
  /** 最近一次連結陣亡或恢復的時間（毫秒）；沒有紀錄就沒有這個欄位 */
  changedAt?: number;
  /** 現在仍有失聯連結時，最近一次失聯的時間（毫秒）；沒有就沒有這個欄位 */
  diedAt?: number;
  /** 別名：展覽表單的筆名，團體則是各成員；搜尋時一併比對 */
  aliases?: string[];
  /** 二創參考作品（已合併不同寫法）；alts 是其他寫法 */
  works?: { name: string; alts?: string[] }[];
  events?: string[];
  /** 繪師類型（artist／coser／vtuber／craft／other），可多個；空陣列＝未標示 */
  types?: string[];
  accounts: Account[];
}

// 連結可信度只在伺服器內部使用，不得出現在給一般使用者的 API 回應或畫面（見 docs/superpowers/specs/2026-11-21-contribution-trust-design.md）
export type Trust = 'confirmed' | 'pending';

export type EvidenceKind =
  | 'admin_confirm'
  | 'bio_ref'
  | 'mutual'
  | 'wayback'
  | 'import'
  | 'trusted_report'
  | 'report'
  | 'corroboration';

export type EditAction =
  | 'add_artist'
  | 'add_account'
  | 'update_avatar'
  | 'fix_data'
  | 'delete_account'
  | 'delete_artist'
  | 'rename'
  | 'set_aliases'
  | 'set_display_name'
  | 'merge_artists'
  | 'undo'
  | 'confirm'
  | 'merge_choice'
  | 'split_account'
  | 'review_import'
  | 'link_dead'
  | 'link_alive'
  | 'bulk_script'
  | 'phish_hold';

export interface Viewer {
  id: string;
  isAdmin: boolean;
}
