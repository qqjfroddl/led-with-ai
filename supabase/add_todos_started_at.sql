-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 인생관리 2.0 — 할일 「진행중」 표시 (2026-11-30 소장님 피드백 3-c, 교안의 빈칸 → ／ 진행중 → ✕ 완료)
-- todos에 칸 하나 추가(비어 있어도 됨). 기존 칸·데이터·보안 규칙(RLS)은 그대로다.
-- started_at이 있고 is_done=false면 「진행중」. 완료되면 is_done이 우선한다.
-- 되돌리기 = 맨 아래 DROP
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

ALTER TABLE public.todos ADD COLUMN IF NOT EXISTS started_at timestamptz;
COMMENT ON COLUMN public.todos.started_at IS '진행중으로 표시한 시각(꾸미기 › 체크 모양 「／✕ 진행중」). 비어 있으면 아직 시작 전';

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 되돌리기 (필요할 때만)
-- ALTER TABLE public.todos DROP COLUMN IF EXISTS started_at;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
