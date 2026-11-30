-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 계정 단위 개인 설정 — 지금은 「할일 영역」 켜고 끄기 하나 (2026-11-30 소장님 승인)
-- 꾸미기(색·카드 배치)는 기기별 localStorage지만, 할일을 나누는 방식은 기기마다 다르면 헷갈려서 계정에 둔다.
-- profiles는 권한 칸(status·role)이 있어 손대지 않고 표를 따로 만든다. 행이 없으면 4영역 모두 켬(앱 기본값).
-- ⚠️ 기존 표·데이터는 바꾸지 않는다. 되돌리기: DROP TABLE IF EXISTS public.user_prefs;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
BEGIN;
CREATE TABLE IF NOT EXISTS public.user_prefs (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  todo_areas text[] NOT NULL DEFAULT ARRAY['work', 'job', 'self_dev', 'personal']
    CHECK (cardinality(todo_areas) BETWEEN 1 AND 4 AND todo_areas <@ ARRAY['work', 'job', 'self_dev', 'personal']),
  updated_at timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS set_updated_at_user_prefs ON public.user_prefs;
CREATE TRIGGER set_updated_at_user_prefs BEFORE UPDATE ON public.user_prefs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_prefs ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE cond text := 'user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = ''approved'' AND (p.expires_at IS NULL OR p.expires_at >= CURRENT_DATE))';
BEGIN
  EXECUTE 'DROP POLICY IF EXISTS user_prefs_select_own_approved ON public.user_prefs';
  EXECUTE format('CREATE POLICY user_prefs_select_own_approved ON public.user_prefs FOR SELECT USING (%s)', cond);
  EXECUTE 'DROP POLICY IF EXISTS user_prefs_insert_own_approved ON public.user_prefs';
  EXECUTE format('CREATE POLICY user_prefs_insert_own_approved ON public.user_prefs FOR INSERT WITH CHECK (%s)', cond);
  EXECUTE 'DROP POLICY IF EXISTS user_prefs_update_own_approved ON public.user_prefs';
  EXECUTE format('CREATE POLICY user_prefs_update_own_approved ON public.user_prefs FOR UPDATE USING (%s) WITH CHECK (%s)', cond, cond);
END $$;
REVOKE ALL ON public.user_prefs FROM anon;
REVOKE ALL ON public.user_prefs FROM authenticated; -- Supabase 기본 권한(ALL)을 걷고 필요한 것만
GRANT SELECT, INSERT, UPDATE ON public.user_prefs TO authenticated;
COMMIT;
