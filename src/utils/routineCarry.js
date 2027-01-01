// 새 달 루틴 자동 이어가기 (2027-01-01 소장님: 「수정 안 하면 기존에 있던 것 그대로 쭉 이어지도록」)
// 루틴은 달마다 따로 저장된다. 새 달에 정한 루틴이 없으면 가장 최근 달 루틴을 그 달 1일부터 이어 준다.
// DB를 모르는 순수 규칙 + 순서. 앱(src/services/routineCarry.js)과 알림 서버(api/push-tick.js)가 함께 쓴다.
//
// 두 벌이 생기지 않게: 루틴 행의 id를 「사람·달·시간대·요일 구분·제목」으로 정한다. 폰·PC·서버가 동시에 이어도 같은 행이다.
// 중간에 끊겨도 안전하게: 루틴 행을 먼저 넣고 달 기록(monthly_plans)을 나중에 쓴다. 끊기면 다음에 같은 행으로 다시 한다.
const SLOTS = ['morning', 'daytime', 'night'];
const list = (v) => (Array.isArray(v) ? v : []).map((t) => String(t ?? '').trim());

/** 저장 화면(goals.js syncMonthlyRoutines)과 같은 규칙으로 달 기록 → 루틴 줄. 빈 줄·같은 줄은 한 번만 */
export function routineLines(daily) {
  const d = daily || {};
  const split = !!d.weekend_split;
  const out = new Map();
  const add = (titles, category, dayType) => list(titles).forEach((title, order) => {
    const key = [category, dayType || '', title].join('\u0000');
    if (title && !out.has(key)) out.set(key, { key, title, category, dayType, order });
  });
  for (const s of SLOTS) add(d[s], s, split ? 'weekday' : null);
  if (split && !d.weekend_rest) for (const s of SLOTS) add(d.weekend?.[s], s, 'weekend');
  return [...out.values()];
}
export const hasRoutines = (daily) => routineLines(daily).length > 0;

/** 같은 입력이면 늘 같은 uuid */
async function stableId(text) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).slice(0, 16);
  hash[6] = (hash[6] & 0x0f) | 0x80; // 버전 8(직접 정한 값)
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const h = [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}

export function carriedRows(daily, { userId, monthStart }) {
  return Promise.all(routineLines(daily).map(async (l) => ({
    id: await stableId(['routine-carry', userId, monthStart, l.key].join('\u0000')),
    user_id: userId,
    title: l.title,
    schedule: {
      type: 'monthly', month: monthStart, source: 'monthly_goal', category: l.category, order: l.order,
      active_from_date: monthStart, ...(l.dayType ? { day_type: l.dayType } : {}),
    },
    is_active: true,
  })));
}

/**
 * @param store { plan(month), pastPlans(month)=최근 순, activeIds(month), insertRows(rows)=새로 들어간 id들, savePlan(month, before, daily)=내가 썼나, retire(ids) }
 * @returns {Promise<{status:'has'|'none'|'carried', from:string|null, rows:Array}>} from = 이어 온 달(사용자가 고치면 사라진다)
 */
export async function carryRoutines(store, { userId, monthStart }) {
  const before = await store.plan(monthStart);
  if (hasRoutines(before?.daily_routines)) return { status: 'has', from: before.daily_routines.carried_from || null, rows: [] };
  const source = (await store.pastPlans(monthStart)).find((p) => hasRoutines(p.daily_routines));
  if (!source) return { status: 'none', from: null, rows: [] };

  const rows = await carriedRows(source.daily_routines, { userId, monthStart });
  const ids = new Set(rows.map((r) => r.id));
  // 달 기록은 비었는데 다른 루틴이 이미 돌고 있으면 손대지 않는다
  if ((await store.activeIds(monthStart)).some((id) => !ids.has(id))) return { status: 'has', from: null, rows: [] };

  const fresh = await store.insertRows(rows);
  const daily = { ...source.daily_routines, carried_from: source.month_start };
  if (await store.savePlan(monthStart, before, daily)) return { status: 'carried', from: source.month_start, rows };

  // 그 사이 다른 기기가 먼저 적었다 — 그쪽을 따르고, 내가 넣은 것 중 거기 없는 루틴은 거둔다
  const now = (await store.plan(monthStart))?.daily_routines;
  const keep = new Set((await carriedRows(now, { userId, monthStart })).map((r) => r.id));
  const extra = fresh.filter((id) => !keep.has(id));
  if (extra.length) await store.retire(extra);
  return { status: 'has', from: now?.carried_from || null, rows: rows.filter((r) => keep.has(r.id)) };
}
