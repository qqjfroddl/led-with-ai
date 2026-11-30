-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 9블록 같은 영역 안에서 자리(1~3) 옮기기·맞바꾸기 — 함수 1개 추가 (2026-11-30 소장님 피드백)
--
-- 왜 함수인가: 사용 중 자리 유일 인덱스(life_blocks_one_active_slot)는 부분 인덱스라 DEFERRABLE로 못 만들고,
-- Postgres는 이런 인덱스를 줄마다 바로 검사한다. 그래서 두 블록 자리를 UPDATE 한 문장으로 맞바꾸면
-- 「duplicate key」로 거부된다. 화면에서 세 번 나눠 고치면 중간에 실패할 때 블록 하나가 사라진 채 남는다.
-- → 한 트랜잭션(함수 한 번 호출) 안에서: 옮길 블록을 잠깐 비활성 → 상대 블록 자리 이동 → 다시 활성.
--
-- ⚠️ 테이블·데이터는 건드리지 않는다(함수 추가뿐). SECURITY INVOKER라 RLS(본인·승인)가 그대로 걸린다.
-- 되돌리기: DROP FUNCTION IF EXISTS public.move_life_block(uuid, int);
-- 실행 위치: Supabase SQL Editor (소장님 승인 후)
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

CREATE OR REPLACE FUNCTION public.move_life_block(p_block_id uuid, p_position int)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  a public.life_blocks;
  b public.life_blocks;
BEGIN
  IF p_position IS NULL OR p_position NOT BETWEEN 1 AND 3 THEN
    RAISE EXCEPTION '자리는 1~3입니다' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO a FROM public.life_blocks
   WHERE id = p_block_id AND user_id = auth.uid() AND status = 'active'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '블록을 찾을 수 없습니다' USING ERRCODE = 'P0002';
  END IF;
  IF a.position = p_position THEN RETURN; END IF;

  SELECT * INTO b FROM public.life_blocks
   WHERE user_id = a.user_id AND domain = a.domain AND position = p_position AND status = 'active'
   FOR UPDATE;

  IF FOUND THEN
    UPDATE public.life_blocks SET status = 'released', released_at = now() WHERE id = a.id;
    UPDATE public.life_blocks SET position = a.position WHERE id = b.id;
    UPDATE public.life_blocks SET position = p_position, status = 'active', released_at = NULL WHERE id = a.id;
  ELSE
    UPDATE public.life_blocks SET position = p_position WHERE id = a.id;
  END IF;
END
$$;

REVOKE ALL ON FUNCTION public.move_life_block(uuid, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.move_life_block(uuid, int) FROM anon; -- Supabase 기본 권한이 anon에 직접 준다
GRANT EXECUTE ON FUNCTION public.move_life_block(uuid, int) TO authenticated;
