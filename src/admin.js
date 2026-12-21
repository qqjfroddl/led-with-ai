import { toast } from './utils/toast.js';
import { confirmDialog } from './utils/confirm.js';
import './vendor.js'; // 외부 라이브러리 전역(window.luxon 등)을 가장 먼저 세운다
import { supabase, getSupabase } from './config/supabase.js';
import { getCurrentProfile, isAdmin, signOut } from './utils/auth.js';
import { getTodosStats, getRoutinesStats, getReflectionsStats } from './utils/weeklyStats.js';
import { getWeekStart, getWeekEnd, getToday } from './utils/date.js';
import { signupStatusOf } from './utils/accessRequest.js';
import { mountAiCapSwitch } from './features/aiCapSwitch/aiCapSwitch.js';

let currentProfile = null;
let pendingUsers = [];
let approvedUsers = [];
let challengeParticipants = []; // 챌린지 참가자 목록
let expiredUsers = []; // 기한 만료된 사용자 목록
let allUsers = []; // 전체 사용자 목록 저장
let selectedPendingIds = new Set();
let selectedApprovedIds = new Set();
let selectedChallengeIds = new Set(); // 챌린지 참가자 선택 관리
let selectedExpiredIds = new Set(); // 기한 만료 사용자 선택 관리
let userStatsCache = new Map(); // 사용자별 통계 캐시 (userId -> stats)
let selectedWeekOffset = 0; // 선택된 주차 오프셋 (0: 이번 주, -1: 지난 주, 1: 다음 주)
let activeTab = 'requests'; // 현재 활성화된 탭 (기본값: 맨 왼쪽 '사용 신청' — 흐름의 시작)
let accessRequests = []; // 사용 신청서(/apply) 목록
let accessRequestsError = null; // 신청 목록을 못 읽었을 때 화면에 보일 문구
let selectedRequestIds = new Set(); // 일괄 삭제용 선택

const APPLY_URL = 'https://led-with-ai.vercel.app/apply';

// 초기화
async function init() {
  const app = document.getElementById('admin-app');
  if (!app) return;

  try {
    // Supabase 클라이언트 초기화 보장
    const supabaseClient = await getSupabase();
    if (!supabaseClient) {
      app.innerHTML = `
        <div class="error m-2rem">
          <h2>Supabase 초기화 오류</h2>
          <p>Supabase 클라이언트를 초기화할 수 없습니다.</p>
          <button onclick="location.reload()" class="btn btn-primary mt-1rem">
            새로고침
          </button>
        </div>
      `;
      return;
    }

    // Supabase 환경 변수 확인 (CDN 또는 Vite 방식)
    const config = window.SUPABASE_CONFIG || {};
    const hasConfig = (config.url && config.anonKey) || 
                     (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL && import.meta.env?.VITE_SUPABASE_ANON_KEY);
    
    if (!hasConfig) {
      app.innerHTML = `
        <div class="error m-2rem">
          <h2>환경 변수 오류</h2>
          <p>config.js 파일에 Supabase URL과 Anon Key를 설정해주세요.</p>
          <pre class="bg-bg2 p-1rem mt-1rem br-0_5rem">
window.SUPABASE_CONFIG = {
  url: 'your_supabase_url',
  anonKey: 'your_supabase_anon_key'
};</pre>
        </div>
      `;
      return;
    }

    // 초기화된 클라이언트 사용
    const { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();
    
    if (sessionError) {
      console.error('Session error:', sessionError);
      app.innerHTML = `
        <div class="error m-2rem">
          <h2>세션 오류</h2>
          <p>${sessionError.message}</p>
          <button onclick="window.location.href='/index.html'" class="btn btn-primary mt-1rem">
            메인으로 돌아가기
          </button>
        </div>
      `;
      return;
    }

    if (!session) {
      app.innerHTML = `
        <div class="ta-center p-3rem">
          <h2>로그인이 필요합니다</h2>
          <p>관리자 페이지에 접근하려면 로그인해주세요.</p>
          <button onclick="window.location.href='/index.html'" class="btn btn-primary mt-1rem">
            로그인하러 가기
          </button>
        </div>
      `;
      return;
    }

    currentProfile = await getCurrentProfile();
    
    if (!currentProfile) {
      app.innerHTML = `
        <div class="error m-2rem">
          <h2>프로필을 찾을 수 없습니다</h2>
          <p>사용자 프로필을 불러올 수 없습니다.</p>
        </div>
      `;
      return;
    }
    
    // 관리자 권한 확인
    const adminCheck = await isAdmin();
    console.log('[Admin] Admin check result:', adminCheck);
    console.log('[Admin] Current profile:', currentProfile);
    
    if (!adminCheck) {
      app.innerHTML = `
        <div class="ta-center p-3rem">
          <h2>관리자 권한이 필요합니다</h2>
          <p>이 페이지는 관리자만 접근할 수 있습니다.</p>
          <p class="c-var--text-secondary mt-0_5rem">
            현재 상태: ${currentProfile.status} / 역할: ${currentProfile.role}
          </p>
          <button onclick="window.location.href='/index.html'" class="btn btn-primary mt-1rem">
            메인으로 돌아가기
          </button>
        </div>
      `;
      return;
    }

    console.log('[Admin] Loading users as admin...');
    await loadUsers();
    render();
  } catch (error) {
    console.error('Init error:', error);
    app.innerHTML = `
      <div class="error m-2rem">
        <h2>오류가 발생했습니다</h2>
        <p>${error.message}</p>
        <details class="mt-1rem">
          <summary>상세 정보</summary>
          <pre class="bg-bg2 p-1rem mt-0_5rem br-0_5rem ovx-auto">${error.stack}</pre>
        </details>
        <button onclick="location.reload()" class="btn btn-primary mt-1rem">
          새로고침
        </button>
      </div>
    `;
  }
}

// 사용자 목록 로드
async function loadUsers() {
  console.log('[Admin] Loading users...');
  console.log('[Admin] Current user ID:', (await supabase.auth.getUser()).data?.user?.id);
  const adminCheck = await isAdmin();
  console.log('[Admin] Is admin check:', adminCheck);
  if (!adminCheck) {
    throw new Error('관리자 권한이 없습니다. 다시 로그인 후 시도하세요.');
  }
  
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[Admin] Error loading users:', error);
    console.error('[Admin] Error details:', JSON.stringify(error, null, 2));
    console.error('[Admin] Error code:', error.code);
    console.error('[Admin] Error hint:', error.hint);
    throw new Error(`사용자 목록을 불러올 수 없습니다: ${error.message}`);
  }

  console.log('[Admin] Loaded users count:', data?.length || 0);
  console.log('[Admin] All users:', data);
  
  // 특정 이메일 검색 (디버깅용)
  if (data && data.length > 0) {
    const mattUser = data.find(u => u.email === 'matt@deeptactlearning.com');
    if (mattUser) {
      console.log('[Admin] Found matt@deeptactlearning.com:', mattUser);
    } else {
      console.warn('[Admin] matt@deeptactlearning.com NOT FOUND in loaded users');
      console.log('[Admin] All emails:', data.map(u => u.email));
    }
  }

  if (!data) {
    console.warn('[Admin] No data returned');
    allUsers = [];
    pendingUsers = [];
    approvedUsers = [];
    return;
  }

  // 전체 사용자 저장
  allUsers = data;

  // 모든 상태의 사용자 로그
  const statusCounts = {};
  data.forEach(u => {
    statusCounts[u.status] = (statusCounts[u.status] || 0) + 1;
  });
  console.log('[Admin] Users by status:', statusCounts);
  console.log('[Admin] Detailed status breakdown:', JSON.stringify(statusCounts, null, 2));
  
  // 각 상태별 사용자 이메일 로그
  const usersByStatus = {
    pending: data.filter(u => u.status === 'pending'),
    approved: data.filter(u => u.status === 'approved'),
    rejected: data.filter(u => u.status === 'rejected'),
    blocked: data.filter(u => u.status === 'blocked')
  };
  
  console.log('[Admin] Pending user emails:', usersByStatus.pending.map(u => u.email));
  console.log('[Admin] Rejected user emails:', usersByStatus.rejected.map(u => u.email));
  
  pendingUsers = usersByStatus.pending;
  approvedUsers = usersByStatus.approved;
  challengeParticipants = data.filter(u => u.status === 'approved' && u.is_challenge_participant === true);
  
  // 기한 만료 사용자 필터링
  const currentDate = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
  expiredUsers = data.filter(u => 
    u.status === 'approved' && 
    u.expires_at && 
    u.expires_at < currentDate
  );
  
  console.log('[Admin] Pending users:', pendingUsers.length);
  console.log('[Admin] Approved users:', approvedUsers.length);
  console.log('[Admin] Rejected users:', usersByStatus.rejected.length);
  console.log('[Admin] Blocked users:', usersByStatus.blocked.length);
  console.log('[Admin] Expired users:', expiredUsers.length);
  
  // 선택 목록에서 존재하지 않는 ID 제거
  selectedPendingIds = new Set(pendingUsers.filter(u => selectedPendingIds.has(u.id)).map(u => u.id));
  selectedApprovedIds = new Set(approvedUsers.filter(u => selectedApprovedIds.has(u.id)).map(u => u.id));
  selectedChallengeIds = new Set(challengeParticipants.filter(u => selectedChallengeIds.has(u.id)).map(u => u.id));
  selectedExpiredIds = new Set(expiredUsers.filter(u => selectedExpiredIds.has(u.id)).map(u => u.id));

  await loadAccessRequests();
}

