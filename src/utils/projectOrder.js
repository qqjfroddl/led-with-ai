// 프로젝트 순서·영역 이동 계산 — 화면과 분리한 순수 함수(테스트 대상). 2026-12-26 소장님 요청
// 규칙: 순서값(display_order)이 없는 것 = 새로 만든 것 → 맨 위(최근 것부터). 한 번이라도 옮긴 영역은 10, 20, 30…으로 매긴다.
import { ORDER_STEP } from './todoOrder.js';

export function sortProjects(projects = []) {
  return [...projects].sort((a, b) => {
    const ao = a.display_order ?? null;
    const bo = b.display_order ?? null;
    if (ao === null && bo !== null) return -1;
    if (ao !== null && bo === null) return 1;
    if (ao !== bo) return ao - bo;
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
  });
}

/**
 * id 프로젝트를 category 영역의 beforeId 앞(null이면 맨 끝)에 놓을 때 바꿀 것만 돌려준다.
 * projects = 화면에 보이는(진행중) 프로젝트. 제자리면 빈 배열.
 * @returns {{id: string, patch: {display_order: number, category?: string}}[]}
 */
export function planProjectMove(projects, id, category, beforeId = null) {
  const moved = projects.find((p) => p.id === id);
  if (!moved || beforeId === id) return [];
  const inTarget = sortProjects(projects.filter((p) => p.category === category));
  const next = inTarget.filter((p) => p.id !== id);
  const at = beforeId ? next.findIndex((p) => p.id === beforeId) : -1;
  next.splice(at < 0 ? next.length : at, 0, moved);
  if (moved.category === category && next.every((p, i) => p.id === inTarget[i].id)) return [];
  return next.flatMap((p, i) => {
    const patch = {};
    if (p.display_order !== (i + 1) * ORDER_STEP) patch.display_order = (i + 1) * ORDER_STEP;
    if (p.category !== category) patch.category = category;
    return Object.keys(patch).length ? [{ id: p.id, patch }] : [];
  });
}

/** ↑(-1)·↓(+1) 단추: 같은 영역 안에서 한 칸 */
export function planProjectStep(projects, id, dir) {
  const me = projects.find((p) => p.id === id);
  if (!me) return [];
  const list = sortProjects(projects.filter((p) => p.category === me.category));
  const i = list.findIndex((p) => p.id === id);
  const j = i + dir;
  if (j < 0 || j >= list.length) return [];
  const before = dir < 0 ? list[j] : list[j + 1];
  return planProjectMove(projects, id, me.category, before?.id ?? null);
}
