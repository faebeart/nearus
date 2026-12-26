import type { SupabaseConfig } from '../types';

export function getVapidPublicKey(): string | null {
  const raw = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '';
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, '');
  return cleaned.length > 20 ? cleaned : null;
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
  const cleaned = base64String.trim().replace(/^['"]|['"]$/g, '').replace(/\s+/g, '');
  const padding = '='.repeat((4 - (cleaned.length % 4)) % 4);
  const base64 = (cleaned + padding).replace(/-/g, '+').replace(/_/g, '/');
  let rawData: string;
  try {
    rawData = window.atob(base64);
  } catch {
    throw new Error('Der VAPID Public Key ist ungültig (kein gültiges Base64).');
  }
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  if (outputArray.length !== 65 || outputArray[0] !== 0x04) {
    throw new Error(
      `Der VAPID Public Key hat eine unerwartete Länge (${outputArray.length} Bytes statt 65). Bitte Public Key ohne Leerzeichen prüfen.`
    );
  }
  return outputArray;
}

async function ensureServiceWorkerReady(timeoutMs = 10_000): Promise<ServiceWorkerRegistration> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    throw new Error('Service Worker wird von diesem Browser nicht unterstützt.');
  }

  const existing = await navigator.serviceWorker.getRegistration();
  if (!existing) {
    await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  }

  let timeoutId: number | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => {
      reject(
        new Error(
          'Service Worker hat nicht rechtzeitig geantwortet. Bitte App komplett schließen und neu öffnen.'
        )
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([navigator.serviceWorker.ready, timeoutPromise]);
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
}

export async function syncPushAuthToSw(
  config: SupabaseConfig | null,
  deviceToken: string
): Promise<void> {
  if (!config || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  try {
    const reg = await ensureServiceWorkerReady(5_000);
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
    const reg = await ensureServiceWorkerReady(5_000);
    reg.active?.postMessage({ type: 'CLEAR_PUSH_AUTH' });
  } catch {
    // Ignore
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await ensureServiceWorkerReady(5_000);
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeToWebPush(): Promise<PushSubscription> {
  if (!isPushSupported()) {
    throw new Error('Push-Benachrichtigungen werden in diesem Browser nicht unterstützt.');
  }

  const vapidKey = getVapidPublicKey();
  if (!vapidKey) {
    throw new Error(
      'VITE_VAPID_PUBLIC_KEY fehlt im Build. Bitte Secret bei GitHub setzen & Workflow neu ausführen.'
    );
  }

  const keyBytes = urlBase64ToUint8Array(vapidKey);

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error(
      'Benachrichtigungen wurden blockiert. Bitte in den App-/Browser-Einstellungen erlauben.'
    );
  }

  const reg = await ensureServiceWorkerReady(10_000);
  const existing = await reg.pushManager.getSubscription();
  if (existing) {
    return existing;
  }

  try {
    return await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes.buffer as ArrayBuffer,
    });
  } catch (err) {
    // Recover from a stale subscription created with an older VAPID key
    if (err instanceof DOMException && err.name === 'InvalidStateError') {
      const oldSub = await reg.pushManager.getSubscription();
      if (oldSub) await oldSub.unsubscribe();
      return await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes.buffer as ArrayBuffer,
      });
    }
    throw err instanceof Error
      ? new Error(`Push-Abo fehlgeschlagen: ${err.message}`)
      : new Error('Push-Abo konnte nicht erstellt werden.');
  }
}

export async function unsubscribeFromWebPush(): Promise<void> {
  const existing = await getExistingPushSubscription();
  if (existing) {
    await existing.unsubscribe();
  }
}

export async function sendLocalTestNotification(): Promise<void> {
  if (!isPushSupported()) {
    throw new Error('Push-Benachrichtigungen werden nicht unterstützt.');
  }
  if (Notification.permission !== 'granted') {
    throw new Error('Benachrichtigungen sind nicht erlaubt.');
  }
  const reg = await ensureServiceWorkerReady(8_000);
  await reg.showNotification('👋 NearUs Test', {
    body: 'Push funktioniert! Probiere die Quick-Reply-Buttons direkt hier aus.',
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: 'nearus-test',
    actions: [
      { action: 'status:Unterwegs 🚶', title: '🚶 Unterwegs' },
      { action: 'status:Gleich da ⚡', title: '⚡ Gleich da' },
      { action: 'status:Zuhause 🏠', title: '🏠 Zuhause' },
    ],
  } as NotificationOptions);
}
