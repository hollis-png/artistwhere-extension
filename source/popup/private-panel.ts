// 側邊欄裡的私人卡片：收藏分頁的「我的私人卡片」區、搜尋結果裡的私人卡片。
// 全部只讀寫 chrome.storage.local，不呼叫網站。
import { matchArtist } from '../vendor/public/search';
import { brandColor } from '../shared/brand-color';
import { exportPrivate, parseImport, mergeImported, mergeImportedLists, addList, renameList, removeList, type PrivateCard, type PrivateList } from '../shared/private-cards';
import { loadPrivate, storePrivate, privateBytes, loadPrivateLists, storePrivateLists, loadCollapsed, storeCollapsed } from './private-store';

const QUOTA_BYTES = 10 * 1024 * 1024;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

let expanded: string | null = null;
let confirmDelete: string | null = null;

/** 指定一張卡片預設展開（例如剛存好時直接顯示可修改的樣子） */
export function openPrivateCard(id: string): void { expanded = id; }

function avatarOf(c: PrivateCard, size: number): HTMLElement {
  const box = el('div', 'pn-av');
  box.style.width = box.style.height = `${size}px`;
  if (c.avatar?.startsWith('data:image/')) {
    const img = el('img');
    img.alt = '';
    img.src = c.avatar;
    box.appendChild(img);
  } else box.textContent = [...c.name][0] ?? '?';
  return box;
}

async function update(id: string, change: (c: PrivateCard) => PrivateCard | null, repaint: () => void): Promise<void> {
  const cards = await loadPrivate();
  const next = cards.flatMap(c => {
    if (c.id !== id) return [c];
    const changed = change(c);
    return changed ? [{ ...changed, updatedAt: Date.now() }] : [];
  });
  await storePrivate(next);
  repaint();
}

/** 一張私人卡片：收起時一列，點開可改名、看連結、移除連結、刪除整張（刪除要按兩次） */
/** 把卡片從一個分類搬到另一個（'none'＝未分類）。從未分類拖進資料夾是放進去；從資料夾拖到未分類是拿出來 */
async function moveCard(cardId: string, from: string, to: string, repaint: () => void): Promise<void> {
  if (from === to) return;
  await update(cardId, c => {
    const ids = (c.listIds ?? []).filter(x => x !== from);
    return { ...c, listIds: to === 'none' ? (from === 'none' ? [] : ids) : [...new Set([...ids, to])] };
  }, repaint);
}

const DRAG_TYPE = 'application/x-deadlive-private-card';
let movingCard: string | null = null;

/** 讓一個區塊可以接住拖過來的私人卡片 */
function dropTarget(target: HTMLElement, to: string, repaint: () => void): void {
  target.addEventListener('dragover', e => {
    if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    target.classList.add('pn-drop');
  });
  target.addEventListener('dragleave', e => { if (!target.contains(e.relatedTarget as Node)) target.classList.remove('pn-drop'); });
  target.addEventListener('drop', e => {
    target.classList.remove('pn-drop');
    const raw = e.dataTransfer?.getData(DRAG_TYPE);
    if (!raw) return;
    e.preventDefault();
    try {
      const { id, from } = JSON.parse(raw) as { id: string; from: string };
      void moveCard(id, from, to, repaint);
    } catch { /* 不是我們的拖曳資料 */ }
  });
}

/**
 * from：卡片目前顯示在哪個分組（分類 id 或 'none'）。有給就能拖到別的分類資料夾；
 * 鍵盤或不方便拖曳時，展開卡片後有一顆「移到…」可以選資料夾。
 */
