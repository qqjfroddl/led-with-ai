// 할일 시각·알림 (2026-11-30 소장님 피드백: "오늘 시간 약속이 있으면 … 알람이 울리도록, 시간도 표시")
// 할일 줄의 달력 버튼 → 「날짜·시간」 창 맨 위에 시간·알림 칸. 날짜를 누르면 바로 옮겨지는 기존 동작은 그대로 둔다.
// 저장: todos.due_time(시각) · todos.remind_before(몇 분 전, 비면 알림 없음). 보내기는 /api/push-tick(1분마다).
import { supabase } from '../config/supabase.js';
import { isNotMigrated } from '../services/lifeBlocksRepo.js';
import { toast } from '../utils/toast.js';
import { gcalUrl } from './gcalLink.js';

export const REMIND_OPTIONS = [
  { v: null, label: '없음' },
  { v: 0, label: '정각' },
  { v: 10, label: '10분 전' },
  { v: 30, label: '30분 전' },
  { v: 60, label: '1시간 전' },
];

/** 'HH:MM[:SS]' → 'HH:MM', 아니면 '' */
export const hhmm = (t) => (/^\d{2}:\d{2}/.test(String(t || '')) ? String(t).slice(0, 5) : '');

/** 할일 줄 제목 앞에 붙는 시각 표시 HTML */
export function timeBadgeHtml(todo) {
  const t = hhmm(todo?.due_time);
  if (!t) return '';
  const r = todo.remind_before;
  const bell = r != null ? '<i class="todo-time-bell" data-lucide="bell" aria-hidden="true"></i>' : '';
  const label = r != null ? `${t} · ${REMIND_OPTIONS.find((o) => o.v === r)?.label || `${r}분 전`} 알림` : `${t}`;
  return `<span class="todo-time${todo.is_done ? ' is-done' : ''}" title="${label}" aria-label="${label}">${bell}${t}</span>`;
}

/** 저장할 값 정리(순수 — 테스트 대상). 시간이 없으면 알림도 없다 */
export function cleanTime(time, remind) {
  const t = hhmm(time);
  if (!t) return { due_time: null, remind_before: null };
  const r = remind === null || remind === undefined || remind === '' ? null : Number(remind);
  return { due_time: t, remind_before: Number.isInteger(r) && r >= 0 && r <= 1440 ? r : null };
}

/** 「날짜·시간」 창 맨 위에 시간·알림 칸을 그린다. onSaved()는 저장 뒤 목록 다시 그리기 */
export function mountTodoTimePanel(todo, { onSaved, close } = {}) {
  const body = document.querySelector('#todo-date-modal .date-modal-body');
  if (!body || !todo) return;
  body.querySelector('.tt-panel')?.remove();
  const cur = { time: hhmm(todo.due_time), remind: todo.due_time ? todo.remind_before ?? null : 10 };
  const el = document.createElement('section');
  el.className = 'tt-panel';
  el.innerHTML = `
    <div class="tt-row">
      <label class="tt-label" for="tt-time">시간</label>
      <input id="tt-time" class="tt-time" type="time" step="300" value="${cur.time}">
      <button type="button" class="tt-clear" data-tt="clear"${cur.time ? '' : ' hidden'}>시간 지우기</button>
    </div>
    <div class="tt-row">
      <span class="tt-label" id="tt-remind-l">알림</span>
      <div class="tt-chips" role="group" aria-labelledby="tt-remind-l">
        ${REMIND_OPTIONS.map((o) => `<button type="button" class="tt-chip" data-tt-remind="${o.v ?? ''}" aria-pressed="${cur.remind === o.v}">${o.label}</button>`).join('')}
      </div>
    </div>
    <p class="tt-note">알림은 꾸미기 › 폰 알림을 켠 기기로 갑니다(최대 1분 늦을 수 있음).</p>
    <div class="tt-acts">
      <a class="tt-gcal" data-tt="gcal" target="_blank" rel="noopener" title="구글 캘린더가 제목·시각이 채워진 채로 열립니다. 「저장」을 누르면 들어갑니다">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v4M10 16h4"/></svg>구글 캘린더에 추가</a>
      <button type="button" class="tt-save" data-tt="save">시간 저장</button>
    </div>
    <div class="tt-divider"><span>또는 날짜를 누르면 그날로 옮깁니다</span></div>`;
  body.prepend(el);
  const timeInput = el.querySelector('#tt-time');
  const gcal = el.querySelector('[data-tt="gcal"]');
  const paint = () => {
    // 지금 고른 시각으로 구글 캘린더 일정 화면 주소를 만든다(시각이 없으면 그날 종일)
    gcal.href = gcalUrl({ title: todo.title, date: todo.date, time: timeInput.value, details: todo.memo ? `${todo.memo}\n\n— 인생관리 앱에서 보낸 일정` : '' });
    el.querySelectorAll('[data-tt-remind]').forEach((b) => {
      const v = b.dataset.ttRemind === '' ? null : Number(b.dataset.ttRemind);
      b.setAttribute('aria-pressed', String(v === cur.remind));
      b.disabled = !timeInput.value;
    });
    el.querySelector('[data-tt="clear"]').hidden = !timeInput.value;
  };
  timeInput.addEventListener('input', paint);
  el.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-tt-remind]');
    if (chip) { cur.remind = chip.dataset.ttRemind === '' ? null : Number(chip.dataset.ttRemind); paint(); return; }
    const act = e.target.closest('[data-tt]')?.dataset.tt;
    if (act === 'clear') { timeInput.value = ''; paint(); return; }
    if (act !== 'save') return;
    const patch = cleanTime(timeInput.value, cur.remind);
    const btn = e.target.closest('[data-tt]');
    btn.disabled = true;
    try {
      const { error } = await supabase.from('todos').update(patch).eq('id', todo.id);
      if (error) {
        if (isNotMigrated(error)) { toast('할일 시간 기능은 곧 열립니다.'); return; }
        throw error;
      }
      toast(patch.due_time ? `${patch.due_time}${patch.remind_before != null ? ` · ${REMIND_OPTIONS.find((o) => o.v === patch.remind_before)?.label} 알림` : ''}으로 저장했습니다` : '시간을 지웠습니다', 'success');
      close?.();
      await onSaved?.();
    } catch (err) {
      console.error('할일 시간 저장 실패', err);
      toast('시간 저장 중 오류가 발생했습니다.');
    } finally {
      btn.disabled = false;
    }
  });
  paint();
  timeInput.focus({ preventScroll: true });
}
