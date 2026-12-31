// 9블록 DB 입출력 — 화면은 이 모듈만 거쳐 Supabase에 닿는다.
// 테이블: life_blocks · block_goals · block_monthly_plans (+ projects.block_id · recurring_tasks.block_id)
// 권한은 RLS가 지킨다(본인 + 승인·만료 전). 여기서는 user_id를 늘 함께 넣어 복합 FK를 만족시킨다.
import { goalYears } from '../utils/lifeBlocks.js';
import { supabase } from '../config/supabase.js';

/** 마이그레이션 전(테이블·칸 없음)인지 — 이 경우 화면은 「준비 중」을 보여 준다 */
export function isNotMigrated(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '');
  return code === '42P01' || code === '42703' || code === 'PGRST205' || code === 'PGRST204'
    || /does not exist|could not find the .* (table|column)/i.test(msg);
}

class RepoError extends Error {
  constructor(error, action) {
    super(`${action}: ${error?.message || error}`);
    this.cause = error;
    this.notMigrated = isNotMigrated(error);
  }
}
const must = (action) => ({ data, error }) => {
  if (error) throw new RepoError(error, action);
  return data;
};

/** 계획 화면에 필요한 것을 한 번에 */
export async function loadPlanData(userId, { year, monthStart }) {
  const [blocks, goals, plans, projects, recurring] = await Promise.all([
    supabase.from('life_blocks').select('*').eq('user_id', userId).eq('status', 'active')
      .then(must('9블록 불러오기')),
    supabase.from('block_goals').select('*').eq('user_id', userId).in('year', goalYears(year, monthStart))
      .then(must('올해 목표 불러오기')),
    supabase.from('block_monthly_plans').select('*').eq('user_id', userId).eq('month_start', monthStart)
      .then(must('월 실천계획 불러오기')),
    supabase.from('projects').select('id, name, category, block_id, created_at').eq('user_id', userId).is('deleted_at', null)
      .then(must('프로젝트 불러오기')),
    supabase.from('recurring_tasks').select('id, title, category, repeat_type, repeat_config, end_date, block_id, deleted_at').eq('user_id', userId).is('deleted_at', null)
      .then(must('반복업무 불러오기')),
  ]);
  return { blocks: blocks || [], goals: goals || [], plans: plans || [], projects: projects || [], recurring: recurring || [] };
}

/** 프로젝트별 남은 할일 수(상세 패널 보조 정보) */
export async function loadOpenTaskCounts(userId, projectIds) {
  if (!projectIds.length) return new Map();
  const rows = await supabase.from('project_tasks').select('project_id, is_done, deleted_at')
    .eq('user_id', userId).in('project_id', projectIds)
    .then(must('프로젝트 할일 불러오기'));
  const counts = new Map();
  for (const r of rows || []) {
    if (r.deleted_at || r.is_done) continue;
    counts.set(r.project_id, (counts.get(r.project_id) || 0) + 1);
  }
  return counts;
}

/**
 * 블록별 그 달 실적 재료(9블록 상세 A · 월간 리뷰 C). 실패해도 화면은 살아야 해서 부분 실패는 빈 값으로.
 * 루틴 연결은 routine_settings.block_id(시간대+제목 열쇠, supabase/add_routine_settings_block.sql)
 */
export async function loadMonthActivity(userId, { monthStart, monthEnd }) {
  const soft = (p) => p.then(({ data, error }) => { if (error) { console.warn('[9블록 실적]', error.message); return []; } return data || []; });
  const [routines, logs, settings, projectTasks, recurringTodos] = await Promise.all([
    soft(supabase.from('routines').select('id, title, schedule, created_at, deleted_at').eq('user_id', userId)),
    soft(supabase.from('routine_logs').select('routine_id, date').eq('user_id', userId).eq('checked', true).gte('date', monthStart).lte('date', monthEnd)),
    soft(supabase.from('routine_settings').select('slot, title, block_id').eq('user_id', userId).not('block_id', 'is', null)),
    soft(supabase.from('project_tasks').select('project_id, is_done, done_at, deleted_at').eq('user_id', userId)),
    soft(supabase.from('todos').select('recurring_task_id, date, is_done, deleted_at').eq('user_id', userId).not('recurring_task_id', 'is', null).gte('date', monthStart).lte('date', monthEnd)),
  ]);
  return { routines, logs, settings, projectTasks, recurringTodos };
}

