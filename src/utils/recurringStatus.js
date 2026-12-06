// 반복업무 진행중/완료 판정과 보기 방식 저장
// 완료 = 종료일(end_date)이 오늘이거나 이미 지난 것. 별도 상태 컬럼 없이 end_date 하나로 판정한다.
// (「완료」 버튼은 end_date를 오늘로 넣는다 → 누르는 즉시 완료 탭으로 이동)

export const RECURRING_VIEW_STORAGE_KEY = 'led-recurring-view-mode';
export const RECURRING_VIEW_MODES = ['card', 'list'];

/** 반복업무가 완료(종료) 상태인가. 날짜는 'YYYY-MM-DD' 문자열 비교 */
export function isRecurringCompleted(task, today) {
  if (!task || !task.end_date || !today) return false;
  return task.end_date <= today;
}

/** 진행중/완료로 나눈다. 원래 순서는 유지 */
export function splitRecurringByStatus(tasks, today) {
  const inProgress = [];
  const completed = [];
  for (const task of tasks || []) {
    (isRecurringCompleted(task, today) ? completed : inProgress).push(task);
  }
  return { inProgress, completed };
}

/** 저장된 보기 방식을 검증해 돌려준다. 이상한 값이면 카드 */
export function normalizeRecurringViewMode(value) {
  return RECURRING_VIEW_MODES.includes(value) ? value : 'card';
}
