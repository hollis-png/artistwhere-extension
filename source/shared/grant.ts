// 「允許讀取」用的網站權限範圍。請求整個網域（含所有子網域）而不是單一網址：
// Fanbox、lit.link 這類每位創作者一個子網域的網站，允許一次就全部適用，不會每換一位就再問。

/** 註冊網域有三段的常見後綴（example.com.tw 要取三段，不能只取 com.tw） */
const TWO_PART_SUFFIXES = new Set([
  'com.tw', 'net.tw', 'org.tw', 'idv.tw', 'edu.tw', 'gov.tw',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp',
  'co.uk', 'org.uk', 'com.hk', 'com.cn', 'com.au', 'co.kr',
]);

/** 網址的註冊網域（www.plurk.com → plurk.com、abc.fanbox.cc → fanbox.cc、home.gamer.com.tw → gamer.com.tw）；IP 或單段主機回傳原主機 */
export function grantBase(url: string): string | null {
  let host: string;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    host = u.hostname.toLowerCase();
  } catch { return null; }
  if (/^\d+(\.\d+){3}$/.test(host) || host.startsWith('[') || !host.includes('.')) return host;
  const parts = host.split('.');
  const take = parts.length >= 3 && TWO_PART_SUFFIXES.has(parts.slice(-2).join('.')) ? 3 : 2;
  return parts.slice(-take).join('.');
}

/** 一個網域要請求的權限樣式：網域本身與所有子網域，http 與 https 都要 */
export function grantPatterns(base: string): string[] {
  return [`https://*.${base}/*`, `http://*.${base}/*`];
}

/** 說明頁「允許常見繪師網站」一次請求的網域（X、FB、Pixiv、IG 與 BOOTH 等安裝時就有權限，不用列） */
export const COMMON_SITES: readonly { base: string; label: string }[] = [
  { base: 'fanbox.cc', label: 'pixivFANBOX' },
  { base: 'lit.link', label: 'lit.link' },
  { base: 'linktr.ee', label: 'Linktree' },
  { base: 'plurk.com', label: 'Plurk' },
  { base: 'bsky.app', label: 'Bluesky' },
  { base: 'threads.com', label: 'Threads' },
  { base: 'threads.net', label: 'Threads（舊網址）' },
  { base: 'carrd.co', label: 'Carrd' },
  { base: 'potofu.me', label: 'Potofu' },
  { base: 'gamer.com.tw', label: '巴哈姆特' },
  { base: 'skeb.jp', label: 'Skeb' },
  { base: 'fantia.jp', label: 'Fantia' },
  { base: 'ko-fi.com', label: 'Ko-fi' },
  { base: 'patreon.com', label: 'Patreon' },
  { base: 'youtube.com', label: 'YouTube' },
  { base: 'twitch.tv', label: 'Twitch' },
  { base: 'tiktok.com', label: 'TikTok' },
  { base: 'misskey.io', label: 'Misskey.io' },
  { base: 'pawoo.net', label: 'Pawoo' },
  { base: 'tumblr.com', label: 'Tumblr' },
  { base: 'artstation.com', label: 'ArtStation' },
  { base: 'deviantart.com', label: 'DeviantArt' },
  { base: 'weibo.com', label: '微博' },
  { base: 'bilibili.com', label: 'bilibili' },
];

/** 「允許所有網站」的樣式（manifest 的 optional_host_permissions 也是這兩條） */
export const ALL_SITES = ['https://*/*', 'http://*/*'];
