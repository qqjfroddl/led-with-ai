// 도움 › 사용 방법 (/help)
// 정본 시안: _preview/인생관리_오늘화면꾸미기_시안.html 의 renderHelp()
// 문구는 위키 「인생관리시스템/방법론」 기준 초안 — 책·강의 표현 최종 확정은 소장님·세중 선배
// 데이터를 읽지 않는 정적 화면이라 DB·로그인 의존이 없다.
import '../styles/help.css';

// ── 영상 자리 ─────────────────────────────────────────────
// 유튜브 사용법 영상: 영상 ID(예: 'dQw4w9WgXcQ')만 넣으면 맨 위에 나온다. null이면 「준비 중」 자리.
export const YOUTUBE_ID = null;

// 짧은 클립(소리 없는 반복 영상, MP4 권장). src에 파일 경로(예: '/help/routine.mp4')를 넣으면 재생된다.
// null이면 「영상 준비 중」 회색 자리. phone: true면 세로(폰) 비율 자리.
export const CLIPS = [
  { id: 'routine', title: '루틴 관리', caption: '「오늘 루틴 ›」 제목 → 영역 고르기 → 알림 켜기 → 저장', src: null },
  { id: 'timer', title: '집중 타이머', caption: '집중 타이머: ▶ → 시간 확인 → 시작 → 끝나면 직접 체크', src: null },
  { id: 'quote', title: '오늘의 문장', caption: '오늘의 문장: 묶음 고르기 · 다른 문장 · 내 문장 넣기', src: null },
  { id: 'deco-look', title: '꾸미기(색·테마)', caption: '바탕 테마 · 포인트 색 · 체크 모양 바꾸기', src: null },
  { id: 'deco-layout', title: '꾸미기(카드 배치)', caption: '카드 순서 · 왼쪽/오른쪽 · 숨기기', src: null },
  { id: 'phone-menu', title: '스마트폰 메뉴', caption: '스마트폰: 아래 시트로 꾸미기 · 메뉴 위/아래', src: null, phone: true },
];

const SECTIONS = [
  ['help-what', '인생관리시스템이란'],
  ['help-day', '하루 흐름'],
  ['help-where', '무엇을 어디에 적나'],
  ['help-today', '오늘 화면 쓰는 법'],
  ['help-deco', '꾸미기'],
  ['help-noti', '알림 받기'],
  ['help-faq', '자주 묻는 질문'],
];

// 오늘 할일 4영역 — 앱 전체와 같은 카테고리 토큰
const AREAS = [
  { id: 'work', label: 'Work', desc: '복잡하고 집중이 필요한 일' },
  { id: 'job', label: 'Job', desc: '간단하고 수시로 생기는 일 — 쌓이면 골치 아파집니다' },
  { id: 'growth', label: 'Growth', desc: '자기계발' },
  { id: 'personal', label: 'Personal', desc: '나와 가족의 일' },
];

// 아이콘은 인라인 SVG (vendor.js 아이콘 등록을 건드리지 않기 위해)
const svg = (d, size = 18) =>
  `<svg class="help-ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON_PLAY = '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>';
const ICON_FILM = '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>';
const ICON_BACK = '<path d="M15 18l-6-6 6-6"/>';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function clipFigure(id) {
  const c = CLIPS.find((x) => x.id === id);
  if (!c) return '';
  const media = c.src
    ? `<video src="${esc(c.src)}" muted loop playsinline autoplay preload="metadata" aria-label="${esc(c.caption)}"></video>`
    : `<div class="help-clip-empty" role="img" aria-label="${esc(c.title)} 영상 준비 중">${svg(ICON_FILM, 22)}<span>영상 준비 중</span><small>${esc(c.title)}</small></div>`;
  return `<figure class="help-clip${c.phone ? ' is-phone' : ''}" data-clip="${esc(c.id)}">${media}<figcaption>${esc(c.caption)}</figcaption></figure>`;
}

function youtubeBlock() {
  if (YOUTUBE_ID) {
    return `<div class="help-yt"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(YOUTUBE_ID)}?rel=0" title="인생관리 앱 사용법 영상" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`;
  }
  return `<div class="help-video">
      <span class="help-video-ic">${svg(ICON_PLAY, 18)}</span>
      <div class="help-video-text"><b>처음이라면 5분 영상부터</b><span>소장님이 직접 설명하는 사용법 영상이 여기에 들어갑니다.</span></div>
      <span class="help-badge">준비 중</span>
    </div>`;
}

