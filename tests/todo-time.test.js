import test from 'node:test';
import assert from 'node:assert/strict';
const src = (await import('node:fs')).readFileSync(new URL('../src/shell/todoTime.js', import.meta.url), 'utf8');
const pick = (name) => src.slice(src.indexOf(`export ${name.startsWith('const') ? '' : 'function '}${name.replace('const ', 'const ')}`));
const hhmm = (t) => (/^\d{2}:\d{2}/.test(String(t || '')) ? String(t).slice(0, 5) : '');
const body = src.slice(src.indexOf('export function cleanTime'), src.indexOf('/** 「날짜·시간」'));
const cleanTime = new Function('hhmm', `${body.replace('export ', '')}; return cleanTime;`)(hhmm);

test('cleanTime: 시간 없으면 알림도 없음, 알림 범위 0~1440', () => {
  assert.deepEqual(cleanTime('', 10), { due_time: null, remind_before: null });
  assert.deepEqual(cleanTime('14:00', 10), { due_time: '14:00', remind_before: 10 });
  assert.deepEqual(cleanTime('14:00:00', null), { due_time: '14:00', remind_before: null });
  assert.deepEqual(cleanTime('09:30', 0), { due_time: '09:30', remind_before: 0 });
  assert.deepEqual(cleanTime('09:30', 5000), { due_time: '09:30', remind_before: null });
  assert.deepEqual(cleanTime('9시', 10), { due_time: null, remind_before: null });
});

// 2026-12-22 숫자로 바로 치는 시간
const pbody = src.slice(src.indexOf('export function parseTimeText'), src.indexOf('/** 저장할 값 정리'));
const parseTimeText = new Function(`${pbody.replace('export ', '')}; return parseTimeText;`)();
test('parseTimeText: 숫자·콜론·한국어·오전오후를 HH:MM로', () => {
  const ok = { '1430': '14:30', '930': '09:30', '0930': '09:30', '9': '09:00', '14': '14:00', '0': '00:00', '14:30': '14:30', '9:05': '09:05', '14.30': '14.30'.replace('.', ':'),
    '2시': '02:00', '2시반': '02:30', '2시 30분': '02:30', '14시30분': '14:30', '오후 2시': '14:00', '오후2:30': '14:30', '오전 9:30': '09:30',
    '오전 12시': '00:00', '오후 12시': '12:00', '2pm': '14:00', '11 PM': '23:00', ' 1430 ': '14:30', '2359': '23:59', '오후 13시': '13:00' };
  for (const [k, v] of Object.entries(ok)) assert.equal(parseTimeText(k), v, k);
  for (const k of ['2460', '25', '1299', '12345', 'abc', '14:3', '시', ':30']) assert.equal(parseTimeText(k), null, k);
  assert.equal(parseTimeText(''), ''); assert.equal(parseTimeText('   '), ''); assert.equal(parseTimeText(null), '');
});
