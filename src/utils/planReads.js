// 이번 달 실천계획 「되새김」 세기 — 순수 로직(테스트 대상)
// 2026-12-02 소장님: 목표·계획은 자주 읽어야 한다 → 9블록마다 따로, 읽은 블록의 ✓를 누를 때마다 1번
//   (바쁘면 9개를 다 보기 어려워 하나씩 본다). 1분 안에 같은 블록을 다시 누른 것은 실수로 보고 세지 않는다.
export const READ_GAP_MS = 60 * 1000;

/** 그 시각의 날짜(사용자 시간대) 'YYYY-MM-DD' */
export function localDate(iso, timeZone = 'Asia/Seoul') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

/** 시각 목록 → { month, today, last } */
export function countReads(readAts = [], today, timeZone = 'Asia/Seoul') {
  const sorted = [...readAts].sort();
  return {
    month: sorted.length,
    today: sorted.filter((t) => localDate(t, timeZone) === today).length,
    last: sorted.at(-1) || null,
  };
}

/**
 * 블록별 되새김
 * @param {Array<{block_id: string|null, read_at: string}>} rows 블록 없는 예전 「전체」 줄은 세지 않는다
 * @returns {Map<string, {month, today, last}>}
 */
export function readsByBlock(rows = [], today, timeZone = 'Asia/Seoul') {
  const by = new Map();
  for (const r of rows) {
    if (!r?.block_id) continue;
    if (!by.has(r.block_id)) by.set(r.block_id, []);
    by.get(r.block_id).push(r.read_at);
  }
  return new Map([...by].map(([id, list]) => [id, countReads(list, today, timeZone)]));
}

/** 위 요약: 오늘 되새긴 블록 수 / 블록 수, 이번 달 합계 */
export function readSummary(byBlock, blockIds = []) {
  let todayBlocks = 0; let month = 0;
  for (const id of blockIds) {
    const c = byBlock.get(id);
    if (!c) continue;
    if (c.today) todayBlocks++;
    month += c.month;
  }
  return { todayBlocks, total: blockIds.length, month };
}

/** 지금 누른 것을 셀까 — 그 블록의 마지막 되새김에서 1분이 지났으면 센다 */
export function canCountRead(lastIso, now = Date.now()) {
  if (!lastIso) return true;
  return now - Date.parse(lastIso) >= READ_GAP_MS;
}

/** 위 요약 한 줄 */
export function summaryLine({ todayBlocks, total, month }, isThisMonth) {
  if (!isThisMonth) return month ? `이 달 되새김 ${month}번` : '이 달은 되새김 기록이 없어요';
  return `오늘 되새긴 블록 ${todayBlocks}/${total} · 이번 달 ${month}번`;
}
