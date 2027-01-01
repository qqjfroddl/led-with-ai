// 로그인 화면의 안내 두 가지 (2027-01-01 소장님):
// ① 카카오톡 같은 앱 안의 브라우저에서 열렸으면 — 구글 로그인이 막히므로 바깥 브라우저로 열게 한다
// ② 보통 브라우저의 휴대폰이면 — 홈 화면에 추가하면 앱처럼 열린다는 것을 알려 준다
import { detectInApp, externalUrl, manualSteps, homeSteps } from '../utils/inapp.js';

const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent);
/** 지금 앱 안의 브라우저인가. 맞으면 { app, name, os } */
export const inApp = () => detectInApp(ua());
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const phone = () => /iPhone|iPad|iPod|Android/i.test(ua());

/** 로그인 단추 자리에 넣을 안내. 앱 안의 브라우저가 아니면 빈 글 */
export function inAppNoticeHtml(info = inApp(), href = window.location.href) {
  if (!info) return '';
  const ext = externalUrl(info, href);
  return `<div class="inapp-notice" role="alert">
    <b>${info.name} 안에서 열렸습니다</b>
    <p>여기서는 구글 로그인이 막힙니다. 크롬이나 사파리에서 열어 주세요.</p>
    <div class="inapp-actions">${ext ? '<button type="button" class="inapp-open" data-inapp="open">다른 브라우저로 열기</button>' : ''}<button type="button" class="inapp-copy" data-inapp="copy">주소 복사</button></div>
    <small>${ext ? '단추로 안 열리면 ' : ''}${manualSteps(info)}</small>
    <small class="inapp-msg" aria-live="polite"></small>
  </div>`;
}

/** 로그인 단추 아래에 넣을 「홈 화면에 추가」 안내. 이미 홈 화면 앱이거나 컴퓨터면 빈 글 */
export function homeHintHtml() {
  if (inApp() || !phone() || standalone()) return '';
  return `<details class="home-hint"><summary>홈 화면에 추가하면 앱처럼 바로 열 수 있습니다 · 방법 보기</summary>
    ${homeSteps(ua()).map((x) => `<p><b>${x.who}</b><br>${x.how}</p>`).join('')}
    <p>따로 내려받는 것은 없습니다.</p></details>`;
}

/** 안내의 단추를 잇는다 */
export function wireInAppNotice(root = document, info = inApp()) {
  if (!info) return;
  const msg = root.querySelector('.inapp-msg');
  const copy = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(window.location.href); ok = true; } catch {
      const t = document.createElement('textarea'); t.value = window.location.href; document.body.appendChild(t); t.select();
      try { ok = document.execCommand('copy'); } catch { /* 복사 못 함 */ } t.remove();
    }
    if (msg) msg.textContent = ok ? '주소를 복사했습니다. 크롬이나 사파리 주소창에 붙여 넣어 주세요.' : `복사하지 못했습니다. 주소: ${window.location.host}`;
  };
  root.querySelectorAll('[data-inapp]').forEach((b) => {
    b.onclick = () => {
      const ext = externalUrl(info, window.location.href);
      if (b.dataset.inapp === 'open' && ext) window.location.href = ext; else copy();
    };
  });
}
