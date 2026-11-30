-- 인생관리 2.0 — 9블록 「의미 한 줄」 AI 추천 사용량(하루 10회 상한)을 같은 표에서 센다 (2026-11-30)
-- ai_usage_counters 종류(scope)에 'block_suggest' 추가. period_key는 서울 날짜 'YYYY-MM-DD'. 기존 데이터 그대로.
ALTER TABLE public.ai_usage_counters DROP CONSTRAINT IF EXISTS ai_usage_counters_scope_check;
ALTER TABLE public.ai_usage_counters ADD CONSTRAINT ai_usage_counters_scope_check CHECK (scope IN (
  'weekly_reflection', 'monthly_reflection', 'yearly_reflection', 'monthly_plan', 'yearly_goal_feedback', 'block_suggest'
));
-- 되돌리기
-- DELETE FROM public.ai_usage_counters WHERE scope = 'block_suggest';
-- ALTER TABLE public.ai_usage_counters DROP CONSTRAINT IF EXISTS ai_usage_counters_scope_check;
-- ALTER TABLE public.ai_usage_counters ADD CONSTRAINT ai_usage_counters_scope_check CHECK (scope IN ('weekly_reflection', 'monthly_reflection', 'yearly_reflection', 'monthly_plan', 'yearly_goal_feedback'));
