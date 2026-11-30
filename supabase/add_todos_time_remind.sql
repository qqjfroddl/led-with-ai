-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 인생관리 2.0 — 할일 시각·알림 (2026-11-30 소장님 피드백: "오늘 시간 약속이 있으면 … 알람이 울리도록, 시간도 표시")
-- todos에 칸 2개 추가(비어 있어도 됨) + 발송 기록(push_log) 종류에 'todo' 추가. 기존 데이터·보안 규칙은 그대로.
--   due_time      : 그 할일의 시각(예 14:00). 비어 있으면 시각 없음
--   remind_before : 몇 분 전에 폰 알림(0 = 정각). 비어 있으면 알림 없음
-- 보내기: /api/push-tick(1분마다)이 오늘 할일 중 「시각 - remind_before」가 된 것을 고른다. 같은 알림은 push_log로 한 번만.
-- 되돌리기 = 맨 아래
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

BEGIN;

ALTER TABLE public.todos ADD COLUMN IF NOT EXISTS due_time time;
ALTER TABLE public.todos ADD COLUMN IF NOT EXISTS remind_before smallint;
ALTER TABLE public.todos DROP CONSTRAINT IF EXISTS todos_remind_before_check;
ALTER TABLE public.todos ADD CONSTRAINT todos_remind_before_check CHECK (remind_before IS NULL OR remind_before BETWEEN 0 AND 1440);
COMMENT ON COLUMN public.todos.due_time IS '할일 시각(오늘 화면 시간 표시·알림 기준). 비어 있으면 시각 없음';
COMMENT ON COLUMN public.todos.remind_before IS '몇 분 전 폰 알림(0=정각). 비어 있으면 알림 없음';

-- 알림을 건 오늘 할일만 빠르게 찾는다(전체 할일 5만여 건 중 극소수)
CREATE INDEX IF NOT EXISTS idx_todos_remind ON public.todos (date) WHERE remind_before IS NOT NULL AND due_time IS NOT NULL;

ALTER TABLE public.push_log DROP CONSTRAINT IF EXISTS push_log_kind_check;
ALTER TABLE public.push_log ADD CONSTRAINT push_log_kind_check CHECK (kind IN ('routine', 'morning', 'evening', 'test', 'todo'));

COMMIT;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 되돌리기 (필요할 때만)
-- DELETE FROM public.push_log WHERE kind = 'todo';
-- ALTER TABLE public.push_log DROP CONSTRAINT IF EXISTS push_log_kind_check;
-- ALTER TABLE public.push_log ADD CONSTRAINT push_log_kind_check CHECK (kind IN ('routine', 'morning', 'evening', 'test'));
-- DROP INDEX IF EXISTS public.idx_todos_remind;
-- ALTER TABLE public.todos DROP CONSTRAINT IF EXISTS todos_remind_before_check;
-- ALTER TABLE public.todos DROP COLUMN IF EXISTS remind_before;
-- ALTER TABLE public.todos DROP COLUMN IF EXISTS due_time;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
