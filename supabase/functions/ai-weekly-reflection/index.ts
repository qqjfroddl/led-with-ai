// Supabase Edge Function: 주간 AI 성찰 생성
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
// 2026-12-22 모델 교체(소장님 「모델 교체 하자」): 구글이 2.5-flash·2.5-flash-lite를 새 사용자에게 닫음 → 3.5 계열로.
// 기본 3.5-flash-lite(생각 없이 5~9초, 시험 18회 실패 0), 막히면 3.5-flash. 바꾸려면 비밀값 GEMINI_MODEL·GEMINI_FALLBACK_MODEL만 넣으면 된다(재배포 불필요).
const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODEL = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash';
const PROMPT_VERSION = 'weekly_reflection_v4'; // v4: 방법론 코칭 원칙·짧은 구성(2026-12-22)

interface RequestBody {
  week_start: string;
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
    const { week_start } = body;

    if (!week_start) {
      return new Response(
        JSON.stringify({ error: 'week_start is required' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // 주 종료일 계산
    const weekStartDate = new Date(week_start);
    const weekEndDate = new Date(weekStartDate);
    weekEndDate.setDate(weekEndDate.getDate() + 6);
    const week_end = weekEndDate.toISOString().split('T')[0];

    // 주간 통계 수집
    const stats = await collectWeeklyStats(supabase, user.id, week_start, week_end);

    // 루틴별 상세 통계 수집 (v2 추가)
    const { data: allRoutines } = await supabase
      .from('routines')
      .select('*')
      .eq('user_id', user.id);

    const routineDetails = await collectRoutineDetails(
      supabase,
      user.id,
      week_start,
      week_end,
      allRoutines || []
    );

    // 할일 이월 패턴 분석 (v2 추가)
    const todoPatterns = await collectTodoPatterns(
      supabase,
      user.id,
      week_start,
      week_end
    );

    // 성찰 텍스트 요약 수집
    const reflectionsText = await collectReflectionsText(
      supabase,
      user.id,
      week_start,
      week_end
    );

    // AI 프롬프트 생성 (v2: 파라미터 추가)
    const prompt = generatePrompt(stats, reflectionsText, week_start, week_end, routineDetails, todoPatterns);

    // Gemini API 호출
    if (!GEMINI_API_KEY) {
      return new Response(
        JSON.stringify({ error: 'Gemini API key not configured' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const systemInstruction = '당신은 「인생관리시스템」 방법론으로 사용자의 한 주를 함께 돌아보는 코치입니다. 사용자의 기록에 근거해, 다음 주에 바로 할 수 있는 작은 행동을 찾아 줍니다. 한국어로 답합니다.';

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

    // DB에 저장 (upsert)
    const { error: saveError } = await supabase
      .from('weekly_ai_reflections')
      .upsert(
        {
          user_id: user.id,
          week_start,
          week_end,
          content_md: contentMd,
          model: usedModel,
          prompt_version: PROMPT_VERSION,
        },
        { onConflict: 'user_id,week_start' }
      );

    if (saveError) {
      console.error('Error saving reflection:', saveError);
      return new Response(
        JSON.stringify({ error: 'Failed to save reflection', details: saveError }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // 사용량 카운터 증가 (통계용, 제한 없음)
    const weekKey = `${weekStartDate.getFullYear()}-W${getWeekNumber(weekStartDate)}`;
    const { data: counter } = await supabase
      .from('ai_usage_counters')
      .select('count')
      .eq('user_id', user.id)
      .eq('scope', 'weekly_reflection')
      .eq('period_key', weekKey)
      .maybeSingle();

    const currentCount = counter?.count || 0;
    await supabase
      .from('ai_usage_counters')
      .upsert(
        {
          user_id: user.id,
          scope: 'weekly_reflection',
          period_key: weekKey,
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
        week_start,
        week_end,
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
    // active_from_date가 없으면 created_at의 날짜 부분 사용
    activeFromDate = routine.created_at.substring(0, 10);
  } else {
    return false; // 시작일을 알 수 없으면 제외
  }

  // 비활성화일 확인
  let deletedAtDate: string | null = null;
  if (routine.deleted_at) {
    deletedAtDate = routine.deleted_at.substring(0, 10);
  }

  // 날짜 범위 체크: 적용 시작일 <= 선택 날짜 < 비활성화일
  if (activeFromDate > selectedDate) {
    return false; // 아직 적용 시작 전
  }
  if (deletedAtDate && deletedAtDate <= selectedDate) {
    return false; // 이미 비활성화됨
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
    const dayOfWeek = today.getDay(); // 0=일요일, 1=월요일...
    const adjustedDay = dayOfWeek === 0 ? 7 : dayOfWeek; // 일요일을 7로 변환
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
 * 루틴별 상세 통계 수집 (v2 추가)
 */
async function collectRoutineDetails(
  supabase: any,
  userId: string,
  weekStart: string,
  weekEnd: string,
  routines: any[]
) {
  const routineStats = [];
  
  for (const routine of routines) {
    // 해당 주에 활성 상태였던 날짜 수 계산
    let activeDays = 0;
    const weekStartDate = new Date(weekStart + 'T00:00:00');
    const weekEndDate = new Date(weekEnd + 'T00:00:00');
    
    for (let d = new Date(weekStartDate); d <= weekEndDate; d.setDate(d.getDate() + 1)) {
      const dateStr = d.toISOString().split('T')[0];
      if (isRoutineDue(routine, dateStr)) {
        activeDays++;
      }
    }
    
    if (activeDays === 0) continue;
    
    // 체크된 횟수 조회
    const { data: logs } = await supabase
      .from('routine_logs')
      .select('*')
      .eq('user_id', userId)
      .eq('routine_id', routine.id)
      .gte('date', weekStart)
      .lte('date', weekEnd)
      .eq('checked', true);
    
    const checked = logs?.length || 0;
    const rate = (checked / activeDays) * 100;
    
    routineStats.push({
      title: routine.title,
      checked,
      total: activeDays,
      rate: Math.round(rate * 10) / 10
    });
  }
  
  // 실천율 기준 정렬
  routineStats.sort((a, b) => b.rate - a.rate);
  
  return {
    top3: routineStats.slice(0, 3),
    bottom3: routineStats.slice(-3).reverse(),
    all: routineStats
  };
}

/**
 * 할일 이월 패턴 분석 (v2 추가)
 */
async function collectTodoPatterns(
  supabase: any,
  userId: string,
  weekStart: string,
  weekEnd: string
) {
  // 이번 주 동안 이월된 할일 조회
  const { data: carriedTodos } = await supabase
    .from('todos')
    .select('*')
    .eq('user_id', userId)
    .gte('date', weekStart)
    .lte('date', weekEnd)
    .not('carried_over_at', 'is', null)
    .is('deleted_at', null);
  
  // 카테고리별 집계
  const categoryCount: Record<string, number> = {};
  const categoryNames: Record<string, string> = {
    work: 'Work',
    job: 'Job',
    self_dev: 'Growth',
    personal: 'Personal'
  };
  const todoDetails: any[] = [];
  
  carriedTodos?.forEach((todo: any) => {
    categoryCount[todo.category] = (categoryCount[todo.category] || 0) + 1;
    todoDetails.push({
      title: todo.title,
      category: categoryNames[todo.category] || todo.category
    });
  });
  
  const mostCarriedCategory = Object.entries(categoryCount)
    .sort(([, a], [, b]) => (b as number) - (a as number))[0]?.[0] || 'N/A';
  
  return {
    carriedOver: carriedTodos?.length || 0,
    mostCarriedCategory: categoryNames[mostCarriedCategory] || mostCarriedCategory,
    carriedOverDetails: todoDetails.slice(0, 5) // 상위 5개만
  };
}

/**
 * 주간 통계 수집
 */
async function collectWeeklyStats(
  supabase: any,
  userId: string,
  weekStart: string,
  weekEnd: string
) {
  // 할일 통계
  const { data: todos } = await supabase
    .from('todos')
    .select('*')
    .eq('user_id', userId)
    .gte('date', weekStart)
    .lte('date', weekEnd)
    .is('deleted_at', null);

  const totalTodos = todos?.length || 0;
  const completedTodos = todos?.filter((t: any) => t.is_done).length || 0;
  const completionRate = totalTodos > 0 ? (completedTodos / totalTodos) * 100 : 0;

  // ✅ PRD 요구사항: is_active 조건 없이 모든 루틴 조회 (비활성화된 루틴 포함)
  const { data: routines } = await supabase
    .from('routines')
    .select('*')
    .eq('user_id', userId);
    // is_active 조건 제거
    // deleted_at 조건 제거 (날짜 기준으로 필터링)

  const { data: routineLogs } = await supabase
    .from('routine_logs')
    .select('*')
    .eq('user_id', userId)
    .gte('date', weekStart)
    .lte('date', weekEnd)
    .eq('checked', true);

  // ✅ 날짜별로 활성 루틴 수 계산 (루틴 변경 반영)
  let totalPossibleChecks = 0;
  const weekStartDate = new Date(weekStart + 'T00:00:00');
  const weekEndDate = new Date(weekEnd + 'T00:00:00');
  
  for (let d = new Date(weekStartDate); d <= weekEndDate; d.setDate(d.getDate() + 1)) {
    const dateStr = d.toISOString().split('T')[0];
    
    // 해당 날짜에 활성인 루틴 필터링
    const activeRoutines = routines?.filter((r: any) => isRoutineDue(r, dateStr)) || [];
    totalPossibleChecks += activeRoutines.length;
  }

  const totalChecks = routineLogs?.length || 0;
  const practiceRate =
    totalPossibleChecks > 0 ? (totalChecks / totalPossibleChecks) * 100 : 0;

  // 성찰 통계
  const { data: reflections } = await supabase
    .from('daily_reflections')
    .select('date')
    .eq('user_id', userId)
    .gte('date', weekStart)
    .lte('date', weekEnd);

  const writtenDays = reflections?.length || 0;
  const writingRate = (writtenDays / 7) * 100;

  // 전체 루틴 수는 주간 평균으로 계산 (표시용)
  const avgRoutinesPerDay = totalPossibleChecks / 7;

  return {
    todos: {
      total: totalTodos,
      completed: completedTodos,
      completionRate: Math.round(completionRate * 10) / 10,
    },
    routines: {
      totalRoutines: Math.round(avgRoutinesPerDay * 10) / 10, // 평균 루틴 수 (소수점 첫째 자리)
      totalChecks,
      practiceRate: Math.round(practiceRate * 10) / 10,
    },
    reflections: {
      writtenDays,
      writingRate: Math.round(writingRate * 10) / 10,
    },
  };
}

/**
 * 성찰 텍스트 요약 수집
 */
async function collectReflectionsText(
  supabase: any,
  userId: string,
  weekStart: string,
  weekEnd: string
) {
  const { data: reflections } = await supabase
    .from('daily_reflections')
    .select('date, grateful, well_done, regret, tomorrow_promise')
    .eq('user_id', userId)
    .gte('date', weekStart)
    .lte('date', weekEnd)
    .order('date', { ascending: true });

  if (!reflections || reflections.length === 0) {
    return '성찰 기록이 없습니다.';
  }

  // 각 성찰을 간단히 요약 (최대 200자씩)
  const summaries = reflections.map((r: any) => {
    const parts = [];
    if (r.grateful) parts.push(`감사한 일: ${r.grateful.substring(0, 100)}`);
    if (r.well_done) parts.push(`잘한 일: ${r.well_done.substring(0, 100)}`);
    if (r.regret) parts.push(`아쉬운 일: ${r.regret.substring(0, 100)}`);
    if (r.tomorrow_promise) parts.push(`내일의 다짐: ${r.tomorrow_promise.substring(0, 100)}`);
    return `${r.date}: ${parts.join(' | ')}`;
  });

  return summaries.join('\n').substring(0, 3000); // 최대 3000자
}

/**
 * AI 프롬프트 생성 (v2.4 - 숫자 리스트로 명확한 구분)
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
  reflectionsText: string,
  weekStart: string,
  weekEnd: string,
  routineDetails: any,
  todoPatterns: any
) {
  return `다음은 ${weekStart}부터 ${weekEnd}까지의 주간 활동 통계입니다.

## 주간 통계

### 할일
- 전체 할일: ${stats.todos.total}개
- 완료한 할일: ${stats.todos.completed}개
- 완료율: ${stats.todos.completionRate}%
- 이월된 할일: ${todoPatterns.carriedOver}개
${todoPatterns.carriedOver > 0 ? `- 가장 많이 이월된 카테고리: ${todoPatterns.mostCarriedCategory}` : ''}

### 루틴
- 전체 루틴 수: ${stats.routines.totalRoutines}개
- 체크한 루틴: ${stats.routines.totalChecks}회
- 실천율: ${stats.routines.practiceRate}%

#### 잘 실천한 루틴 (상위 3개)
${routineDetails.top3.length > 0 
  ? routineDetails.top3.map((r: any) => `- ${r.title}: ${r.rate}% (${r.checked}/${r.total}회)`).join('\n')
  : '- 루틴이 없습니다.'}

#### 실천이 부족한 루틴 (하위 3개)
${routineDetails.bottom3.length > 0
  ? routineDetails.bottom3.map((r: any) => `- ${r.title}: ${r.rate}% (${r.checked}/${r.total}회)`).join('\n')
  : '- 루틴이 없습니다.'}

### 성찰
- 작성한 날: ${stats.reflections.writtenDays}일
- 작성률: ${stats.reflections.writingRate}%

${todoPatterns.carriedOver > 0 ? `## 이월된 할일 상세
${todoPatterns.carriedOverDetails.map((t: any) => `- [${t.category}] ${t.title}`).join('\n')}
` : ''}
## 일일 성찰 요약
${reflectionsText}

---

위 기록으로 이번 주 성찰을 써 주세요. 전체 900~1,300자.

${REFLECTION_PRINCIPLES}

[구성 — 이 순서, 이 제목 그대로]
# 주간 성찰 (${weekStart} ~ ${weekEnd})

## 이번 주 한 줄
성찰 문장에서 이번 주를 가장 잘 보여 주는 장면으로 한 문장.

## 잘한 점
- 2~3개. 각 줄: **무엇을** — 근거(루틴 이름과 횟수, 또는 성찰 인용).

## 걸린 점
- 2개 이하. 여러 날 반복된 것을 먼저. 무엇이 반복됐는지(근거) → 저항의 관점에서 한 줄 해석.

## 이월된 일 정리
(이월된 할일이 있을 때만) 최대 3개. 각 줄: **할 일 제목** — 미루기(날짜)·쪼개서 다시 걸기(첫 5분 동작)·내려놓기 중 추천 하나와 이유 한 줄.

## 다음 주 세 가지
- 3개 이하. 걸린 점과 이월된 일에서 나온 것만. 「언제 · 무엇을 · 얼마나」.

## 한 마디
이 사람의 이번 주에만 할 수 있는 말 1~2문장.`;
}

/**
 * 주차 번호 계산
 */
function getWeekNumber(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

