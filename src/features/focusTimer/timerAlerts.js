// 타이머가 끝났을 때의 신호 (2026-11-29, 장준식) — 화면이 열려 있을 때만 의미가 있다.
// 소리: Web Audio로 만든 4가지(종류·크기·한 번/반복 10초·30초). 오디오 파일을 받지 않는다(요청 0, 용량 0).
//   브라우저는 사용자 동작 없이 소리를 못 낸다 → 시작 버튼을 누를 때 unlockAudio()로 미리 깨워 둔다.
// 진동: navigator.vibrate가 있을 때만 (iOS 사파리는 없다).
// 탭 제목: 다른 탭을 보고 있어도 알 수 있게 깜빡인다. 화면으로 돌아오거나 답하면 멈춘다.
// 시스템 알림: 타이머를 시작할 때(사용자 동작) 권한을 묻고, 끝나면 닫을 때까지 남는 알림을 띄운다(2026-12-08).

let ctx = null;

/** 끝날 때 소리 4가지 — 파일 없이 Web Audio로 만든다(요청 0, 용량 0). 2026-11-30 소장님 피드백 1-c */
export const SOUNDS = [
  { id: 'beep', label: '삐삐삐' },
  { id: 'bell', label: '맑은 종' },
  { id: 'chime', label: '실로폰' },
  { id: 'soft', label: '부드럽게' },
];
/** 반복: 누를 때까지, 10초 또는 30초 · 2.5초 간격 (소장님 피드백 1-a, 10초는 2026-12-17 추가) */
export const REPEAT_CHOICES_MS = [10_000, 30_000];
export const REPEAT_MAX_MS = 30_000; // 가장 긴 반복 — 이전 설정(반복=30초)의 기본값
export const REPEAT_EVERY_MS = 2_500;
export const DEFAULT_SOUND = Object.freeze({ type: 'beep', volume: 70, repeat: false, repeatMs: REPEAT_MAX_MS });

/** 저장값을 믿지 않고 정상 모양으로. volume 0~100(0 = 소리 끔) */
export function normalizeSound(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const v = Number(r.volume);
  return {
    type: SOUNDS.some((x) => x.id === r.type) ? r.type : DEFAULT_SOUND.type,
    volume: Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : DEFAULT_SOUND.volume,
    repeat: r.repeat === true,
    // 반복 길이. 예전 저장값에는 없으니 30초 — 이미 반복을 쓰던 기기는 그대로 30초
    repeatMs: REPEAT_CHOICES_MS.includes(Number(r.repeatMs)) ? Number(r.repeatMs) : REPEAT_MAX_MS,
  };
}

/** 끝난 뒤 소리가 나는 시간(ms) — 한 번이면 소리 한 번 길이(약 2.5초) */
export function ringSpanMs(sound) {
  const s = normalizeSound(sound);
  return s.repeat ? s.repeatMs : REPEAT_EVERY_MS;
}

/** 울릴 시점(초) 목록 — 한 번이면 [0], 반복이면 repeatMs(10초·30초) 안에서 2.5초마다 */
export function ringOffsets(repeat, repeatMs = REPEAT_MAX_MS) {
  if (!repeat) return [0];
  const out = [];
  for (let t = 0; t < repeatMs; t += REPEAT_EVERY_MS) out.push(t / 1000);
  return out;
}

/** 소리를 깨운다. 깨어났으면 true로 풀리는 약속을 돌려준다(사용자 동작 안에서 불러야 실제로 깨어난다) */
export function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return Promise.resolve(false);
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') return ctx.resume().then(() => ctx.state === 'running').catch(() => false);
    return Promise.resolve(ctx.state === 'running');
  } catch { return Promise.resolve(false); /* 소리 없이 계속 */ }
}

/** 지금 소리를 낼 수 있나. 화면을 새로 읽은 뒤에는 한 번 눌러 주기 전까지 false다(브라우저 자동재생 규칙) */
export function audioReady() {
  return !!ctx && ctx.state === 'running';
}

/** 음 하나: 주파수·파형·시작·길이·세기 */
function note(out, nodes, { f, type = 'sine', at, len, peak, attack = 0.015 }) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.value = f;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  osc.connect(g).connect(out);
  osc.start(at);
  osc.stop(at + len + 0.02);
  nodes.push(osc);
}

