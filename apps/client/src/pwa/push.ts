// Push on this device (docs/design/part-07.md 2.6 and 4.2): the logic a "Turn on notifications on
// this device" button calls. The push carries no content; the service worker shows the text that
// `enablePush` stores in it (sw-push.ts). Loaded only by a dynamic import: never part of the shell.
//
// The API client and the app events come from the caller as `deps` (the shell holds them), like
// `org-deps.ts`: a lazy chunk that imported `api.ts` itself forces the client and TanStack Query out
// of the main chunk into chunks of their own and grows the shell (docs/DECISIONS.md, T07AS12).
import type { api, emitAppEvent } from '../api';

/** What push needs from the shell: the API client (`push.*`) and the app events. */
export interface PushDeps {
  api: Pick<typeof api, 'push'>;
  emitAppEvent: typeof emitAppEvent;
}

/** What `enablePush` ended with. */
export type EnablePushResult = 'on' | 'denied' | 'refresh' | 'failed' | 'unsupported';
/** What a button shows for this device. */
export type PushState = 'unsupported' | 'denied' | 'on' | 'off';

/** Characters of the user agent kept with a subscription (`PUSH_USER_AGENT_MAX` of the contract). */
const USER_AGENT_MAX = 300;

/** True when this browser can receive pushes: a service worker, `PushManager` and `Notification`. */
export function pushSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    typeof window !== 'undefined' &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/** A VAPID public key (base64url, RFC 4648 section 5) as the bytes `subscribe` takes. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function subscribeBrowser(
  registration: ServiceWorkerRegistration,
  publicKey: string,
): Promise<PushSubscription> {
  const options = { userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) };
  try {
    return await registration.pushManager.subscribe(options);
  } catch (error) {
    // A subscription made with another key is refused: it is dropped and made again, once.
    const existing = await registration.pushManager.getSubscription();
    if (!existing) throw error;
    await existing.unsubscribe();
    return registration.pushManager.subscribe(options);
  }
}

/**
 * Turns push on for this device. Call it inside a click handler: the permission prompt is asked
 * first, before anything is awaited, because the browser shows it only in the click's user
 * activation. `text` is the neutral text the worker shows, in the user's language (catalog).
 */
export async function enablePush(
  publicKey: string,
  text: { title: string; body: string },
  { api, emitAppEvent }: PushDeps,
): Promise<EnablePushResult> {
  if (!pushSupported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  try {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
    // An older worker has no `push` listener: the page is reloaded onto the new one first.
    if (registration.waiting || registration.installing) {
      emitAppEvent('refresh-required');
      return 'refresh';
    }
    registration.active?.postMessage({ type: 'PUSH_TEXT', title: text.title, body: text.body });
    const subscription = await subscribeBrowser(registration, publicKey);
    try {
      await api.push.subscribe({
        endpoint: subscription.endpoint,
        userAgent: navigator.userAgent.slice(0, USER_AGENT_MAX),
      });
    } catch {
      // The server did not keep it: the browser must not stay subscribed for nothing.
      await subscription.unsubscribe().catch(() => false);
      return 'failed';
    }
    return 'on';
  } catch {
    return 'failed';
  }
}

/** The push subscription of this device, if a worker is registered and has one. */
async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/**
 * Turns push off for this device (also on sign-out, so the next person on the device does not
 * receive this user's pushes). Both sides are tried; their errors are swallowed.
 */
export async function disablePush({ api }: Pick<PushDeps, 'api'>): Promise<void> {
  if (!pushSupported()) return;
  const subscription = await currentSubscription().catch(() => null);
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe().catch(() => false);
  await api.push.unsubscribe({ endpoint }).catch(() => undefined);
}

/** The state of push on this device, for the button. */
export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  const subscription = await currentSubscription().catch(() => null);
  return subscription ? 'on' : 'off';
}
