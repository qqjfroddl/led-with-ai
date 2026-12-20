-- 하루 AI 공용 상한(모든 AI 기능 합쳐 한 사람 하루 10번) — 2026-12-21 소장님 승인
-- ai_usage_counters 종류(scope)에 'ai_daily' 추가. period_key는 서울 날짜 'YYYY-MM-DD'. 기존 데이터·기존 종류 그대로.
-- 세는 곳: supabase/functions/*/index.ts 의 @daily-cap 블록(관리자는 막지 않고 횟수만 센다)
BEGIN;
ALTER TABLE public.ai_usage_counters DROP CONSTRAINT IF EXISTS ai_usage_counters_scope_check;
ALTER TABLE public.ai_usage_counters ADD CONSTRAINT ai_usage_counters_scope_check CHECK (scope IN (
  'weekly_reflection', 'monthly_reflection', 'yearly_reflection', 'monthly_plan', 'yearly_goal_feedback', 'block_suggest', 'ai_daily'
));
COMMIT;
-- 확인: select pg_get_constraintdef(oid) from pg_constraint where conname = 'ai_usage_counters_scope_check';
-- 되돌리기
-- DELETE FROM public.ai_usage_counters WHERE scope = 'ai_daily';
-- ALTER TABLE public.ai_usage_counters DROP CONSTRAINT IF EXISTS ai_usage_counters_scope_check;
-- ALTER TABLE public.ai_usage_counters ADD CONSTRAINT ai_usage_counters_scope_check CHECK (scope IN ('weekly_reflection', 'monthly_reflection', 'yearly_reflection', 'monthly_plan', 'yearly_goal_feedback', 'block_suggest'));
