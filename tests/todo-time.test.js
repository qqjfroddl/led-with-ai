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
