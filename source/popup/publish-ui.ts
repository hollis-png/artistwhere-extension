// 「公開到網站」的畫面：說明 → 查重複 → 逐張決定（新建／補充到哪張／略過）→ 逐張送出 → 結果與撤回。
// 側邊欄（單張）和整理頁（單張或批次）共用；畫在呼叫端給的容器裡。
// 這是私人資料唯一會送到網站的地方，所以每一步都要使用者按確認，查重複之前什麼都不送。
import { MAX_BATCH, planFor, submitBody, newLinksFor, type PlanRow, type PublishCandidate, type SubmitResult } from '../shared/publish';
import type { PrivateCard } from '../shared/private-cards';
import { normalizeUrlKey } from '../vendor/public/search';
import { loadPrivate, storePrivate } from './private-store';
import { whoAmI, lookupCard, submitCard, undoOne } from './publish-api';

const LOOKUP_GAP_MS = 300;

type RowState =
  | { s: 'wait' }
  | { s: 'sending' }
  | { s: 'ok'; artistId: string; undoId?: number; held: number }
  | { s: 'choose'; message: string }
  | { s: 'error'; message: string }
  | { s: 'undone' };

interface Row { card: PrivateCard; plan: PlanRow; state: RowState; open: boolean }

export interface PublishOptions {
  apiBase: string;
  cardIds: string[];
  /** 關閉畫面（取消或完成） */
  onClose: () => void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const btn = (text: string, cls: string, onClick: () => void, disabled = false): HTMLButtonElement => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.disabled = disabled;
  b.addEventListener('click', onClick);
  return b;
};
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