// 사용 신청 목록 로드 — 실패해도 사용자 승인 화면은 그대로 쓸 수 있게, 오류는 신청 탭 안에만 보인다
async function loadAccessRequests() {
  const { data, error } = await supabase
    .from('access_requests')
    .select('id, name, google_email, motivation, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[Admin] Error loading access requests:', error);
    accessRequests = [];
    accessRequestsError = error.code === 'PGRST205'
      ? '신청서 테이블이 아직 없습니다. supabase/create_access_requests.sql을 먼저 실행해야 합니다.'
      : `신청 목록을 불러오지 못했습니다: ${error.message}`;
    return;
  }
  accessRequests = data || [];
  accessRequestsError = null;
  // 새로고침 사이에 지워진 신청은 선택에서도 뺀다
  const ids = new Set(accessRequests.map((r) => r.id));
  selectedRequestIds = new Set([...selectedRequestIds].filter((id) => ids.has(id)));
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatRequestedAt(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
  }).format(date);
}

function renderAccessRequests() {
  if (accessRequestsError) {
    return `
      <div class="card request-error">
        <p class="c-danger m-0">${escapeHtml(accessRequestsError)}</p>
      </div>
    `;
  }
  if (accessRequests.length === 0) {
    return `
      <div class="card ta-center p-3rem">
        <p class="c-var--text-secondary fz-1_1rem">아직 들어온 신청이 없습니다.</p>
        <p class="c-var--text-secondary fz-0_9rem mt-0_5rem">위의 신청 링크를 교육 자료·단톡방에 공유해 보세요.</p>
      </div>
    `;
  }

  return `
    <div class="card p-0 ovx-auto">
      <table class="admin-table request-table">
        <thead>
          <tr>
            <th class="w-40px ta-center">
              <input type="checkbox" aria-label="전체 선택" onchange="toggleAllRequests(this.checked)"
                ${accessRequests.every((r) => selectedRequestIds.has(r.id)) ? 'checked' : ''}>
            </th>
            <th>신청일</th>
            <th>이름</th>
            <th>구글 이메일</th>
            <th>신청 동기·배경</th>
            <th>가입 상태</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${accessRequests.map((r) => {
            const signup = signupStatusOf(r.google_email, allUsers);
            return `
              <tr class="${selectedRequestIds.has(r.id) ? 'is-selected' : ''}">
                <td class="ta-center">
                  <input type="checkbox" class="request-select" aria-label="${escapeHtml(r.name)} 선택"
                    onchange="toggleRequestSelect('${r.id}', this.checked)" ${selectedRequestIds.has(r.id) ? 'checked' : ''}>
                </td>
                <td class="request-nowrap">${formatRequestedAt(r.created_at)}</td>
                <td class="request-nowrap"><strong>${escapeHtml(r.name)}</strong></td>
                <td>${escapeHtml(r.google_email)}</td>
                <td class="request-motivation">${escapeHtml(r.motivation)}</td>
                <td class="request-nowrap"><span class="status-badge request-signup-${signup.key}">${escapeHtml(signup.label)}</span></td>
                <td class="request-nowrap">
                  <button class="btn btn-secondary btn-sm" onclick="deleteAccessRequest('${r.id}')">삭제</button>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

window.copyApplyLink = async function() {
  try {
    await navigator.clipboard.writeText(APPLY_URL);
    toast('신청 링크를 복사했습니다.', 'success');
  } catch {
    toast(`복사하지 못했습니다. 직접 복사해 주세요: ${APPLY_URL}`);
  }
};

window.deleteAccessRequest = async function(id) {
  const request = accessRequests.find((r) => r.id === id);
  if (!request) return;
  const ok = await confirmDialog(
    `${request.name}(${request.google_email}) 님의 신청서를 삭제할까요? 신청서만 지워지고, 가입한 계정에는 영향이 없습니다.`,
    { confirmText: '삭제', danger: true }
  );
  if (!ok) return;

  const { error } = await supabase.from('access_requests').delete().eq('id', id);
  if (error) {
    console.error('[Admin] Error deleting access request:', error);
    toast(`삭제하지 못했습니다: ${error.message}`);
    return;
  }
  accessRequests = accessRequests.filter((r) => r.id !== id);
  selectedRequestIds.delete(id);
  render();
  toast('신청서를 삭제했습니다.', 'success');
};

// 일괄 선택 — 다시 그리지 않고 행 표시와 버튼만 바꾼다.
// (render()를 부르면 기존 MutationObserver가 다른 탭 이벤트를 또 붙인다)
function syncRequestSelectionUI() {
  const button = document.getElementById('bulk-delete-requests');
  if (button) {
    button.disabled = selectedRequestIds.size === 0;
    button.textContent = selectedRequestIds.size > 0 ? `선택 삭제 (${selectedRequestIds.size})` : '선택 삭제';
  }
  document.querySelectorAll('.request-select').forEach((cb) => {
    cb.closest('tr')?.classList.toggle('is-selected', cb.checked);
  });
  const all = document.querySelector('.request-table thead input[type="checkbox"]');
  if (all) {
    all.checked = accessRequests.length > 0 && accessRequests.every((r) => selectedRequestIds.has(r.id));
    all.indeterminate = selectedRequestIds.size > 0 && !all.checked;
  }
}

window.toggleRequestSelect = function(id, checked) {
  if (checked) selectedRequestIds.add(id);
  else selectedRequestIds.delete(id);
  syncRequestSelectionUI();
};

window.toggleAllRequests = function(checked) {
  selectedRequestIds = checked ? new Set(accessRequests.map((r) => r.id)) : new Set();
  document.querySelectorAll('.request-select').forEach((cb) => { cb.checked = checked; });
  syncRequestSelectionUI();
};

window.deleteSelectedRequests = async function() {
  const targets = accessRequests.filter((r) => selectedRequestIds.has(r.id));
  if (targets.length === 0) return;

  const preview = targets.slice(0, 5).map((r) => `· ${r.name} (${r.google_email})`).join('\n');
  const more = targets.length > 5 ? `\n· 외 ${targets.length - 5}건` : '';
  const ok = await confirmDialog(
    `신청서 ${targets.length}건을 삭제할까요?\n\n${preview}${more}\n\n신청서만 지워지고, 가입한 계정에는 영향이 없습니다.`,
    { confirmText: `${targets.length}건 삭제`, danger: true }
  );
  if (!ok) return;

  const button = document.getElementById('bulk-delete-requests');
  if (button) { button.disabled = true; button.textContent = '삭제 중…'; }

  // 실제로 지워진 행을 돌려받아, 요청한 건수와 다르면 숨기지 않고 알린다
  const { data, error } = await supabase
    .from('access_requests')
    .delete()
    .in('id', targets.map((r) => r.id))
    .select('id');

  if (error) {
    console.error('[Admin] Error bulk deleting access requests:', error);
    toast(`삭제하지 못했습니다: ${error.message}`);
    syncRequestSelectionUI();
    return;
  }

  const deleted = new Set((data || []).map((r) => r.id));
  accessRequests = accessRequests.filter((r) => !deleted.has(r.id));
  selectedRequestIds = new Set([...selectedRequestIds].filter((id) => !deleted.has(id)));
  render();
  if (deleted.size === targets.length) {
    toast(`신청서 ${deleted.size}건을 삭제했습니다.`, 'success');
  } else {
    toast(`${targets.length}건 중 ${deleted.size}건만 삭제됐습니다. 새로고침 후 다시 확인해 주세요.`);
  }
};

// 렌더링
function render() {
  const app = document.getElementById('admin-app');
  if (!app) return;

  // 전체 사용자 수는 대기 중 + 승인된 사용자만 계산 (취소된 사용자는 삭제되므로 제외)
  const totalUsers = pendingUsers.length + approvedUsers.length;
  const lastUpdate = new Date().toLocaleTimeString('ko-KR');

  app.innerHTML = `
    <div class="admin-container">
      <div class="admin-header">
        <div>
          <h1>관리자 - 인생관리시스템</h1>
          <p>인생관리시스템 사용자 승인 관리</p>
        </div>
        <button onclick="window.location.href='/index.html'" class="btn btn-secondary">
          ← 메인으로 돌아가기
        </button>
      </div>

      <!-- AI 하루 10번 제한 스위치 (교육 중 끄기) -->
      <div id="ai-cap-switch" class="mb-2rem"></div>

      <!-- 통계 카드 -->
      <div class="d-grid gtc-repeatauto-fit_minmax200px_1fr gap-1rem mb-2rem">
        <div class="card">
          <div class="d-flex ai-center gap-0_5rem mb-0_5rem">
            <i class="w-20px h-20px" data-lucide="hourglass"></i>
            <strong>대기 중</strong>
          </div>
          <div class="fz-2rem fwt-bold c-var--warning-color">
            ${pendingUsers.length}
          </div>
        </div>
        <div class="card">
          <div class="d-flex ai-center gap-0_5rem mb-0_5rem">
            <i class="w-20px h-20px" data-lucide="check-circle-2"></i>
            <strong>승인된 사용자</strong>
          </div>
          <div class="fz-2rem fwt-bold c-var--success-color">
            ${approvedUsers.length}
          </div>
        </div>
        <div class="card">
          <div class="d-flex ai-center gap-0_5rem mb-0_5rem">
            <i class="w-20px h-20px" data-lucide="users"></i>
            <strong>전체 사용자</strong>
          </div>
          <div class="fz-2rem fwt-bold">
            ${totalUsers}
          </div>
        </div>
        ${allUsers.filter(u => u.status === 'rejected').length > 0 ? `
        <div class="card bd-2px-solid-var--warning-color">
          <div class="d-flex ai-center gap-0_5rem mb-0_5rem">
            <i class="w-20px h-20px c-var--warning-color" data-lucide="alert-circle"></i>
            <strong class="c-var--warning-color">재신청 대기</strong>
          </div>
          <div class="fz-2rem fwt-bold c-var--warning-color">
            ${allUsers.filter(u => u.status === 'rejected').length}
          </div>
          <div class="fz-0_8rem c-var--text-secondary mt-0_5rem">
            취소 후 재신청한 사용자
          </div>
        </div>
        ` : ''}
        <div class="card bd-2px-solid-danger">
          <div class="d-flex ai-center gap-0_5rem mb-0_5rem">
            <i class="w-20px h-20px c-danger" data-lucide="clock"></i>
            <strong class="c-danger">기한 만료</strong>
          </div>
          <div class="fz-2rem fwt-bold c-danger">
            ${expiredUsers.length}
          </div>
          <div class="fz-0_8rem c-var--text-secondary mt-0_5rem">
            사용 기한이 만료된 사용자
          </div>
        </div>
      </div>

      <!-- 탭 -->
      <div class="tabs" id="admin-tabs">
        <!-- 흐름 순서: 사용 신청 → (구글 로그인) 승인 대기 → 승인된 사용자 -->
        <button class="tab ${activeTab === 'requests' ? 'active' : ''}" onclick="showTab('requests')">
          사용 신청 (${accessRequests.length})
        </button>
        <button class="tab ${activeTab === 'pending' ? 'active' : ''}" onclick="showTab('pending')">
          승인 대기 (${pendingUsers.length})
        </button>
        <button class="tab ${activeTab === 'approved' ? 'active' : ''}" onclick="showTab('approved')">
          승인된 사용자 (${approvedUsers.length})
        </button>
        <button class="tab ${activeTab === 'challenge' ? 'active' : ''}" onclick="showTab('challenge')">
          챌린지 참가자 (${challengeParticipants.length})
        </button>
        <button class="tab ${activeTab === 'expired' ? 'active' : ''} c-danger" onclick="showTab('expired')">
          기한 만료 (${expiredUsers.length})
        </button>
      </div>

      <!-- 승인 대기 목록 -->
      <div id="pending-section" class="tab-content" style="display: ${activeTab === 'pending' ? 'block' : 'none'};">
        <div class="d-flex jc-space-between ai-center mb-1rem">
          <h2><i class="w-20px h-20px mr-6px" data-lucide="bell"></i>승인 대기 중인 사용자</h2>
          <div class="d-flex ai-center gap-1rem">
            <span class="c-var--text-secondary fz-0_9rem">
              마지막 업데이트: ${lastUpdate}
            </span>
            <button onclick="refreshUsers()" class="btn btn-primary btn-sm">새로고침</button>
            <button id="bulk-approve" class="btn btn-primary btn-sm" disabled>선택 승인</button>
            <button id="bulk-reject" class="btn btn-danger btn-sm" disabled>선택 취소</button>
          </div>
        </div>
        ${renderUserTable(pendingUsers, 'pending')}
      </div>

      <!-- 승인된 사용자 목록 -->
      <div id="approved-section" class="tab-content" style="display: ${activeTab === 'approved' ? 'block' : 'none'};">
        <div class="d-flex jc-space-between ai-center mb-1rem fwrap-wrap gap-1rem">
          <h2>✅ 승인된 사용자</h2>
          <div class="d-flex ai-center gap-1rem fwrap-wrap">
            <!-- 주간 선택 -->
            <div class="d-flex ai-center gap-0_5rem bg-bg2 p-0_5rem br-8px">
              <button onclick="changeWeek(-1)" class="btn btn-sm p-0_25rem-0_5rem">
                <i class="w-16px h-16px" data-lucide="chevron-left"></i>
              </button>
              <span class="fz-0_875rem fwt-600 minw-120px ta-center" id="week-label">이번 주</span>
              <button onclick="changeWeek(1)" class="btn btn-sm p-0_25rem-0_5rem">
                <i class="w-16px h-16px" data-lucide="chevron-right"></i>
              </button>
              <button onclick="resetWeek()" class="btn btn-sm p-0_25rem-0_75rem ${selectedWeekOffset === 0 ? 'd-none' : ''}" id="reset-week-btn">
                <i class="w-16px h-16px" data-lucide="calendar"></i> 이번 주
              </button>
            </div>
            <button onclick="refreshUsers()" class="btn btn-primary btn-sm">새로고침</button>
            <button id="bulk-expiry" class="btn btn-primary btn-sm" disabled>일괄 기한 설정</button>
            <button id="bulk-add-challenge" class="btn btn-primary btn-sm" disabled>챌린지 참가자 추가</button>
          </div>
        </div>
        ${renderUserTable(approvedUsers, 'approved')}
      </div>

      <!-- 챌린지 참가자 목록 -->
      <div id="challenge-section" class="tab-content" style="display: ${activeTab === 'challenge' ? 'block' : 'none'};">
        <div class="d-flex jc-space-between ai-center mb-1rem fwrap-wrap gap-1rem">
          <h2>🏆 챌린지 참가자</h2>
          <div class="d-flex ai-center gap-1rem fwrap-wrap">
            <!-- 주간 선택 -->
            <div class="d-flex ai-center gap-0_5rem bg-bg2 p-0_5rem br-8px">
              <button onclick="changeWeek(-1)" class="btn btn-sm p-0_25rem-0_5rem">
                <i class="w-16px h-16px" data-lucide="chevron-left"></i>
              </button>
              <span class="fz-0_875rem fwt-600 minw-120px ta-center" id="week-label-challenge">이번 주</span>
              <button onclick="changeWeek(1)" class="btn btn-sm p-0_25rem-0_5rem">
                <i class="w-16px h-16px" data-lucide="chevron-right"></i>
              </button>
              <button onclick="resetWeek()" class="btn btn-sm p-0_25rem-0_75rem ${selectedWeekOffset === 0 ? 'd-none' : ''}" id="reset-week-btn-challenge">
                <i class="w-16px h-16px" data-lucide="calendar"></i> 이번 주
              </button>
            </div>
            <button onclick="refreshUsers()" class="btn btn-primary btn-sm">새로고침</button>
            <button id="bulk-remove-challenge" class="btn btn-primary btn-sm" disabled>일괄 제외</button>
          </div>
        </div>
        ${renderUserTable(challengeParticipants, 'challenge')}
      </div>

      <!-- 기한 만료 사용자 목록 -->
      <div id="expired-section" class="tab-content" style="display: ${activeTab === 'expired' ? 'block' : 'none'};">
        <div class="d-flex jc-space-between ai-center mb-1rem">
          <h2>⏰ 기한 만료된 사용자</h2>
          <div class="d-flex ai-center gap-1rem">
            <button onclick="refreshUsers()" class="btn btn-primary btn-sm">새로고침</button>
            <button id="bulk-extend-expired" class="btn btn-primary btn-sm" disabled>일괄 기한 연장</button>
          </div>
        </div>
        <div class="bg-danger-soft bd-1px-solid-danger br-0_5rem p-1rem mb-1rem">
          <p class="c-danger m-0 fz-0_9rem">
            <strong>안내:</strong> 사용 기한이 만료된 사용자입니다. 기한을 연장할 수 있습니다.
          </p>
        </div>
        ${renderUserTable(expiredUsers, 'expired')}
      </div>

      <!-- 사용 신청서(/apply) 목록 -->
      <div id="requests-section" class="tab-content" style="display: ${activeTab === 'requests' ? 'block' : 'none'};">
        <div class="d-flex jc-space-between ai-center mb-1rem fwrap-wrap gap-1rem">
          <h2><i class="w-20px h-20px mr-6px" data-lucide="clipboard-list"></i>사용 신청</h2>
          <div class="d-flex ai-center gap-0_5rem fwrap-wrap">
            <button id="bulk-delete-requests" onclick="deleteSelectedRequests()" class="btn btn-danger btn-sm" ${selectedRequestIds.size === 0 ? 'disabled' : ''}>
              ${selectedRequestIds.size > 0 ? `선택 삭제 (${selectedRequestIds.size})` : '선택 삭제'}
            </button>
            <button onclick="copyApplyLink()" class="btn btn-secondary btn-sm">신청 링크 복사</button>
            <a href="/apply" target="_blank" rel="noopener" class="btn btn-secondary btn-sm request-open">신청서 열기</a>
            <button onclick="refreshUsers()" class="btn btn-primary btn-sm">새로고침</button>
          </div>
        </div>
        <div class="request-guide">
          신청서를 낸 분이 그 구글 이메일로 앱에 로그인하면 <strong>승인 대기</strong> 탭에 나타납니다.
          '가입 상태'가 <strong>가입 전</strong>이면 아직 로그인하지 않은 분입니다.
        </div>
        ${renderAccessRequests()}
      </div>

      <!-- 재신청 대기 목록 (rejected 상태) -->
      ${allUsers.filter(u => u.status === 'rejected').length > 0 ? `
      <div id="reapplied-section" class="tab-content d-block mt-2rem">
        <div class="d-flex jc-space-between ai-center mb-1rem">
          <h2><i class="w-20px h-20px mr-6px" data-lucide="refresh-cw"></i>재신청 대기 (${allUsers.filter(u => u.status === 'rejected').length})</h2>
          <button onclick="refreshUsers()" class="btn btn-primary btn-sm">새로고침</button>
        </div>
        <div class="bg-warn-soft bd-1px-solid-warn br-0_5rem p-1rem mb-1rem">
          <p class="c-warn m-0 fz-0_9rem">
            <strong>안내:</strong> 취소된 사용자가 다시 신청한 경우입니다. 승인하거나 다시 취소할 수 있습니다.
          </p>
        </div>
        ${renderUserTable(allUsers.filter(u => u.status === 'rejected'), 'reapplied')}
      </div>
      ` : ''}
    </div>
  `;

  // Lucide 아이콘 렌더링
  if (window.lucide) {
    window.lucide.createIcons();
  }
  
  mountAiCapSwitch(); // 전체를 다시 그리므로 매번 다시 붙인다(값은 기억)

  // 주간 라벨 업데이트
  updateWeekLabel();
  
  // 현재 활성 탭 복원 (탭 복원 시 통계도 자동으로 로드됨)
  // requestAnimationFrame을 사용하여 DOM이 완전히 렌더링된 후 실행
  requestAnimationFrame(() => {
    showTab(activeTab);
  });
}

// 주간 라벨 업데이트
function updateWeekLabel() {
  const { DateTime } = window.luxon;
  const timezone = currentProfile?.timezone || 'Asia/Seoul';
  const today = getToday(timezone);
  let weekStart = getWeekStart(today, timezone);
  
  // 주차 오프셋 적용
  if (selectedWeekOffset !== 0) {
    const dt = DateTime.fromISO(weekStart, { zone: timezone });
    weekStart = dt.plus({ weeks: selectedWeekOffset }).toISODate();
  }
  
  const weekEnd = getWeekEnd(weekStart, timezone);
  
  // 날짜 포맷팅
  const startDt = DateTime.fromISO(weekStart, { zone: timezone });
  const endDt = DateTime.fromISO(weekEnd, { zone: timezone });
  
  let labelText;
  if (selectedWeekOffset === 0) {
    labelText = '이번 주';
  } else if (selectedWeekOffset === -1) {
    labelText = '지난 주';
  } else if (selectedWeekOffset === 1) {
    labelText = '다음 주';
  } else {
    labelText = `${selectedWeekOffset > 0 ? '+' : ''}${selectedWeekOffset}주`;
  }
  
  const dateRange = `(${startDt.toFormat('M/d')} ~ ${endDt.toFormat('M/d')})`;
  
  // 라벨 업데이트
  const weekLabel = document.getElementById('week-label');
  const weekLabelChallenge = document.getElementById('week-label-challenge');
  if (weekLabel) weekLabel.textContent = `${labelText} ${dateRange}`;
  if (weekLabelChallenge) weekLabelChallenge.textContent = `${labelText} ${dateRange}`;
  
  // "이번 주" 버튼 표시/숨김
  const resetBtn = document.getElementById('reset-week-btn');
  const resetBtnChallenge = document.getElementById('reset-week-btn-challenge');
  if (resetBtn) resetBtn.style.display = selectedWeekOffset === 0 ? 'none' : 'inline-flex';
  if (resetBtnChallenge) resetBtnChallenge.style.display = selectedWeekOffset === 0 ? 'none' : 'inline-flex';
}

// 주차 변경
window.changeWeek = function(offset) {
  selectedWeekOffset += offset;
  userStatsCache.clear(); // 캐시 초기화
  render();
};

// 이번 주로 리셋
window.resetWeek = function() {
  selectedWeekOffset = 0;
  userStatsCache.clear(); // 캐시 초기화
  render();
}

// 사용자 테이블 렌더링
function renderUserTable(users, type) {
  if (users.length === 0) {
    return `
      <div class="card ta-center p-3rem">
        <p class="c-var--text-secondary fz-1_1rem">
            ${type === 'pending' ? '승인 대기 중인 사용자가 없습니다. 🎉' 
              : type === 'challenge' ? '챌린지 참가자가 없습니다.' 
              : type === 'expired' ? '기한이 만료된 사용자가 없습니다. 🎉'
              : '승인된 사용자가 없습니다.'}
        </p>
      </div>
    `;
  }

  return `
    <div class="card p-0 ovx-auto">
      <table class="admin-table">
        <thead>
          <tr>
            ${type === 'pending' || type === 'approved' || type === 'challenge' || type === 'expired'
              ? `<th class="w-40px ta-center"><input type="checkbox" id="select-all-${type}"></th>` 
              : '<th class="w-40px"></th>'}
            <th>프로필</th>
            <th>이름</th>
            <th>이메일</th>
            ${type === 'approved' || type === 'challenge' ? '<th>이번주 사용현황</th>' : ''}
            <th>요청일시</th>
            <th>사용 기한</th>
            <th>작업</th>
          </tr>
        </thead>
        <tbody>
          ${users.map(user => `
            <tr>
              <td class="ta-center">
                ${type === 'pending'
                  ? `<input type="checkbox" class="pending-select" data-id="${user.id}" ${selectedPendingIds.has(user.id) ? 'checked' : ''}>`
                  : type === 'approved'
                  ? `<input type="checkbox" class="approved-select" data-id="${user.id}" ${selectedApprovedIds.has(user.id) ? 'checked' : ''}>`
                  : type === 'challenge'
                  ? `<input type="checkbox" class="challenge-select" data-id="${user.id}" ${selectedChallengeIds.has(user.id) ? 'checked' : ''}>`
                  : type === 'expired'
                  ? `<input type="checkbox" class="expired-select" data-id="${user.id}" ${selectedExpiredIds.has(user.id) ? 'checked' : ''}>`
                  : ''}
              </td>
              <td>
                ${user.avatar_url 
                  ? `<img class="w-40px h-40px br-50pct" src="${user.avatar_url}" />`
                  : `<div class="w-40px h-40px br-50pct bg-var--primary-color d-flex ai-center jc-center c-white fwt-bold">${user.name?.[0] || user.email?.[0] || '?'}</div>`
                }
              </td>
              <td>${user.name || '-'}</td>
              <td>${user.email || '-'}</td>
              ${type === 'approved' || type === 'challenge' ? `
              <td>
                <div class="user-stats d-flex ai-center gap-0_5rem fz-0_875rem" data-user-id="${user.id}">
                  <span class="stats-loading c-muted">로딩 중...</span>
                </div>
              </td>
              ` : ''}
              <td>${new Date(user.created_at).toLocaleString('ko-KR')}</td>
              <td>
                <div class="d-flex ai-center gap-0_5rem">
                  ${user.expires_at 
                    ? `<span style="color: ${new Date(user.expires_at) < new Date() ? 'var(--t-danger)' : 'var(--t-success)'};">
                        ${new Date(user.expires_at).toLocaleDateString('ko-KR')}
                        ${new Date(user.expires_at) < new Date() ? ' (만료됨)' : ''}
                       </span>`
                    : '<span class="c-muted">무제한</span>'
                  }
                  <button onclick="openExpiryModal('${user.id}', '${user.expires_at || ''}')" class="btn btn-sm p-0_25rem-0_5rem fz-0_875rem">
                    설정
                  </button>
                </div>
              </td>
              <td>
                <div class="action-buttons">
                  ${type === 'expired'
                    ? `
                      <button onclick="openExpiryModal('${user.id}', '${user.expires_at || ''}')" class="btn btn-primary btn-sm">기한 연장</button>
                    `
                    : type === 'pending' 
                    ? `
                      <button onclick="updateUserStatus('${user.id}', 'approved')" class="btn btn-primary btn-sm">승인</button>
                      <button onclick="updateUserStatus('${user.id}', 'rejected')" class="btn btn-danger btn-sm">취소</button>
                    `
                    : type === 'approved'
                    ? `
                      <button onclick="updateUserStatus('${user.id}', 'rejected')" class="btn btn-danger btn-sm">삭제</button>
                    `
                    : type === 'challenge'
                    ? `
                      <button onclick="removeFromChallenge('${user.id}')" class="btn btn-warning btn-sm">챌린지에서 제외</button>
                    `
                    : type === 'reapplied'
                    ? `
                      <button onclick="updateUserStatus('${user.id}', 'pending')" class="btn btn-primary btn-sm">대기로 변경</button>
                      <button onclick="updateUserStatus('${user.id}', 'approved')" class="btn btn-success btn-sm">승인</button>
                      <button onclick="updateUserStatus('${user.id}', 'rejected')" class="btn btn-danger btn-sm">삭제</button>
                    `
                    : ''
                  }
                </div>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

// 탭 전환
window.showTab = function(tab) {
  console.log('[Admin] showTab called:', tab);
  // 현재 활성 탭 저장
  activeTab = tab;
  
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  
  // 모든 섹션 숨기기
  const pendingSection = document.getElementById('pending-section');
  const approvedSection = document.getElementById('approved-section');
  const challengeSection = document.getElementById('challenge-section');
  const expiredSection = document.getElementById('expired-section');
  
  const requestsSection = document.getElementById('requests-section');
  if (requestsSection) requestsSection.style.display = 'none';
  if (pendingSection) pendingSection.style.display = 'none';
  if (approvedSection) approvedSection.style.display = 'none';
  if (challengeSection) challengeSection.style.display = 'none';
  if (expiredSection) expiredSection.style.display = 'none';
  
  // 선택된 탭의 섹션만 표시
  if (tab === 'pending' && pendingSection) {
    pendingSection.style.display = 'block';
  } else if (tab === 'approved' && approvedSection) {
    approvedSection.style.display = 'block';
    // 승인된 사용자 통계 로드 (DOM 렌더링 완료 후)
    console.log('[Admin] Loading approved users stats, count:', approvedUsers.length);
    if (approvedUsers.length > 0) {
      // 섹션이 화면에 표시된 후 통계 로드 (충분한 지연시간 확보)
      setTimeout(() => {
        // 다시 한 번 섹션이 보이는 상태인지 확인
        const section = document.getElementById('approved-section');
        if (section && section.style.display === 'block') {
          console.log('[Admin] Starting loadUserStats for approved users');
          loadUserStats(approvedUsers, selectedWeekOffset, 'approved-section');
        } else {
          console.warn('[Admin] Approved section is not visible, skipping stats load');
        }
      }, 200);
    }
  } else if (tab === 'challenge' && challengeSection) {
    challengeSection.style.display = 'block';
    // 챌린지 참가자 통계 로드 (DOM 렌더링 완료 후)
    console.log('[Admin] Loading challenge participants stats, count:', challengeParticipants.length);
    if (challengeParticipants.length > 0) {
      // 섹션이 화면에 표시된 후 통계 로드 (충분한 지연시간 확보)
      setTimeout(() => {
        // 다시 한 번 섹션이 보이는 상태인지 확인
        const section = document.getElementById('challenge-section');
        if (section && section.style.display === 'block') {
          console.log('[Admin] Starting loadUserStats for challenge participants');
          loadUserStats(challengeParticipants, selectedWeekOffset, 'challenge-section');
        } else {
          console.warn('[Admin] Challenge section is not visible, skipping stats load');
        }
      }, 200);
    }
  } else if (tab === 'expired' && expiredSection) {
    expiredSection.style.display = 'block';
  } else if (tab === 'requests' && requestsSection) {
    requestsSection.style.display = 'block';
  }
  
  // 활성 탭 표시
  const activeTabElement = Array.from(document.querySelectorAll('.tab')).find(t => {
    if (tab === 'pending') return t.textContent.includes('승인 대기');
    if (tab === 'approved') return t.textContent.includes('승인된 사용자');
    if (tab === 'challenge') return t.textContent.includes('챌린지 참가자');
    if (tab === 'expired') return t.textContent.includes('기한 만료');
    if (tab === 'requests') return t.textContent.includes('사용 신청');
    return false;
  });
  if (activeTabElement) activeTabElement.classList.add('active');
};

// 사용자 상태 업데이트
window.updateUserStatus = async function(userId, newStatus) {
  // '취소' 버튼 클릭 시 profiles에서 완전 삭제
  if (newStatus === 'rejected') {
    if (!(await confirmDialog('정말로 이 사용자를 삭제하시겠습니까? 다시 신청하면 새로 생성됩니다.', { confirmText: '삭제', danger: true }))) {
      return;
    }

    console.log('[Admin] Attempting to delete user:', userId);
    console.log('[Admin] Current user ID:', (await supabase.auth.getUser()).data?.user?.id);
    console.log('[Admin] Is admin check:', await isAdmin());
    
    try {
      // 삭제 전에 사용자 정보 확인 (디버깅용)
      const { data: userBeforeDelete, error: checkError } = await supabase
        .from('profiles')
        .select('id, email, status, role')
        .eq('id', userId)
        .single();
      
      if (checkError) {
        console.error('[Admin] Error checking user before delete:', checkError);
        toast(`사용자를 찾을 수 없습니다: ${checkError.message}`);
        return;
      }
      
      console.log('[Admin] User to delete:', userBeforeDelete);
      
      // DELETE 실행 (.select() 제거 - 삭제 후 조회는 RLS 문제 발생 가능)
      const { error } = await supabase
        .from('profiles')
        .delete()
        .eq('id', userId);

      if (error) {
        console.error('[Admin] Delete error:', error);
        console.error('[Admin] Delete error details:', JSON.stringify(error, null, 2));
        console.error('[Admin] Error code:', error.code);
        console.error('[Admin] Error hint:', error.hint);
        console.error('[Admin] Error message:', error.message);
        
        // RLS 정책 확인 안내
        let errorMsg = `삭제 실패: ${error.message}`;
        if (error.code === '42501' || error.message.includes('policy')) {
          errorMsg += '\n\nRLS 정책 문제일 수 있습니다. Supabase SQL Editor에서 다음 정책을 확인해주세요:\n';
          errorMsg += 'CREATE POLICY "profiles_admin_delete_all" ON public.profiles\n';
          errorMsg += '  FOR DELETE USING (public.is_admin());';
        }
        toast(errorMsg);
        return;
      }

      console.log('[Admin] Delete success for user:', userId);
      
      // 삭제 확인을 위해 재조회 (선택적)
      const { data: verifyData, error: verifyError } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', userId)
        .single();
      
      if (!verifyError && verifyData) {
        console.warn('[Admin] User still exists after delete:', verifyData);
        toast('삭제가 완료되지 않았을 수 있습니다. 새로고침 후 확인해주세요.');
      } else {
        console.log('[Admin] Delete verified: user no longer exists');
      }
      
      // 목록 즉시 새로고침
      await loadUsers();
      render();
      
      toast('사용자가 삭제되었습니다.');
    } catch (err) {
      console.error('[Admin] Delete exception:', err);
      toast('삭제 중 예외가 발생했습니다: ' + err.message);
    }
    return;
  }

  // 승인/차단은 기존 로직 유지
  const statusText = {
    'approved': '승인',
    'blocked': '차단'
  }[newStatus] || newStatus;

  if (!(await confirmDialog(`정말로 이 사용자의 상태를 "${statusText}"으로 변경하시겠습니까?`, { confirmText: statusText, danger: newStatus === 'blocked' }))) {
    return;
  }

  const { error } = await supabase
    .from('profiles')
    .update({ status: newStatus })
    .eq('id', userId);

  if (error) {
    toast('오류가 발생했습니다: ' + error.message);
    console.error('Error updating user status:', error);
    return;
  }

  await loadUsers();
  render();
  toast('상태가 변경되었습니다.');
};

async function updateUserStatusBulk(ids, newStatus) {
  if (!ids || ids.length === 0) return;
  
  // '취소' 버튼 클릭 시 profiles에서 완전 삭제
  if (newStatus === 'rejected') {
    if (!(await confirmDialog(`선택한 ${ids.length}명을 삭제하시겠습니까? 다시 신청하면 새로 생성됩니다.`, { confirmText: '삭제', danger: true }))) {
      return;
    }

    console.log('[Admin] Attempting to bulk delete users:', ids);
    console.log('[Admin] Current user ID:', (await supabase.auth.getUser()).data?.user?.id);
    console.log('[Admin] Is admin check:', await isAdmin());
    
    try {
      // DELETE 실행 (.select() 제거)
      const { error } = await supabase
        .from('profiles')
        .delete()
        .in('id', ids);

      if (error) {
        console.error('[Admin] Bulk delete error:', error);
        console.error('[Admin] Bulk delete error details:', JSON.stringify(error, null, 2));
        console.error('[Admin] Error code:', error.code);
        console.error('[Admin] Error hint:', error.hint);
        console.error('[Admin] Error message:', error.message);
        
        // RLS 정책 확인 안내
        let errorMsg = `삭제 실패: ${error.message}`;
        if (error.code === '42501' || error.message.includes('policy')) {
          errorMsg += '\n\nRLS 정책 문제일 수 있습니다. Supabase SQL Editor에서 다음 정책을 확인해주세요:\n';
          errorMsg += 'CREATE POLICY "profiles_admin_delete_all" ON public.profiles\n';
          errorMsg += '  FOR DELETE USING (public.is_admin());';
        }
        toast(errorMsg);
        return;
      }

      console.log('[Admin] Bulk delete success for', ids.length, 'users');
      selectedPendingIds.clear();
      
      // 목록 즉시 새로고침
      await loadUsers();
      render();
      
      toast(`선택한 ${ids.length}명이 삭제되었습니다.`);
    } catch (err) {
      console.error('[Admin] Bulk delete exception:', err);
      toast('삭제 중 예외가 발생했습니다: ' + err.message);
    }
    return;
  }

  // 승인은 기존 로직 유지
  const statusText = {
    'approved': '승인',
    'blocked': '차단'
  }[newStatus] || newStatus;

  if (!(await confirmDialog(`선택한 ${ids.length}명을 "${statusText}" 처리하시겠습니까?`, { confirmText: statusText, danger: newStatus === 'blocked' }))) return;

  const { error } = await supabase
    .from('profiles')
    .update({ status: newStatus })
    .in('id', ids);

  if (error) {
    toast('오류가 발생했습니다: ' + error.message);
    console.error('Bulk update error:', error);
    return;
  }

  selectedPendingIds.clear();
  await loadUsers();
  render();
  toast(`선택한 ${ids.length}명 상태가 변경되었습니다.`);
}

function bindSelectionEvents() {
  const selectAll = document.getElementById('select-all-pending');
  const rowChecks = document.querySelectorAll('.pending-select');
  const bulkApprove = document.getElementById('bulk-approve');
  const bulkReject = document.getElementById('bulk-reject');

  if (selectAll) {
    selectAll.checked = pendingUsers.length > 0 && pendingUsers.every(u => selectedPendingIds.has(u.id));
    selectAll.addEventListener('change', (e) => {
      if (e.target.checked) {
        pendingUsers.forEach(u => selectedPendingIds.add(u.id));
      } else {
        selectedPendingIds.clear();
      }
      render(); // 선택 상태 반영 위해 재렌더
    });
  }

  rowChecks.forEach(cb => {
    cb.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      if (e.target.checked) selectedPendingIds.add(id);
      else selectedPendingIds.delete(id);
      const allChecked = pendingUsers.length > 0 && pendingUsers.every(u => selectedPendingIds.has(u.id));
      if (selectAll) selectAll.checked = allChecked;
      if (bulkApprove) bulkApprove.disabled = selectedPendingIds.size === 0;
      if (bulkReject) bulkReject.disabled = selectedPendingIds.size === 0;
    });
  });

  if (bulkApprove) bulkApprove.disabled = selectedPendingIds.size === 0;
  if (bulkReject) bulkReject.disabled = selectedPendingIds.size === 0;
  if (bulkApprove) bulkApprove.onclick = () => updateUserStatusBulk(Array.from(selectedPendingIds), 'approved');
  if (bulkReject) bulkReject.onclick = () => updateUserStatusBulk(Array.from(selectedPendingIds), 'rejected');

  // 승인된 사용자 체크박스
  const selectAllApproved = document.getElementById('select-all-approved');
  const rowChecksApproved = document.querySelectorAll('.approved-select');
  const bulkExpiry = document.getElementById('bulk-expiry');

  if (selectAllApproved) {
    selectAllApproved.checked = approvedUsers.length > 0 && approvedUsers.every(u => selectedApprovedIds.has(u.id));
    selectAllApproved.addEventListener('change', (e) => {
      if (e.target.checked) {
        approvedUsers.forEach(u => selectedApprovedIds.add(u.id));
      } else {
        selectedApprovedIds.clear();
      }
      render(); // 선택 상태 반영 위해 재렌더
    });
  }

  rowChecksApproved.forEach(cb => {
    cb.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      if (e.target.checked) selectedApprovedIds.add(id);
      else selectedApprovedIds.delete(id);
      const allChecked = approvedUsers.length > 0 && approvedUsers.every(u => selectedApprovedIds.has(u.id));
      if (selectAllApproved) selectAllApproved.checked = allChecked;
      if (bulkExpiry) bulkExpiry.disabled = selectedApprovedIds.size === 0;
      const bulkAddChallenge = document.getElementById('bulk-add-challenge');
      if (bulkAddChallenge) bulkAddChallenge.disabled = selectedApprovedIds.size === 0;
    });
  });

  if (bulkExpiry) {
    bulkExpiry.disabled = selectedApprovedIds.size === 0;
    bulkExpiry.onclick = () => openBulkExpiryModal();
  }
  
  // 챌린지 참가자 추가 버튼
  const bulkAddChallenge = document.getElementById('bulk-add-challenge');
  if (bulkAddChallenge) {
    bulkAddChallenge.disabled = selectedApprovedIds.size === 0;
    bulkAddChallenge.onclick = () => addToChallenge(Array.from(selectedApprovedIds));
  }
  
  // 챌린지 참가자 체크박스
  const selectAllChallenge = document.getElementById('select-all-challenge');
  const rowChecksChallenge = document.querySelectorAll('.challenge-select');
  const bulkRemoveChallenge = document.getElementById('bulk-remove-challenge');
  
  if (selectAllChallenge) {
    selectAllChallenge.checked = challengeParticipants.length > 0 && challengeParticipants.every(u => selectedChallengeIds.has(u.id));
    selectAllChallenge.addEventListener('change', (e) => {
      if (e.target.checked) {
        challengeParticipants.forEach(u => selectedChallengeIds.add(u.id));
      } else {
        selectedChallengeIds.clear();
      }
      render(); // 선택 상태 반영 위해 재렌더
    });
  }
  
  rowChecksChallenge.forEach(cb => {
    cb.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      if (e.target.checked) selectedChallengeIds.add(id);
      else selectedChallengeIds.delete(id);
      const allChecked = challengeParticipants.length > 0 && challengeParticipants.every(u => selectedChallengeIds.has(u.id));
      if (selectAllChallenge) selectAllChallenge.checked = allChecked;
      if (bulkRemoveChallenge) bulkRemoveChallenge.disabled = selectedChallengeIds.size === 0;
    });
  });
  
  if (bulkRemoveChallenge) {
    bulkRemoveChallenge.disabled = selectedChallengeIds.size === 0;
    bulkRemoveChallenge.onclick = () => removeFromChallengeBulk(Array.from(selectedChallengeIds));
  }
  
  // 기한 만료 사용자 체크박스
  const selectAllExpired = document.getElementById('select-all-expired');
  const rowChecksExpired = document.querySelectorAll('.expired-select');
  const bulkExtendExpired = document.getElementById('bulk-extend-expired');
  
  if (selectAllExpired) {
    selectAllExpired.checked = expiredUsers.length > 0 && expiredUsers.every(u => selectedExpiredIds.has(u.id));
    selectAllExpired.addEventListener('change', (e) => {
      if (e.target.checked) {
        expiredUsers.forEach(u => selectedExpiredIds.add(u.id));
      } else {
        selectedExpiredIds.clear();
      }
      render();
    });
  }
  
  rowChecksExpired.forEach(cb => {
    cb.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      if (e.target.checked) selectedExpiredIds.add(id);
      else selectedExpiredIds.delete(id);
      const allChecked = expiredUsers.length > 0 && expiredUsers.every(u => selectedExpiredIds.has(u.id));
      if (selectAllExpired) selectAllExpired.checked = allChecked;
      if (bulkExtendExpired) bulkExtendExpired.disabled = selectedExpiredIds.size === 0;
    });
  });
  
  if (bulkExtendExpired) {
    bulkExtendExpired.disabled = selectedExpiredIds.size === 0;
    bulkExtendExpired.onclick = () => openBulkExpiryModal('expired');
  }
}

