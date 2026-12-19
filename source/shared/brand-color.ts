import { brandIcon } from './platform-icons';

/**
 * 連結列左側色條：網站的代表色；沒收錄的網站用依網域固定的顏色。
 * 太暗的品牌色（例如 X 的黑）在深色底上看不見，改用淺灰。
 */
export function brandColor(url: string): string {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return 'var(--glass-border)'; }
  const found = brandIcon(host);
  if (found) {
    const hex = found[1].replace('#', '');
    if (/^[0-9a-f]{6}$/i.test(hex)) {
      const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
      if (0.2126 * r + 0.7152 * g + 0.0722 * b < 60) return '#cbd5e1';
    }
    return `#${hex}`;
  }
  const bare = host.replace(/^www\./, '');
  let hash = 0;
  for (const ch of bare) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${hash} 55% 55%)`;
}
