// 주간계획(구글 캘린더 주간·월간 보기) — 순수 로직(DOM·네트워크 없음, 테스트 대상). 2026-12-01 소장님 결정
// 주간계획은 구글 캘린더에서 세우고, 앱은 한 주·한 달을 보여 준다. 하루 7영역은 강의 「하루를 7 영역으로 관리」 그대로.

/** 하루 7영역 — 시작·끝(시) */
export const BANDS = Object.freeze([
  { id: 'morning', label: '아침', from: 6, to: 9 },
  { id: 'p1', label: '1교시', from: 9, to: 12 },
  { id: 'lunch', label: '점심', from: 12, to: 13 },
  { id: 'p2', label: '2교시', from: 13, to: 16 },
  { id: 'p3', label: '3교시', from: 16, to: 18 },
  { id: 'evening', label: '저녁', from: 18, to: 21 },
  { id: 'night', label: '밤', from: 21, to: 24 },
]);
/** 주간 보기 시간 축 */
export const DAY_START = 6;
export const DAY_END = 24;

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
const toUtc = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const toIso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => toIso(toUtc(iso) + n * 86400000);
export const weekdayOf = (iso) => new Date(toUtc(iso)).getUTCDay(); // 0=일
export const weekdayLabel = (iso) => WEEKDAY[weekdayOf(iso)];

/** 그 날이 든 주의 월요일 (앱의 주간 리뷰와 같은 월~일) */
export function mondayOf(iso) {
  const dow = weekdayOf(iso);
  return addDays(iso, dow === 0 ? -6 : 1 - dow);
}

/** 월요일부터 7일 */
export function weekDays(iso) {
  const mon = mondayOf(iso);
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
}

/** 그 달 달력 칸(월요일 시작, 꽉 찬 주만 — 4~6주) */
export function monthGrid(iso) {
  const first = `${iso.slice(0, 7)}-01`;
  const [y, m] = first.split('-').map(Number);
  const last = toIso(Date.UTC(y, m, 0));
  const start = mondayOf(first);
  const end = addDays(mondayOf(last), 6);
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** 'HH:MM' → 분 */
export const minutesOf = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

/** 그 시각이 든 7영역(6시 전은 null) */
export function bandOf(hhmm) {
  const h = minutesOf(hhmm) / 60;
  return BANDS.find((b) => h >= b.from && h < b.to) || null;
}

/**
 * 하루의 시각 일정을 겹치지 않게 줄(lane)로 나눈다 — 겹치는 묶음마다 폭을 나눠 쓴다
 * @param {Array<{start, end}>} events 시각 일정(종일 제외)
 * @returns {Array<{ev, top, height, lane, lanes, early}>} top·height는 DAY_START 기준 분
 */
export function layoutDay(events) {
  const lo = DAY_START * 60; const hi = DAY_END * 60;
  const items = events
    .map((ev) => {
      const s = minutesOf(ev.start);
      const e = Math.max(minutesOf(ev.end || ev.start), s);
      const top = Math.min(Math.max(s, lo), hi - 20) - lo;
      const bottom = Math.max(Math.min(Math.max(e, s + 20), hi), top + lo + 20) - lo; // 최소 20분 높이
      return { ev, top, height: bottom - top, early: s < lo };
    })
    .sort((a, b) => a.top - b.top || b.height - a.height);
  // 겹치는 묶음(cluster)마다 줄 배정
  const out = [];
  let cluster = []; let clusterEnd = -1;
  const flush = () => {
    const laneEnds = [];
    for (const it of cluster) {
      let lane = laneEnds.findIndex((end) => end <= it.top);
      if (lane < 0) { lane = laneEnds.length; laneEnds.push(0); }
      laneEnds[lane] = it.top + it.height;
      it.lane = lane;
    }
    for (const it of cluster) out.push({ ...it, lanes: laneEnds.length });
    cluster = []; clusterEnd = -1;
  };
  for (const it of items) {
    if (cluster.length && it.top >= clusterEnd) flush();
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.top + it.height);
  }
  if (cluster.length) flush();
  return out;
}

/** 'M월 D일' */
export const mdLabel = (iso) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;

/** 주간 제목: '12월 1주차 (12/1~12/7)' — 그 주 목요일이 든 달 기준 */
export function weekTitle(iso) {
  const days = weekDays(iso);
  const thu = days[3];
  const firstThu = (() => { let d = `${thu.slice(0, 7)}-01`; while (weekdayOf(d) !== 4) d = addDays(d, 1); return d; })();
  const n = Math.round((toUtc(thu) - toUtc(firstThu)) / (7 * 86400000)) + 1;
  const short = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  return `${Number(thu.slice(5, 7))}월 ${n}주차 (${short(days[0])}~${short(days[6])})`;
}
