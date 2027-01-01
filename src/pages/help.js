// 도움 › 사용 방법 (/help)
// 2026-12-02 소장님: 기존 사용 방법 + 「2.0 달라진 점」 안내를 합쳐 하나의 사용 설명으로(화면 사진 public/help/*.jpg)
// 문구는 위키 「인생관리시스템/방법론」 기준 초안 — 책·강의 표현 최종 확정은 소장님·세중 선배
// 데이터를 읽지 않는 정적 화면이라 DB·로그인 의존이 없다.
import '../styles/help.css';

// ── 영상 자리 ─────────────────────────────────────────────
// 유튜브 사용법 영상: 영상 ID(예: 'dQw4w9WgXcQ')만 넣으면 맨 위에 나온다. null이면 「준비 중」 자리.
export const YOUTUBE_ID = 'xrHv5Z-Lloc'; // 「인생관리AI앱 2.0, 처음 쓰는 분을 위한 2분 소개」(12/20 소장님). 안내창 「영상으로 보기」(welcomeV2.js VIDEO_URL)와 같은 영상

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
  ['help-screen', '화면 구성'],
  ['help-day', '하루·한 주 흐름'],
  ['help-where', '무엇을 어디에 적나'],
  ['help-today', '오늘 화면'],
  ['help-plan', '관심·목표(9블록)'],
  ['help-routine', '루틴 관리'],
  ['help-weekplan', '주간계획'],
  ['help-review', '리뷰'],
  ['help-deco', '꾸미기'],
  ['help-noti', '폰·알림'],
  ['help-faq', '자주 묻는 질문'],
];

// 화면 사진(public/help/*.jpg, 예시 데이터로 찍음 — 하네스 guide_shots*.py). 크기는 자리 잡기용
const SHOTS = {
  'today-pc': [1100, 739], 'phone-today': [780, 1688], 'menu-top': [1100, 361], 'look-panel': [1100, 739],
  todos: [494, 756], 'todo-time': [400, 350], 'gcal-import': [520, 276], 'timer-pick': [320, 272], 'timer-sound': [494, 674],
  'plan-map': [1040, 1585], 'plan-steps': [1040, 556], 'plan-keywords': [1040, 780], 'plan-ai': [324, 378], 'plan-detail': [1040, 702], 'plan-unlinked': [732, 230], 'plan-month-edit': [1040, 861],
  'routine-days': [1100, 773], 'routine-detail': [1100, 1103],
  'weekplan-week': [1040, 820], 'weekplan-phone': [780, 1280], 'weekplan-month': [1040, 720],
  'review-weekly': [966, 600], 'review-monthly': [1030, 1310],
};
/** 화면 사진 한 장. size: 'full'(기본) | 'half'(나란히 두 장) | 'phone'(세로 폰) | 'small' */
function shot(id, caption, size = 'full') {
  const [w, h] = SHOTS[id] || [800, 500];
  return `<figure class="help-shot is-${size}"><img src="/help/${id}.jpg" width="${w}" height="${h}" loading="lazy" decoding="async" alt="${esc(caption)}"><figcaption>${caption}</figcaption></figure>`;
}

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
const ICON_BACK = '<path d="M15 18l-6-6 6-6"/>';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 영상은 넣었을 때만 보인다(「준비 중」 자리는 두지 않는다 — 2026-12-02 소장님). 강의를 녹화하면 YOUTUBE_ID·CLIPS src만 채우면 된다
function clipFigure(id) {
  const c = CLIPS.find((x) => x.id === id);
  if (!c?.src) return '';
  return `<figure class="help-clip${c.phone ? ' is-phone' : ''}" data-clip="${esc(c.id)}"><video src="${esc(c.src)}" muted loop playsinline autoplay preload="metadata" aria-label="${esc(c.caption)}"></video><figcaption>${esc(c.caption)}</figcaption></figure>`;
}

function youtubeBlock() {
  if (!YOUTUBE_ID) return '';
  return `<div class="help-yt"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(YOUTUBE_ID)}?rel=0" title="인생관리 앱 사용법 영상" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`;
}

