import { Platform } from './types';

export const PLATFORMS: Platform[] = [
  { id: 'twitter', name: 'Twitter (X)', domains: ['twitter.com', 'x.com'] },
  { id: 'pixiv', name: 'Pixiv', domains: ['pixiv.net', 'pixiv.me'] },
  { id: 'fanbox', name: 'Fanbox', domains: ['fanbox.cc'] },
  { id: 'facebook', name: 'Facebook', domains: ['facebook.com', 'fb.com'] },
  { id: 'litlink', name: 'Lit.link', domains: ['lit.link'] },
  { id: 'plurk', name: 'Plurk', domains: ['plurk.com'] },
  { id: 'bluesky', name: 'Bluesky', domains: ['bsky.app'] },
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com'] },
  { id: 'skeb', name: 'Skeb', domains: ['skeb.jp'] },
  { id: 'cien', name: 'Ci-en', domains: ['ci-en.dlsite.com', 'ci-en.net'] },
  { id: 'patreon', name: 'Patreon', domains: ['patreon.com'] },
  { id: 'fantia', name: 'Fantia', domains: ['fantia.jp'] },
  { id: 'youtube', name: 'YouTube', domains: ['youtube.com', 'youtu.be'] },
  { id: 'twitch', name: 'Twitch', domains: ['twitch.tv'] },
  { id: 'weibo', name: 'Weibo', domains: ['weibo.com', 'weibo.cn'] },
  { id: 'bilibili', name: 'Bilibili', domains: ['bilibili.com'] },
  { id: 'tiktok', name: 'TikTok', domains: ['tiktok.com'] },
  { id: 'linktree', name: 'Linktree', domains: ['linktr.ee'] },
  { id: 'discord', name: 'Discord', domains: ['discord.gg', 'discord.com'] },
  { id: 'bahamut', name: '巴哈姆特', domains: ['gamer.com.tw'] },
  { id: 'clusters', name: '可洛斯', domains: ['clusters.tw'] },
  { id: 'threads', name: 'Threads', domains: ['threads.net', 'threads.com'] },
  { id: 'line', name: 'LINE', domains: ['line.me', 'lin.ee'] },
  { id: 'booth', name: 'Booth', domains: ['booth.pm'] },
  { id: 'tumblr', name: 'Tumblr', domains: ['tumblr.com'] },
  { id: 'kofi', name: 'Ko-fi', domains: ['ko-fi.com'] },
  { id: 'mastodon', name: 'Mastodon', domains: ['mastodon.social', 'pawoo.net', 'misskey.io'] },
  { id: 'doujin', name: '同人誌通販', domains: ['doujin.com.tw', 'myacg.com.tw'] },
  { id: 'dlsite', name: 'DLsite', domains: ['dlsite.com'] },
  { id: 'gumroad', name: 'Gumroad', domains: ['gumroad.com'] },
  { id: 'soundcloud', name: 'SoundCloud', domains: ['soundcloud.com'] },
  { id: 'artstation', name: 'ArtStation', domains: ['artstation.com'] },
  { id: 'portaly', name: 'Portaly', domains: ['portaly.cc'] },
  { id: 'potofu', name: 'Potofu', domains: ['potofu.me'] },
  { id: 'solo', name: 'Solo.to', domains: ['solo.to'] },
  { id: 'taplink', name: 'Taplink', domains: ['taplink.cc'] },
  { id: 'melonbooks', name: 'Melonbooks', domains: ['melonbooks.co.jp'] },
  { id: 'clibo', name: 'Clibo', domains: ['clibo.tw'] },
  { id: 'furuke', name: 'Furuke', domains: ['furuke.com'] },
  { id: 'cxc', name: 'CXC', domains: ['cxc.today'] },
  { id: 'ecpay', name: '綠界斗內', domains: ['ecpay.com.tw'] },
  { id: 'dmm', name: 'DMM', domains: ['dmm.co.jp', 'dmm.com'] },
  { id: 'ganknow', name: 'Ganknow', domains: ['ganknow.com'] },
  { id: 'nekolive', name: 'NekoLive', domains: ['nekolive.net'] },
  { id: 'buymeacoffee', name: 'Buy Me a Coffee', domains: ['buymeacoffee.com'] },
  { id: 'marshmallow', name: 'Marshmallow', domains: ['marshmallow-qa.com'] },
  { id: 'wix', name: 'Wix', domains: ['wixsite.com', 'wix.com'] },
  { id: 'vgen', name: 'VGen', domains: ['vgen.co'] },
  { id: 'deviantart', name: 'DeviantArt', domains: ['deviantart.com'] },
  { id: 'niconico', name: 'niconico', domains: ['nicovideo.jp'] },
  { id: 'vocus', name: 'Vocus', domains: ['vocus.cc'] },
  { id: 'telegram', name: 'Telegram', domains: ['t.me', 'telegram.me'] },
  { id: 'onlyfans', name: 'OnlyFans', domains: ['onlyfans.com'] },
  { id: 'twpf', name: 'ツイフィール', domains: ['twpf.jp'] },
  { id: 'shopee', name: '蝦皮', domains: ['shopee.tw'] },
  { id: 'ruten', name: '露天', domains: ['ruten.com.tw'] },
  { id: 'fanme', name: 'FANME', domains: ['fanme.link'] },
  { id: 'linkbio', name: 'Linkbio', domains: ['linkbio.co', 'instabio.cc'] },
  { id: 'linkby', name: 'Linkby', domains: ['linkby.tw'] },
  { id: 'linkpota', name: 'Linkpota', domains: ['linkpota.to'] },
  { id: 'linkrbio', name: 'Linkr.bio', domains: ['linkr.bio'] },
  { id: 'piku', name: 'Piku', domains: ['piku.page'] },
];