// 새로고침
window.refreshUsers = async function(event) {
  console.log('[Admin] Manual refresh triggered');
  try {
    // 세션/권한 재검증
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      toast('로그인이 만료되었습니다. 다시 로그인해주세요.');
      window.location.href = '/index.html';
      return;
    }

    currentProfile = await getCurrentProfile();
    const adminCheck = await isAdmin();
    if (!adminCheck) {
      toast('관리자 권한이 없습니다. 메인으로 이동합니다.');
      window.location.href = '/index.html';
      return;
    }

    const button = event?.target || document.querySelector('button[onclick*="refreshUsers"]');
    if (button) {
      const originalText = button.textContent;
      button.disabled = true;
      button.textContent = '새로고침 중...';
      
      await loadUsers();
      render();
      
      button.disabled = false;
      button.textContent = originalText;
    } else {
      await loadUsers();
      render();
    }
    
    // 성공 메시지 (선택적)
    toast('목록이 갱신되었습니다.', 'success');
  } catch (error) {
    console.error('[Admin] Refresh error:', error);
    toast('목록을 새로고침하는 중 오류가 발생했습니다: ' + error.message);
    const button = event?.target || document.querySelector('button[onclick*="refreshUsers"]');
    if (button) {
      button.disabled = false;
      button.textContent = '새로고침';
    }
  }
};

