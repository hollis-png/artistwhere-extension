// 內容腳本可能被注入同一個分頁好幾次（manifest 自動載入一次、彈窗找不到回應時再注入一次）。
// 每次注入前先移除上一次留下的監聽器，才不會一個請求收到好幾份回應。
type Listener = (message: { type?: string }, sender: unknown, sendResponse: (r: unknown) => void) => boolean | void;

export function registerSingleListener(key: string, listener: Listener): void {
  const holder = window as unknown as Record<string, Listener | undefined>;
  const previous = holder[key];
  if (previous) chrome.runtime.onMessage.removeListener(previous as Parameters<typeof chrome.runtime.onMessage.removeListener>[0]);
  holder[key] = listener;
  chrome.runtime.onMessage.addListener(listener as Parameters<typeof chrome.runtime.onMessage.addListener>[0]);
}
