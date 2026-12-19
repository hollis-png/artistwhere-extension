export interface SearchableArtist {
  name: string;
  accounts: { url: string }[];
  /** 別名（展覽表單的筆名、團體成員）；名稱沒命中時才拿來比對 */
  aliases?: readonly string[];
}

export interface MatchResult {
  matched: boolean;
  /** 搜尋到的帳號網址（原樣），用來在卡片上標出「你搜的就是這一個」 */
  matchedUrls: Set<string>;
  /** 名稱沒命中、是靠這個別名找到的（卡片上提示「也稱：…」） */
  matchedAlias?: string;
}

/** 只是追蹤用、不決定「是哪個帳號」的參數。其他參數（owner、id、seller…）可能就是帳號本身，必須保留。 */
const TRACKING_PARAM = /^(?:fbclid|gclid|igshid|mc_(?:cid|eid)|utm_.*|ref|ref_src|ref_url|si|feature|locale|hl|lang)$/i;

/**
 * 把網址或 @帳號 化成可比對的鍵：去掉協定、www、hash、結尾斜線與追蹤參數，
 * twitter.com 視為 x.com；檔案型網址（.php 等）的其他參數照留，例如巴哈姆特的 owner、Facebook 的 id 就是身分。
 */
/**
 * 同一個帳號的子頁面（X 的 /media、IG 的 /reels、Pixiv 的 /artworks、YouTube 的 /videos、Facebook 的 /posts…）收成帳號本身；
 * 輸入已是小寫、去掉協定與參數的字串。認不出的原樣回傳。
 */
