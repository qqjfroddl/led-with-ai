-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 이번 달 실천계획 「되새김」 기록 (2026-12-02 소장님 승인)
-- 목표·계획은 자주 읽어야 한다 → 관심·목표 화면에서 「오늘 되새김 ✓」을 누를 때마다 한 줄씩 쌓는다.
-- 화면은 「오늘 N번 · 이번 달 N번」을 센다. 1분 안에 다시 누른 것은 앱이 세지 않는다(실수 막기).
-- 누른 시각(read_at)은 서버 시각으로만 들어간다(INSERT 권한을 user_id·month 칸에만 줌).
-- ⚠️ 기존 표·데이터는 바꾸지 않는다. 되돌리기: DROP TABLE IF EXISTS public.plan_reads;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
BEGIN;
CREATE TABLE IF NOT EXISTS public.plan_reads (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  month date NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),  -- 몇 월 계획을 읽었나(그 달 1일)
  read_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_reads_user_month ON public.plan_reads (user_id, month, read_at);

ALTER TABLE public.plan_reads ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE cond text := 'user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = ''approved'' AND (p.expires_at IS NULL OR p.expires_at >= CURRENT_DATE))';
BEGIN
  EXECUTE 'DROP POLICY IF EXISTS plan_reads_select_own_approved ON public.plan_reads';
  EXECUTE format('CREATE POLICY plan_reads_select_own_approved ON public.plan_reads FOR SELECT USING (%s)', cond);
  EXECUTE 'DROP POLICY IF EXISTS plan_reads_insert_own_approved ON public.plan_reads';
  EXECUTE format('CREATE POLICY plan_reads_insert_own_approved ON public.plan_reads FOR INSERT WITH CHECK (%s)', cond);
END $$;
REVOKE ALL ON public.plan_reads FROM anon;
REVOKE ALL ON public.plan_reads FROM authenticated; -- Supabase 기본 권한(ALL)을 걷고 필요한 것만
GRANT SELECT ON public.plan_reads TO authenticated;
GRANT INSERT (user_id, month) ON public.plan_reads TO authenticated;
COMMIT;
