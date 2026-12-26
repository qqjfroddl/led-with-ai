-- 프로젝트 순서 바꾸기·영역 옮기기 (2026-12-26 소장님 요청)
-- 비어 있을 수 있는 숫자 칸 하나만 더한다. 기존 프로젝트의 값·행은 바꾸지 않는다(모두 NULL = 지금처럼 최근 것이 위).
-- 권한: 기존 projects RLS(본인·승인 사용자만)가 그대로 적용된다.
-- 되돌리기: ALTER TABLE public.projects DROP COLUMN IF EXISTS display_order;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS display_order integer;
NOTIFY pgrst, 'reload schema';
