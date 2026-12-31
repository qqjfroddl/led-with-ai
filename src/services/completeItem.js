// 할일·루틴 완료 저장 — 화면(체크칸)과 떨어져 있어 어느 메뉴에서도 쓸 수 있다.
// 쓰는 곳: 오늘 화면 체크칸(setTodoDone) · 집중 타이머 「다 끝났어요」(completeItem)
import { supabase as defaultClient } from '../config/supabase.js';

const must = ({ data, error }) => { if (error) throw error; return data; };

/** 할일 완료/취소 + 이어진 프로젝트 할일 맞추기. 프로젝트 맞추기가 실패해도 할일 저장은 유지한다 */
export async function setTodoDone(todoId, isDone, client = defaultClient) {
  const stamp = (on) => ({ is_done: on, done_at: on ? new Date().toISOString() : null });
  const todo = must(await client.from('todos').update(stamp(isDone)).eq('id', todoId).select().single());
  if (!todo?.project_task_id) return todo;
  try {
    // 이월·포기한 원본은 빼고, 이어진 할일이 모두 끝났을 때만 프로젝트 할일도 끝난 것으로 본다
    const linked = must(await client.from('todos').select('is_done').eq('project_task_id', todo.project_task_id)
      .is('deleted_at', null).is('carried_over_at', null).is('skipped_at', null)) || [];
    const allDone = linked.length > 0 && linked.every((t) => t.is_done);
    must(await client.from('project_tasks').update(stamp(allDone)).eq('id', todo.project_task_id));
  } catch (e) {
    console.error('[completeItem] 프로젝트 할일 맞추기 실패', e);
  }
  return todo;
}

/**
 * 타이머 대상 하나를 완료로. 지금 어떤 화면을 보고 있든 DB에 바로 저장한다.
 * @param {{kind:'todo'|'routine', id:string}} target
 * @param {{userId:string, date:string}} ctx  date = 집중한 날(루틴은 그날 칸에 체크)
 * @returns {Promise<'done'|'already'|'gone'>} gone = 지웠거나 다른 날로 옮긴 할일
 */
export async function completeItem(target, { userId, date }, client = defaultClient) {
  if (target.kind === 'routine') {
    const r = must(await client.from('routines').select('id, deleted_at').eq('id', target.id).maybeSingle());
    if (!r || r.deleted_at) return 'gone';
    must(await client.from('routine_logs').upsert(
      { user_id: userId, routine_id: target.id, date, checked: true }, { onConflict: 'user_id,routine_id,date' }));
    return 'done';
  }
  const t = must(await client.from('todos').select('id, is_done, deleted_at, carried_over_at, skipped_at').eq('id', target.id).maybeSingle());
  if (!t || t.deleted_at || t.carried_over_at || t.skipped_at) return 'gone';
  if (t.is_done) return 'already';
  await setTodoDone(target.id, true, client);
  return 'done';
}