/** 루틴을 블록에 걸기·떼기(blockId=null). 알림 시각 등 다른 설정은 건드리지 않는다(보내는 칸만 바뀜) */
export async function linkRoutine(userId, { slot, title, blockId }) {
  return supabase.from('routine_settings')
    .upsert({ user_id: userId, slot, title: String(title).trim(), block_id: blockId || null }, { onConflict: 'user_id,slot,title' })
    .select().single()
    .then(must('루틴 블록에 걸기'));
}

/** 블록 새로 만들기 */
export async function createBlock(userId, { domain, position, keyword, meaning }) {
  return supabase.from('life_blocks')
    .insert({ user_id: userId, domain, position, keyword, meaning })
    .select().single()
    .then(must('블록 만들기'));
}

/** 블록 키워드·의미 고치기 */
export async function updateBlock(userId, id, { keyword, meaning }) {
  return supabase.from('life_blocks').update({ keyword, meaning })
    .eq('id', id).eq('user_id', userId).select().single()
    .then(must('블록 고치기'));
}

/** 블록 자리 옮기기(같은 영역 1~3) — 차 있으면 맞바꾼다. 한 트랜잭션이어야 해서 DB 함수로(supabase/add_move_life_block.sql) */
// 본인 확인은 함수 안에서 auth.uid()로 한다(SECURITY INVOKER라 RLS도 그대로)
export async function moveBlock(id, position) {
  return supabase.rpc('move_life_block', { p_block_id: id, p_position: position })
    .then(must('블록 자리 옮기기'));
}

