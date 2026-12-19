// 私人卡片的全頁整理（在新分頁打開）：跟主站一樣的卡片格、搜尋與篩選、收藏夾、拖曳歸類、多選批次搬移／刪除。
// 資料和側邊欄是同一份 chrome.storage.local，不呼叫網站；側邊欄改了這裡會跟著更新，反之亦然。
import { brandColor } from '../shared/brand-color';
import { brandIconSvg } from '../shared/platform-icons';
import {
  exportPrivate, parseImport, mergeImported, mergeImportedLists, addList, renameList, removeList, toggleCardList,
  MAX_PRIVATE_LISTS, PRIVATE_CARDS_KEY, PRIVATE_LISTS_KEY, type PrivateCard, type PrivateList, type PrivateLink,
} from '../shared/private-cards';
import { loadPrivate, storePrivate, loadPrivateLists, storePrivateLists } from '../popup/private-store';
import { siteArtistsToPrivate, urlsToPrivate, addUrlsToCard, deletePrivateCards, restorePrivateCards } from '../popup/private-copy';
import { setDragBubble } from '../shared/drag-bubble';
import { openPublish } from '../popup/publish-ui';
import { MAX_BATCH } from '../shared/publish';

import { initTheme } from '../shared/theme';
import { linkState, deadLinks, queryAccounts, toggleLinkDead } from '../shared/private-status';
import { siteStatus, loadSiteStatus } from '../popup/site-status';

declare const __API_BASE__: string;
import { setCardDrag, readCardDrag, droppedUrls, dragKind } from '../shared/card-drag';
import { parseQuery, matchesConditions, hasConditions } from '../vendor/public/query';
import { matchArtist, normalizeUrlKey } from '../vendor/public/search';
import { toggleFilterPopover, injectFilterCss } from '../vendor/public/filter-builder';
import { identifyPlatform, cleanLink, isOwnSite } from '../vendor/platforms';
import { ARTIST_TYPES, TYPE_LABELS } from '../vendor/public/artist-types';

/** 收藏夾篩選：'' 全部、'none' 沒放進任何收藏夾、其他是收藏夾 id */
type Folder = string;
const NO_FOLDER = 'none';
const VIEW_KEY = 'manageView';
const MAX_CHIPS = 8;

let cards: PrivateCard[] = [];
let lists: PrivateList[] = [];
let folder: Folder = '';
let view: 'cards' | 'list' = 'cards';
const selected = new Set<string>();
let confirmBatchDelete = false;
let confirmFolderDelete = false;

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (text: string, cls = '', onClick?: () => void): HTMLButtonElement => {
  const b = el('button', cls, text);
  b.type = 'button';
  if (onClick) b.addEventListener('click', onClick);
  return b;
};

