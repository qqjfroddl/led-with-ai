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
import {
  unlockAudio, audioReady, ringNow, scheduleRingIn, preview, SOUNDS, normalizeSound, ringSpanMs, vibrate, blinkTitle, stopBlink, notifyIfGranted, closeNotify,
  notifyPermission, askNotifyPermission, scheduleWake,
} from './timerAlerts.js';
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
 * @param {(target)=>void} [o.onComplete]   「다 끝났어요」 — 실제 완료 저장은 부르는 쪽(shell/todayTimer.js)이 한다. 두 번째 값 {date} = 집중한 날
 * @param {({kind,id,date,minutes,added})=>void} [o.onSpentChange]  누적이 바뀔 때마다. minutes = 그 대상·그날의 새 누적
 * @param {()=>string} [o.getToday]   'YYYY-MM-DD' (기본: Asia/Seoul 오늘)
 * @param {()=>Array<{kind,id,title}>} [o.getTargets]  고르기 화면의 할일·루틴 목록 (없으면 「그냥 집중」만)
 * @param {()=>number} [o.now]        시계 주입 (테스트·시연용, 기본 Date.now)
 * @param {(run|null)=>void} [o.onRunChange]  사용자가 시작·멈춤·연장·그만·답할 때, 그리고 보고 있는 화면에서 끝을 알렸을 때 — 폰 알림 예약에 쓴다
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
    onRunChange: o.onRunChange || (() => {}),
    getToday: o.getToday || (() => dateInZone(now(), 'Asia/Seoul')),
    getTargets: o.getTargets || (() => []),
    run: null,
    widgets: new Set(),
    pick: { minutes: clampMinutes(store.getPref?.('lastMinutes')) || DEFAULT_MINUTES, custom: '', targetKey: '', extra: null },
    floatEl: null,
    tickHandle: null,
    cancelBeep: null,
    cancelWake: null,  // 끝나는 순간 화면을 깨우는 오디오 노드(백그라운드에서도 알림이 제때 뜨게)
    ring: null,        // 지금 울리는 소리(반복이면 10초·30초) 멈춤 함수
    answered: new Set(), // 다른 창·기기에서 이미 답한(비움·바꿈) 타이머 id — 이 창이 늦게 끝 처리해도 울리지 않는다
    soundOpen: false,  // 소리 설정 창
    popEl: null,       // ▶ 시간 고르기 팝업
    listeners: [],
  };
  try { store.prune?.(S.getToday()); } catch { /* 정리 실패는 기능에 영향 없음 */ }

  on(document, 'click', onDocClick);
  // 화면을 새로 읽으면(새로고침·대시보드 틀 다시 읽기) 타이머는 이어지지만 소리는 잠긴다 — 브라우저는 사용자가 누른 뒤에만 소리를 허락한다.
  // 화면 어디든 한 번 누르거나 키를 치면 소리를 깨우고, 끝날 때 울릴 소리를 다시 예약한다(2026-12-02 소장님 「알람이 안 들린다」).
  on(document, 'pointerdown', () => { if (needsSoundUnlock()) enableSound(); });
  on(document, 'keydown', () => { if (needsSoundUnlock()) enableSound(); });
  on(document, 'keydown', (e) => { if (e.key === 'Escape' && S?.popEl) closePop(); });
  on(document, 'visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });
  on(window, 'pageshow', () => tick()); // 뒤로가기 캐시(bfcache)에서 돌아왔을 때
  on(window, 'storage', onStorage);
  // 다른 기기(폰·PC·대시보드)에서 바뀐 타이머가 DB로 들어오면 다시 읽는다 (2026-11-30)
  store.onRemoteRunning?.(() => { if (S && S.store === store) loadFromStore({ signal: false }); });
  // 다른 창·기기에서 방금 답했다(실시간 알림) — 상태는 DB에서 곧 받아 맞추고, 소리만 지금 끈다(2026-12-11)
  store.onRemoteHint?.((h) => { if (S && S.store === store) onRemoteAnswer(h); });
  // 다른 창·기기에서 소리 설정을 바꿨다(무음 등) — 이 창에도 바로 적용한다(2026-12-11 「무음으로 했는데도 소리난다」)
  store.onRemotePrefs?.(() => { if (S && S.store === store) onPrefsChanged(); });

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
 * 할일·루틴 옆 ▶에서 시작. minutes를 안 주면 그 자리(anchor 근처)에 시간 고르기 팝업을 띄운다.
 * @returns {Promise<boolean>} 시작(또는 고르기 화면 열기)했으면 true, 사용자가 취소했으면 false
 */
export async function startFor(target, minutes, { anchor } = {}) {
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

  // 시간을 안 주면 그 자리에 시간 고르기 팝업(2026-11-30 소장님 피드백 2 — 타이머 카드를 찾아가지 않게)
  if (min === null) { setPickTarget(t); openPop(t, anchor); return true; }
  begin(t, min);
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
  S.cancelWake?.();
  stopBlink();
  for (const w of [...S.widgets]) unmountWidget(w);
  S.floatEl?.remove();
  stopRing();
  closePop();
  for (const [t, ev, fn] of S.listeners) t.removeEventListener(ev, fn);
  try { S.store.dispose?.(); } catch { /* 정리 실패는 무시 */ }
  S = null;
}

/** 시연·테스트용: 주입한 시계를 건너뛴 뒤 즉시 다시 계산 */
export function refreshNow() {
  if (S) tick();
}

// ───────────────────────── 상태 전이 ─────────────────────────

function begin(target, minutes) {
  // 사용자 동작(클릭) 안에서 깨워 둬야 끝날 때 소리가 난다. 깨어나는 건 비동기라, 깨어난 뒤 끝날 소리를 오디오 시계에 다시 예약한다 —
  // 그래야 다른 탭·다른 메뉴로 가서 화면 타이머가 늦게 돌아도 제때 울린다(2026-12-02 소장님 「다른 사이트에 있어도 알람이 들리게」).
  unlockAudio().then((ok) => { if (ok && S?.run?.status === 'running' && !S.cancelBeep?.scheduled) scheduleBeep(); });
  // 화면 알림 허용을 처음 한 번 묻는다 — 클릭 안에서 불러야 브라우저가 묻는 창을 띄운다(2026-12-08 소장님 「무음일 때도 팝업으로 확인」)
  if (notifyAlsoOn()) askNotifyPermission().then(() => { if (S?.soundOpen) rerenderAll(); });
  stopBlink();
  stopRing();
  closePop();
  const run = startRun({ target, minutes, now: S.now(), date: S.getToday() });
  S.pick.minutes = minutes;
  S.store.setPref?.('lastMinutes', minutes);
  setRun(run, { user: true });
  toast(`${target ? `「${target.title}」 ` : '집중 '}${minutes}분 타이머를 시작했습니다`, 'info');
}

function setRun(run, { user = false } = {}) {
  S.run = run;
  if (run) S.store.saveRunning(run); else S.store.clearRunning();
  scheduleBeep();
  tick();
  rerenderAll();
  if (user) { try { S.onRunChange(run); } catch (e) { console.error('[focusTimer] onRunChange 오류', e); } }
}

/** 「소리 멈추기」 — 이 창은 바로 멈추고, 끝난 타이머에 hushed를 남겨 같은 타이머를 연 다른 창·기기도 멈추게 한다 */
function hushAll() {
  stopRing();
  closeNotify();
  S.store.unwatchRunning?.(); // 이 창에서 답했다 — 더 받을 필요 없다
  if (S.run?.status === 'done' && !S.run.hushed) {
    S.run = { ...S.run, hushed: true };
    S.store.saveRunning(S.run);
  }
  // 서버 폰 알림 예약도 지운다 — 안 지우면 1분 경계에 폰·맥 알림 소리가 또 난다(2026-12-11)
  try { S.onRunChange(S.run); } catch (e) { console.error('[focusTimer] onRunChange 오류', e); }
}

function stopRing() {
  if (!S?.ring) return;
  try { S.ring(); } catch { /* 이미 멈춤 */ }
  S.ring = null;
}

/** 끝까지 했다 (live=화면이 열린 채로 끝남 → 소리·진동·제목) */
function finish({ live }) {
  const run = S.run;
  // 다른 창·기기에서 이미 답한 타이머다(n분 더·그만·다 끝났어요). 이 창은 화면 시계가 늦어(뒤에 깔린 탭·폰) 이제야 끝을 처리하는 것 —
  // 여기서 울리면 답한 뒤 1~2초 소리가 또 난다(2026-12-11 「10분 더 눌렀는데 또 1~2초」). 쌓지도, DB를 덮지도 않고 최신 상태만 받는다
  if (S.answered.has(run.id)) { dropAnswered(); return; }
  const done = finishRun(run);
  // 다른 탭이 먼저 처리했으면 두 번 쌓지 않는다
  const cur = S.store.loadRunning();
  if (cur && cur.id === run.id && cur.status === 'done') {
    S.run = cur;
  } else {
    credit(run.target, run.date, done.minutes, run.id);
    S.run = done;
    S.store.saveRunning(done);
  }
  // 오디오 시계에 예약해 둔 비프는 보통 제때 이미 울렸다. 아직 안 울렸으면(시계 건너뜀) 취소하고 지금 울린다
  let beepScheduled = !!S.cancelBeep?.scheduled;
  if (beepScheduled && S.cancelBeep.isPending?.()) { S.cancelBeep(); beepScheduled = false; }
  if (beepScheduled) S.ring = S.cancelBeep; // 이미 울리는 중(반복이면 10초·30초) — 답하면 멈춘다
  S.cancelBeep = null;
  if (S.run.hushed) stopRing(); // 다른 창이 먼저 끝내고 「소리 멈추기」까지 눌렀다
  rerenderAll();
  flashBadge(run.target);
  if (live) signalDone(done, { beepScheduled });
  watchWhileRinging();
  // 보고 있는 화면에서 끝을 알렸으면 서버 폰 알림은 보내지 않는다 — 서버는 1분마다 보내서, 답한 뒤에 폰·맥 알림 소리가
  // 또 났다(2026-12-11 「무음으로 했는데도 소리난다」). 화면을 안 보고 있으면(다른 탭·잠긴 폰) 그대로 보낸다
  if (live && document.visibilityState === 'visible') {
    try { S.onRunChange(S.run); } catch (e) { console.error('[focusTimer] onRunChange 오류', e); }
  }
}

/** 같은 타이머를 다른 곳에서 답했으면(비움·다른 타이머·소리 멈추기) 이 창 소리를 바로 끈다. 「끝남」 알림만으로는 끄지 않는다 */
function onRemoteAnswer(h) {
  const r = S.run;
  if (!r || (r.status !== 'done' && r.status !== 'running')) return;
  // 끝난 타이머: 같은 타이머가 「끝남」이 아니게 됐으면(닫기·다 끝났어요·n분 더) 답한 것.
  // 도는 중(이 창은 아직 끝 처리 전): 같은 타이머가 비워졌거나 다른 타이머가 됐을 때만 — 「끝남」은 다른 창이 먼저 끝낸 것뿐이다
  const answered = h.id !== r.id || h.hushed === true
    || (r.status === 'done' ? h.status !== 'done' : h.status !== 'done' && h.status !== 'running');
  if (!answered) {
    // 같은 타이머를 다른 곳에서 멈췄거나 다시 시작해 끝 시각이 바뀌었다 — 옛 끝 시각에 예약한 소리를 지금 지운다(새 예약은 곧 받는 상태로)
    const moved = r.status === 'running' && h.id === r.id && (h.status === 'paused' || (h.status === 'running' && Number.isFinite(h.endAt) && h.endAt !== r.endAt));
    if (moved) { S.cancelBeep?.(); S.cancelBeep = null; }
    return;
  }
  stopRing();
  closeNotify();
  if (r.status === 'running') {
    // 이 창은 아직 끝 처리 전 — 예약 소리(울리는 중이든 아직이든)를 지우고, 늦게 끝 처리가 와도 울리지 않게 표시한다
    S.answered.add(r.id);
    S.cancelBeep?.(); S.cancelBeep = null;
    S.cancelWake?.(); S.cancelWake = null;
  }
  stopBlink();
  rerenderAll();
}

/** 다른 곳에서 답한 타이머를 이 창에서 조용히 내려놓는다 — 최신 상태는 저장소가 곧 받아 온다 */
function dropAnswered() {
  stopRing();
  S.cancelBeep?.(); S.cancelBeep = null;
  S.cancelWake?.(); S.cancelWake = null;
  S.run = null;
  rerenderAll();
  Promise.resolve(S.store.syncRunning?.()).catch(() => {});
}

/** 이 창이 울리는 동안 다른 창·기기의 「다 끝났어요·닫기·소리 멈추기」를 1초마다 받는다(DB 저장소일 때만) */
function watchWhileRinging() {
  if (!S?.run || S.run.status !== 'done' || S.run.hushed || !soundOn()) return;
  const span = ringSpanMs(getSound()) + 1500;
  const left = S.run.endAt + span - S.now();
  if (left > 0) S.store.watchRunning?.(left);
}

/** 중간 그만: 1분 이상 한 만큼만 쌓는다 */
function stop({ quiet }) {
  const run = S.run;
  if (!run || run.status === 'done') return;
  const { minutes } = stopRun(run, S.now());
  const cur = S.store.loadRunning();
  if (!cur || cur.id === run.id) credit(run.target, run.date, minutes, run.id); // 다른 탭이 이미 바꿨으면 쌓지 않는다
  if (run.target) setPickTarget(run.target);
  stopRing();
  setRun(null, { user: true });
  if (!quiet) {
    const who = run.target ? `「${run.target.title}」에 ` : '';
    toast(minutes ? `그만했습니다 · ${who}${minutes}분 쌓였습니다` : '그만했습니다 · 1분이 안 돼 쌓지 않았습니다', 'info');
  }
}

function togglePause() {
  const run = S.run;
  if (!run) return;
  if (run.status === 'running') setRun(pauseRun(run, S.now()), { user: true });
  else if (run.status === 'paused') { unlockAudio(); setRun(resumeRun(run, S.now()), { user: true }); }
}

function extend(minutes) {
  const done = S.run;
  if (!done || done.status !== 'done') return;
  unlockAudio();
  stopBlink();
  stopRing();
  setRun(extendRun(done, minutes, S.now(), S.getToday()), { user: true });
  toast(`${minutes}분 더 합니다`, 'info');
}

function completeDone() {
  const done = S.run;
  if (!done || done.status !== 'done' || !done.target) return;
  const target = { ...done.target };
  dismissDone();
  try { S.onComplete(target, { date: done.date }); } catch (e) { console.error('[focusTimer] onComplete 오류', e); }
}

function dismissDone() {
  stopBlink();
  stopRing();
  closeNotify();
  S.store.unwatchRunning?.();
  if (S.run?.status === 'done' && S.run.target) setPickTarget(S.run.target);
  setRun(null, { user: true });
}

function credit(target, date, minutes, runId) {
  if (!minutes) return;
  const t = target || FREE;
  const total = S.store.addSpent(t.kind, t.id, date, minutes, runId); // runId: 두 기기가 같은 타이머를 두 번 쌓지 않게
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
  if (!run && saved) S.store.clearRunning(); // 깨진 값 정리(없던 것을 「비움」으로 올려 다른 기기 타이머를 지우지 않게)
  // 다른 창·기기에서 끝난 타이머를 닫았거나(run 없음·새 타이머) 「소리 멈추기」를 눌렀으면(hushed) 이 창 소리도 멈춘다(2026-12-01)
  if (!run || run.status !== 'done' || run.hushed) { stopRing(); closeNotify(); S.store.unwatchRunning?.(); }
  // 다른 창에서 끝난 타이머 — 그 창이 울리는 동안 이 창에도 「소리 멈추기」를 보였다가, 반복 시간이 지나면 거둔다
  if (ringingElsewhere()) setTimeout(() => { if (S) rerenderAll(); }, Math.max(0, S.run.endAt + ringSpanMs(getSound()) + 1600 - S.now()));
  scheduleBeep();
  tick();
  rerenderAll();
}

function onStorage(e) {
  if (!S || !e.key || !S.store.keys) return;
  if (e.key === S.store.keys.running) loadFromStore({ signal: false });
  else if (e.key === S.store.keys.spent) rerenderAll();
  else if (e.key === S.store.keys.prefs) onPrefsChanged(); // 같은 사이트의 다른 탭에서 소리 설정을 바꿨다
}

/** 다른 창·기기에서 소리 설정을 바꿨다 — 예약을 새 설정으로, 소리를 껐으면 지금 소리도 멈춘다 */
function onPrefsChanged() {
  if (!S) return;
  scheduleBeep();
  if (!soundOn()) stopRing();
  rerenderAll();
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

/** 진행 중인데 소리가 잠겨 끝나도 안 울릴 상태인가 */
function needsSoundUnlock() {
  return !!S?.run && S.run.status === 'running' && soundOn() && !audioReady();
}

/** 사용자 동작 안에서 소리를 깨우고, 깨어나면 끝날 때 소리를 다시 예약한 뒤 안내를 거둔다 */
function enableSound() {
  unlockAudio().then((ok) => {
    if (!ok || !S) return;
    scheduleBeep();
    rerenderAll();
  });
}

/** 소리가 잠겼을 때의 안내 — 누르면 켜진다 */
function soundNoticeHtml({ small = false } = {}) {
  if (!needsSoundUnlock()) return '';
  return `<button type="button" class="ft-unlock${small ? ' ft-sm' : ''}" data-ft-act="unlock" title="화면을 새로 읽어서 알람 소리가 잠겼습니다. 한 번 누르면 끝날 때 소리가 납니다">${ICON.soundOff}<span>${small ? '알람 소리 켜기' : '알람 소리가 꺼져 있어요 · 눌러서 켜기'}</span></button>`;
}

/**
 * 끝나는 순간의 비프를 오디오 시계에 미리 예약한다.
 * 백그라운드 탭에서는 setTimeout이 1분 단위로 묶여 늦게 올 수 있지만 오디오 시계는 제때 간다(데스크톱 크롬).
 */
function scheduleBeep() {
  S.cancelBeep?.();
  S.cancelBeep = null;
  S.cancelWake?.();
  S.cancelWake = null;
  const run = S.run;
  if (!run || run.status !== 'running') return;
  const delay = remainingMs(run, S.now());
  // 소리와 상관없이 끝나는 순간 화면을 깨운다 — 그래야 무음이어도 알림·제목 깜빡임이 1분 늦지 않는다
  S.cancelWake = scheduleWake(delay + 30, () => { if (S) { S.cancelWake = null; tick(); } });
  if (!soundOn()) return;
  S.cancelBeep = scheduleRingIn(delay, getSound());
}

/** 소리 설정(종류·크기·한 번/반복). 예전 「소리 끔」(sound=false)은 크기 0으로 읽는다 */
function getSound() {
  const saved = S.store.getPref?.('soundCfg');
  if (!saved && S.store.getPref?.('sound') === false) return normalizeSound({ volume: 0 });
  return normalizeSound(saved);
}

function setSound(patch) {
  const next = normalizeSound({ ...getSound(), ...patch });
  S.store.setPref?.('soundCfg', next);
  S.store.setPref?.('sound', next.volume > 0);
  scheduleBeep(); // 진행 중이면 새 설정으로 다시 예약
  if (!next.volume) stopRing(); // 크기 0(소리 끔)이면 지금 울리는 소리도 멈춘다
  return next;
}

function soundOn() {
  return getSound().volume > 0;
}

/** 화면 알림을 띄울까 (기본 켬 — 브라우저가 허용했을 때만 실제로 뜬다) */
function notifyAlsoOn() {
  return S?.store.getPref?.('notifyAlso') !== false;
}

/** 소리 설정 창의 화면 알림 줄 — 브라우저 허용 상태에 따라 안내가 다르다 */
function notifyRowHtml() {
  const perm = notifyPermission();
  if (perm === 'unsupported') return '';
  const on = notifyAlsoOn() && perm === 'granted';
  const hint = perm === 'denied'
    ? '브라우저가 알림을 막고 있어요 · 주소창 왼쪽 아이콘 › 알림 › 허용'
    : perm === 'default' && notifyAlsoOn()
      ? '눌러서 브라우저 알림을 허용해 주세요'
      : '다른 창을 보고 있어도 끝나면 닫을 때까지 알림이 남아요';
  return `<button type="button" class="ft-check" role="switch" aria-checked="${on}" data-ft-act="snotify"${perm === 'denied' ? ' aria-disabled="true"' : ''}><span class="ft-switch" aria-hidden="true"></span>화면 알림 띄우기 <small>${hint}</small></button>`;
}

/** 폰 알림도 보낼까 (기본 켬 — 폰 알림을 켠 기기에만 간다) */
export function pushAlsoOn() {
  return S?.store.getPref?.('pushAlso') !== false;
}

function signalDone(done, { beepScheduled }) {
  const label = done.target ? `「${done.target.title}」 ${done.minutes}분 끝` : `집중 ${done.minutes}분 끝`;
  // 예약 비프가 없었을 때만 지금 울린다 (예약이 있었으면 이미 제때 울렸다)
  if (soundOn() && !beepScheduled && !done.hushed && !S.run?.hushed) S.ring = ringNow(getSound());
  if (isRinging()) rerenderAll(); // 「소리 멈추기」 버튼을 보이게
  // 반복(10초·30초)이 끝나면 「소리 멈추기」 버튼을 거둔다
  if (getSound().repeat) setTimeout(() => { if (S && S.run?.status === 'done') rerenderAll(); }, ringSpanMs(getSound()) + 1500);
  vibrate();
  blinkTitle(`⏰ ${label}`);
  if (notifyAlsoOn()) notifyIfGranted(label, done.target ? '다 끝났으면 체크해 주세요.' : '잠깐 쉬고 다음 일로 넘어가세요.');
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
    <label class="ft-label" for="ft-target">무엇을 <span>고르면 그 일에 시간이 쌓입니다</span></label>
    <select id="ft-target" class="ft-select" data-ft-act="target">
      <option value="">고르지 않음 — 그냥 집중</option>
      ${todos.length ? `<optgroup label="오늘 할일">${todos.map(opt).join('')}</optgroup>` : ''}
      ${routines.length ? `<optgroup label="오늘 루틴">${routines.map(opt).join('')}</optgroup>` : ''}
    </select>
    <div class="ft-label" id="ft-l-min">얼마나 <span>누르면 바로 시작합니다</span></div>
    <div class="ft-presets" role="group" aria-labelledby="ft-l-min">
      ${PRESETS.map((m) => `<button type="button" class="ft-chip" data-ft-act="preset" data-min="${m}" aria-pressed="${p.minutes === m && !customActive}">${m}분</button>`).join('')}
      <label class="ft-custom${customActive ? ' is-on' : ''}"><input type="number" inputmode="numeric" min="${MIN_MINUTES}" max="${MAX_MINUTES}" step="1" data-ft-act="custom" value="${customActive ? p.minutes : esc(p.custom)}" placeholder="직접" aria-label="직접 입력(${MIN_MINUTES}~${MAX_MINUTES}분)"><span>분</span></label>
    </div>
    <p class="ft-error" role="alert" hidden>${MIN_MINUTES}~${MAX_MINUTES}분 사이 숫자로 적어 주세요</p>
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
      ${soundNoticeHtml()}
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
      ${isRinging() ? `<button type="button" class="ft-btn ft-mute" data-ft-act="mute">${ICON.soundOff}<span>소리 멈추기</span></button>` : ''}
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
      <button type="button" class="ft-icon" data-ft-act="sound" aria-expanded="${S.soundOpen}" aria-label="끝날 때 소리 설정" title="${on ? '소리 설정' : '소리 꺼짐 · 설정'}">${on ? ICON.soundOn : ICON.soundOff}</button>
    </div>${S.soundOpen ? soundHtml() : ''}`;
}

/** 🔊 소리 설정 창: 종류(누르면 미리 듣기)·크기·한 번/반복·화면 알림·폰 알림 (2026-11-30 소장님 피드백 1) */
function soundHtml() {
  const s = getSound();
  const push = pushAlsoOn();
  return `<div class="ft-sound" role="group" aria-label="끝날 때 소리">
      <div class="ft-label">소리 <span>누르면 들어볼 수 있어요</span></div>
      <div class="ft-presets">${SOUNDS.map((x) => `<button type="button" class="ft-chip" data-ft-act="stype" data-v="${x.id}" aria-pressed="${s.type === x.id}">${x.label}</button>`).join('')}</div>
      <label class="ft-label" for="ft-vol">크기 <span data-ft-live="vol">${s.volume ? `${s.volume}` : '끔'}</span></label>
      <input id="ft-vol" class="ft-range" type="range" min="0" max="100" step="5" value="${s.volume}" data-ft-act="svol" aria-valuetext="${s.volume ? `${s.volume}` : '소리 끔'}">
      <div class="ft-label">끝날 때 <span>반복은 누르면 바로 멈춰요</span></div>
      <div class="ft-presets">
        <button type="button" class="ft-chip" data-ft-act="srep" data-v="0" aria-pressed="${!s.repeat}">한 번만</button>
        <button type="button" class="ft-chip" data-ft-act="srep" data-v="10" aria-pressed="${s.repeat && s.repeatMs === 10_000}" aria-label="10초 동안 반복">10초 반복</button>
        <button type="button" class="ft-chip" data-ft-act="srep" data-v="30" aria-pressed="${s.repeat && s.repeatMs === 30_000}" aria-label="30초 동안 반복">30초 반복</button>
      </div>
      ${notifyRowHtml()}
      <button type="button" class="ft-check" role="switch" aria-checked="${push}" data-ft-act="spush"><span class="ft-switch" aria-hidden="true"></span>폰 알림도 보내기 <small>꾸미기 › 폰 알림을 켠 기기로</small></button>
      <button type="button" class="ft-btn ft-ghost ft-sm" data-ft-act="sclose">닫기</button>
    </div>`;
}

function isRinging() {
  return !!S?.ring?.isRinging?.() || ringingElsewhere();
}

/**
 * 같은 타이머를 연 다른 창(앱 창·브라우저 탭·대시보드 안)이 울리는 중일 수 있다 — 끝난 지 반복 시간(10초·30초) 안이고
 * 아직 아무 창에서도 「소리 멈추기」를 안 눌렀으면, 이 창에도 버튼을 보여 여기서 멈출 수 있게 한다(2026-12-01)
 */
function ringingElsewhere() {
  const r = S?.run;
  if (!r || r.status !== 'done' || r.hushed || !Number.isFinite(r.endAt) || !soundOn()) return false;
  const span = ringSpanMs(getSound()) + 1500;
  const since = S.now() - r.endAt;
  return since >= -1000 && since < span;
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

/** 틀(AI 대시보드)에 타이머 상태를 알린다 — 도는 동안 대시보드가 화면을 다시 읽어 틀을 새로 열지 않게. 바뀔 때만 보낸다 */
let lastPosted;
function postStatus() {
  const status = S?.run?.status ?? null;
  if (status === lastPosted || window.parent === window) return;
  lastPosted = status;
  try { window.parent.postMessage({ type: 'led-focus-timer', status }, '*'); } catch { /* 틀 밖 */ }
}

/** 화면 구석 미니 타이머: 진행 중(또는 끝 질문 대기)인데 보이는 위젯이 없을 때만 */
function paintFloat(force) {
  if (!S) return;
  postStatus();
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
         ${isRinging() ? `<button type="button" class="ft-icon" data-ft-act="mute" aria-label="소리 멈추기" title="소리 멈추기">${ICON.soundOff}</button>` : ''}
         <button type="button" class="ft-icon" data-ft-act="close" aria-label="닫기">${ICON.close}</button>`
      : `<button type="button" class="ft-f-main" data-ft-act="reveal" aria-label="타이머 위젯으로 가기"><span class="ft-f-clock${mode === 'paused' ? ' is-paused' : ''}" data-ft-live="fclock">${formatClock(remainingMs(r, S.now()))}</span><span class="ft-f-name">${mode === 'paused' ? '멈춤 · ' : ''}${title}</span></button>
         ${soundNoticeHtml({ small: true })}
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
    // 3분·5분 … 을 누르면 바로 시작한다 — 고르고 또 「시작」을 누르던 두 번 동작을 한 번으로(2026-12-02 소장님 지시)
    S.pick.minutes = Number(b.dataset.min);
    S.pick.custom = '';
    begin(targetFromKey(S.pick.targetKey), S.pick.minutes);
  } else if (act === 'unlock') {
    enableSound();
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
  else if (act === 'sound') { S.soundOpen = !S.soundOpen; unlockAudio(); rerenderAll(); refocus(b, '[data-ft-act="sound"]'); }
  else if (act === 'sclose') { S.soundOpen = false; rerenderAll(); refocus(b, '[data-ft-act="sound"]'); }
  else if (act === 'stype') {
    const next = setSound({ type: b.dataset.v, volume: getSound().volume || 70 });
    stopRing(); S.ring = preview(next);
    rerenderAll(); refocus(b, `[data-ft-act="stype"][data-v="${b.dataset.v}"]`);
  } else if (act === 'srep') {
    const sec = Number(b.dataset.v); // 0 = 한 번만, 10·30 = 그만큼 반복
    setSound(sec ? { repeat: true, repeatMs: sec * 1000 } : { repeat: false });
    rerenderAll(); refocus(b, `[data-ft-act="srep"][data-v="${b.dataset.v}"]`); }
  else if (act === 'snotify') {
    const perm = notifyPermission();
    if (perm === 'denied') return;
    // 꺼져 있거나 아직 허용 전이면 켜면서 묻고, 켜져 있으면 끈다
    if (notifyAlsoOn() && perm === 'granted') S.store.setPref?.('notifyAlso', false);
    else { S.store.setPref?.('notifyAlso', true); askNotifyPermission().then(() => { if (S) rerenderAll(); }); }
    rerenderAll(); refocus(b, '[data-ft-act="snotify"]');
  } else if (act === 'spush') {
    S.store.setPref?.('pushAlso', !pushAlsoOn());
    try { S.onRunChange(S.run && S.run.status === 'running' ? S.run : null); } catch { /* 알림 예약 실패는 타이머와 무관 */ }
    rerenderAll(); refocus(b, '[data-ft-act="spush"]');
  } else if (act === 'mute') { hushAll(); rerenderAll(); }
  else if (act === 'reveal') revealWidget();
}

function onWidgetInput(e) {
  const vol = e.target.closest?.('[data-ft-act="svol"]');
  if (vol) {
    const v = setSound({ volume: Number(vol.value) }).volume;
    vol.setAttribute('aria-valuetext', v ? String(v) : '소리 끔');
    const lab = vol.closest('.ft-sound')?.querySelector('[data-ft-live="vol"]');
    if (lab) lab.textContent = v ? String(v) : '끔';
    return;
  }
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
  if (e.target.closest?.('[data-ft-act="svol"]')) { // 손을 떼면 그 크기로 한 번 들려준다
    stopRing(); S.ring = preview(getSound());
    rerenderAll(); refocus(e.target, '[data-ft-act="svol"]');
    return;
  }
  const sel = e.target.closest('[data-ft-act="target"]');
  if (sel) S.pick.targetKey = sel.value;
}

/** 다시 그린 뒤 같은 역할 컨트롤로 포커스를 돌려준다 */
function refocus(from, sel) {
  const host = from.closest?.('.ft-host') || document;
  host.querySelector(sel)?.focus({ preventScroll: true });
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
  startFor(t, b.dataset.ftMin ? Number(b.dataset.ftMin) : undefined, { anchor: b }).catch((err) => console.error('[focusTimer] 시작 실패', err));
}

// ───────────────────────── ▶ 시간 고르기 팝업 ─────────────────────────
// ▶ 바로 옆에 뜬다(폰은 아래에서 올라오는 시트). 시작하면 닫히고, 화면 구석 미니 타이머가 이어받는다.

function openPop(target, anchor) {
  closePop();
  const el = document.createElement('div');
  el.className = 'ft-pop-wrap';
  const p = S.pick;
  const customActive = !PRESETS.includes(p.minutes);
  el.innerHTML = `<div class="ft-pop ft-host" role="dialog" aria-modal="false" aria-label="집중 타이머 시작">
      <div class="ft-pop-head"><span class="ft-pop-k">집중 타이머</span><button type="button" class="ft-icon" data-pop="close" aria-label="닫기">${ICON.close}</button></div>
      <div class="ft-pop-title">${target ? `「${esc(target.title)}」` : '그냥 집중'}</div>
      <div class="ft-presets" role="group" aria-label="얼마나 — 누르면 바로 시작">
        ${PRESETS.map((m) => `<button type="button" class="ft-chip" data-ft-act="preset" data-min="${m}" aria-pressed="${p.minutes === m && !customActive}">${m}분</button>`).join('')}
        <label class="ft-custom${customActive ? ' is-on' : ''}"><input type="number" inputmode="numeric" min="${MIN_MINUTES}" max="${MAX_MINUTES}" step="1" data-ft-act="custom" value="${customActive ? p.minutes : ''}" placeholder="직접" aria-label="직접 입력(${MIN_MINUTES}~${MAX_MINUTES}분)"><span>분</span></label>
      </div>
      <p class="ft-error" role="alert" hidden>${MIN_MINUTES}~${MAX_MINUTES}분 사이 숫자로 적어 주세요</p>
      <button type="button" class="ft-btn ft-primary ft-start" data-pop="start">${ICON.play}<span>${p.minutes}분 시작</span></button>
    </div>`;
  document.body.appendChild(el);
  S.popEl = el;
  S.popTarget = target;
  const pop = el.firstElementChild;
  // ▶가 그사이 다시 그려졌으면(확인창·누적 갱신) 같은 일의 새 ▶를 기준으로
  const at = anchor?.isConnected ? anchor
    : (target && document.querySelector(`[data-ft-start][data-ft-key="${CSS.escape(targetKey(target))}"]`));
  placePop(pop, at);
  pop.addEventListener('click', onPopClick);
  pop.addEventListener('input', onWidgetInput); // 직접 입력: 칩·시작 글자 갱신은 위젯과 같은 처리
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.closest('[data-ft-act="custom"]')) { e.preventDefault(); pop.querySelector('[data-pop="start"]').click(); }
  });
  // 팝업 밖을 누르면 닫는다(이번 클릭이 끝난 뒤부터)
  setTimeout(() => { if (S?.popEl === el) S.popOutside = (e) => { if (!el.contains(e.target)) closePop(); }; document.addEventListener('pointerdown', S.popOutside, true); }, 0);
  pop.querySelector('[data-pop="start"]').focus({ preventScroll: true });
}

function placePop(pop, anchor) {
  if (matchMedia('(max-width: 600px)').matches || !anchor?.getBoundingClientRect) { pop.classList.add('is-sheet'); return; }
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth || 300; const h = pop.offsetHeight || 200;
  const gap = 8;
  let left = Math.min(Math.max(gap, r.right - w), window.innerWidth - w - gap);
  let top = r.bottom + gap;
  if (top + h > window.innerHeight - gap) top = Math.max(gap, r.top - h - gap); // 아래가 좁으면 위로
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}

function onPopClick(e) {
  const b = e.target.closest('[data-pop],[data-ft-act]');
  if (!b) return;
  if (b.dataset.pop === 'close') { closePop(); return; }
  if (b.dataset.ftAct === 'preset') {
    // 누르면 바로 시작(2026-12-02 소장님 지시)
    S.pick.minutes = Number(b.dataset.min); S.pick.custom = '';
    const t = S.popTarget;
    closePop();
    begin(t, S.pick.minutes);
    return;
  }
  if (b.dataset.pop === 'start') {
    const pop = S.popEl.firstElementChild;
    const input = pop.querySelector('[data-ft-act="custom"]');
    if (input.value.trim() !== '') {
      const m = clampMinutes(input.value);
      if (m === null) { showError(pop, true); input.focus(); return; }
      S.pick.minutes = m;
    }
    const t = S.popTarget;
    closePop();
    begin(t, S.pick.minutes);
  }
}

function closePop() {
  if (!S?.popEl) return;
  if (S.popOutside) document.removeEventListener('pointerdown', S.popOutside, true);
  S.popOutside = null;
  S.popEl.remove();
  S.popEl = null;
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