export function getPlatformRegexString(): string {
  const allDomains = PLATFORMS.flatMap(p => p.domains).map(d => d.replace(/\./g, '\\.'));
  return `(?:${allDomains.join('|')})`;
}

// 只允許 http(s)：避免 javascript:/data: 這類網址被存進目錄後在前端變成可點擊的連結
export function isHttpUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

// 純追蹤用、不決定「是哪個帳號」的參數；其他參數可能是帳號身分，不動。
// _gl／_gcl_au／srsltid：Google 廣告與購物追蹤；ltsid：Linktree 工作階段；paipv／eav／_rdr／rdid／share_url／show_*_toast：Facebook 轉址與提示框殘留。
const TRACKING_KEY = /^(?:luicode|lfid|featurecode|fbclid|gclid|igshid|igsh|mc_cid|mc_eid|mibextid|sfnsn|__cft__.*|__tn__|utm_.*|_gl|_gcl_au|srsltid|ltsid|paipv|eav|_rdr|rdid|share_url|show_switched_toast|show_invite_to_follow_toast|comment_id|reply_comment_id|profile_tab_item_selected)$/i;

// 存進資料庫前去掉追蹤參數。沒有任何參數被移除時原樣回傳，避免 URL 序列化悄悄改掉寫法（例如補上結尾斜線）。
export function stripTrackingParams(url: string): string {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_KEY.test(key)) u.searchParams.delete(key);
    }
    return u.search === new URL(url).search ? url : u.toString();
  } catch {
    return url;
  }
}

/**
 * 巴哈姆特的手機版小屋（m.gamer.com.tw/home/home.php?owner=）與個人牆（wall.gamer.com.tw/user.php、redir.php 的 userId=）
 * 其實都是同一個帳號的頁面，收成標準的小屋網址；否則會被當成「不是帳號」丟掉，使用者的巴哈姆特連結就沒了。
 * 假設：牆的 userId 與小屋的 owner 是同一個帳號代號（從連結樣式推斷，未逐一驗證）。
 */
export function bahamutCanonical(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return url; }
  const host = u.hostname.toLowerCase();
  let owner = '';
  if (host === 'm.gamer.com.tw' && /^\/home\/home\.php$/i.test(u.pathname)) owner = u.searchParams.get('owner') ?? '';
  else if (host === 'wall.gamer.com.tw' && /^\/(?:user|redir)\.php$/i.test(u.pathname)) owner = u.searchParams.get('userId') ?? '';
  return /^[\w-]+$/.test(owner) ? `https://home.gamer.com.tw/profile/index.php?owner=${owner}` : url;
}

