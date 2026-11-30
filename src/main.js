import './vendor.js'; // 외부 라이브러리 전역(window.luxon 등)을 가장 먼저 세운다
import { initTheme } from './theme.js';
initTheme(); // 저장된 화면 테마 적용 + 메뉴 이벤트 위임 (첫 렌더 전)
import { initShell } from './shell/shell.js';
initShell(); // 꾸미기 설정(메뉴 위치·포인트 색·체크 모양) 적용 + 꾸미기 패널·폰 탭 시트 (인생관리 2.0)
import { getSupabase } from './config/supabase.js';
import { getCurrentProfile, invalidateProfileCache, signInWithGoogle, signOut } from './utils/auth.js';
import { router } from './router.js';
import { initLiveRefresh } from './shell/liveRefresh.js';

// 전역 상태
let currentUser = null;

// 박소장 대시보드 안: 새 창에서 로그인·로그아웃하면 같은 저장소(같은 사이트)가 바뀐다 → 이 틀도 다시 읽는다
if (document.documentElement.classList.contains('is-embed')) {
  window.addEventListener('storage', (e) => {
    if (e.key && e.key.startsWith('sb-') && e.key.endsWith('-auth-token')) location.reload();
  });
}
let currentProfile = null;

// 초기 로드
async function init() {
  try {
    console.log('Main: Initializing...');
    
    // Supabase 클라이언트 초기화 대기
    const supabase = await getSupabase();
    console.log('Main: Supabase client:', supabase ? 'available' : 'missing');
    
    // 인증 상태 변경 감지 (Supabase 초기화 후)
    supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_IN') {
        // 로그인 시에만 라우팅. 다른 사용자일 수 있으니 프로필 캐시는 비운다
        invalidateProfileCache();
        currentUser = session?.user || null;
        if (currentUser) {
          currentProfile = await getCurrentProfile();
        }
        router.handleRoute();
      } else if (event === 'TOKEN_REFRESHED') {
        // 토큰 갱신은 인증 상태 변경이 아니므로 라우팅하지 않음
        // 세션 정보만 조용히 업데이트 (입력 중인 내용 보존)
        currentUser = session?.user || null;
        if (currentUser) {
          currentProfile = await getCurrentProfile();
        }
        // router.handleRoute() 호출 제거 - 페이지 재렌더링 방지
      } else if (event === 'SIGNED_OUT') {
        invalidateProfileCache();
        currentUser = null;
        currentProfile = null;
        router.handleRoute();
      }
    });
    
    // 간소화된 세션 조회 (속도 개선)
    console.log('Main: Getting session...');
    let { data: { session }, error: sessionError } = await supabase.auth.getSession();
    
    if (sessionError) {
      console.warn('Main: Session error:', sessionError);
    }
    
    // 모바일 브라우저 세션 복구 (삼성 인터넷, 앱 내장 브라우저 등)
    if (!session) {
      console.log('Main: No session found, checking URL for OAuth callback...');
      const hashParams = new URLSearchParams(window.location.hash.substring(1));
      const accessToken = hashParams.get('access_token');
      
      if (accessToken) {
        console.log('Main: OAuth access token found in URL, waiting for session...');
        // Supabase가 OAuth 콜백을 처리할 시간 대기
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        // 세션 다시 확인
        const { data: { session: recoveredSession } } = await supabase.auth.getSession();
        if (recoveredSession) {
          console.log('Main: Session recovered successfully! ✅');
          session = recoveredSession;
        } else {
          console.warn('Main: Session recovery failed, access token found but no session');
        }
      }
    }
    
    if (session) {
      console.log('Main: Session found, user:', session.user?.email || 'no email');
      currentUser = session.user;
      console.log('Main: Getting profile...');
      currentProfile = await getCurrentProfile();
      console.log('Main: Profile loaded:', currentProfile ? { status: currentProfile.status, role: currentProfile.role } : 'null');
    } else {
      console.log('Main: No session found');
    }
    
    // 라우터 초기화
    console.log('Main: Initializing router...');
    router.init();
    console.log('Main: Handling route...');
    await router.handleRoute();
    // 다른 기기에서 바꾼 체크·할일을 이 화면에도 — 오늘 화면을 손대지 않을 때만 다시 그린다 (2026-11-30)
    initLiveRefresh({ refresh: async () => {
      const y = window.scrollY;
      router.lastRenderedState = null; // 같은 화면이어도 다시 그리게
      await router.handleRoute();
      window.scrollTo(0, y);
    } });
    
    // 전역 함수 등록
    window.signInWithGoogle = signInWithGoogle;
    window.signOut = signOut;
    
    console.log('Main: Initialization complete ✅');
  } catch (error) {
    console.error('Main init error:', error);
    console.error('Error stack:', error.stack);
    const app = document.getElementById('app');
    if (app) {
      app.innerHTML = `
        <div class="error m-2rem p-2rem">
          <h2>초기화 오류</h2>
          <p>${error.message}</p>
          <details class="mt-1rem">
            <summary>상세 정보</summary>
            <pre class="bg-bg2 p-1rem mt-0_5rem br-0_5rem ovx-auto">${error.stack}</pre>
          </details>
        </div>
      `;
    }
  }
}

init();

