// 집중 타이머 위젯·컨트롤러 (2026-11-29, 장준식)
// 책임 분리: 시간 계산은 timerCore(순수), 저장은 store(어댑터), 신호는 timerAlerts, 이 파일은 상태 전이와 그리기만 한다.
// 상태는 모듈에 하나 — 동시에 타이머는 하나라는 규칙을 구조로 지킨다.
//
// 그리기 원칙: 화면 모드(고르기·진행·멈춤·끝 질문)가 바뀔 때만 위젯을 통째로 다시 그리고,
// 매 초에는 시계 글자·진행 막대만 바꾼다 — 직접 입력 칸에 글을 쓰는 중에 커서가 날아가지 않게.

import {
  PRESETS, EXTEND_OPTIONS, MIN_MINUTES, MAX_MINUTES,
  clampMinutes, normalizeTarget, targetKey, sameTarget,
  startRun, remainingMs, isDue, pauseRun, resumeRun, finishRun, stopRun, extendRun, resolveOnLoad,
  formatClock, formatMinutes, dateInZone,
} from './timerCore.js';
import { createLocalStore } from './timerStore.js';
import { unlockAudio, beep, scheduleBeepIn, vibrate, blinkTitle, stopBlink, notifyIfGranted } from './timerAlerts.js';
import { confirmDialog } from '../../utils/confirm.js';
import { toast } from '../../utils/toast.js';

/** 「그냥 집중」도 하루 합계에는 들어간다 — 저장 키 'focus:free' */
export const FREE = { kind: 'focus', id: 'free' };

const ICON = {
  play: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z"/></svg>',
  watch: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></svg>',
  soundOn: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
};

const DEFAULT_MINUTES = 25;

let S = null; // 초기화 전에는 null

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ───────────────────────── 공개 API ─────────────────────────

/**
 * 한 번 호출한다. 다시 부르면 앞의 것을 정리하고 새로 시작한다(진행 중 타이머는 저장소에 있으니 이어진다).
 * @param {object} [o]
 * @param {object} [o.store]          저장 어댑터 (기본 createLocalStore())
 * @param {(target)=>void} [o.onComplete]   「다 끝났어요」 — 실제 체크는 오늘 화면이 한다
 * @param {({kind,id,date,minutes,added})=>void} [o.onSpentChange]  누적이 바뀔 때마다. minutes = 그 대상·그날의 새 누적
 * @param {()=>string} [o.getToday]   'YYYY-MM-DD' (기본: Asia/Seoul 오늘)
 * @param {()=>Array<{kind,id,title}>} [o.getTargets]  고르기 화면의 할일·루틴 목록 (없으면 「그냥 집중」만)
 * @param {()=>number} [o.now]        시계 주입 (테스트·시연용, 기본 Date.now)
 */