let toastTimer: number | undefined;
/** 有 action 時多一顆按鈕（例如「復原」），停留久一點 */
function toast(text: string, action?: { label: string; run: () => void }): void {
  const t = $('toast');
  t.textContent = text;
  if (action) {
    const b = button(action.label, 'mg-toast-act', () => { t.hidden = true; action.run(); });
    t.appendChild(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { t.hidden = true; }, action ? 6000 : 2400);
}

async function reload(): Promise<void> {
  [cards, lists] = await Promise.all([loadPrivate(), loadPrivateLists()]);
  if (folder && folder !== NO_FOLDER && !lists.some(l => l.id === folder)) folder = '';
  for (const id of [...selected]) if (!cards.some(c => c.id === id)) selected.delete(id);
  paint();
}

/** 寫回整份卡片；用不可變的方式：先算出新陣列再存 */
async function saveCards(next: PrivateCard[]): Promise<void> {
  cards = next;
  await storePrivate(next);
  paint();
}

async function saveLists(next: PrivateList[]): Promise<void> {
  lists = next;
  await storePrivateLists(next);
  paint();
}

const listName = (id: string): string | undefined => lists.find(l => l.id === id)?.name;
const inFolder = (c: PrivateCard, f: Folder): boolean =>
  f === '' ? true : f === NO_FOLDER ? !(c.listIds ?? []).some(id => listName(id)) : (c.listIds ?? []).includes(f);

// ── 搜尋：跟主站同一套條件語法；私人卡片沒有失效偵測，所以連結一律當作還在 ──
function visibleCards(): PrivateCard[] {
  const q = ($('q') as HTMLInputElement).value;
  const parsed = parseQuery(q);
  const cond = hasConditions(parsed);
  return cards.filter(c => {
    if (!inFolder(c, folder)) return false;
    if (parsed.text.trim() && !matchArtist({ name: c.name, aliases: [], accounts: c.links.map(l => ({ url: l.url })) } as Parameters<typeof matchArtist>[0], parsed.text).matched) return false;
    if (!cond) return true;
    return matchesConditions({
      id: c.id, name: c.name, aliases: [], avatarUrl: c.avatar ?? '', types: c.types ?? [], createdAt: c.createdAt, changedAt: c.updatedAt,
      lists: (c.listIds ?? []).map(listName).filter((n): n is string => !!n),
      accounts: queryAccounts(c, siteStatus(), normalizeUrlKey),
    } as Parameters<typeof matchesConditions>[0], parsed);
  }).sort((a, b) => b.createdAt - a.createdAt); // 依建立時間：拖曳、編輯後位置不會跳
}

function avatarOf(c: PrivateCard): HTMLElement {
  const box = el('div', 'mg-av');
  if (c.avatar?.startsWith('data:image/')) {
    const img = el('img');
    img.alt = '';
    img.src = c.avatar;
    box.appendChild(img);
  } else box.textContent = [...c.name][0] ?? '?';
  return box;
}

function linkChip(l: PrivateLink): HTMLAnchorElement {
  const a = el('a', 'mg-chip');
  let host = '';
  try { host = new URL(l.url).hostname; a.href = l.url; } catch { a.href = '#'; }
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.title = l.url;
  const color = brandColor(l.url);
  if (color) a.style.setProperty('--brand', color);
  const icon = host ? brandIconSvg(host, 14) : null;
  if (icon) a.appendChild(icon);
  a.append(l.name || l.platformName || host);
  const st = linkState(l, siteStatus(), normalizeUrlKey);
  if (st.dead) {
    a.classList.add('dead');
    a.title = `${l.url}\n${st.source === 'site' ? '網站偵測到失效' : '你標的失聯'}`;
  }
  a.addEventListener('click', e => e.stopPropagation());
  return a;
}

// ── 收藏夾列：全部、其他、各收藏夾；卡片可以拖到收藏夾上 ──
function paintFolders(): void {
  const box = $('folders');
  box.textContent = '';
  const count = (f: Folder): number => cards.filter(c => inFolder(c, f)).length;
  const chip = (f: Folder, label: string): HTMLButtonElement => {
    const b = button('', 'mg-folder', () => { folder = f; confirmFolderDelete = false; paint(); });
    b.append(label, el('small', '', String(count(f))));
    b.setAttribute('aria-pressed', String(folder === f));
    // 收藏夾都可以放：私人卡片搬過去；網站繪師（從側邊欄拖來）和網頁連結存成私人卡片放進去
    b.addEventListener('dragover', e => {
      const kind = dragKind(e.dataTransfer);
      if (!kind || (kind === 'private' && f === '')) return;
      e.preventDefault();
      e.stopPropagation();
      b.classList.add('drop');
    });
    b.addEventListener('dragleave', () => b.classList.remove('drop'));
    b.addEventListener('drop', e => {
      e.preventDefault();
      e.stopPropagation();
      b.classList.remove('drop');
      void dropInto(e, f);
    });
    return b;
  };
  box.append(chip('', '全部'), chip(NO_FOLDER, '其他'));
  for (const l of lists) box.appendChild(chip(l.id, `📁 ${l.name}`));

  const form = el('form', 'mg-new');
  const input = el('input');
  input.placeholder = '新收藏夾名稱';
  input.maxLength = 40;
  const add = button('＋ 新增', '');
  add.type = 'submit';
  form.append(input, add);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    if (lists.length >= MAX_PRIVATE_LISTS) { toast(`收藏夾最多 ${MAX_PRIVATE_LISTS} 個`); return; }
    if (lists.some(l => l.name === name)) { toast('已經有同名的收藏夾'); return; }
    void saveLists(addList(lists, name, Date.now(), () => crypto.randomUUID()));
  });
  box.appendChild(form);
}

