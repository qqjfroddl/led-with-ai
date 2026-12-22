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

/**
 * 손으로 친 시각 → 'HH:MM', 못 알아들으면 null (순수 — 테스트 대상). 빈칸은 ''
 * 2026-12-22 소장님: 「시간을 꼭 클릭해서만 넣어야 한다. 숫자로 바로 넣게」 — 폰 숫자 자판으로 콜론 없이 치게 한다.
 * 알아듣는 것: 1430 · 930 · 9 · 14:30 · 14.30 · 2시 · 2시반 · 2시 30분 · 오후 2시 · 오전 9:30 · 2pm
 */
export function parseTimeText(text) {
  let s = String(text ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return '';
  let ampm = null;
  const mark = s.match(/^(오전|오후|am|pm)|(오전|오후|am|pm)$/);
  if (mark) { ampm = /오후|pm/.test(mark[0]) ? 'pm' : 'am'; s = s.replace(mark[0], ''); }
  let h; let m;
  let r;
  if ((r = s.match(/^(\d{1,2})시(반|(\d{1,2})분?)?$/))) { h = +r[1]; m = r[2] === '반' ? 30 : r[3] ? +r[3] : 0; }
  else if ((r = s.match(/^(\d{1,2})[:.](\d{2})$/))) { h = +r[1]; m = +r[2]; }
  else if ((r = s.match(/^\d{1,4}$/))) {
    const d = r[0];
    if (d.length <= 2) { h = +d; m = 0; } else { h = +d.slice(0, -2); m = +d.slice(-2); }
  } else return null;
  if (ampm === 'pm' && h >= 1 && h <= 11) h += 12;
  if (ampm === 'am' && h === 12) h = 0;
  if (!(h >= 0 && h <= 23 && m >= 0 && m <= 59)) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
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
      <input id="tt-time" class="tt-time" type="text" inputmode="numeric" autocomplete="off" maxlength="12"
        placeholder="1430" aria-describedby="tt-time-hint" value="${cur.time}">
      <span class="tt-pick" title="시계에서 고르기">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
        <input class="tt-pick-native" type="time" step="300" value="${cur.time}" aria-label="시계에서 시간 고르기" tabindex="-1">
      </span>
      <button type="button" class="tt-clear" data-tt="clear"${cur.time ? '' : ' hidden'}>시간 지우기</button>
    </div>
    <p class="tt-hint" id="tt-time-hint">숫자로 바로 써도 됩니다 — 1430 → 14:30, 930 → 09:30, 「오후 2시」도 됩니다</p>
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
  const pickInput = el.querySelector('.tt-pick-native');
  const hint = el.querySelector('#tt-time-hint');
  const HINT = hint.textContent;
  /** 칸의 글자 → 'HH:MM' · '' · null(못 알아들음) */
  const timeVal = () => parseTimeText(timeInput.value);
  const gcal = el.querySelector('[data-tt="gcal"]');
  const paint = () => {
    // 지금 고른 시각으로 구글 캘린더 일정 화면 주소를 만든다(시각이 없으면 그날 종일)
    const t = timeVal();
    const bad = t === null;
    timeInput.setAttribute('aria-invalid', String(bad));
    hint.textContent = bad ? '시간을 알아보지 못했습니다. 예: 1430, 9:30, 오후 2시' : HINT;
    hint.classList.toggle('is-bad', bad);
    gcal.href = gcalUrl({ title: todo.title, date: todo.date, time: t || '', details: todo.memo ? `${todo.memo}\n\n— 인생관리 앱에서 보낸 일정` : '' });
    el.querySelectorAll('[data-tt-remind]').forEach((b) => {
      const v = b.dataset.ttRemind === '' ? null : Number(b.dataset.ttRemind);
      b.setAttribute('aria-pressed', String(v === cur.remind));
      b.disabled = !t;
    });
    el.querySelector('[data-tt="clear"]').hidden = !timeInput.value;
  };
  timeInput.addEventListener('input', paint);
  // 칸을 떠나면 알아들은 대로 14:30 꼴로 바꿔 보여 준다
  timeInput.addEventListener('blur', () => { const t = timeVal(); if (t) timeInput.value = t; paint(); });
  // 시계에서 고르면 글자 칸에 넣는다
  pickInput.addEventListener('input', () => { timeInput.value = pickInput.value; paint(); });
  pickInput.addEventListener('change', () => { timeInput.value = pickInput.value; paint(); });
  // Enter = 시간 저장
  timeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); el.querySelector('[data-tt="save"]').click(); }
  });
  el.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-tt-remind]');
    if (chip) { cur.remind = chip.dataset.ttRemind === '' ? null : Number(chip.dataset.ttRemind); paint(); return; }
    const act = e.target.closest('[data-tt]')?.dataset.tt;
    if (act === 'clear') { timeInput.value = ''; pickInput.value = ''; paint(); timeInput.focus(); return; }
    if (act !== 'save') return;
    const typed = timeVal();
    if (typed === null) { paint(); timeInput.focus(); toast('시간을 알아보지 못했습니다. 예: 1430, 9:30, 오후 2시'); return; }
    timeInput.value = typed;
    const patch = cleanTime(typed, cur.remind);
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
  // 폰에서는 창을 열자마자 숫자 자판이 달력을 가리지 않게, 마우스가 있는 기기에서만 바로 커서를 둔다
  if (window.matchMedia?.('(pointer: fine)').matches) timeInput.focus({ preventScroll: true });
}
