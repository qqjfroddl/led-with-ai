// 루틴 요일 구분(주중·주말) 판정 — 「주말 루틴 따로 쓰기」
// schedule.day_type: 'weekday'(월~금) | 'weekend'(토·일) | 없음(매일)
// today.js / weeklyStats / monthlyStats / yearlyStats 가 함께 쓴다.
// 서버(api/_lib/led-rules.js)와 엣지 함수에도 같은 규칙이 복사돼 있다 — 바꾸면 같이 바꾼다.

/** 'YYYY-MM-DD'가 토·일인가 (기기 시간대와 무관하게 날짜 문자열 그대로 판정) */
export function isWeekendDateStr(dateStr) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 || dow === 6;
}

/** 루틴의 요일 구분이 그 날짜에 맞는가 */
export function matchesDayType(schedule, dateStr) {
  const t = schedule?.day_type;
  if (t !== 'weekday' && t !== 'weekend') return true;
  const weekend = isWeekendDateStr(dateStr);
  return t === 'weekend' ? weekend : !weekend;
}
