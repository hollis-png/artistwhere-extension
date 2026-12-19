// 拖曳時跟著游標的小圓圈（頭像或名字首字，多張時右上角標數量），取代瀏覽器預設的半透明整張卡片截圖，
// 比較看得清楚游標下面是哪個收藏。側邊欄和整理頁共用。

const SIZE = 44;

/** 在 dragstart 裡呼叫。avatarSrc 要是已經載入過的圖（卡片上正在顯示的），不然拖曳圖會是空的 */
export function setDragBubble(dt: DataTransfer | null | undefined, name: string, avatarSrc?: string, count = 1): void {
  if (!dt || typeof dt.setDragImage !== 'function') return;
  const b = document.createElement('div');
  b.style.cssText = [
    'position:fixed', 'top:-200px', 'left:-200px', `width:${SIZE}px`, `height:${SIZE}px`, 'border-radius:50%',
    'display:flex', 'align-items:center', 'justify-content:center', 'overflow:visible',
    'background:#8b5cf6', 'color:#fff', 'font:700 18px system-ui,sans-serif',
    'border:3px solid #fff', 'box-shadow:0 4px 14px rgba(0,0,0,.35)', 'box-sizing:border-box',
  ].join(';');
  if (avatarSrc) {
    const img = document.createElement('img');
    img.src = avatarSrc;
    img.alt = '';
    img.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover';
    b.appendChild(img);
  } else b.textContent = [...name][0] ?? '?';
  if (count > 1) {
    const n = document.createElement('span');
    n.textContent = String(count);
    n.style.cssText = 'position:absolute;top:-6px;right:-8px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:#ef4444;color:#fff;font:700 12px/20px system-ui,sans-serif;text-align:center;box-sizing:border-box';
    b.appendChild(n);
  }
  document.body.appendChild(b);
  dt.setDragImage(b, SIZE / 2, SIZE / 2);
  // 瀏覽器在 dragstart 當下拍下這個元素，之後就可以移除
  setTimeout(() => b.remove(), 0);
}
