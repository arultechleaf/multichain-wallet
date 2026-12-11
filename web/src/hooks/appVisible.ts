/** True while the browser tab is on screen. */
export const isVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/** Calls `fn` each time the user comes back to the tab, or the internet connection returns. */
export function onVisible(fn: () => void) {
  const check = () => { if (isVisible()) fn(); };
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
  return () => {
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('online', check);
  };
}
