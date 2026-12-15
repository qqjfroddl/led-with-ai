// 인생관리 앱 폰 알림 발송 워커 — 버셀 /api/push-tick을 옮긴 것 (2026-12-16)
// 왜: 수파베이스 pg_cron이 1분마다 부르는 이 함수 하나가 버셀 CPU의 91%를 써서 무료 요금제를 넘겼다.
// 알림 판단·기록 로직은 api/push-tick.js의 tick()을 그대로 쓴다(두 곳에 같은 코드를 두지 않는다).
// 호출: POST /  (Authorization: Bearer <PUSH_TICK_SECRET>) — 수파베이스 Vault 'led_push_tick_url'이 이 주소를 가리킨다
// 비밀값(wrangler secret): PUSH_TICK_SECRET, SUPABASE_SECRET_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY / 공개값(vars): SUPABASE_URL, VAPID_SUBJECT
import webpush from 'web-push';
import { tick } from '../../../api/push-tick.js';

function config(env) {
  const c = {
    secret: env.PUSH_TICK_SECRET,
    url: (env.SUPABASE_URL || '').replace(/\/$/, ''),
    key: env.SUPABASE_SECRET_KEY,
    vapidPublic: env.VAPID_PUBLIC_KEY,
    vapidPrivate: env.VAPID_PRIVATE_KEY,
    vapidSubject: env.VAPID_SUBJECT || 'https://led-with-ai.vercel.app',
  };
  c.missing = ['secret', 'url', 'key', 'vapidPublic', 'vapidPrivate'].filter((k) => !c[k]);
  return c;
}

// 워커에는 Node의 https 요청이 없으니, 암호화·서명은 web-push로 만들고 보내기만 fetch로 한다
async function send(subscription, payload, options) {
  const d = webpush.generateRequestDetails(subscription, payload, options);
  const r = await fetch(d.endpoint, { method: d.method, headers: d.headers, body: d.body });
  if (!r.ok) {
    const e = new Error(`push ${r.status}`);
    e.statusCode = r.status;
    throw e;
  }
}

async function sameSecret(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map((v) => crypto.subtle.digest('SHA-256', enc.encode(String(v || '')))));
  return crypto.subtle.timingSafeEqual(x, y);
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (req.method === 'GET' && path === '/health') {
      const c = config(env);
      return Response.json({ ok: c.missing.length === 0, missing: c.missing });
    }
    if (req.method !== 'POST') return Response.json({ ok: false, error: 'method_not_allowed' }, { status: 405 });
    const c = config(env);
    if (c.missing.length) {
      console.error('[push-tick] 설정 없음:', c.missing.join(', '));
      return Response.json({ ok: false, error: 'configuration_missing' }, { status: 500 });
    }
    if (!(await sameSecret(req.headers.get('authorization'), `Bearer ${c.secret}`))) {
      return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
    }
    try {
      const result = await tick({ c, send });
      console.log('[push-tick]', JSON.stringify(result));
      return Response.json({ ok: true, ...result });
    } catch (e) {
      console.error('[push-tick] 실패', e);
      return Response.json({ ok: false, error: 'tick_failed' }, { status: 502 });
    }
  },
};