/** 소리 한 번(약 0.8~1.6초) */
function voice(type, out, nodes, t0, k) {
  if (type === 'bell') {
    note(out, nodes, { f: 1318.5, at: t0, len: 1.6, peak: 0.28 * k, attack: 0.005 });
    note(out, nodes, { f: 2637, at: t0, len: 0.9, peak: 0.08 * k, attack: 0.005 });
    note(out, nodes, { f: 659.3, at: t0, len: 1.4, peak: 0.12 * k, attack: 0.005 });
  } else if (type === 'chime') {
    [1046.5, 1318.5, 1568].forEach((f, i) => note(out, nodes, { f, type: 'triangle', at: t0 + i * 0.16, len: 0.6, peak: 0.3 * k, attack: 0.008 }));
  } else if (type === 'soft') {
    note(out, nodes, { f: 659.3, at: t0, len: 0.7, peak: 0.22 * k, attack: 0.08 });
    note(out, nodes, { f: 523.3, at: t0 + 0.35, len: 0.9, peak: 0.22 * k, attack: 0.08 });
  } else {
    [0, 0.28, 0.56].forEach((d) => note(out, nodes, { f: 880, at: t0 + d, len: 0.18, peak: 0.25 * k, attack: 0.02 }));
  }
}

/**
 * t0(오디오 시계 초)부터 설정대로 울린다. 반복이면 10초·30초치를 한꺼번에 예약 —
 * 백그라운드 탭에서 setTimeout은 늦어도 오디오 시계는 제때 간다. 돌려주는 함수로 언제든 멈춘다.
 */
function ringAt(t0, sound) {
  const s = normalizeSound(sound);
  if (!s.volume) return null;
  const k = (s.volume / 100) ** 1.6 * 1.6; // 귀는 로그로 듣는다 — 막대 가운데가 「보통」으로 들리게
  const master = ctx.createGain();
  master.gain.value = 1;
  master.connect(ctx.destination);
  const nodes = [];
  for (const off of ringOffsets(s.repeat, s.repeatMs)) voice(s.type, master, nodes, t0 + off, k);
  const last = t0 + ringOffsets(s.repeat, s.repeatMs).at(-1) + 1.8;
  const stop = () => {
    try { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(0, ctx.currentTime); } catch { /* 이미 끝남 */ }
    nodes.forEach((n) => { try { n.stop(); } catch { /* 이미 끝남 */ } });
    try { master.disconnect(); } catch { /* 이미 끊김 */ }
  };
  stop.isPending = () => ctx.currentTime < t0 - 0.05; // 아직 안 울렸나 (시계 건너뜀·기기 시계 변경)
  stop.isRinging = () => ctx.currentTime < last;      // 아직 울리는 중인가 (반복)
  return stop;
}

/** 지금 울린다. 멈춤 함수를 돌려준다(못 울리면 null) */
export function ringNow(sound) {
  try {
    if (!ctx) unlockAudio();
    if (!ctx) return null;
    return ringAt(ctx.currentTime + 0.02, sound);
  } catch {
    return null;
  }
}

/** 미리 듣기 — 반복 설정이어도 한 번만 */
export function preview(sound) {
  return ringNow({ ...normalizeSound(sound), repeat: false });
}

/**
 * delayMs 뒤에 울릴 소리를 오디오 시계에 예약한다. 예약하지 못하면 null → 호출부가 끝날 때 ringNow()를 부른다.
 * @returns {null | (() => void) & { scheduled: true, isPending: () => boolean, isRinging: () => boolean }}
 */
