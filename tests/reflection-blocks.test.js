// 성찰 AI(월간·연간)의 9블록 읽기 도우미 — 함수 파일의 해당 구간을 그대로 읽어 시험한다(두 파일이 같은지도 확인)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const part = (fn) => { const s = readFileSync(new URL(`../supabase/functions/${fn}/index.ts`, import.meta.url), 'utf8'); return s.slice(s.indexOf('// ━━━━━━━━━━━━━━ 9블록(관심·목표 관리) 읽기')); };
const H = new Function(`${stripTypeScriptTypes(part('ai-monthly-reflection'))}; return { collectBlockPlan, blockPlanText };`)();

test('월간·연간 함수의 도우미가 같다', () => {
  assert.equal(part('ai-monthly-reflection'), part('ai-yearly-reflection'));
});

function fakeSb(t) {
  const q = (table) => { const f = []; const api = {
    select() { return api; }, eq(k, v) { f.push((r) => r[k] === v); return api; }, gte(k, v) { f.push((r) => r[k] >= v); return api; }, lte(k, v) { f.push((r) => r[k] <= v); return api; }, order() { return api; },
    then(ok) { return Promise.resolve({ data: (t[table] || []).filter((r) => f.every((x) => x(r))), error: null }).then(ok); } }; return api; };
  return { from: q };
}

test('블록 → 올해 목표·월 계획 글, 블록 없으면 null', async () => {
  const sb = fakeSb({
    life_blocks: [{ id: 'b2', user_id: 'u', domain: 'work_finance', position: 1, keyword: '저축', meaning: '', status: 'active' },
      { id: 'b1', user_id: 'u', domain: 'self_dev', position: 1, keyword: '건강', meaning: '끝까지 쓰는 몸', status: 'active' }],
    block_goals: [{ user_id: 'u', block_id: 'b1', year: 2026, goal: '주 3회 걷기', status: 'in_progress', created_at: '2026-01-01' }],
    block_monthly_plans: [{ user_id: 'u', block_id: 'b1', month_start: '2026-11-01', plan_text: '점심 산책', result_text: '12번' }],
  });
  const bp = await H.collectBlockPlan(sb, 'u', 2026, '2026-11-01', '2026-11-01');
  assert.deepEqual(bp.map((b) => b.keyword), ['건강', '저축']); // 영역 순서
  const text = H.blockPlanText(bp);
  assert.match(text, /### 자기계발 · 건강 — 끝까지 쓰는 몸/);
  assert.match(text, /올해 목표: 주 3회 걷기 \(진행 중\)/);
  assert.match(text, /2026-11 실천계획: 점심 산책 \| 결과: 12번/);
  assert.match(text, /### 업무·재정 · 저축\n- 올해 목표: \(아직 없음\)/);
  assert.equal(await H.collectBlockPlan(fakeSb({}), 'u', 2026, '2026-11-01', '2026-11-01'), null);
  assert.equal(H.blockPlanText(null), '');
});

// 월간 성찰 AI의 블록 실적 계산이 화면(blockMonthSummary)과 같은 숫자를 내는지
test('월간 AI 블록 실적 = 화면 숫자', async () => {
  const src = readFileSync(new URL('../supabase/functions/ai-monthly-reflection/index.ts', import.meta.url), 'utf8');
  const seg = src.slice(src.indexOf('// ━━━━━━━━━━━━━━ 블록별 이번 달 실적'), src.indexOf('// ━━━━━━━━━━━━━━ 9블록(관심·목표 관리) 읽기'));
  const S = new Function(`${stripTypeScriptTypes(seg)}; return { blockActivityLines, blockActivityText };`)();
  const { blockMonthSummary } = await import('../src/utils/blockMonth.js');
  const m = (id, title, category, extra = {}) => ({ id, title, created_at: '2026-11-01T00:00:00Z', deleted_at: null, schedule: { type: 'monthly', month: '2026-11-01', category, ...extra } });
  const fx = {
    routines: [m('r1', '말씀', 'morning', { day_type: 'weekday' }), m('r1b', '말씀', 'morning', { day_type: 'weekday' }), m('r2', '걷기', 'night')],
    logs: [{ routine_id: 'r1', date: '2026-11-02' }, { routine_id: 'r1b', date: '2026-11-02' }, { routine_id: 'r1', date: '2026-11-03' }, { routine_id: 'r2', date: '2026-11-04' }],
    settings: [{ slot: 'morning', title: '말씀', block_id: 'B1' }, { slot: 'night', title: '걷기', block_id: 'B1' }],
    projects: [{ id: 'p1', name: '원고', block_id: 'B2' }],
    projectTasks: [{ project_id: 'p1', is_done: true, done_at: '2026-11-05T00:00:00Z' }, { project_id: 'p1', is_done: false }],
    recurring: [{ id: 't1', title: '가계부', block_id: 'B2' }],
    recurringTodos: [{ recurring_task_id: 't1', date: '2026-11-01', is_done: true }, { recurring_task_id: 't1', date: '2026-11-08', is_done: false }],
  };
  const ui = blockMonthSummary({ ...fx, blocks: [{ id: 'B1' }, { id: 'B2' }], monthStart: '2026-11-01', today: '2026-11-10' });
  const ai = S.blockActivityLines(fx, ['B1', 'B2'], '2026-11-01', '2026-11-30', '2026-11-10');
  for (const r of ui.get('B1').routines) assert.ok(ai.B1.some((l) => l.includes(`「${r.title}」`) && l.includes(`${r.checks}/${r.due}일`)), `${r.title} ${r.checks}/${r.due} vs ${ai.B1}`);
  assert.ok(ai.B2.some((l) => l.includes('끝낸 할일 1개') && l.includes('남은 할일 1개')));
  assert.ok(ai.B2.some((l) => l.includes('「가계부」: 1/2번')));
  const text = S.blockActivityText([{ id: 'B1', domain: '자기계발', keyword: '영성' }, { id: 'B3', domain: '업무·재정', keyword: '빈 블록' }], ai);
  assert.match(text, /### 자기계발 · 영성\n- 걸린 루틴 「말씀」\(모닝\): 2\/7일 실천/);
  assert.ok(!text.includes('빈 블록'));
});
