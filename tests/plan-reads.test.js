import test from 'node:test';
import assert from 'node:assert/strict';
import { countReads, canCountRead, localDate, readsByBlock, readSummary, summaryLine } from '../src/utils/planReads.js';

test('되새김 세기: 서울 날짜 기준 오늘·이번 달', () => {
  const r = countReads(['2026-12-01T15:30:00Z', '2026-12-01T23:00:00Z', '2026-12-01T10:00:00Z'], '2026-12-02');
  assert.deepEqual(r, { month: 3, today: 2, last: '2026-12-01T23:00:00Z' });
  assert.equal(localDate('2026-12-01T14:59:00Z'), '2026-12-01');
  assert.deepEqual(countReads([], '2026-12-02'), { month: 0, today: 0, last: null });
});

test('블록별로 따로 센다 · 예전 「전체」 줄(블록 없음)은 세지 않음', () => {
  const rows = [
    { block_id: 'a', read_at: '2026-12-01T23:00:00Z' }, // 서울 12-02
    { block_id: 'a', read_at: '2026-12-01T01:00:00Z' }, // 서울 12-01
    { block_id: 'b', read_at: '2026-12-02T01:00:00Z' },
    { block_id: null, read_at: '2026-12-02T02:00:00Z' },
  ];
  const by = readsByBlock(rows, '2026-12-02');
  assert.deepEqual(by.get('a'), { month: 2, today: 1, last: '2026-12-01T23:00:00Z' });
  assert.deepEqual(by.get('b'), { month: 1, today: 1, last: '2026-12-02T01:00:00Z' });
  assert.equal(by.size, 2);
  const s = readSummary(by, ['a', 'b', 'c']);
  assert.deepEqual(s, { todayBlocks: 2, total: 3, month: 3 });
  assert.equal(summaryLine(s, true), '오늘 되새긴 블록 2/3 · 이번 달 3번');
  assert.equal(summaryLine(s, false), '이 달 되새김 3번');
  assert.equal(summaryLine({ todayBlocks: 0, total: 3, month: 0 }, false), '이 달은 되새김 기록이 없어요');
});

test('1분 안에 다시 누르면 세지 않음', () => {
  const t = Date.parse('2026-12-02T00:00:00Z');
  assert.equal(canCountRead(null, t), true);
  assert.equal(canCountRead('2026-12-01T23:59:30Z', t), false);
  assert.equal(canCountRead('2026-12-01T23:59:00Z', t), true);
});
