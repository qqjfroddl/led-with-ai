// 인생관리 알림 전용 서비스 워커(인생관리 2.0 3단계).
// ⚠️ 화면·파일 캐시는 하지 않는다(fetch 처리 없음) — 예전 앱 캐시 문제(index.html 주석)를 되살리지 않기 위해서.
// 버전: 바뀌면 브라우저가 새 서비스 워커를 받는다. c1 = 앱 아이콘 C1로 교체(2026-11-30)
const SW_VERSION = 'c1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: '인생관리', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || '인생관리', {
    body: d.body || '',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    icon: `/icons/icon-192.png?v=${SW_VERSION}`,
    badge: `/icons/badge-96.png?v=${SW_VERSION}`,
    data: { url: d.url || '/#/today' },
    lang: 'ko',
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/#/today', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) { await w.focus(); w.navigate?.(url); return; }
    }
    await self.clients.openWindow(url);
  })());
});
