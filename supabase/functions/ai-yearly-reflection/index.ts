// Supabase Edge Function: 연간 AI 성찰 생성
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
// 2026-12-22 모델 교체(소장님 「모델 교체 하자」): 구글이 2.5-flash·2.5-flash-lite를 새 사용자에게 닫음 → 3.5 계열로.
// 기본 3.5-flash-lite(생각 없이 5~9초, 시험 18회 실패 0), 막히면 3.5-flash. 바꾸려면 비밀값 GEMINI_MODEL·GEMINI_FALLBACK_MODEL만 넣으면 된다(재배포 불필요).
const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODEL = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash';
const PROMPT_VERSION = 'yearly_reflection_v5'; // v5: 방법론 코칭 원칙·블록별 목표 고르기(2026-12-22)

interface RequestBody {
  year: number;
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

serve(async (req) => {
  try {
    // CORS 헤더 - OPTIONS 요청 처리
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 200,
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
      .select('status, timezone, expires_at')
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
    const { year } = body;

    if (!year) {
      return new Response(
        JSON.stringify({ error: 'year is required' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // 연간 목표 조회
    const { data: yearlyGoals, error: yearlyGoalsError } = await supabase
      .from('yearly_goals')
      .select('*')
      .eq('user_id', user.id)
      .eq('year', year)
      .maybeSingle();

    // 1월~12월 월간 실천계획 조회
    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    
    const { data: monthlyPlans, error: monthlyPlansError } = await supabase
      .from('monthly_plans')
      .select('*')
      .eq('user_id', user.id)
      .gte('month_start', yearStart)
      .lte('month_start', yearEnd)
      .order('month_start', { ascending: true });

    if (monthlyPlansError) {
      console.error('Error fetching monthly plans:', monthlyPlansError);
    }

    // 연간 통계 수집 (1월~12월 종합)
    const yearlyStats = await collectYearlyStats(
      supabase,
      user.id,
      year
    );

    // 월별 목표/결과 요약 생성
    const monthlySummary = formatMonthlyPlansSummary(monthlyPlans || []);

    // 9블록(관심·목표 관리): 블록별 올해 목표와 달마다 실천계획
    const blockPlan = await collectBlockPlan(supabase, user.id, year, yearStart, yearEnd);

    // AI 프롬프트 생성
    const prompt = generatePrompt(
      yearlyStats,
      yearlyGoals,
      monthlySummary,
      year,
      blockPlan
    );

    // Gemini API 호출
    if (!GEMINI_API_KEY) {
      return new Response(
        JSON.stringify({ error: 'Gemini API key not configured' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const systemInstruction = '당신은 「인생관리시스템」 방법론으로 사용자의 한 해를 함께 돌아보는 코치입니다. 관심 지도(9블록)의 블록별 한 해 흐름을 보여 주고, 내년 블록별 목표를 고르는 일을 돕습니다. 한국어로 답합니다.';

    // Gemini API 요청 본문을 모델에 맞게 구성하는 헬퍼
    function buildRequestBody(model: string) {
      const body: any = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 8000,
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
            let errorData: any;
            try {
              errorData = JSON.parse(await response.text());
            } catch {
              errorData = { message: `HTTP ${status}: ${response.statusText}` };
            }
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

    const contentMd = geminiText(geminiData);

    if (!contentMd) {
      return new Response(
        JSON.stringify({ error: 'Empty AI response' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // DB에 저장 (upsert) - year만 저장
    const { error: saveError } = await supabase
      .from('yearly_ai_reflections')
      .upsert(
        {
          user_id: user.id,
          year,
          content_md: contentMd,
          model: usedModel,
          prompt_version: PROMPT_VERSION,
        },
        { onConflict: 'user_id,year' }
      );

    if (saveError) {
      console.error('Error saving reflection:', saveError);
      return new Response(
        JSON.stringify({ error: 'Failed to save reflection', details: saveError }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // 사용량 카운터 증가 (통계용, 제한 없음)
    const yearKey = String(year);
    const { data: counter } = await supabase
      .from('ai_usage_counters')
      .select('count')
      .eq('user_id', user.id)
      .eq('scope', 'yearly_reflection')
      .eq('period_key', yearKey)
      .maybeSingle();

    const currentCount = counter?.count || 0;
    await supabase
      .from('ai_usage_counters')
      .upsert(
        {
          user_id: user.id,
          scope: 'yearly_reflection',
          period_key: yearKey,
          count: currentCount + 1,
        },
        { onConflict: 'user_id,scope,period_key' }
      );

    const aiDaily = await aiDailyTake(supabase, user.id, aiCap);

    // 성공 응답
    return new Response(
      JSON.stringify({
        success: true,
        ai_daily: aiDaily,
        year,
        content_md: contentMd,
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
        stack: errorStack 
      }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
    );
  }
});

/**
 * 연간 통계 수집 (1월~12월 종합)
 */
async function collectYearlyStats(
  supabase: any,
  userId: string,
  year: number
) {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;

  // 할일 통계 (연간)
  const { data: todos } = await supabase
    .from('todos')
    .select('*')
    .eq('user_id', userId)
    .gte('date', yearStart)
    .lte('date', yearEnd)
    .is('deleted_at', null);

  const totalTodos = todos?.length || 0;
  const completedTodos = todos?.filter((t: any) => t.is_done).length || 0;
  const completionRate = totalTodos > 0 ? (completedTodos / totalTodos) * 100 : 0;

  // 루틴 통계 (연간)
  // 모든 루틴 조회
  const { data: routines } = await supabase
    .from('routines')
    .select('*')
    .eq('user_id', userId);

  const { data: routineLogs } = await supabase
    .from('routine_logs')
    .select('*')
    .eq('user_id', userId)
    .gte('date', yearStart)
    .lte('date', yearEnd)
    .eq('checked', true);

  // 날짜별로 활성 루틴 수 계산
  let totalPossibleChecks = 0;
  const yearStartDate = new Date(yearStart + 'T00:00:00');
  const yearEndDate = new Date(yearEnd + 'T00:00:00');
  
  for (let d = new Date(yearStartDate); d <= yearEndDate; d.setDate(d.getDate() + 1)) {
    const dateStr = d.toISOString().split('T')[0];
    const activeRoutines = routines?.filter((r: any) => isRoutineDue(r, dateStr)) || [];
    totalPossibleChecks += activeRoutines.length;
  }

  const totalChecks = routineLogs?.length || 0;
  const practiceRate = totalPossibleChecks > 0 
    ? (totalChecks / totalPossibleChecks) * 100 
    : 0;

  // 성찰 통계 (연간)
  const { data: reflections } = await supabase
    .from('daily_reflections')
    .select('date')
    .eq('user_id', userId)
    .gte('date', yearStart)
    .lte('date', yearEnd);

  const writtenDays = reflections?.length || 0;
  const totalDays = 365; // 윤년 고려하지 않음 (간단화)
  const writingRate = (writtenDays / totalDays) * 100;

  // 월별 통계 (간단 요약)
  const monthlyStats = [];
  for (let month = 1; month <= 12; month++) {
    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const monthEndDate = new Date(year, month, 0);
    const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(monthEndDate.getDate()).padStart(2, '0')}`;
    
    const monthTodos = todos?.filter((t: any) => t.date >= monthStart && t.date <= monthEnd) || [];
    const monthCompleted = monthTodos.filter((t: any) => t.is_done).length;
    const monthTotal = monthTodos.length;
    
    monthlyStats.push({
      month,
      todos: { total: monthTotal, completed: monthCompleted, completionRate: monthTotal > 0 ? (monthCompleted / monthTotal) * 100 : 0 }
    });
  }

  return {
    todos: {
      total: totalTodos,
      completed: completedTodos,
      completionRate: Math.round(completionRate * 10) / 10,
    },
    routines: {
      totalChecks,
      practiceRate: Math.round(practiceRate * 10) / 10,
    },
    reflections: {
      writtenDays,
      writingRate: Math.round(writingRate * 10) / 10,
    },
    monthlyStats,
  };
}

/**
 * 날짜 기준 루틴 필터링 함수 (PRD FR-C5 준수)
 */
function isRoutineDue(routine: any, selectedDate: string): boolean {
  const schedule = typeof routine.schedule === 'string' 
    ? (() => { try { return JSON.parse(routine.schedule); } catch { return routine.schedule; } })()
    : routine.schedule;
  
  if (!schedule) return false;

  // 적용 시작일 확인
  let activeFromDate: string;
  if (schedule.active_from_date) {
    activeFromDate = schedule.active_from_date;
  } else if (routine.created_at) {
    activeFromDate = routine.created_at.substring(0, 10);
  } else {
    return false;
  }

  // 비활성화일 확인
  let deletedAtDate: string | null = null;
  if (routine.deleted_at) {
    deletedAtDate = routine.deleted_at.substring(0, 10);
  }

  // 날짜 범위 체크
  if (activeFromDate > selectedDate) {
    return false;
  }
  if (deletedAtDate && deletedAtDate <= selectedDate) {
    return false;
  }

  // 타입별 필터링
  // 주중·주말 루틴 구분 (src/utils/routineDayType.js와 같은 규칙)
  if (schedule.day_type === 'weekday' || schedule.day_type === 'weekend') {
    const dow = new Date(`${selectedDate.substring(0, 10)}T00:00:00Z`).getUTCDay();
    const weekend = dow === 0 || dow === 6;
    if ((schedule.day_type === 'weekend') !== weekend) return false;
  }

  if (schedule.type === 'daily') return true;
  
  if (schedule.type === 'weekly') {
    const today = new Date(selectedDate);
    const dayOfWeek = today.getDay();
    const adjustedDay = dayOfWeek === 0 ? 7 : dayOfWeek;
    return schedule.days?.includes(adjustedDay);
  }
  
  if (schedule.type === 'monthly') {
    const monthStart = schedule.month;
    const currentMonth = selectedDate.substring(0, 7) + '-01';
    return monthStart === currentMonth;
  }
  
  return false;
}

/**
 * 월별 목표/결과 요약 포맷팅
 */
function formatMonthlyPlansSummary(monthlyPlans: any[]): string {
  if (!monthlyPlans || monthlyPlans.length === 0) {
    return '월간 실천계획 기록이 없습니다.';
  }

  const summaries = monthlyPlans.map((plan: any) => {
    const monthStart = new Date(plan.month_start);
    const month = monthStart.getMonth() + 1;
    const planContent = plan.plan_content || {};
    const resultsContent = plan.results_content || {};

    const parts = [];
    
    // 자기계발
    if (planContent.self_dev || resultsContent.self_dev) {
      parts.push(`자기계발: 계획="${planContent.self_dev || '(없음)'}" | 결과="${resultsContent.self_dev || '(없음)'}"`);
    }
    
    // 관계
    if (planContent.relationship || resultsContent.relationship) {
      parts.push(`관계: 계획="${planContent.relationship || '(없음)'}" | 결과="${resultsContent.relationship || '(없음)'}"`);
    }
    
    // 업무/재정
    if (planContent.work_finance || resultsContent.work_finance) {
      parts.push(`업무/재정: 계획="${planContent.work_finance || '(없음)'}" | 결과="${resultsContent.work_finance || '(없음)'}"`);
    }

    return `${month}월: ${parts.join(' | ')}`;
  });

  return summaries.join('\n').substring(0, 3000); // 최대 3000자
}

/**
 * AI 프롬프트 생성
 */
// 성찰 코칭 원칙 — 2026-12-22 개정(소장님 승인 「개정이 훨씬 좋네, 이걸로 바로 하자」).
// ⚠️ 주간·월간·연간 세 함수에 같은 글이 한 벌씩 있다(함수마다 따로 배포). 고칠 때 셋을 같이 고친다 — tests/reflection-prompt.test.js가 셋이 같은지 본다.
// 근거: LLM-Wiki 인생관리시스템/방법론.md — 관심 관리, 저항 이론, 적고·쪼개고·분출, 못 한 일은 전략적 재배치, 잘한 점 먼저.
// 비교 실험: ~/runtime/_led-harness/prompt-lab (현재안 대비 틀에 박힌 조언 0, 성찰 인용 5~14회, 길이 절반)
const REFLECTION_PRINCIPLES = `[쓰는 원칙]
- 근거: 위 데이터에 있는 것만 씁니다. 사용자가 성찰에 쓴 말을 짧게 「」로 인용해 근거로 삼으세요. 「」는 사용자가 실제로 쓴 글자 그대로일 때만 씁니다 — 당신이 제안하는 행동이나 요약에는 「」를 쓰지 마세요. 데이터에 없는 원인은 단정하지 말고 「~였을 수도 있어요」처럼 짐작이라고 밝히세요.
- 누구에게나 할 말은 쓰지 않습니다. 「운동복을 미리 준비」 「SMART 목표」처럼 이 사람의 기록이 없어도 쓸 수 있는 조언은 빼세요. 문장마다 이 사람의 루틴 이름·할 일 제목·성찰 문장·블록 이름 중 하나가 붙어야 합니다.
- 잘한 점을 먼저 씁니다. 다만 근거 없는 칭찬은 하지 않습니다.
- 숫자는 해석해서 씁니다. 완료율·실천율을 나열하지 말고, 의미 있는 숫자 한두 개만 「무엇을 말해 주는지」와 함께 쓰세요.
- 미룬 일은 의지 부족으로 보지 않습니다. 이 방법론에서는 「저항」이라 부르고, 가치 있는 일일수록 저항이 크다고 봅니다. 자책하게 만드는 표현(「또」 「여전히」 「부족」)은 쓰지 마세요.
- 처방은 이 앱의 도구 안에서 고릅니다: ① 적기 — 전날 할 일 적기 ② 쪼개기 — 첫 동작을 5분짜리로 ③ 분출 — 할 일 옆 ▶ 집중 타이머 5~20분. 못 한 일은 「날짜를 정해 미루기 · 쪼개서 다시 걸기 · 내려놓기」 중 하나를 골라 주세요. 내려놓기도 좋은 선택입니다.
- 「시간 관리」라는 말 대신 「관심」을 씁니다(이 방법론은 시간이 아니라 관심을 관리합니다).
- 다음 행동은 꼭 할 만한 것만, 정해진 개수 이하로. 각각 「언제 · 무엇을 · 얼마나」가 한 줄에 들어가야 합니다.
- 기록이 적으면(성찰 3일 이하 등) 그렇다고 밝히고, 큰 결론을 내지 말고 짧게 씁니다.

[형식]
- 마크다운: 제목은 ##, 목록은 「- 」, 강조는 **굵게**(핵심어에만). 번호 목록·표·이모지는 쓰지 않습니다.
- 존댓말, 짧은 문장. 따뜻하되 담백하게. 같은 응원을 반복하지 않습니다.`;

function generatePrompt(
  stats: any,
  yearlyGoals: any,
  monthlySummary: string,
  year: number,
  blockPlan: any[] | null = null
) {
  const nextYear = year + 1;
  
  let goalsText = '올해 목표가 설정되지 않았습니다.';
  const legacyGoals = yearlyGoals && (yearlyGoals.self_dev || yearlyGoals.relationship || yearlyGoals.work_finance) ? `
- 자기계발: ${yearlyGoals.self_dev || '(없음)'}
- 관계: ${yearlyGoals.relationship || '(없음)'}
- 업무/재정: ${yearlyGoals.work_finance || '(없음)'}` : '';
  const blockText = blockPlanText(blockPlan);
  if (blockText) {
    // 인생관리 2.0: 9블록 블록마다 올해 목표가 있다. 예전 연간 목표(3칸)가 있으면 참고로 함께
    goalsText = `내 관심 지도(9블록) — 블록별 올해 목표와 달마다 실천계획·결과:\n\n${blockText}${legacyGoals ? `\n\n(9블록 이전에 적은 연간 목표 — 참고)${legacyGoals}` : ''}`;
  } else if (legacyGoals) {
    goalsText = legacyGoals;
  }

  return `다음은 ${year}년도의 연간 활동 데이터입니다.

## ${year}년 올해 목표
${goalsText}

## 연간 통계 요약

### 할일
- 전체 할일: ${stats.todos.total}개
- 완료한 할일: ${stats.todos.completed}개
- 완료율: ${stats.todos.completionRate}%

### 루틴
- 체크한 루틴: ${stats.routines.totalChecks}회
- 실천율: ${stats.routines.practiceRate}%

### 성찰
- 작성한 날: ${stats.reflections.writtenDays}일
- 작성률: ${stats.reflections.writingRate}%

## 월별 실천계획 및 결과
${monthlySummary}

---

위 기록으로 ${year}년 연간 성찰을 써 주세요. 전체 1,800~2,600자.

${REFLECTION_PRINCIPLES}
- 연간 성찰은 한 해의 흐름을 봅니다. 달마다 나열하지 말고, 계획과 결과가 어떻게 바뀌어 왔는지(예: 헬스 → 걷기로 바꿈)를 짚으세요.
- 9블록 이전에 적은 연간 목표가 있으면, 그것이 어느 블록으로 이어졌는지 한 번만 연결해 주세요.

[구성 — 이 순서, 이 제목 그대로]
# ${year}년 연간 성찰

## 올해 한 줄
한 해를 가장 잘 보여 주는 흐름 한 문장.

## 블록별 한 해
계획·결과가 있는 블록마다:
### 영역 · 키워드
- **올해 목표** 와 지금 상태(이룸·진행 중·바꿈)
- **흐름** 계획과 결과가 어떻게 바뀌어 왔는지 1~2줄
- **배운 것** 한 줄
빈 블록은 마지막에 한 줄로 이름만.

## 올해 잘한 점
- 3개 이하. 한 해를 통틀어 이어진 것 위주로, 근거와 함께.

## 반복된 걸림
- 2개 이하. 여러 달에 걸쳐 반복된 패턴과 저항의 관점에서 한 줄 해석.

## ${nextYear}년 블록별 목표 고르기
- 블록마다 **이어가기 · 바꾸기 · 내려놓기** 중 하나를 권하고, 이어가거나 바꾸면 목표 문장 후보 하나(측정할 수 있게, 올해 실제 실천량에 맞춰). 최대 5개 블록.
- 마지막 줄: 내년에 가장 먼저 걸 블록 하나와 그 이유.

## 한 마디
이 사람의 한 해에만 할 수 있는 말 1~2문장.`;
}

// ━━━━━━━━━━━━━━ 9블록(관심·목표 관리) 읽기 — 인생관리 2.0 (2026-11-30)
// 블록 → 올해 목표 → 월 실천계획(결과). 표가 아직 없거나 비면 null — 예전 방식(연간 목표 3칸·월간 계획)만 쓴다
const BLOCK_DOMAINS: Array<[string, string]> = [['self_dev', '자기계발'], ['relationship', '가족·관계'], ['work_finance', '업무·재정']];
const GOAL_STATUS_KO: Record<string, string> = { in_progress: '진행 중', done: '이룸', dropped: '바꿈' };

async function collectBlockPlan(supabase: any, userId: string, year: number, monthFrom: string, monthTo: string) {
  try {
    const { data: blocks, error } = await supabase.from('life_blocks')
      .select('id, domain, position, keyword, meaning').eq('user_id', userId).eq('status', 'active');
    if (error || !blocks?.length) return null;
    const [{ data: goals }, { data: plans }] = await Promise.all([
      supabase.from('block_goals').select('block_id, goal, status, created_at').eq('user_id', userId).eq('year', year),
      supabase.from('block_monthly_plans').select('block_id, month_start, plan_text, result_text')
        .eq('user_id', userId).gte('month_start', monthFrom).lte('month_start', monthTo).order('month_start', { ascending: true }),
    ]);
    const order = (d: string) => BLOCK_DOMAINS.findIndex(([k]) => k === d);
    return blocks
      .sort((a: any, b: any) => order(a.domain) - order(b.domain) || a.position - b.position)
      .map((b: any) => ({
        id: b.id,
        domain: BLOCK_DOMAINS.find(([k]) => k === b.domain)?.[1] || b.domain,
        keyword: b.keyword,
        meaning: b.meaning || '',
        goals: (goals || []).filter((g: any) => g.block_id === b.id)
          .sort((x: any, y: any) => String(x.created_at).localeCompare(String(y.created_at)))
          .map((g: any) => `${g.goal} (${GOAL_STATUS_KO[g.status] || g.status})`),
        plans: (plans || []).filter((p: any) => p.block_id === b.id && (p.plan_text || p.result_text))
          .map((p: any) => ({ month: String(p.month_start).slice(0, 7), plan: p.plan_text || '', result: p.result_text || '' })),
      }));
  } catch (e) {
    console.warn('[9블록 읽기 실패 — 예전 방식만 사용]', e);
    return null;
  }
}

/** 9블록 → 프롬프트용 글 */
function blockPlanText(bp: any[] | null, { withMonths = true } = {}) {
  if (!bp?.length) return '';
  return bp.map((b) => {
    const lines = [`### ${b.domain} · ${b.keyword}${b.meaning ? ` — ${b.meaning}` : ''}`];
    lines.push(`- 올해 목표: ${b.goals.length ? b.goals.join(' / ') : '(아직 없음)'}`);
    if (withMonths) for (const p of b.plans) {
      lines.push(`- ${p.month} 실천계획: ${p.plan || '(없음)'}${p.result ? ` | 결과: ${p.result}` : ''}`);
    }
    return lines.join('\n');
  }).join('\n\n');
}
