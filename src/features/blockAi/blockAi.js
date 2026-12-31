// 9블록 AI 추천(의미 한 줄·올해 목표·이번 달 실천계획) — 클라이언트 (서버: supabase/functions/ai-block-suggest)
// 후보만 받아 보여 주고, 고르면 입력칸에 채운다. 저장은 사람이 「저장」을 눌러야 한다.
import { supabase } from '../../config/supabase.js';
import { noteAiDaily } from '../../utils/aiQuota.js';

/** @returns {Promise<{ok:true, suggestions:string[], remaining:number|null, used:number|null, review:boolean, feedback:string, items:{line:string,replaces:string}[]} | {ok:false, reason:'limit'|'soon'|'login'|'fail', message:string}>} */
export async function suggestMeaning(args) { return suggest({ kind: 'meaning', ...args }); }

/** kind: meaning(의미 한 줄) | goal(올해 목표) | plan(이번 달 실천계획) — 하루 10번은 모든 AI 기능을 합쳐 센다(2026-12-21) */
export async function suggest({ kind = 'meaning', domain, keyword, meaning = '', goal = '', month = '', year = null, draft = '' }) {
  const r = await call({ kind, domain, keyword, meaning, goal, month, year, draft }); // draft: 써 둔 글 — 있으면 평가하고 다듬은 안
  if (!r.ok) return r;
  const { body } = r;
  if (!Array.isArray(body.suggestions) || !body.suggestions.length) return failed(body);
  noteAiDaily(body); // 「AI · 오늘 n번 남았어요」
  return { ok: true, suggestions: body.suggestions, remaining: body.remaining ?? null, used: body.used ?? null, review: !!body.review, feedback: body.feedback || '', items: Array.isArray(body.items) ? body.items : [] };
}

/**
 * 한 화면의 칸들(최대 3)을 한 번에 — 하루 횟수는 한 번으로 센다(2026-12-31 소장님).
 * @returns {Promise<{ok:true, results:({suggestions:string[], items:object[], feedback:string, review:boolean}|null)[]} | {ok:false, reason:string, message:string}>} 못 만든 칸은 null
 */
export async function suggestCells({ kind, year, month, cells }) {
  const r = await call({ kind, year, month, cells });
  if (!r.ok) return r;
  if (!Array.isArray(r.body.results)) return failed(r.body);
  noteAiDaily(r.body);
  return { ok: true, results: r.body.results };
}

const failed = (body) => ({ ok: false, reason: 'fail', message: body?.message || '지금은 추천을 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.' });

async function call(payload) {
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
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, reason: 'fail', message: '인터넷 연결을 확인해 주세요.' };
  }
  const body = await r.json().catch(() => ({}));
  if (r.ok) return { ok: true, body };
  if (r.status === 429) return { ok: false, reason: 'limit', message: body.message || '오늘 AI 추천을 다 썼습니다. 내일 다시 써 보세요.' };
  if (r.status === 404) return { ok: false, reason: 'soon', message: 'AI 추천은 곧 열립니다.' };
  return failed(body);
}
