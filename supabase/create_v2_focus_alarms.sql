-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 인생관리 2.0 — 집중 타이머가 끝나면 폰 알림 (2026-11-30 소장님 피드백 1-e)
-- 새 테이블 1개. 기존 테이블은 바꾸지 않는다. 되돌리기 = 맨 아래 DROP
-- 흐름: 앱이 타이머를 시작·연장·다시 시작할 때 「끝날 시각」을 적고, 그만·멈춤·답하면 지운다.
--       /api/push-tick(1분마다)이 끝날 시각이 지난 줄을 지우면서(DELETE … RETURNING) 그 사람 기기로 보낸다.
--       지우면서 가져가므로 동시에 두 번 불려도 한 번만 보낸다.
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

BEGIN;

CREATE TABLE IF NOT EXISTS public.focus_alarms (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE, -- 타이머는 한 사람에 하나
  due_at timestamptz NOT NULL,
  title text CHECK (title IS NULL OR char_length(title) <= 200),
  minutes int CHECK (minutes IS NULL OR minutes BETWEEN 1 AND 600),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_focus_alarms_due ON public.focus_alarms (due_at);

DO $$
DECLARE
  t text := 'focus_alarms';
  cond text := 'user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = ''approved'' AND (p.expires_at IS NULL OR p.expires_at >= CURRENT_DATE))';
BEGIN
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select_own_approved', t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (%s)', t || '_select_own_approved', t, cond);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert_own_approved', t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (%s)', t || '_insert_own_approved', t, cond);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update_own_approved', t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE USING (%s) WITH CHECK (%s)', t || '_update_own_approved', t, cond, cond);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete_own_approved', t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE USING (%s)', t || '_delete_own_approved', t, cond);
END $$;

COMMIT;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 되돌리기 (필요할 때만)
-- DROP TABLE IF EXISTS public.focus_alarms;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
