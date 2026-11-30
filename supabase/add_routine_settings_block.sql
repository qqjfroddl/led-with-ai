-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 루틴을 9블록에 걸기 — routine_settings에 block_id 칸 하나 (2026-11-30 소장님 승인)
--
-- 왜 routine_settings인가: routines 행은 달마다·저장할 때마다 다시 만들어진다. 루틴 행에 걸면 다음 달에 풀린다.
-- 루틴 설정은 「시간대 + 제목」이 열쇠라 다음 달로 복사해도 따라간다(알림 시각과 같은 방식).
-- 복합 FK로 남의 블록에는 못 건다. 블록 행이 지워지면 block_id만 비운다(프로젝트·반복업무와 같음).
-- ⚠️ 기존 데이터는 바꾸지 않는다(새 칸은 NULL). RLS는 기존 정책(본인·승인)이 그대로 적용된다.
-- 되돌리기:
--   ALTER TABLE public.routine_settings DROP CONSTRAINT IF EXISTS routine_settings_block_fk, DROP COLUMN IF EXISTS block_id;
-- 실행 위치: Supabase SQL Editor
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
BEGIN;
ALTER TABLE public.routine_settings ADD COLUMN IF NOT EXISTS block_id uuid;
ALTER TABLE public.routine_settings DROP CONSTRAINT IF EXISTS routine_settings_block_fk;
ALTER TABLE public.routine_settings ADD CONSTRAINT routine_settings_block_fk
  FOREIGN KEY (block_id, user_id) REFERENCES public.life_blocks (id, user_id) ON DELETE SET NULL (block_id);
CREATE INDEX IF NOT EXISTS idx_routine_settings_block ON public.routine_settings (block_id) WHERE block_id IS NOT NULL;
COMMIT;
