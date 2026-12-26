import assert from 'node:assert/strict';
import test from 'node:test';
import { sortProjects, planProjectMove, planProjectStep } from '../src/utils/projectOrder.js';

const P = (id, category, display_order = null, created_at = '2026-01-01') => ({ id, category, display_order, created_at });
const apply = (list, ups) => sortProjects(list.map((p) => ({ ...p, ...(ups.find((u) => u.id === p.id)?.patch || {}) })));
const ids = (list, cat) => list.filter((p) => p.category === cat).map((p) => p.id).join('');
const base = [P('a', 'work_finance', null, '2026-03-01'), P('b', 'work_finance', null, '2026-02-01'), P('c', 'work_finance', null, '2026-01-01'), P('x', 'self_dev')];

test('옮긴 적 없으면 지금처럼 최근 것이 위, 새 프로젝트는 옮긴 것들보다 위', () => {
  assert.equal(ids(sortProjects(base), 'work_finance'), 'abc');
  assert.equal(ids(sortProjects([P('old', 'self_dev', 10), P('new', 'self_dev')]), 'self_dev'), 'newold');
});
test('같은 영역에서 순서 바꾸기 — 앞·끝', () => {
  assert.equal(ids(apply(base, planProjectMove(base, 'c', 'work_finance', 'a')), 'work_finance'), 'cab');
  assert.equal(ids(apply(base, planProjectMove(base, 'a', 'work_finance', null)), 'work_finance'), 'bca');
});
test('다른 영역으로 — 놓은 자리에 들어가고 원래 영역 순서는 그대로', () => {
  const next = apply(base, planProjectMove(base, 'b', 'self_dev', 'x'));
  assert.equal(ids(next, 'self_dev'), 'bx');
  assert.equal(ids(next, 'work_finance'), 'ac');
  assert.deepEqual(planProjectMove(base, 'b', 'relationship'), [{ id: 'b', patch: { display_order: 10, category: 'relationship' } }]);
});
test('제자리·없는 id면 아무것도 저장하지 않는다', () => {
  assert.deepEqual(planProjectMove(base, 'a', 'work_finance', 'b'), []);
  assert.deepEqual(planProjectMove(base, 'a', 'work_finance', 'a'), []);
  assert.deepEqual(planProjectMove(base, 'zz', 'work_finance'), []);
});
test('↑↓ 한 칸, 끝에서는 멈춘다', () => {
  assert.equal(ids(apply(base, planProjectStep(base, 'c', -1)), 'work_finance'), 'acb');
  assert.equal(ids(apply(base, planProjectStep(base, 'a', 1)), 'work_finance'), 'bac');
  assert.deepEqual(planProjectStep(base, 'a', -1), []);
  assert.deepEqual(planProjectStep(base, 'c', 1), []);
});
