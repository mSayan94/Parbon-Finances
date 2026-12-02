import { CONFIG } from './config';
import { data } from './data';

export type PushState = 'unavailable' | 'needs-install' | 'ready' | 'on' | 'denied';
const platform = (): 'android' | 'ios' | null => {
  const ua = navigator.userAgent;
  return /android/i.test(ua) ? 'android' : /iphone|ipad|ipod/i.test(ua) ? 'ios' : null;
};
const key = (b64: string) => { const p = '='.repeat((4 - (b64.length % 4)) % 4); return Uint8Array.from(atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)); };
const b64u = (b: ArrayBuffer | null) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');

/** Phones only (decision of the treasurer): Android or iOS, installed to the home screen. No email, no desktop. */
export async function pushState(installed: boolean): Promise<PushState> {
  if (!platform() || !('serviceWorker' in navigator) || !('PushManager' in window) || !CONFIG.VAPID_PUBLIC_KEY) return 'unavailable';
  if (!installed) return 'needs-install';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ? 'on' : 'ready';
}

export async function enablePush(label?: string): Promise<void> {
  const p = platform(); if (!p) throw new Error('Push notifications work on phones only');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications were not allowed');
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(CONFIG.VAPID_PUBLIC_KEY) });
  await data.registerPush({ platform: p, endpoint: sub.endpoint, p256dh: b64u(sub.getKey('p256dh')), auth: b64u(sub.getKey('auth')), label });
}
