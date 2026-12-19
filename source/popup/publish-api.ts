// 「公開到網站」的連網：查重複、送出、復原。帶登入 cookie（credentials: include），跟側邊欄其他網站操作一樣。
import { readSubmit, type PublishCandidate, type SubmitBody, type SubmitResult } from '../shared/publish';
import { normalizeUrlKey } from '../vendor/public/search';

export interface Me { id: string; username: string }

export async function whoAmI(apiBase: string): Promise<Me | null> {
  const r = await fetch(`${apiBase}/auth/me`, { credentials: 'include' });
  if (!r.ok) throw new Error(`連不上網站（HTTP ${r.status}）`);
  const j = (await r.json()) as Me | null;
  return j && typeof j.id === 'string' ? j : null;
}

/** 查網站上有沒有相同連結或同名的繪師（只查詢，不寫入） */
export async function lookupCard(apiBase: string, name: string, urls: readonly string[]): Promise<{ ok: true; candidates: PublishCandidate[] } | { ok: false; status: number; message: string }> {
  const [url, ...links] = urls;
  const r = await fetch(`${apiBase}/api/artists/lookup`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, name, links: links.slice(0, 50) }),
  });
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    return { ok: false, status: r.status, message: j.error ?? `查詢失敗（HTTP ${r.status}）` };
  }
  const list = (await r.json()) as unknown;
  return { ok: true, candidates: Array.isArray(list) ? (list as PublishCandidate[]).map(c => ({ ...c, accounts: c.accounts ?? [], sharedLinks: c.sharedLinks ?? [] })) : [] };
}

export async function submitCard(apiBase: string, body: SubmitBody): Promise<SubmitResult> {
  let r: Response;
  try {
    r = await fetch(`${apiBase}/api/artists`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch { return { state: 'error', message: '連不上網站' }; }
  const json = await r.json().catch(() => null);
  return readSubmit(r.status, json, [body.url, ...body.extraLinks], normalizeUrlKey);
}

/** 復原一次新增（建卡或補連結）。網站給這類動作 60 分鐘 */
export async function undoOne(apiBase: string, undoId: number): Promise<{ ok: boolean; message: string; status: number }> {
  try {
    const r = await fetch(`${apiBase}/api/undo/${undoId}`, { method: 'POST', credentials: 'include' });
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    return { ok: r.ok, status: r.status, message: r.ok ? '已撤回' : (j.error ?? `撤回失敗（HTTP ${r.status}）`) };
  } catch { return { ok: false, status: 0, message: '連不上網站' }; }
}