function collapseAccountSubpages(s: string): string {
  const NOT_USER = /^(?:i|intent|share|hashtag|search|explore|p|reel|reels|stories|tv|accounts|home|settings)$/;
  const user = (re: RegExp, host: string, tabs: string): string | null => {
    const m = new RegExp(`^${re.source}\\/([^/]+)\\/(?:${tabs})(?:\\/.*)?$`).exec(s);
    return m && !NOT_USER.test(m[1]) ? `${host}/${m[1]}` : null;
  };
  return user(/x\.com/, 'x.com', 'media|with_replies|likes|highlights|articles|following|followers|verified_followers|superfollows')
    ?? user(/instagram\.com/, 'instagram.com', 'reels|tagged|saved|channel|guides|profilecard|followers|following|p\\/[^/]+|reel\\/[^/]+')
    ?? user(/twitch\.tv/, 'twitch.tv', 'home|about|videos|schedule|clips|collections|following|followers')
    ?? user(/facebook\.com/, 'facebook.com', 'posts|photos|videos|about|reviews|subscribe|followers|following|friends|mentions|reels|community|photos_by|services|shop')
    ?? s.replace(/^pixiv\.net\/(?:(?:en|zh|zh_tw|ja|ko)\/)?users\/(\d+)\/.+$/, 'pixiv.net/users/$1')
      .replace(/^youtube\.com\/(@[^/]+|channel\/[^/]+)\/(?:streams|videos|shorts|about|featured|community|playlists|live|releases|podcasts|store|membership|channels|search)(?:\/.*)?$/, 'youtube.com/$1')
      .replace(/^threads\.net\//, 'threads.com/').replace(/^threads\.com\/(@[^/]+)\/.+$/, 'threads.com/$1')
      .replace(/^plurk\.com\/(?:m\/u\/|m\/|s\/u\/|u\/)(?=[^/])/, 'plurk.com/')
      .replace(/^fanbox\.cc\/@([^/]+)$/, '$1.fanbox.cc');
}

export function normalizeUrlKey(input: string): string {
  let s = input.trim().toLowerCase().replace(/^@/, '');
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^www\./, '');
  // 路徑裡連續的斜線只是打錯（youtube.com//@abc）；手機版網域與電腦版是同一個站
  s = s.replace(/\/{2,}/g, '/').replace(/^(?:mobile|m)\.(?=(?:twitter|x|instagram|twitch|youtube|threads|plurk|facebook)\.)/, '');
  const hashAt = s.indexOf('#');
  if (hashAt >= 0) s = s.slice(0, hashAt);
  const queryAt = s.indexOf('?');
  let query = '';
  if (queryAt >= 0) {
    // 參數裡的 = 被編碼成 %3D（profile.php?id%3D123）時還原，才跟正常寫法算同一個
    query = s.slice(queryAt + 1).replace(/%3d/gi, '=');
    s = s.slice(0, queryAt);
  }
  s = s.replace(/\/+$/, '');
  // Lit.link 的語系前綴（/zh-tw/、/ja/…）不影響是哪一頁
  s = s.replace(/^lit\.link\/[a-z]{2}(?:-[a-z]{2,4})?\/(?=[^/])/, 'lit.link/');
  // Patreon 的 /c/帳號 與 /cw/帳號 是同一個創作者頁
  s = s.replace(/^patreon\.com\/(?:c|cw)\/(?=[^/])/, 'patreon.com/');
  if (s.startsWith('twitter.com')) s = 'x.com' + s.slice('twitter.com'.length);
  s = collapseAccountSubpages(s);
  // 同一個帳號的不同寫法收成同一把鍵：Facebook 的 @ 前綴與行動版網域、Pixiv 的語系前綴、Discord 邀請的兩種網域、巴哈小屋的各種頁面
  s = s.replace(/^(?:fb\.com|(?:m|web|mbasic)\.facebook\.com)\//, 'facebook.com/').replace(/^facebook\.com\/@/, 'facebook.com/');
  s = s.replace(/^pixiv\.net\/(?:en|zh|zh_tw|ja|ko)\/(?=[^/])/, 'pixiv.net/');
  // Pixiv 舊式 member.php?id=N 與 Facebook 純數字路徑，跟新式寫法是同一個帳號
  const pixivOld = s === 'pixiv.net/member.php' ? new URLSearchParams(query).get('id') : null;
  if (pixivOld && /^\d+$/.test(pixivOld)) { s = `pixiv.net/users/${pixivOld}`; query = ''; }
  const fbNum = /^facebook\.com\/(\d{8,})$/.exec(s)?.[1];
  if (fbNum) { s = 'facebook.com/profile.php'; query = `id=${fbNum}`; }
  // Facebook 的 /p/名稱-編號、/people/名稱/編號 與 profile.php?id=編號 是同一個帳號；profile.php 只有 id 算身分（sk=about、paipv 等都是雜訊）
  const fbSlug = /^facebook\.com\/(?:p\/(?:[^/]*-)?|people\/[^/]+\/)(\d{8,})(?:\/.*)?$/.exec(s)?.[1];
  if (fbSlug) { s = 'facebook.com/profile.php'; query = `id=${fbSlug}`; }
  if (s === 'facebook.com/profile.php') query = `id=${new URLSearchParams(query).get('id') ?? ''}`;
  s = s.replace(/^(?:discord\.com|discordapp\.com)\/invite\//, 'discord.gg/');
  if (s.startsWith('home.gamer.com.tw/')) {
    const owner = new URLSearchParams(query).get('owner');
    if (owner && /^home\.gamer\.com\.tw\/(?:homeindex\.php|creation\.php|profile\/[a-z_]+\.php)$/.test(s)) {
      s = `home.gamer.com.tw/${owner}`;
      query = '';
    }
  }
  // 身分在參數裡的網址都是「檔案」型（homeindex.php?owner=、profile.php?id=…）；路徑型網址（x.com/abc?s=20）的參數只是雜訊
  const lastSegment = s.split('/').pop() ?? '';
  // Patreon 沒有帳號名稱的創作者頁是 patreon.com/user?u=數字（或 /user?u=…&…），數字才是身分：不保留的話所有人都會收成 patreon.com/user，被當成同一條連結。
  const identityInQuery = /\.(?:php|aspx?|cgi|jsp|html?)$/.test(lastSegment) || s === 'patreon.com/user';
  const kept = identityInQuery
    ? [...new URLSearchParams(query)].filter(([k]) => (s === 'patreon.com/user' ? k === 'u' : !TRACKING_PARAM.test(k))).sort(([a], [b]) => a.localeCompare(b))
    : [];
  if (kept.length > 0) s += '?' + kept.map(([k, v]) => `${k}=${v}`).join('&');
  return s;
}

export function matchArtist(artist: SearchableArtist, query: string): MatchResult {
  const q = query.trim().toLowerCase();
  if (!q) return { matched: true, matchedUrls: new Set() };

  const key = normalizeUrlKey(q);
  const matchedUrls = new Set<string>();
  if (key) {
    for (const acc of artist.accounts) {
      if (normalizeUrlKey(acc.url).includes(key)) matchedUrls.add(acc.url);
    }
  }
  const needle = q.replace(/^@/, '');
  const nameMatched = artist.name.toLowerCase().includes(needle);
  const matchedAlias = nameMatched ? undefined : (artist.aliases ?? []).find(a => a.toLowerCase().includes(needle));
  return { matched: nameMatched || matchedUrls.size > 0 || matchedAlias !== undefined, matchedUrls, ...(matchedAlias !== undefined ? { matchedAlias } : {}) };
}
