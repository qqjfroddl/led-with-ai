import { getSupabase } from '../config/supabase.js';

const PROFILE_TIMEOUT_MS = 8000;
// 프로필 세션 캐시 (2026-09-13 P0-3, 소장님 승인): 로그인 직후 메인·라우터·화면이 같은 프로필을 세 번 조회하던 것을 한 번으로.
// 60초가 지나면 다시 조회하므로 관리자 승인 같은 상태 변경도 늦어도 1분 안에 반영된다. 로그인·로그아웃 때는 즉시 비운다.
const PROFILE_CACHE_MS = 60 * 1000;
let cachedAt = 0;

/** 프로필 캐시를 비운다 — 로그인(다른 사용자일 수 있음)·로그아웃·본인 프로필 수정 뒤 호출 */
export function invalidateProfileCache() {
  cachedProfile = null;
  cachedAt = 0;
}
let cachedProfile = null;
let profileLoadPromise = null;

/**
 * Google OAuth 로그인
 * 삼성 인터넷 및 모바일 브라우저 호환성 개선
 */
export async function signInWithGoogle() {
  // 박소장 대시보드 안(틀 안)에서는 구글 로그인 화면이 열리지 않는다(구글이 틀 안 표시를 막음).
  // 같은 주소를 새 창으로 열어 거기서 로그인하면, 이 틀은 저장소 변경을 듣고 스스로 다시 읽는다(main.js)
  if (document.documentElement.classList.contains('is-embed')) {
    window.open(`${window.location.origin}/index.html#/today`, '_blank', 'noopener');
    return { data: null, embedded: true };
  }
  const supabase = await getSupabase();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/index.html`,
      // 로그아웃 뒤 다시 로그인하면 구글이 마지막 계정으로 바로 넘기던 것 — 늘 계정 선택 화면을 띄운다(2026-12-31 소장님)
      queryParams: { prompt: 'select_account' },
      // 같은 탭에서 리다이렉트 (삼성 인터넷, 앱 내장 브라우저 호환성 향상)
      skipBrowserRedirect: false
    }
  });
  
  if (error) throw error;
  return data;
}

/**
 * 로그아웃
 */
export async function signOut() {
  const supabase = await getSupabase();
  invalidateProfileCache();
  profileLoadPromise = null;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/**
 * 프로필 자동 생성 (profiles가 없을 때)
 */
async function createProfileIfMissing(user) {
  try {
    const supabase = await getSupabase();
    console.log('[Auth] Creating missing profile for user:', user.id, user.email);
    
    // RLS 정책 수정 후 직접 INSERT 시도
    const { data, error } = await supabase
      .from('profiles')
      .insert({
        id: user.id,
        email: user.email,
        name: user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || '',
        avatar_url: user.user_metadata?.avatar_url || null,
        status: 'pending',
        role: 'user'
      })
      .select()
      .single();

    if (error) {
      console.error('[Auth] Failed to create profile:', error);
      console.error('[Auth] Error code:', error.code);
      console.error('[Auth] Error hint:', error.hint);
      console.error('[Auth] Error details:', JSON.stringify(error, null, 2));
      
      // 이미 존재하는 경우 다시 조회 시도
      if (error.code === '23505') { // unique_violation
        console.log('[Auth] Profile already exists, fetching...');
        const { data: existing, error: fetchError } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .single();
        
        if (!fetchError && existing) {
          console.log('[Auth] Found existing profile:', existing);
          return existing;
        }
      }
      
      // RLS 정책 문제일 수 있음 - 트리거가 생성할 때까지 짧게 대기 (300ms)
      console.warn('[Auth] Profile creation failed, waiting for trigger...');
      await new Promise(resolve => setTimeout(resolve, 300));
      
      const { data: retryData, error: retryError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();
      
      if (!retryError && retryData) {
        console.log('[Auth] Profile found after retry (created by trigger):', retryData);
        return retryData;
      }
      
      return null;
    }

    console.log('[Auth] Profile created successfully:', data);
    return data;
  } catch (err) {
    console.error('[Auth] Exception creating profile:', err);
    return null;
  }
}

/**
 * 현재 사용자 프로필 조회 (승인 상태 포함)
 * 프로필이 없으면 자동 생성 시도
 */
export async function getCurrentProfile({ fresh = false } = {}) {
  // 세션 캐시가 살아 있으면 서버에 묻지 않는다 (fresh: true 로 강제 재조회)
  if (!fresh && cachedProfile && Date.now() - cachedAt < PROFILE_CACHE_MS) {
    return cachedProfile;
  }
  // Keep a longer timeout so brief Supabase delays do not look like logout.
  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('getCurrentProfile timeout')), PROFILE_TIMEOUT_MS);
  });

  try {
    if (!profileLoadPromise) {
      profileLoadPromise = (async () => {
      const supabase = await getSupabase();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      
      if (userError) {
        console.warn('getUser error:', userError);
        return null;
      }
      
      if (!user) {
        console.log('No user logged in');
        return null;
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();

      if (error) {
        // 프로필이 없을 때 자동 생성 시도
        if (error.code === 'PGRST116') {
          console.log('[Auth] Profile not found (PGRST116), attempting to create...');
          console.log('[Auth] User info:', { id: user.id, email: user.email });
          
          // 빠른 생성 시도 (대기 시간 최소화)
          const newProfile = await createProfileIfMissing(user);
          if (newProfile) {
            console.log('[Auth] Profile created/found:', newProfile);
            return newProfile;
          }
          
          // 트리거가 생성했을 수 있으므로 빠른 재조회 (300ms로 단축)
          console.log('[Auth] Quick retry for trigger-created profile...');
          await new Promise(resolve => setTimeout(resolve, 300));
          
          const { data: retryData, error: retryError } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', user.id)
            .single();
          
          if (!retryError && retryData) {
            console.log('[Auth] Profile found on retry:', retryData);
            return retryData;
          }
          
          // 최종 실패 - null 반환하여 로그인 화면 표시
          console.warn('[Auth] Profile not found after attempts, returning null');
          return null;
        }
        console.error('getCurrentProfile error:', error);
        return null;
      }
      
        return data;
      })().finally(() => {
        profileLoadPromise = null;
      });
    }

    // 타임아웃과 프로필 조회 중 먼저 완료되는 것 반환
    const profile = await Promise.race([profileLoadPromise, timeoutPromise]);
    if (profile) {
      cachedProfile = profile;
      cachedAt = Date.now();
    }
    return profile;
  } catch (error) {
    if (error.message === 'getCurrentProfile timeout') {
      console.warn('[Auth] getCurrentProfile timeout, returning null');
      return cachedProfile;
    }
    console.error('getCurrentProfile exception:', error);
    return null;
  }
}

/**
 * 승인된 사용자인지 확인 (만료일 포함)
 */
export async function isApprovedUser() {
  const profile = await getCurrentProfile();
  if (!profile || profile.status !== 'approved') {
    return false;
  }
  
  // 만료일 체크
  if (profile.expires_at) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiryDate = new Date(profile.expires_at);
    if (expiryDate < today) {
      return false; // 만료됨
    }
  }
  
  return true;
}

/**
 * 관리자인지 확인
 */
export async function isAdmin() {
  const profile = await getCurrentProfile();
  const isAdminResult = profile?.role === 'admin';
  console.log('[Auth] isAdmin check:', { 
    userId: profile?.id, 
    role: profile?.role, 
    isAdmin: isAdminResult 
  });
  return isAdminResult;
}
