// 타이머가 끝났을 때의 신호 (2026-11-29, 장준식) — 화면이 열려 있을 때만 의미가 있다.
// 소리: Web Audio로 짧은 비프 3번. 오디오 파일을 받지 않는다(요청 0, 용량 0).
//   브라우저는 사용자 동작 없이 소리를 못 낸다 → 시작 버튼을 누를 때 unlockAudio()로 미리 깨워 둔다.
// 진동: navigator.vibrate가 있을 때만 (iOS 사파리는 없다).
// 탭 제목: 다른 탭을 보고 있어도 알 수 있게 깜빡인다. 화면으로 돌아오거나 답하면 멈춘다.
// 시스템 알림: 권한이 이미 granted일 때만 띄운다. 권한은 여기서 묻지 않는다 — 알림 권한 요청은 3단계(알림 기능)의 몫.

let ctx = null;

export function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch { /* 소리 없이 계속 */ }
}

function tones(t0) {
  return [0, 0.28, 0.56].map((d) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, t0 + d);
    gain.gain.exponentialRampToValueAtTime(0.25, t0 + d + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0 + d);
    osc.stop(t0 + d + 0.2);
    return osc;
  });
}

/** 지금 비프 3번 */
export function beep() {
  try {
    if (!ctx) unlockAudio();
    if (!ctx) return false;
    tones(ctx.currentTime + 0.02);
    return true;
  } catch {
    return false;
  }
}

/**
 * delayMs 뒤에 울릴 비프를 오디오 시계에 예약한다. 백그라운드 탭에서는 setTimeout이 최대 1분 늦게 깨어나지만
 * 오디오 시계는 제때 간다(데스크톱 크롬). 예약하지 못하면 null → 호출부가 끝날 때 즉시 beep()을 부른다.
 * @returns {null | (() => void) & { scheduled: true }} 취소 함수
 */
export function scheduleBeepIn(delayMs) {
  try {
    unlockAudio();
    if (!ctx || ctx.state !== 'running') return null;
    const t0 = ctx.currentTime + Math.max(0, delayMs) / 1000;
    const nodes = tones(t0);
    const cancel = () => nodes.forEach((n) => { try { n.stop(); n.disconnect(); } catch { /* 이미 끝남 */ } });
    cancel.scheduled = true;
    cancel.isPending = () => ctx.currentTime < t0 - 0.05; // 아직 안 울렸나 (시계 건너뜀·기기 시계 변경)
    return cancel;
  } catch {
    return null;
  }
}

export function vibrate() {
  try { return !!navigator.vibrate?.([200, 100, 200]); } catch { return false; }
}

let blinkTimer = null;
let baseTitle = null;

export function blinkTitle(message, { maxMs = 60_000 } = {}) {
  stopBlink();
  baseTitle = document.title;
  const started = Date.now();
  let on = false;
  blinkTimer = setInterval(() => {
    on = !on;
    document.title = on ? message : baseTitle;
    if (Date.now() - started > maxMs) stopBlink();
  }, 1000);
  document.title = message;
  // 화면을 다시 보면(포커스) 몇 번 더 깜빡이고 멈춘다 — 돌아온 순간 바로 꺼지면 무엇이 울렸는지 모른다
  const onBack = () => {
    if (document.visibilityState === 'visible') setTimeout(stopBlink, 4000);
  };
  document.addEventListener('visibilitychange', onBack, { once: true });
}

export function stopBlink() {
  if (blinkTimer) clearInterval(blinkTimer);
  blinkTimer = null;
  if (baseTitle !== null) document.title = baseTitle;
  baseTitle = null;
}

/** 권한이 이미 있을 때만, 그리고 사용자가 이 화면을 안 보고 있을 때만 시스템 알림 */
export function notifyIfGranted(title, body) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
    if (document.visibilityState === 'visible' && document.hasFocus()) return false;
    const n = new Notification(title, { body, tag: 'led-focus-timer', renotify: true });
    n.onclick = () => { window.focus(); n.close(); };
    return true;
  } catch {
    return false; // 안드로이드 크롬은 페이지에서 new Notification을 막는다(서비스워커 필요) — 3단계에서 다룬다
  }
}