/** 블록 내려놓기 — 지우지 않고 이력으로 남긴다. 걸려 있던 프로젝트·반복업무는 그대로 두고 지도에서만 빠진다 */
export async function releaseBlock(userId, id) {
  return supabase.from('life_blocks').update({ status: 'released', released_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', userId)
    .then(must('블록 내려놓기'));
}

/** 올해 목표 처음 쓰기 */
export async function createGoal(userId, { blockId, year, goal }) {
  return supabase.from('block_goals').insert({ user_id: userId, block_id: blockId, year, goal })
    .select().single()
    .then(must('올해 목표 저장'));
}

/** 여러 블록의 목표를 한 번에 새로 쓰기(작년 목표 복사) — 한 요청이라 모두 되거나 모두 안 된다. 이미 진행 중 목표가 있으면 DB가 거절한다 */
export async function createGoals(userId, year, list) {
  return supabase.from('block_goals').insert(list.map((x) => ({ user_id: userId, block_id: x.id, year, goal: x.value })))
    .select()
    .then(must('작년 목표 복사'));
}

/** 진행 중 목표 문장만 다듬기(이력 남기지 않음 — 오타·표현 수정용) */
export async function editGoal(userId, id, goal) {
  return supabase.from('block_goals').update({ goal })
    .eq('id', id).eq('user_id', userId).select().single()
    .then(must('올해 목표 고치기'));
}

/**
 * 진행 중 목표를 닫는다(done = 이룸, dropped = 바꿈). nextGoal이 있으면 이어서 새 목표를 연다.
 * DB가 「진행 중 1개」를 지키므로 닫기 → 열기 순서. 새 목표 저장이 실패하면 닫은 목표를 되살린다.
 */
export async function closeGoal(userId, current, status, nextGoal) {
  await supabase.from('block_goals').update({ status, finished_at: new Date().toISOString() })
    .eq('id', current.id).eq('user_id', userId)
    .then(must(status === 'done' ? '목표 이룸 처리' : '목표 바꿈 처리'));
  if (!nextGoal) return null;
  try {
    return await createGoal(userId, { blockId: current.block_id, year: current.year, goal: nextGoal });
  } catch (e) {
    await supabase.from('block_goals').update({ status: 'in_progress', finished_at: null })
      .eq('id', current.id).eq('user_id', userId);
    throw e;
  }
}

/**
 * 블록의 그달 계획 저장(빈 값이면 「쉬어 가는 블록」으로).
 * 비울 때 그 달 돌아보기(result_text)가 있으면 행은 남기고 계획 글만 비운다 — 성찰 글을 같이 지우지 않는다
 */
export async function savePlan(userId, { blockId, monthStart, planText }) {
  if (planText == null) {
    const match = (q) => q.eq('user_id', userId).eq('block_id', blockId).eq('month_start', monthStart);
    await match(supabase.from('block_monthly_plans').update({ plan_text: null })).then(must('월 실천계획 비우기'));
    return match(supabase.from('block_monthly_plans').delete()).is('result_text', null)
      .then(must('월 실천계획 비우기'));
  }
  return supabase.from('block_monthly_plans')
    .upsert({ user_id: userId, block_id: blockId, month_start: monthStart, plan_text: planText }, { onConflict: 'block_id,month_start' })
    .select().single()
    .then(must('월 실천계획 저장'));
}

/** 여러 블록의 그달 계획을 한 번에 저장(지난달 계획 복사). 보내는 칸만 바뀌어 돌아보기 글은 그대로 남는다 */
export async function savePlans(userId, monthStart, list) {
  return supabase.from('block_monthly_plans')
    .upsert(list.map((x) => ({ user_id: userId, block_id: x.id, month_start: monthStart, plan_text: x.value })), { onConflict: 'block_id,month_start' })
    .select()
    .then(must('지난달 계획 복사'));
}

/** 프로젝트·반복업무를 블록에 걸기/떼기(blockId = null이면 떼기) */
export async function linkItem(userId, kind, itemId, blockId) {
  const table = kind === 'project' ? 'projects' : 'recurring_tasks';
  return supabase.from(table).update({ block_id: blockId })
    .eq('id', itemId).eq('user_id', userId)
    .then(must(kind === 'project' ? '프로젝트 걸기' : '반복업무 걸기'));
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 이번 달 실천계획 되새김 (supabase/create_plan_reads.sql, 2026-12-02)
/** 그 달 블록별 되새김 줄 [{block_id, read_at}]. 표가 아직 없으면 null(화면에서 숨김) */
export async function loadPlanReads(userId, monthStart) {
  const { data, error } = await supabase.from('plan_reads').select('block_id, read_at').eq('user_id', userId).eq('month', monthStart).order('read_at');
  if (error) { if (isNotMigrated(error)) return null; throw error; }
  return data || [];
}

/** 그 블록 되새김 한 번 — 누른 시각은 서버가 넣는다 */
export async function addPlanRead(userId, monthStart, blockId) {
  const { error } = await supabase.from('plan_reads').insert({ user_id: userId, month: monthStart, block_id: blockId });
  if (error) throw error;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 월간 성찰(돌아보기) — block_monthly_plans.result_text (2026-12-10 시안 C)
/** 그 달 블록별 계획·돌아보기 행(지난달 「이어갈 것」·지난달 돌아보기용) */
export async function loadMonthPlans(userId, monthStart) {
  return supabase.from('block_monthly_plans').select('*').eq('user_id', userId).eq('month_start', monthStart)
    .then(must('월 실천계획 불러오기')).then((d) => d || []);
}

/** 블록의 그 달 돌아보기 저장(null이면 비우기). 계획을 적은 달에만 쓰므로 행은 이미 있다 */
export async function saveReview(userId, { blockId, monthStart, resultText }) {
  const rows = await supabase.from('block_monthly_plans').update({ result_text: resultText })
    .eq('user_id', userId).eq('block_id', blockId).eq('month_start', monthStart).select('id')
    .then(must('돌아보기 저장'));
  if (!rows?.length) throw new RepoError(new Error('그 달 계획 행이 없습니다'), '돌아보기 저장');
  return rows[0];
}