export function openPublish(host: HTMLElement, opts: PublishOptions): void {
  injectCss();
  const { apiBase } = opts;
  let rows: Row[] = [];
  let stage: 'intro' | 'check' | 'plan' | 'send' | 'done' = 'intro';
  let keepPrivate = true;
  let closed = false;
  let stopRequested = false;
  let progress = '';
  let notice = '';
  let confirmUndo = false;
  /** 公開前的私人卡片，撤回時還原（包含「公開後刪除」刪掉的） */
  const before = new Map<string, PrivateCard>();

  const close = (): void => { closed = true; opts.onClose(); };

  function render(): void {
    if (closed) return;
    host.textContent = '';
    const box = el('div', 'pb');
    host.appendChild(box);
    const n = rows.length;
    box.appendChild(el('h2', 'pb-title', n === 1 ? `公開到網站：${rows[0].card.name}` : `公開到網站（${n} 位）`));
    box.appendChild(steps());
    if (notice) box.appendChild(el('p', 'pb-notice', notice));
    if (stage === 'intro') paintIntro(box);
    else if (stage === 'check') box.appendChild(el('p', 'pb-progress', progress));
    else if (stage === 'plan') paintPlan(box);
    else paintSend(box);
  }

  /** 上方的四個步驟，目前這步亮起 */
  function steps(): HTMLElement {
    const at = stage === 'intro' ? 0 : stage === 'check' ? 1 : stage === 'plan' ? 2 : 3;
    const bar = el('ol', 'pb-steps');
    ['說明', '檢查重複', '確認每一位', '送出'].forEach((t, i) => {
      const li = el('li', i === at ? 'now' : i < at ? 'past' : '', `${i + 1} ${t}`);
      if (i === at) li.setAttribute('aria-current', 'step');
      bar.appendChild(li);
    });
    return bar;
  }

  /** 選項卡：一顆大按鈕，標題＋一行說明，選中時亮起（不用勾選框） */
  function option(icon: string, title: string, desc: string, on: boolean, onClick: () => void, disabled = false): HTMLButtonElement {
    const b = el('button', 'pb-opt');
    b.type = 'button';
    b.disabled = disabled;
    b.setAttribute('aria-pressed', String(on));
    const t = el('span', 'pb-opt-title', `${icon} ${title}`);
    b.append(t, el('span', 'pb-opt-desc', desc));
    b.addEventListener('click', onClick);
    return b;
  }

  function paintIntro(box: HTMLElement): void {
    const links = rows.reduce((s, r) => s + r.card.links.length, 0);
    const noAvatar = rows.filter(r => !r.card.avatarSrc).length;

    const what = el('div', 'pb-panel');
    what.appendChild(el('div', 'pb-label', '這次要公開'));
    const names = rows.slice(0, 6).map(r => r.card.name).join('、') + (rows.length > 6 ? ` 等 ${rows.length} 位` : '');
    what.appendChild(el('div', 'pb-big', names));
    what.appendChild(el('div', 'pb-meta', `共 ${links} 條連結${noAvatar ? `・${noAvatar} 位沒有頭像（之後可以在網站上傳）` : ''}`));
    box.appendChild(what);

    const ul = el('ul', 'pb-points');
    for (const [icon, t] of [
      ['👀', '公開後所有人都看得到名稱和連結，其他人也能補充或回報'],
      ['🔍', '下一步只「查詢」網站上有沒有同一位，不會送出任何東西'],
      ['↩️', '送出後 60 分鐘內可以一鍵撤回'],
    ] as const) {
      const li = el('li');
      li.append(el('span', 'pb-ico', icon), el('span', '', t));
      ul.appendChild(li);
    }
    box.appendChild(ul);

    box.appendChild(el('div', 'pb-label', '公開成功後，你電腦裡的私人卡片要：'));
    const opts = el('div', 'pb-opts');
    opts.append(
      option('📌', '留著', '繼續放在這台電腦，標上「🌐 已公開」，之後可以再同步新連結', keepPrivate, () => { keepPrivate = true; render(); }),
      option('🗑', '刪掉', '只留網站上的卡，私人卡片從這台電腦移除（撤回時會放回來）', !keepPrivate, () => { keepPrivate = false; render(); }),
    );
    box.appendChild(opts);

    const foot = el('div', 'pb-foot');
    foot.append(btn('先不要公開', '', close), btn('下一步：檢查有沒有重複 →', 'primary', () => void runCheck()));
    box.appendChild(foot);
    box.appendChild(el('div', 'pb-foot-note', '「先不要公開」會直接關掉，什麼都不送'));
  }

  async function runCheck(): Promise<void> {
    stage = 'check';
    notice = '';
    for (let i = 0; i < rows.length; i++) {
      if (closed) return;
      progress = `查詢網站上有沒有這位…（${i + 1}／${rows.length}）`;
      render();
      const r = rows[i];
      const res = await lookupCard(apiBase, r.card.name, r.card.links.map(l => l.url)).catch(() => ({ ok: false as const, status: 0, message: '連不上網站' }));
      if (!res.ok) {
        if (res.status === 401) { stage = 'intro'; notice = '登入已過期，請到網站重新登入後再試'; render(); return; }
        if (res.status === 429) { notice = `網站限制：${res.message}。已查完的先列出來，其餘略過，稍後可以再公開一次`; rows = rows.slice(0, i); break; }
        rows[i] = { ...r, plan: { cardId: r.card.id, candidates: [], decision: { kind: 'skip' }, allowNew: false, reason: `查不到：${res.message}` } };
      } else rows[i] = { ...r, plan: planFor(r.card, res.candidates, normalizeUrlKey) };
      if (i < rows.length - 1) await sleep(LOOKUP_GAP_MS);
    }
    stage = 'plan';
    render();
  }

  function candName(row: Row, id: string): string {
    return row.plan.candidates.find(c => c.id === id)?.name ?? '那張卡';
  }

  function paintPlan(box: HTMLElement): void {
    const count = (k: string): number => rows.filter(r => r.plan.decision.kind === k && (r.state.s === 'wait' || r.state.s === 'choose' || r.state.s === 'error')).length;
    box.appendChild(el('p', 'pb-sum', `每一位要怎麼處理？已經幫你預選好了，可以改。　新建 ${count('new')}・補充 ${count('merge')}・不公開 ${count('skip')}`));
    const list = el('div', 'pb-rows');
    for (const r of rows) {
      if (r.state.s === 'ok' || r.state.s === 'undone') continue;
      list.appendChild(planRow(r));
    }
    box.appendChild(list);
    const go = count('new') + count('merge');
    const foot = el('div', 'pb-foot');
    foot.append(btn('先不要公開', '', close), btn(go ? `送出 ${go} 位到網站` : '沒有要送出的', 'primary', () => void runSend(), go === 0));
    box.appendChild(foot);
    box.appendChild(el('div', 'pb-foot-note', '按「送出」才會寫進網站'));
  }

  function planRow(r: Row): HTMLElement {
    const item = el('div', 'pb-row');
    const head = el('div', 'pb-row-head');
    head.append(el('strong', '', r.card.name), el('span', 'pb-meta', `${r.card.links.length} 條連結`));
    const more = btn(r.open ? '收起' : '看連結', 'pb-link', () => { r.open = !r.open; render(); });
    head.appendChild(more);
    item.appendChild(head);
    item.appendChild(el('div', 'pb-reason', r.state.s === 'choose' || r.state.s === 'error' ? r.state.message : r.plan.reason));
    const opts = el('div', 'pb-opts');
    const set = (decision: PlanRow['decision']): void => { r.plan = { ...r.plan, decision }; render(); };
    const d = r.plan.decision;
    if (r.plan.allowNew) {
      opts.appendChild(option('✨', '新建一張', r.plan.candidates.length ? '確定跟網站上同名的是不同人，另建一張新卡' : '在網站上建立這位的卡片', d.kind === 'new', () => set({ kind: 'new' })));
    }
    for (const c of r.plan.candidates) {
      const fresh = newLinksFor(r.card, c, normalizeUrlKey).length;
      const has = [...new Set(c.accounts.map(a => a.platformName))].slice(0, 4).join('、');
      opts.appendChild(option('➕', `補充到網站上的「${c.name}」`,
        `${c.sharedLinks.length ? `有 ${c.sharedLinks.length} 條相同連結，` : '名字相同，'}會加上 ${fresh} 條新連結${has ? `（那張有：${has}）` : ''}`,
        d.kind === 'merge' && d.into === c.id, () => set({ kind: 'merge', into: c.id })));
    }
    opts.appendChild(option('⏭', '這位先不公開', '跳過，私人卡片不變', d.kind === 'skip', () => set({ kind: 'skip' })));
    item.appendChild(opts);
    if (!r.plan.allowNew && r.plan.candidates.some(c => c.sharedLinks.length)) {
      item.appendChild(el('div', 'pb-hint', '有相同連結時不能另建新卡（避免同一個帳號掛在兩張卡上），只能補充或略過'));
    }
    if (r.open) {
      const target = d.kind === 'merge' ? r.plan.candidates.find(c => c.id === d.into) : undefined;
      const have = new Set((target?.accounts ?? []).map(a => normalizeUrlKey(a.url)));
      const ul = el('ul', 'pb-links');
      for (const l of r.card.links) {
        const li = el('li', '', l.url.replace(/^https?:\/\/(www\.)?/, ''));
        if (have.has(normalizeUrlKey(l.url))) li.appendChild(el('span', 'pb-tag', '網站已有'));
        ul.appendChild(li);
      }
      item.appendChild(ul);
    }
    return item;
  }

  async function runSend(): Promise<void> {
    stage = 'send';
    stopRequested = false;
    notice = '';
    for (const r of rows) {
      if (closed) return;
      if (stopRequested) break;
      if (r.state.s === 'ok' || r.state.s === 'undone') continue;
      const body = submitBody(r.card, r.plan);
      if (!body) { r.state = { s: 'wait' }; continue; }
      r.state = { s: 'sending' };
      render();
      const res: SubmitResult = await submitCard(apiBase, body);
      if (res.state === 'ok') {
        r.state = { s: 'ok', artistId: res.artistId, undoId: res.undoId, held: res.held };
        await markPublished(r.card, res.artistId);
      } else if (res.state === 'choose') {
        r.state = { s: 'choose', message: res.message };
        r.plan = { ...planFor(r.card, res.candidates as PublishCandidate[], normalizeUrlKey) };
      } else if (res.state === 'rate_limited') {
        r.state = { s: 'wait' };
        notice = `網站限制：${res.message}。已送出的保留，稍後按「繼續」接著送`;
        break;
      } else if (res.state === 'login') {
        r.state = { s: 'error', message: res.message };
        notice = res.message;
        break;
      } else r.state = { s: 'error', message: res.message };
      render();
    }
    stage = 'done';
    render();
  }

  async function markPublished(card: PrivateCard, artistId: string): Promise<void> {
    const cards = await loadPrivate();
    const now = cards.find(c => c.id === card.id);
    if (!now) return;
    before.set(card.id, now);
    const next = keepPrivate
      ? cards.map(c => (c.id === card.id ? { ...c, publishedId: artistId, publishedAt: Date.now() } : c))
      : cards.filter(c => c.id !== card.id);
    await storePrivate(next);
  }

  function paintSend(box: HTMLElement): void {
    const ok = rows.filter(r => r.state.s === 'ok');
    const held = ok.reduce((s, r) => s + (r.state.s === 'ok' ? r.state.held : 0), 0);
    const bad = rows.filter(r => r.state.s === 'error' || r.state.s === 'choose');
    const waiting = rows.filter(r => r.state.s === 'wait' && submitBody(r.card, r.plan));
    const undone = rows.filter(r => r.state.s === 'undone').length;
    const sum = stage === 'send'
      ? `送出中…（完成 ${ok.length}／${rows.filter(r => r.plan.decision.kind !== 'skip').length}）`
      : `完成 ${ok.length} 張${held ? `（其中 ${held} 條連結要等審核才會公開）` : ''}${bad.length ? `・${bad.length} 張沒成功` : ''}${waiting.length ? `・${waiting.length} 張還沒送` : ''}${undone ? `・已撤回 ${undone} 張` : ''}`;
    box.appendChild(el('p', 'pb-sum', sum));
    const list = el('div', 'pb-rows');
    for (const r of rows) {
      if (r.plan.decision.kind === 'skip' && r.state.s === 'wait') continue;
      const item = el('div', 'pb-row pb-st-' + r.state.s);
      const head = el('div', 'pb-row-head');
      head.appendChild(el('strong', '', r.card.name));
      const st = r.state;
      const label = st.s === 'ok' ? (r.plan.decision.kind === 'merge' ? `✓ 已補充到「${candName(r, r.plan.decision.into)}」` : '✓ 已建立')
        : st.s === 'sending' ? '送出中…' : st.s === 'wait' ? '等待中' : st.s === 'undone' ? '已撤回' : '✕ 沒成功';
      head.appendChild(el('span', 'pb-meta', label));
      if (st.s === 'ok') {
        const a = el('a', 'pb-link', '在網站上看 ↗');
        a.href = `${apiBase}/a/${encodeURIComponent(st.artistId)}`;
        a.target = '_blank';
        a.rel = 'noopener';
        head.appendChild(a);
      }
      item.appendChild(head);
      if (st.s === 'ok' && st.held) item.appendChild(el('div', 'pb-reason', `${st.held} 條連結（收款類或不認得的網站）要等審核才會公開`));
      if (st.s === 'error' || st.s === 'choose') item.appendChild(el('div', 'pb-reason', st.message));
      list.appendChild(item);
    }
    box.appendChild(list);
    const foot = el('div', 'pb-foot');
    if (stage === 'send') {
      foot.appendChild(btn(stopRequested ? '送完這張就停' : '停止', '', () => { stopRequested = true; render(); }, stopRequested));
    } else {
      if (bad.length || waiting.length) {
        foot.appendChild(btn(waiting.length && !bad.length ? '繼續送出' : '重新安排沒成功的', '', () => {
          if (waiting.length && !bad.length) void runSend();
          else { stage = 'plan'; notice = ''; render(); }
        }));
      }
      const undoable = rows.filter(r => r.state.s === 'ok' && r.state.undoId !== undefined);
      if (undoable.length) {
        foot.appendChild(btn(confirmUndo ? `再按一次撤回 ${undoable.length} 張` : '撤回這次公開的全部', 'danger', () => {
          if (!confirmUndo) { confirmUndo = true; render(); return; }
          confirmUndo = false;
          void undoAll(undoable);
        }));
      }
      foot.appendChild(btn('完成', 'primary', close));
    }
    box.appendChild(foot);
  }

  async function undoAll(list: Row[]): Promise<void> {
    stage = 'send';
    const failed: string[] = [];
    for (const r of list) {
      if (r.state.s !== 'ok' || r.state.undoId === undefined) continue;
      progress = `撤回中：${r.card.name}`;
      render();
      const res = await undoOne(apiBase, r.state.undoId);
      if (res.ok) {
        r.state = { s: 'undone' };
        await restoreBefore(r.card.id);
      } else {
        failed.push(`${r.card.name}：${res.message}`);
        if (res.status === 429) break;
      }
    }
    stage = 'done';
    notice = failed.length ? `有 ${failed.length} 張撤不回：${failed.join('；')}` : '已撤回這次公開的內容，私人卡片恢復原狀';
    render();
  }

  async function restoreBefore(cardId: string): Promise<void> {
    const old = before.get(cardId);
    if (!old) return;
    const cards = await loadPrivate();
    await storePrivate(cards.some(c => c.id === cardId) ? cards.map(c => (c.id === cardId ? old : c)) : [...cards, old]);
  }

  // ── 開始：讀卡片、檢查數量和登入 ──
  void (async () => {
    progress = '準備中…';
    stage = 'check';
    render();
    const all = await loadPrivate();
    const cards = opts.cardIds.map(id => all.find(c => c.id === id)).filter((c): c is PrivateCard => !!c && c.links.length > 0);
    rows = cards.map(card => ({ card, plan: { cardId: card.id, candidates: [], decision: { kind: 'skip' }, allowNew: true, reason: '' }, state: { s: 'wait' }, open: false }));
    stage = 'intro';
    if (!cards.length) { notice = '選的卡片不存在或沒有連結'; render(); return; }
    if (cards.length > MAX_BATCH) {
      notice = `一次最多公開 ${MAX_BATCH} 張，你選了 ${cards.length} 張，請分批`;
      rows = [];
      host.textContent = '';
      const box = el('div', 'pb');
      box.append(el('p', 'pb-notice', notice), Object.assign(el('div', 'pb-foot'), {}));
      box.lastElementChild?.appendChild(btn('知道了', 'primary', close));
      host.appendChild(box);
      return;
    }
    try {
      const me = await whoAmI(apiBase);
      if (!me) {
        host.textContent = '';
        const box = el('div', 'pb');
        box.appendChild(el('p', 'pb-notice', '要先登入「繪師去哪了」網站才能公開。登入後再按一次「公開到網站」。'));
        const a = el('a', 'pb-link', '打開網站登入 ↗');
        a.href = `${apiBase}/`;
        a.target = '_blank';
        a.rel = 'noopener';
        const foot = el('div', 'pb-foot');
        foot.append(a, btn('關閉', 'primary', close));
        box.appendChild(foot);
        host.appendChild(box);
        return;
      }
    } catch (err) {
      notice = (err as Error).message;
    }
    render();
  })();
}