export function privateCard(c: PrivateCard, repaint: () => void, lists: readonly PrivateList[] = [], from?: string): HTMLElement {
  const open = expanded === c.id;
  // pn-private：鎖頭＋虛線左邊框，一眼分得出是只存在這台電腦的卡片，不是網站上的
  const card = el('div', 'pn-card pn-click pn-private' + (open ? ' sel' : ''));
  if (from !== undefined && lists.length > 0) {
    card.draggable = true;
    card.title = '拖到上面的收藏夾就能歸類';
    card.addEventListener('dragstart', e => {
      e.dataTransfer?.setData(DRAG_TYPE, JSON.stringify({ id: c.id, from }));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      card.classList.add('pn-dragging');
    });
    card.addEventListener('dragend', () => card.classList.remove('pn-dragging'));
  }
  card.setAttribute('role', 'button');
  card.tabIndex = 0;
  card.setAttribute('aria-expanded', String(open));
  const head = el('div', 'pn-head');
  const title = el('div', 'pn-title');
  const name = el('div', 'pn-name', c.name);
  name.prepend(Object.assign(el('span', 'pn-lock', '🔒'), { title: '私人卡片：只存在這台電腦' }));
  title.append(name, el('div', 'pn-stat', `${c.links.length} 個連結`));
  head.append(avatarOf(c, 40), title);
  card.appendChild(head);
  const toggle = (): void => { expanded = open ? null : c.id; confirmDelete = null; repaint(); };
  card.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('a, button, input')) toggle(); });
  card.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); toggle(); } });
  if (!open) return card;

  const rename = el('input', 'pn-input') as HTMLInputElement;
  rename.value = c.name;
  rename.maxLength = 200;
  rename.setAttribute('aria-label', '卡片名稱');
  rename.style.marginTop = '0.55rem';
  rename.addEventListener('change', () => {
    const v = rename.value.trim();
    if (v && v !== c.name) void update(c.id, x => ({ ...x, name: v }), repaint);
  });
  card.appendChild(rename);

  const links = el('div', 'pn-links');
  for (const l of c.links) {
    const row = el('div', 'pn-ln');
    row.style.borderLeftColor = brandColor(l.url);
    const a = el('a', 'pn-u', l.name ?? l.url.replace(/^https?:\/\/(www\.)?/, ''));
    a.href = l.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.color = 'inherit';
    const remove = el('button', 'pn-link-btn', '移除');
    remove.type = 'button';
    remove.setAttribute('aria-label', `移除連結 ${l.url}`);
    remove.addEventListener('click', () => void update(c.id, x => ({ ...x, links: x.links.filter(y => y.url !== l.url) }), repaint));
    row.append(el('span', 'pn-p', l.platformName), a, remove);
    links.appendChild(row);
  }
  card.appendChild(links);

  const row = el('div', 'pn-row');
  if (from !== undefined && lists.length > 0) {
    // 不佔空間：平常只有一顆「移到…」，按了才列出資料夾
    const move = el('button', 'btn secondary pn-small', movingCard === c.id ? '取消移動' : '移到…');
    move.type = 'button';
    move.addEventListener('click', () => { movingCard = movingCard === c.id ? null : c.id; repaint(); });
    row.appendChild(move);
  }
  const del = el('button', 'btn secondary pn-small pn-danger', confirmDelete === c.id ? '再按一次確認刪除' : '刪除這張私人卡片');
  del.type = 'button';
  del.addEventListener('click', () => {
    if (confirmDelete !== c.id) { confirmDelete = c.id; repaint(); return; }
    confirmDelete = null;
    expanded = null;
    void update(c.id, () => null, repaint);
  });
  row.appendChild(del);
  card.appendChild(row);
  if (movingCard === c.id && from !== undefined) {
    const targets = el('div', 'pn-row');
    for (const [id, label] of [...lists.map(l => [l.id, `📁 ${l.name}`] as const), ['none', '其他'] as const]) {
      if (id === from) continue;
      const b = el('button', 'list-btn', label);
      b.type = 'button';
      b.addEventListener('click', () => { movingCard = null; void moveCard(c.id, from, id, repaint); });
      targets.appendChild(b);
    }
    card.appendChild(targets);
  }
  return card;
}

let confirmListDelete: string | null = null;
let renamingList: string | null = null;

/** 可摺疊的標題列：▼ 展開、▶ 收起，狀態記在本機 */
function foldHeader(label: string, key: string, collapsed: Set<string>, repaint: () => void, cls: string): HTMLButtonElement {
  const closed = collapsed.has(key);
  const btn = el('button', cls, `${closed ? '▶' : '▼'} ${label}`);
  btn.type = 'button';
  btn.setAttribute('aria-expanded', String(!closed));
  btn.addEventListener('click', async () => {
    const next = await loadCollapsed();
    if (next.has(key)) next.delete(key); else next.add(key);
    await storeCollapsed(next);
    repaint();
  });
  return btn;
}