// 로그아웃
window.signOut = signOut;

// 만료일 설정 모달 열기
window.openExpiryModal = function(userId, currentExpiry) {
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.style.cssText = 'position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(42,38,34, 0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;';
  modal.innerHTML = `
    <div class="modal-content bg-surface p-2rem br-8px maxw-400px w-90pct">
      <h3 class="mt-0">사용 기한 설정</h3>
      <div class="m-1rem-0">
        <label class="d-flex ai-center gap-0_5rem mb-0_5rem cur-pointer">
          <input type="radio" name="expiry-type-${userId}" value="unlimited" 
                 ${!currentExpiry ? 'checked' : ''} 
                 onchange="toggleExpiryDate('${userId}')">
          무제한
        </label>
        <label class="d-flex ai-center gap-0_5rem cur-pointer">
          <input type="radio" name="expiry-type-${userId}" value="limited" 
                 ${currentExpiry ? 'checked' : ''} 
                 onchange="toggleExpiryDate('${userId}')">
          특정 날짜까지
        </label>
      </div>
      <div class="m-1rem-0 ${!currentExpiry ? 'd-none' : ''}" id="expiry-date-container-${userId}">
        <input class="w-100pct p-0_5rem bd-1px-solid-line2 br-4px" type="date" id="expiry-date-${userId}" value="${currentExpiry || ''}">
      </div>
      <div class="d-flex gap-0_5rem jc-flex-end mt-1rem">
        <button onclick="this.closest('.modal').remove()" class="btn btn-secondary">취소</button>
        <button onclick="saveExpiryDate('${userId}')" class="btn btn-primary">저장</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
};

// 만료일 타입 토글
window.toggleExpiryDate = function(userId) {
  const type = document.querySelector(`input[name="expiry-type-${userId}"]:checked`).value;
  const container = document.getElementById(`expiry-date-container-${userId}`);
  if (container) {
    container.style.display = type === 'limited' ? 'block' : 'none';
  }
};

// 만료일 저장
window.saveExpiryDate = async function(userId) {
  const type = document.querySelector(`input[name="expiry-type-${userId}"]:checked`).value;
  const expiryDate = type === 'limited' 
    ? document.getElementById(`expiry-date-${userId}`).value 
    : null;
  
  const { error } = await supabase
    .from('profiles')
    .update({ expires_at: expiryDate })
    .eq('id', userId);
  
  if (error) {
    let errorMessage = '오류가 발생했습니다: ' + error.message;
    
    // 스키마 캐시 에러인 경우 상세 안내
    if (error.code === 'PGRST204' || error.message.includes('schema cache') || error.message.includes('expires_at')) {
      errorMessage += '\n\n⚠️ expires_at 컬럼을 찾을 수 없습니다.\n\n';
      errorMessage += '🔧 해결 방법:\n\n';
      errorMessage += '1️⃣ SQL 실행 확인:\n';
      errorMessage += '   - Supabase SQL Editor에서\n';
      errorMessage += '   - supabase/force_add_expires_at.sql 파일 실행\n';
      errorMessage += '   - 또는 SUPABASE_EXPIRES_AT_SETUP.md 참고\n\n';
      errorMessage += '2️⃣ 컬럼 확인:\n';
      errorMessage += '   - Table Editor → profiles 테이블\n';
      errorMessage += '   - expires_at 컬럼 존재 여부 확인\n\n';
      errorMessage += '3️⃣ 프로젝트 재시작:\n';
      errorMessage += '   - Settings → General → "Restart Project"\n';
      errorMessage += '   - 재시작 완료 후 1-2분 대기\n\n';
      errorMessage += '4️⃣ 브라우저 새로고침:\n';
      errorMessage += '   - Ctrl+Shift+R (강력 새로고침)';
    }
    
    toast(errorMessage);
    console.error('Error updating expiry date:', error);
    console.error('Full error object:', JSON.stringify(error, null, 2));
    return;
  }
  
  document.querySelector('.modal').remove();
  await loadUsers();
  render();
  toast('사용 기한이 설정되었습니다.');
};

// 일괄 기한 설정 모달 열기
window.openBulkExpiryModal = function(sourceType = 'approved') {
  const selectedIds = sourceType === 'expired' 
    ? Array.from(selectedExpiredIds) 
    : Array.from(selectedApprovedIds);
    
  if (selectedIds.length === 0) {
    toast('사용자를 선택해주세요.');
    return;
  }

  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.style.cssText = 'position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(42,38,34, 0.5); display: flex; align-items: center; justify-content: center; z-index: 1000;';
  modal.innerHTML = `
    <div class="modal-content bg-surface p-2rem br-8px maxw-400px w-90pct">
      <h3 class="mt-0">일괄 사용 기한 설정</h3>
      <p class="c-var--text-secondary mb-1rem">
        선택된 사용자: <strong>${selectedIds.length}명</strong>
      </p>
      <div class="m-1rem-0">
        <label class="d-flex ai-center gap-0_5rem mb-0_5rem cur-pointer">
          <input type="radio" name="bulk-expiry-type" value="unlimited" checked onchange="toggleBulkExpiryDate()">
          무제한
        </label>
        <label class="d-flex ai-center gap-0_5rem cur-pointer">
          <input type="radio" name="bulk-expiry-type" value="limited" onchange="toggleBulkExpiryDate()">
          특정 날짜까지
        </label>
      </div>
      <div class="m-1rem-0 d-none" id="bulk-expiry-date-container">
        <input class="w-100pct p-0_5rem bd-1px-solid-line2 br-4px" type="date" id="bulk-expiry-date">
      </div>
      <div class="d-flex gap-0_5rem jc-flex-end mt-1rem">
        <button onclick="this.closest('.modal').remove()" class="btn btn-secondary">취소</button>
        <button onclick="saveBulkExpiryDate()" class="btn btn-primary">저장</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
};

