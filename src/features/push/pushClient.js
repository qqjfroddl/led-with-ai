// 폰 알림 켜기·끄기(웹 푸시 구독) — 기기마다 따로. 서버 발송은 api/push-tick.js
import { supabase } from '../../config/supabase.js';
import { isNotMigrated } from '../../services/lifeBlocksRepo.js';

export const VAPID_PUBLIC_KEY = import.meta.env?.VITE_VAPID_PUBLIC_KEY || '';

/** 이 기기에서 알림이 가능한가 — 이유까지 */
export function pushSupport(nav = globalThis.navigator, win = globalThis.window) {
  const ua = nav?.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && nav?.maxTouchPoints > 1);
  const standalone = !!(win?.matchMedia?.('(display-mode: standalone)').matches || nav?.standalone);
  if (!win || !('serviceWorker' in nav) ) return { ok: false, reason: 'unsupported', ios, standalone };
  if (ios && !standalone) return { ok: false, reason: 'ios-needs-home', ios, standalone };
  if (!('PushManager' in win) || !('Notification' in win)) return { ok: false, reason: 'unsupported', ios, standalone };
  if (!VAPID_PUBLIC_KEY) return { ok: false, reason: 'not-configured', ios, standalone };
  return { ok: true, reason: Notification.permission === 'denied' ? 'denied' : 'ok', ios, standalone };
}

function urlBase64ToUint8Array(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration('/')) || navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

export async function currentSubscription() {
  try { return await (await registration()).pushManager.getSubscription(); } catch { return null; }
}

/** 알림 켜기: 권한 → 구독 → DB 저장 */
export async function enablePush(userId) {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, reason: perm === 'denied' ? 'denied' : 'dismissed' };
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) });
  const j = sub.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert({
    user_id: userId, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent.slice(0, 300),
  }, { onConflict: 'endpoint' });
  if (error) return { ok: false, reason: isNotMigrated(error) ? 'not-migrated' : 'save-failed', error };
  return { ok: true };
}

/** 이 기기 알림 끄기 */
export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return { ok: true };
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe().catch(() => {});
  return { ok: true };
}

/** 시험 알림(본인 기기, 1분에 한 번) */
export async function sendTestPush() {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  const r = await fetch('/api/push-test', { method: 'POST', headers: { authorization: `Bearer ${token || ''}` } });
  return r.ok ? r.json() : { ok: false, status: r.status };
}

/** 하루 고정 알림 시각(아침 계획·밤 성찰) */
export async function loadDailyPrefs(userId) {
  const { data, error } = await supabase.from('notification_prefs').select('morning_time, evening_time').eq('user_id', userId).maybeSingle();
  if (error) return { notMigrated: isNotMigrated(error), morning_time: null, evening_time: null };
  return { notMigrated: false, morning_time: data?.morning_time || null, evening_time: data?.evening_time || null };
}

export async function saveDailyPrefs(userId, { morning_time, evening_time }) {
  const { error } = await supabase.from('notification_prefs').upsert({ user_id: userId, morning_time: morning_time || null, evening_time: evening_time || null }, { onConflict: 'user_id' });
  if (error) throw error;
}
