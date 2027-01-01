// 폰 알림 발송(인생관리 2.0 3단계) — Supabase pg_cron이 1분마다 부른다(Vercel 무료 플랜 크론은 하루 1번이라).
// 1) 지금 보낼 알림 고르기(api/_lib/push-rules.js) 2) push_log에 먼저 적어 중복을 막고 3) 그 사용자의 기기마다 웹 푸시
// 환경변수: PUSH_TICK_SECRET(호출 인증), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, SUPABASE_URL|VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import webpush from 'web-push';
import { timingSafeEqual } from 'node:crypto';
import { planReminders, planTodoReminders, clockIn, isDueNow } from './_lib/push-rules.js';
import { carryRoutines } from '../src/utils/routineCarry.js';

const json = (res, code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(body)); };

function safeEqual(a, b) {
  const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

function config(env = process.env) {
  const c = {
    secret: env.PUSH_TICK_SECRET,
    url: (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/$/, ''),
    key: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY,
    vapidPublic: env.VAPID_PUBLIC_KEY,
    vapidPrivate: env.VAPID_PRIVATE_KEY,
    vapidSubject: env.VAPID_SUBJECT || 'https://led-with-ai.vercel.app', // 푸시 서비스에 알리는 연락처(앱 주소)
  };
  c.missing = ['secret', 'url', 'key', 'vapidPublic', 'vapidPrivate'].filter((k) => !c[k]);
  return c;
}

/** Supabase REST(서비스 키 — RLS 우회, 서버에서만) */
function rest(c) {
  const headers = { apikey: c.key, authorization: `Bearer ${c.key}`, 'content-type': 'application/json' };
  return {
    async get(path) {
      const r = await fetch(`${c.url}/rest/v1/${path}`, { headers });
      if (!r.ok) throw new Error(`GET ${path.split('?')[0]} ${r.status}: ${await r.text()}`);
      return r.json();
    },
    /** 고유 키가 겹치면 무시하고, 새로 들어간 줄만 돌려준다 */
    async insertNew(table, rows, onConflict) {
      if (!rows.length) return [];
      const r = await fetch(`${c.url}/rest/v1/${table}?on_conflict=${onConflict}`, {
        method: 'POST', headers: { ...headers, prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify(rows),
      });
      if (!r.ok) throw new Error(`POST ${table} ${r.status}: ${await r.text()}`);
      return r.json();
    },
    async patch(path, body) {
      const r = await fetch(`${c.url}/rest/v1/${path}`, { method: 'PATCH', headers, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(`PATCH ${path.split('?')[0]} ${r.status}`);
    },
    /** 지우면서 지운 줄을 돌려받는다 — 동시에 두 번 불려도 한쪽만 가져간다 */
    async take(path) {
      const r = await fetch(`${c.url}/rest/v1/${path}`, { method: 'DELETE', headers: { ...headers, prefer: 'return=representation' } });
      if (!r.ok) throw new Error(`DELETE ${path.split('?')[0]} ${r.status}`);
      return r.json();
    },
    async del(path) {
      const r = await fetch(`${c.url}/rest/v1/${path}`, { method: 'DELETE', headers });
      if (!r.ok) throw new Error(`DELETE ${path.split('?')[0]} ${r.status}`);
    },
  };
}

/** 새 달 루틴 이어가기(앱을 아직 안 연 사람) — 앱의 src/services/routineCarry.js와 같은 일을 서버 키로 */
function carryStore(db, userId) {
  const mine = (month) => `monthly_plans?user_id=eq.${userId}&month_start=eq.${month}&source=eq.manual`;
  const plan = async (month) => (await db.get(`${mine(month)}&select=daily_routines`))[0] || null;
  return {
    plan,
    pastPlans: (month) => db.get(`monthly_plans?user_id=eq.${userId}&source=eq.manual&month_start=lt.${month}&daily_routines=not.is.null&select=month_start,daily_routines&order=month_start.desc&limit=60`),
    activeIds: async (month) => (await db.get(`routines?user_id=eq.${userId}&schedule->>type=eq.monthly&schedule->>month=eq.${month}&deleted_at=is.null&select=id`)).map((r) => r.id),
    insertRows: async (rows) => (await db.insertNew('routines', rows, 'id')).map((r) => r.id),
    async savePlan(month, before, daily) {
      if (!before) return (await db.insertNew('monthly_plans', [{ user_id: userId, month_start: month, source: 'manual', status: 'draft', daily_routines: daily }], 'user_id,month_start,source')).length > 0;
      const old = before.daily_routines == null ? 'is.null' : `eq.${encodeURIComponent(JSON.stringify(before.daily_routines))}`;
      await db.patch(`${mine(month)}&daily_routines=${old}`, { daily_routines: daily });
      return (await plan(month))?.daily_routines?.carried_from === daily.carried_from;
    },
    retire: (ids) => db.patch(`routines?id=in.${inList(ids)}`, { is_active: false, deleted_at: new Date().toISOString() }),
  };
}

const inList = (ids) => `(${[...new Set(ids)].map((x) => `"${x}"`).join(',')})`;

/** 집중 타이머 끝 — 늦게 깨어나도 10분 넘게 지난 알림은 보내지 않는다(이미 의미 없음) */
const TIMER_STALE_MS = 10 * 60 * 1000;

export async function tick({ now = new Date(), c = config(), db = rest(c), send = webpush.sendNotification.bind(webpush), onlyUser = null, test = false } = {}) {
  // 대상 후보: 알림 켠 루틴 설정 + 하루 고정 알림을 둔 사람 + 끝난 집중 타이머
  // 할일 알림은 오늘(서울 기준 앞뒤 하루까지 — 다른 시간대 사용자도 잡히게) 알림을 건 미완료 할일만
  const near = [-1, 0, 1].map((k) => clockIn(new Date(now.getTime() + k * 86400000), 'Asia/Seoul').date);
  const [settings, prefs, alarms, timedTodos] = test ? [[], [], [], []] : await Promise.all([
    db.get('routine_settings?remind=eq.true&select=user_id,slot,title,time_of_day'),
    db.get('notification_prefs?select=user_id,morning_time,evening_time&or=(morning_time.not.is.null,evening_time.not.is.null)'),
    db.take(`focus_alarms?due_at=lte.${encodeURIComponent(now.toISOString())}&select=user_id,due_at,title,minutes`).catch((e) => {
      console.warn('[push-tick] 타이머 알림 읽기 실패', e.message); return []; // 테이블이 아직 없어도 다른 알림은 보낸다
    }),
    db.get(`todos?remind_before=not.is.null&due_time=not.is.null&is_done=eq.false&deleted_at=is.null&carried_over_at=is.null&skipped_at=is.null&date=in.(${near.join(',')})&select=id,user_id,title,date,due_time,remind_before,is_done`).catch((e) => {
      console.warn('[push-tick] 할일 알림 읽기 실패', e.message); return []; // 칸이 아직 없어도 다른 알림은 보낸다
    }),
  ]);
  const freshAlarms = alarms.filter((a) => now - new Date(a.due_at) <= TIMER_STALE_MS);
  const users = [...new Set([...settings.map((s) => s.user_id), ...prefs.map((p) => p.user_id), ...freshAlarms.map((a) => a.user_id), ...timedTodos.map((t) => t.user_id)])];
  if (onlyUser) users.splice(0, users.length, onlyUser);
  if (!users.length) return { picked: 0, sent: 0 };

  const [profiles, subs] = await Promise.all([
    db.get(`profiles?id=in.${inList(users)}&select=id,timezone,status,expires_at`),
    db.get(`push_subscriptions?user_id=in.${inList(users)}&select=id,user_id,endpoint,p256dh,auth,fail_count`),
  ]);
  const tz = new Map(profiles.map((p) => [p.id, p.timezone || 'Asia/Seoul']));
  const active = new Set(profiles.filter((p) => p.status === 'approved' && (!p.expires_at || p.expires_at >= clockIn(now, tz.get(p.id)).date)).map((p) => p.id));
  const withDevice = new Set(subs.map((s) => s.user_id));
  const targets = users.filter((u) => active.has(u) && withDevice.has(u));
  if (!targets.length) return { picked: 0, sent: 0 };

  let plan;
  if (test) {
    const day = clockIn(now, tz.get(onlyUser)).date;
    // 시험은 1분에 한 번(같은 분 ref → push_log 고유 키에 걸림)
    const hhmm = String(clockIn(now, tz.get(onlyUser)).minutes);
    plan = [{ user_id: onlyUser, kind: 'test', ref: `test-${hhmm}`, day, title: '알림이 잘 옵니다', body: '인생관리 알림 시험입니다. 이제 루틴 시각에 알려 드릴게요.', url: '/#/today' }];
  } else {
    // 루틴이 오늘 해야 하는 날인지·이미 했는지·성찰을 썼는지 판정에 필요한 것만 불러온다
    const days = [...new Set(targets.map((u) => clockIn(now, tz.get(u)).date))];
    const [routines, logs, refl] = await Promise.all([
      db.get(`routines?user_id=in.${inList(targets)}&is_active=eq.true&deleted_at=is.null&select=id,user_id,title,schedule,created_at,deleted_at,is_active`),
      db.get(`routine_logs?user_id=in.${inList(targets)}&date=in.(${days.join(',')})&checked=eq.true&select=user_id,routine_id,date`),
      db.get(`daily_reflections?user_id=in.${inList(targets)}&date=in.(${days.join(',')})&select=user_id,date`),
    ]);
    const tSet = new Set(targets);
    // 지금 울릴 루틴이 있는데 새 달 루틴이 비어 있으면 먼저 이어 준다 — 앱을 안 열어도 1일 아침부터 알림이 온다
    const dueUsers = [...new Set(settings.filter((s) => tSet.has(s.user_id) && isDueNow(clockIn(now, tz.get(s.user_id)).minutes, s.time_of_day)).map((s) => s.user_id))];
    await Promise.all(dueUsers.map(async (u) => {
      const monthStart = `${clockIn(now, tz.get(u)).date.slice(0, 7)}-01`;
      if (routines.some((r) => r.user_id === u && r.schedule?.type === 'monthly' && r.schedule.month === monthStart)) return;
      try { routines.push(...(await carryRoutines(carryStore(db, u), { userId: u, monthStart })).rows); }
      catch (e) { console.warn('[push-tick] 새 달 루틴 이어가기 실패', e.message); } // 다른 알림은 보낸다
    }));
    plan = [...freshAlarms.filter((a) => tSet.has(a.user_id)).map((a) => ({
      user_id: a.user_id, kind: 'timer', ref: a.due_at, day: clockIn(now, tz.get(a.user_id)).date, once: true,
      title: a.title ? `⏰ 「${a.title}」 ${a.minutes ? `${a.minutes}분 ` : ''}끝` : `⏰ 집중 ${a.minutes ? `${a.minutes}분 ` : ''}끝`,
      body: a.title ? '다 끝났으면 체크해 주세요.' : '잠깐 쉬고 다음 일로 넘어가세요.', url: '/#/today',
    })), ...planTodoReminders({ now, todos: timedTodos.filter((t) => tSet.has(t.user_id)), tzOf: (u) => tz.get(u) }), ...planReminders({
      now,
      settings: settings.filter((s) => tSet.has(s.user_id)),
      prefs: prefs.filter((p) => tSet.has(p.user_id)),
      tzOf: (u) => tz.get(u),
      routinesOf: (u) => routines.filter((r) => r.user_id === u),
      isChecked: (u, rid, d) => logs.some((l) => l.user_id === u && l.routine_id === rid && l.date === d),
      hasReflection: (u, d) => refl.some((r) => r.user_id === u && r.date === d),
    })];
  }
  if (!plan.length) return { picked: 0, sent: 0 };

  // 먼저 기록 — 이미 보낸(동시에 다른 호출이 보낸) 알림은 여기서 걸러진다.
  // 타이머 알림(once)은 focus_alarms에서 지우며 가져왔으므로 이미 한 번뿐 — push_log에 적지 않는다
  const logged = plan.filter((p) => !p.once);
  const fresh = await db.insertNew('push_log', logged.map(({ user_id, kind, ref, day }) => ({ user_id, kind, ref, day })), 'user_id,kind,ref,day');
  const freshKey = new Set(fresh.map((r) => `${r.user_id}|${r.kind}|${r.ref}|${r.day}`));
  const toSend = plan.filter((p) => p.once || freshKey.has(`${p.user_id}|${p.kind}|${p.ref}|${p.day}`));

  webpush.setVapidDetails(c.vapidSubject, c.vapidPublic, c.vapidPrivate);
  let sent = 0;
  for (const p of toSend) {
    const payload = JSON.stringify({ title: p.title, body: p.body, url: p.url, tag: `${p.kind}:${p.ref}` });
    for (const s of subs.filter((x) => x.user_id === p.user_id)) {
      try {
        await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 600, urgency: 'high' });
        sent++;
        db.patch(`push_subscriptions?id=eq.${s.id}`, { last_success_at: new Date().toISOString(), fail_count: 0 }).catch(() => {});
      } catch (e) {
        // 404·410 = 기기에서 구독이 사라짐 → 지운다. 그 밖의 실패는 5번까지 참는다
        if (e.statusCode === 404 || e.statusCode === 410 || s.fail_count >= 4) db.del(`push_subscriptions?id=eq.${s.id}`).catch(() => {});
        else db.patch(`push_subscriptions?id=eq.${s.id}`, { fail_count: s.fail_count + 1 }).catch(() => {});
        console.warn('[push-tick] 보내기 실패', e.statusCode || e.message);
      }
    }
  }
  return { picked: toSend.length, sent };
}

export default async function handler(req, res) {
  const c = config();
  if (c.missing.length) { console.error('[push-tick] 설정 없음:', c.missing.join(', ')); return json(res, 500, { ok: false, error: 'configuration_missing' }); }
  const auth = req.headers.authorization || '';
  if (!safeEqual(auth, `Bearer ${c.secret}`)) return json(res, 401, { ok: false, error: 'unauthorized' });
  try {
    const result = await tick({ c });
    return json(res, 200, { ok: true, ...result });
  } catch (e) {
    console.error('[push-tick] 실패', e);
    return json(res, 502, { ok: false, error: 'tick_failed' });
  }
}