let cssDone = false;
function injectCss(): void {
  if (cssDone) return;
  cssDone = true;
  const s = document.createElement('style');
  s.textContent = `
.pb { --pb-accent: #8b5cf6; display: flex; flex-direction: column; gap: 0.8rem; font-size: 0.92rem; line-height: 1.5; }
.pb-title { margin: 0; font-size: 1.15rem; }
.pb-steps { display: flex; gap: 0.3rem; margin: 0; padding: 0; list-style: none; }
.pb-steps li { flex: 1; padding: 0.3rem 0.2rem; border-radius: 8px; text-align: center; font-size: 0.75rem; white-space: nowrap;
  background: color-mix(in srgb, currentColor 7%, transparent); opacity: 0.6; }
.pb-steps li.past { opacity: 0.85; }
.pb-steps li.now { background: var(--pb-accent); color: #fff; opacity: 1; font-weight: 700; }
.pb-notice { margin: 0; padding: 0.6rem 0.8rem; border-radius: 10px; background: color-mix(in srgb, #f59e0b 18%, transparent); }
.pb-panel { padding: 0.75rem 0.9rem; border-radius: 12px; background: color-mix(in srgb, var(--pb-accent) 10%, transparent); }
.pb-big { font-size: 1.05rem; font-weight: 700; margin: 0.1rem 0; word-break: break-word; }
.pb-points { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.35rem; }
.pb-points li { display: flex; gap: 0.5rem; align-items: flex-start; }
.pb-ico { width: 1.4rem; flex: none; text-align: center; }
.pb-label { font-size: 0.82rem; font-weight: 600; opacity: 0.8; }
.pb-opts { display: flex; flex-direction: column; gap: 0.4rem; }
.pb .pb-opt { display: flex; flex-direction: column; align-items: flex-start; gap: 0.1rem; width: 100%; text-align: left; padding: 0.6rem 0.8rem;
  border-radius: 12px; border: 2px solid color-mix(in srgb, currentColor 18%, transparent); background: transparent; color: inherit; cursor: pointer; }
.pb .pb-opt:hover { border-color: color-mix(in srgb, var(--pb-accent) 60%, transparent); }
.pb .pb-opt[aria-pressed="true"] { border-color: var(--pb-accent); background: color-mix(in srgb, var(--pb-accent) 14%, transparent); color: inherit; }
.pb .pb-opt[aria-pressed="true"] .pb-opt-title::after { content: '  ✓ 已選'; color: var(--pb-accent); font-size: 0.8rem; }
.pb-opt-title { font-weight: 700; }
.pb-opt-desc { font-size: 0.8rem; opacity: 0.75; }
.pb-foot { display: flex; flex-wrap: wrap; gap: 0.5rem; justify-content: flex-end; align-items: center; margin-top: 0.2rem; }
.pb-foot button, .pb-foot a.pb-link { flex: 1 1 auto; padding: 0.7rem 1rem; border-radius: 999px; font: inherit; font-weight: 700; cursor: pointer;
  border: 2px solid color-mix(in srgb, currentColor 25%, transparent); background: transparent; color: inherit; text-align: center; text-decoration: none; margin: 0; }
.pb-foot button.primary { flex-grow: 2; background: var(--pb-accent); border-color: var(--pb-accent); color: #fff; }
.pb-foot button.danger { border-color: #ef4444; color: #ef4444; }
.pb-foot button:disabled { opacity: 0.45; cursor: default; }
.pb-foot-note { text-align: right; font-size: 0.75rem; opacity: 0.6; margin-top: -0.4rem; }
.pb-progress, .pb-sum { margin: 0; font-weight: 600; }
.pb-rows { display: flex; flex-direction: column; gap: 0.6rem; max-height: 60vh; overflow: auto; padding-right: 2px; }
.pb-row { padding: 0.7rem 0.8rem; border-radius: 12px; border: 1px solid color-mix(in srgb, currentColor 18%, transparent); display: flex; flex-direction: column; gap: 0.45rem; }
.pb-row-head { display: flex; gap: 0.5rem; align-items: baseline; flex-wrap: wrap; }
.pb-meta, .pb-reason, .pb-hint { font-size: 0.8rem; opacity: 0.8; }
.pb-hint { opacity: 0.65; }
.pb-link { margin-left: auto; font-size: 0.8rem; background: none; border: none; color: var(--pb-accent); cursor: pointer; padding: 0; text-decoration: underline; }
.pb-links { margin: 0; padding-left: 1.1rem; font-size: 0.8rem; word-break: break-all; }
.pb-tag { margin-left: 0.4rem; font-size: 0.7rem; padding: 0 0.35rem; border-radius: 6px; background: color-mix(in srgb, #10b981 20%, transparent); }
.pb-st-ok { border-color: #10b981; }
.pb-st-error, .pb-st-choose { border-color: #ef4444; }
.pb-st-undone { opacity: 0.6; }
`;
  document.head.appendChild(s);
}
