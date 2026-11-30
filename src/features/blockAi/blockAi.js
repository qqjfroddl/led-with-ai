// 9블록 「의미 한 줄」 AI 추천 — 클라이언트 (서버: supabase/functions/ai-block-suggest)
// 후보만 받아 보여 주고, 고르면 입력칸에 채운다. 저장은 사람이 「저장」을 눌러야 한다.
import { supabase } from '../../config/supabase.js';

/** @returns {Promise<{ok:true, suggestions:string[], remaining:number} | {ok:false, reason:'limit'|'soon'|'login'|'fail', message:string}>} */
export async function suggestMeaning({ domain, keyword, meaning = '' }) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) return { ok: false, reason: 'login', message: '로그인이 필요합니다.' };
  const url = window.SUPABASE_CONFIG?.url || supabase.supabaseUrl;
  const key = window.SUPABASE_CONFIG?.anonKey || supabase.supabaseKey;
  let r;
  try {
    r = await fetch(`${url}/functions/v1/ai-block-suggest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: key },
      body: JSON.stringify({ domain, keyword, meaning }),
    });
  } catch {
    return { ok: false, reason: 'fail', message: '인터넷 연결을 확인해 주세요.' };
  }
  const body = await r.json().catch(() => ({}));
  if (r.ok && Array.isArray(body.suggestions) && body.suggestions.length) return { ok: true, suggestions: body.suggestions, remaining: body.remaining ?? null };
  if (r.status === 429) return { ok: false, reason: 'limit', message: body.message || '오늘 AI 추천을 다 썼습니다. 내일 다시 써 보세요.' };
  if (r.status === 404) return { ok: false, reason: 'soon', message: 'AI 추천은 곧 열립니다.' };
  return { ok: false, reason: 'fail', message: body.message || '지금은 추천을 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.' };
}
