// 할일 영역(Work·Job·Growth·Personal) 켜고 끄기 — 순수 로직(테스트 대상). 2026-11-30 소장님 결정
//  - 끄면 「새로 넣을 때」 고를 수 없게만 한다. 이미 있는 그 영역 할일은 숨기지 않는다(사라진 것처럼 보이지 않게)
//  - 최소 하나는 켜져 있다. 하나만 켜면 영역 탭·제목 없이 「할일」 하나로 보인다
export const AREAS = [
  { id: 'work', label: 'Work' },
  { id: 'job', label: 'Job' },
  { id: 'self_dev', label: 'Growth' },
  { id: 'personal', label: 'Personal' },
];
export const ALL_AREAS = AREAS.map((a) => a.id);

/** 저장값을 믿지 않는다 — 모르는 값·중복은 버리고 정해진 순서로. 비면 전부 */
export function normalizeAreas(raw) {
  const set = new Set(Array.isArray(raw) ? raw : []);
  const out = ALL_AREAS.filter((id) => set.has(id));
  return out.length ? out : [...ALL_AREAS];
}

/** 한 영역 켜고 끄기. 마지막 하나는 끌 수 없다(그대로 돌려주고 blocked) */
export function toggleArea(areas, id) {
  const cur = normalizeAreas(areas);
  if (!ALL_AREAS.includes(id)) return { areas: cur, blocked: false };
  if (cur.includes(id)) {
    if (cur.length === 1) return { areas: cur, blocked: true };
    return { areas: cur.filter((x) => x !== id), blocked: false };
  }
  return { areas: normalizeAreas([...cur, id]), blocked: false };
}

/** 새로 넣을 때 쓸 영역 — 지금 고른 것이 꺼져 있으면 켜진 첫 영역 */
export const pickArea = (areas, current) => (normalizeAreas(areas).includes(current) ? current : normalizeAreas(areas)[0]);
