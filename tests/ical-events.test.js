import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsOnDay, eventsInRange, dayWindow, FEED_URL_RE } from '../api/_lib/ical-events.js';

const TZ = `BEGIN:VTIMEZONE
TZID:Asia/Seoul
BEGIN:STANDARD
TZOFFSETFROM:+0900
TZOFFSETTO:+0900
TZNAME:KST
DTSTART:19700101T000000
END:STANDARD
END:VTIMEZONE`;
const cal = (...ev) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Google Inc//Google Calendar 70.9054//EN\r\n${TZ}\r\n${ev.join('\r\n')}\r\nEND:VCALENDAR\r\n`.replace(/\n/g, '\r\n').replace(/\r\r/g, '\r');
const ev = (lines) => `BEGIN:VEVENT\n${lines}\nEND:VEVENT`;

test('주소 형식: 구글 비공개 iCal만', () => {
  assert.ok(FEED_URL_RE.test('https://calendar.google.com/calendar/ical/abc%40gmail.com/private-0123/basic.ics'));
  assert.ok(!FEED_URL_RE.test('https://evil.example/basic.ics'));
  assert.ok(!FEED_URL_RE.test('http://calendar.google.com/calendar/ical/a/b.ics'));
});

test('그날 창(서울 0시~24시)', () => {
  const [s, e] = dayWindow('2026-11-30', 'Asia/Seoul');
  assert.equal(new Date(s).toISOString(), '2026-11-29T15:00:00.000Z');
  assert.equal(e - s, 86400000);
});

test('한 번 일정·UTC 일정·종일·취소·다른 날', () => {
  const ics = cal(
    ev('UID:a1\nSUMMARY:풀무원 미팅\nDTSTART;TZID=Asia/Seoul:20261130T140000\nDTEND;TZID=Asia/Seoul:20261130T150000'),
    ev('UID:a2\nSUMMARY:UTC로 저장된 일정\nDTSTART:20261130T010000Z\nDTEND:20261130T020000Z'),
    ev('UID:a3\nSUMMARY:워크숍(종일)\nDTSTART;VALUE=DATE:20261130\nDTEND;VALUE=DATE:20261201'),
    ev('UID:a4\nSUMMARY:취소된 일정\nSTATUS:CANCELLED\nDTSTART;TZID=Asia/Seoul:20261130T090000\nDTEND;TZID=Asia/Seoul:20261130T100000'),
    ev('UID:a5\nSUMMARY:다음 날\nDTSTART;TZID=Asia/Seoul:20261201T090000\nDTEND;TZID=Asia/Seoul:20261201T100000'),
  );
  const r = eventsOnDay(ics, '2026-11-30');
  assert.deepEqual(r.map((x) => [x.title, x.start, x.allDay]), [['워크숍(종일)', null, true], ['UTC로 저장된 일정', '10:00', false], ['풀무원 미팅', '14:00', false]]);
  assert.equal(r[2].key, 'a1@2026-11-30T1400');
  assert.equal(r[2].end, '15:00');
});

test('반복 일정·그 회차만 바꾼 예외·그 회차 삭제(EXDATE)', () => {
  const ics = cal(
    ev('UID:w1\nSUMMARY:주간 회의\nDTSTART;TZID=Asia/Seoul:20261102T100000\nDTEND;TZID=Asia/Seoul:20261102T110000\nRRULE:FREQ=WEEKLY;BYDAY=MO'),
    ev('UID:w1\nRECURRENCE-ID;TZID=Asia/Seoul:20261123T100000\nSUMMARY:주간 회의(시간 변경)\nDTSTART;TZID=Asia/Seoul:20261123T150000\nDTEND;TZID=Asia/Seoul:20261123T160000'),
    ev('UID:d1\nSUMMARY:매일 운동\nDTSTART;TZID=Asia/Seoul:20261101T070000\nDTEND;TZID=Asia/Seoul:20261101T073000\nRRULE:FREQ=DAILY\nEXDATE;TZID=Asia/Seoul:20261130T070000'),
  );
  assert.deepEqual(eventsOnDay(ics, '2026-11-30').map((x) => [x.title, x.start]), [['주간 회의', '10:00']]); // 운동은 이날 삭제
  assert.deepEqual(eventsOnDay(ics, '2026-11-23').map((x) => [x.title, x.start]), [['매일 운동', '07:00'], ['주간 회의(시간 변경)', '15:00']]);
  assert.deepEqual(eventsOnDay(ics, '2026-11-24').map((x) => x.title), ['매일 운동']);
});

