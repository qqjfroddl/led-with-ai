-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 인생관리 2.0 — 3단계: 폰 알림(웹 푸시)
-- 기존 테이블은 바꾸지 않는다. 새 테이블 3개. 예약 실행은 create_v2_phase3_cron.sql(따로 실행)
-- 되돌리기 = 맨 아래 DROP
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

BEGIN;

-- ① 알림 받을 기기(브라우저·홈 화면 앱마다 하나). endpoint는 기기별 고유 주소
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%'),
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz,
  fail_count int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions (user_id);

-- ② 하루 고정 알림 시각(아침 계획·밤 성찰). 비우면 안 보냄
CREATE TABLE IF NOT EXISTS public.notification_prefs (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  morning_time time,
  evening_time time,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ③ 보낸 기록 — 같은 날 같은 알림은 한 번만(고유 키). 서버(서비스 키)만 쓴다
CREATE TABLE IF NOT EXISTS public.push_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('routine', 'morning', 'evening', 'test')),
  ref text NOT NULL,
  day date NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  delivered int NOT NULL DEFAULT 0,
  UNIQUE (user_id, kind, ref, day)
);
CREATE INDEX IF NOT EXISTS idx_push_log_day ON public.push_log (day);

DROP TRIGGER IF EXISTS set_updated_at_notification_prefs ON public.notification_prefs;
CREATE TRIGGER set_updated_at_notification_prefs BEFORE UPDATE ON public.notification_prefs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS: 구독·시각 = 본인 + 승인·만료 전. 발송 기록 = 정책 없음(사용자 접근 불가, 서비스 키만)
DO $$
DECLARE
  t text;
  cond text := 'user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = ''approved'' AND (p.expires_at IS NULL OR p.expires_at >= CURRENT_DATE))';
BEGIN
  FOREACH t IN ARRAY ARRAY['push_subscriptions', 'notification_prefs'] LOOP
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
ALTER TABLE public.push_log ENABLE ROW LEVEL SECURITY;

COMMIT;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 되돌리기 (필요할 때만 — 먼저 cron 작업을 지운다: SELECT cron.unschedule('led-push-tick');)
-- DROP TABLE IF EXISTS public.push_log, public.notification_prefs, public.push_subscriptions;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
