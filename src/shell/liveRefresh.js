// 다른 기기(폰·PC·박소장 대시보드)에서 바꾼 체크·할일을 이 화면에도 (2026-11-30 소장님 「완전 동기화」)
// 오늘 화면만, 사용자가 손대지 않을 때만 다시 그린다 — 입력·확인창·드래그 중에는 건드리지 않는다.
//  · 다른 앱·탭에 갔다가(5초 이상) 돌아왔을 때 바로
//  · 화면을 켜 둔 채면 1분마다, 단 30초 이상 아무 조작이 없을 때
const HIDDEN_MIN_MS = 5000;
const EVERY_MS = 60000;
const IDLE_MS = 30000;

/** 다시 그릴까? (순수 함수 — 테스트 대상) */
export function shouldRefresh({ reason, onToday, visible, busy, hiddenMs = 0, idleMs = 0 }) {
  if (!onToday || !visible || busy) return false;
  if (reason === 'return') return hiddenMs >= HIDDEN_MIN_MS;
  if (reason === 'tick') return idleMs >= IDLE_MS;
  return false;
}

/** 손대는 중인가: 입력칸·편집 중, 열린 확인창·팝업·꾸미기, 끌어 옮기는 중 */
export function isBusy(doc = document) {
  const a = doc.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return true;
  if (doc.querySelector('dialog[open], .ft-pop, .is-dragging, .dragging')) return true;
  return doc.documentElement.classList.contains('look-open');
}

export function initLiveRefresh({ refresh, isOnToday = () => (location.hash.slice(1) || '/today').startsWith('/today'), now = () => Date.now() }) {
  let hiddenAt = document.visibilityState === 'hidden' ? now() : null;
  let lastInput = now();
  let running = false;
  const run = async (reason) => {
    const ctx = { reason, onToday: isOnToday(), visible: document.visibilityState !== 'hidden', busy: isBusy(),
      hiddenMs: hiddenAt ? now() - hiddenAt : 0, idleMs: now() - lastInput };
    if (running || !shouldRefresh(ctx)) return;
    running = true;
    try { await refresh(); } catch (e) { console.error('[liveRefresh] 다시 그리기 실패', e); } finally { running = false; lastInput = now(); }
  };
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) document.addEventListener(ev, () => { lastInput = now(); }, { passive: true, capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = now(); return; }
    run('return').finally(() => { hiddenAt = null; });
  });
  setInterval(() => run('tick'), EVERY_MS);
}