/** 收藏分頁的「我的私人卡片」區：整區可摺疊；裡面依私人分類分組，每組也可摺疊；用量、匯出／匯入、新增分類 */
export async function renderPrivateSection(box: HTMLElement, notice = ''): Promise<void> {
  const [cards, lists, collapsed, bytes] = await Promise.all([loadPrivate(), loadPrivateLists(), loadCollapsed(), privateBytes().catch(() => 0)]);
  box.textContent = '';
  const repaint = (msg = ''): void => { void renderPrivateSection(box, msg); };
  // 收藏分頁在私人模式只有這一區，不需要整區摺疊
  box.appendChild(el('div', 'pn-hint',
    `${cards.length} 張 · 已用 ${(bytes / 1024).toFixed(0)} KB／${QUOTA_BYTES / 1024 / 1024} MB · 移除擴充會清空`));

  const tools = el('div', 'pn-row');
  const exp = el('button', 'btn secondary pn-small', '匯出備份');
  exp.type = 'button';
  exp.disabled = cards.length === 0;
  exp.addEventListener('click', () => {
    const blob = new Blob([exportPrivate(cards, lists, Date.now())], { type: 'application/json' });
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = `繪師去哪了-私人卡片-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  });
  const file = el('input') as HTMLInputElement;
  file.type = 'file';
  file.accept = 'application/json,.json';
  file.hidden = true;
  const imp = el('button', 'btn secondary pn-small', '匯入備份');
  imp.type = 'button';
  const status = el('div', 'pn-hint');
  status.textContent = notice;
  imp.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    try {
      const parsed = parseImport(await f.text());
      const merged = mergeImported(await loadPrivate(), parsed.cards);
      const withLists = mergeImportedLists(await loadPrivateLists(), parsed.lists, merged.cards);
      await storePrivate(withLists.cards);
      await storePrivateLists(withLists.lists);
      repaint(`匯入完成：新增 ${merged.added} 張、更新 ${merged.updated} 張${parsed.skipped ? `、略過 ${parsed.skipped} 張格式不對的` : ''}`);
    } catch (err) { status.textContent = `匯入失敗：${(err as Error).message}`; }
    file.value = '';
  });
  tools.append(exp, imp, file);

  // 新增分類
  const form = el('form', 'pn-new');
  const input = el('input', 'pn-input') as HTMLInputElement;
  input.placeholder = '新收藏夾名稱';
  input.maxLength = 40;
  input.setAttribute('aria-label', '新收藏夾名稱');
  const add = el('button', 'btn primary pn-small', '＋ 新增收藏');
  add.type = 'submit';
  form.append(input, add);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await storePrivateLists(addList(await loadPrivateLists(), input.value, Date.now(), () => `plist_${crypto.randomUUID()}`));
      repaint();
    } catch (err) { status.textContent = (err as Error).message; }
  });
  box.append(tools, form, status);

  if (cards.length === 0) {
    box.appendChild(el('div', 'pn-hint', '還沒有私人卡片'));
    return;
  }
  const sorted = [...cards].sort((a, b) => b.updatedAt - a.updatedAt);
  for (const l of lists) box.appendChild(group(l, sorted.filter(c => c.listIds?.includes(l.id)), lists, collapsed, repaint));
  const loose = sorted.filter(c => !c.listIds?.some(id => lists.some(l => l.id === id)));
  box.appendChild(group(null, loose, lists, collapsed, repaint));
}

/** 一個分類（null＝未分類）：標題列可摺疊；展開時列出卡片，分類本身可以改名、刪除（刪除要按兩次，卡片不受影響） */
function group(l: PrivateList | null, cards: PrivateCard[], lists: readonly PrivateList[], collapsed: Set<string>, repaint: () => void): HTMLElement {
  const wrap = el('div', 'pn-group');
  const key = l?.id ?? 'none';
  const label = l ? `📁 ${l.name}（${cards.length}）` : (lists.length ? `其他（${cards.length}）` : `全部（${cards.length}）`);
  const head = el('div', 'pn-group-head');
  head.appendChild(foldHeader(label, key, collapsed, repaint, 'pn-fold'));
  wrap.appendChild(head);
  // 整個分組（含收起時只剩的標題列）都是拖放目標
  if (lists.length > 0) dropTarget(wrap, key, repaint);
  if (collapsed.has(key)) return wrap;

  if (l) {
    const tools = el('div', 'pn-row');
    if (renamingList === l.id) {
      const name = el('input', 'pn-input') as HTMLInputElement;
      name.value = l.name;
      name.maxLength = 40;
      name.setAttribute('aria-label', '收藏名稱');
      const save = el('button', 'btn primary pn-small', '儲存');
      save.type = 'button';
      const msg = el('span', 'pn-sub');
      save.addEventListener('click', async () => {
        try { await storePrivateLists(renameList(await loadPrivateLists(), l.id, name.value)); renamingList = null; repaint(); }
        catch (err) { msg.textContent = (err as Error).message; }
      });
      tools.append(name, save, msg);
    } else {
      const rename = el('button', 'pn-link-btn', '改名');
      rename.type = 'button';
      rename.addEventListener('click', () => { renamingList = l.id; repaint(); });
      const del = el('button', 'pn-link-btn pn-bad', confirmListDelete === l.id ? '再按一次確認刪除' : '刪除收藏');
      del.type = 'button';
      del.addEventListener('click', async () => {
        if (confirmListDelete !== l.id) { confirmListDelete = l.id; repaint(); return; }
        confirmListDelete = null;
        const r = removeList(await loadPrivateLists(), await loadPrivate(), l.id);
        await storePrivate(r.cards);
        await storePrivateLists(r.lists);
        repaint();
      });
      tools.append(rename, del);
    }
    wrap.appendChild(tools);
  }
  if (cards.length === 0) wrap.appendChild(el('div', 'pn-hint', l ? '空的' : '沒有其他卡片'));
  for (const c of cards) wrap.appendChild(privateCard(c, repaint, lists, key));
  return wrap;
}

/** 搜尋用：名稱或連結符合的私人卡片 */
export async function searchPrivate(q: string): Promise<PrivateCard[]> {
  const cards = await loadPrivate();
  return cards.filter(c => matchArtist({ name: c.name, aliases: [], accounts: c.links.map(l => ({ url: l.url })) } as Parameters<typeof matchArtist>[0], q).matched);
}
