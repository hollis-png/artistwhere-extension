/** 側邊欄底部的小提示，幾秒後自動消失。有 action 時多一顆按鈕（例如「復原」），停留久一點 */
export function panelToast(text: string, action?: { label: string; run: () => void }): void {
  document.querySelector('.dl-toast')?.remove();
  const t = document.createElement('div');
  t.className = 'dl-toast';
  t.textContent = text;
  t.setAttribute('role', 'status');
  const stay = action ? 6000 : 2200;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dl-toast-act';
    b.textContent = action.label;
    b.addEventListener('click', () => { t.remove(); action.run(); });
    t.appendChild(b);
  }
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('out'), stay);
  setTimeout(() => t.remove(), stay + 400);
}
