-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 인생관리 2.0 — 2단계: 루틴 설정 · 집중 시간 · 오늘의 문장
-- ⚠️ 이 파일은 생성물이다. 고칠 땐 supabase/v2_phase2.template.sql을 고치고
--    `node scripts/build-v2-phase2-sql.mjs`로 다시 만든다(문장 데이터: supabase/seed_quotes.json)
-- 기존 테이블은 바꾸지 않는다. 새 테이블 5개만 만든다. 되돌리기 = 맨 아래 DROP
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

BEGIN;

-- ① 루틴 설정: 루틴은 달마다 제목으로 다시 만들어지므로(routines 행이 바뀜) 설정은 「시간대+제목」을 열쇠로 따로 둔다.
--    다음 달로 루틴을 복사해도 설정이 따라간다. 제목을 바꾸면 새 루틴으로 본다.
CREATE TABLE IF NOT EXISTS public.routine_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  slot text NOT NULL CHECK (slot IN ('morning', 'daytime', 'night')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  area text CHECK (area IS NULL OR area IN ('work', 'job', 'self_dev', 'personal')),   -- 할일과 같은 4영역(선택)
  time_of_day time,                                                                     -- 하는 시각(선택)
  remind boolean NOT NULL DEFAULT false,                                                -- 그 시각에 폰 알림(3단계)
  reflection_link boolean NOT NULL DEFAULT false,                                       -- 성찰 저장 시 자동 체크
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, slot, title),
  CHECK (NOT remind OR time_of_day IS NOT NULL)                                         -- 알림을 켜려면 시각이 있어야
);
CREATE INDEX IF NOT EXISTS idx_routine_settings_remind ON public.routine_settings (time_of_day) WHERE remind;

-- ② 집중 시간: 타이머 한 번 = 한 줄. 할일·루틴 옆 「⏱ 40분」은 합계로 계산
CREATE TABLE IF NOT EXISTS public.focus_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('todo', 'routine', 'free')),
  item_id uuid,                                                   -- free면 NULL. 할일·루틴이 지워져도 기록은 남김
  day date NOT NULL,                                              -- 사용자 시간대 기준 날짜
  minutes int NOT NULL CHECK (minutes BETWEEN 1 AND 600),
  started_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'free') = (item_id IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_focus_sessions_user_day ON public.focus_sessions (user_id, day);

-- ③ 오늘의 문장: 묶음 + 문장(모두가 읽음, 관리자만 고침) / 내 문장(본인만)
CREATE TABLE IF NOT EXISTS public.quote_sets (
  id text PRIMARY KEY,
  label text NOT NULL,
  note text,
  sort int NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS public.quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id text NOT NULL REFERENCES public.quote_sets(id) ON DELETE CASCADE,
  sort int NOT NULL,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 500),
  source text,
  topic text,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (set_id, sort)
);
CREATE TABLE IF NOT EXISTS public.user_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_quotes_user ON public.user_quotes (user_id);

DROP TRIGGER IF EXISTS set_updated_at_routine_settings ON public.routine_settings;
CREATE TRIGGER set_updated_at_routine_settings BEFORE UPDATE ON public.routine_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS: 개인 데이터 3개 = 본인 + 승인·만료 전 (9블록과 같은 조건)
DO $$
DECLARE
  t text;
  cond text := 'user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = ''approved'' AND (p.expires_at IS NULL OR p.expires_at >= CURRENT_DATE))';
BEGIN
  FOREACH t IN ARRAY ARRAY['routine_settings', 'focus_sessions', 'user_quotes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select_own_approved', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (%s)', t || '_select_own_approved', t, cond);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert_own_approved', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (%s)', t || '_insert_own_approved', t, cond);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update_own_approved', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE USING (%s) WITH CHECK (%s)', t || '_update_own_approved', t, cond, cond);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete_own_approved', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE USING (%s)', t || '_delete_own_approved', t, cond);
  END LOOP;
END $$;

-- 공용 문장 2개 = 로그인한 승인 사용자는 읽기, 고치기는 관리자만
DO $$
DECLARE
  t text;
  reader text := 'EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = ''approved'' AND (p.expires_at IS NULL OR p.expires_at >= CURRENT_DATE))';
  admin text := 'EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = ''admin'')';
BEGIN
  FOREACH t IN ARRAY ARRAY['quote_sets', 'quotes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select_approved', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (%s)', t || '_select_approved', t, reader);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_write_admin', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', t || '_write_admin', t, admin, admin);
  END LOOP;
END $$;

-- 문장 묶음과 문장(시안 v11 · 위키 인생관리시스템/방법론 기준 후보 — 최종 선정은 소장님·세중)
-- ⚠️ 성경(개역개정)은 앱 공개 전 대한성서공회 사용 허락 기준 확인 필요 — 확인 전엔 enabled=false로 바꿀 수 있다
INSERT INTO public.quote_sets (id, label, note, sort) VALUES
  ('book', '인생관리', '박재현 · 인생관리시스템', 1),
  ('saying', '명언', NULL, 2),
  ('bible', '성경', '네비게이토 주제별 성경 60구절 · 개역개정', 3)
ON CONFLICT (id) DO NOTHING;

-- @@QUOTES@@

COMMIT;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 되돌리기 (필요할 때만)
-- DROP TABLE IF EXISTS public.user_quotes, public.quotes, public.quote_sets, public.focus_sessions, public.routine_settings;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
