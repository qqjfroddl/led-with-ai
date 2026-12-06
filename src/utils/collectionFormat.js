// 목록 화면(프로젝트·반복업무) 표시용 글자 만들기 — 2026-12-06 장준식
// 화면에 「2026-11-01 ~ 2027-02-01」 같은 날짜 원문을 그대로 늘어놓지 않고,
// 사람이 읽는 말(「2월 1일까지」)로 바꾼다. 날짜는 모두 'YYYY-MM-DD' 문자열.

function parts(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
  if (!m) return null;
  return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) };
}

/** 올해면 「2월 1일」, 다른 해면 「2027년 2월 1일」. 형식이 이상하면 원문 */
export function formatShortDate(dateStr, today) {
  const p = parts(dateStr);
  if (!p) return dateStr || '';
  const t = parts(today);
  const md = `${p.mo}월 ${p.d}일`;
  return t && t.y === p.y ? md : `${p.y}년 ${md}`;
}

/** 'YYYY-MM-DD'에 달을 더한다 (말일 넘침은 Date 규칙을 따른다) */
export function addMonths(dateStr, months) {
  const p = parts(dateStr);
  if (!p) return dateStr;
  const d = new Date(Date.UTC(p.y, p.mo - 1 + months, p.d));
  return d.toISOString().slice(0, 10);
}

/**
 * 반복업무 기간을 한 마디로.
 * - 완료(종료일이 오늘 이전·오늘): 「11월 30일 종료」
 * - 아직 시작 전: 「12월 10일부터」
 * - 진행중: 「2월 1일까지」 (종료일이 없으면 시작일 + 3개월 — 앱이 할일을 만드는 기간과 같다)
 */
export function recurringPeriodLabel(task, today) {
  if (!task) return '';
  const end = task.end_date || (task.start_date ? addMonths(task.start_date, 3) : '');
  if (task.end_date && today && task.end_date <= today) return `${formatShortDate(task.end_date, today)} 종료`;
  if (task.start_date && today && task.start_date > today) return `${formatShortDate(task.start_date, today)}부터`;
  return end ? `${formatShortDate(end, today)}까지` : '';
}

/**
 * 영역(카테고리)별로 묶는다. order 순서대로, 비어 있는 영역은 뺀다.
 * order에 없는 영역은 맨 뒤에 나온 순서대로 붙인다(옛 데이터·새 영역이 사라지지 않게).
 */
export function groupByCategory(items, order, keyOf = (it) => it.category) {
  const map = new Map();
  for (const it of items || []) {
    const k = keyOf(it) ?? '';
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(it);
  }
  const keys = [...(order || []).filter((k) => map.has(k)), ...[...map.keys()].filter((k) => !(order || []).includes(k))];
  return keys.map((key) => ({ key, items: map.get(key) }));
}