// 從 Google 搜尋結果複製的連結會被包成 google.com/url?...url=真正網址，拆回真正的網址。只拆 http(s) 目標。
export function unwrapRedirect(url: string): string {
  try {
    const u = new URL(url);
    if (/^(?:www\.)?google\.[a-z.]+$/i.test(u.hostname) && u.pathname === '/url') {
      const target = u.searchParams.get('url') ?? u.searchParams.get('q') ?? '';
      if (isHttpUrl(target)) return target;
    }
  } catch { /* 不是合法網址就原樣回傳 */ }
  return url;
}

/** 進資料庫前的統一清理：拆被包在網址裡的網址、拆轉址、去追蹤參數與語系前綴，BOOTH 商品頁收成店鋪首頁。 */
export function cleanLink(rawUrl: string): string {
  const url = bahamutCanonical(rawUrl.trim()).replace(/(?:%20|%2F|\s)+(\/?)(?=[?#]|$)/i, '$1');
  // 結尾孤零零的 ? 或 &（複製網址時多帶的）沒有意義，去掉
  // 結尾的「?帳號名=」是舊版擴充把沒有值的查詢重新編碼造成的（flyingmilktea.com/profile?bill768954=），還原成 ?帳號名
  return normalizeAccountUrl(collapseBoothItem(stripLinkLocale(stripTrackingParams(unwrapRedirect(unwrapEmbeddedUrl(url.trim()))))).replace(/[?&]+$/, '').replace(/\?([^=&?#\s]+)=$/, '?$1'));
}

/** 網站自己的官方帳號：出現在該網站頁面的頁首頁尾，不是這位繪師的帳號。 */
const SITE_OWNED_ACCOUNTS = new Set(['plurk.com/clibo']);

// 帳號網址不需要查詢參數的社群網站：?s=…&t=…（X 分享）、?si=…（YouTube）等全是追蹤用，整段去掉。
const NO_QUERY_HOSTS = new Set(['x.com', 'twitter.com', 'instagram.com', 'threads.com', 'threads.net', 'tiktok.com', 'youtube.com', 'youtu.be', 'bsky.app', 'plurk.com']);

/**
 * 同一個帳號的不同寫法收成標準寫法：被編碼的 `profile.php%3Fid%3D…`、Facebook 純數字路徑、Pixiv 舊式 `member.php?id=`，
 * 以及社群網站上純追蹤用的查詢參數。其他網址原樣回傳。
 */
export function normalizeAccountUrl(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return url; }
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  let path = u.pathname;
  let changed = false;

  if (/%3f/i.test(path)) {
    let decoded: string;
    try { decoded = decodeURIComponent(path); } catch { return url; } // 壞掉的百分比編碼：原樣回傳，之後會被 isNonAccountLink 丟掉
    const q = decoded.indexOf('?');
    if (q >= 0) { u.search = decoded.slice(q); path = decoded.slice(0, q); changed = true; }
  }
  if (host === 'pixiv.net' && /^\/member\.php$/i.test(path) && /^\d+$/.test(u.searchParams.get('id') ?? '')) {
    return `https://www.pixiv.net/users/${u.searchParams.get('id')}`;
  }
  if (host === 'facebook.com') {
    const digits = /^\/(\d{8,})\/?$/.exec(path)?.[1];
    if (digits) return `https://www.facebook.com/profile.php?id=${digits}`;
    if (changed && /^\/profile\.php$/i.test(path) && /^\d+$/.test(u.searchParams.get('id') ?? '')) {
      return `https://www.facebook.com/profile.php?id=${u.searchParams.get('id')}`;
    }
  }
  // 貼成推文網址（x.com/帳號/status/…）時，帳號本身就在路徑第一段，取回帳號
  if (host === 'x.com' || host === 'twitter.com') {
    const handle = /^\/(\w{1,30})\/(?:status|statuses)\//i.exec(path)?.[1];
    if (handle && !/^(?:i|intent|home|search|share|hashtag|explore|settings|messages)$/i.test(handle)) {
      return `https://${u.hostname}/${handle}`;
    }
  }
  if (NO_QUERY_HOSTS.has(host) && u.search) { u.search = ''; changed = true; }
  if (!changed) return url;
  u.pathname = path;
  return u.toString().replace(/\/$/, u.pathname === '/' ? '/' : '');
}

/** 一般不是繪師帳號的網域（雲端硬碟、表單、物流、短網址）。LINE 不在此列：名單裡的 LINE 欄就是帳號。 */
/** 本站自己的網域：不是繪師帳號，不能被加成連結，也不讓伺服器或擴充去抓。 */
export const OWN_HOSTS: readonly string[] = ['artistwhere.com', 'artist-tracker.fly.dev'];
export function isOwnSite(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    return OWN_HOSTS.some(h => host === h || host.endsWith('.' + h));
  } catch { return false; }
}

const NON_ACCOUNT_HOSTS = new Set([
  'drive.google.com', 'docs.google.com', 'forms.gle', 'myship.7-11.com.tw', 'goo.gl', 's.shopee.tw', 'gmail.com',
  'ecpay.com.tw', 'opay.tw',
  ...OWN_HOSTS,
  // 付款、斗內頁與收款連結：不是個人帳號（PayPal.Me 還是收款位址）
  'payment.opay.tw', 'deerdonate.herokuapp.com', 'streamlabs.com', 'paypal.com', 'paypal.me',
  // 已停止營運的連結整合服務：頁面不再存在（Pont 公告服務終了，bento.me 轉址回 Linktree 首頁）
  'pont.co', 'bento.me',
  // 參考類網站（Portaly、lit.link 頁面上常見的表情符號、百科連結）：不是任何人的帳號
  'emojipedia.org', 'wikipedia.org', 'en.wikipedia.org', 'zh.wikipedia.org', 'ja.wikipedia.org',
]);

/** 平台自己的官方帳號（出現在網站頁尾，不是繪師的）。以「網域/帳號」小寫比對。 */
const PLATFORM_OFFICIAL = new Set(['patreon.com/c', 'patreon.com/cw', 'facebook.com/artstationhq', 'facebook.com/behance', 'instagram.com/artstationhq', 'twitter.com/artstationhq', 'x.com/artstationhq', 'instagram.com/behance', 'x.com/marshmallow_qa', 'twitter.com/marshmallow_qa', 'bsky.app/profile/marshmallow', 'bsky.app/profile/marshmallow.bsky.social', 'instagram.com/marshmallow_qa_com', 'threads.net/@marshmallow_qa_com', 'threads.com/@marshmallow_qa_com', 'mastodon.social/@marshmallow_qa']);

/** 平台官方帳號與平台站本身的網頁（Marshmallow 官方帳號、Mastodon 的 /css 等）：不是任何人的帳號。 */
export function isPlatformOfficialLink(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  const lower = u.pathname.replace(/\/+$/, '').toLowerCase();
  if (PLATFORM_OFFICIAL.has(`${host}${lower}`)) return true;
  // Mastodon 站本身的網頁（樣式表、關於、探索…）
  return host === 'mastodon.social' && /^\/(?:css|about|explore|auth|public|terms|privacy|invite)(?:\/|$)/.test(lower);
}

/**
 * 不是「某個人的帳號」的網址，不該加進卡片：
 * 已知平台的網站首頁（clibo.tw/、plurk.com/）、巴哈姆特沒有 owner 的小屋首頁與站首頁、平台的官方帳號、
 * 雲端硬碟／表單／短網址、商品與單一作品頁、貼文與分享連結、壞掉的網址、LINE 的登入與傳訊息功能網址。
 * 繪師自己的網站首頁（個人網域）與店鋪子網域（xxx.booth.pm）不受影響，因為它們不是已知平台的網域本身。
 */
const DOTTED_HANDLE_HOSTS = /^(?:instagram\.com|threads\.(?:net|com)|bsky\.app|tiktok\.com)$/;

export function isNonAccountLink(url: string): boolean {
  if (/[<>\s]/.test(url.trim()) || /:$/.test(url.trim())) return true;
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  const path = u.pathname;
  const lower = path.replace(/\/+$/, '').toLowerCase();
  const bare = (path === '/' || path === '') && !u.search;

  if (/%3f/i.test(path) || /%3c|%3e/i.test(path)) return true;
  // 圖示、圖片、樣式、腳本等靜態檔（如 pixiv.net/favicon20250122.ico）不是帳號
  // Instagram、Threads、Bluesky、TikTok 的帳號名稱可以含點（如 noyayaya.gif），不能用副檔名判斷
  if (!DOTTED_HANDLE_HOSTS.test(host) && /\.(?:ico|png|jpe?g|gif|webp|svg|avif|bmp|css|js|mjs|map|json|xml|woff2?|ttf|otf|mp4|webm|mp3|pdf)$/.test(lower)) return true;
  if (NON_ACCOUNT_HOSTS.has(host)) return true;
  // Portaly 的註冊、登入等站內頁（signup?ref=帳號 是推薦連結）
  if (host === 'portaly.cc' && /^\/(?:signup|login|explore|pricing|terms|privacy)(?:\/|$)/i.test(path)) return true;
  if (host === 'line.me' && /^\/(?:oauth2|r\/msg|r\/share)/i.test(path)) return true;
  if (host === 'store.line.me' && /\/(?:stickershop|emojishop|themeshop)\/product\//i.test(path)) return true;
  if (PLATFORM_OFFICIAL.has(`${host}${lower}`)) return true;
  if (SITE_OWNED_ACCOUNTS.has(`${host}${lower}`)) return true;

  // 巴哈姆特：只有某個人的小屋（?owner= 或 /帳號）是帳號；站內其他網址（導覽、登入、信箱、討論板、小屋的設定與子頁…）都不是
  if (host === 'home.gamer.com.tw') return bahamutHomeUrl(url) === null;
  if (host === 'gamer.com.tw' || host.endsWith('.gamer.com.tw')) return true;

  if ((host === 'x.com' || host === 'twitter.com') && (/\/(?:status|intent|share|hashtag|search)(?:\/|$)/i.test(path) || /favicon/i.test(path))) return true;
  if (host === 'instagram.com' && /^\/(?:p|reel|reels|explore|stories|tv)(?:\/|$)/i.test(path)) return true;
  if (host === 'facebook.com' && /^\/(?:events|sharer|posts|photo|photos|watch|story\.php|permalink\.php|share\/[pvr]|docs|help|policies|legal|privacy|terms)(?:\/|\.|$)/i.test(path)) return true;
  if ((host === 'youtube.com' || host === 'youtu.be') && /^\/(?:embed|watch|shorts|playlist|results|live)(?:\/|$)/i.test(path)) return true;
  if (host === 'youtu.be' && !bare) return true;
  if (host === 'pixiv.net' && /^\/(?:(?:en|zh|zh_tw|ja|ko)\/)?(?:artworks|tags|novel|ranking)(?:\/|$)/i.test(path)) return true;
  if (host === 'myacg.com.tw' && /goods_detail/i.test(path)) return true;
  // 蝦皮、露天：賣場首頁（shopee.tw/<賣家>、ruten.com.tw/store/<賣家>）算帳號，商品、搜尋、購物車不算
  if (host === 'shopee.tw' && (/^\/(?:product|search|cart|buyer|m|mall|user)(?:\/|$)/i.test(path) || /-i\.\d+\.\d+/.test(path))) return true;
  if (host === 'ruten.com.tw' && /^\/(?:goods|item|find|user|cart)(?:\/|$)/i.test(path)) return true;
  // Ko-fi 的帳號只有 ko-fi.com/<名稱>；/s/<代碼> 是商店商品、/c/ 是委託項目、/i/ 是圖片貼文，/post、/shop、/home 等是站內頁
  if (host === 'ko-fi.com' && /^\/(?:s|c|i|post|shop|home|gold|explore|manage|account|gallery|commissions)(?:\/|$)/i.test(path)) return true;
  // Mastodon 站本身的網頁（樣式表、關於、探索…）不是任何人的帳號
  if (host === 'mastodon.social' && /^\/(?:css|about|explore|auth|public|terms|privacy|invite)(?:\/|$)/i.test(path)) return true;
  // Lit.link 的語系首頁（lit.link/zh）不是任何人的頁面
  if (host === 'lit.link' && /^\/(?:en|ja|zh|zh-tw|zh-cn|ko|th|id|vi|es|fr|de|pt|ru)$/i.test(lower)) return true;
  if (host === 'dlsite.com' && /\/work\//i.test(path)) return true;
  if (host === 'jvid.com' && /^\/v\//i.test(path)) return true;
  if (host === 'dmm.co.jp' && lower === '/dc/doujin') return true;
  if (host === 'melonbooks.co.jp' && /\/detail\//i.test(path)) return true;

  if (!bare) return false;
  return PLATFORMS.some(p => p.domains.includes(host));
}

const EMBED_SKIP_HOSTS = /(^|\.)(archive\.org|archive\.ph|archive\.is|translate\.goog|webcache\.googleusercontent\.com)$/i;

/**
 * 有人在「帳號」欄位貼了整串網址，網站就把它當帳號接在網域後面：
 * `instagram.com/https%3A%2F%2Fwww.instagram.com%2Fabc%2F`、`bsky.app/profile/https%3A%2F%2Fmisskey.io%2F%40abc`。
 * 路徑裡有一段解碼後本身就是完整網址時，就用那個網址。網頁存檔這類本來就會把網址放進路徑的網站不動。
 */
export function unwrapEmbeddedUrl(url: string): string {
  try {
    const u = new URL(url);
    if (EMBED_SKIP_HOSTS.test(u.hostname)) return url;
    for (const seg of u.pathname.split('/')) {
      let decoded: string;
      try { decoded = decodeURIComponent(seg); } catch { continue; }
      if (/^https?:\/\/[^\s/]+/i.test(decoded) && decoded !== url) return decoded;
    }
  } catch { /* 不是網址就原樣 */ }
  return url;
}

/** 店鋪子網域之外的 booth.pm 子網域（圖片、帳號、後台…），不是店鋪。 */
const BOOTH_NON_SHOP = new Set(['www', 'static', 'asset', 'assets', 'accounts', 'api', 'manage', 'help', 'img', 's', 's2', 'booth']);

/**
 * BOOTH 的 `店名.booth.pm/items/123` 是商品頁，不是繪師的身分；`店名.booth.pm` 才是。
 * 同一間店十幾件商品會變成十幾條連結，所以統一收成店鋪首頁。`booth.pm/ja/items/123`（網址裡看不出店名）原樣保留。
 */
export function collapseBoothItem(url: string): string {
  try {
    const u = new URL(url);
    const m = u.hostname.toLowerCase().match(/^([a-z0-9][a-z0-9-]*)\.booth\.pm$/);
    if (!m || BOOTH_NON_SHOP.has(m[1])) return url;
    return `https://${m[1]}.booth.pm`;
  } catch { return url; }
}

/** Lit.link 有語系前綴（lit.link/zh-tw/名稱 與 lit.link/名稱 是同一頁），統一存成不帶語系的網址。 */
const LIT_LINK_LOCALE = /^(https?:\/\/lit\.link)\/[a-z]{2}(?:-[a-z]{2,4})?\/(?=[^/?#])/i;
export function stripLinkLocale(url: string): string {
  return url.replace(LIT_LINK_LOCALE, '$1/');
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    try {
      return new URL('https://' + url).hostname.toLowerCase();
    } catch {
      return '';
    }
  }
}

export function identifyPlatform(url: string): Platform {
  const other: Platform = { id: 'other', name: 'Link', domains: [] };
  if (!url) return other;

  // 比對 hostname 而非整串網址，否則 evil.com/?x=pixiv.net 會被標成 Pixiv
  const host = hostnameOf(url);
  if (!host) return other;
  for (const platform of PLATFORMS) {
    if (platform.domains.some(domain => host === domain || host.endsWith('.' + domain))) {
      return platform;
    }
  }
  return other;
}

// 伺服器絕不主動爬取的平台（反爬與 IP 封鎖風險；只靠外掛與 Webhook 被動取得資料）。
// services/artist.ts、routes/artists.ts、trust.ts 共用這一份，避免各自維護一份清單而不一致。
/** 商店與參考網站：頁尾的社群帳號是網站自己的，不是繪師的，所以不要連鎖追進去抓連結。 */
const NO_CHAIN_SCRAPE_HOSTS: ReadonlySet<string> = new Set(['cxc.today', 'shopee.tw', 'melonbooks.co.jp', 'dmm.co.jp', 'dmm.com', 'gumroad.com', 'clibo.tw', 'furuke.com', 'e621.net']);

/** 值不值得為了找更多連結而去抓這個頁面：不是帳號（參考網站、貼文）、抓不了的平台、商店都不抓。 */
export function isChainScrapeable(url: string): boolean {
  if (isNonAccountLink(url)) return false;
  const host = hostnameOf(url);
  if (!host) return false;
  return !NO_CHAIN_SCRAPE_HOSTS.has(host) && !UNSCRAPE_ABLE.has(identifyPlatform(url).id);
}

export const UNSCRAPE_ABLE: ReadonlySet<string> = new Set(['twitter', 'facebook', 'instagram', 'patreon', 'cien', 'dlsite', 'line']);

export function isFetchablePlatform(url: string): boolean {
  return !UNSCRAPE_ABLE.has(identifyPlatform(url).id);
}

/**
 * 各網站「沒有頭像時」或「分享卡」用的圖：網站標誌、預設圖、把名字和文字一起畫進去的合成圖。
 * 這些不是本人頭像，不能存成頭像（會一片黑、整張字、或變成網站名稱圖片）。
 */
const PLACEHOLDER_AVATAR = [
  /s\.pximg\.net\/common\/images\/(fanbox\/ogp|no_profile)/,
  /bahamut\.com\.tw\/(home\/(baha_home|homeMainPic)\.|HOME\/wallpaper)/i,
  /linktr\.ee\/og\/image\//,
  /static-cdn\.jtvnw\.net\/ttv-static-metadata\//,
];

/** Discord 邀請頁與伺服器頁一定抓不到頭像（og:image 是 Discord 自己的通用圖），所以來自 Discord 的頭像一律不採用。 */
export function isDiscordUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    return h === 'discord.gg' || h === 'discord.com' || h.endsWith('.discord.com') || h === 'discordapp.com' || h.endsWith('.discordapp.com');
  } catch { return false; }
}

export function isPlaceholderAvatar(url: string): boolean {
  let decoded = url;
  try { decoded = decodeURIComponent(url); } catch { /* 用原字串比對 */ }
  return PLACEHOLDER_AVATAR.some(re => re.test(decoded));
}

const BAHAMUT_RESERVED = new Set(['setting', 'profile', 'creation', 'sticker', 'guild', 'static', 'assets', 'img']);

/**
 * 巴哈小屋的子頁（創作、動態、好友…）抓不到完整資訊，一律改成小屋首頁再抓。
 * 認得 ?owner= 參數與 home.gamer.com.tw/帳號 兩種寫法；不是小屋網址回 null。
 */
export function bahamutHomeUrl(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.hostname.toLowerCase() !== 'home.gamer.com.tw') return null;
  const short = /^\/([\w-]+)\/?$/.exec(u.pathname)?.[1] ?? '';
  // 小屋內的功能目錄（設定、個人頁、創作…）不是帳號名稱
  const owner = u.searchParams.get('owner') ?? (BAHAMUT_RESERVED.has(short.toLowerCase()) ? '' : short);
  return /^[\w-]+$/.test(owner) ? `https://home.gamer.com.tw/profile/index.php?owner=${owner}` : null;
}
