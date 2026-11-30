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