export function scheduleRingIn(delayMs, sound) {
  try {
    unlockAudio();
    if (!ctx || ctx.state !== 'running') return null;
    const stop = ringAt(ctx.currentTime + Math.max(0, delayMs) / 1000, sound);
    if (!stop) return null;
    stop.scheduled = true;
    return stop;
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

/** 화면 알림 권한 상태: granted | denied | default | unsupported */
export function notifyPermission() {
  try { return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission; } catch { return 'unsupported'; }
}

/**
 * 화면 알림 권한을 묻는다 — 반드시 사용자 동작(클릭) 안에서 부른다. 이미 정해졌으면 묻지 않는다.
 * 2026-12-08 소장님 「무음으로 했을 때, 다른 작업을 하더라도 팝업이 보이게」 — 예전엔 묻는 곳이 없어 알림이 한 번도 안 떴다.
 */
export function askNotifyPermission() {
  if (notifyPermission() !== 'default') return Promise.resolve(notifyPermission());
  try {
    const r = Notification.requestPermission();
    return r && typeof r.then === 'function' ? r.catch(() => notifyPermission()) : Promise.resolve(notifyPermission());
  } catch { return Promise.resolve(notifyPermission()); }
}

/**
 * 권한이 있을 때만, 그리고 사용자가 이 화면을 안 보고 있을 때만 시스템 알림.
 * requireInteraction: 사용자가 닫거나 누를 때까지 화면에 남는다(무음이어도 놓치지 않게).
 * silent: 알림은 소리 없이 팝업만 — 소리는 타이머 소리 설정이 맡는다. 운영체제 알림 소리가 따로 나서
 *   무음으로 해 둬도 소리가 났다(2026-12-11 소장님 「무음으로 했는데도 소리난다」).
 * 서비스 워커가 있으면 그걸로 띄운다 — 안드로이드 크롬은 페이지의 new Notification을 막는다.
 */
const NOTIFY_TAG = 'led-focus-timer';
let pageNotice = null;
export function notifyIfGranted(title, body) {
  try {
    if (notifyPermission() !== 'granted') return false;
    if (document.visibilityState === 'visible' && document.hasFocus()) return false;
    const opts = {
      body, tag: NOTIFY_TAG, renotify: false, silent: true, requireInteraction: true, lang: 'ko',
      icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { url: '/#/today' },
    };
    const page = () => {
      const n = new Notification(title, opts);
      n.onclick = () => { window.focus(); n.close(); };
      pageNotice = n;
    };
    const sw = navigator.serviceWorker;
    if (sw?.getRegistration) {
      sw.getRegistration('/')
        .then((reg) => (reg ? reg.showNotification(title, opts) : page()))
        .catch(() => { try { page(); } catch { /* 알림 없이 계속 */ } });
    } else page();
    return true;
  } catch {
    return false;
  }
}

/** 타이머 알림을 닫는다 — 답했으면(다 끝났어요·닫기·소리 멈추기, 다른 창에서 답한 것 포함) 남아 있을 이유가 없다 */
export function closeNotify() {
  try { pageNotice?.close(); } catch { /* 이미 닫힘 */ }
  pageNotice = null;
  try {
    navigator.serviceWorker?.getRegistration?.('/')
      ?.then((reg) => reg?.getNotifications?.({ tag: NOTIFY_TAG }))
      ?.then((list) => { for (const n of list || []) n.close(); })
      ?.catch(() => {});
  } catch { /* 알림 없음 */ }
}

/**
 * delayMs 뒤에 cb를 부른다 — 소리 없는 오디오 노드가 끝나는 이벤트로 깨운다.
 * 다른 탭·다른 앱을 보는 동안 setTimeout은 1분 단위로 늦어지지만 오디오 시계는 제때 간다.
 * 소리를 꺼(크기 0) 둔 경우에도 알림이 제때 뜨게 하려는 것. 못 걸면 null(화면 시계로 처리).
 */
export function scheduleWake(delayMs, cb) {
  try {
    if (!ctx || ctx.state !== 'running') return null;
    const src = ctx.createConstantSource ? ctx.createConstantSource() : ctx.createOscillator();
    const mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(mute).connect(ctx.destination);
    let live = true;
    src.onended = () => { if (live) { live = false; try { mute.disconnect(); } catch { /* 끊김 */ } cb(); } };
    src.start();
    src.stop(ctx.currentTime + Math.max(0, delayMs) / 1000 + 0.05);
    return () => { live = false; try { src.stop(); } catch { /* 이미 끝남 */ } try { mute.disconnect(); } catch { /* 끊김 */ } };
  } catch {
    return null;
  }
}
