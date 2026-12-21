-- 앱 전체 설정 한 줄짜리 표 — 첫 값: AI 하루 10번 제한 스위치 (2026-12-21 소장님 요청: 교육 중 끄기)
-- 읽기: 로그인한 사용자 누구나(AI 함수가 사용자 권한으로 읽는다. 민감한 값은 넣지 않는다)
-- 쓰기: 관리자만(public.is_admin()). 지우기 정책 없음 = 아무도 못 지움
BEGIN;
CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{1,60}$'),
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);
DROP TRIGGER IF EXISTS set_updated_at_app_settings ON public.app_settings;
CREATE TRIGGER set_updated_at_app_settings BEFORE UPDATE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_settings_select_auth ON public.app_settings;
CREATE POLICY app_settings_select_auth ON public.app_settings FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS app_settings_insert_admin ON public.app_settings;
CREATE POLICY app_settings_insert_admin ON public.app_settings FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS app_settings_update_admin ON public.app_settings;
CREATE POLICY app_settings_update_admin ON public.app_settings FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
INSERT INTO public.app_settings (key, value) VALUES ('ai_daily_cap', '{"on": true}') ON CONFLICT (key) DO NOTHING;
COMMIT;
-- 되돌리기: DROP TABLE IF EXISTS public.app_settings;  (AI 함수는 표가 없으면 제한을 건다)
