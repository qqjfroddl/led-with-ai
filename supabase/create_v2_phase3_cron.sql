-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 인생관리 2.0 — 3단계 예약 실행: 1분마다 /api/push-tick 호출(pg_cron + pg_net)
-- Vercel 무료 플랜 크론은 하루 1번이라 Supabase 쪽에서 부른다.
-- 실행 전 금고(Vault)에 비밀 2개를 넣는다(값은 이 파일에 적지 않는다):
--   SELECT vault.create_secret('<PUSH_TICK_SECRET 값>', 'led_push_tick_secret');
--   SELECT vault.create_secret('<호출 주소>', 'led_push_tick_url');
--     · 발표 전(미리보기): https://led-with-ai-git-v2-qqjfroddls-projects.vercel.app/api/push-tick?x-vercel-protection-bypass=<우회 토큰>
--     · 발표 뒤(운영):     https://led-with-ai.vercel.app/api/push-tick
--   주소를 바꿀 땐: SELECT vault.update_secret((SELECT id FROM vault.secrets WHERE name='led_push_tick_url'), '<새 주소>');
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.unschedule('led-push-tick') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'led-push-tick');
SELECT cron.schedule(
  'led-push-tick',
  '* * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'led_push_tick_url'),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'led_push_tick_secret'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);

-- 확인: SELECT jobid, schedule, active FROM cron.job WHERE jobname = 'led-push-tick';
--       SELECT status_code, created FROM net._http_response ORDER BY created DESC LIMIT 5;
-- 멈추기: SELECT cron.unschedule('led-push-tick');
