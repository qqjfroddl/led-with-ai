// 「구글 캘린더 가져오기」 — 로그인한 본인이 붙여넣은 구글 비공개 iCal 주소로 그날 일정을 읽어 돌려준다 (2026-11-30)
// GET /api/gcal-events?date=YYYY-MM-DD   Authorization: Bearer <사용자 토큰>
// GET /api/gcal-events?from=YYYY-MM-DD&to=YYYY-MM-DD → days: {날짜: 일정[]} (주간계획 화면 주간·월간 보기, 최대 42일)
// 주소는 비밀값: DB에서 서비스 키로만 읽고, 응답에 주소를 싣지 않는다. 구글 주소 형식만 허용(다른 곳으로 요청 보내기 방지).
// 같은 주소는 5분 동안 다시 받지 않는다(사람이 많아져도 구글로 요청이 몰리지 않게).
import { eventsInRange, FEED_URL_RE } from './_lib/ical-events.js';

const json = (res, code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(body)); };
const CACHE_MS = 5 * 60 * 1000;
const MAX_BYTES = 5 * 1024 * 1024;
const cache = new Map(); // url → { at, text }

export async function fetchFeed(url, { now = Date.now(), fetchImpl = fetch } = {}) {
  if (!FEED_URL_RE.test(url)) throw Object.assign(new Error('bad_url'), { code: 'bad_url' });
  const hit = cache.get(url);
  if (hit && now - hit.at < CACHE_MS) return hit.text;
  const r = await fetchImpl(url, { signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (r.status === 404 || r.status === 401 || r.status === 403) throw Object.assign(new Error('gone'), { code: 'gone' });
  if (!r.ok) throw Object.assign(new Error(`http_${r.status}`), { code: 'fetch_failed' });
  const text = await r.text();
  if (text.length > MAX_BYTES) throw Object.assign(new Error('too_big'), { code: 'too_big' });
  if (!text.includes('BEGIN:VCALENDAR')) throw Object.assign(new Error('not_ical'), { code: 'not_ical' });
  cache.set(url, { at: now, text });
  if (cache.size > 500) cache.delete(cache.keys().next().value); // 오래된 것부터 비움
  return text;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 42;
/** ?date= 하루 또는 ?from=&to= 기간(최대 42일). 틀리면 null */
export function parseRange(q) {
  const date = String(q.get('date') || '');
  if (date) return ISO.test(date) ? { date, from: date, to: date } : null;
  const from = String(q.get('from') || ''); const to = String(q.get('to') || '');
  if (!ISO.test(from) || !ISO.test(to) || from > to) return null;
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 + 1;
  if (!(span >= 1 && span <= MAX_DAYS)) return null;
  return { date: null, from, to };
}

const byTime = (a, b) => (a.allDay === b.allDay ? (a.start || '').localeCompare(b.start || '') : a.allDay ? -1 : 1);
/** 캘린더 여러 개의 날짜별 일정을 합친다 */
export function mergeDays(list, from, to) {
  const out = {};
  for (let d = from; d <= to; d = new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)) {
    out[d] = list.flatMap((m) => m[d] || []).sort(byTime);
  }
  return out;
}

const ERR_KO = {
  gone: '주소가 바뀌었거나 사라졌습니다. 구글 캘린더에서 비공개 주소를 다시 복사해 넣어 주세요.',
  bad_url: '구글 캘린더 비공개 주소 형식이 아닙니다.',
  too_big: '캘린더가 너무 커서 읽지 못했습니다.',
  not_ical: '캘린더 주소가 아닌 것 같습니다.',
  fetch_failed: '지금 구글 캘린더를 읽지 못했습니다. 잠시 뒤 다시 눌러 주세요.',
};

export default async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return json(res, 405, { ok: false }); }
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const anon = process.env.VITE_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const q = new URL(req.url, 'http://x').searchParams;
  const range = parseRange(q);
  if (!range) return json(res, 400, { ok: false, error: 'date' });
  const { date, from, to } = range;
  if (!url || !anon || !service || !token) return json(res, 401, { ok: false, error: 'unauthorized' });
  const who = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, authorization: `Bearer ${token}` } });
  if (!who.ok) return json(res, 401, { ok: false, error: 'unauthorized' });
  const { id } = await who.json();
  const H = { apikey: service, authorization: `Bearer ${service}`, 'content-type': 'application/json' };
  const get = async (path) => { const r = await fetch(`${url}/rest/v1/${path}`, { headers: H }); if (!r.ok) throw new Error(`${path.split('?')[0]} ${r.status}`); return r.json(); };
  try {
    const [profiles, feeds] = await Promise.all([
      get(`profiles?id=eq.${id}&select=status,expires_at,timezone`),
      get(`calendar_feeds?user_id=eq.${id}&select=id,label,url&order=created_at.asc`),
    ]);
    const p = profiles[0];
    if (!p || p.status !== 'approved') return json(res, 403, { ok: false, error: 'not_approved' });
    const tz = p.timezone || 'Asia/Seoul';
    const reply = (feedsOut, days) => (date
      ? json(res, 200, { ok: true, date, feeds: feedsOut, events: days[date] || [] })
      : json(res, 200, { ok: true, from, to, feeds: feedsOut, days }));
    if (!feeds.length) return reply([], {});
    const results = await Promise.all(feeds.map(async (f) => {
      try {
        const byDay = eventsInRange(await fetchFeed(f.url), from, to, tz);
        for (const d of Object.keys(byDay)) byDay[d] = byDay[d].map((e) => ({ ...e, feed: f.label }));
        fetch(`${url}/rest/v1/calendar_feeds?id=eq.${f.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ last_ok_at: new Date().toISOString(), last_error: null }) }).catch(() => {});
        return { feed: { id: f.id, label: f.label, ok: true }, byDay };
      } catch (e) {
        const msg = ERR_KO[e.code] || ERR_KO.fetch_failed;
        console.warn('[gcal-events]', f.id, e.code || e.message);
        fetch(`${url}/rest/v1/calendar_feeds?id=eq.${f.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ last_error: msg }) }).catch(() => {});
        return { feed: { id: f.id, label: f.label, ok: false, error: msg }, byDay: {} };
      }
    }));
    const days = mergeDays(results.map((r) => r.byDay), from, to);
    return reply(results.map((r) => r.feed), days);
  } catch (e) {
    console.error('[gcal-events]', e);
    return json(res, 502, { ok: false, error: 'server' });
  }
}
