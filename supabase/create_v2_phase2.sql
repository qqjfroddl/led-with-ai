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

INSERT INTO public.quotes (set_id, sort, body, source, topic) VALUES
  ('book', 1, $q$흘러가는 시간은 통제할 수 없지만, 그 시간 속에서 어디에 '관심'을 집중할 것인지는 결정할 수 있다.$q$, $q$박재현 · 원고 1-3$q$, NULL),
  ('book', 2, $q$현재 나의 모습은 과거 내가 가지고 있었던 시스템의 결과물이다.$q$, $q$박재현 · 원고 1-4$q$, NULL),
  ('book', 3, $q$가치 있는 일일수록 저항이 크다.$q$, $q$박재현 · 원고 3-1$q$, NULL),
  ('book', 4, $q$저항이 큰 일은 피하지 말고 오히려 이정표로 생각하자.$q$, $q$박재현 · 원고 3-1$q$, NULL),
  ('book', 5, $q$적고, 쪼개고, 분출하라.$q$, $q$박재현 · 저항을 이기는 3가지 힘$q$, NULL),
  ('book', 6, $q$적는 자만이 살아남는다.$q$, $q$박재현 · 적기$q$, NULL),
  ('book', 7, $q$짧은 시간은 합리화할 시간이 없다.$q$, $q$박재현 · 분출$q$, NULL),
  ('book', 8, $q$준비를 다 하려 하지 말고, 제일 먼저 타이머부터.$q$, $q$박재현 · 분출$q$, NULL),
  ('book', 9, $q$매일, 미리 벼락치기.$q$, $q$박재현 · 분출$q$, NULL),
  ('book', 10, $q$나의 삶은 '분출'을 사용하기 전과 사용한 후로 나뉜다.$q$, $q$박재현 · 원고 3-2$q$, NULL),
  ('book', 11, $q$결국은 오늘만 잘 살면 된다.$q$, $q$박재현 · 하루 관리$q$, NULL),
  ('book', 12, $q$일찍 일어나는 최고의 방법은 일찍 자는 것이다.$q$, $q$박재현 · 하루 설계$q$, NULL),
  ('book', 13, $q$행동에 집중한 목표는 하는 것만으로도 미션 완수.$q$, $q$박재현 · 목표$q$, NULL),
  ('book', 14, $q$가장 강력한 건 자주 보는 것이다.$q$, $q$박재현 · 월 실천 계획$q$, NULL),
  ('book', 15, $q$우리는 시간이 아니라 관심을 관리한다.$q$, $q$박재현 · 관심 관리$q$, NULL),
  ('book', 16, $q$미루는 습관의 원인은 '저항'이다. 우리의 뇌는 합리화의 천재이다.$q$, $q$박재현 · 원고 3-1$q$, NULL),
  ('book', 17, $q$인간의 뇌는 빈칸을 싫어한다.$q$, $q$박재현 · 적기$q$, NULL),
  ('book', 18, $q$의지보다 환경을 만들어라.$q$, $q$박재현 · 실천 원칙$q$, NULL),
  ('book', 19, $q$실패하기 어려울 정도로 작게 시작하라.$q$, $q$박재현 · 습관$q$, NULL),
  ('book', 20, $q$66일 꾸준히 하면 뇌가 변한다.$q$, $q$박재현 · 습관$q$, NULL),
  ('saying', 1, $q$천 리 길도 한 걸음에서 시작된다.$q$, $q$노자, 『도덕경』 64장$q$, NULL),
  ('saying', 2, $q$아름드리 나무도 털끝만 한 싹에서 자라난다.$q$, $q$노자, 『도덕경』 64장$q$, NULL),
  ('saying', 3, $q$남을 아는 사람은 지혜롭고, 자신을 아는 사람은 밝다.$q$, $q$노자, 『도덕경』 33장$q$, NULL),
  ('saying', 4, $q$남을 이기는 사람은 힘이 있고, 자신을 이기는 사람은 강하다.$q$, $q$노자, 『도덕경』 33장$q$, NULL),
  ('saying', 5, $q$반걸음이 쌓이지 않으면 천 리에 이를 수 없다.$q$, $q$순자, 『순자』 권학편$q$, NULL),
  ('saying', 6, $q$푸른색은 쪽에서 나왔지만 쪽보다 더 푸르다.$q$, $q$순자, 『순자』 권학편$q$, NULL),
  ('saying', 7, $q$배우고 때때로 익히면 또한 기쁘지 아니한가.$q$, $q$공자, 『논어』 학이편$q$, NULL),
  ('saying', 8, $q$나는 날마다 세 번 나 자신을 돌아본다.$q$, $q$증자, 『논어』 학이편$q$, NULL),
  ('saying', 9, $q$아는 것을 안다 하고 모르는 것을 모른다 하는 것, 이것이 아는 것이다.$q$, $q$공자, 『논어』 위정편$q$, NULL),
  ('saying', 10, $q$배우기만 하고 생각하지 않으면 어둡고, 생각하기만 하고 배우지 않으면 위태롭다.$q$, $q$공자, 『논어』 위정편$q$, NULL),
  ('saying', 11, $q$옛것을 익히고 새것을 알면 남의 스승이 될 수 있다.$q$, $q$공자, 『논어』 위정편$q$, NULL),
  ('saying', 12, $q$세 사람이 길을 가면 그중에 반드시 나의 스승이 있다.$q$, $q$공자, 『논어』 술이편$q$, NULL),
  ('saying', 13, $q$지나침은 미치지 못함과 같다.$q$, $q$공자, 『논어』 선진편$q$, NULL),
  ('saying', 14, $q$아는 사람은 좋아하는 사람만 못하고, 좋아하는 사람은 즐기는 사람만 못하다.$q$, $q$공자, 『논어』 옹야편$q$, NULL),
  ('saying', 15, $q$내가 원하지 않는 일을 남에게 하지 말라.$q$, $q$공자, 『논어』 위령공편$q$, NULL),
  ('saying', 16, $q$잘못하고도 고치지 않는 것, 이것을 잘못이라 한다.$q$, $q$공자, 『논어』 위령공편$q$, NULL),
  ('saying', 17, $q$덕은 외롭지 않으니 반드시 이웃이 있다.$q$, $q$공자, 『논어』 이인편$q$, NULL),
  ('saying', 18, $q$서두르면 이르지 못하고, 작은 이익을 보면 큰일을 이루지 못한다.$q$, $q$공자, 『논어』 자로편$q$, NULL),
  ('saying', 19, $q$날이 추워진 뒤에야 소나무와 잣나무가 늦게 시든다는 것을 안다.$q$, $q$공자, 『논어』 자한편$q$, NULL),
  ('saying', 20, $q$흘러가는 것은 이와 같구나. 밤낮을 쉬지 않는구나.$q$, $q$공자, 『논어』 자한편$q$, NULL),
  ('saying', 21, $q$하늘이 큰 일을 맡기려 할 때는 먼저 그 마음과 뜻을 괴롭게 한다.$q$, $q$맹자, 『맹자』 고자 하$q$, NULL),
  ('saying', 22, $q$스스로를 해치는 사람과는 더불어 말할 수 없다.$q$, $q$맹자, 『맹자』 이루 상$q$, NULL),
  ('saying', 23, $q$진실로 하루를 새롭게 하려면 날마다 새롭게 하고 또 날마다 새롭게 하라.$q$, $q$『대학』 전 2장$q$, NULL),
  ('saying', 24, $q$남이 한 번에 하면 나는 백 번을 하고, 남이 열 번에 하면 나는 천 번을 한다.$q$, $q$『중용』 20장$q$, NULL),
  ('saying', 25, $q$하늘의 운행은 굳건하니, 군자는 이를 본받아 스스로 쉬지 않고 힘쓴다.$q$, $q$『주역』 건괘$q$, NULL),
  ('saying', 26, $q$옥은 다듬지 않으면 그릇이 되지 못하고, 사람은 배우지 않으면 도를 알지 못한다.$q$, $q$『예기』 학기편$q$, NULL),
  ('saying', 27, $q$복숭아와 오얏은 말하지 않아도 그 아래 저절로 길이 생긴다.$q$, $q$사마천, 『사기』 이장군열전$q$, NULL),
  ('saying', 28, $q$선이 작다고 하지 않으면 안 되고, 악이 작다고 해서도 안 된다.$q$, $q$유비, 『명심보감』 계선편$q$, NULL),
  ('saying', 29, $q$한창때는 다시 오지 않고 하루에 새벽은 두 번 오지 않는다. 세월은 사람을 기다리지 않는다.$q$, $q$도연명, 「잡시」$q$, NULL),
  ('saying', 30, $q$성찰하지 않는 삶은 살 가치가 없다.$q$, $q$소크라테스, 플라톤 『소크라테스의 변론』$q$, NULL),
  ('saying', 31, $q$너 자신을 알라.$q$, $q$델포이 아폴론 신전의 경구$q$, NULL),
  ('saying', 32, $q$같은 강물에 두 번 들어갈 수 없다.$q$, $q$헤라클레이토스$q$, NULL),
  ('saying', 33, $q$인생은 짧고 기술은 길다.$q$, $q$히포크라테스, 『잠언』$q$, NULL),
  ('saying', 34, $q$제비 한 마리가 봄을 만들지 않듯, 하루가 사람을 행복하게 만들지 않는다.$q$, $q$아리스토텔레스, 『니코마코스 윤리학』 1권$q$, NULL),
  ('saying', 35, $q$우리는 정의로운 일을 함으로써 정의로운 사람이 된다.$q$, $q$아리스토텔레스, 『니코마코스 윤리학』 2권$q$, NULL),
  ('saying', 36, $q$우리를 괴롭히는 것은 일 자체가 아니라, 그 일에 대한 우리의 생각이다.$q$, $q$에픽테토스, 『엥케이리디온』$q$, NULL),
  ('saying', 37, $q$세상에는 우리에게 달린 것과 우리에게 달리지 않은 것이 있다.$q$, $q$에픽테토스, 『엥케이리디온』$q$, NULL),
  ('saying', 38, $q$우리는 짧은 인생을 받은 것이 아니라, 우리가 인생을 짧게 만든다.$q$, $q$세네카, 『인생의 짧음에 관하여』$q$, NULL),
  ('saying', 39, $q$모든 것은 남의 것이지만, 오직 시간만은 우리의 것이다.$q$, $q$세네카, 『도덕 서한』 1$q$, NULL),
  ('saying', 40, $q$미루는 동안 인생은 지나가 버린다.$q$, $q$세네카, 『도덕 서한』 1$q$, NULL),
  ('saying', 41, $q$사람은 가르치면서 배운다.$q$, $q$세네카, 『도덕 서한』 7$q$, NULL),
  ('saying', 42, $q$아침에 일어나기 싫을 때는 이렇게 생각하라. 나는 사람으로서 일을 하러 일어난다.$q$, $q$마르쿠스 아우렐리우스, 『명상록』 5권$q$, NULL),
  ('saying', 43, $q$모든 일을 생의 마지막 일처럼 하라.$q$, $q$마르쿠스 아우렐리우스, 『명상록』 2권$q$, NULL),
  ('saying', 44, $q$좋은 사람이란 어떤 사람인지 논하는 데 시간을 쓰지 말고, 그런 사람이 되어라.$q$, $q$마르쿠스 아우렐리우스, 『명상록』 10권$q$, NULL),
  ('saying', 45, $q$오늘을 붙잡아라. 내일은 최소한만 믿어라.$q$, $q$호라티우스, 『송가』 1권$q$, NULL),
  ('saying', 46, $q$물방울이 바위를 뚫는다.$q$, $q$오비디우스, 『흑해에서 보낸 편지』$q$, NULL),
  ('saying', 47, $q$나는 무엇을 아는가?$q$, $q$몽테뉴, 『수상록』$q$, NULL),
  ('saying', 48, $q$인간은 생각하는 갈대다.$q$, $q$파스칼, 『팡세』$q$, NULL),
  ('saying', 49, $q$인간은 노력하는 한 방황한다.$q$, $q$괴테, 『파우스트』$q$, NULL),
  ('saying', 50, $q$아침의 질문: 오늘 나는 어떤 좋은 일을 할 것인가?$q$, $q$벤저민 프랭클린, 『자서전』$q$, NULL),
  ('saying', 51, $q$저녁의 질문: 오늘 나는 어떤 좋은 일을 했는가?$q$, $q$벤저민 프랭클린, 『자서전』$q$, NULL),
  ('saying', 52, $q$시간은 돈이라는 것을 기억하라.$q$, $q$벤저민 프랭클린, 「젊은 상인에게 주는 조언」$q$, NULL),
  ('saying', 53, $q$일찍 자고 일찍 일어나면 건강하고 부유하고 현명해진다.$q$, $q$벤저민 프랭클린, 『가난한 리처드의 달력』$q$, NULL),
  ('saying', 54, $q$잃어버린 시간은 다시 찾을 수 없다.$q$, $q$벤저민 프랭클린, 『가난한 리처드의 달력』$q$, NULL),
  ('saying', 55, $q$자신을 믿어라.$q$, $q$랠프 월도 에머슨, 「자기 신뢰」$q$, NULL),
  ('saying', 56, $q$나는 신중하게 살고 싶어서 숲으로 갔다.$q$, $q$헨리 데이비드 소로, 『월든』$q$, NULL),
  ('saying', 57, $q$죽고자 하면 살고, 살고자 하면 죽는다.$q$, $q$이순신, 『난중일기』$q$, NULL),
  ('saying', 58, $q$부지런하고, 부지런하고, 부지런하라.$q$, $q$정약용, 「삼근계」$q$, NULL),
  ('saying', 59, $q$하루라도 책을 읽지 않으면 입 안에 가시가 돋는다.$q$, $q$안중근, 유묵$q$, NULL),
  ('saying', 60, $q$시작이 반이다.$q$, $q$우리 속담$q$, NULL),
  ('bible', 1, $q$그런즉 누구든지 그리스도 안에 있으면 새로운 피조물이라 이전 것은 지나갔으니 보라 새 것이 되었도다$q$, $q$고린도후서 5:17$q$, $q$새로운 삶 · 중심되신 그리스도$q$),
  ('bible', 2, $q$내가 그리스도와 함께 십자가에 못 박혔나니 그런즉 이제는 내가 사는 것이 아니요 오직 내 안에 그리스도께서 사시는 것이라 이제 내가 육체 가운데 사는 것은 나를 사랑하사 나를 위하여 자기 자신을 버리신 하나님의 아들을 믿는 믿음 안에서 사는 것이라$q$, $q$갈라디아서 2:20$q$, $q$새로운 삶 · 중심되신 그리스도$q$),
  ('bible', 3, $q$그러므로 형제들아 내가 하나님의 모든 자비하심으로 너희를 권하노니 너희 몸을 하나님이 기뻐하시는 거룩한 산 제물로 드리라 이는 너희가 드릴 영적 예배니라$q$, $q$로마서 12:1$q$, $q$새로운 삶 · 그리스도께 순종$q$),
  ('bible', 4, $q$나의 계명을 지키는 자라야 나를 사랑하는 자니 나를 사랑하는 자는 내 아버지께 사랑을 받을 것이요 나도 그를 사랑하여 그에게 나를 나타내리라$q$, $q$요한복음 14:21$q$, $q$새로운 삶 · 그리스도께 순종$q$),
  ('bible', 5, $q$모든 성경은 하나님의 감동으로 된 것으로 교훈과 책망과 바르게 함과 의로 교육하기에 유익하니$q$, $q$디모데후서 3:16$q$, $q$새로운 삶 · 말씀$q$),
  ('bible', 6, $q$이 율법책을 네 입에서 떠나지 말게 하며 주야로 그것을 묵상하여 그 안에 기록된 대로 다 지켜 행하라 그리하면 네 길이 평탄하게 될 것이며 네가 형통하리라$q$, $q$여호수아 1:8$q$, $q$새로운 삶 · 말씀$q$),
  ('bible', 7, $q$너희가 내 안에 거하고 내 말이 너희 안에 거하면 무엇이든지 원하는 대로 구하라 그리하면 이루리라$q$, $q$요한복음 15:7$q$, $q$새로운 삶 · 기도$q$),
  ('bible', 8, $q$아무 것도 염려하지 말고 다만 모든 일에 기도와 간구로, 너희 구할 것을 감사함으로 하나님께 아뢰라 그리하면 모든 지각에 뛰어난 하나님의 평강이 그리스도 예수 안에서 너희 마음과 생각을 지키시리라$q$, $q$빌립보서 4:6-7$q$, $q$새로운 삶 · 기도$q$),
  ('bible', 9, $q$두세 사람이 내 이름으로 모인 곳에는 나도 그들 중에 있느니라$q$, $q$마태복음 18:20$q$, $q$새로운 삶 · 교제$q$),
  ('bible', 10, $q$서로 돌아보아 사랑과 선행을 격려하며 모이기를 폐하는 어떤 사람들의 습관과 같이 하지 말고 오직 권하여 그 날이 가까움을 볼수록 더욱 그리하자$q$, $q$히브리서 10:24-25$q$, $q$새로운 삶 · 교제$q$),
  ('bible', 11, $q$말씀하시되 나를 따라오라 내가 너희를 사람을 낚는 어부가 되게 하리라 하시니$q$, $q$마태복음 4:19$q$, $q$새로운 삶 · 증거$q$),
  ('bible', 12, $q$내가 복음을 부끄러워하지 아니하노니 이 복음은 모든 믿는 자에게 구원을 주시는 하나님의 능력이 됨이라 먼저는 유대인에게요 그리고 헬라인에게로다$q$, $q$로마서 1:16$q$, $q$새로운 삶 · 증거$q$),
  ('bible', 13, $q$모든 사람이 죄를 범하였으매 하나님의 영광에 이르지 못하더니$q$, $q$로마서 3:23$q$, $q$그리스도를 전파함 · 모든 사람이 죄를 범함$q$),
  ('bible', 14, $q$우리는 다 양 같아서 그릇 행하여 각기 제 길로 갔거늘 여호와께서는 우리 모두의 죄악을 그에게 담당시키셨도다$q$, $q$이사야 53:6$q$, $q$그리스도를 전파함 · 모든 사람이 죄를 범함$q$),
  ('bible', 15, $q$죄의 삯은 사망이요 하나님의 은사는 그리스도 예수 우리 주 안에 있는 영생이니라$q$, $q$로마서 6:23$q$, $q$그리스도를 전파함 · 죄의 형벌$q$),
  ('bible', 16, $q$한번 죽는 것은 사람에게 정해진 것이요 그 후에는 심판이 있으리니$q$, $q$히브리서 9:27$q$, $q$그리스도를 전파함 · 죄의 형벌$q$),
  ('bible', 17, $q$우리가 아직 죄인 되었을 때에 그리스도께서 우리를 위하여 죽으심으로 하나님께서 우리에 대한 자기의 사랑을 확증하셨느니라$q$, $q$로마서 5:8$q$, $q$그리스도를 전파함 · 그리스도가 형벌을 받음$q$),
  ('bible', 18, $q$그리스도께서도 단번에 죄를 위하여 죽으사 의인으로서 불의한 자를 대신하셨으니 이는 우리를 하나님 앞으로 인도하려 하심이라 육체로는 죽임을 당하시고 영으로는 살리심을 받으셨으니$q$, $q$베드로전서 3:18$q$, $q$그리스도를 전파함 · 그리스도가 형벌을 받음$q$),
  ('bible', 19, $q$너희는 그 은혜에 의하여 믿음으로 말미암아 구원을 받았으니 이것은 너희에게서 난 것이 아니요 하나님의 선물이라 행위에서 난 것이 아니니 이는 누구든지 자랑하지 못하게 함이라$q$, $q$에베소서 2:8-9$q$, $q$그리스도를 전파함 · 선행으로 구원받지 못함$q$),
  ('bible', 20, $q$우리를 구원하시되 우리가 행한 바 의로운 행위로 말미암지 아니하고 오직 그의 긍휼하심을 따라 중생의 씻음과 성령의 새롭게 하심으로 하셨나니$q$, $q$디도서 3:5$q$, $q$그리스도를 전파함 · 선행으로 구원받지 못함$q$),
  ('bible', 21, $q$영접하는 자 곧 그 이름을 믿는 자들에게는 하나님의 자녀가 되는 권세를 주셨으니$q$, $q$요한복음 1:12$q$, $q$그리스도를 전파함 · 그리스도를 모셔야 함$q$),
  ('bible', 22, $q$볼지어다 내가 문 밖에 서서 두드리노니 누구든지 내 음성을 듣고 문을 열면 내가 그에게로 들어가 그와 더불어 먹고 그는 나와 더불어 먹으리라$q$, $q$요한계시록 3:20$q$, $q$그리스도를 전파함 · 그리스도를 모셔야 함$q$),
  ('bible', 23, $q$내가 하나님의 아들의 이름을 믿는 너희에게 이것을 쓰는 것은 너희로 하여금 너희에게 영생이 있음을 알게 하려 함이라$q$, $q$요한일서 5:13$q$, $q$그리스도를 전파함 · 구원의 확신$q$),
  ('bible', 24, $q$내가 진실로 진실로 너희에게 이르노니 내 말을 듣고 또 나 보내신 이를 믿는 자는 영생을 얻었고 심판에 이르지 아니하나니 사망에서 생명으로 옮겼느니라$q$, $q$요한복음 5:24$q$, $q$그리스도를 전파함 · 구원의 확신$q$),
  ('bible', 25, $q$너희는 너희가 하나님의 성전인 것과 하나님의 성령이 너희 안에 계시는 것을 알지 못하느냐$q$, $q$고린도전서 3:16$q$, $q$하나님을 의뢰함 · 성령$q$),
  ('bible', 26, $q$우리가 세상의 영을 받지 아니하고 오직 하나님으로부터 온 영을 받았으니 이는 우리로 하여금 하나님께서 우리에게 은혜로 주신 것들을 알게 하려 하심이라$q$, $q$고린도전서 2:12$q$, $q$하나님을 의뢰함 · 성령$q$),
  ('bible', 27, $q$두려워하지 말라 내가 너와 함께 함이라 놀라지 말라 나는 네 하나님이 됨이라 내가 너를 굳세게 하리라 참으로 너를 도와 주리라 참으로 나의 의로운 오른손으로 너를 붙들리라$q$, $q$이사야 41:10$q$, $q$하나님을 의뢰함 · 능력$q$),
  ('bible', 28, $q$내게 능력 주시는 자 안에서 내가 모든 것을 할 수 있느니라$q$, $q$빌립보서 4:13$q$, $q$하나님을 의뢰함 · 능력$q$),
  ('bible', 29, $q$여호와의 인자와 긍휼이 무궁하시므로 우리가 진멸되지 아니함이니이다 이것들이 아침마다 새로우니 주의 성실하심이 크시도소이다$q$, $q$예레미야애가 3:22-23$q$, $q$하나님을 의뢰함 · 성실$q$),
  ('bible', 30, $q$하나님은 사람이 아니시니 거짓말을 하지 않으시고 인생이 아니시니 후회가 없으시도다 어찌 그 말씀하신 바를 행하지 않으시며 하신 말씀을 실행하지 않으시랴$q$, $q$민수기 23:19$q$, $q$하나님을 의뢰함 · 성실$q$),
  ('bible', 31, $q$주께서 심지가 견고한 자를 평강하고 평강하도록 지키시리니 이는 그가 주를 신뢰함이니이다$q$, $q$이사야 26:3$q$, $q$하나님을 의뢰함 · 평안$q$),
  ('bible', 32, $q$너희 염려를 다 주께 맡기라 이는 그가 너희를 돌보심이라$q$, $q$베드로전서 5:7$q$, $q$하나님을 의뢰함 · 평안$q$),
  ('bible', 33, $q$자기 아들을 아끼지 아니하시고 우리 모든 사람을 위하여 내주신 이가 어찌 그 아들과 함께 모든 것을 우리에게 주시지 아니하겠느냐$q$, $q$로마서 8:32$q$, $q$하나님을 의뢰함 · 공급$q$),
  ('bible', 34, $q$나의 하나님이 그리스도 예수 안에서 영광 가운데 그 풍성한 대로 너희 모든 쓸 것을 채우시리라$q$, $q$빌립보서 4:19$q$, $q$하나님을 의뢰함 · 공급$q$),
  ('bible', 35, $q$그가 시험을 받아 고난을 당하셨은즉 시험 받는 자들을 능히 도우실 수 있느니라$q$, $q$히브리서 2:18$q$, $q$하나님을 의뢰함 · 유혹에서 도우심$q$),
  ('bible', 36, $q$청년이 무엇으로 그의 행실을 깨끗하게 하리이까 주의 말씀만 지킬 따름이니이다 내가 주께 범죄하지 아니하려 하여 주의 말씀을 내 마음에 두었나이다$q$, $q$시편 119:9,11$q$, $q$하나님을 의뢰함 · 유혹에서 도우심$q$),
  ('bible', 37, $q$그런즉 너희는 먼저 그의 나라와 그의 의를 구하라 그리하면 이 모든 것을 너희에게 더하시리라$q$, $q$마태복음 6:33$q$, $q$그리스도 제자의 자격 · 그리스도를 첫자리에 모심$q$),
  ('bible', 38, $q$또 무리에게 이르시되 아무든지 나를 따라오려거든 자기를 부인하고 날마다 제 십자가를 지고 나를 따를 것이니라$q$, $q$누가복음 9:23$q$, $q$그리스도 제자의 자격 · 그리스도를 첫자리에 모심$q$),
  ('bible', 39, $q$이 세상이나 세상에 있는 것들을 사랑하지 말라 누구든지 세상을 사랑하면 아버지의 사랑이 그 안에 있지 아니하니 이는 세상에 있는 모든 것이 육신의 정욕과 안목의 정욕과 이생의 자랑이니 다 아버지께로부터 온 것이 아니요 세상으로부터 온 것이라$q$, $q$요한일서 2:15-16$q$, $q$그리스도 제자의 자격 · 죄에서 떠남$q$),
  ('bible', 40, $q$너희는 이 세대를 본받지 말고 오직 마음을 새롭게 함으로 변화를 받아 하나님의 선하시고 기뻐하시고 온전하신 뜻이 무엇인지 분별하도록 하라$q$, $q$로마서 12:2$q$, $q$그리스도 제자의 자격 · 죄에서 떠남$q$),
  ('bible', 41, $q$그러므로 내 사랑하는 형제들아 견실하며 흔들리지 말고 항상 주의 일에 더욱 힘쓰는 자들이 되라 이는 너희 수고가 주 안에서 헛되지 않은 줄 앎이라$q$, $q$고린도전서 15:58$q$, $q$그리스도 제자의 자격 · 견고함$q$),
  ('bible', 42, $q$너희가 피곤하여 낙심하지 않기 위하여 죄인들이 이같이 자기에게 거역한 일을 참으신 이를 생각하라$q$, $q$히브리서 12:3$q$, $q$그리스도 제자의 자격 · 견고함$q$),
  ('bible', 43, $q$인자가 온 것은 섬김을 받으려 함이 아니라 도리어 섬기려 하고 자기 목숨을 많은 사람의 대속물로 주려 함이니라$q$, $q$마가복음 10:45$q$, $q$그리스도 제자의 자격 · 다른 사람을 섬김$q$),
  ('bible', 44, $q$우리는 우리를 전파하는 것이 아니라 오직 그리스도 예수의 주 되신 것과 또 예수를 위하여 우리가 너희의 종 된 것을 전파함이라$q$, $q$고린도후서 4:5$q$, $q$그리스도 제자의 자격 · 다른 사람을 섬김$q$),
  ('bible', 45, $q$네 재물과 네 소산물의 처음 익은 열매로 여호와를 공경하라 그리하면 네 창고가 가득히 차고 네 포도즙 틀에 새 포도즙이 넘치리라$q$, $q$잠언 3:9-10$q$, $q$그리스도 제자의 자격 · 후히 드릴 것$q$),
  ('bible', 46, $q$이것이 곧 적게 심는 자는 적게 거두고 많이 심는 자는 많이 거둔다 하는 말이로다 각각 그 마음에 정한 대로 할 것이요 인색함으로나 억지로 하지 말지니 하나님은 즐겨 내는 자를 사랑하시느니라$q$, $q$고린도후서 9:6-7$q$, $q$그리스도 제자의 자격 · 후히 드릴 것$q$),
  ('bible', 47, $q$오직 성령이 너희에게 임하시면 너희가 권능을 받고 예루살렘과 온 유대와 사마리아와 땅 끝까지 이르러 내 증인이 되리라 하시니라$q$, $q$사도행전 1:8$q$, $q$그리스도 제자의 자격 · 세계 비전$q$),
  ('bible', 48, $q$그러므로 너희는 가서 모든 민족을 제자로 삼아 아버지와 아들과 성령의 이름으로 세례를 베풀고 내가 너희에게 분부한 모든 것을 가르쳐 지키게 하라 볼지어다 내가 세상 끝날까지 너희와 항상 함께 있으리라 하시니라$q$, $q$마태복음 28:19-20$q$, $q$그리스도 제자의 자격 · 세계 비전$q$),
  ('bible', 49, $q$새 계명을 너희에게 주노니 서로 사랑하라 내가 너희를 사랑한 것 같이 너희도 서로 사랑하라 너희가 서로 사랑하면 이로써 모든 사람이 너희가 내 제자인 줄 알리라$q$, $q$요한복음 13:34-35$q$, $q$그리스도를 닮아감 · 사랑$q$),
  ('bible', 50, $q$자녀들아 우리가 말과 혀로만 사랑하지 말고 행함과 진실함으로 하자$q$, $q$요한일서 3:18$q$, $q$그리스도를 닮아감 · 사랑$q$),
  ('bible', 51, $q$아무 일에든지 다툼이나 허영으로 하지 말고 오직 겸손한 마음으로 각각 자기보다 남을 낫게 여기고 각각 자기 일을 돌볼뿐더러 또한 각각 다른 사람들의 일을 돌보아 나의 기쁨을 충만하게 하라$q$, $q$빌립보서 2:3-4$q$, $q$그리스도를 닮아감 · 겸손$q$),
  ('bible', 52, $q$젊은 자들아 이와 같이 장로들에게 순종하고 다 서로 겸손으로 허리를 동이라 하나님은 교만한 자를 대적하시되 겸손한 자들에게는 은혜를 주시느니라 그러므로 하나님의 능하신 손 아래에서 겸손하라 때가 되면 너희를 높이시리라$q$, $q$베드로전서 5:5-6$q$, $q$그리스도를 닮아감 · 겸손$q$),
  ('bible', 53, $q$음행과 온갖 더러운 것과 탐욕은 너희 중에서 그 이름조차도 부르지 말라 이는 성도에게 마땅한 바니라$q$, $q$에베소서 5:3$q$, $q$그리스도를 닮아감 · 순결$q$),
  ('bible', 54, $q$사랑하는 자들아 거류민과 나그네 같은 너희를 권하노니 영혼을 거슬러 싸우는 육체의 정욕을 제어하라$q$, $q$베드로전서 2:11$q$, $q$그리스도를 닮아감 · 순결$q$),
  ('bible', 55, $q$너희는 도둑질하지 말며 속이지 말며 서로 거짓말하지 말며$q$, $q$레위기 19:11$q$, $q$그리스도를 닮아감 · 정직$q$),
  ('bible', 56, $q$이것으로 말미암아 나도 하나님과 사람에 대하여 항상 양심에 거리낌이 없기를 힘쓰나이다$q$, $q$사도행전 24:16$q$, $q$그리스도를 닮아감 · 정직$q$),
  ('bible', 57, $q$믿음이 없이는 하나님을 기쁘시게 하지 못하나니 하나님께 나아가는 자는 반드시 그가 계신 것과 또한 그가 자기를 찾는 자들에게 상 주시는 이심을 믿어야 할지니라$q$, $q$히브리서 11:6$q$, $q$그리스도를 닮아감 · 믿음$q$),
  ('bible', 58, $q$믿음이 없어 하나님의 약속을 의심하지 않고 믿음으로 견고하여져서 하나님께 영광을 돌리며 약속하신 그것을 또한 능히 이루실 줄을 확신하였으니$q$, $q$로마서 4:20-21$q$, $q$그리스도를 닮아감 · 믿음$q$),
  ('bible', 59, $q$우리가 선을 행하되 낙심하지 말지니 포기하지 아니하면 때가 이르매 거두리라 그러므로 우리는 기회 있는 대로 모든 이에게 착한 일을 하되 더욱 믿음의 가정들에게 할지니라$q$, $q$갈라디아서 6:9-10$q$, $q$그리스도를 닮아감 · 선행$q$),
  ('bible', 60, $q$이같이 너희 빛이 사람 앞에 비치게 하여 그들로 너희 착한 행실을 보고 하늘에 계신 너희 아버지께 영광을 돌리게 하라$q$, $q$마태복음 5:16$q$, $q$그리스도를 닮아감 · 선행$q$)
ON CONFLICT (set_id, sort) DO NOTHING;

COMMIT;

-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- 되돌리기 (필요할 때만)
-- DROP TABLE IF EXISTS public.user_quotes, public.quotes, public.quote_sets, public.focus_sessions, public.routine_settings;
-- ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
