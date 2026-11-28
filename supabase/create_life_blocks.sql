-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 9블록(내 관심 지도) — 새 테이블 3개
-- 계획서: AI-Team/projects/인생관리AI앱/9블록-마이그레이션-계획서_2026-11-28.md
--
-- 사슬: 9블록(나침반 키워드, 연도 없음) → 블록별 올해 목표(진행 중 1개) → 블록별 월 실천계획
-- ⚠️ 기존 테이블(yearly_goals, monthly_plans 등)은 건드리지 않는다. 되돌리기 = 맨 아래 DROP
-- 실행 위치: Supabase SQL Editor (소장님 승인 후). 한 번에 실행, 트랜잭션으로 묶음
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

BEGIN;

-- ① 9블록: 사용자당 사용 중 9개(영역 3 × 자리 3), 해를 넘어 유지
CREATE TABLE IF NOT EXISTS public.life_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  domain text NOT NULL CHECK (domain IN ('self_dev', 'relationship', 'work_finance')),
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 3),
  keyword text NOT NULL CHECK (char_length(btrim(keyword)) BETWEEN 1 AND 40),
  meaning text CHECK (meaning IS NULL OR char_length(meaning) <= 120),   -- 의미 한 줄(선택)
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released')),
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),                                                  -- 복합 FK 대상
  CHECK ((status = 'released') = (released_at IS NOT NULL))
);
-- 영역당 3개: 사용 중인 블록은 (사용자, 영역, 자리)당 하나 — 4번째는 자리(1~3)가 없어 들어올 수 없다
CREATE UNIQUE INDEX IF NOT EXISTS life_blocks_one_active_slot
  ON public.life_blocks (user_id, domain, position) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_life_blocks_user ON public.life_blocks (user_id);

-- ② 블록별 올해 목표: 블록·연도당 진행 중 1개, 끝난 것(done)·바꾼 것(dropped)은 이력
CREATE TABLE IF NOT EXISTS public.block_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  block_id uuid NOT NULL,
  year int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  goal text NOT NULL CHECK (char_length(btrim(goal)) BETWEEN 1 AND 300),
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'done', 'dropped')),
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (block_id, user_id) REFERENCES public.life_blocks (id, user_id) ON DELETE CASCADE,
  CHECK ((status = 'in_progress') = (finished_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS block_goals_one_in_progress
  ON public.block_goals (block_id, year) WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS idx_block_goals_user_year ON public.block_goals (user_id, year);

-- ③ 블록별 월 실천계획·결과
CREATE TABLE IF NOT EXISTS public.block_monthly_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  block_id uuid NOT NULL,
  month_start date NOT NULL CHECK (extract(day FROM month_start) = 1),
  plan_text text CHECK (plan_text IS NULL OR char_length(plan_text) <= 4000),
  result_text text CHECK (result_text IS NULL OR char_length(result_text) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (block_id, user_id) REFERENCES public.life_blocks (id, user_id) ON DELETE CASCADE,
  UNIQUE (block_id, month_start)
);
CREATE INDEX IF NOT EXISTS idx_block_monthly_plans_user_month ON public.block_monthly_plans (user_id, month_start);

-- ④ 프로젝트·반복업무를 블록에 걸기(선택) — 빈 칸 허용, 기존 행은 모두 NULL(= 블록에 안 걸림)
--    복합 FK로 남의 블록에는 못 건다. 블록이 지워지면 block_id만 비운다(PG15+ 열 지정 SET NULL)
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS block_id uuid;
ALTER TABLE public.recurring_tasks ADD COLUMN IF NOT EXISTS block_id uuid;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_block_fk;
ALTER TABLE public.projects ADD CONSTRAINT projects_block_fk
  FOREIGN KEY (block_id, user_id) REFERENCES public.life_blocks (id, user_id) ON DELETE SET NULL (block_id);
ALTER TABLE public.recurring_tasks DROP CONSTRAINT IF EXISTS recurring_tasks_block_fk;
ALTER TABLE public.recurring_tasks ADD CONSTRAINT recurring_tasks_block_fk
  FOREIGN KEY (block_id, user_id) REFERENCES public.life_blocks (id, user_id) ON DELETE SET NULL (block_id);
CREATE INDEX IF NOT EXISTS idx_projects_block ON public.projects (block_id) WHERE block_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_recurring_tasks_block ON public.recurring_tasks (block_id) WHERE block_id IS NOT NULL;

-- updated_at 트리거 (기존 set_updated_at 함수 재사용)
DROP TRIGGER IF EXISTS set_updated_at_life_blocks ON public.life_blocks;
CREATE TRIGGER set_updated_at_life_blocks BEFORE UPDATE ON public.life_blocks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_block_goals ON public.block_goals;
CREATE TRIGGER set_updated_at_block_goals BEFORE UPDATE ON public.block_goals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_updated_at_block_monthly_plans ON public.block_monthly_plans;
CREATE TRIGGER set_updated_at_block_monthly_plans BEFORE UPDATE ON public.block_monthly_plans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS: 본인 + 승인·만료 전 사용자만 (yearly_goals와 같은 조건)
DO $$
DECLARE
  t text;
  cond text := 'user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = ''approved'' AND (p.expires_at IS NULL OR p.expires_at >= CURRENT_DATE))';
BEGIN
  FOREACH t IN ARRAY ARRAY['life_blocks', 'block_goals', 'block_monthly_plans'] LOOP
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

COMMIT;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 되돌리기 (필요할 때만, 데이터가 쌓였으면 먼저 CSV로 내려받기)
-- ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_block_fk, DROP COLUMN IF EXISTS block_id;
-- ALTER TABLE public.recurring_tasks DROP CONSTRAINT IF EXISTS recurring_tasks_block_fk, DROP COLUMN IF EXISTS block_id;
-- DROP TABLE IF EXISTS public.block_monthly_plans, public.block_goals, public.life_blocks;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