// 選中某個收藏夾時，下面一條可以改名、刪除
function paintFolderBar(): void {
  const bar = $('folderBar');
  bar.textContent = '';
  const l = lists.find(x => x.id === folder);
  bar.hidden = !l;
  if (!l) return;
  bar.append(el('strong', '', `📁 ${l.name}`));
  const name = el('input');
  name.value = l.name;
  name.maxLength = 40;
  name.setAttribute('aria-label', '收藏夾名稱');
  bar.append(name, button('改名', '', () => {
    const v = name.value.trim();
    if (!v || v === l.name) return;
    if (lists.some(x => x.name === v && x.id !== l.id)) { toast('已經有同名的收藏夾'); return; }
    void saveLists(renameList(lists, l.id, v)).then(() => toast(`已改名為「${v}」`));
  }));
  bar.appendChild(button(confirmFolderDelete ? '再按一次確認刪除' : '刪除收藏夾', 'danger', () => {
    if (!confirmFolderDelete) { confirmFolderDelete = true; paintFolderBar(); return; }
    confirmFolderDelete = false;
    // 只刪收藏夾，裡面的卡片留著（變成「其他」）
    const next = removeList(lists, cards, l.id);
    folder = '';
    void Promise.all([storePrivateLists(next.lists), storePrivate(next.cards)]).then(() => { lists = next.lists; cards = next.cards; paint(); toast(`已刪除「${l.name}」，卡片還在`); });
  }));
  bar.appendChild(el('span', 'mg-meta', '刪除只會刪收藏夾，卡片會留著'));
}

// ── 多選批次：搬到收藏夾、移出、刪除 ──
function paintBatch(): void {
  const bar = $('batch');
  bar.textContent = '';
  bar.hidden = selected.size === 0;
  if (!selected.size) { confirmBatchDelete = false; return; }
  const ids = [...selected];
  bar.append(el('strong', '', `已選 ${ids.length} 位`));
  if (lists.length) {
    bar.append(el('span', '', '移到：'));
    for (const l of lists) bar.appendChild(button(`📁 ${l.name}`, '', () => { selected.clear(); void moveTo(ids, l.id); }));
    bar.appendChild(button('移出所有收藏夾', '', () => { selected.clear(); void moveTo(ids, NO_FOLDER); }));
  }
  const pub = button(`🌐 公開到網站（${ids.length}）`, 'primary', () => publish(ids));
  if (ids.length > MAX_BATCH) { pub.disabled = true; pub.title = `一次最多公開 ${MAX_BATCH} 張，請少選一些`; }
  bar.appendChild(pub);
  bar.appendChild(button(confirmBatchDelete ? `再按一次刪除 ${ids.length} 張` : '刪除', 'danger', () => {
    if (!confirmBatchDelete) { confirmBatchDelete = true; paintBatch(); return; }
    confirmBatchDelete = false;
    const n = ids.length;
    selected.clear();
    void saveCards(cards.filter(c => !ids.includes(c.id))).then(() => toast(`已刪除 ${n} 張私人卡片`));
  }));
  bar.appendChild(button('全選這一頁', '', () => { for (const c of visibleCards()) selected.add(c.id); paint(); }));
  bar.appendChild(button('取消選取', '', () => { selected.clear(); paint(); }));
}

/** 搬到收藏夾：正在看某個收藏夾時從那裡移過去；否則是加進去。拖到「其他」＝移出所有收藏夾 */
async function moveTo(ids: string[], target: Folder): Promise<void> {
  const from = folder && folder !== NO_FOLDER && folder !== target ? folder : null;
  const next = cards.map(c => {
    if (!ids.includes(c.id)) return c;
    if (target === NO_FOLDER) return { ...c, listIds: [], updatedAt: Date.now() };
    const kept = (c.listIds ?? []).filter(id => id !== from);
    return kept.includes(target) ? { ...c, listIds: kept } : { ...c, listIds: [...kept, target], updatedAt: Date.now() };
  });
  await saveCards(next);
  toast(target === NO_FOLDER ? `已把 ${ids.length} 位移出收藏夾` : `已把 ${ids.length} 位${from ? '移' : '加'}到「${listName(target)}」`);
}

