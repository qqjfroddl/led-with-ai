// Supabase Edge Function: 9블록 AI 추천 (인생관리 2.0, 2026-11-30)
// kind: meaning(의미 한 줄 — 모습·이유·사람형) | goal(올해 목표) | plan(이번 달 실천계획 행동). 후보 3개만 돌려주고 저장은 사람이 한다.
// 문장 기준: 세중 회신 2026-11-30(책 Ch04 영역 질문 · 브랜드 금지어). 하루 10회 상한(ai_usage_counters scope='block_suggest').
// 배포: Supabase 대시보드 › Edge Functions(또는 `supabase functions deploy ai-block-suggest`). 비밀: GEMINI_API_KEY(기존)
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash';
const GEMINI_FALLBACK_MODEL = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-2.5-flash-lite'; // 2.0-flash는 내려감(2026-11-30 404 확인)
const PROMPT_VERSION = 'block_suggest_v4';
const DAILY_LIMIT = 10;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info, apikey',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...corsHeaders } });

// ━━━━━━━━━━━━━━ 순수 규칙(테스트 대상 — tests/block-suggest.test.js가 이 구간을 그대로 읽는다) ━━━━━━━━━━━━━━
// @rules-start
const DOMAINS = {
  self_dev: { label: '자기계발', q: '나는 어떤 사람으로 성장하고 싶은가?' },
  relationship: { label: '가족·관계', q: '후회하지 않으려면, 나는 누구와 어떤 추억을 쌓아야 하는가?' },
  work_finance: { label: '업무·재정', q: '일과 돈에서 궁극적으로 원하는 모습은 무엇인가?' },
};
// 프롬프트에 넣는 결 예시(세중 회신). 모델이 그대로 베끼면 걸러 낸다
const EXAMPLE_SETS = [
  { domain: '자기계발', keyword: '건강', lines: ['오후에도 지치지 않고 하루를 끝까지 쓰는 몸', '하고 싶은 일을 몸 때문에 미루지 않도록', '오래도록 내 발로 걷고 싶은 곳에 가는 나'] },
  { domain: '가족·관계', keyword: '벚꽃 사진', lines: ['해마다 한 장씩 쌓이는 우리 가족의 기록', '지나고 나서 꺼내 볼 봄날이 남도록', '가족과 같은 자리에서 맞는 해마다의 봄'] },
  { domain: '업무·재정', keyword: '저축', lines: ['돈 걱정 대신 하고 싶은 일을 고를 수 있는 여유', '건강한 재정으로 흔들리지 않는 일상을 지키기 위해', '가족과 나에게 숨 쉴 틈을 주는 든든함'] },
];
const EXAMPLES = EXAMPLE_SETS.flatMap((x) => x.lines);
/** 사용자 키워드와 겹치지 않는 결 예시 두 묶음 — 같은 키워드면 모델이 예시를 베낀다(2026-11-30 실측) */
function examplesFor(keyword: string) {
  const k = keyword.replace(/\s/g, '');
  return EXAMPLE_SETS.filter((x) => !k.includes(x.keyword.replace(/\s/g, '')) && !x.keyword.replace(/\s/g, '').includes(k)).slice(0, 2);
}
const BANNED = ['갓생', '미라클모닝', '최적화', '챌린지', '시간 관리', '시간관리', '뒤처지', '도태', '살아남', '완벽한', '최고의', '점수', '달성률', '순위', '부자', '대박', '경제적 자유'];

function cleanInput(s: unknown, max: number) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function buildPrompt(domain: string, keyword: string, meaning: string) {
  const d = (DOMAINS as any)[domain] || DOMAINS.self_dev;
  const money = domain === 'work_finance' ? '\n- 재정·돈에 관한 문장에는 「건강하게」 결을 지킨다(부·대박·경제적 자유 같은 말 금지).' : '';
  return `사용자가 「${d.label}」 영역의 관심 키워드로 「${keyword}」를 적었다.${meaning ? ` 지금 적어 둔 한 줄: 「${meaning}」(참고만, 그대로 반복하지 말 것).` : ''}
이 관심이 왜 중요한지를 담은 「의미 한 줄」 후보 3개를 만든다.
기준 질문: "이 관심이 나에게 왜 중요한가?" + "${d.q}"

규칙
- 한국어 한 줄, 15~30자 안팎. 명사형 「~하는 ○○」(상태·모습)를 기본으로.
- 3개는 결을 달리한다: ① 모습형(그 관심이 잘 된 나의 상태) ② 이유형(「~하도록」「~이 남도록」처럼 왜 소중한가) ③ 사람형(누구와·누구에게).
- 「~을 지킨다」 같은 다짐형은 많아야 1개. 「~하자/~해라/~해야 한다」 명령·당위 금지.
- 숫자·기한 금지(그건 올해 목표의 몫).
- 키워드에 없는 가족 구성(배우자·자녀·부모)을 지어내지 않는다. 사람형은 키워드에 사람이 없으면 「곁의 사람」「소중한 사람」처럼 열어 둔다.
- 금지어: 갓생, 미라클모닝, 최적화, 루틴 챌린지, 시간 관리, 뒤처지지 않으려면, 도태, 살아남기, 완벽한, 최고의, 점수, 달성률, 순위.${money}
- 신앙 어휘는 키워드에 있을 때만 그 말을 따른다.
- 훈계·설교 톤, 영어, 이모지, 느낌표 금지.

결 예시(다른 키워드의 예 — 문장을 가져다 쓰지 말고 결만 참고해, 「${keyword}」로 새로 쓴다):
${examplesFor(keyword).map((x) => `- ${x.domain} · ${x.keyword}: ${JSON.stringify(x.lines)}`).join('\n')}

JSON 배열(문자열 3개)로만 답한다.`;
}

