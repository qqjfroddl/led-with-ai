// Supabase Edge Function: 월간 AI 성찰 생성
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
// 2026-12-22 모델 교체(소장님 「모델 교체 하자」): 구글이 2.5-flash·2.5-flash-lite를 새 사용자에게 닫음 → 3.5 계열로.
// 기본 3.5-flash-lite(생각 없이 5~9초, 시험 18회 실패 0), 막히면 3.5-flash. 바꾸려면 비밀값 GEMINI_MODEL·GEMINI_FALLBACK_MODEL만 넣으면 된다(재배포 불필요).
const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODEL = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash';
const PROMPT_VERSION = 'monthly_reflection_v10'; // v10: 방법론 코칭 원칙·관심 지도 구성(2026-12-22), v8 → v9: 9블록에 걸어 둔 루틴·프로젝트·반복업무 실적(2026-11-30), v1 → v2: 월실천계획 추가, v2 → v3: 계획 분석 강화(실패), v3 → v4: 월실천계획 리뷰 별도 섹션, v4 → v5: 가독성 개선(글머리기호 간격, 번호 중복 방지), v5 → v6: 마크다운 형식 통일(• + → 방식, 숫자 리스트 금지), v6 → v7: 제목 볼드 처리 + 월실천계획 리뷰 줄바꿈 개선, v7 → v8: 클로징 멘트 추가

interface RequestBody {
  month_start: string;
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
    const { month_start } = body;