export function initFocusTimer(o = {}) {
  if (S) destroy();
  const now = typeof o.now === 'function' ? o.now : () => Date.now();
  const store = o.store || createLocalStore();
  S = {
    store,
    now,
    onComplete: o.onComplete || (() => {}),
    onSpentChange: o.onSpentChange || (() => {}),
    getToday: o.getToday || (() => dateInZone(now(), 'Asia/Seoul')),
    getTargets: o.getTargets || (() => []),
    run: null,
    widgets: new Set(),
    pick: { minutes: clampMinutes(store.getPref?.('lastMinutes')) || DEFAULT_MINUTES, custom: '', targetKey: '', extra: null },
    floatEl: null,
    tickHandle: null,
    cancelBeep: null,
    listeners: [],
  };
  try { store.prune?.(S.getToday()); } catch { /* 정리 실패는 기능에 영향 없음 */ }

  on(document, 'click', onDocClick);
  on(document, 'visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });
  on(window, 'pageshow', () => tick()); // 뒤로가기 캐시(bfcache)에서 돌아왔을 때
  on(window, 'storage', onStorage);

  loadFromStore({ signal: false });
  const ready = Promise.resolve(store.ready?.()).then(() => { if (S && S.store === store) loadFromStore({ signal: false }); }).catch(() => {});
  return { ready };
}

/** 오늘 화면 카드 안에 위젯을 붙인다. 반환값을 부르면 뗀다 */
export function mountWidget(el) {
  assertInit();
  if (!el) throw new TypeError('mountWidget(el): el이 필요합니다');
  for (const w of S.widgets) if (w.el === el) return () => unmountWidget(w);
  const w = { el, visible: true, mode: null, observer: null };
  el.classList.add('ft-host');
  el.addEventListener('click', onWidgetClick);
  el.addEventListener('input', onWidgetInput);
  el.addEventListener('change', onWidgetChange);
  el.addEventListener('keydown', onWidgetKey);
  if (typeof IntersectionObserver !== 'undefined') {
    w.visible = false;
    w.observer = new IntersectionObserver((entries) => {
      for (const e of entries) w.visible = e.isIntersecting;
      paintFloat();
    });
    w.observer.observe(el);
  }
  S.widgets.add(w);
  renderWidget(w, true);
  paintFloat();
  return () => unmountWidget(w);
}

/**
 * 할일·루틴 옆 ▶에서 시작. minutes를 안 주면 위젯의 고르기 화면으로 데려간다.
 * @returns {Promise<boolean>} 시작(또는 고르기 화면 열기)했으면 true, 사용자가 취소했으면 false
 */
export async function startFor(target, minutes) {
  assertInit();
  const t = normalizeTarget(target);
  const min = minutes === undefined || minutes === null ? null : clampMinutes(minutes);
  if (minutes !== undefined && minutes !== null && min === null) throw new RangeError(`분은 ${MIN_MINUTES}~${MAX_MINUTES} 사이 정수: ${minutes}`);

  const run = S.run;
  if (run && run.status !== 'done') {
    if (sameTarget(run.target, t)) { revealWidget(); return true; } // 같은 일은 이미 하는 중
    const ok = await confirmDialog(`${runningLabel(run)} 그만하고 바꿀까요?`, { confirmText: '그만하고 바꾸기', cancelText: '계속하기' });
    if (!ok) return false;
    if (!S || S.run?.id !== run.id) return false; // 확인창을 띄운 사이 상태가 바뀌었다(끝났거나 다른 탭에서 그만)
    stop({ quiet: false });
  }
  if (S.run?.status === 'done') dismissDone();

  if (min === null && hasVisibleHost()) {
    setPickTarget(t);
    rerenderAll();
    revealWidget({ focus: '.ft-start' });
    return true;
  }
  if (min === null) setPickTarget(t); // 위젯이 없으면 마지막으로 고른 분으로 바로 시작
  begin(t, min ?? S.pick.minutes);
  return true;
}

export function getSpent(kind, id, date) {
  assertInit();
  return S.store.getSpent(kind, String(id), date || S.getToday());
}

/** 배지 HTML. 0분이면 빈 문자열. 진행 중이면 모듈이 is-live를 걸어 준다 */
export function spentBadgeHtml(kind, id, date) {
  const min = getSpent(kind, id, date);
  if (!min) return '';
  const key = targetKey(kind, String(id));
  const live = S.run && S.run.status !== 'done' && S.run.target && targetKey(S.run.target) === key;
  return `<span class="ft-badge${live ? ' is-live' : ''}" data-ft-badge="${esc(key)}" title="오늘 집중 타이머로 ${formatMinutes(min)}"><span class="ft-badge-icon">${ICON.watch}</span>${formatMinutes(min)}</span>`;
}

/** ▶ 버튼 HTML. 누르면 startFor(target, minutes) — 클릭은 모듈이 문서 단위로 받는다 */
export function playButtonHtml(target, { minutes } = {}) {
  const t = normalizeTarget(target);
  if (!t) return '';
  const key = targetKey(t);
  const live = !!S?.run && S.run.status !== 'done' && S.run.target && targetKey(S.run.target) === key;
  return `<button type="button" class="ft-play${live ? ' is-live' : ''}" aria-pressed="${live}" data-ft-start data-ft-key="${esc(key)}" data-ft-kind="${esc(t.kind)}" data-ft-id="${esc(t.id)}" data-ft-title="${esc(t.title)}"${minutes ? ` data-ft-min="${esc(minutes)}"` : ''} aria-label="「${esc(t.title)}」 집중 타이머 시작" title="집중 타이머">${ICON.play}</button>`;
}

export function getDayTotal(date) {
  assertInit();
  return S.store.getDayTotal(date || S.getToday());
}

export function isRunning() {
  return !!S?.run && S.run.status !== 'done';
}

/** 위젯·미니 타이머·리스너를 모두 뗀다. 진행 중 타이머는 저장소에 남아 다음 init에서 이어진다 */
export function destroy() {
  if (!S) return;
  clearTimeout(S.tickHandle);
  S.cancelBeep?.();
  stopBlink();
  for (const w of [...S.widgets]) unmountWidget(w);
  S.floatEl?.remove();
  for (const [t, ev, fn] of S.listeners) t.removeEventListener(ev, fn);
  S = null;
}

/** 시연·테스트용: 주입한 시계를 건너뛴 뒤 즉시 다시 계산 */
export function refreshNow() {
  if (S) tick();
}

// ───────────────────────── 상태 전이 ─────────────────────────

function begin(target, minutes) {
  unlockAudio(); // 사용자 동작(클릭) 안에서 깨워 둬야 끝날 때 소리가 난다
  stopBlink();
  const run = startRun({ target, minutes, now: S.now(), date: S.getToday() });
  S.pick.minutes = minutes;
  S.store.setPref?.('lastMinutes', minutes);
  setRun(run);
  toast(`${target ? `「${target.title}」 ` : '집중 '}${minutes}분 타이머를 시작했습니다`, 'info');
}

function setRun(run) {
  S.run = run;
  if (run) S.store.saveRunning(run); else S.store.clearRunning();
  scheduleBeep();
  tick();
  rerenderAll();
}

/** 끝까지 했다 (live=화면이 열린 채로 끝남 → 소리·진동·제목) */
function finish({ live }) {
  const run = S.run;
  const done = finishRun(run);
  // 다른 탭이 먼저 처리했으면 두 번 쌓지 않는다
  const cur = S.store.loadRunning();
  if (cur && cur.id === run.id && cur.status === 'done') {
    S.run = cur;
  } else {
    credit(run.target, run.date, done.minutes);
    S.run = done;
    S.store.saveRunning(done);
  }
  // 오디오 시계에 예약해 둔 비프는 보통 제때 이미 울렸다. 아직 안 울렸으면(시계 건너뜀) 취소하고 지금 울린다
  let beepScheduled = !!S.cancelBeep?.scheduled;
  if (beepScheduled && S.cancelBeep.isPending?.()) { S.cancelBeep(); beepScheduled = false; }
  S.cancelBeep = null;
  rerenderAll();
  flashBadge(run.target);
  if (live) signalDone(done, { beepScheduled });
}

/** 중간 그만: 1분 이상 한 만큼만 쌓는다 */
function stop({ quiet }) {
  const run = S.run;
  if (!run || run.status === 'done') return;
  const { minutes } = stopRun(run, S.now());
  const cur = S.store.loadRunning();
  if (!cur || cur.id === run.id) credit(run.target, run.date, minutes); // 다른 탭이 이미 바꿨으면 쌓지 않는다
  if (run.target) setPickTarget(run.target);
  setRun(null);
  if (!quiet) {
    const who = run.target ? `「${run.target.title}」에 ` : '';
    toast(minutes ? `그만했습니다 · ${who}${minutes}분 쌓였습니다` : '그만했습니다 · 1분이 안 돼 쌓지 않았습니다', 'info');
  }
}

function togglePause() {
  const run = S.run;
  if (!run) return;
  if (run.status === 'running') setRun(pauseRun(run, S.now()));
  else if (run.status === 'paused') { unlockAudio(); setRun(resumeRun(run, S.now())); }
}

function extend(minutes) {
  const done = S.run;
  if (!done || done.status !== 'done') return;
  unlockAudio();
  stopBlink();
  setRun(extendRun(done, minutes, S.now(), S.getToday()));
  toast(`${minutes}분 더 합니다`, 'info');
}

function completeDone() {
  const done = S.run;
  if (!done || done.status !== 'done' || !done.target) return;
  const target = { ...done.target };
  dismissDone();
  try { S.onComplete(target); } catch (e) { console.error('[focusTimer] onComplete 오류', e); }
}

function dismissDone() {
  stopBlink();
  if (S.run?.status === 'done' && S.run.target) setPickTarget(S.run.target);
  setRun(null);
}

function credit(target, date, minutes) {
  if (!minutes) return;
  const t = target || FREE;
  const total = S.store.addSpent(t.kind, t.id, date, minutes);
  try { S.onSpentChange({ kind: t.kind, id: t.id, date, minutes: total, added: minutes }); } catch (e) { console.error('[focusTimer] onSpentChange 오류', e); }
}

function loadFromStore({ signal }) {
  const saved = S.store.loadRunning();
  const { run, due } = resolveOnLoad(saved, S.now());
  if (due) {
    S.run = saved; // finish()가 running → done으로 옮기며 한 번만 쌓는다
    finish({ live: signal });
    return;
  }
  S.run = run;
  if (!run) S.store.clearRunning(); // 깨진 값 정리
  scheduleBeep();
  tick();
  rerenderAll();
}

function onStorage(e) {
  if (!S || !e.key || !S.store.keys) return;
  if (e.key === S.store.keys.running) loadFromStore({ signal: false });
  else if (e.key === S.store.keys.spent) rerenderAll();
}

// ───────────────────────── 시계 ─────────────────────────

function tick() {
  if (!S) return;
  clearTimeout(S.tickHandle);
  const run = S.run;
  if (run && run.status === 'running') {
    const t = S.now();
    if (isDue(run, t)) { finish({ live: true }); return; }
    // 다음 초 경계에 맞춰 깨운다. 늦게 깨어나도 다음 계산은 endAt 기준이라 밀리지 않는다
    const left = remainingMs(run, t);
    S.tickHandle = setTimeout(tick, Math.min(1000, (left % 1000) || 1000) + 15);
  }
  paintLive();
  paintFloat();
}

/**
 * 끝나는 순간의 비프를 오디오 시계에 미리 예약한다.
 * 백그라운드 탭에서는 setTimeout이 1분 단위로 묶여 늦게 올 수 있지만 오디오 시계는 제때 간다(데스크톱 크롬).
 */
function scheduleBeep() {
  S.cancelBeep?.();
  S.cancelBeep = null;
  const run = S.run;
  if (!run || run.status !== 'running' || !soundOn()) return;
  const delay = remainingMs(run, S.now());
  S.cancelBeep = scheduleBeepIn(delay);
}

function soundOn() {
  return S.store.getPref?.('sound') !== false;
}

function signalDone(done, { beepScheduled }) {
  const label = done.target ? `「${done.target.title}」 ${done.minutes}분 끝` : `집중 ${done.minutes}분 끝`;
  // 예약 비프가 없었을 때만 지금 울린다 (예약이 있었으면 이미 제때 울렸다)
  if (soundOn() && !beepScheduled) beep();
  vibrate();
  blinkTitle(`⏰ ${label}`);
  notifyIfGranted(label, done.target ? '다 끝났으면 체크해 주세요.' : '잠깐 쉬고 다음 일로 넘어가세요.');
}

// ───────────────────────── 그리기 ─────────────────────────

function modeOf() {
  const r = S.run;
  if (!r) return 'pick';
  return r.status === 'done' ? 'done' : r.status; // running | paused | done
}

function rerenderAll() {
  if (!S) return;
  for (const w of [...S.widgets]) {
    if (!w.el.isConnected) { unmountWidget(w); continue; }
    renderWidget(w, true);
  }
  paintFloat(true);
  paintMarkers();
}

function renderWidget(w, force) {
  const mode = modeOf();
  if (!force && w.mode === mode) return;
  w.mode = mode;
  const active = document.activeElement;
  const keepAct = active && w.el.contains(active) ? active.dataset.ftAct : null; // 다시 그려도 같은 역할 버튼에 포커스를 돌려준다
  w.el.innerHTML = `<div class="ft" data-mode="${mode}">${mode === 'pick' ? pickHtml() : mode === 'done' ? doneHtml() : runHtml()}${footHtml()}</div>`;
  if (keepAct) w.el.querySelector(`[data-ft-act="${keepAct}"]`)?.focus({ preventScroll: true });
}

function pickHtml() {
  const p = S.pick;
  const customActive = !PRESETS.includes(p.minutes);
  const targets = listTargets();
  const todos = targets.filter((t) => t.kind === 'todo');
  const routines = targets.filter((t) => t.kind === 'routine');
  const opt = (t) => `<option value="${esc(targetKey(t))}"${targetKey(t) === p.targetKey ? ' selected' : ''}>${esc(t.title)}</option>`;
  return `
    <div class="ft-label" id="ft-l-min">얼마나</div>
    <div class="ft-presets" role="group" aria-labelledby="ft-l-min">
      ${PRESETS.map((m) => `<button type="button" class="ft-chip" data-ft-act="preset" data-min="${m}" aria-pressed="${p.minutes === m && !customActive}">${m}분</button>`).join('')}
      <label class="ft-custom${customActive ? ' is-on' : ''}"><input type="number" inputmode="numeric" min="${MIN_MINUTES}" max="${MAX_MINUTES}" step="1" data-ft-act="custom" value="${customActive ? p.minutes : esc(p.custom)}" placeholder="직접" aria-label="직접 입력(${MIN_MINUTES}~${MAX_MINUTES}분)"><span>분</span></label>
    </div>
    <p class="ft-error" role="alert" hidden>${MIN_MINUTES}~${MAX_MINUTES}분 사이 숫자로 적어 주세요</p>
    <label class="ft-label" for="ft-target">무엇을 <span>고르면 그 일에 시간이 쌓입니다</span></label>
    <select id="ft-target" class="ft-select" data-ft-act="target">
      <option value="">고르지 않음 — 그냥 집중</option>
      ${todos.length ? `<optgroup label="오늘 할일">${todos.map(opt).join('')}</optgroup>` : ''}
      ${routines.length ? `<optgroup label="오늘 루틴">${routines.map(opt).join('')}</optgroup>` : ''}
    </select>
    <button type="button" class="ft-btn ft-primary ft-start" data-ft-act="start">${ICON.play}<span>${p.minutes}분 시작</span></button>`;
}

function runHtml() {
  const r = S.run;
  const left = remainingMs(r, S.now());
  const name = r.target
    ? `<b>「${esc(r.target.title)}」</b> ${r.status === 'paused' ? '잠시 멈춤' : '하는 중'}${spentSoFar(r.target, r.date)}`
    : r.status === 'paused' ? '잠시 멈춤' : '집중하는 중';
  return `
    <div class="ft-run">
      <div class="ft-clock${r.status === 'paused' ? ' is-paused' : ''}" role="timer" aria-live="off" aria-label="남은 시간" data-ft-live="clock">${formatClock(left)}</div>
      <div class="ft-name">${name}</div>
      <div class="ft-bar" role="progressbar" aria-label="진행" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(r)}"><i data-ft-live="bar" style="width:${pct(r)}%"></i></div>
      <div class="ft-row">
        <button type="button" class="ft-btn" data-ft-act="pause">${r.status === 'paused' ? '계속' : '멈춤'}</button>
        <button type="button" class="ft-btn" data-ft-act="stop">그만</button>
      </div>
    </div>`;
}

function doneHtml() {
  const d = S.run;
  const spent = d.target ? getSpent(d.target.kind, d.target.id, d.date) : 0;
  return `
    <div class="ft-done" role="status">
      <div class="ft-done-msg">${d.target ? `「${esc(d.target.title)}」<br>${d.minutes}분 했습니다` : `집중 ${d.minutes}분 했습니다`}</div>
      <div class="ft-sum">${d.target ? `이 일에 오늘 모두 <b>${formatMinutes(spent)}</b>` : '잠깐 쉬고 다음 일로 넘어가세요'}</div>
      ${d.target ? '<div class="ft-q">다 끝났나요?</div>' : ''}
      <div class="ft-row ft-wrap">
        ${d.target ? `<button type="button" class="ft-btn ft-primary" data-ft-act="complete">다 끝났어요 ${ICON.check}</button>` : ''}
        ${EXTEND_OPTIONS.map((m) => `<button type="button" class="ft-btn" data-ft-act="more" data-min="${m}">${m}분 더</button>`).join('')}
        <button type="button" class="ft-btn ft-ghost" data-ft-act="close">닫기</button>
      </div>
    </div>`;
}

/** 진행 중 이름 옆 「· 오늘 15분」. 처음 하는 일이면 붙이지 않는다(「오늘 0분」은 정보가 아니다) */
function spentSoFar(t, date) {
  const m = getSpent(t.kind, t.id, date);
  return m ? ` · 오늘 ${formatMinutes(m)}` : '';
}

function footHtml() {
  const on = soundOn();
  return `<div class="ft-foot">
      <span>오늘 집중한 시간</span><b data-ft-live="total">${formatMinutes(getDayTotal())}</b>
      <button type="button" class="ft-icon" data-ft-act="sound" aria-pressed="${!on}" aria-label="${on ? '끝날 때 소리 끄기' : '끝날 때 소리 켜기'}" title="${on ? '소리 켜짐' : '소리 꺼짐'}">${on ? ICON.soundOn : ICON.soundOff}</button>
    </div>`;
}

function pct(r) {
  return Math.round((1 - remainingMs(r, S.now()) / r.totalMs) * 1000) / 10;
}

/** 매 초: 시계·막대만 */
function paintLive() {
  const r = S.run;
  for (const w of S.widgets) {
    if (w.mode !== modeOf()) { renderWidget(w, true); continue; }
    if (!r || r.status === 'done') continue;
    const clock = w.el.querySelector('[data-ft-live="clock"]');
    if (clock) clock.textContent = formatClock(remainingMs(r, S.now()));
    const bar = w.el.querySelector('[data-ft-live="bar"]');
    if (bar) { bar.style.width = `${pct(r)}%`; bar.parentElement.setAttribute('aria-valuenow', String(pct(r))); }
  }
}

/** 화면 구석 미니 타이머: 진행 중(또는 끝 질문 대기)인데 보이는 위젯이 없을 때만 */
function paintFloat(force) {
  if (!S) return;
  const r = S.run;
  const show = !!r && !hasVisibleHost();
  if (!show) {
    if (S.floatEl) { S.floatEl.hidden = true; S.floatEl.dataset.mode = ''; }
    return;
  }
  if (!S.floatEl) {
    S.floatEl = document.createElement('div');
    S.floatEl.className = 'ft-float';
    S.floatEl.setAttribute('role', 'region');
    S.floatEl.setAttribute('aria-label', '집중 타이머');
    S.floatEl.addEventListener('click', onWidgetClick);
    document.body.appendChild(S.floatEl);
  }
  const el = S.floatEl;
  el.hidden = false;
  const mode = modeOf();
  if (force || el.dataset.mode !== mode) {
    el.dataset.mode = mode;
    const title = r.target ? esc(r.target.title) : '그냥 집중';
    el.innerHTML = mode === 'done'
      ? `<button type="button" class="ft-f-main" data-ft-act="reveal"><span class="ft-f-clock is-done">끝</span><span class="ft-f-name">${title} ${r.minutes}분 · ${r.target ? '다 끝났나요?' : '수고했어요'}</span></button>
         ${r.target ? `<button type="button" class="ft-btn ft-primary ft-sm" data-ft-act="complete" aria-label="다 끝났어요">${ICON.check}</button>` : ''}
         <button type="button" class="ft-btn ft-sm" data-ft-act="more" data-min="${EXTEND_OPTIONS[0]}">${EXTEND_OPTIONS[0]}분 더</button>
         <button type="button" class="ft-icon" data-ft-act="close" aria-label="닫기">${ICON.close}</button>`
      : `<button type="button" class="ft-f-main" data-ft-act="reveal" aria-label="타이머 위젯으로 가기"><span class="ft-f-clock${mode === 'paused' ? ' is-paused' : ''}" data-ft-live="fclock">${formatClock(remainingMs(r, S.now()))}</span><span class="ft-f-name">${mode === 'paused' ? '멈춤 · ' : ''}${title}</span></button>
         <button type="button" class="ft-btn ft-sm" data-ft-act="stop">그만</button>`;
  } else if (mode !== 'done') {
    const c = el.querySelector('[data-ft-live="fclock"]');
    if (c) c.textContent = formatClock(remainingMs(r, S.now()));
  }
}

/** 문서 안의 ▶·배지에 진행 중 표시 */
function paintMarkers() {
  const r = S.run;
  const liveKey = r && r.status !== 'done' && r.target ? targetKey(r.target) : null;
  document.querySelectorAll('[data-ft-start][data-ft-key],[data-ft-badge]').forEach((n) => {
    const key = n.dataset.ftKey || n.dataset.ftBadge;
    const live = key === liveKey;
    n.classList.toggle('is-live', live);
    if (n.matches('[data-ft-start]')) n.setAttribute('aria-pressed', String(live));
  });
}

function flashBadge(target) {
  if (!target) return;
  const key = targetKey(target);
  document.querySelectorAll('[data-ft-badge]').forEach((n) => {
    if (n.dataset.ftBadge !== key) return;
    n.classList.remove('is-flash');
    void n.offsetWidth; // 애니메이션 다시 시작
    n.classList.add('is-flash');
  });
}

// ───────────────────────── 입력 ─────────────────────────

function onWidgetClick(e) {
  const b = e.target.closest('[data-ft-act]');
  if (!b || !S) return;
  const act = b.dataset.ftAct;
  if (act === 'preset') {
    S.pick.minutes = Number(b.dataset.min);
    S.pick.custom = '';
    rerenderAll();
    b.ownerDocument.querySelector(`.ft-host [data-ft-act="preset"][data-min="${b.dataset.min}"]`)?.focus();
  } else if (act === 'start') {
    const host = b.closest('.ft-host');
    const input = host?.querySelector('[data-ft-act="custom"]');
    if (input && input.value.trim() !== '') {
      const m = clampMinutes(input.value);
      if (m === null) return showError(host, true);
      S.pick.minutes = m;
    }
    const target = targetFromKey(S.pick.targetKey);
    begin(target, S.pick.minutes);
  } else if (act === 'pause') togglePause();
  else if (act === 'stop') stop({ quiet: false });
  else if (act === 'more') extend(Number(b.dataset.min));
  else if (act === 'complete') completeDone();
  else if (act === 'close') dismissDone();
  else if (act === 'sound') {
    S.store.setPref?.('sound', !soundOn());
    if (soundOn()) unlockAudio();
    scheduleBeep();
    rerenderAll();
  } else if (act === 'reveal') revealWidget();
}

function onWidgetInput(e) {
  const input = e.target.closest('[data-ft-act="custom"]');
  if (!input) return;
  const host = input.closest('.ft-host');
  S.pick.custom = input.value;
  const m = clampMinutes(input.value);
  const empty = input.value.trim() === '';
  showError(host, !empty && m === null);
  // 칩·시작 버튼 글자만 바꾼다 (다시 그리면 입력 중인 커서가 날아간다)
  const minutes = m ?? (empty ? S.pick.minutes : null);
  host.querySelectorAll('[data-ft-act="preset"]').forEach((c) => c.setAttribute('aria-pressed', String(empty && Number(c.dataset.min) === S.pick.minutes)));
  input.closest('.ft-custom')?.classList.toggle('is-on', !empty);
  const label = host.querySelector('.ft-start span');
  if (label && minutes) label.textContent = `${minutes}분 시작`;
  if (m) S.pick.minutes = m;
}

function onWidgetChange(e) {
  const sel = e.target.closest('[data-ft-act="target"]');
  if (sel) S.pick.targetKey = sel.value;
}

function onWidgetKey(e) {
  if (e.key === 'Enter' && e.target.closest('[data-ft-act="custom"]')) {
    e.preventDefault();
    e.target.closest('.ft-host')?.querySelector('[data-ft-act="start"]')?.click();
  }
}

function onDocClick(e) {
  const b = e.target.closest?.('[data-ft-start]');
  if (!b || !S) return;
  e.preventDefault();
  e.stopPropagation(); // ▶가 할일 행(체크·편집) 클릭으로 번지지 않게
  const t = { kind: b.dataset.ftKind, id: b.dataset.ftId, title: b.dataset.ftTitle };
  startFor(t, b.dataset.ftMin ? Number(b.dataset.ftMin) : undefined).catch((err) => console.error('[focusTimer] 시작 실패', err));
}

function showError(host, on) {
  const el = host?.querySelector('.ft-error');
  if (el) el.hidden = !on;
  host?.querySelector('[data-ft-act="custom"]')?.setAttribute('aria-invalid', String(!!on));
}

// ───────────────────────── 도우미 ─────────────────────────

function listTargets() {
  let list = [];
  try { list = (S.getTargets() || []).map(normalizeTarget).filter(Boolean); } catch (e) { console.error('[focusTimer] getTargets 오류', e); }
  const extra = S.pick.extra;
  if (extra && !list.some((t) => sameTarget(t, extra))) list.unshift(extra);
  return list;
}

function setPickTarget(t) {
  S.pick.targetKey = t ? targetKey(t) : '';
  S.pick.extra = t || null; // 목록에 없는 대상(이미 체크된 일 등)도 고르기 화면에 보이게
}

function targetFromKey(key) {
  if (!key) return null;
  return listTargets().find((t) => targetKey(t) === key) || null;
}

function runningLabel(run) {
  return run.target ? `지금 「${run.target.title}」 집중 중입니다.` : '지금 집중 타이머가 돌아가는 중입니다.';
}

function hasVisibleHost() {
  for (const w of S.widgets) if (w.el.isConnected && w.visible && w.el.offsetParent !== null) return true;
  return false;
}

function revealWidget({ focus } = {}) {
  const w = [...S.widgets].find((x) => x.el.isConnected && x.el.offsetParent !== null);
  if (!w) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  w.el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  if (focus) w.el.querySelector(focus)?.focus({ preventScroll: true });
}

function unmountWidget(w) {
  w.observer?.disconnect();
  w.el.removeEventListener('click', onWidgetClick);
  w.el.removeEventListener('input', onWidgetInput);
  w.el.removeEventListener('change', onWidgetChange);
  w.el.removeEventListener('keydown', onWidgetKey);
  w.el.classList.remove('ft-host');
  if (w.el.isConnected) w.el.innerHTML = '';
  S?.widgets.delete(w);
  if (S) paintFloat();
}

function on(target, ev, fn) {
  target.addEventListener(ev, fn);
  S.listeners.push([target, ev, fn]);
}

function assertInit() {
  if (!S) throw new Error('initFocusTimer()를 먼저 호출해 주세요');
}
