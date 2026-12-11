import { AppState } from 'react-native';

/** True while the app is on screen. */
export const isVisible = () => AppState.currentState !== 'background';

/** Calls `fn` each time the user comes back to the app. */
export function onVisible(fn: () => void) {
  const sub = AppState.addEventListener('change', (state) => { if (state === 'active') fn(); });
  return () => sub.remove();
}
