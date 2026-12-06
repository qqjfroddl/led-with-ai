// 목록 화면(프로젝트·반복업무)의 카드/리스트 보기 방식 — 기기별로 기억한다
import { normalizeRecurringViewMode } from './recurringStatus.js';

export const PROJECT_VIEW_STORAGE_KEY = 'led-project-view-mode';

export function readViewMode(key) {
  try {
    return normalizeRecurringViewMode(localStorage.getItem(key));
  } catch {
    return 'card';
  }
}

export function saveViewMode(key, mode) {
  try {
    localStorage.setItem(key, normalizeRecurringViewMode(mode));
  } catch {
    // 저장이 막힌 브라우저(사생활 보호 모드 등)는 이번 화면에서만 유지
  }
}
