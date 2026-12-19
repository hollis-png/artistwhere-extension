// 同一個 Facebook 帳號有兩種網址：自訂名稱（/you.chong.403989）與數字（/profile.php?id=100001812897321）。
// 光看網址對不上，但頁面本身兩個都知道：自訂名稱頁的原始碼有 fb://profile/數字，數字頁的 canonical 指向自訂名稱。
// 這裡把「另一種寫法」找出來，只拿去查站上有沒有同一個人的卡，不會被當成要新增的連結。
// shortcut: 只認 fb://profile/（頁面主人的 App 連結）。"userID" 可能是登入者自己，不能用；找到不只一個數字就放棄，寧可漏掉不要錯配。

const FB_HOSTS = /^(?:www\.|m\.|web\.)?facebook\.com$/i;

export function facebookAlternateUrls(html: string, canonicalHref: string | null, profileUrl: string): string[] {
  let current: URL;
  try { current = new URL(profileUrl); } catch { return []; }
  if (!FB_HOSTS.test(current.hostname)) return [];

  if (current.pathname === '/profile.php') {
    // 數字頁：canonical 若是自訂名稱（單一路徑段、不是 profile.php、不是 /p/ /people/ 等多段寫法）就是另一種寫法
    if (!canonicalHref) return [];
    try {
      const c = new URL(canonicalHref);
      const segs = c.pathname.split('/').filter(Boolean);
      if (!FB_HOSTS.test(c.hostname) || segs.length !== 1 || segs[0] === 'profile.php') return [];
      return [`https://www.facebook.com/${segs[0]}`];
    } catch { return []; }
  }

  const ids = new Set([...html.matchAll(/fb:\/\/profile\/(\d{8,})/g)].map(m => m[1]));
  if (ids.size !== 1) return [];
  return [`https://www.facebook.com/profile.php?id=${[...ids][0]}`];
}