function cardEl(c: PrivateCard): HTMLElement {
  const card = el('div', 'mg-card' + (selected.has(c.id) ? ' sel' : ''));
  card.draggable = true;
  card.addEventListener('dragstart', e => {
    // 拖一張已選取的卡＝拖整批選取的
    const ids = selected.has(c.id) ? [...selected] : [c.id];
    setCardDrag(e.dataTransfer, { kind: 'private', ids });
    setDragBubble(e.dataTransfer, c.name, c.avatar, ids.length);
    document.body.classList.add('mg-dragging');
    card.classList.add('dragging');
  });
  card.addEventListener('dragend', () => { card.classList.remove('dragging'); document.body.classList.remove('mg-dragging'); });
  // 網頁連結拖到卡片上：補進這張
  card.addEventListener('dragover', e => {
    if (dragKind(e.dataTransfer) !== 'url') return;
    e.preventDefault();
    e.stopPropagation();
    card.classList.add('drop');
  });
  card.addEventListener('dragleave', e => { if (!card.contains(e.relatedTarget as Node)) card.classList.remove('drop'); });
  card.addEventListener('drop', e => {
    card.classList.remove('drop');
    if (dragKind(e.dataTransfer) !== 'url') return;
    e.preventDefault();
    e.stopPropagation();
    void addUrlsToCard(c.id, droppedUrls(e.dataTransfer)).then(async r => {
      await reload();
      toast(!r ? '拖進來的不是可用的網址' : r.added ? `已補 ${r.added} 條連結到「${r.name}」` : `「${r.name}」已經有這條連結`);
    });
  });
  card.addEventListener('click', () => openEditor(c.id));

  const head = el('div', 'mg-head');
  const title = el('div', 'mg-title');
  const meta = el('div', 'mg-meta', `${c.links.length} 個連結`);
  const dead = deadLinks(c, siteStatus(), normalizeUrlKey);
  if (dead) meta.append(' · ', el('span', 'mg-dead-count', `${dead} 失效`));
  meta.append(` · ${(c.listIds ?? []).map(listName).filter(Boolean).join('、') || '沒有收藏夾'}${c.publishedId ? ' · 🌐 已公開' : ''}`);
  title.append(el('div', 'mg-name', c.name), meta);
  // 右上角的小方格（是按鈕，不是表單勾選框）：空的＝沒選，紫色打勾＝已選
  const pick = button(selected.has(c.id) ? '✓' : '', 'mg-pick', () => {
    if (selected.has(c.id)) selected.delete(c.id); else selected.add(c.id);
    paint();
  });
  pick.setAttribute('aria-pressed', String(selected.has(c.id)));
  pick.setAttribute('aria-label', `選取「${c.name}」`);
  pick.title = selected.has(c.id) ? '取消選取' : '選取（可以多選後一起搬移、公開或刪除）';
  pick.addEventListener('click', e => e.stopPropagation());
  head.append(avatarOf(c), title, pick);
  card.appendChild(head);

  const links = el('div', 'mg-links');
  for (const l of c.links.slice(0, MAX_CHIPS)) links.appendChild(linkChip(l));
  if (c.links.length > MAX_CHIPS) links.appendChild(el('span', 'mg-more', `+${c.links.length - MAX_CHIPS}`));
  card.appendChild(links);

  if (c.types?.length) {
    const tags = el('div', 'mg-tags');
    for (const t of c.types) tags.appendChild(el('span', 'mg-tag', TYPE_LABELS[t as keyof typeof TYPE_LABELS] ?? t));
    card.appendChild(tags);
  }
  return card;
}

function paint(): void {
  paintFolders();
  paintFolderBar();
  paintBatch();
  const grid = $('grid');
  grid.classList.toggle('list', view === 'list');
  grid.textContent = '';
  const shown = visibleCards();
  $('summary').textContent = cards.length === 0 ? '' : `共 ${shown.length} 位${shown.length !== cards.length ? `（全部 ${cards.length} 位）` : ''} · 拖曳卡片到上面的收藏夾就能歸類；也可以從側邊欄或網頁把繪師、連結拖進來`;
  if (!shown.length) {
    grid.appendChild(el('p', 'mg-empty', cards.length === 0 ? '還沒有私人卡片。在繪師個人頁打開側邊欄，切到「私人」後存檔，就會出現在這裡。' : '沒有符合的卡片'));
    return;
  }
  for (const c of shown) grid.appendChild(cardEl(c));
}

