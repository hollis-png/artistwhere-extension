// 側邊欄裡的私人卡片：收藏分頁的「我的私人卡片」區、搜尋結果裡的私人卡片。
// 全部只讀寫 chrome.storage.local，不呼叫網站。
import { matchArtist, normalizeUrlKey } from '../vendor/public/search';
import { parseQuery, matchesConditions, hasConditions } from '../vendor/public/query';
import { linkState, deadLinks, queryAccounts, toggleLinkDead } from '../shared/private-status';
import { siteStatus } from './site-status';
import { brandColor } from '../shared/brand-color';
import { addList, renameList, removeList, type PrivateCard, type PrivateList } from '../shared/private-cards';
import { setCardDrag, dragKind, droppedUrls } from '../shared/card-drag';
import { setDragBubble } from '../shared/drag-bubble';
import { addUrlsToCard } from './private-copy';
import { panelToast as showToast } from './toast';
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
  // 一律可以拖：拖到底部出現的收藏夾、或旁邊分頁的整理頁。在收藏分組裡（有 from）還能直接拖到別的分組
  card.draggable = true;
  card.title = '拖到收藏夾就能歸類；把網頁上的連結拖到這張卡上就補進來';
  card.addEventListener('dragstart', e => {
    setCardDrag(e.dataTransfer, { kind: 'private', ids: [c.id] });
    setDragBubble(e.dataTransfer, c.name, c.avatar);
    if (from !== undefined) e.dataTransfer?.setData(DRAG_TYPE, JSON.stringify({ id: c.id, from }));
    card.classList.add('pn-dragging');
  });
  card.addEventListener('dragend', () => card.classList.remove('pn-dragging'));
  // 網頁連結拖到這張卡上：補進這張
  card.addEventListener('dragover', e => {
    if (dragKind(e.dataTransfer) !== 'url') return;
    e.preventDefault();
    e.stopPropagation();
    card.classList.add('pn-drop');
  });
  card.addEventListener('dragleave', e => { if (!card.contains(e.relatedTarget as Node)) card.classList.remove('pn-drop'); });
  card.addEventListener('drop', e => {
    card.classList.remove('pn-drop');
    if (dragKind(e.dataTransfer) !== 'url') return;
    e.preventDefault();
    e.stopPropagation();
    const urls = droppedUrls(e.dataTransfer);
    void addUrlsToCard(c.id, urls).then(r => {
      document.dispatchEvent(new Event('dl-dock-close')); // 這次放下沒冒泡到側邊欄，請它收起放置列
      showToast(!r ? '拖進來的不是可用的網址' : r.added ? `已補 ${r.added} 條連結到「${r.name}」` : `「${r.name}」已經有這條連結`);
      repaint();
    });
  });
  card.setAttribute('role', 'button');
  card.tabIndex = 0;
  card.setAttribute('aria-expanded', String(open));
  const head = el('div', 'pn-head');
  const title = el('div', 'pn-title');
  const name = el('div', 'pn-name', c.name);
  name.prepend(Object.assign(el('span', 'pn-lock', '🔒'), { title: '私人卡片：只存在這台電腦' }));
  const stat = el('div', 'pn-stat', `${c.links.length} 個連結`);
  const dead = deadLinks(c, siteStatus(), normalizeUrlKey);
  if (dead) stat.append(' · ', el('span', 'pn-dead-count', `${dead} 失效`));
  if (c.publishedId) stat.append(' · 🌐 已公開');
  title.append(name, stat);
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
    const st = linkState(l, siteStatus(), normalizeUrlKey);
    const row = el('div', 'pn-ln' + (st.dead ? ' pn-ln-dead' : ''));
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
    // 失聯：網站偵測到的只顯示標籤；其他的可以自己標或取消
    const mark = st.source === 'site' && st.dead
      ? el('span', 'pn-dead-tag', '網站偵測失效')
      : Object.assign(el('button', 'pn-link-btn', st.source === 'manual' ? '取消失聯' : '標失聯'), { type: 'button', title: st.source === 'manual' ? '你標的失聯，按一下取消' : '確認這個帳號不見了就標上（只存在這台電腦）' });
    if (mark instanceof HTMLButtonElement) mark.addEventListener('click', () => void update(c.id, x => toggleLinkDead(x, l.url, Date.now()), repaint));
    row.append(el('span', 'pn-p', l.platformName), a);
    if (st.source === 'manual') row.appendChild(el('span', 'pn-dead-tag', '你標的'));
    row.append(mark, remove);
    links.appendChild(row);
  }
  card.appendChild(links);

  // 公開到網站：側邊欄（panel.ts）收到事件後打開公開畫面；已公開過的變成「同步新連結」
  const pub = el('button', 'btn primary pn-small pn-publish', c.publishedId ? '🌐 同步新連結到網站' : '🌐 公開到網站');
  pub.type = 'button';
  pub.addEventListener('click', () => document.dispatchEvent(new CustomEvent('dl-publish', { detail: { ids: [c.id] } })));
  card.appendChild(pub);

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
    `${cards.length} 張 · 已用 ${(bytes / 1024).toFixed(0)} KB／${QUOTA_BYTES / 1024 / 1024} MB · 移除擴充會清空，備份請到整理頁匯出`));

  // 卡片多的時候在側邊欄整理很擠：開全頁的整理頁（跟主站一樣的卡片格、拖曳歸類、多選批次）
  const big = el('button', 'btn primary pn-small pn-manage', '在新分頁整理 ↗');
  big.type = 'button';
  big.addEventListener('click', () => void chrome.tabs.create({ url: chrome.runtime.getURL('manage/manage.html') }));
  box.appendChild(big);

  // 匯出／匯入備份只放在整理頁（在新分頁整理 ↗），側邊欄保持精簡
  const status = el('div', 'pn-hint');
  status.textContent = notice;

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
  box.append(form, status);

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
/** 側邊欄搜尋私人卡片：名稱、連結，也支援 dead:x、list: 這類條件（失聯狀態見 private-status.ts） */
export async function searchPrivate(q: string): Promise<PrivateCard[]> {
  const [cards, lists] = await Promise.all([loadPrivate(), loadPrivateLists()]);
  const parsed = parseQuery(q);
  const cond = hasConditions(parsed);
  const names = new Map(lists.map(l => [l.id, l.name]));
  return cards.filter(c => {
    if (parsed.text.trim() && !matchArtist({ name: c.name, aliases: [], accounts: c.links.map(l => ({ url: l.url })) } as Parameters<typeof matchArtist>[0], parsed.text).matched) return false;
    if (!cond) return true;
    return matchesConditions({
      id: c.id, name: c.name, aliases: [], avatarUrl: c.avatar ?? '', types: c.types ?? [], createdAt: c.createdAt, changedAt: c.updatedAt,
      lists: (c.listIds ?? []).map(id => names.get(id)).filter((n): n is string => !!n),
      accounts: queryAccounts(c, siteStatus(), normalizeUrlKey),
    } as Parameters<typeof matchesConditions>[0], parsed);
  });
}
