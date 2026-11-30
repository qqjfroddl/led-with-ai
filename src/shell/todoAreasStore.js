// 할일 영역 설정 — 계정에 저장(user_prefs.todo_areas, supabase/create_user_prefs.sql)하고 모든 기기에 같이 적용.
// 화면은 <html data-areas="work job"> · data-area-single 로 CSS가 탭을 숨기고, 셀렉트는 filterAreaSelect로 거른다.
// 빠르게 그리려고 마지막 값을 localStorage에 두지만, 정본은 DB다(시작할 때 DB 값으로 덮는다).
import { supabase } from '../config/supabase.js';
import { normalizeAreas, pickArea, AREAS } from '../utils/todoAreas.js';

const KEY = 'led-todo-areas';
const ls = () => { try { return window.localStorage; } catch { return null; } };
let areas = (() => { try { return normalizeAreas(JSON.parse(ls()?.getItem(KEY) || 'null')); } catch { return normalizeAreas(null); } })();

export const getAreas = () => areas;

function apply() {
  const root = document.documentElement;
  root.dataset.areas = areas.join(' ');
  if (areas.length === 1) root.dataset.areaSingle = '1'; else delete root.dataset.areaSingle;
  try { ls()?.setItem(KEY, JSON.stringify(areas)); } catch { /* 무시 */ }
  window.dispatchEvent(new CustomEvent('led:todo-areas', { detail: { areas } }));
}

/** 시작: 저장해 둔 값으로 먼저 그리고, DB 값이 오면 덮는다(표가 없거나 실패하면 그대로) */
export async function initTodoAreas() {
  apply();
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data, error } = await supabase.from('user_prefs').select('todo_areas').eq('user_id', user.id).maybeSingle();
    if (error) return;
    const next = normalizeAreas(data?.todo_areas);
    if (next.join() !== areas.join()) { areas = next; apply(); }
  } catch { /* 오프라인 등 — 저장값 유지 */ }
}

/** 바꾸기: 화면 먼저, DB는 뒤에. 실패하면 되돌리고 false */
export async function setAreas(next) {
  const prev = areas;
  areas = normalizeAreas(next);
  apply();
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('로그인 필요');
    const { error } = await supabase.from('user_prefs').upsert({ user_id: user.id, todo_areas: areas }, { onConflict: 'user_id' });
    if (error) throw error;
    return true;
  } catch (e) {
    console.warn('[할일 영역 저장 실패]', e);
    areas = prev; apply();
    return false;
  }
}

/** 영역 <select>에서 꺼진 영역을 뺀다. keep(수정 중인 원래 값)은 남긴다. 고른 값이 꺼져 있으면 켜진 첫 영역으로 */
export function filterAreaSelect(select, keep = null) {
  if (!select) return;
  for (const opt of select.options) {
    const off = AREAS.some((a) => a.id === opt.value) && !areas.includes(opt.value) && opt.value !== keep;
    opt.hidden = off; opt.disabled = off;
  }
  if (select.value !== keep) select.value = pickArea(areas, select.value);
}
