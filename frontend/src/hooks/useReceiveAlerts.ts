import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { getChain } from '../constants/chains';
import { chainService } from '../services/chain.service';
import { transactionsService } from '../services/transactions.service';
import { useAppStore, useChainAddress } from '../store';
import { usePrefs } from '../store/prefs';
import { formatAmount } from '../utils/format';

const CHECK_MS = 60_000;
const MAX_SEEN = 50;

type NotificationsModule = typeof import('expo-notifications');

/**
 * expo-notifications needs native code (ExpoApplication + notifications) that only exists after the app is rebuilt.
 * Load it lazily and only when that native code is present, so an older installed app never crashes.
 */
let mod: NotificationsModule | null | undefined;
function getNotifications(): NotificationsModule | null {
  if (mod !== undefined) return mod;
  try {
    const native = requireOptionalNativeModule('ExpoApplication') && requireOptionalNativeModule('ExpoNotificationPresenter');
    mod = native ? (require('expo-notifications') as NotificationsModule) : null;
    // Show the alert even when the app is open on screen.
    mod?.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
  } catch {
    mod = null;
  }
  return mod;
}

/** True when this installed app build can show notifications. */
export const notificationsSupported = () => getNotifications() !== null;

/** Ask once for permission and set up the Android channel. Returns true if alerts may be shown. */
export async function enableReceiveAlerts() {
  const Notifications = getNotifications();
  if (!Notifications) return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('received', {
      name: 'Received payments',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Hashes already seen for a chain + address (stored on the device, so restarts don't re-alert). */
const seenKey = (chainId: string, address: string) => `pc.seen.${chainId}.${address.slice(-10)}`.replace(/[^a-zA-Z0-9._-]/g, '_');

async function readSeen(key: string): Promise<string[] | null> {
  try {
    const raw = await SecureStore.getItemAsync(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function incomingTxs(chainId: string, address: string) {
  try {
    return await transactionsService.history(chainId, address);
  } catch {
    return (await chainService.history(chainId, address)) ?? [];
  }
}

/**
 * While the app is running, checks the selected wallet every minute and shows a phone notification
 * for each new incoming transfer. The first check only remembers existing transfers (no alerts for old ones).
 */
export function useReceiveAlerts() {
  const { chainId } = useAppStore();
  const address = useChainAddress();
  const { receiveAlerts, loaded } = usePrefs();
  const busy = useRef(false);

  useEffect(() => {
    if (!loaded || !receiveAlerts || !address || !notificationsSupported()) return;
    let stopped = false;
    const chain = getChain(chainId);
    const key = seenKey(chainId, address);

    const check = async () => {
      if (busy.current || stopped || AppState.currentState === 'background') return;
      busy.current = true;
      try {
        const txs = await incomingTxs(chainId, address);
        const seen = await readSeen(key);
        const fresh = seen ? txs.filter((t) => t.direction === 'in' && !seen.includes(t.hash)) : [];

        const Notifications = getNotifications();
        if (Notifications && !stopped && fresh.length && (await enableReceiveAlerts())) {
          for (const t of fresh.slice(0, 3)) {
            await Notifications.scheduleNotificationAsync({
              content: {
                title: `Received ${formatAmount(t.amount, 6)} ${chain.symbol}`,
                body: `On ${chain.name}${chain.testnet ? ' (testnet)' : ''}. Tap to view your activity.`,
                data: { url: '/(tabs)/activity' },
              },
              trigger: Platform.OS === 'android' ? { channelId: 'received' } : null,
            });
          }
        }

        const all = [...new Set([...txs.map((t) => t.hash), ...(seen ?? [])])].slice(0, MAX_SEEN);
        await SecureStore.setItemAsync(key, JSON.stringify(all));
      } catch {
        // offline or chain API down: try again next time
      } finally {
        busy.current = false;
      }
    };

    check();
    const t = setInterval(check, CHECK_MS);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') check(); });
    return () => { stopped = true; clearInterval(t); sub.remove(); };
  }, [chainId, address, receiveAlerts, loaded]);

  // Tapping the notification opens the Activity tab.
  useEffect(() => {
    const Notifications = getNotifications();
    if (!Notifications) return;
    const sub = Notifications.addNotificationResponseReceivedListener(() => {
      import('expo-router').then(({ router }) => router.push('/(tabs)/activity'));
    });
    return () => sub.remove();
  }, []);
}
