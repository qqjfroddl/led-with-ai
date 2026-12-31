// 오늘 화면 ↔ 집중 타이머(features/focusTimer) 연결.
// - 타이머 카드에 위젯을 붙인다
// - 할일·루틴 줄마다 ▶(이 일로 집중)와 「⏱ 40분」 누적 배지를 붙인다(목록이 다시 그려져도 자동으로 다시 붙음)
// - 타이머 「다 끝났어요 ✓」 → 어느 메뉴에 있든 그 할일·루틴을 바로 완료로 저장(자동 체크는 하지 않는다 — 사용자가 끝났다고 할 때만)
import { initFocusTimer, mountWidget, spentBadgeHtml, playButtonHtml, pushAlsoOn } from '../features/focusTimer/index.js';
import { getToday } from '../utils/date.js';
import { supabase } from '../config/supabase.js';
import { createDbStore } from '../features/focusTimer/timerDbStore.js';
import { isNotMigrated } from '../services/lifeBlocksRepo.js';
import { completeItem } from '../services/completeItem.js';
import { toast } from '../utils/toast.js';
import { isProgressMode, setTodoStarted, markStarted } from './todoProgress.js';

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

/**
 * 「다 끝났어요」 — 화면의 체크칸을 대신 누르지 않고 바로 저장한다(2026-12-31 소장님).
 * 예전에는 오늘 화면에 그 줄이 보일 때만 체크됐고, 「／✕ 진행중」 모양이면 진행중에서 멈췄다.
 */
async function onComplete(target, { date } = {}, userId) {
  const name = `「${target.title}」`;
  try {
    const r = await completeItem(target, { userId, date: date || getToday() });
    if (r === 'gone') { toast(`${name} 지웠거나 다른 날로 옮긴 일이라 완료로 바꾸지 않았습니다`, 'warn'); return; }
    toast(r === 'already' ? `${name} 이미 완료되어 있습니다` : `${name} 완료했습니다`, 'success');
    window.dispatchEvent(new CustomEvent('led:item-completed', { detail: target }));
  } catch (e) {
    console.error('[todayTimer] 완료 저장 실패', e);
    toast(`${name} 완료로 저장하지 못했습니다. 오늘 화면에서 체크해 주세요`, 'error');
  }
}

/**
 * 타이머가 끝나면 폰 알림(2026-11-30 소장님 피드백 1-e): 진행 중이면 「끝날 시각」을 적고, 그 밖(멈춤·그만·답함)은 지운다.
 * 보내기는 서버(/api/push-tick, 1분마다)가 한다 — 화면이 꺼진 폰에도 가도록. 표가 아직 없으면 조용히 넘어간다.
 */
let alarmChain = Promise.resolve();
function syncAlarm(userId, run) {
  if (!userId) return;
  alarmChain = alarmChain.then(() => writeAlarm(userId, run)); // 차례대로 — 빠르게 연달아 눌러도 마지막 상태가 남는다
}
async function writeAlarm(userId, run) {
  try {
    if (run && run.status === 'running' && pushAlsoOn()) {
      const { error } = await supabase.from('focus_alarms').upsert({
        user_id: userId,
        due_at: new Date(run.endAt).toISOString(),
        title: run.target?.title ? run.target.title.slice(0, 200) : null,
        minutes: Math.max(1, Math.round(run.totalMs / 60000)),
      }, { onConflict: 'user_id' });
      if (error && !isNotMigrated(error)) throw error;
    } else {
      const { error } = await supabase.from('focus_alarms').delete().eq('user_id', userId);
      if (error && !isNotMigrated(error)) throw error;
    }
  } catch (e) {
    console.warn('[todayTimer] 폰 알림 예약 실패(타이머는 그대로 동작)', e?.message || e);
  }
}

/** 「／✕ 진행중」 모양이면 ▶로 시작한 할일을 진행중으로 (아직 빈칸일 때만) */
function markTodoStarted(run) {
  if (!run || run.status !== 'running' || run.target?.kind !== 'todo' || !isProgressMode()) return;
  const box = document.querySelector(`.todo-item[data-todo-id="${CSS.escape(String(run.target.id))}"] input[type="checkbox"]`);
  if (!box || box.checked || box.disabled || box.dataset.started === '1') return;
  markStarted(run.target.id, true);
  setTodoStarted(run.target.id, true)
    .then((r) => { if (r === 'unsupported') markStarted(run.target.id, false); })
    .catch((e) => { markStarted(run.target.id, false); console.warn('[todayTimer] 진행중 표시 실패', e?.message || e); });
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
      onComplete: (target, ctx) => onComplete(target, ctx, userId),
      onSpentChange: () => decorateAll(),
      onRunChange: (run) => { syncAlarm(userId, run); markTodoStarted(run); },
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
