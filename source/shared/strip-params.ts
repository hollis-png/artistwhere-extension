/**
 * 去掉追蹤用的查詢參數。只有真的存在才刪：URLSearchParams.delete 即使沒有這個參數也會把整段查詢重新編碼，
 * 會把沒有值的 `?帳號名` 變成 `?帳號名=`（例如 flyingmilktea.com/profile?bill768954 被改成 ?bill768954=），網址就壞了。
 */
export function stripParams(u: URL, names: readonly string[]): URL {
  for (const n of names) if (u.searchParams.has(n)) u.searchParams.delete(n);
  return u;
}

/**
 * 清成「網址＋能決定是誰的查詢參數」：一般網址的查詢字串是雜訊整段丟掉，但有些網站的身分就在參數裡
 * （facebook.com/profile.php?id=、patreon.com/user?u=、巴哈小屋 ?owner=、pixiv 舊式 member.php?id=），丟掉就變成別人或不存在的網址。
 */
export function cleanKeepingIdentity(u: URL): string {
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  const path = u.pathname.replace(/\/$/, '');
  const key = host === 'facebook.com' && path === '/profile.php' ? 'id'
    : host === 'patreon.com' && path === '/user' ? 'u'
    : host === 'pixiv.net' && path === '/member.php' ? 'id'
    : host === 'home.gamer.com.tw' ? 'owner' : '';
  const v = key ? u.searchParams.get(key) : null;
  return u.origin + path + (key && v ? `?${key}=${encodeURIComponent(v)}` : '');
}
