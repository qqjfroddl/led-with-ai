// 오늘 화면 ↔ 집중 타이머(features/focusTimer) 연결.
// - 타이머 카드에 위젯을 붙인다
// - 할일·루틴 줄마다 ▶(이 일로 집중)와 「⏱ 40분」 누적 배지를 붙인다(목록이 다시 그려져도 자동으로 다시 붙음)
// - 타이머 「다 끝났어요 ✓」 → 그 할일·루틴 체크(자동 체크는 하지 않는다 — 사용자가 끝났다고 할 때만)
import { initFocusTimer, mountWidget, spentBadgeHtml, playButtonHtml } from '../features/focusTimer/index.js';
import { getToday } from '../utils/date.js';
import { supabase } from '../config/supabase.js';
import { createDbStore } from '../features/focusTimer/timerDbStore.js';
import { isNotMigrated } from '../services/lifeBlocksRepo.js';

let inited = false;
let observer = null;

const ITEM_SEL = '.routine-item[data-routine-id], .todo-item[data-todo-id]';

function targetOf(item) {
  const isRoutine = item.matches('.routine-item');
  const id = isRoutine ? item.dataset.routineId : item.dataset.todoId;
  const titleEl = isRoutine ? item.querySelector('span') : item.querySelector('.todo-title');
  return { kind: isRoutine ? 'routine' : 'todo', id, title: (titleEl?.textContent || '').trim() };
}

function decorate(item) {
  const t = targetOf(item);
  if (!t.id) return;
  let slot = item.querySelector(':scope .ft-slot');
  if (!slot) {
    slot = document.createElement('span');
    slot.className = 'ft-slot';
    // 할일은 제목 칸 바로 옆(같은 줄, 폰에서도 아래로 떨어지지 않게), 루틴은 줄 끝
    const titleBox = item.querySelector('.todo-title')?.parentElement;
    if (titleBox && titleBox !== item) titleBox.insertAdjacentElement('afterend', slot); else item.appendChild(slot);
  }
  // ▶ 클릭은 타이머 모듈이 문서 단위로 받고 할일 줄 클릭으로 번지지 않게 막는다
  slot.innerHTML = spentBadgeHtml(t.kind, t.id, getToday()) + playButtonHtml(t);
}

function decorateAll(root = document) {
  root.querySelectorAll?.(ITEM_SEL).forEach(decorate);
}

function onComplete(target) {
  const sel = target.kind === 'routine' ? `.routine-item[data-routine-id="${target.id}"]` : `.todo-item[data-todo-id="${target.id}"]`;
  const box = document.querySelector(`${sel} input[type="checkbox"]`);
  if (box && !box.checked && !box.disabled) box.click(); // 기존 체크 처리(저장·취소선)를 그대로 탄다
}

export function mountTodayTimer(el, { userId } = {}) {
  if (!el) return;
  if (!inited) {
    inited = true;
    initFocusTimer({
      // 집중 시간은 DB(focus_sessions)에 쌓는다. 테이블이 없으면 기기 저장으로 동작
      store: userId ? createDbStore({ supabase, userId, isNotMigrated, today: () => getToday(), onLoad: () => decorateAll() }) : undefined,
      getToday: () => getToday(),
      // 고르기 화면의 대상 목록 = 지금 화면에 있는 안 끝난 할일·루틴
      getTargets: () => [...document.querySelectorAll(ITEM_SEL)].filter((el) => !el.querySelector('input[type="checkbox"]')?.checked).map(targetOf),
      onComplete,
      onSpentChange: () => decorateAll(),
    });
  }
  mountWidget(el);
  observer?.disconnect();
  const board = document.getElementById('app-main') || document.body;
  observer = new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (n.nodeType !== 1 || n.closest?.('.ft-slot')) continue;
      if (n.matches?.(ITEM_SEL)) decorate(n); else decorateAll(n);
    }
  });
  observer.observe(board, { childList: true, subtree: true });
  decorateAll();
}
