// 집중 타이머 「다 끝났어요」 → 할일·루틴 완료 저장 (2026-12-31)
import test from 'node:test';
import assert from 'node:assert/strict';
import { completeItem, setTodoDone } from '../src/services/completeItem.js';

/** 메모리 DB — 이 모듈이 쓰는 만큼만 흉내 낸다 */
function fakeDb(tables, { failOn } = {}) {
  return { from(name) {
    const rows = (tables[name] ||= []);
    const f = []; let patch = null; let one = false;
    const run = () => {
      if (failOn === `${name}:${patch ? 'update' : 'select'}`) return { data: null, error: new Error('끊김') };
      const hit = rows.filter((r) => f.every((x) => x(r)));
      if (patch) hit.forEach((r) => Object.assign(r, patch));
      return { data: one ? hit[0] || null : hit, error: null };
    };
    const q = {
      select: () => q, update: (p) => { patch = p; return q; },
      eq: (k, v) => { f.push((r) => r[k] === v); return q; }, is: (k, v) => { f.push((r) => (r[k] ?? null) === v); return q; },
      single: () => { one = true; return q; }, maybeSingle: () => { one = true; return q; },
      upsert: (row) => { rows.push(row); return Promise.resolve({ data: null, error: null }); },
      then: (ok, no) => Promise.resolve(run()).then(ok, no),
    };
    return q;
  } };
}
const ctx = { userId: 'u', date: '2026-12-31' };

test('할일: 화면과 상관없이 바로 완료, 두 번 눌러도 그대로', async () => {
  const t = { todos: [{ id: 'a', is_done: false }] };
  const db = fakeDb(t);
  assert.equal(await completeItem({ kind: 'todo', id: 'a' }, ctx, db), 'done');
  assert.equal(t.todos[0].is_done, true);
  assert.ok(t.todos[0].done_at);
  assert.equal(await completeItem({ kind: 'todo', id: 'a' }, ctx, db), 'already');
});

test('할일: 지웠거나 옮기거나 포기한 것은 건드리지 않는다', async () => {
  for (const extra of [{ deleted_at: 'x' }, { carried_over_at: 'x' }, { skipped_at: 'x' }]) {
    const t = { todos: [{ id: 'a', is_done: false, ...extra }] };
    assert.equal(await completeItem({ kind: 'todo', id: 'a' }, ctx, fakeDb(t)), 'gone');
    assert.equal(t.todos[0].is_done, false);
  }
  assert.equal(await completeItem({ kind: 'todo', id: '없음' }, ctx, fakeDb({})), 'gone');
});

test('루틴: 집중한 날 칸에 체크', async () => {
  const t = { routines: [{ id: 'r' }] };
  assert.equal(await completeItem({ kind: 'routine', id: 'r' }, ctx, fakeDb(t)), 'done');
  assert.deepEqual(t.routine_logs, [{ user_id: 'u', routine_id: 'r', date: '2026-12-31', checked: true }]);
});

test('프로젝트 할일: 이어진 할일이 모두 끝나야 완료, 옮긴 원본은 빼고 센다', async () => {
  const t = { project_tasks: [{ id: 'p', is_done: false }], todos: [
    { id: 'a', is_done: false, project_task_id: 'p' }, { id: 'b', is_done: false, project_task_id: 'p' },
    { id: 'old', is_done: false, project_task_id: 'p', carried_over_at: 'x' }] };
  const db = fakeDb(t);
  await setTodoDone('a', true, db); assert.equal(t.project_tasks[0].is_done, false);
  await setTodoDone('b', true, db); assert.equal(t.project_tasks[0].is_done, true);
  await setTodoDone('b', false, db); assert.equal(t.project_tasks[0].is_done, false);
  assert.equal(t.todos[1].done_at, null);
});

test('저장 실패는 조용히 넘기지 않는다', async () => {
  const t = { todos: [{ id: 'a', is_done: false }] };
  await assert.rejects(completeItem({ kind: 'todo', id: 'a' }, ctx, fakeDb(t, { failOn: 'todos:update' })));
});
