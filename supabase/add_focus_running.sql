-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 인생관리 2.0 — 진행 중 집중 타이머를 기기 사이에 잇기 (2026-11-30 소장님 결정)
-- 지금까지 돌아가는 타이머는 그 기기 브라우저에만 있어서 폰·PC·대시보드가 서로 몰랐다.
--  ① focus_running: 사용자마다 한 줄 = 지금 돌아가는(또는 끝 질문 대기 중인) 타이머 하나. 비면 run = NULL
--  ② focus_sessions.run_id: 같은 타이머 한 번이 두 기기에서 동시에 끝나도 집중 시간이 두 번 쌓이지 않게
-- 새 표 하나 + 기존 표에 빈 칸 하나. 기존 데이터·보안 규칙은 그대로다. 되돌리기 = 맨 아래
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

BEGIN;

CREATE TABLE IF NOT EXISTS public.focus_running (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  run jsonb,                                       -- 타이머 상태(timerCore의 run 모양). NULL = 돌아가는 타이머 없음
  updated_at timestamptz NOT NULL DEFAULT now()    -- 서버 시각 — 기기마다 시계가 달라도 「누가 나중인가」를 이걸로 가린다
);
COMMENT ON TABLE public.focus_running IS '진행 중 집중 타이머(사용자당 1줄) — 폰·PC·대시보드가 같은 타이머를 본다';

-- 고칠 때마다 updated_at을 서버 시각으로
CREATE OR REPLACE FUNCTION public.focus_running_touch() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_focus_running_touch ON public.focus_running;
CREATE TRIGGER trg_focus_running_touch BEFORE INSERT OR UPDATE ON public.focus_running
  FOR EACH ROW EXECUTE FUNCTION public.focus_running_touch();

-- 보안: 2단계 표들과 같은 규칙(본인 + 승인된 사용자)
ALTER TABLE public.focus_running ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE
  cond text := 'user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = ''approved'' AND (p.expires_at IS NULL OR p.expires_at >= CURRENT_DATE))';
BEGIN
  EXECUTE 'DROP POLICY IF EXISTS focus_running_select_own_approved ON public.focus_running';
  EXECUTE format('CREATE POLICY focus_running_select_own_approved ON public.focus_running FOR SELECT USING (%s)', cond);
  EXECUTE 'DROP POLICY IF EXISTS focus_running_insert_own_approved ON public.focus_running';
  EXECUTE format('CREATE POLICY focus_running_insert_own_approved ON public.focus_running FOR INSERT WITH CHECK (%s)', cond);
  EXECUTE 'DROP POLICY IF EXISTS focus_running_update_own_approved ON public.focus_running';
  EXECUTE format('CREATE POLICY focus_running_update_own_approved ON public.focus_running FOR UPDATE USING (%s) WITH CHECK (%s)', cond, cond);
  EXECUTE 'DROP POLICY IF EXISTS focus_running_delete_own_approved ON public.focus_running';
  EXECUTE format('CREATE POLICY focus_running_delete_own_approved ON public.focus_running FOR DELETE USING (%s)', cond);
END $$;

-- 같은 타이머 한 번 = 기록 한 줄 (옛 기록은 run_id가 비어 있어 영향 없음)
ALTER TABLE public.focus_sessions ADD COLUMN IF NOT EXISTS run_id text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_focus_sessions_user_run ON public.focus_sessions (user_id, run_id) WHERE run_id IS NOT NULL;

COMMIT;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 되돌리기 (필요할 때만)
-- DROP INDEX IF EXISTS public.uq_focus_sessions_user_run;
-- ALTER TABLE public.focus_sessions DROP COLUMN IF EXISTS run_id;
-- DROP TABLE IF EXISTS public.focus_running;
-- DROP FUNCTION IF EXISTS public.focus_running_touch();
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