// ── 編輯視窗：改名、移除／補連結、類型、收藏夾、刪除整張 ──
function openEditor(id: string): void {
  const dlg = $('editor') as HTMLDialogElement;
  const original = cards.find(c => c.id === id);
  if (!original) return;
  let draft: PrivateCard = { ...original, links: [...original.links], types: [...(original.types ?? [])], listIds: [...(original.listIds ?? [])] };
  let confirmDel = false;

  const render = (): void => {
    dlg.textContent = '';
    dlg.appendChild(el('h2', '', '編輯私人卡片'));
    const head = el('div', 'mg-head');
    const name = el('input', 'mg-ed-name');
    name.value = draft.name;
    name.maxLength = 100;
    name.setAttribute('aria-label', '名稱');
    name.addEventListener('input', () => { draft = { ...draft, name: name.value }; });
    head.append(avatarOf(draft), name);
    dlg.appendChild(head);

    const linksSec = el('div', 'mg-ed-sec');
    linksSec.appendChild(el('div', 'mg-ed-label', `連結（${draft.links.length}）`));
    for (const l of draft.links) {
      const row = el('div', 'mg-ed-row');
      const del = button('✕', 'mg-ed-del', () => { draft = { ...draft, links: draft.links.filter(x => x.url !== l.url) }; render(); });
      del.disabled = draft.links.length <= 1;
      del.title = draft.links.length <= 1 ? '至少要留一條連結' : '移除這條連結';
      del.setAttribute('aria-label', `移除 ${l.url}`);
      const st = linkState(l, siteStatus(), normalizeUrlKey);
      // 網站偵測到失效的只顯示；其他的可以自己標失聯或取消（存在這台電腦）
      const mark = st.source === 'site' && st.dead
        ? el('span', 'mg-dead-tag', '網站偵測失效')
        : button(st.source === 'manual' ? '取消失聯' : '標失聯', 'mg-ed-mark', () => { draft = toggleLinkDead(draft, l.url, Date.now()); render(); });
      row.append(linkChip(l), el('span', 'mg-ed-url', l.url.replace(/^https?:\/\/(www\.)?/, '')), mark, del);
      linksSec.appendChild(row);
    }
    const addRow = el('div', 'mg-ed-add');
    const input = el('input');
    input.type = 'url';
    input.placeholder = '補一條連結：貼上網址';
    const err = el('p', 'mg-ed-err');
    const add = (): void => {
      err.textContent = '';
      let url: string;
      try {
        url = cleanLink(input.value.trim());
        const u = new URL(url);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('protocol');
      } catch { err.textContent = '網址格式不對'; return; }
      if (isOwnSite(url)) { err.textContent = '本站網址不能加'; return; }
      if (draft.links.some(x => normalizeUrlKey(x.url) === normalizeUrlKey(url))) { err.textContent = '這條已經在上面了'; return; }
      draft = { ...draft, links: [...draft.links, { url, platformName: identifyPlatform(url).name }] };
      render();
      (dlg.querySelector('.mg-ed-add input') as HTMLInputElement | null)?.focus();
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    addRow.append(input, button('加入', '', add));
    linksSec.append(addRow, err);
    dlg.appendChild(linksSec);

    const typeSec = el('div', 'mg-ed-sec');
    typeSec.appendChild(el('div', 'mg-ed-label', '類型'));
    const typeRow = el('div', 'mg-ed-chips');
    for (const t of ARTIST_TYPES) {
      const on = (draft.types ?? []).includes(t);
      const b = button(TYPE_LABELS[t], '', () => {
        draft = { ...draft, types: on ? (draft.types ?? []).filter(x => x !== t) : [...(draft.types ?? []), t] };
        render();
      });
      b.setAttribute('aria-pressed', String(on));
      typeRow.appendChild(b);
    }
    typeSec.appendChild(typeRow);
    dlg.appendChild(typeSec);

    if (lists.length) {
      const listSec = el('div', 'mg-ed-sec');
      listSec.appendChild(el('div', 'mg-ed-label', '收藏夾'));
      const row = el('div', 'mg-ed-chips');
      for (const l of lists) {
        const on = (draft.listIds ?? []).includes(l.id);
        const b = button(`📁 ${l.name}`, '', () => { draft = toggleCardList(draft, l.id); render(); });
        b.setAttribute('aria-pressed', String(on));
        row.appendChild(b);
      }
      listSec.appendChild(row);
      dlg.appendChild(listSec);
    }

    const foot = el('div', 'mg-ed-foot');
    foot.appendChild(button(confirmDel ? '再按一次確認刪除' : '刪除這張卡', 'danger', () => {
      if (!confirmDel) { confirmDel = true; render(); return; }
      dlg.close();
      selected.delete(id);
      void saveCards(cards.filter(c => c.id !== id)).then(() => toast(`已刪除「${original.name}」`));
    }));
    const right = el('div', 'mg-ed-chips');
    right.append(button(original.publishedId ? '🌐 同步新連結到網站' : '🌐 公開到網站', '', () => { dlg.close(); publish([id]); }),
      button('取消', '', () => dlg.close()), button('儲存', 'primary', () => {
      const finalName = draft.name.trim() || original.name;
      dlg.close();
      void saveCards(cards.map(c => (c.id === id ? { ...draft, name: finalName, updatedAt: Date.now() } : c))).then(() => toast('已儲存'));
    }));
    foot.appendChild(right);
    dlg.appendChild(foot);
  };
  render();
  dlg.showModal();
}

// ── 公開到網站（單張或批次）：畫在自己的對話框裡，關掉後重讀 ──
function publish(ids: string[]): void {
  let dlg = document.getElementById('publishDlg') as HTMLDialogElement | null;
  if (!dlg) {
    dlg = el('dialog', 'mg-editor mg-publish');
    dlg.id = 'publishDlg';
    // 送出中不要被 Esc 關掉而中斷；要關請按畫面上的按鈕
    dlg.addEventListener('cancel', e => e.preventDefault());
    document.body.appendChild(dlg);
  }
  const box = dlg;
  box.textContent = '';
  box.showModal();
  openPublish(box, {
    apiBase: __API_BASE__,
    cardIds: ids,
    onClose: () => { box.close(); selected.clear(); void reload(); },
  });
}

// ── 匯出／匯入（跟側邊欄同一個格式） ──
function exportBackup(): void {
  const blob = new Blob([exportPrivate(cards, lists, Date.now())], { type: 'application/json' });
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = `繪師去哪了-私人卡片-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function importBackup(): void {
  const input = el('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const parsed = parseImport(await file.text());
      const merged = mergeImported(cards, parsed.cards);
      const withLists = mergeImportedLists(lists, parsed.lists, merged.cards);
      await Promise.all([storePrivate(withLists.cards), storePrivateLists(withLists.lists)]);
      await reload();
      toast(`匯入完成：新增 ${merged.added} 張、更新 ${merged.updated} 張${parsed.skipped ? `，略過 ${parsed.skipped} 張格式不對的` : ''}`);
    } catch (err) {
      toast(`匯入失敗：${(err as Error).message}`);
    }
  });
  input.click();
}

function setView(v: 'cards' | 'list'): void {
  view = v;
  $('viewCards').setAttribute('aria-pressed', String(v === 'cards'));
  $('viewList').setAttribute('aria-pressed', String(v === 'list'));
  void chrome.storage.local.set({ [VIEW_KEY]: v });
  paint();
}

/**
 * 放下的處理：f 是放到哪個收藏夾（'' 全部、'none' 其他、或收藏夾 id）。
 * 私人卡片＝搬移；網站繪師（從側邊欄拖來）＝存成私人卡片；網頁連結＝新增一張私人卡片。
 */
async function dropInto(e: DragEvent, f: Folder): Promise<void> {
  const listId = f && f !== NO_FOLDER ? f : undefined;
  const where = listId ? `「${listName(listId)}」` : '私人卡片';
  try {
    const p = readCardDrag(e.dataTransfer);
    if (p?.kind === 'private') { if (f !== '') await moveTo(p.ids, f); return; }
    if (p?.kind === 'site') {
      const r = await siteArtistsToPrivate(p.artists, listId);
      await reload();
      toast(`已存到${where}：${r.names.join('、')}${r.merged ? `（${r.merged} 張併入原本的卡）` : ''}`);
      return;
    }
    const r = await urlsToPrivate(droppedUrls(e.dataTransfer), listId);
    await reload();
    toast(!r ? '拖進來的不是可用的網址' : r.merged ? `連結已補進「${r.card.name}」` : `已新增私人卡片「${r.card.name}」，點卡片可以改名`);
  } catch (err) {
    toast(`沒存成功：${(err as Error).message}`);
  }
}

function setupPageDrop(): void {
  const main = document.querySelector('main') ?? document.body;
  // 放在卡片格的空白處：存進正在看的收藏夾（私人卡片在這裡放下不做事）
  main.addEventListener('dragover', e => {
    const kind = dragKind(e.dataTransfer);
    if (kind === 'site' || kind === 'url') { e.preventDefault(); main.classList.add('mg-dropping'); }
  });
  main.addEventListener('dragleave', e => { if (!main.contains(e.relatedTarget as Node)) main.classList.remove('mg-dropping'); });
  main.addEventListener('drop', e => {
    main.classList.remove('mg-dropping');
    const kind = dragKind(e.dataTransfer);
    if (kind !== 'site' && kind !== 'url') return;
    e.preventDefault();
    void dropInto(e, folder);
  });
  // 垃圾桶：拖私人卡片（這頁或側邊欄來的）時出現在底部，放上去就刪除，提示上可以復原
  const trash = el('div', 'mg-trash', '🗑 拖到這裡刪除');
  trash.hidden = true;
  document.body.appendChild(trash);
  let depth = 0;
  const hideTrash = (): void => { depth = 0; trash.hidden = true; trash.classList.remove('drop'); document.body.classList.remove('mg-dragging'); };
  document.addEventListener('dragenter', e => {
    if (dragKind(e.dataTransfer) !== 'private') return;
    depth++;
    trash.hidden = false;
    document.body.classList.add('mg-dragging');
  });
  document.addEventListener('dragleave', e => {
    if (dragKind(e.dataTransfer) !== 'private') return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) setTimeout(() => { if (depth === 0) hideTrash(); }, 80);
  });
  document.addEventListener('dragend', hideTrash);
  trash.addEventListener('dragover', e => { e.preventDefault(); trash.classList.add('drop'); });
  trash.addEventListener('dragleave', () => trash.classList.remove('drop'));
  trash.addEventListener('drop', e => {
    e.preventDefault();
    e.stopPropagation();
    hideTrash();
    const p = readCardDrag(e.dataTransfer);
    if (p?.kind !== 'private') return;
    void deletePrivateCards(p.ids).then(async removed => {
      if (!removed.length) return;
      for (const c of removed) selected.delete(c.id);
      await reload();
      toast(`已刪除 ${removed.length === 1 ? `「${removed[0].name}」` : `${removed.length} 張卡片`}`, {
        label: '復原',
        run: () => void restorePrivateCards(removed).then(async () => { await reload(); toast('已復原'); }),
      });
    });
  });
  document.addEventListener('drop', () => hideTrash());

  // 網址放在其他地方時不要讓整頁跳走
  document.addEventListener('dragover', e => { if (dragKind(e.dataTransfer)) e.preventDefault(); });
  document.addEventListener('drop', e => { if (dragKind(e.dataTransfer)) e.preventDefault(); });
}

async function init(): Promise<void> {
  await initTheme();
  // 失聯狀態：在本機比對網站公開清單（不送資料），載入後重畫
  void loadSiteStatus(__API_BASE__).then(paint).catch(() => { /* 讀不到就都顯示成沒有偵測 */ });
  setupPageDrop();
  injectFilterCss();
  const q = $('q') as HTMLInputElement;
  let timer: number | undefined;
  q.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(paint, 150); });
  const filterBtn = $('filterBtn');
  filterBtn.addEventListener('click', () => toggleFilterPopover(filterBtn, q, { lists: lists.map(l => l.name), onApply: paint }));
  $('viewCards').addEventListener('click', () => setView('cards'));
  $('viewList').addEventListener('click', () => setView('list'));
  $('exportBtn').addEventListener('click', exportBackup);
  $('importBtn').addEventListener('click', importBackup);
  // 側邊欄（或另一個整理頁）改了資料：重讀。編輯視窗開著時不打斷，關掉後再更新
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(PRIVATE_CARDS_KEY in changes || PRIVATE_LISTS_KEY in changes)) return;
    const dlg = $('editor') as HTMLDialogElement;
    if (dlg.open) dlg.addEventListener('close', () => void reload(), { once: true });
    else void reload();
  });
  const saved = (await chrome.storage.local.get(VIEW_KEY))[VIEW_KEY];
  view = saved === 'list' ? 'list' : 'cards';
  $('viewCards').setAttribute('aria-pressed', String(view === 'cards'));
  $('viewList').setAttribute('aria-pressed', String(view === 'list'));
  await reload();
}

void init();
