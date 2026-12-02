-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 되새김을 9블록마다 따로 (2026-12-02 소장님: 「전체가 아니라 블록별로 하나씩 — 바쁘면 9개 다 보기 어렵다」)
-- plan_reads에 어느 블록을 되새겼는지(block_id) 칸을 더한다. 블록은 본인 것만(복합 FK).
-- 앞서 쌓인 「전체 되새김」 줄(block_id 없음)은 지우지 않고 남겨 둔다(화면에서는 세지 않음).
-- 새로 넣는 줄은 블록이 꼭 있어야 한다(NOT VALID — 예전 줄은 검사하지 않음).
-- 블록을 지우면 그 블록 되새김도 함께 지워진다(블록 「내려놓기」는 지우는 게 아니라 그대로 남는다).
-- 되돌리기: ALTER TABLE public.plan_reads DROP COLUMN IF EXISTS block_id;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
BEGIN;
ALTER TABLE public.plan_reads ADD COLUMN IF NOT EXISTS block_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plan_reads_block_owner_fk') THEN
    ALTER TABLE public.plan_reads ADD CONSTRAINT plan_reads_block_owner_fk
      FOREIGN KEY (block_id, user_id) REFERENCES public.life_blocks (id, user_id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plan_reads_block_required') THEN
    ALTER TABLE public.plan_reads ADD CONSTRAINT plan_reads_block_required CHECK (block_id IS NOT NULL) NOT VALID;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS plan_reads_user_month_block ON public.plan_reads (user_id, month, block_id);
GRANT INSERT (block_id) ON public.plan_reads TO authenticated;
COMMIT;