const KINDS = ['meaning', 'goal', 'plan'];
const COMMON_RULES = `- 키워드에 없는 가족 구성(배우자·자녀·부모)을 지어내지 않는다.
- 금지어: 갓생, 미라클모닝, 최적화, 루틴 챌린지, 시간 관리, 뒤처지지 않으려면, 도태, 살아남기, 완벽한, 최고의, 점수, 달성률, 순위.
- 훈계·설교 톤, 영어, 이모지, 느낌표 금지. JSON 배열(문자열 3개)로만 답한다.`;

/** ② 올해 목표 후보 — 책 Ch05: SMART로 다듬되 「시작되는 크기」, 블록당 하나 */
function buildGoalPrompt(domain: string, keyword: string, meaning: string, year: number) {
  const d = (DOMAINS as any)[domain] || DOMAINS.self_dev;
  const money = domain === 'work_finance' ? '\n- 돈에 관한 목표는 「건강하게」 결(부·대박·경제적 자유 금지).' : '';
  return `「${d.label}」 영역의 관심 블록 「${keyword}」${meaning ? `(의미: ${meaning})` : ''}에서 ${year}년에 집중할 「올해 목표」 후보 3개를 만든다.
규칙
- 한 문장, 15~45자. 무엇을 얼마나(횟수·양) 또는 언제까지가 드러나게(구체적·잴 수 있게).
- 작게 시작할 수 있는 크기로. 야심 찬 목표보다 「이번 주에 바로 시작되는」 목표가 낫다.
- 3개는 크기를 달리한다: ① 가장 작게 시작하는 안 ② 보통 ③ 조금 도전하는 안(그래도 현실적으로).
- 「~하기」 또는 「~한다」로 끝낸다.${money}
${COMMON_RULES}`;
}

/** ③ 이번 달 실천계획 후보 — 책 Ch06 「Thing → Action」: 오늘 저녁 당장 할 수 있는 행동 */
function buildPlanPrompt(domain: string, keyword: string, goal: string, month: string) {
  const d = (DOMAINS as any)[domain] || DOMAINS.self_dev;
  return `「${d.label}」 영역의 관심 블록 「${keyword}」의 올해 목표는 「${goal || '(아직 없음)'}」이다. ${month} 한 달 동안 할 실천 행동 후보 3개를 만든다.
규칙
- 행동 한 줄, 10~35자. 「오늘 저녁에 당장 할 수 있는 일」 수준의 구체적 행동(Thing이 아니라 Action).
- 언제·얼마나가 드러나면 좋다(예: 「점심 뒤 15분 걷기」). 「~하기」로 끝낸다.
- 3개는 서로 다른 행동으로. 목표 문장을 그대로 되풀이하지 않는다.
${COMMON_RULES}`;
}