    if (!month_start) {
      return new Response(
        JSON.stringify({ error: 'month_start is required' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // 월 종료일 계산 (YYYY-MM-01 형식에서 해당 월의 마지막 날 계산)
    const monthStartDate = new Date(month_start);
    const monthEndDate = new Date(monthStartDate.getFullYear(), monthStartDate.getMonth() + 1, 0);
    const month_end = monthEndDate.toISOString().split('T')[0];
    
    // 월의 일수 계산
    const totalDays = monthEndDate.getDate(); // 28, 29, 30, 31

    // 월간 통계 수집
    const stats = await collectMonthlyStats(supabase, user.id, month_start, month_end, totalDays);

    // 성찰 텍스트 요약 수집 (월간은 더 짧게 요약)
    const reflectionsText = await collectReflectionsText(
      supabase,
      user.id,
      month_start,
      month_end
    );

    // 월실천계획 수집
    const monthlyPlan = await collectMonthlyPlan(supabase, user.id, month_start);

    // 디버깅: 월실천계획 데이터 확인
    console.log('=== Monthly Plan Debug ===');
    console.log('Month start:', month_start);
    console.log('Monthly plan exists:', !!monthlyPlan);
    if (monthlyPlan) {
      console.log('Plan content:', JSON.stringify(monthlyPlan.plan_content, null, 2));
      console.log('Results content:', JSON.stringify(monthlyPlan.results_content, null, 2));
    }

    // 9블록(관심·목표 관리) — 있으면 「실천계획 리뷰」를 블록 기준으로
    const blockPlan = await collectBlockPlan(supabase, user.id, Number(month_start.slice(0, 4)), month_start.slice(0, 7) + '-01', month_start.slice(0, 7) + '-01');
    // 블록에 걸어 둔 루틴·프로젝트·반복업무의 이번 달 실적(화면 「관심 지도로 본 한 달」과 같은 숫자)
    const seoulToday = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    const until = month_end < seoulToday ? month_end : seoulToday;
    const blockAct = blockPlan && until >= month_start
      ? await collectBlockActivity(supabase, user.id, blockPlan.map((b: any) => b.id), month_start.slice(0, 7) + '-01', month_end, until) : null;

    // AI 프롬프트 생성
    const prompt = generatePrompt(stats, reflectionsText, monthlyPlan, month_start, month_end, totalDays, blockPlan, blockActivityText(blockPlan, blockAct));
    
    // 디버깅: 프롬프트 미리보기
    console.log('=== Prompt Preview ===');
    console.log('Prompt length:', prompt.length);
    console.log('First 2000 chars:', prompt.substring(0, 2000));

    // Gemini API 호출
    if (!GEMINI_API_KEY) {
      return new Response(
        JSON.stringify({ error: 'Gemini API key not configured' }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const systemInstruction = '당신은 「인생관리시스템」 방법론으로 사용자의 한 달을 함께 돌아보는 코치입니다. 관심 지도(9블록)에 비추어 이번 달 관심이 어디에 쓰였는지 보여 주고, 다음 달 블록별 한 걸음을 찾아 줍니다. 한국어로 답합니다.';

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
      const maxRetries = 2; // 모델당 최대 재시도 횟수

      for (const model of modelsToTry) {
        for (let attempt = 0; attempt < maxRetries; attempt++) {
          if (attempt > 0 || model !== GEMINI_MODEL) {
            // 재시도 시 대기 (지수 백오프: 1초, 2초)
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
            const data = await response.json();
            return { data, model };
          }

          // 503/429 에러면 재시도, 그 외는 즉시 실패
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

      // 모든 모델/재시도 실패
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

    // DB에 저장 (upsert) - month_start만 저장 (PRD 확인)
    const { error: saveError } = await supabase
      .from('monthly_ai_reflections')
      .upsert(
        {
          user_id: user.id,
          month_start,
          content_md: contentMd,
          model: usedModel,
          prompt_version: PROMPT_VERSION,
        },
        { onConflict: 'user_id,month_start' }
      );

    if (saveError) {
      console.error('Error saving reflection:', saveError);
      return new Response(
        JSON.stringify({ error: 'Failed to save reflection', details: saveError }),
        { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    // 사용량 카운터 증가 (통계용, 제한 없음)
    const monthKey = `${monthStartDate.getFullYear()}-${String(monthStartDate.getMonth() + 1).padStart(2, '0')}`;
    const { data: counter } = await supabase
      .from('ai_usage_counters')
      .select('count')
      .eq('user_id', user.id)
      .eq('scope', 'monthly_reflection')
      .eq('period_key', monthKey)
      .maybeSingle();

    const currentCount = counter?.count || 0;
    await supabase
      .from('ai_usage_counters')
      .upsert(
        {
          user_id: user.id,
          scope: 'monthly_reflection',
          period_key: monthKey,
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
        month_start,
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
 * 월간 통계 수집
 */
async function collectMonthlyStats(
  supabase: any,
  userId: string,
  monthStart: string,
  monthEnd: string,
  totalDays: number
) {
  // 할일 통계
  const { data: todos } = await supabase
    .from('todos')
    .select('*')
    .eq('user_id', userId)
    .gte('date', monthStart)
    .lte('date', monthEnd)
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
    .gte('date', monthStart)
    .lte('date', monthEnd)
    .eq('checked', true);

  // ✅ 날짜별로 활성 루틴 수 계산 (루틴 변경 반영)
  let totalPossibleChecks = 0;
  const monthStartDate = new Date(monthStart + 'T00:00:00');
  const monthEndDate = new Date(monthEnd + 'T00:00:00');
  
  for (let d = new Date(monthStartDate); d <= monthEndDate; d.setDate(d.getDate() + 1)) {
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
    .gte('date', monthStart)
    .lte('date', monthEnd);

  const writtenDays = reflections?.length || 0;
  const writingRate = (writtenDays / totalDays) * 100;

  // 전체 루틴 수는 월간 평균으로 계산 (표시용)
  const avgRoutinesPerDay = totalPossibleChecks / totalDays;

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
 * 성찰 텍스트 요약 수집 (월간은 더 짧게 요약)
 */
async function collectReflectionsText(
  supabase: any,
  userId: string,
  monthStart: string,
  monthEnd: string
) {
  const { data: reflections } = await supabase
    .from('daily_reflections')
    .select('date, grateful, well_done, regret, tomorrow_promise')
    .eq('user_id', userId)
    .gte('date', monthStart)
    .lte('date', monthEnd)
    .order('date', { ascending: true });

  if (!reflections || reflections.length === 0) {
    return '성찰 기록이 없습니다.';
  }

  // 각 성찰을 간단히 요약 (일별 50자씩, 월간은 더 짧게)
  const summaries = reflections.map((r: any) => {
    const parts = [];
    if (r.grateful) parts.push(`감사: ${r.grateful.substring(0, 50)}`);
    if (r.well_done) parts.push(`잘함: ${r.well_done.substring(0, 50)}`);
    if (r.regret) parts.push(`아쉬움: ${r.regret.substring(0, 50)}`);
    if (r.tomorrow_promise) parts.push(`다짐: ${r.tomorrow_promise.substring(0, 50)}`);
    return `${r.date}: ${parts.join(' | ')}`;
  });

  return summaries.join('\n').substring(0, 1500); // 최대 1500자 (주간 3000자의 절반)
}

/**
 * 월실천계획 수집
 */
async function collectMonthlyPlan(
  supabase: any,
  userId: string,
  monthStart: string
) {
  const { data: plan } = await supabase
    .from('monthly_plans')
    .select('plan_content, results_content')
    .eq('user_id', userId)
    .eq('month_start', monthStart)
    .eq('source', 'manual')  // manual 레코드만 조회 (사용자가 직접 입력한 것)
    .maybeSingle();

  if (!plan) {
    return null;
  }

  return {
    plan_content: plan.plan_content || { self_dev: '', relationship: '', work_finance: '' },
    results_content: plan.results_content || { self_dev: '', relationship: '', work_finance: '' },
  };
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
  reflectionsText: string, 
  monthlyPlan: any,
  monthStart: string, 
  monthEnd: string, 
  totalDays: number,
  blockPlan: any[] | null = null,
  blockActText = ''
) {
  const blockText = blockPlanText(blockPlan);
  let prompt = `다음은 ${monthStart}부터 ${monthEnd}까지의 월간 활동 통계입니다.

## 월간 통계

### 할일
- 전체 할일: ${stats.todos.total}개
- 완료한 할일: ${stats.todos.completed}개
- 완료율: ${stats.todos.completionRate}%

### 루틴
- 평균 일일 루틴 수: ${stats.routines.totalRoutines}개
- 체크한 루틴: ${stats.routines.totalChecks}회
- 실천율: ${stats.routines.practiceRate}%

### 성찰
- 작성한 날: ${stats.reflections.writtenDays}일 (${totalDays}일 중)
- 작성률: ${stats.reflections.writingRate}%
`;

  // 월실천계획이 있으면 추가
  if (monthlyPlan) {
    const { plan_content, results_content } = monthlyPlan;
    
    prompt += `
## 이번 달 실천계획
`;
    if (plan_content.self_dev) {
      prompt += `### 자기계발\n${plan_content.self_dev}\n\n`;
    }
    if (plan_content.relationship) {
      prompt += `### 관계\n${plan_content.relationship}\n\n`;
    }
    if (plan_content.work_finance) {
      prompt += `### 업무/재정\n${plan_content.work_finance}\n\n`;
    }

    prompt += `
## 월말 결과
`;
    if (results_content.self_dev) {
      prompt += `### 자기계발\n${results_content.self_dev}\n\n`;
    }
    if (results_content.relationship) {
      prompt += `### 관계\n${results_content.relationship}\n\n`;
    }
    if (results_content.work_finance) {
      prompt += `### 업무/재정\n${results_content.work_finance}\n\n`;
    }
  }

  if (blockText) {
    prompt += `
## 내 관심 지도(9블록) — 블록별 올해 목표와 이번 달 실천계획·결과
${blockText}
${blockActText ? `
## 블록에 걸어 둔 일의 이번 달 실적(루틴 실천일·프로젝트 끝낸 할일·반복업무 횟수)
${blockActText}
` : ''}`;
  }

  // 9블록이 있으면 블록별 돌아보기, 없고 월실천계획만 있으면 영역별, 둘 다 없으면 계획 세우기 권유
  const review = blockText
    ? `## 관심 지도로 본 한 달
계획·결과·실적이 있는 블록마다 아래 형식으로. 빈 블록은 마지막에 한 줄로 이름만 모아 「이번 달 손대지 않은 블록」으로 짚되 탓하지 마세요.

### 영역 · 키워드
- **계획** 한 줄 요약
- **실제** 결과와 실적 숫자(예: 걷기 9/13일). 결과도 실적도 없으면 성찰에서 보이는 흔적으로 짐작하고 짐작이라고 밝히기
- **올해 목표에 비추어** 한 줄 — 가까워졌는지, 무엇이 막았는지`
    : monthlyPlan
      ? `## 실천계획 돌아보기
영역(자기계발·관계·업무/재정)마다 **계획** · **실제** · **한 줄 평가** 를 목록으로.`
      : `## 실천계획 돌아보기
이번 달은 실천계획이 없었습니다. 계획 › 관심·목표 관리에서 블록마다 이번 달 계획 한 줄을 적어 보자고 한 문장으로 권하세요.`;

  prompt += `
## 일일 성찰 요약
${reflectionsText}

---

위 기록으로 이번 달 성찰을 써 주세요. 전체 1,300~1,900자.

${REFLECTION_PRINCIPLES}

[구성 — 이 순서, 이 제목 그대로]
# 월간 성찰 (${monthStart.substring(0, 7)})

## 이번 달 한 줄
한 달을 가장 잘 보여 주는 흐름이나 장면 한 문장.

${review}

## 잘한 점
- 2~3개. 각 줄: **무엇을** — 근거.

## 걸린 점
- 2개 이하. 여러 날 성찰에 반복된 것(예: 같은 아쉬움이 몇 번 나왔는지)을 근거로.

## 다음 달 한 걸음
- 3개 이하. 가능하면 블록마다 하나씩, 그 블록의 올해 목표와 이어지게. 「언제 · 무엇을 · 얼마나」. 이번 달 못 한 계획은 그대로 다시 걸지 말고 줄이거나 쪼개서.

## 한 마디
이 사람의 이번 달에만 할 수 있는 말 1~2문장.`;

  return prompt;
}

// ━━━━━━━━━━━━━━ 블록별 이번 달 실적(걸린 루틴·프로젝트·반복업무) — 월간만 (2026-11-30)
// 화면(src/utils/blockMonth.js blockMonthSummary)과 같은 규칙. 바꾸면 같이 바꾼다(tests/reflection-blocks.test.js가 대조)
const BM_SLOT: Record<string, string> = { morning: '모닝', daytime: '데이', night: '나이트' };
const bmKey = (slot: string, title: string) => `${slot}\u0000${String(title ?? '').trim()}`;
const bmSched = (r: any) => { const s = r?.schedule; if (typeof s !== 'string') return s || null; try { return JSON.parse(s); } catch { return null; } };
function bmDueOn(r: any, date: string): boolean {
  const s = bmSched(r);
  if (!s) return false;
  const from = s.active_from_date || r.created_at?.slice(0, 10);
  if (!from || from > date) return false;
  const del = r.deleted_at?.slice(0, 10);
  if (del && del <= date) return false;
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (s.day_type === 'weekday' && (dow === 0 || dow === 6)) return false;
  if (s.day_type === 'weekend' && !(dow === 0 || dow === 6)) return false;
  if (s.type === 'daily') return true;
  if (s.type === 'weekly') return (s.days || []).includes(dow === 0 ? 7 : dow);
  if (s.type === 'monthly') return s.month === `${date.slice(0, 7)}-01`;
  return false;
}
function bmDays(from: string, to: string) {
  const out: string[] = [];
  const [y, m, d] = from.split('-').map(Number);
  for (let t = Date.UTC(y, m - 1, d); ; t += 86400000) { const s = new Date(t).toISOString().slice(0, 10); if (s > to) break; out.push(s); }
  return out;
}
/** 블록 id → 실적 줄들. until = 셀 마지막 날(지난달은 말일, 이번 달은 오늘) */
function blockActivityLines(t: any, blockIds: string[], monthStart: string, monthEnd: string, until: string) {
  const days = bmDays(monthStart, until);
  const out: Record<string, string[]> = Object.fromEntries(blockIds.map((id) => [id, []]));
  const byKey = new Map<string, any[]>();
  for (const r of t.routines || []) { const k = bmKey(bmSched(r)?.category || 'morning', r.title); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k)!.push(r); }
  const keyOf = new Map((t.routines || []).map((r: any) => [r.id, bmKey(bmSched(r)?.category || 'morning', r.title)]));
  for (const s of t.settings || []) {
    if (!out[s.block_id]) continue;
    const k = bmKey(s.slot, s.title);
    const rows = byKey.get(k) || [];
    const due = days.filter((d) => rows.some((r) => bmDueOn(r, d))).length;
    const checks = new Set((t.logs || []).filter((l: any) => l.date >= monthStart && l.date <= until && keyOf.get(l.routine_id) === k).map((l: any) => l.date)).size;
    out[s.block_id].push(`걸린 루틴 「${String(s.title).trim()}」(${BM_SLOT[s.slot] || s.slot}): ${due ? `${checks}/${due}일 실천` : '이번 달 할 날 없음'}`);
  }
  for (const p of t.projects || []) {
    if (!out[p.block_id]) continue;
    const tasks = (t.projectTasks || []).filter((x: any) => x.project_id === p.id && !x.deleted_at);
    const done = tasks.filter((x: any) => x.is_done && x.done_at && x.done_at.slice(0, 10) >= monthStart && x.done_at.slice(0, 10) <= monthEnd).length;
    out[p.block_id].push(`걸린 프로젝트 「${p.name}」: 이번 달 끝낸 할일 ${done}개, 남은 할일 ${tasks.filter((x: any) => !x.is_done).length}개`);
  }
  for (const r of t.recurring || []) {
    if (!out[r.block_id]) continue;
    const mine = (t.recurringTodos || []).filter((x: any) => x.recurring_task_id === r.id && !x.deleted_at && x.date >= monthStart && x.date <= until);
    if (mine.length) out[r.block_id].push(`걸린 반복업무 「${r.title}」: ${mine.filter((x: any) => x.is_done).length}/${mine.length}번`);
  }
  return out;
}
async function collectBlockActivity(supabase: any, userId: string, blockIds: string[], monthStart: string, monthEnd: string, until: string) {
  try {
    const q = (p: any) => p.then(({ data, error }: any) => (error ? [] : data || []));
    const [routines, logs, settings, projects, projectTasks, recurring, recurringTodos] = await Promise.all([
      q(supabase.from('routines').select('id, title, schedule, created_at, deleted_at').eq('user_id', userId)),
      q(supabase.from('routine_logs').select('routine_id, date').eq('user_id', userId).eq('checked', true).gte('date', monthStart).lte('date', monthEnd)),
      q(supabase.from('routine_settings').select('slot, title, block_id').eq('user_id', userId).not('block_id', 'is', null)),
      q(supabase.from('projects').select('id, name, block_id').eq('user_id', userId).is('deleted_at', null).not('block_id', 'is', null)),
      q(supabase.from('project_tasks').select('project_id, is_done, done_at, deleted_at').eq('user_id', userId)),
      q(supabase.from('recurring_tasks').select('id, title, block_id').eq('user_id', userId).is('deleted_at', null).not('block_id', 'is', null)),
      q(supabase.from('todos').select('recurring_task_id, date, is_done, deleted_at').eq('user_id', userId).not('recurring_task_id', 'is', null).gte('date', monthStart).lte('date', monthEnd)),
    ]);
    return blockActivityLines({ routines, logs, settings, projects, projectTasks, recurring, recurringTodos }, blockIds, monthStart, monthEnd, until);
  } catch (e) {
    console.warn('[블록 실적 읽기 실패 — 계획만 사용]', e);
    return null;
  }
}
function blockActivityText(bp: any[] | null, act: Record<string, string[]> | null) {
  if (!bp?.length || !act) return '';
  return bp.filter((b) => act[b.id]?.length).map((b) => `### ${b.domain} · ${b.keyword}\n${act[b.id].map((l) => `- ${l}`).join('\n')}`).join('\n\n');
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