export async function renderHelp() {
  const html = `<div class="help-page">
    <header class="help-head">
      <a class="help-back" href="#/today">${svg(ICON_BACK, 16)}<span>오늘로</span></a>
      <h1 class="help-title">사용 방법</h1>
      <p class="help-lead">처음이라면 1~5장만 읽어도 바로 쓸 수 있습니다. 화면 사진은 예시 데이터입니다. 궁금한 곳은 목차를 눌러 바로 가세요.</p>
    </header>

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
      <h3 class="help-h3">계획에서 오늘까지 한 줄로</h3>
      <p>오래 붙들고 갈 관심 아홉 개(9블록)에서 시작해, 올해 목표 → 이번 달 실천계획 → 이번 주 → 오늘 할일·루틴으로 이어집니다.</p>
      <ol class="help-chain" aria-label="9블록에서 오늘 할일까지">
        <li>9블록</li><li>올해 목표</li><li>이번 달 실천계획</li><li>주간계획</li><li>오늘 할일·루틴</li>
      </ol>
    </section>

    <section class="help-sec" id="help-screen" aria-labelledby="help-screen-h">
      <h2 id="help-screen-h" tabindex="-1">2. 화면 구성</h2>
      <p>메뉴는 하는 일 순서대로 <b>계획 · 실행 · 리뷰</b>로 묶여 있습니다. 계획을 세우고, 오늘 실행하고, 리뷰로 돌아봅니다.</p>
      ${shot('today-pc', '컴퓨터 화면 — 왼쪽 메뉴, 맨 위 한 줄, 오늘 화면 카드')}
      <div class="help-table">
        <table>
          <caption class="help-sr">메뉴 구성</caption>
          <thead><tr><th scope="col">묶음</th><th scope="col">메뉴</th><th scope="col">하는 일</th></tr></thead>
          <tbody>
            <tr><th scope="row">계획</th><td data-label="메뉴">관심·목표 / 루틴 관리 / 프로젝트 / 반복업무 / 주간계획</td><td data-label="하는 일">9블록과 올해 목표·이번 달 실천계획, 매일 루틴, 큰 일, 돌아오는 일, 한 주 일정</td></tr>
            <tr><th scope="row">실행</th><td data-label="메뉴">오늘</td><td data-label="하는 일">루틴·할일 체크, 집중 타이머, 하루 성찰</td></tr>
            <tr><th scope="row">리뷰</th><td data-label="메뉴">주간 / 월간 / 연간</td><td data-label="하는 일">해낸 일과 실천율을 돌아봅니다</td></tr>
            <tr><th scope="row">도움</th><td data-label="메뉴">사용 방법</td><td data-label="하는 일">지금 보고 계신 이 화면입니다</td></tr>
          </tbody>
        </table>
      </div>
      <h3 class="help-h3">맨 위 한 줄</h3>
      <p>날짜(‹ › 로 하루씩 이동) · 카드 바로가기(루틴·문장·성찰·할일·타이머) · <b>꾸미기</b> · 내 사진(누르면 로그아웃)이 한 줄에 있습니다. 바로가기를 누르면 그 카드로 바로 내려갑니다.</p>
      <div class="help-pair">
        ${shot('phone-today', '스마트폰 — 메뉴는 아래 탭(계획·오늘·리뷰·사용법)', 'phone')}
        <div>
          <h3 class="help-h3">스마트폰에서는</h3>
          <p>메뉴가 <b>화면 아래 탭</b>으로 바뀝니다. 「계획」·「리뷰」를 누르면 그 안의 메뉴가 아래에서 올라옵니다.</p>
          <p>위쪽 팔레트 아이콘이 <b>꾸미기</b>입니다. 메뉴를 위로 올리고 싶으면 꾸미기 › 메뉴 위치에서 바꿉니다.</p>
        </div>
      </div>
    </section>

    <section class="help-sec" id="help-day" aria-labelledby="help-day-h">
      <h2 id="help-day-h" tabindex="-1">3. 하루·한 주 흐름</h2>
      <ol class="help-steps">
        <li><b>일요일 저녁</b> — 구글 캘린더에 이번 주 일정을 시간대별로 넣고, 「계획 › 주간계획」에서 한 주를 미리 봅니다(8장).</li>
        <li><b>전날 밤 또는 아침</b> — 오늘 할일을 적습니다. 자기 전에 적으면 걱정이 노트로 옮겨가 잠도 편합니다.</li>
        <li><b>아침</b> — 모닝 루틴을 체크하고, 가장 무거운 Work 일부터 시작합니다.</li>
        <li><b>낮</b> — 하기 싫은 일일수록 <b>집중 타이머</b>를 5분만 걸고 시작합니다. 시작하면 이어서 하게 됩니다.</li>
        <li><b>밤</b> — 하루 성찰 4가지(감사한 일·잘한 일·아쉬운 일·내일의 다짐)를 2~5분 적습니다.</li>
        <li><b>토요일</b> — 「리뷰 › 주간」을 보며 한 주를 돌아봅니다. 달과 해가 끝나면 「월간」·「연간」도 엽니다.</li>
      </ol>
    </section>

    <section class="help-sec" id="help-where" aria-labelledby="help-where-h">
      <h2 id="help-where-h" tabindex="-1">4. 무엇을 어디에 적나</h2>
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
      <p class="help-sub">올해 붙들 관심과 목표는 표 바깥, 「계획 › 관심·목표」의 9블록에 적습니다(6장).</p>
      <div class="help-areas">
        ${AREAS.map((a) => `<div data-area="${a.id}"><b>${a.label}</b><span>${a.desc}</span></div>`).join('')}
      </div>
      <p class="help-sub">영역으로 나누기 어렵다면 꾸미기 › 할일 영역에서 안 쓰는 영역을 끄세요. 하나만 켜 두면 영역 구분 없이 「할일」 하나로 씁니다. 루틴에도 이 4영역 색을 붙일 수 있습니다(고르지 않아도 됩니다).</p>
    </section>

    <section class="help-sec" id="help-today" aria-labelledby="help-today-h">
      <h2 id="help-today-h" tabindex="-1">5. 오늘 화면</h2>
      <div class="help-pair">
        ${shot('todos', '／ = 진행중, ✕ = 완료, 14:00 = 시각을 정한 할일', 'half')}
        <div>
          <h3 class="help-h3">체크는 「진행중 → 완료」</h3>
          <p>할일 체크칸을 <b>한 번 누르면 ／(진행중)</b>, <b>한 번 더 누르면 ✕(완료)</b>입니다. 하다 만 일과 손대지 않은 일이 한눈에 구분됩니다. ▶로 타이머를 시작한 할일도 진행중이 됩니다.</p>
          <p>한 번에 완료하고 싶으면 꾸미기 › 체크 모양에서 「✓ 체크」나 다른 모양을 고르세요. 루틴은 한 번 누르면 체크, 한 번 더 누르면 풀립니다.</p>
        </div>
      </div>

      <h3 class="help-h3">시각·알림·구글 캘린더</h3>
      <div class="help-pair">
        ${shot('todo-time', '날짜·시간 창 — 시각과 알림(정각·10분 전·30분 전·1시간 전)', 'half')}
        <div>
          <ul class="help-list">
            <li>할일 줄의 <b>달력 아이콘</b>을 누르면 날짜뿐 아니라 <b>시각</b>과 <b>알림</b>을 정합니다. 시각을 정한 할일은 제목 앞에 <b>14:00</b>처럼 붙습니다.</li>
            <li>같은 창의 <b>「구글 캘린더에 추가」</b>로 그 할일을 구글 일정으로 바로 만듭니다.</li>
            <li>할일 입력칸 옆 <b>「구글 캘린더 가져오기」</b>로 그날 구글 일정을 골라 할일로 가져옵니다. 이미 가져온 일정에는 「가져옴」이 붙습니다.</li>
          </ul>
          ${shot('gcal-import', '「구글 캘린더 가져오기」 — 그날 일정을 골라 할일로', 'full')}
        </div>
      </div>
      <details class="help-more">
        <summary>구글 캘린더 처음 연결하기 <small>컴퓨터에서 한 번</small></summary>
        <ol class="help-steps">
          <li>컴퓨터 브라우저에서 calendar.google.com › 설정(톱니바퀴)을 엽니다. 구글 캘린더 폰 앱에는 이 화면이 없습니다.</li>
          <li>왼쪽 「내 캘린더의 설정」 아래에서 가져올 캘린더 이름을 누릅니다.</li>
          <li>「캘린더 통합」 칸 맨 아래 <b>「iCal 형식의 비공개 주소」</b>를 복사합니다. 공개 주소가 아니라 비공개 주소입니다.</li>
          <li>오늘 화면 › 구글 캘린더 가져오기 › 이름을 적고 주소를 붙여넣어 「연결」을 누릅니다.</li>
        </ol>
        <p class="help-tip"><b>비공개 주소는 내 캘린더를 여는 열쇠입니다.</b> 다른 사람에게 보내지 마세요. 새어 나간 것 같으면 구글 캘린더 설정에서 「재설정」을 누르면 예전 주소는 바로 쓸 수 없게 됩니다.</p>
      </details>

      <h3 class="help-h3">집중 타이머</h3>
      <div class="help-pair">
        ${shot('timer-pick', '할일·루틴 옆 ▶ → 시간 고르기', 'small')}
        ${shot('timer-sound', '타이머 카드의 🔊 — 끝날 때 소리·크기·반복·폰 알림', 'half')}
      </div>
      <ul class="help-list">
        <li><b>할일·루틴 옆 ▶</b> — 누르면 시간(마지막으로 쓴 시간이 골라져 있음)을 확인하고 「시작」 한 번이면 됩니다. 도는 동안은 화면 구석의 작은 막대로 남은 시간을 봅니다.</li>
        <li><b>집중 타이머 카드</b> — 할 일을 고르지 않고 그냥 집중할 때 씁니다. 끝나면 「다 끝났어요」나 「○분 더」를 누릅니다. 할일·루틴을 골라 시작했다면 「다 끝났어요」를 누르는 순간 완료로 저장됩니다. 다른 메뉴를 보고 있어도 됩니다. 집중한 시간은 할일 옆에 ⏱ 40분처럼 쌓입니다.</li>
        <li><b>끝날 때 소리 🔊</b> — 소리 4가지·크기·「한 번만 / 10초 반복 / 30초 반복」(반복은 누르면 멈춤)·폰 알림을 고릅니다. 크기를 0으로 두면 소리가 나지 않습니다.</li>
        <li><b>여러 기기</b> — 컴퓨터에서 시작한 타이머를 폰에서 열어도 이어서 보입니다. 한 곳에서 「소리 멈추기」를 누르면 다른 창의 소리도 함께 멈춥니다.</li>
      </ul>

      <h3 class="help-h3">그 밖에</h3>
      <ul class="help-list">
        <li><b>하루 성찰</b> — 「성찰 작성하기」나 카드 제목 옆 화살표로 엽니다. 저장하면 「성찰 연결」을 켠 루틴(예: 성찰노트)이 자동으로 체크됩니다.</li>
        <li><b>오늘의 문장</b> — 인생관리·명언·성경·내 문장 중에서 고릅니다. 하루 한 문장, 「다른 문장」으로 넘깁니다.</li>
        <li><b>루틴 쉬는 날</b> — 루틴을 「주중만」으로 정했다면 주말에 「오늘은 루틴 쉬는 날입니다」가 보이고, 그날은 실천율에서 빠집니다.</li>
        <li><b>다른 기기와 맞춰짐</b> — 폰에서 체크한 루틴·할일이 컴퓨터 화면으로 돌아오면 다시 읽혀 맞춰집니다.</li>
        <li><b>사진 카드</b> — 꾸미기에서 켜면 좋아하는 사진을 오늘 화면에 둘 수 있습니다(그 기기에만 저장).</li>
      </ul>
      <div class="help-clips">${clipFigure('timer')}${clipFigure('quote')}</div>
    </section>

    <section class="help-sec" id="help-plan" aria-labelledby="help-plan-h">
      <h2 id="help-plan-h" tabindex="-1">6. 관심·목표(9블록)</h2>
      <p>「계획 › 관심·목표」에서 내 삶의 관심 아홉 개를 한 장 지도로 놓습니다. <b>자기계발</b>(나를 키우는 일) · <b>가족·관계</b>(함께 사는 일) · <b>업무·재정</b>(일과 돈) 세 영역에 세 칸씩입니다.</p>
      ${shot('plan-map', '위에서부터 내 관심 지도 · 올해 목표 · 이번 달 실천계획 — 셋 다 같은 자리입니다')}
      <ul class="help-list">
        <li>블록은 해가 바뀌어도 그대로 갑니다. <b>목표는 해마다 다시</b> 정합니다.</li>
        <li>카드 오른쪽 위 <b>「키워드 고치기」 「의미 고치기」 「9칸 한 번에 고치기」</b>를 누르면 아홉 칸이 한 화면에 열립니다. 고치고 저장은 한 번만 누릅니다.</li>
      </ul>

      <h3 class="help-h3">처음 쓰기 — 한 걸음씩</h3>
      ${shot('plan-steps', '왼쪽에는 완성된 예시, 오른쪽에는 지금 적을 칸 — 폰에서는 예시가 칸 위에 나옵니다')}
      <ul class="help-list">
        <li>완성된 예시(직장인·대학생)를 먼저 보고, <b>키워드 → 의미 → 올해 목표 → 이번 달</b> 순서로 한 영역씩 적습니다.</li>
        <li>「다음」을 누를 때마다 저장됩니다. <b>「오늘은 여기까지」</b>로 멈추면 다음에 「이어서 쓰기」로 이어 갑니다.</li>
        <li>의미부터는 칸마다 <b>「AI 추천」</b>이 있습니다. 한 번 누르면 그 영역 세 칸의 추천을 함께 받아 두고, 하루 횟수는 한 번만 씁니다. 글을 직접 고친 뒤 다시 누르면 한 번 더 씁니다.</li>
      </ul>

      <h3 class="help-h3">블록 하나씩 — 예시 키워드와 AI 추천</h3>
      ${shot('plan-keywords', '빈 칸의 「+ 칸 채우기」 → 영역에 맞는 예시 키워드를 눌러 빠르게 고르기')}
      <div class="help-pair">
        ${shot('plan-ai', '「살 빼기」라고 적고 AI 추천 → 한마디 평가 + 다듬은 안', 'small')}
        <div>
          <p>의미·목표·실천계획 칸에 <b>먼저 적어 두고</b> 「AI 추천」을 누르면, AI가 그 초안을 평가하고 <b>더 구체적인 안</b>을 줍니다. 비어 있을 때 누르면 키워드에 맞는 후보를 줍니다.</p>
          <p>마음에 드는 안을 누르면 칸에 들어가고, 내 말로 고쳐 쓰면 됩니다. <b>올해 목표</b>는 누를 때마다 한 줄씩 쌓이고, 다시 누르면 그 줄이 빠집니다. AI 추천은 하루에 쓸 수 있는 횟수가 정해져 있습니다.</p>
        </div>
      </div>

      <h3 class="help-h3">올해 목표 — 칸에서 바로 쓰기</h3>
      <ul class="help-list">
        <li>「올해 목표」 칸을 누르면 그 자리에서 적습니다. <b>한 줄에 하나씩</b> 적으세요. 실천계획 칸 위쪽에도 작게 함께 보입니다.</li>
        <li>이룬 목표는 칸을 누르고 <b>「이뤘어요」</b>, 방향이 달라졌으면 <b>「다른 목표로 바꾸기」</b>. 지난 목표는 칸 아래에 기록으로 남습니다.</li>
        <li>새해에는 <b>「작년 목표 복사하기」</b>를 누르면 빈 칸에 작년 목표가 한 번에 들어갑니다. 달라진 것만 고치세요. 작년에 「이뤘어요」로 닫은 목표는 빠집니다. 골라서 넣고 싶으면 칸을 눌러 이어 갈 줄만 누르면 됩니다. 아홉 칸이 다 차 있으면 단추 대신 「목표가 모두 적혀 있습니다」가 보입니다.</li>
      </ul>

      <h3 class="help-h3">블록 자세히 — 루틴·프로젝트·반복업무 걸기</h3>
      ${shot('plan-detail', '블록을 누르면 올해 목표 · 이번 달 실천계획 · 걸린 일과 이번 달 실적이 한곳에')}
      <ul class="help-list">
        <li><b>+ 루틴 걸기 / + 프로젝트 걸기 / + 반복업무 걸기</b>로 이 관심과 이어진 일을 연결합니다.</li>
        <li>걸어 두면 <b>이번 달 실적</b>이 숫자로 보입니다 — 루틴은 한 날/할 날, 프로젝트는 이번 달 끝낸 할일, 반복업무는 한 횟수. 월간 리뷰와 월간 성찰 AI도 이 숫자로 블록을 돌아봅니다.</li>
        <li>블록 이름 옆 <b>고치기</b>로 키워드를 바꾸고, 영역 이름 옆 <b>‹ 앞으로 · 뒤로 ›</b>로 같은 영역 안에서 자리를 옮깁니다.</li>
        <li>더 붙들지 않기로 한 관심은 <b>블록 내려놓기</b>. 지금까지의 기록은 지워지지 않습니다.</li>
      </ul>
      <div class="help-pair">
        ${shot('plan-unlinked', '맨 아래 「블록에 안 걸린 것」 — 처음엔 접혀 있습니다', 'half')}
        <p>모든 일을 블록에 걸 필요는 없습니다. 걸리지 않은 루틴·프로젝트·반복업무는 맨 아래 「블록에 안 걸린 것」에 모여 있습니다. 제목을 누르면 펼쳐지고, 거기서 언제든 걸 수 있습니다.</p>
      </div>

      <h3 class="help-h3">이번 달 실천계획 — 칸에서 바로 쓰기</h3>
      ${shot('plan-month-edit', '실천계획 칸을 눌러 쓰는 중 — 예시를 누르면 한 줄씩 더해지고, AI 추천도 쓸 수 있습니다')}
      <p>「운동」처럼 막연한 줄보다 <b>「주 3회 아침 30분 걷기」</b>처럼 언제·얼마나가 들어간 줄이 실천하기 쉽습니다.</p>
      <p>지난달과 비슷한 달이면 <b>「지난달 계획 복사하기」</b>를 누르세요. 빈 칸에만 한 번에 들어가고, 이미 적은 칸은 그대로 있습니다.</p>
      <h3 class="help-h3">되새김 — 목표와 계획은 자주 읽어야 합니다</h3>
      <p>실천계획 칸마다 아래에 <b>「✓ 되새김」</b> 버튼이 있습니다. 그 블록의 올해 목표와 이번 달 실천계획을 읽고 누르세요. 블록마다 「오늘 1번 · 이번 달 6번」처럼 따로 쌓이고, 위에는 「오늘 되새긴 블록 3/9」가 보입니다. 바쁜 날은 블록 하나만 읽어도 좋습니다. 같은 블록을 1분 안에 다시 누른 것은 세지 않습니다.</p>
      <p class="help-sub">9블록 이전에 쓰던 연간 목표·월간 계획은 관심·목표 맨 아래 「예전 기록」에 그대로 남아 있습니다.</p>
    </section>

    <section class="help-sec" id="help-routine" aria-labelledby="help-routine-h">
      <h2 id="help-routine-h" tabindex="-1">7. 루틴 관리</h2>
      <p>「계획 › 루틴 관리」에서 모닝·데이·나이트 루틴과 <b>루틴 하는 날</b>을 정합니다. 오늘 화면의 「오늘 루틴 ›」 제목을 눌러도 여기로 옵니다.</p>
      ${shot('routine-days', '「수정하기」 → 루틴 하는 날: 매일 / 주중만(주말은 쉼) / 주중·주말 따로')}
      <div class="help-table">
        <table>
          <caption class="help-sr">루틴 하는 날</caption>
          <thead><tr><th scope="col">고르는 것</th><th scope="col">이럴 때</th></tr></thead>
          <tbody>
            <tr><th scope="row">매일</th><td data-label="이럴 때">날마다 같은 루틴</td></tr>
            <tr><th scope="row">주중만</th><td data-label="이럴 때">평일에만 하고 주말은 쉬고 싶을 때 — 주말은 실천율에서 빠집니다</td></tr>
            <tr><th scope="row">주중·주말 따로</th><td data-label="이럴 때">주말 루틴을 따로 두고 싶을 때</td></tr>
          </tbody>
        </table>
      </div>
      <h3 class="help-h3">달이 바뀌면</h3>
      <p>루틴은 <b>고치지 않으면 그대로 이어집니다.</b> 새 달 1일이 되면 지난달 루틴이 알림 시각과 함께 그대로 나옵니다. 바꾸고 싶으면 「수정하기」를 누르세요. 지난달 기록과 실천율은 달라지지 않습니다.</p>
      <h3 class="help-h3">루틴 세부 설정</h3>
      ${shot('routine-detail', '루틴마다 영역·시각·알림·성찰 연결')}
      <ul class="help-list">
        <li><b>영역</b>을 고르면 오늘 화면에서 할일과 같은 색으로 보입니다.</li>
        <li><b>시각</b>을 적고 <b>알림</b>을 켜면 그 시각에 폰으로 알려 드립니다. 그날 이미 체크한 루틴은 알리지 않습니다.</li>
        <li><b>성찰 연결</b>을 켜 두면 하루 성찰을 저장할 때 그 루틴(예: 성찰노트)이 자동으로 체크됩니다.</li>
      </ul>
      <div class="help-clips">${clipFigure('routine')}</div>
    </section>

    <section class="help-sec" id="help-weekplan" aria-labelledby="help-weekplan-h">
      <h2 id="help-weekplan-h" tabindex="-1">8. 주간계획</h2>
      <p>「계획 › 주간계획」은 <b>구글 캘린더를 연결한 분</b>이 씁니다. 한 주는 구글 캘린더에서 세우고, 여기서 월~일 한 주와 한 달을 한눈에 봅니다.</p>
      <p>주간 보기에는 하루를 <b>아침 · 1교시 · 점심 · 2교시 · 3교시 · 저녁 · 밤</b> 7영역으로 나눈 옅은 띠가 깔립니다. 강의에서 배운 「하루를 7 영역으로 관리」를 그대로 옮겼습니다.</p>
      ${shot('weekplan-week', '주간 보기 — 오른쪽 끝에 7영역 이름, 오늘 줄과 지금 시각 선')}
      <div class="help-pair">
        ${shot('weekplan-phone', '스마트폰 — 날짜별 목록, 시각 옆에 7영역 이름표', 'phone')}
        <div>
          <ul class="help-list">
            <li><b>날짜를 누르면</b> 그날 구글 일정이 뜨고, 골라서 <b>오늘 할일로 가져올</b> 수 있습니다.</li>
            <li><b>월간</b>을 누르면 한 달 달력으로 봅니다.</li>
            <li>일정을 고치거나 옮기려면 <b>「구글 캘린더에서 고치기 ↗」</b>를 누릅니다. 이 화면은 보기 전용입니다.</li>
            <li>구글에서 방금 바꾼 일정은 최대 5분 뒤에 보입니다.</li>
            <li>7영역 띠가 필요 없으면 꾸미기 › 주간계획에서 숨깁니다.</li>
          </ul>
        </div>
      </div>
      ${shot('weekplan-month', '월간 보기 — 칸마다 일정 3개까지, 더 있으면 +숫자')}
      <details class="help-more">
        <summary>이렇게 써 보세요 <small>일요일 저녁 10분</small></summary>
        <ol class="help-steps">
          <li><b>일요일 저녁, 구글 캘린더를 엽니다.</b> 이번 주에 꼭 할 일을 시간대(아침·1교시·2교시…)에 맞춰 일정으로 넣습니다. 오전은 집중이 필요한 일, 오후는 회의·정리처럼 나누면 좋습니다.</li>
          <li><b>앱의 주간계획에서 한 주를 봅니다.</b> 빈 시간대와 몰린 날이 한눈에 보입니다. 쉬는 시간·가족 시간이 빠지지 않았는지 살펴봅니다.</li>
          <li><b>아침마다 오늘 날짜를 눌러 할일로 가져옵니다.</b> 가져온 일정은 시각이 붙은 할일이 됩니다.</li>
        </ol>
      </details>
      <p class="help-sub">아직 연결하지 않았다면 주간계획 화면의 「구글 캘린더 연결하기」를 누르세요. 연결 방법은 5장 「구글 캘린더 처음 연결하기」와 같습니다.</p>
    </section>

    <section class="help-sec" id="help-review" aria-labelledby="help-review-h">
      <h2 id="help-review-h" tabindex="-1">9. 리뷰</h2>
      <h3 class="help-h3">주간 — 날짜별 해낸 일</h3>
      ${shot('review-weekly', '날마다 끝낸 할일, 시각, 루틴 수, 성찰 한 줄')}
      <p>「리뷰 › 주간」에 월요일부터 일요일까지 그날 해낸 일이 날짜별로 모이고, AI가 한 주를 정리해 드립니다.</p>
      <h3 class="help-h3">월간 — 이번 달 달력과 「관심 지도로 본 한 달」</h3>
      ${shot('review-monthly', '위: 날짜를 누르면 그날 한 일 · 아래: 블록마다 실천계획과 걸린 일의 실적')}
      <p>맨 위 달력에서 날짜를 누르면 그날 한 일을 봅니다. 그 아래에서 9블록별로 한 달을 돌아보고, 월간 AI 성찰도 9블록을 함께 읽고 정리합니다. 한 해가 끝나면 「연간」에서 일 년을 돌아봅니다.</p>
    </section>

    <section class="help-sec" id="help-deco" aria-labelledby="help-deco-h">
      <h2 id="help-deco-h" tabindex="-1">10. 꾸미기</h2>
      <p>맨 위 <b>꾸미기</b>를 누르면 오른쪽(스마트폰은 아래)에 설정 칸이 열립니다. 바꾸는 즉시 화면에 반영됩니다.</p>
      ${shot('look-panel', '꾸미기 칸이 열린 모습 — 카드 위에 「끌어서 옮기기」 손잡이가 생깁니다')}
      <ul class="help-list">
        <li><b>오늘 화면 카드</b> — 오늘의 문장·집중 타이머·사진, 할일·루틴 옆 ▶를 켜고 끕니다. 순서·왼쪽/오른쪽/한 줄 전체·처음부터 접어 두기도 정합니다.</li>
        <li><b>카드 끌어서 옮기기</b>(컴퓨터·태블릿) — 손잡이를 끌어 왼쪽·오른쪽 줄이나 맨 위·맨 아래 「한 줄 전체」 자리에 놓습니다. 타이머·오늘의 문장은 한 줄 전체에 두면 낮고 넓게 바뀝니다.</li>
        <li><b>할일 영역</b> — Work·Job·Growth·Personal 중 쓰는 것만 켭니다. 끈 영역은 새 할일·반복업무에서 고를 수 없고, 이미 있는 할일은 그대로 보입니다.</li>
        <li><b>바탕 테마·포인트 색·체크 모양·날짜 크기</b></li>
        <li><b>주간계획 7영역 띠</b> — 보이기/숨기기</li>
        <li><b>메뉴 위치</b> — 컴퓨터는 왼쪽/위, 스마트폰은 아래/위</li>
        <li><b>폰 알림</b> — 이 기기에서 알림 받기(11장)</li>
      </ul>
      ${shot('menu-top', '메뉴 위치를 「위」로 바꾼 모습')}
      <ul class="help-list">
        <li><b>두 줄 폭</b> — 왼쪽·오른쪽 카드 사이 경계를 끌면 폭이 바뀌고(30~70%), 두 번 누르면 반반으로 돌아갑니다.</li>
        <li><b>왼쪽 메뉴</b> — 메뉴 오른쪽 가장자리를 끌면 폭이 바뀌고, 위의 ◫ 버튼으로 아이콘만 남기고 접습니다.</li>
      </ul>
      <p class="help-sub">꾸미기는 기기마다 따로 저장됩니다(할일 영역만 계정에 저장돼 모든 기기에 같이 적용). 「처음 상태로」를 누르면 되돌릴 수 있습니다.</p>
      <div class="help-clips">${clipFigure('deco-look')}${clipFigure('deco-layout')}</div>
      ${clipFigure('phone-menu')}
    </section>

    <section class="help-sec" id="help-noti" aria-labelledby="help-noti-h">
      <h2 id="help-noti-h" tabindex="-1">11. 폰·알림</h2>
      <p>홈 화면에 추가하면 <b>앱처럼</b> 열리고, 할일·루틴·타이머 알림을 폰으로 받을 수 있습니다.</p>
      <ol class="help-steps">
        <li><b>아이폰</b> — 사파리에서 공유 버튼 › 「홈 화면에 추가」를 누르고, 홈 화면의 「인생관리」 아이콘으로 앱을 엽니다. 아이폰은 홈 화면 앱에서만 알림을 받을 수 있습니다.</li>
        <li><b>안드로이드·컴퓨터</b> — 크롬이나 엣지에서 그대로 쓰면 됩니다. 홈 화면에 추가하면 앱처럼 열립니다.</li>
        <li>꾸미기 › 「폰 알림」에서 「이 기기에서 알림 받기」를 누르고, 뜨는 창에서 「허용」을 누릅니다. 「시험 알림 보내기」로 잘 오는지 확인하세요. <b>알림은 기기마다 따로</b> 켭니다.</li>
        <li>같은 곳에서 「아침 — 오늘 할일 정하기」 「밤 — 하루 성찰」 시각을 정하면 매일 그 시각에 알려 드립니다. 밤 알림은 그날 성찰을 이미 썼으면 오지 않습니다.</li>
        <li>할일 알림은 할일의 달력 아이콘(5장), 루틴 알림은 루틴 세부 설정(7장), 타이머 끝 알림은 타이머 🔊에서 켭니다. 알림은 최대 1분 늦을 수 있습니다.</li>
      </ol>
    </section>

    <section class="help-sec" id="help-faq" aria-labelledby="help-faq-h">
      <h2 id="help-faq-h" tabindex="-1">12. 자주 묻는 질문</h2>
      <details><summary>오늘 못 한 일은 어떻게 하나요?</summary><p>자책하지 말고 다시 배치합니다. 내일로 미루기(이월), 날짜 바꾸기(연기), 안 하기로 정하기(취소) 중에서 고르세요. 결국은 오늘만 잘 살면 됩니다.</p></details>
      <details><summary>루틴이 너무 많아서 다 못 해요.</summary><p>실패하기 어려울 정도로 작게 줄이세요. 「독서 30분」 대신 「책 1쪽」부터 시작하면 됩니다. 66일 꾸준히 하면 습관이 됩니다.</p></details>
      <details><summary>하기 싫은 일이 자꾸 밀려요.</summary><p>가치 있는 일일수록 저항이 큽니다. 준비를 다 하려 하지 말고 타이머 5분부터 거세요.</p></details>
      <details><summary>모든 일을 블록에 걸어야 하나요?</summary><p>아닙니다. 걸고 싶을 때만 거세요. 걸지 않은 일은 관심·목표 맨 아래 「블록에 안 걸린 것」에 모여 있습니다.</p></details>
      <details><summary>꾸민 화면이 다른 기기에서는 달라요.</summary><p>꾸미기는 기기마다 따로 저장됩니다. 폰과 PC를 각각 편하게 맞춰 쓰세요.</p></details>
      <details><summary>예전에 쓰던 연간 목표·월간 계획은 어디 있나요?</summary><p>9블록 이전에 쓰던 연간 목표·월간 계획은 지워지지 않고 「계획 › 관심·목표」 맨 아래 「예전 기록」에 그대로 남아 있습니다.</p></details>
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
