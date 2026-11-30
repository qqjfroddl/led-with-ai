import test from 'node:test';
import assert from 'node:assert/strict';
import { gcalUrl, zonedToUtc } from '../src/shell/gcalLink.js';

test('서울 14:00 → UTC 05:00, 1시간 일정', () => {
  const u = new URL(gcalUrl({ title: '고객사 미팅', date: '2026-11-30', time: '14:00' }));
  assert.equal(u.origin + u.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(u.searchParams.get('action'), 'TEMPLATE');
  assert.equal(u.searchParams.get('text'), '고객사 미팅');
  assert.equal(u.searchParams.get('dates'), '20261130T050000Z/20261130T060000Z');
});

test('자정 넘김·종일·다른 시간대(서머타임)', () => {
  assert.equal(new URL(gcalUrl({ title: 'x', date: '2026-11-30', time: '23:30', minutes: 90 })).searchParams.get('dates'), '20261130T143000Z/20261130T160000Z');
  assert.equal(new URL(gcalUrl({ title: 'x', date: '2026-12-31' })).searchParams.get('dates'), '20261231/20270101');
  assert.equal(zonedToUtc('2026-07-01', '09:00', 'America/New_York').toISOString(), '2026-07-01T13:00:00.000Z');
  assert.equal(zonedToUtc('2026-12-01', '09:00', 'America/New_York').toISOString(), '2026-12-01T14:00:00.000Z');
  assert.equal(zonedToUtc('2026-11-30', '00:10').toISOString(), '2026-11-29T15:10:00.000Z');
});
