-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 인생관리 2.0 — 구글 캘린더 가져오기(비공개 iCal 주소 방식, 2026-11-30 소장님 확정)
-- ① calendar_feeds: 사용자가 붙여넣은 구글 캘린더 「비공개 주소(iCal)」. 주소는 비밀값이라
--    화면(로그인 사용자)은 넣고·바꾸고·지울 수만 있고 다시 읽을 수 없다(칸 단위 권한). 읽기는 서버(서비스 키)만.
-- ② todos.calendar_event_key: 구글 일정에서 가져온 할일 표시(같은 일정·같은 날 두 번 안 들어오게)
-- 되돌리기 = 맨 아래
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

BEGIN;

CREATE TABLE IF NOT EXISTS public.calendar_feeds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT '구글 캘린더' CHECK (char_length(btrim(label)) BETWEEN 1 AND 40),
  url text NOT NULL CHECK (url ~ '^https://calendar\.google\.com/calendar/ical/[^\s]+\.ics$' AND char_length(url) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_ok_at timestamptz,
  last_error text
);
CREATE INDEX IF NOT EXISTS idx_calendar_feeds_user ON public.calendar_feeds (user_id);

ALTER TABLE public.todos ADD COLUMN IF NOT EXISTS calendar_event_key text;
COMMENT ON COLUMN public.todos.calendar_event_key IS '구글 캘린더에서 가져온 할일: 일정 UID@시작시각. 같은 날 같은 일정 중복 방지';
CREATE UNIQUE INDEX IF NOT EXISTS uq_todos_calendar_event ON public.todos (user_id, date, calendar_event_key)
  WHERE calendar_event_key IS NOT NULL AND deleted_at IS NULL;

DO $$
DECLARE
  t text := 'calendar_feeds';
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

-- 칸 단위 권한: 화면은 url을 읽을 수 없다(넣기·바꾸기·지우기만)
REVOKE ALL ON public.calendar_feeds FROM anon, authenticated;
GRANT SELECT (id, user_id, label, created_at, last_ok_at, last_error) ON public.calendar_feeds TO authenticated;
GRANT INSERT (user_id, label, url) ON public.calendar_feeds TO authenticated;
GRANT UPDATE (label, url) ON public.calendar_feeds TO authenticated;
GRANT DELETE ON public.calendar_feeds TO authenticated;

COMMIT;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 되돌리기 (필요할 때만)
-- DROP INDEX IF EXISTS public.uq_todos_calendar_event;
-- ALTER TABLE public.todos DROP COLUMN IF EXISTS calendar_event_key;
-- DROP TABLE IF EXISTS public.calendar_feeds;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
