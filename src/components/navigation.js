import { toast } from '../utils/toast.js';
import { signOut } from '../utils/auth.js';
import { formatSelectedDate, getSelectedDate } from '../state/dateState.js';
import { getToday } from '../utils/date.js';

// 앱 마크 C1 — 관심 지도 9칸 중 오늘 한 칸(2026-11-30 소장님 결정, 도영 자산 logo-mark-transparent.svg). 색은 shell.css(.c1-mark)
const C1_MARK = (cls = '') => `<svg class="c1-mark ${cls}" viewBox="0 0 100 100" aria-hidden="true"><rect class='c1-off' x='11.00' y='11.00' width='23.67' height='23.67' rx='5.5'/><rect class='c1-off' x='38.17' y='11.00' width='23.67' height='23.67' rx='5.5'/><rect class='c1-off' x='65.33' y='11.00' width='23.67' height='23.67' rx='5.5'/><rect class='c1-off' x='11.00' y='38.17' width='23.67' height='23.67' rx='5.5'/><rect class='c1-on' x='38.17' y='38.17' width='23.67' height='23.67' rx='5.5'/><rect class='c1-off' x='65.33' y='38.17' width='23.67' height='23.67' rx='5.5'/><rect class='c1-off' x='11.00' y='65.33' width='23.67' height='23.67' rx='5.5'/><rect class='c1-off' x='38.17' y='65.33' width='23.67' height='23.67' rx='5.5'/><rect class='c1-off' x='65.33' y='65.33' width='23.67' height='23.67' rx='5.5'/></svg>`;

/**
 * 네비게이션 바 렌더링 (헤더 포함)
 * @param {string} currentRoute - 현재 라우트 (예: '/today', '/weekly', '/monthly', '/goals')
 * @param {object} profile - 사용자 프로필
 * @returns {Promise<string>} 네비게이션 HTML
 */
