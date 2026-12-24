import type { SupabaseConfig } from '../types';

export function getVapidPublicKey(): string | null {
  const key = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim();
  return key && key.length > 20 ? key : null;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function syncPushAuthToSw(
  config: SupabaseConfig | null,
  deviceToken: string
): Promise<void> {
  if (!config || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({
      type: 'SET_PUSH_AUTH',
      payload: {
        supabaseUrl: config.url,
        anonKey: config.anonKey,
        deviceToken,
      },
    });
  } catch {
    // Ignore when SW is unavailable
  }
}

export async function clearPushAuthInSw(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({ type: 'CLEAR_PUSH_AUTH' });
  } catch {
    // Ignore
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeToWebPush(): Promise<PushSubscription> {
  if (!isPushSupported()) {
    throw new Error('Push notifications are not supported in this browser.');
  }

  const vapidKey = getVapidPublicKey();
  if (!vapidKey) {
    throw new Error(
      'VAPID public key is not configured yet (see README → Push Notifications).'
    );
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Benachrichtigungen wurden blockiert. Bitte in den Einstellungen erlauben.');
  }

  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing;

  const keyBytes = urlBase64ToUint8Array(vapidKey);
  return await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes.buffer as ArrayBuffer,
  });
}

export async function unsubscribeFromWebPush(): Promise<void> {
  const existing = await getExistingPushSubscription();
  if (existing) {
    await existing.unsubscribe();
  }
}
