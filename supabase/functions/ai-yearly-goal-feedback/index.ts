// Supabase Edge Function: AI 연간 목표 피드백 생성
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
// 2026-12-22 모델 교체(소장님 「모델 교체 하자」): 구글이 2.5-flash·2.5-flash-lite를 새 사용자에게 닫음 → 3.5 계열로.
// 기본 3.5-flash-lite(생각 없이 5~9초, 시험 18회 실패 0), 막히면 3.5-flash. 바꾸려면 비밀값 GEMINI_MODEL·GEMINI_FALLBACK_MODEL만 넣으면 된다(재배포 불필요).
const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODEL = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash';
const PROMPT_VERSION = 'yearly_goal_feedback_v3'; // v3: 줄바꿈은 \\n으로(2026-12-22 새 모델이 문자열 안 개행으로 JSON을 깨뜨림)

interface RequestBody {
  year: number;
  self_dev: string;
  relationship: string;
  work_finance: string;
}

// CORS 헤더 헬퍼 함수
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info, apikey',
};

// @daily-cap-start — 하루 AI 공용 상한(2026-12-21 소장님): 모든 AI 기능을 합쳐 한 사람 하루 10번, 관리자는 제한 없음(횟수는 셈).
// 관리자 페이지 스위치(app_settings ai_daily_cap.on=false)로 끄면 모두 제한 없음 — 교육 중용.
// 대시보드에서 함수별로 배포하므로 _shared 대신 6개 함수에 같은 블록을 둔다 — tests/ai-daily-cap.test.js가 여섯 벌이 같은지 검사한다.
const AI_DAILY_LIMIT = 10;
const AI_DAILY_SCOPE = 'ai_daily'; // ai_usage_counters.period_key = 서울 날짜 YYYY-MM-DD
function aiSeoulDay(d: Date = new Date()): string { return new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10); }
async function aiDailyRead(supabase: any, userId: string, day: string): Promise<number> {
  const { data } = await supabase.from('ai_usage_counters').select('count')
    .eq('user_id', userId).eq('scope', AI_DAILY_SCOPE).eq('period_key', day).maybeSingle();
  return data?.count || 0;
}
/** AI를 부르기 전에: 다 썼으면 blocked */
async function aiDailyCheck(supabase: any, userId: string) {
  const day = aiSeoulDay();
  const [used, prof, setting] = await Promise.all([
    aiDailyRead(supabase, userId, day),
    supabase.from('profiles').select('role').eq('id', userId).maybeSingle(),
    supabase.from('app_settings').select('value').eq('key', 'ai_daily_cap').maybeSingle(), // 관리자 스위치(교육 중 끄기)
  ]);
  const admin = prof?.data?.role === 'admin';
  const capOn = setting?.data?.value?.on !== false; // 못 읽거나 행이 없으면 제한을 건다(안전 쪽)
  const unlimited = admin || !capOn;
  const mode = admin ? 'admin' : capOn ? 'capped' : 'open';
  return { day, used, unlimited, mode, blocked: !unlimited && used >= AI_DAILY_LIMIT };
}
/** AI가 성공한 뒤에만 한 번 센다 — 응답에 그대로 싣는 값 */
async function aiDailyTake(supabase: any, userId: string, cap: { day: string; unlimited: boolean; mode?: string }) {
  const used = (await aiDailyRead(supabase, userId, cap.day)) + 1; // 그 사이 다른 기기에서 쓴 것까지 다시 읽어 센다
  await supabase.from('ai_usage_counters').upsert(
    { user_id: userId, scope: AI_DAILY_SCOPE, period_key: cap.day, count: used },
    { onConflict: 'user_id,scope,period_key' },
  );
  return { limit: AI_DAILY_LIMIT, used, remaining: cap.unlimited ? null : Math.max(0, AI_DAILY_LIMIT - used), mode: cap.mode || 'capped' };
}
function aiDailyBlocked(cap: { used: number }, headers: Record<string, string>) {
  return new Response(JSON.stringify({
    error: 'daily_limit', limit: AI_DAILY_LIMIT, used: cap.used, remaining: 0,
    message: `오늘 AI는 ${AI_DAILY_LIMIT}번까지 쓸 수 있어요. 내일 다시 써 보세요.`,
  }), { status: 429, headers: { 'Content-Type': 'application/json', ...headers } });
}
// @daily-cap-end

