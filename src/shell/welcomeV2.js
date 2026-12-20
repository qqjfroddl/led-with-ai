// 2.0 첫 접속 안내창 (2026-12-19, 장준식) — 1.0 → 2.0 정본 전환 때 기존 사용자에게 달라진 점을 한 번 알린다.
// 문구는 소장님 확정본(12/19). 기기마다 한 번: 어느 버튼으로 닫든 localStorage에 표시하고 다시 띄우지 않는다.
// 박소장 대시보드 안(is-embed)에서는 띄우지 않는다. 스타일은 main.css .confirm 을 그대로 쓰고 .welcome 만 덧붙인다.
// VIDEO_URL 이 있으면 「영상으로 보기」 버튼이 나타난다. 비우면 버튼이 사라진다.

export const WELCOME_KEY = 'led-welcome-v2-seen';
const VIDEO_URL = 'https://www.youtube.com/watch?v=xrHv5Z-Lloc'; // 「처음 쓰는 분을 위한 2분 소개」(@인생관리, 12/20 소장님 — 소리 바꾼 재업로드본). 사용 방법 맨 위 영상(help.js YOUTUBE_ID)과 같은 영상

const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.8L20 10l-5 3.7L16.6 20 12 16.6 7.4 20 9 13.7 4 10l6.1-1.2z"/></svg>';

/** 띄울지 판단 — 순수 함수(테스트용) */
export function shouldShowWelcome({ seen, embed, hash }) {
  if (seen || embed) return false;
  return !String(hash || '').startsWith('#/help');
}

function readSeen() {
  try { return localStorage.getItem(WELCOME_KEY) === '1'; } catch { return true; } // 저장소를 못 쓰면 매번 뜨지 않게 띄우지 않는다
}
function markSeen() {
  try { localStorage.setItem(WELCOME_KEY, '1'); } catch { /* 사생활 보호 모드 */ }
}

let shown = false;

export function maybeShowWelcome() {
  if (shown || typeof document === 'undefined') return;
  const embed = document.documentElement.classList.contains('is-embed');
  if (!shouldShowWelcome({ seen: readSeen(), embed, hash: location.hash })) return;
  if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) return;
  shown = true;

  const el = document.createElement('dialog');
  el.className = 'confirm welcome';
  el.setAttribute('aria-labelledby', 'welcome-title');
  el.innerHTML = `
    <form method="dialog" class="confirm-box">
      <div class="confirm-icon" aria-hidden="true">${ICON}</div>
      <h2 id="welcome-title" class="confirm-title">인생관리 2.0으로 바뀌었어요</h2>
      <p class="confirm-msg">지금까지 적어 오신 할일·루틴·성찰은 그대로 남아 있습니다.</p>
      <h3 class="welcome-h">달라진 점</h3>
      <ul class="welcome-list">
        <li><b>관심·목표(9블록)</b> — 내 관심사 9가지를 정하고, 목표·이번 달 계획·루틴을 블록에 걸어 둡니다.</li>
        <li><b>오늘 화면</b> — 할일을 「진행중 → 완료」 순서로 체크합니다. 집중 타이머와 폰 알림도 쓸 수 있습니다.</li>
        <li><b>주간계획·리뷰 달력</b> — 구글 캘린더 일정과 함께 한 주와 한 달을 돌아봅니다.</li>
        <li><b>꾸미기</b> — 메뉴 위치, 색, 카드 순서를 원하는 대로 바꿀 수 있습니다.</li>
      </ul>
      <p class="confirm-msg welcome-note">예전에 쓰신 연간 목표와 월간 계획은 「계획 › 관심·목표」 맨 아래 「예전 기록」에 있습니다.</p>
      <div class="confirm-actions">
        ${VIDEO_URL ? '<button type="button" class="confirm-cancel" data-welcome="video">영상으로 보기</button>' : ''}
        <button type="button" class="confirm-cancel" data-welcome="help">사용 방법 보기</button>
        <button type="submit" class="confirm-ok" value="start" data-welcome="start">시작하기</button>
      </div>
    </form>`;

  el.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-welcome]');
    if (!b) return;
    if (b.dataset.welcome === 'help') { el.close('help'); location.hash = '#/help'; }
    else if (b.dataset.welcome === 'video') { el.close('video'); window.open(VIDEO_URL, '_blank', 'noopener'); }
  });
  el.addEventListener('close', () => { markSeen(); el.remove(); });
  document.body.appendChild(el);
  el.showModal();
  el.querySelector('.confirm-ok')?.focus();
}
