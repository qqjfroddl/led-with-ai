// 「시험 알림 보내기」 — 로그인한 본인 기기에만 1건(1분에 한 번). 알림 설정 화면에서 부른다.
import { tick } from './push-tick.js';

const json = (res, code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(body)); };

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return json(res, 405, { ok: false }); }
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const anon = process.env.VITE_SUPABASE_ANON_KEY;
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!url || !anon || !token) return json(res, 401, { ok: false, error: 'unauthorized' });
  // 사용자 토큰을 Supabase Auth로 확인 — 본인 id만 꺼낸다
  const who = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, authorization: `Bearer ${token}` } });
  if (!who.ok) return json(res, 401, { ok: false, error: 'unauthorized' });
  const { id } = await who.json();
  try {
    const r = await tick({ onlyUser: id, test: true });
    return json(res, 200, { ok: true, ...r, throttled: r.picked === 0 });
  } catch (e) {
    console.error('[push-test]', e);
    return json(res, 502, { ok: false, error: 'send_failed' });
  }
}