/** 모델 응답 → 후보 3개까지. 금지어·숫자·너무 짧거나 긴 것·중복·문장부호 꾸밈을 걸러 낸다 */
function cleanSuggestions(raw: unknown, kind = 'meaning') {
  const [min, max] = kind === 'goal' ? [8, 70] : kind === 'plan' ? [5, 60] : [6, 45];
  let arr: unknown = raw;
  if (typeof raw === 'string') {
    const m = raw.replace(/```json|```/g, '').match(/\[[\s\S]*\]/);
    try { arr = m ? JSON.parse(m[0]) : []; } catch { arr = []; }
  }
  if (!Array.isArray(arr)) arr = (arr as any)?.suggestions || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of arr as unknown[]) {
    const s = String(x ?? '').replace(/^[\s"'「『\-•\d.)]+|[\s"'」』!.]+$/g, '').replace(/\s+/g, ' ').trim();
    if (s.length < min || s.length > max) continue;
    if (kind === 'meaning' && /\d/.test(s)) continue; // 숫자·기한은 목표·계획의 몫
    if (BANNED.some((w) => s.includes(w))) continue;
    if (/[!🀀-🫿]/u.test(s)) continue;
    if (seen.has(s) || EXAMPLES.includes(s)) continue;
    seen.add(s); out.push(s);
    if (out.length === 3) break;
  }
  return out;
}

/** 서울 기준 오늘 'YYYY-MM-DD' — 하루 상한을 세는 열쇠 */
function seoulDay(now: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
// @rules-end

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return reply(401, { error: 'Authorization header required' });
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return reply(401, { error: 'Unauthorized' });

    const { data: profile } = await supabase.from('profiles').select('status, expires_at, role').eq('id', user.id).single();
    if (profile?.status !== 'approved') return reply(403, { error: 'User not approved' });
    const day = seoulDay(new Date());
    if (profile.expires_at && profile.expires_at < day) return reply(403, { error: 'User subscription expired' });

    const body = await req.json().catch(() => ({}));
    const domain = String(body.domain || '');
    const kind = KINDS.includes(body.kind) ? body.kind : 'meaning';
    const keyword = cleanInput(body.keyword, 40);
    const meaning = cleanInput(body.meaning, 120);
    const goal = cleanInput(body.goal, 300);
    const month = cleanInput(body.month, 20) || day.slice(0, 7);
    const year = Number(body.year) || Number(day.slice(0, 4));
    if (!(domain in DOMAINS)) return reply(400, { error: 'domain must be self_dev | relationship | work_finance' });
    if (!keyword) return reply(400, { error: 'keyword is required' });

    // 하루 상한 — 성공한 추천만 센다
    const { data: counter } = await supabase.from('ai_usage_counters').select('count')
      .eq('user_id', user.id).eq('scope', 'block_suggest').eq('period_key', day).maybeSingle();
    const used = counter?.count || 0;
    // 관리자(소장님)는 상한 없이 — 횟수는 그대로 세어 실사용량을 본다(2026-11-30 소장님 지시)
    const unlimited = profile.role === 'admin';
    if (!unlimited && used >= DAILY_LIMIT) return reply(429, { error: 'daily_limit', limit: DAILY_LIMIT, used, message: `오늘 AI 추천은 ${DAILY_LIMIT}번까지입니다. 내일 다시 써 보세요.` });

    const prompt = kind === 'goal' ? buildGoalPrompt(domain, keyword, meaning, year)
      : kind === 'plan' ? buildPlanPrompt(domain, keyword, goal, month)
      : buildPrompt(domain, keyword, meaning);
    const systemInstruction = '당신은 「인생관리시스템」 책의 9블록 작성을 돕는 조용한 글쓰기 도우미입니다. 사용자의 관심을 사용자의 말로 이어 줍니다. JSON 배열로만 답합니다.';
    let suggestions: string[] = [];
    let usedModel = GEMINI_MODEL;
    let lastErr = '';
    for (const model of [GEMINI_MODEL, GEMINI_FALLBACK_MODEL]) {
      for (let attempt = 0; attempt < 2 && suggestions.length < 2; attempt++) {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.9, maxOutputTokens: 600, responseMimeType: 'application/json', thinkingConfig: model.includes('2.5') ? { thinkingBudget: 0 } : undefined },
          }),
        });
        if (!r.ok) { lastErr = `${model} ${r.status}`; if (r.status === 429 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 600 * (attempt + 1))); continue; } break; }
        const data = await r.json();
        suggestions = cleanSuggestions(data.candidates?.[0]?.content?.parts?.[0]?.text || '', kind);
        usedModel = model;
      }
      if (suggestions.length >= 2) break;
    }
    if (suggestions.length < 2) return reply(502, { error: 'ai_failed', message: '지금은 추천을 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.', detail: lastErr });

    await supabase.from('ai_usage_counters').upsert(
      { user_id: user.id, scope: 'block_suggest', period_key: day, count: used + 1 },
      { onConflict: 'user_id,scope,period_key' },
    );
    return reply(200, { success: true, kind, suggestions, remaining: unlimited ? null : DAILY_LIMIT - used - 1, used: used + 1, model: usedModel, prompt_version: PROMPT_VERSION });
  } catch (e) {
    console.error('[ai-block-suggest]', e);
    return reply(500, { error: 'Internal server error' });
  }
});
