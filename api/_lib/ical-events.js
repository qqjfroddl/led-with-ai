// 구글 캘린더 비공개 iCal → 「그날 일정」 (인생관리 2.0, 2026-11-30) — 순수 로직(네트워크 없음, 테스트 대상)
// 반복 일정(RRULE)·예외(그 회차만 바꾼 일정)·취소·종일·시간대(VTIMEZONE)를 ical.js로 푼다.
import ICAL from 'ical.js';

export const FEED_URL_RE = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^\s]+\.ics$/;
const MAX_ITER = 3000; // 반복 일정 펼치기 상한(매일 반복 8년치) — 이상한 규칙에 묶이지 않게

/** 사용자 시간대의 그날 [시작, 끝) UTC 밀리초 */
export function dayWindow(date, timeZone) {
  const at = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    const guess = Date.UTC(y, m - 1, d);
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
    return guess - (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - guess);
  };
  const next = new Date(`${date}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
  return [at(date), at(next.toISOString().slice(0, 10))];
}

const hhmmIn = (ms, timeZone) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));

const nextDate = (iso) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

/** 파싱 한 번 → [from, to] 기간에 걸치는 회차(item, startT, endT) 목록 */
function occurrencesIn(icsText, winStart, winEnd) {
  const comp = new ICAL.Component(ICAL.parse(icsText));
  for (const tz of comp.getAllSubcomponents('vtimezone')) {
    try { ICAL.TimezoneService.register(tz); } catch { /* 이미 등록됨 */ }
  }
  const masters = new Map();
  const exceptions = [];
  for (const v of comp.getAllSubcomponents('vevent')) {
    const ev = new ICAL.Event(v);
    if (ev.isRecurrenceException()) exceptions.push(ev); else masters.set(ev.uid, ev);
  }
  for (const ex of exceptions) {
    const m = masters.get(ex.uid);
    if (m) m.relateException(ex); else masters.set(`${ex.uid}#${ex.recurrenceId}`, ex); // 원본 없는 예외는 단독 일정
  }
  const out = [];
  for (const ev of masters.values()) {
    if (!ev.startDate) continue;
    if (!ev.isRecurring()) { out.push([ev, ev.startDate, ev.endDate]); continue; }
    const it = ev.iterator();
    for (let n = 0, t = it.next(); t && n < MAX_ITER; t = it.next(), n++) {
      const det = ev.getOccurrenceDetails(t);
      const sMs = det.startDate.isDate ? Date.UTC(det.startDate.year, det.startDate.month - 1, det.startDate.day) : det.startDate.toJSDate().getTime();
      if (sMs >= winEnd + 86400000) break; // 기간을 지나면 멈춘다(종일 일정 여유 하루)
      const eMs = det.endDate ? (det.endDate.isDate ? Date.UTC(det.endDate.year, det.endDate.month - 1, det.endDate.day) : det.endDate.toJSDate().getTime()) : sMs;
      if (eMs < winStart - 86400000) continue; // 기간보다 한참 앞 회차는 버린다
      out.push([det.item, det.startDate, det.endDate]);
    }
  }
  return out;
}

/** 회차 하나를 그날 일정 한 줄로(그날에 안 걸리면 null) */
function onDate([item, startT, endT], date, timeZone) {
  if (String(item.component.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED') return null;
  const [winStart, winEnd] = dayWindow(date, timeZone);
  const allDay = startT.isDate;
  let s; let e;
  if (allDay) {
    // 종일: 날짜 문자열로 비교 — [시작일, 끝일) 안에 그날이 있나
    const sd = startT.toString().slice(0, 10);
    const ed = endT ? endT.toString().slice(0, 10) : sd;
    if (!(sd <= date && (date < ed || (ed === sd && sd === date)))) return null;
  } else {
    s = startT.toJSDate().getTime();
    e = endT ? endT.toJSDate().getTime() : s;
    if (!(s < winEnd && (e > winStart || (e === s && s >= winStart)))) return null;
  }
  const start = allDay ? null : (s < winStart ? '00:00' : hhmmIn(s, timeZone));
  return {
    key: `${item.uid}@${date}T${allDay ? 'allday' : start.replace(':', '')}`,
    uid: item.uid,
    title: String(item.summary || '(제목 없음)').trim().slice(0, 200),
    start,
    end: allDay ? null : hhmmIn(Math.min(e, winEnd - 60000), timeZone),
    allDay,
    location: String(item.location || '').slice(0, 200),
  };
}

const byTime = (a, b) => (a.allDay === b.allDay ? (a.start || '').localeCompare(b.start || '') : a.allDay ? -1 : 1);

/**
 * 기간의 날짜별 일정 (주간·월간 보기, 2026-12-01) — 파싱은 한 번만
 * @returns {Record<string, Array>} 'YYYY-MM-DD' → 그날 일정(종일 먼저, 시각 순)
 */
export function eventsInRange(icsText, from, to, timeZone = 'Asia/Seoul') {
  const days = [];
  for (let d = from; d <= to && days.length < 62; d = nextDate(d)) days.push(d);
  const occ = occurrencesIn(icsText, dayWindow(from, timeZone)[0], dayWindow(to, timeZone)[1]);
  const out = {};
  for (const d of days) out[d] = occ.map((o) => onDate(o, d, timeZone)).filter(Boolean).sort(byTime);
  return out;
}

/**
 * @param {string} icsText
 * @param {string} date  'YYYY-MM-DD' (사용자 시간대)
 * @param {string} timeZone
 * @returns {Array<{key, uid, title, start: string|null, end: string|null, allDay: boolean, location: string}>}
 */
export function eventsOnDay(icsText, date, timeZone = 'Asia/Seoul') {
  return eventsInRange(icsText, date, date, timeZone)[date];
}
