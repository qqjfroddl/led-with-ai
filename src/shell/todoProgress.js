// 할일 「진행중」(교안 방식: 빈칸 → ／ 진행중 → ✕ 완료) — 2026-11-30 소장님 피드백 3-c
// 꾸미기 › 체크 모양 「／✕ 진행중」을 고른 기기에서만 세 단계로 동작한다. 다른 모양은 지금처럼 한 번에 완료.
// 진행중 여부는 DB(todos.started_at)에 두고, 화면에서는 체크칸의 data-started="1"로 표시한다(CSS가 ／를 그린다).
import { supabase } from '../config/supabase.js';
import { isNotMigrated } from '../services/lifeBlocksRepo.js';
import { getLook } from './shell.js';

/**
 * 체크칸을 눌렀을 때 할 일 (순수 함수 — 테스트 대상)
 * @param {{ mode: boolean, started: boolean, checked: boolean }} s  checked = 누른 뒤의 체크 상태
 * @returns {'start'|'done'|'reset'|'undo'}
 *   start = 진행중으로(체크는 되돌림) · done = 완료 · reset = 완료 취소하고 진행중도 지움(빈칸) · undo = 완료 취소
 */
export function progressStep({ mode, started, checked }) {
  if (!mode) return checked ? 'done' : 'undo';
  if (checked) return started ? 'done' : 'start';
  return 'reset';
}

export const isProgressMode = () => getLook().check === 'progress';

/** 진행중 표시/지우기. 칸이 아직 없으면(운영 DB 반영 전) 'unsupported' */
export async function setTodoStarted(todoId, on) {
  const { error } = await supabase.from('todos').update({ started_at: on ? new Date().toISOString() : null }).eq('id', todoId);
  if (error) {
    if (isNotMigrated(error)) return 'unsupported';
    throw error;
  }
  return 'ok';
}

/** 화면의 체크칸 표시만 바꾼다(다시 그리기 전에도 바로 보이게) */
export function markStarted(todoId, on) {
  const box = document.querySelector(`.todo-item[data-todo-id="${CSS.escape(String(todoId))}"] input[type="checkbox"]`);
  if (!box) return null;
  if (on) box.dataset.started = '1'; else delete box.dataset.started;
  return box;
}