test('기간 조회: 날짜별로 나눔·여러 날 종일·자정 넘는 일정·반복', () => {
  const ics = cal(
    ev('UID:r1\nSUMMARY:출장\nDTSTART;VALUE=DATE:20261201\nDTEND;VALUE=DATE:20261203'),
    ev('UID:r2\nSUMMARY:야간 작업\nDTSTART;TZID=Asia/Seoul:20261202T230000\nDTEND;TZID=Asia/Seoul:20261203T010000'),
    ev('UID:r3\nSUMMARY:주간 회의\nDTSTART;TZID=Asia/Seoul:20261102T100000\nDTEND;TZID=Asia/Seoul:20261102T110000\nRRULE:FREQ=WEEKLY;BYDAY=MO'),
  );
  const r = eventsInRange(ics, '2026-11-30', '2026-12-06');
  assert.deepEqual(Object.keys(r), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.deepEqual(r['2026-11-30'].map((x) => x.title), ['주간 회의']);
  assert.deepEqual(r['2026-12-01'].map((x) => x.title), ['출장']);
  assert.deepEqual(r['2026-12-02'].map((x) => [x.title, x.start, x.end]), [['출장', null, null], ['야간 작업', '23:00', '23:59']]);
  assert.deepEqual(r['2026-12-03'].map((x) => [x.title, x.start]), [['야간 작업', '00:00']]);
  assert.deepEqual(r['2026-12-06'], []);
  // 하루 조회와 결과가 같다
  assert.deepEqual(eventsOnDay(ics, '2026-12-02'), r['2026-12-02']);
});

import { fetchFeed } from '../api/gcal-events.js';

test('fetchFeed: 구글 주소만, 5분 캐시, 사라진 주소', async () => {
  const U = 'https://calendar.google.com/calendar/ical/x%40gmail.com/private-1/basic.ics';
  let n = 0;
  const ok = async () => { n++; return { ok: true, status: 200, text: async () => 'BEGIN:VCALENDAR\r\nEND:VCALENDAR' }; };
  await fetchFeed(U, { now: 1000, fetchImpl: ok });
  await fetchFeed(U, { now: 1000 + 60000, fetchImpl: ok });
  assert.equal(n, 1); // 5분 안에는 다시 받지 않음
  await fetchFeed(U, { now: 1000 + 6 * 60000, fetchImpl: ok });
  assert.equal(n, 2);
  await assert.rejects(fetchFeed('https://evil.example/a.ics', { fetchImpl: ok }), /bad_url/);
  const U2 = U.replace('private-1', 'private-2');
  await assert.rejects(fetchFeed(U2, { fetchImpl: async () => ({ ok: false, status: 404 }) }), (e) => e.code === 'gone');
});

import { parseRange, mergeDays } from '../api/gcal-events.js';

test('기간 파라미터: 하루·기간·42일 넘음·거꾸로', () => {
  const q = (o) => new URLSearchParams(o);
  assert.deepEqual(parseRange(q({ date: '2026-12-01' })), { date: '2026-12-01', from: '2026-12-01', to: '2026-12-01' });
  assert.deepEqual(parseRange(q({ from: '2026-11-30', to: '2026-12-06' })), { date: null, from: '2026-11-30', to: '2026-12-06' });
  assert.ok(parseRange(q({ from: '2026-11-30', to: '2026-12-06' })));
  assert.equal(parseRange(q({ from: '2026-11-01', to: '2026-12-31' })), null);
  assert.equal(parseRange(q({ from: '2026-12-06', to: '2026-11-30' })), null);
  assert.equal(parseRange(q({ date: '12/01' })), null);
  assert.equal(parseRange(q({})), null);
});

test('캘린더 여러 개 합치기: 날짜마다 종일 먼저·시각 순', () => {
  const a = { '2026-12-01': [{ title: 'B', start: '14:00', allDay: false }] };
  const b = { '2026-12-01': [{ title: 'A', start: '09:00', allDay: false }, { title: '종일', start: null, allDay: true }] };
  const m = mergeDays([a, b], '2026-11-30', '2026-12-01');
  assert.deepEqual(m['2026-11-30'], []);
  assert.deepEqual(m['2026-12-01'].map((x) => x.title), ['종일', 'A', 'B']);
});