/**
 * 「생각」 설정 — 생각 토큰도 maxOutputTokens 안에서 나가므로, 켜 두면 답이 중간에 잘린다(3.5-flash 실측: 600 한도에서 생각 575 → 답 21토큰).
 * 2.5는 thinkingBudget, 3.x는 thinkingLevel(3.x에 thinkingBudget 0을 주면 400 오류).
 */
function thinkingFor(model: string, level: 'minimal' | 'low') {
  if (model.includes('2.5')) return level === 'minimal' ? { thinkingBudget: 0 } : undefined;
  if (/gemini-[3-9]/.test(model)) return { thinkingLevel: level };
  return undefined;
}

/** 응답 글자 — 생각 조각(thought)은 빼고 이어 붙인다 */
function geminiText(data: any): string {
  return (data?.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('');
}

/**
 * JSON 문자열 안의 날 줄바꿈·탭을 \\n·\\t로 바꾼다 — 모델이 「"1. …(개행)2. …"」처럼 문자열 안에 실제 개행을 넣으면 JSON.parse가 깨진다
 * (2026-12-22 3.5-flash-lite 실측: 연간목표 피드백 「Bad control character in string literal」). 따옴표 안에서만 바꾸고, \\" 이스케이프는 건드리지 않는다
 */
function escapeRawNewlinesInJsonStrings(text: string): string {
  let out = '', inStr = false, esc = false;
  for (const ch of text) {
    if (inStr) {
      if (esc) { esc = false; out += ch; continue; }
      if (ch === '\\') { esc = true; out += ch; continue; }
      if (ch === '"') { inStr = false; out += ch; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') continue;
      if (ch === '\t') { out += '\\t'; continue; }
      out += ch;
    } else { if (ch === '"') inStr = true; out += ch; }
  }
  return out;
}

serve(async (req) => {
  try {
    // CORS 헤더
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        headers: corsHeaders,
      });
    }

    // 인증 확인
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Authorization header required' }),
        { status: 401, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // Supabase 클라이언트 생성
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    // 사용자 확인
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // 승인 사용자 확인
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('status, expires_at')
      .eq('id', user.id)
      .single();

    if (profileError || profile?.status !== 'approved') {
      return new Response(
        JSON.stringify({ error: 'User not approved' }),
        { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // 만료일 체크
    if (profile.expires_at) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const expiryDate = new Date(profile.expires_at);
      if (expiryDate < today) {
        return new Response(
          JSON.stringify({ error: 'User subscription expired' }),
          { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }
    }

    // 하루 AI 상한(모든 AI 합쳐 10번) — 다 썼으면 AI를 부르지 않는다
    const aiCap = await aiDailyCheck(supabase, user.id);
    if (aiCap.blocked) return aiDailyBlocked(aiCap, corsHeaders);

    // 요청 본문 파싱
    const body: RequestBody = await req.json();
    const { year, self_dev, relationship, work_finance } = body;

    if (!year) {
      return new Response(
        JSON.stringify({ error: 'year is required' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // 입력값 검증 (최소 1개 영역에 내용이 있어야 함)
    if (!self_dev && !relationship && !work_finance) {
      return new Response(
        JSON.stringify({ error: 'At least one goal field must be provided' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // AI 프롬프트 생성
    const prompt = generateFeedbackPrompt(year, self_dev, relationship, work_finance);

    // Gemini API 호출
    if (!GEMINI_API_KEY) {
      return new Response(
        JSON.stringify({ error: 'Gemini API key not configured' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const systemInstruction = '당신은 사용자의 연간 목표를 SMART 기준에 맞춰 개선 제안을 하는 AI 코치입니다. 한국어로 답변하세요. JSON 형식으로만 응답하세요.';

    // Gemini API 요청 본문을 모델에 맞게 구성하는 헬퍼
    function buildRequestBody(model: string) {
      const body: any = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 4000,
          responseMimeType: 'application/json',
        },
      };
      // 시스템 지시는 모든 현행 Gemini 모델이 받는다(옛 분기는 2.0 이전 모델용)
      body.systemInstruction = { parts: [{ text: systemInstruction }] };
      const thinking = thinkingFor(model, 'low');
      if (thinking) body.generationConfig.thinkingConfig = thinking;
      return body;
    }

    // 재시도 + 폴백 모델로 Gemini API 호출
    async function callGeminiWithRetry(): Promise<{ data: any; model: string }> {
      const modelsToTry = [GEMINI_MODEL, GEMINI_FALLBACK_MODEL];
      const maxRetries = 2;

      for (const model of modelsToTry) {
        for (let attempt = 0; attempt < maxRetries; attempt++) {
          if (attempt > 0 || model !== GEMINI_MODEL) {
            const delay = Math.min(1000 * Math.pow(2, attempt), 2000);
            console.log(`Retrying with ${model} (attempt ${attempt + 1}) after ${delay}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
          }

          const requestBody = buildRequestBody(model);
          const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(requestBody),
            }
          );

          if (response.ok) {
            return { data: await response.json(), model };
          }

          const status = response.status;
          if (status !== 503 && status !== 429) {
            const errorData = await response.json().catch(() => ({ message: 'Unknown error' }));
            throw { errorData, status };
          }
          console.warn(`Gemini API ${status} with model ${model}, attempt ${attempt + 1}/${maxRetries}`);
        }
        console.warn(`All retries exhausted for model ${model}, trying fallback...`);
      }

      throw {
        errorData: {
          error: {
            code: 503,
            message: 'AI 서버가 일시적으로 과부하 상태입니다. 잠시 후 다시 시도해주세요.',
            status: 'UNAVAILABLE',
          },
        },
        status: 503,
      };
    }

    let geminiData: any;
    let usedModel: string;
    try {
      const result = await callGeminiWithRetry();
      geminiData = result.data;
      usedModel = result.model;
      if (usedModel !== GEMINI_MODEL) {
        console.log(`Used fallback model: ${usedModel} (primary: ${GEMINI_MODEL})`);
      }
    } catch (err: any) {
      console.error('Gemini API error after retries:', err.errorData);
      const errorMessage = err.errorData?.error?.message || err.errorData?.message || 'Unknown error';
      return new Response(
        JSON.stringify({
          error: 'AI generation failed',
          message: errorMessage,
          details: err.errorData,
        }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    let feedbackText = geminiText(geminiData);

    // JSON 파싱 시도
    let feedback: any;
    try {
      // 코드 블록 제거
      feedbackText = feedbackText.replace(/```json\n?/gi, '').replace(/```\n?/g, '').trim();
      
      // JSON 객체 추출 (더 강력한 정규식 사용)
      const jsonMatch = feedbackText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        feedbackText = jsonMatch[0];
      }
      feedbackText = escapeRawNewlinesInJsonStrings(feedbackText);
      
      // JSON 파싱
      feedback = JSON.parse(feedbackText);
      
      console.log('[AI Yearly Goal Feedback] Successfully parsed JSON:', Object.keys(feedback));
    } catch (parseError) {
      console.error('[AI Yearly Goal Feedback] JSON parse error:', parseError);
      console.error('[AI Yearly Goal Feedback] Raw response length:', feedbackText.length);
      console.error('[AI Yearly Goal Feedback] Raw response preview (first 1000 chars):', feedbackText.substring(0, 1000));
      console.error('[AI Yearly Goal Feedback] Raw response preview (last 500 chars):', feedbackText.substring(Math.max(0, feedbackText.length - 500)));
      
      return new Response(
        JSON.stringify({ 
          error: 'Failed to parse AI response as JSON',
          details: parseError instanceof Error ? parseError.message : String(parseError)
        }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // 피드백 형식 검증 및 변환
    const formattedFeedback = {
      self_dev: feedback.self_dev || feedback.selfDev || self_dev || '',
      relationship: feedback.relationship || relationship || '',
      work_finance: feedback.work_finance || feedback.workFinance || work_finance || '',
    };

    // 사용량 카운터 증가 (통계용, 제한 없음)
    const today = new Date();
    const monthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const { data: counter } = await supabase
      .from('ai_usage_counters')
      .select('count')
      .eq('user_id', user.id)
      .eq('scope', 'yearly_goal_feedback')
      .eq('period_key', monthKey)
      .maybeSingle();

    const currentCount = counter?.count || 0;
    await supabase
      .from('ai_usage_counters')
      .upsert(
        {
          user_id: user.id,
          scope: 'yearly_goal_feedback',
          period_key: monthKey,
          count: currentCount + 1,
        },
        { onConflict: 'user_id,scope,period_key' }
      );

    // 성공 응답 (DB 저장 없이 피드백만 반환)
    const aiDaily = await aiDailyTake(supabase, user.id, aiCap);

    return new Response(
      JSON.stringify({
        success: true,
        ai_daily: aiDaily,
        year,
        feedback: formattedFeedback,
        model: usedModel,
        prompt_version: PROMPT_VERSION,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          ...corsHeaders,
        },
      }
    );
  } catch (error) {
    console.error('Edge function error:', error);
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error ? error.stack : undefined;

    return new Response(
      JSON.stringify({
        error: 'Internal server error',
        message: errorMessage,
        stack: errorStack,
      }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
    );
  }
});

/**
 * AI 피드백 프롬프트 생성
 */
function generateFeedbackPrompt(year: number, selfDev: string, relationship: string, workFinance: string) {
  return `사용자가 작성한 ${year}년 연간 목표를 SMART 기준에 맞춰 개선 제안해주세요.

## 사용자가 작성한 연간 목표

### 자기계발
${selfDev || '(작성되지 않음)'}

### 가족/관계
${relationship || '(작성되지 않음)'}

### 업무/재정
${workFinance || '(작성되지 않음)'}

---
## SMART 기준 설명

- **Specific (구체적)**: 모호하지 않고 명확하게 무엇을 할지 정의
- **Measurable (측정 가능)**: 숫자나 기준으로 달성 여부를 측정할 수 있어야 함
- **Achievable (달성 가능)**: 현실적이고 달성 가능한 수준
- **Relevant (관련성)**: 사용자의 상황과 관련성이 있어야 함
- **Time-bound (시간 제한)**: 언제까지 달성할지 명확

## 개선 제안 요구사항

1. **번호 리스트 형식**: 여러 목표가 있을 경우 번호(1., 2., 3. 등)로 구분하고 각 항목을 줄바꿈(\\n)으로 구분. 목표가 하나만 있는 경우에도 번호(1.)를 붙여서 작성.
2. **SMART 기준 충족**: 위 5가지 기준을 모두 잘 충족하도록 개선
3. **원본 의도 유지**: 사용자가 의도한 내용은 최대한 유지하면서 구체화
4. **측정 가능한 수치 포함**: 모호한 표현을 구체적인 숫자나 명확한 기준으로 개선하여 달성 여부를 객관적으로 측정할 수 있도록 작성
5. **반복되는 날짜 표현 제거**: 이는 ${year}년 연간 목표이므로 연도는 이미 명확합니다. "${year}년 12월 말까지", "올해 안에", "12월 말까지" 같은 반복되는 날짜/기간 표현은 모두 제거하고 핵심 목표만 작성하세요.
6. **달성 가능한 수준**: 너무 과도하지 않게 현실적인 목표로 제안
7. **빈 항목 처리**: 작성되지 않은 항목은 그대로 빈 문자열로 반환

## 출력 형식

다음 JSON 형식으로만 응답하세요 (각 필드는 번호 리스트 형식):

{
  "self_dev": "1. 첫 번째 자기계발 목표\n2. 두 번째 자기계발 목표",
  "relationship": "1. 첫 번째 가족/관계 목표",
  "work_finance": "1. 첫 번째 업무/재정 목표\n2. 두 번째 업무/재정 목표"
}

**JSON 형식 주의사항:**
- 각 필드 값은 문자열이며, 여러 목표가 있을 경우 번호(1., 2., 3. 등)로 시작하는 각 목표를 줄바꿈(\\n)으로 구분하여 작성하세요
- 목표가 하나만 있는 경우에도 번호(1.)로 시작하세요
- JSON 문자열 안의 줄바꿈은 반드시 \\n으로 이스케이프하세요(문자열 안에 실제 개행을 넣으면 JSON이 깨집니다)
- 반복되는 날짜 표현(예: "${year}년 12월 말까지", "올해 안에")은 절대 포함하지 마세요
- 각 필드는 원본이 작성되지 않은 경우 빈 문자열("")로 반환
- SMART 기준을 모두 충족하도록 개선하되, 날짜/기간 표현은 제외하고 핵심 목표만 작성`;
}
















