import { isPlaceholderAvatar } from '../platforms';

/**
 * 伺服器端 /api/proxy-image 允許代理的圖片網域（src/app.ts 與前端共用這份清單，避免兩邊不一致）。
 * 這些網域的圖片有防盜鏈（要帶 Referer）或網址帶簽章，瀏覽器直接載入常常是 403。
 */
export const PROXY_IMAGE_HOSTS = ['pximg.net', 'fanbox.cc', 'cdninstagram.com', 'fbcdn.net'];

function isProxyHost(hostname: string): boolean {
  return PROXY_IMAGE_HOSTS.some(h => hostname === h || hostname.endsWith('.' + h));
}

/** 把資料庫裡存的頭像網址轉成瀏覽器該載入的網址。 */
export function displayAvatarUrl(url: string): string {
  if (!url) return '';
  // 已經是本站的相對路徑（例如先前存成 /api/proxy-image?url=…）就不要再代理一次
  if (url.startsWith('/')) return url;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';

  return isProxyHost(parsed.hostname) ? `/api/proxy-image?url=${encodeURIComponent(url)}` : url;
}

/** 沒有可用的頭像：沒存，或存的是預設圖（網站預設的 imgur 圖與各站的通用圖）。給「沒有頭像」篩選用。 */
export function lacksAvatar(url: string): boolean {
  return url === '' || url.includes('imgur.com/8QG47d6') || isPlaceholderAvatar(url);
}
