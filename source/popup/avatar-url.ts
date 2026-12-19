// 這些圖床有防盜鏈或網址帶簽章，直接在擴充頁載入會 403；顯示時改走本站的圖片代理（只影響畫面，送出的仍是原始網址）
const PROXIED_IMAGE_HOSTS = /(^|\.)(pximg\.net|fanbox\.cc|cdninstagram\.com|fbcdn\.net)$/i;

export function displayAvatar(url: string, apiBase: string): string {
  if (url.startsWith('/')) return apiBase + url;
  try {
    if (PROXIED_IMAGE_HOSTS.test(new URL(url).hostname)) return `${apiBase}/api/proxy-image?url=${encodeURIComponent(url)}`;
  } catch { /* 不是合法網址就原樣 */ }
  return url;
}
