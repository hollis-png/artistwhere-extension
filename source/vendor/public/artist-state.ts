// 一位繪師的整體狀態：所有帳號都在 = ok；有的失效有的還在 = partial（可能已轉生）；全部失效 = lost
export type ArtistState = 'ok' | 'partial' | 'lost';

export const STATE_LABELS: Record<ArtistState, string> = {
  ok: '正常',
  partial: '部分失效',
  lost: '全失效',
};

export function artistState(accounts: ReadonlyArray<{ status: string }>): ArtistState {
  if (accounts.length === 0) return 'ok';
  const dead = accounts.filter(a => a.status === 'dead').length;
  if (dead === 0) return 'ok';
  return dead === accounts.length ? 'lost' : 'partial';
}

export function countStates(list: ReadonlyArray<{ accounts: ReadonlyArray<{ status: string }> }>): Record<ArtistState, number> {
  const counts: Record<ArtistState, number> = { ok: 0, partial: 0, lost: 0 };
  for (const a of list) counts[artistState(a.accounts)]++;
  return counts;
}