export async function renderNavigation(currentRoute, profile) {
  // Plan-Do-See 그룹 정의
  const navGroups = [
    {
      id: 'plan',
      label: '계획',
      routes: [
        { path: '/plan', label: '관심·목표', icon: 'map' },          // 관심·목표 관리: 9블록 → 올해 목표 → 월 실천계획 (2026-11-30)
        { path: '/goals', label: '루틴 관리', icon: 'sunrise' },     // 예전 「목표관리」 — 월간 데일리 루틴·루틴 세부 설정만
        { path: '/projects', label: '프로젝트', icon: 'folder-kanban' },
        { path: '/recurring', label: '반복업무', icon: 'repeat' },
        { path: '/week-plan', label: '주간계획', icon: 'calendar-clock' } // 구글 캘린더 주간·월간 보기로 주간계획을 갈음 — 「오늘」 바로 위(2026-12-01 소장님)
      ]
    },
    {
      id: 'do',
      label: '실행',
      routes: [
        { path: '/today', label: '오늘', icon: 'sun' }
      ]
    },
    {
      id: 'see',
      label: '리뷰',
      routes: [
        { path: '/weekly', label: '주간', icon: 'calendar-days' },
        { path: '/monthly', label: '월간', icon: 'calendar-range' },
        { path: '/yearly', label: '연간', icon: 'calendar-check' }
      ]
    },
    {
      id: 'help',
      label: '도움',
      routes: [
        { path: '/help', label: '사용 방법', icon: 'circle-help' }
      ]
    }
  ];

  // 관리자인 경우 관리자 그룹 추가
  const isUserAdmin = profile?.role === 'admin';
  if (isUserAdmin) {
    navGroups.push({
      id: 'admin',
      label: '관리',
      routes: [
        { path: '/admin', label: '관리자', icon: 'shield-check', external: true, url: '/admin.html' }
      ]
    });
  }

  // 현재 라우트가 속한 그룹 찾기
  const findActiveGroup = () => {
    for (const group of navGroups) {
      for (const route of group.routes) {
        if (currentRoute === route.path || 
            (route.path === '/weekly' && currentRoute === '/reports') ||
            (route.path === '/monthly' && currentRoute === '/reports')) {
          return group.id;
        }
      }
    }
    return null;
  };
  const activeGroupId = findActiveGroup();

  // 그룹별 HTML 생성
  const navGroupsHtml = navGroups.map(group => {
    const isGroupActive = group.id === activeGroupId;
    
    const routesHtml = group.routes.map(route => {
      const isActive = currentRoute === route.path || 
                       (route.path === '/weekly' && currentRoute === '/reports') ||
                       (route.path === '/monthly' && currentRoute === '/reports');
      
      // 관리자 탭: 모바일에서는 같은 탭에서 열기 (target="_blank"는 모바일에서 제대로 작동하지 않을 수 있음)
      if (route.external) {
        // 모바일에서는 같은 탭에서 열고, PC에서는 새 탭에서 열기
        // 모바일 감지를 위해 클라이언트 사이드에서 처리하도록 data 속성 사용
        return `
          <a href="${route.url}" target="_blank" rel="noopener noreferrer"
             class="nav-item-new nav-item-external ${isActive ? 'active' : ''}" 
             data-route="${route.path}"
             data-external-url="${route.url}">
            <i data-lucide="${route.icon}"></i>
            <span>${route.label}</span>
          </a>
        `;
      }
      
      return `
        <a href="#${route.path}" 
           class="nav-item-new ${isActive ? 'active' : ''}" 
           data-route="${route.path}">
          <i data-lucide="${route.icon}"></i>
          <span>${route.label}</span>
        </a>
      `;
    }).join('');

    return `
      <div class="nav-group" data-group="${group.id}">
        ${group.label ? `<span class="nav-group-label">${group.label}</span>` : ''}
        <div class="nav-group-items">
          ${routesHtml}
        </div>
      </div>
    `;
  }).join('');

  // 사용자 정보
  const userName = profile?.name || profile?.email?.split('@')[0] || '사용자';
  const avatarUrl = profile?.avatar_url || null;
  const userInitial = userName?.[0]?.toUpperCase() || '?';

  // 로그아웃 핸들러 전역 등록
  window.handleNavigationLogout = async () => {
    try {
      await signOut();
    } catch (error) {
      console.error('Logout error:', error);
      toast('로그아웃 중 오류가 발생했습니다.');
    }
  };

  // 날짜 바는 오늘 탭일 때만 표시
  const showDateBar = currentRoute === '/today';
  const timezone = profile?.timezone || 'Asia/Seoul';
  const dateDisplayText = showDateBar ? formatSelectedDate(timezone) : '';
  
  // 날짜(오늘 탭일 때만) — 인생관리 2.0: 헤더 한 줄의 왼쪽 「제목」 자리. 달력 창(date-overlay)은 그대로
  const isTodaySelected = showDateBar && getSelectedDate(timezone) === getToday(timezone);
  const dateBarHtml = showDateBar ? `
    <div class="hdr-date" role="group" aria-label="날짜">
      <button id="date-prev" class="date-nav-btn" title="이전 날짜" aria-label="이전 날짜">
        <i data-lucide="chevron-left"></i>
      </button>
      <button id="date-display" class="date-display-btn" title="날짜 고르기">
        <i data-lucide="calendar-days" class="hdr-date-icon"></i>
        <span id="date-display-text">${dateDisplayText}</span>
      </button>
      <button id="date-next" class="date-nav-btn" title="다음 날짜" aria-label="다음 날짜">
        <i data-lucide="chevron-right"></i>
      </button>
      <button id="date-today" class="date-today-btn hdr-today" style="display:${isTodaySelected ? 'none' : 'inline-flex'}">오늘</button>
    </div>
    <nav id="hdr-jump" class="hdr-jump" aria-label="오늘 화면 카드로 바로 가기"></nav>` : '';
  const dateOverlayHtml = showDateBar ? `
      <div id="date-overlay" class="date-overlay hidden">
        <div id="date-modal" class="date-modal">
          <div class="date-modal-header">
            <span>날짜 선택</span>
            <button id="date-close" class="date-close-btn">
              <i data-lucide="x"></i>
            </button>
          </div>
          <div class="date-modal-body">
            <input type="text" id="date-calendar-input" readonly />
          </div>
          <div class="date-modal-footer">
            <button id="date-today-modal" class="btn btn-secondary">
              <i data-lucide="sun"></i>
              오늘
            </button>
            <button id="date-close-footer" class="btn btn-primary">닫기</button>
          </div>
        </div>
      </div>` : '';

  // 인생관리 2.0 메뉴: PC 왼쪽 사이드바(기본)·위 가로 메뉴, 폰 아래 탭(기본)·위 — 무엇을 보일지는 shell.css가 data-menu/data-mmenu로 고른다
  const sideHtml = `
    <aside class="app-side" aria-label="메뉴">
      <div class="side-top">
        <a href="#/today" class="side-brand" title="인생관리시스템">${C1_MARK()}<span>인생관리시스템</span></a>
        <button type="button" class="side-toggle" data-side-toggle aria-label="메뉴 접기" title="메뉴 접기"><i data-lucide="panel-left"></i></button>
      </div>
      <div class="side-resize" data-side-resize role="separator" aria-orientation="vertical" aria-label="메뉴 폭 조절(← → 키, 두 번 누르면 기본 폭)" tabindex="0" aria-valuemin="160" aria-valuemax="320"></div>
      ${navGroups.map((group) => `
        <div class="side-group" data-group="${group.id}">
          <div class="side-label">${group.label}</div>
          ${group.routes.map((route) => {
            const on = currentRoute === route.path || ((route.path === '/weekly' || route.path === '/monthly') && currentRoute === '/reports');
            return route.external
              ? `<a href="${route.url}" target="_blank" rel="noopener noreferrer" class="side-item nav-item-external" data-route="${route.path}" data-external-url="${route.url}" title="${route.label}"><i data-lucide="${route.icon}"></i><span>${route.label}</span></a>`
              : `<a href="#${route.path}" class="side-item${on ? ' is-on' : ''}" data-route="${route.path}"${on ? ' aria-current="page"' : ''} title="${route.label}"><i data-lucide="${route.icon}"></i><span>${route.label}</span></a>`;
          }).join('')}
        </div>`).join('')}
    </aside>`;

  // 폰 아래 탭 4개: 계획·리뷰는 하위 메뉴 시트를 연다
  const TABS = [
    { id: 'plan', label: '계획', icon: 'map', sheet: true },
    { id: 'do', label: '오늘', icon: 'sun', href: '#/today' },
    { id: 'see', label: '리뷰', icon: 'calendar-days', sheet: true },
    { id: 'help', label: '사용법', icon: 'circle-help', href: '#/help' },
  ];
  // 관리자만 다섯째 칸 「관리」 — PC 옆 메뉴에만 있어 폰에서 관리자 페이지로 갈 길이 없었다(2026-12-23 소장님 「스마트폰에서 '관리' 메뉴가 안 보인다」).
  // 폰은 같은 탭에서 연다(새 탭은 홈 화면 앱에서 막힐 수 있음). 관리자 페이지에 「← 메인으로 돌아가기」가 있다
  if (isUserAdmin) TABS.push({ id: 'admin', label: '관리', icon: 'shield-check', href: '/admin.html' });
  const tabHtml = TABS.map((t) => {
    const on = activeGroupId === t.id;
    return t.sheet
      ? `<button type="button" class="tab-item${on ? ' is-on' : ''}" data-tab-sheet="${t.id}" aria-expanded="false" aria-controls="app-sheet-${t.id}"><i data-lucide="${t.icon}"></i><span>${t.label}</span></button>`
      : `<a href="${t.href}" class="tab-item${on ? ' is-on' : ''}"${on ? ' aria-current="page"' : ''}><i data-lucide="${t.icon}"></i><span>${t.label}</span></a>`;
  }).join('');
  const sheetsHtml = navGroups.filter((g) => g.id === 'plan' || g.id === 'see').map((g) => `
    <div class="app-sheet" id="app-sheet-${g.id}" hidden>
      <div class="app-sheet-title">${g.label}</div>
      ${g.routes.map((r) => `<a href="#${r.path}" class="sheet-item${currentRoute === r.path ? ' is-on' : ''}"><i data-lucide="${r.icon}"></i><span>${r.label}</span></a>`).join('')}
    </div>`).join('');
  const tabbarHtml = `<nav class="app-tabbar" aria-label="메뉴">${sheetsHtml}<div class="app-tabbar-row">${tabHtml}</div></nav>`;

  return sideHtml + tabbarHtml + `
    <div class="app-header-container${showDateBar ? ' has-date' : ''}">
      <!-- 인생관리 2.0 헤더 한 줄: [브랜드(위 메뉴일 때)] [날짜 ‹ › 오늘] [카드 바로가기] … [꾸미기] [내 사진 ▾ → 로그아웃] -->
      <div class="app-header-top">
        <div class="brand">
          ${C1_MARK('brand-mark')}
          <span class="brand-text">인생관리시스템</span>
        </div>
        ${dateBarHtml}
        <div class="user-box">
          <button type="button" class="look-btn" data-look-open aria-expanded="false" aria-controls="look-panel" title="화면 꾸미기">
            <i data-lucide="palette"></i><span class="look-btn-text">꾸미기</span>
          </button>
          <div class="user-menu">
            <button type="button" class="user-chip" data-user-menu aria-haspopup="menu" aria-expanded="false" aria-controls="user-pop" title="${userName}">
              ${avatarUrl
                ? `<img src="${avatarUrl}" class="user-avatar" alt="" />`
                : `<span class="user-avatar-placeholder" aria-hidden="true">${userInitial}</span>`}
              <span class="user-name">${userName}</span>
              <i data-lucide="chevron-down" class="user-caret"></i>
            </button>
            <div class="user-pop" id="user-pop" role="menu" hidden>
              <div class="user-pop-who"><b>${userName}</b>${profile?.email ? `<small>${profile.email}</small>` : ''}</div>
              <button id="logout-btn" type="button" class="user-pop-item" role="menuitem" onclick="window.handleNavigationLogout && window.handleNavigationLogout()">
                <i data-lucide="log-out"></i><span>로그아웃</span>
              </button>
            </div>
          </div>
        </div>
      </div>
      <!-- 위 가로 메뉴(꾸미기 › 메뉴 위치 「위」일 때) -->
      <nav class="top-navigation-grouped">
        ${navGroupsHtml}
      </nav>
      ${dateOverlayHtml}
    </div>
  `;
}

/** 헤더와 본문을 한 칸(.app-col)으로 묶는다 — 사이드바 격자 안에서도 헤더가 스크롤 내내 위에 붙어 있게(PC 고정 헤더).
 *  격자 칸(grid area) 안에서만 sticky가 살기 때문에, 헤더만 있는 칸이면 첫 화면 높이에서 풀려 버린다 */
export function wrapAppColumn(app) {
  const header = app?.querySelector(':scope > .app-header-container');
  const mainEl = app?.querySelector(':scope > #app-main');
  if (!header || !mainEl) return;
  const col = document.createElement('div');
  col.className = 'app-col';
  header.before(col);
  col.append(header, mainEl);
}