// 일괄 기한 타입 토글
window.toggleBulkExpiryDate = function() {
  const type = document.querySelector('input[name="bulk-expiry-type"]:checked').value;
  const container = document.getElementById('bulk-expiry-date-container');
  if (container) {
    container.style.display = type === 'limited' ? 'block' : 'none';
  }
};

// 일괄 기한 저장
window.saveBulkExpiryDate = async function() {
  // activeTab을 확인하여 어느 탭에서 호출되었는지 판단
  const selectedIds = activeTab === 'expired' 
    ? Array.from(selectedExpiredIds) 
    : Array.from(selectedApprovedIds);
    
  if (selectedIds.length === 0) {
    toast('사용자를 선택해주세요.');
    return;
  }

  const type = document.querySelector('input[name="bulk-expiry-type"]:checked').value;
  const expiryDate = type === 'limited' 
    ? document.getElementById('bulk-expiry-date').value 
    : null;

  if (type === 'limited' && !expiryDate) {
    toast('날짜를 선택해주세요.');
    return;
  }

  const dateText = expiryDate ? new Date(expiryDate).toLocaleDateString('ko-KR') : '무제한';
  if (!(await confirmDialog(`선택한 ${selectedIds.length}명의 사용 기한을 ${dateText}으로 설정하시겠습니까?`, { confirmText: '설정' }))) {
    return;
  }

  const { error } = await supabase
    .from('profiles')
    .update({ expires_at: expiryDate })
    .in('id', selectedIds);

  if (error) {
    let errorMessage = '오류가 발생했습니다: ' + error.message;
    
    // 스키마 캐시 에러인 경우 상세 안내
    if (error.code === 'PGRST204' || error.message.includes('schema cache') || error.message.includes('expires_at')) {
      errorMessage += '\n\n⚠️ expires_at 컬럼을 찾을 수 없습니다.\n\n';
      errorMessage += '🔧 해결 방법:\n\n';
      errorMessage += '1️⃣ SQL 실행 확인:\n';
      errorMessage += '   - Supabase SQL Editor에서\n';
      errorMessage += '   - supabase/force_add_expires_at.sql 파일 실행\n';
      errorMessage += '   - 또는 SUPABASE_EXPIRES_AT_SETUP.md 참고\n\n';
      errorMessage += '2️⃣ 컬럼 확인:\n';
      errorMessage += '   - Table Editor → profiles 테이블\n';
      errorMessage += '   - expires_at 컬럼 존재 여부 확인\n\n';
      errorMessage += '3️⃣ 프로젝트 재시작:\n';
      errorMessage += '   - Settings → General → "Restart Project"\n';
      errorMessage += '   - 재시작 완료 후 1-2분 대기\n\n';
      errorMessage += '4️⃣ 브라우저 새로고침:\n';
      errorMessage += '   - Ctrl+Shift+R (강력 새로고침)';
    }
    
    toast(errorMessage);
    console.error('Error updating bulk expiry date:', error);
    console.error('Full error object:', JSON.stringify(error, null, 2));
    return;
  }

  document.querySelector('.modal').remove();
  
  if (activeTab === 'expired') {
    selectedExpiredIds.clear();
  } else {
    selectedApprovedIds.clear();
  }
  
  await loadUsers();
  render();
  toast(`선택한 ${selectedIds.length}명의 사용 기한이 설정되었습니다.`);
};

