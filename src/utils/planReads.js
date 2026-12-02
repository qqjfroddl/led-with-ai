// 이번 달 실천계획 「되새김」 세기 — 순수 로직(테스트 대상). 2026-12-02 소장님 결정
// 목표·계획은 자주 읽어야 한다 → 누를 때마다 1번. 1분 안에 다시 누른 것은 실수로 보고 세지 않는다.
export const READ_GAP_MS = 60 * 1000;

/** 그 시각의 날짜(사용자 시간대) 'YYYY-MM-DD' */
export function localDate(iso, timeZone = 'Asia/Seoul') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

/**
 * @param {string[]} readAts 그 달 계획을 되새긴 시각들(ISO)
 * @returns {{ month: number, today: number, last: string|null }}
 */
export function countReads(readAts = [], today, timeZone = 'Asia/Seoul') {
  const sorted = [...readAts].sort();
  return {
    month: sorted.length,
    today: sorted.filter((t) => localDate(t, timeZone) === today).length,
    last: sorted.at(-1) || null,
  };
}

/** 지금 누른 것을 셀까 — 마지막 되새김에서 1분이 지났으면 센다 */
export function canCountRead(lastIso, now = Date.now()) {
  if (!lastIso) return true;
  return now - Date.parse(lastIso) >= READ_GAP_MS;
}

/** 화면 한 줄 */
export function readLine({ month, today }, isThisMonth) {
  if (!month) return isThisMonth ? '아직 되새기지 않았어요' : '이 달은 되새김 기록이 없어요';
  return isThisMonth ? `오늘 ${today}번 · 이번 달 ${month}번` : `이 달 되새김 ${month}번`;
}
