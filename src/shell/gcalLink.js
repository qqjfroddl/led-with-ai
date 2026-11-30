// 「구글 캘린더에 추가」 링크 (2026-11-30 소장님 확정 — 권한·심사 없이 앱 → 구글)
// 구글 캘린더의 「일정 만들기 화면을 미리 채워 여는 주소」를 만든다. 사용자가 자기 계정에서 「저장」을 누른다.
// 시각은 UTC(Z)로 적어 시간대 해석이 엇갈리지 않게 한다. 시각이 없으면 그날 종일 일정.

/** 사용자 시간대의 'YYYY-MM-DD' + 'HH:MM' → UTC Date (순수 — Intl만 사용) */
export function zonedToUtc(date, time, timeZone = 'Asia/Seoul') {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute);
  return new Date(guess - (asLocal - guess));
}

const stamp = (dt) => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // 20261130T050000Z
const ymd = (iso) => iso.replace(/-/g, '');
function nextDay(iso) { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }

/**
 * @param {{title:string, date:string, time?:string, minutes?:number, details?:string, timeZone?:string}} o
 * @returns {string} https://calendar.google.com/calendar/render?action=TEMPLATE&...
 */
export function gcalUrl({ title, date, time = '', minutes = 60, details = '', timeZone = 'Asia/Seoul' }) {
  const t = /^\d{2}:\d{2}/.test(time) ? time.slice(0, 5) : '';
  const dates = t
    ? `${stamp(zonedToUtc(date, t, timeZone))}/${stamp(new Date(zonedToUtc(date, t, timeZone).getTime() + minutes * 60000))}`
    : `${ymd(date)}/${ymd(nextDay(date))}`; // 종일: 끝 날짜는 다음 날(구글 규칙)
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title || '할일', dates, details: details || '인생관리 앱에서 보낸 일정' });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