// 사용자별 주간 통계 조회 함수
async function getUserWeeklyStats(userId, timezone = 'Asia/Seoul', weekOffset = 0) {
  try {
    // Supabase 클라이언트 가져오기
    const supabaseClient = await getSupabase();
    if (!supabaseClient) {
      console.error('[Admin] Supabase client not available');
      return null;
    }
    
    const today = getToday(timezone);
    let weekStart = getWeekStart(today, timezone);
    
    // 주차 오프셋 적용 (Luxon 사용)
    if (weekOffset !== 0) {
      const { DateTime } = window.luxon;
      const dt = DateTime.fromISO(weekStart, { zone: timezone });
      weekStart = dt.plus({ weeks: weekOffset }).toISODate();
    }
    
    const weekEnd = getWeekEnd(weekStart, timezone);
    
    // 현재 주인지 확인 (weekOffset === 0이고 weekStart <= today <= weekEnd)
    // weekOffset이 0이 아니면 과거 주이므로 전체 주 기준
    const isCurrentWeek = weekOffset === 0 && weekStart <= today && today <= weekEnd;
    
    // 현재 주인 경우: 월요일 ~ 오늘까지를 기준으로 계산
    // 과거 주인 경우: 전체 주(월~일)를 기준으로 계산
    const effectiveEndDate = isCurrentWeek ? today : weekEnd;
    
    // 병렬로 통계 조회
    const [todosStats, routinesStats, reflectionsStats] = await Promise.all([
      getTodosStats(userId, weekStart, effectiveEndDate, supabaseClient),
      getRoutinesStats(userId, weekStart, effectiveEndDate, supabaseClient),
      getReflectionsStats(userId, weekStart, effectiveEndDate, supabaseClient)
    ]);
    
    return {
      routines: {
        practiceRate: routinesStats.practiceRate || 0
      },
      todos: {
        completionRate: todosStats.completionRate || 0
      },
      reflections: {
        writtenDays: reflectionsStats.writtenDays || 0
      },
      weekStart,
      weekEnd
    };
  } catch (error) {
    console.error(`[Admin] Error loading stats for user ${userId}:`, error);
    console.error(`[Admin] Error details:`, {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
      stack: error.stack
    });
    return null;
  }
}