export async function renderHelp() {
  const html = `<div class="help-page">
    <header class="help-head">
      <a class="help-back" href="#/today">${svg(ICON_BACK, 16)}<span>오늘로</span></a>
      <h1 class="help-title">사용 방법</h1>
      <p class="help-lead">처음이라면 위에서부터 5분만 읽어 보세요. 움직이는 그림을 보면 어디를 누르는지 바로 알 수 있습니다.</p>
    </header>

    <a class="help-whatsnew" href="/guide/whats-new.html" target="_blank" rel="noopener">
      <span class="help-whatsnew-tag">2.0</span>
      <span class="help-whatsnew-text"><b>달라진 점 한눈에 보기</b><small>새 메뉴·꾸미기·관심 지도·주간계획을 화면과 함께 정리했습니다</small></span>
      <span class="help-whatsnew-go" aria-hidden="true">↗</span>
    </a>

    ${youtubeBlock()}

    <nav class="help-toc" aria-label="사용 방법 목차">
      ${SECTIONS.map(([id, t], i) => `<button type="button" class="help-toc-chip" data-target="${id}">${i + 1}. ${t}</button>`).join('')}
    </nav>

    <section class="help-sec" id="help-what" aria-labelledby="help-what-h">
      <h2 id="help-what-h" tabindex="-1">1. 인생관리시스템이란</h2>
      <p class="help-big">관심을 관리하며 저항을 이기고, 나만의 <b>뿌듯한 하루</b>를 만드는 시스템입니다.</p>
      <p>시간은 통제할 수 없지만, 그 시간 속에서 어디에 관심을 둘지는 정할 수 있습니다. 하기 싫은 마음(저항)은 의지로 버티지 않고 세 가지 힘으로 이깁니다.</p>
      <div class="help-3">
        <div><b>적고</b><span>머릿속 일을 눈에 보이게 적습니다</span></div>
        <div><b>쪼개고</b><span>크고 막막한 일은 작게 나눕니다</span></div>
        <div><b>분출하라</b><span>짧은 마감을 정하고 타이머로 몰입합니다</span></div>
      </div>
      <h3 class="help-h3">내 관심 지도(9블록)</h3>
      <p>오래 붙들고 갈 관심 키워드 아홉 개를 적는 지도입니다. <b>자기계발 · 가족/관계 · 업무/재정</b> 세 영역에 세 개씩, 3×3으로 놓고 블록마다 올해 목표를 하나씩 정합니다. 여기서 시작해 오늘 할일까지 한 줄로 이어집니다.</p>
      <ol class="help-chain" aria-label="9블록에서 오늘 할일까지">
        <li>9블록</li><li>올해 목표</li><li>이번 달 실천계획</li><li>오늘 할일</li>
      </ol>
      <p class="help-sub">메뉴 「계획 › 관심·목표 관리」에서 지도를 채웁니다. 세 영역에 오래 붙들고 갈 관심을 키워드로 세 개씩 적고(떠오르지 않으면 「예시」 키워드를 눌러 넣은 뒤 내 말로 고쳐도 됩니다), 칸마다 「왜 중요한지」 한 줄을 붙이세요(4장). 한 줄이 잘 안 써지면 「AI 추천」으로 후보를 받아 내 말로 고쳐 쓰면 됩니다(하루 10번). 블록마다 올해 목표는 하나(5장), 그 아래에 이번 달 실천계획(6장)을 씁니다. 빈칸이 있어도 괜찮습니다. 같은 영역 안에서 블록 순서를 바꾸려면 칸을 누른 뒤 영역 이름 옆 「‹ 앞으로 · 뒤로 ›」를 누르세요. 이번 달 실천계획은 지도 아래 같은 자리 칸을 눌러 바로 씁니다.</p>
      <p class="help-sub">블록에 <b>루틴·프로젝트·반복업무</b>를 걸어 두면, 블록을 눌렀을 때와 월간 리뷰 「관심 지도로 본 한 달」에서 이번 달 실적(예: 아침 걷기 18/30일, 끝낸 할일 3개)이 보이고, 월간 성찰 AI도 그 숫자로 블록을 돌아봅니다. 걸지 않아도 괜찮습니다.</p>
      <p class="help-sub">아침·낮·밤의 모닝·데이·나이트 루틴은 「계획 › 루틴 관리」에서 정합니다(10장). 9블록 이전에 쓰던 연간 목표·월간 계획은 관심·목표 관리 맨 아래 「예전 기록」에 그대로 남아 있습니다.</p>
    </section>

    <section class="help-sec" id="help-day" aria-labelledby="help-day-h">
      <h2 id="help-day-h" tabindex="-1">2. 하루 흐름</h2>
      <ol class="help-steps">
        <li><b>전날 밤 또는 아침</b> — 오늘 할일을 적습니다. 자기 전에 적으면 걱정이 노트로 옮겨가 잠도 편합니다.</li>
        <li><b>아침</b> — 모닝 루틴을 체크하고, 가장 무거운 Work 일부터 시작합니다.</li>
        <li><b>낮</b> — 하기 싫은 일일수록 <b>집중 타이머</b>를 5분만 걸고 시작합니다. 시작하면 이어서 하게 됩니다.</li>
        <li><b>밤</b> — 하루 성찰 4가지(감사한 일·잘한 일·아쉬운 일·내일의 다짐)를 2~5분 적습니다.</li>
        <li><b>토요일</b> — 「리뷰 › 주간」을 보며 한 주를 돌아봅니다. 달과 해가 끝나면 「월간」·「연간」도 엽니다.</li>
      </ol>
    </section>

    <section class="help-sec" id="help-where" aria-labelledby="help-where-h">
      <h2 id="help-where-h" tabindex="-1">3. 무엇을 어디에 적나</h2>
      <p>헷갈릴 때는 이렇게 물어보세요. <b>「끝나고 남는 게 있나?」</b> 있으면 반복업무나 할일, 했는지만 중요하면 루틴입니다.</p>
      <div class="help-table">
        <table>
          <caption class="help-sr">루틴·반복업무·할일·프로젝트 구분</caption>
          <thead><tr><th scope="col">구분</th><th scope="col">무엇인가</th><th scope="col">예시</th><th scope="col">어디서</th></tr></thead>
          <tbody>
            <tr><th scope="row">루틴</th><td data-label="무엇인가">매일(또는 정한 요일) 하는 습관. 했다·안 했다만 체크</td><td data-label="예시">물 한 잔, 메일함 비우기, 감사 3줄</td><td data-label="어디서">계획 › 루틴 관리</td></tr>
            <tr><th scope="row">반복업무</th><td data-label="무엇인가">정해진 주기마다 돌아오고, 끝내면 결과물이 남는 일</td><td data-label="예시">매주 금요일 주간보고, 매월 1일 정산</td><td data-label="어디서">계획 › 반복업무</td></tr>
            <tr><th scope="row">할일</th><td data-label="무엇인가">오늘 할 일. 4영역으로 나눕니다</td><td data-label="예시">보고서 초안, 고객 메일 회신</td><td data-label="어디서">오늘 › 오늘 할일</td></tr>
            <tr><th scope="row">프로젝트</th><td data-label="무엇인가">시작과 끝이 분명한 큰 일. 작게 쪼개서 할일로 내립니다</td><td data-label="예시">책 쓰기, 이사 준비</td><td data-label="어디서">계획 › 프로젝트</td></tr>
          </tbody>
        </table>
      </div>
      <p class="help-sub">올해 붙들 관심과 목표는 표 바깥, 「계획 › 관심·목표 관리」의 9블록에 적습니다.</p>
      <div class="help-areas">
        ${AREAS.map((a) => `<div data-area="${a.id}"><b>${a.label}</b><span>${a.desc}</span></div>`).join('')}
      </div>
      <p class="help-sub">루틴에도 이 4영역 색을 붙일 수 있습니다(루틴 관리 › 영역). 고르지 않아도 됩니다.</p>
      ${clipFigure('routine')}
    </section>

    <section class="help-sec" id="help-today" aria-labelledby="help-today-h">
      <h2 id="help-today-h" tabindex="-1">4. 오늘 화면 쓰는 법</h2>
      <ul class="help-list">
        <li><b>체크</b> — 루틴과 할일 앞의 동그라미를 누릅니다. 한 번 더 누르면 풀립니다.</li>
        <li><b>오늘 루틴 ›</b> — 제목을 누르면 루틴 관리로 갑니다. 시각·알림·영역·성찰 연결을 여기서 정합니다.</li>
        <li><b>할일·루틴 옆 ▶</b> — 누르면 그 자리에 작은 창이 뜹니다. 시간(마지막으로 쓴 시간이 골라져 있음)을 확인하고 「시작」 한 번이면 됩니다. 도는 동안은 화면 구석의 작은 막대로 남은 시간을 봅니다.</li>
        <li><b>집중 타이머 카드</b> — 할 일을 고르지 않고 그냥 집중할 때 씁니다. 끝나면 「다 끝났어요」로 직접 체크하거나 「○분 더」를 누릅니다. 한 시간은 할일 옆에 ⏱ 40분처럼 쌓입니다.</li>
        <li><b>끝날 때 소리 🔊</b> — 타이머 카드 아래 🔊에서 소리 종류(4가지)·크기·「한 번만 / 누를 때까지 반복(최대 30초)」·폰 알림을 고릅니다. 폰 알림을 켜 두면 화면이 꺼진 폰에도 「끝」 알림이 갑니다(최대 1분 늦을 수 있음).</li>
        <li><b>／✕ 진행중</b> — 기본 체크 모양입니다. 할일 체크칸을 한 번 누르면 ／(진행중), 한 번 더 누르면 ✕(완료)가 됩니다. ▶로 타이머를 시작한 할일도 진행중이 됩니다. 한 번에 완료하고 싶으면 꾸미기 › 체크 모양에서 「✓ 체크」나 다른 모양을 고르세요.</li>
        <li><b>카드 배치</b> — 꾸미기를 열면 카드 위에 「끌어서 옮기기」 손잡이가 생깁니다. 끌어서 왼쪽·오른쪽 줄이나 맨 위·맨 아래 「한 줄 전체」 자리에 놓습니다. 꾸미기 카드 목록의 자리 버튼(왼쪽 → 오른쪽 → 한 줄 전체)으로도 바꿉니다. 집중 타이머·오늘의 문장은 한 줄 전체에 두면 낮고 넓게 바뀝니다.</li>
        <li><b>두 줄 폭</b> — 두 줄 배치에서 왼쪽·오른쪽 카드 사이 경계에 마우스를 올리면 선이 보입니다. 끌면 폭이 바뀌고(30~70%), 두 번 누르면 반반으로 돌아갑니다.</li>
        <li><b>왼쪽 메뉴</b> — 메뉴 오른쪽 가장자리를 끌면 폭이 바뀌고(두 번 누르면 기본 폭), 위의 ◫ 버튼으로 아이콘만 남기고 접습니다.</li>
        <li><b>켜고 끄기</b> — 꾸미기 › 오늘 화면 카드에서 오늘의 문장·집중 타이머 카드·사진, 그리고 할일·루틴 옆 ▶를 따로 켜고 끕니다.</li>
        <li><b>하루 성찰</b> — 저장하면 「성찰 연결」을 켠 루틴(예: 성찰노트)이 자동으로 체크됩니다.</li>
        <li><b>오늘의 문장</b> — 인생관리·명언·성경·내 문장 중에서 고릅니다. 하루 한 문장, 「다른 문장」으로 넘깁니다.</li>
      </ul>
      <div class="help-clips">${clipFigure('timer')}${clipFigure('quote')}</div>
    </section>

    <section class="help-sec" id="help-deco" aria-labelledby="help-deco-h">
      <h2 id="help-deco-h" tabindex="-1">5. 꾸미기</h2>
      <p>오늘 화면 오른쪽 위 <b>꾸미기</b>를 누르면 바로 옆(스마트폰은 아래)에서 바꾸면서 결과를 볼 수 있습니다.</p>
      <ul class="help-list">
        <li>카드 순서·왼쪽/오른쪽 위치·숨기기·처음부터 접어 두기</li>
        <li>메뉴 위치 — PC는 위/왼쪽, 스마트폰은 아래/위</li>
        <li>바탕 테마, 포인트 색, 체크 모양, 큰 날짜, 오늘의 문장 묶음</li>
        <li><b>할일 영역</b> — Work·Job·Growth·Personal 중 안 쓰는 영역을 끕니다. 끈 영역은 새 할일·반복업무에서 고를 수 없고, 이미 있는 할일은 그대로 보입니다. 하나만 켜 두면 영역 구분 없이 「할일」 하나로 씁니다</li>
        <li><b>주간계획 7영역 띠</b> — 계획 › 주간계획의 주간 보기에 아침·1교시·점심·2교시·3교시·저녁·밤 띠를 보이거나 숨깁니다</li>
      </ul>
      <p><b>계획 › 주간계획</b>은 구글 캘린더를 연결한 경우에 씁니다. 한 주는 구글 캘린더에서 세우고, 여기서 월~일 한 주와 한 달을 한눈에 봅니다. 날짜를 누르면 그날 일정을 할일로 가져옵니다. 일정 고치기는 구글 캘린더에서 합니다.</p>
      <p class="help-sub">꾸미기 설정은 기기마다 따로 저장됩니다(할일 영역만 계정에 저장돼 모든 기기에 같이 적용). 「처음 상태로」를 누르면 되돌릴 수 있습니다.</p>
      <div class="help-clips">${clipFigure('deco-look')}${clipFigure('deco-layout')}</div>
      ${clipFigure('phone-menu')}
    </section>

    <section class="help-sec" id="help-noti" aria-labelledby="help-noti-h">
      <h2 id="help-noti-h" tabindex="-1">6. 알림 받기</h2>
      <ol class="help-steps">
        <li><b>아이폰</b> — 사파리에서 공유 버튼 › 「홈 화면에 추가」를 누르고, 홈 화면의 「인생관리」 아이콘으로 앱을 엽니다. 홈 화면 앱에서만 알림을 받을 수 있습니다.</li>
        <li><b>안드로이드·컴퓨터</b> — 크롬이나 엣지에서 그대로 쓰면 됩니다. 홈 화면에 추가하면 앱처럼 열립니다.</li>
        <li>오른쪽 위 「꾸미기」 › 「폰 알림」에서 「이 기기에서 알림 받기」를 누르고, 뜨는 창에서 「허용」을 누릅니다. 「시험 알림 보내기」로 잘 오는지 확인하세요. 알림은 기기마다 따로 켭니다.</li>
        <li>같은 곳에서 「아침 — 오늘 할일 정하기」 「밤 — 하루 성찰」 시각을 정하면 매일 그 시각에 알려 드립니다. 밤 알림은 그날 성찰을 이미 썼으면 오지 않습니다.</li>
        <li>루틴마다 알림은 「계획 › 루틴 관리 › 루틴 세부 설정」에서 시각을 넣고 🔔 알림을 켭니다. 그날 이미 체크한 루틴은 알리지 않습니다.</li>
      </ol>
    </section>

    <section class="help-sec" id="help-faq" aria-labelledby="help-faq-h">
      <h2 id="help-faq-h" tabindex="-1">7. 자주 묻는 질문</h2>
      <details><summary>오늘 못 한 일은 어떻게 하나요?</summary><p>자책하지 말고 다시 배치합니다. 내일로 미루기(이월), 날짜 바꾸기(연기), 안 하기로 정하기(취소) 중에서 고르세요. 결국은 오늘만 잘 살면 됩니다.</p></details>
      <details><summary>루틴이 너무 많아서 다 못 해요.</summary><p>실패하기 어려울 정도로 작게 줄이세요. 「독서 30분」 대신 「책 1쪽」부터 시작하면 됩니다. 66일 꾸준히 하면 습관이 됩니다.</p></details>
      <details><summary>하기 싫은 일이 자꾸 밀려요.</summary><p>가치 있는 일일수록 저항이 큽니다. 준비를 다 하려 하지 말고 타이머 5분부터 거세요.</p></details>
      <details><summary>꾸민 화면이 다른 기기에서는 달라요.</summary><p>꾸미기는 기기마다 따로 저장됩니다. 폰과 PC를 각각 편하게 맞춰 쓰세요.</p></details>
      <details><summary>예전에 쓰던 연간 목표·월간 계획은 어디 있나요?</summary><p>9블록 이전에 쓰던 연간 목표·월간 계획은 지워지지 않고 「계획 › 관심·목표 관리」 맨 아래 「예전 기록」에 그대로 남아 있습니다. 루틴은 「계획 › 루틴 관리」에서 정합니다.</p></details>
    </section>
  </div>`;

  return {
    html,
    onMount: () => {
      const root = document.querySelector('.help-page');
      if (!root) return;
      // 해시 라우터(#/경로)와 부딪히지 않도록 목차는 앵커 대신 버튼 + 스크롤로 이동한다
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      root.querySelector('.help-toc')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-target]');
        if (!btn) return;
        const sec = document.getElementById(btn.dataset.target);
        if (!sec) return;
        sec.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        sec.querySelector('h2')?.focus({ preventScroll: true });
      });
    },
  };
}