// 여러 사용자의 통계를 병렬로 로드
async function loadUserStats(users, weekOffset = 0, sectionId = null) {
  console.log('[Admin] loadUserStats called with users:', users.length, 'weekOffset:', weekOffset, 'sectionId:', sectionId);
  const timezone = currentProfile?.timezone || 'Asia/Seoul';
  
  // 캐시 키에 주차 오프셋 포함
  const cacheKey = (userId) => `${userId}_week${weekOffset}`;
  
  // 통계 조회 (병렬 처리)
  const statsPromises = users.map(async (user) => {
    // 캐시 확인
    const key = cacheKey(user.id);
    if (userStatsCache.has(key)) {
      console.log('[Admin] Using cached stats for user:', user.id);
      return { userId: user.id, stats: userStatsCache.get(key) };
    }
    
    console.log('[Admin] Fetching stats for user:', user.id);
    const stats = await getUserWeeklyStats(user.id, timezone, weekOffset);
    console.log('[Admin] Stats fetched for user:', user.id, stats);
    if (stats) {
      userStatsCache.set(key, stats);
    }
    return { userId: user.id, stats };
  });
  
  const results = await Promise.all(statsPromises);
  console.log('[Admin] All stats fetched, updating DOM');
  
  // 특정 섹션 내에서만 요소 찾기
  const container = sectionId ? document.getElementById(sectionId) : document;
  
  // 각 사용자의 통계를 DOM에 업데이트
  results.forEach(({ userId, stats }) => {
    const statsElement = container.querySelector(`.user-stats[data-user-id="${userId}"]`);
    
    if (!statsElement) {
      console.error('[Admin] Stats element not found for user:', userId);
      return;
    }
    
    // 요소가 보이지 않으면 부모 섹션을 확인
    const isVisible = statsElement.offsetParent !== null;
    if (!isVisible) {
      console.warn('[Admin] Stats element is not visible for user:', userId, '- parent section may be hidden');
      // 부모 섹션 찾기
      let parent = statsElement.parentElement;
      while (parent && !parent.classList.contains('tab-content')) {
        parent = parent.parentElement;
      }
      if (parent) {
        console.log('[Admin] Parent section display:', parent.style.display, 'id:', parent.id);
      }
    }
    
    // 로딩 메시지 제거
    const loadingSpan = statsElement.querySelector('.stats-loading');
    if (loadingSpan) {
      loadingSpan.remove();
    }
    
    if (!stats) {
      statsElement.innerHTML = '<span class="c-muted">-</span>';
      return;
    }
    
    const routineRate = stats.routines?.practiceRate || 0;
    const todoRate = stats.todos?.completionRate || 0;
    const reflectionDays = stats.reflections?.writtenDays || 0;
    
    // 기존 내용 초기화
    statsElement.innerHTML = '';
    
    // 통계 span 요소들 생성
    const routineSpan = document.createElement('span');
    routineSpan.style.cssText = 'color: var(--t-success); font-weight: 600; margin-right: 0.5rem;';
    routineSpan.textContent = `🎯 ${routineRate.toFixed(1)}%`;
    
    const todoSpan = document.createElement('span');
    todoSpan.style.cssText = 'color: var(--t-accent); font-weight: 600; margin-right: 0.5rem;';
    todoSpan.textContent = `✅ ${todoRate.toFixed(1)}%`;
    
    const reflectionSpan = document.createElement('span');
    reflectionSpan.style.cssText = 'color: var(--t-accent2); font-weight: 600;';
    reflectionSpan.textContent = `📝 ${reflectionDays}일`;
    
    // DOM에 추가
    statsElement.appendChild(routineSpan);
    statsElement.appendChild(todoSpan);
    statsElement.appendChild(reflectionSpan);
    
    console.log('[Admin] Stats updated for user:', userId, '- visible:', isVisible);
  });
  console.log('[Admin] Stats update complete');
}

// 챌린지 참가자 추가
async function addToChallenge(userIds) {
  if (!userIds || userIds.length === 0) return;
  
  if (!(await confirmDialog(`선택한 ${userIds.length}명을 챌린지 참가자로 추가하시겠습니까?`, { confirmText: '추가' }))) {
    return;
  }
  
  try {
    const { error } = await supabase
      .from('profiles')
      .update({ is_challenge_participant: true })
      .in('id', userIds)
      .eq('status', 'approved'); // 승인된 사용자만 추가 가능
    
    if (error) {
      console.error('[Admin] Error adding to challenge:', error);
      toast('챌린지 참가자 추가 실패: ' + error.message);
      return;
    }
    
    console.log('[Admin] Added to challenge:', userIds.length, 'users');
    selectedApprovedIds.clear();
    
    // 목록 즉시 새로고침
    await loadUsers();
    render();
    
    toast(`선택한 ${userIds.length}명이 챌린지 참가자로 추가되었습니다.`);
  } catch (err) {
    console.error('[Admin] Add to challenge exception:', err);
    toast('챌린지 참가자 추가 중 예외가 발생했습니다: ' + err.message);
  }
}

// 챌린지에서 제외 (개별)
window.removeFromChallenge = async function(userId) {
  if (!(await confirmDialog('이 사용자를 챌린지에서 제외하시겠습니까?', { confirmText: '제외', danger: true }))) {
    return;
  }
  
  try {
    const { error } = await supabase
      .from('profiles')
      .update({ is_challenge_participant: false })
      .eq('id', userId);
    
    if (error) {
      console.error('[Admin] Error removing from challenge:', error);
      toast('챌린지에서 제외 실패: ' + error.message);
      return;
    }
    
    console.log('[Admin] Removed from challenge:', userId);
    
    // 목록 즉시 새로고침
    await loadUsers();
    render();
    
    toast('챌린지에서 제외되었습니다.');
  } catch (err) {
    console.error('[Admin] Remove from challenge exception:', err);
    toast('챌린지에서 제외 중 예외가 발생했습니다: ' + err.message);
  }
};

// 챌린지에서 일괄 제외
async function removeFromChallengeBulk(userIds) {
  if (!userIds || userIds.length === 0) return;
  
  if (!(await confirmDialog(`선택한 ${userIds.length}명을 챌린지에서 제외하시겠습니까?`, { confirmText: '제외', danger: true }))) {
    return;
  }
  
  try {
    const { error } = await supabase
      .from('profiles')
      .update({ is_challenge_participant: false })
      .in('id', userIds);
    
    if (error) {
      console.error('[Admin] Error bulk removing from challenge:', error);
      toast('챌린지에서 제외 실패: ' + error.message);
      return;
    }
    
    console.log('[Admin] Bulk removed from challenge:', userIds.length, 'users');
    selectedChallengeIds.clear();
    
    // 목록 즉시 새로고침
    await loadUsers();
    render();
    
    toast(`선택한 ${userIds.length}명이 챌린지에서 제외되었습니다.`);
  } catch (err) {
    console.error('[Admin] Bulk remove from challenge exception:', err);
    toast('챌린지에서 제외 중 예외가 발생했습니다: ' + err.message);
  }
}

// 초기화 실행
init();

// 렌더 후 이벤트 바인딩을 위해 MutationObserver 대체로 렌더 내부에서 호출
const observer = new MutationObserver(() => {
  // pending 섹션 체크박스 재바인딩
  bindSelectionEvents();
});

observer.observe(document.body, { childList: true, subtree: true });

