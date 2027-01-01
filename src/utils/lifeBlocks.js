// 9블록(내 관심 지도) 순수 로직 — DB·화면에 의존하지 않는다(테스트 대상).
// 사슬: 9블록(나침반 키워드, 연도 없음) → 블록별 올해 목표(진행 중 1개) → 블록별 월 실천계획
// 규칙 정본: AI-Team/projects/인생관리AI앱/9블록-마이그레이션-계획서_2026-11-28.md
// DB 제약(supabase/create_life_blocks.sql)과 같은 한도를 쓴다 — 화면에서 먼저 막고, DB가 마지막으로 막는다.

export const DOMAINS = [
  { key: 'self_dev', label: '자기계발', sub: '나를 키우는 일' },
  { key: 'relationship', label: '가족·관계', sub: '함께 사는 일' },
  { key: 'work_finance', label: '업무·재정', sub: '일과 돈' },
];
export const SLOTS_PER_DOMAIN = 3;
export const LIMITS = { keyword: 40, meaning: 120, goal: 300, plan: 4000 };

// 책(Ch04·Ch05)과 같은 질문을 입력칸 안내로 쓴다 — 세중 감수(2026-11-28)
export const PROMPTS = {
  meaning: '이 관심이 나에게 왜 중요한가요?',
  goal: '이 블록에서 올해 정말 집중할 것 하나는?',
};

// 처음 칸을 채우기 어려운 사람을 위한 예시 키워드 — 눌러서 바로 넣는다(2026-11-30 소장님 피드백)
// 세중 기준: 신앙·가족 구성은 사용자가 먼저 꺼낼 때만 → 예시는 누구에게나 열린 말로
export const KEYWORD_EXAMPLES = {
  self_dev: ['건강', '운동', '독서', '글쓰기', '외국어', '마음 돌봄', '새로운 배움', '취미'],
  relationship: ['가족', '부모님', '아이', '부부', '친구', '동료', '이웃·공동체', '나눔'],
  work_finance: ['지금 하는 일', '전문성', '커리어', '새로운 도전', '저축', '돈 관리', '투자 공부', '노후 준비'],
};
const normKw = (s) => String(s ?? '').replace(/\s/g, '').toLowerCase();
/** 영역의 예시 키워드 중 이미 쓴 키워드(모든 영역의 사용 중 블록)는 뺀다 */
export function keywordExamples(domain, blocks = []) {
  const used = new Set(blocks.filter((b) => b.status === 'active').map((b) => normKw(b.keyword)));
  return (KEYWORD_EXAMPLES[domain] || []).filter((k) => !used.has(normKw(k)));
}

// 월 실천계획 예시 — 「무엇을(Thing)」이 아니라 「언제·얼마나 하는 행동(Action)」 한 줄(책 Ch06 결). 2026-11-30 소장님 피드백
// 키워드에 맞는 묶음이 있으면 그것을, 없으면 영역 묶음을 쓴다. 신앙 어휘는 키워드에 있을 때만(세중 기준)
const PLAN_EXAMPLES_BY_WORD = [
  [/건강|운동|몸|산책|걷기|다이어트|체력/, ['주 3회 아침 30분 걷기', '저녁 8시 이후 먹지 않기', '매일 물 6잔 마시기', '주 2회 20분 근력 운동']],
  [/독서|책|읽기/, ['매일 자기 전 책 10쪽 읽기', '이달 읽을 책 2권 고르고 끝까지 읽기', '다 읽은 책은 한 줄 메모 남기기']],
  [/글쓰기|기록|블로그|일기/, ['주 2회 30분 글 한 편 쓰기', '매일 밤 세 줄 일기 쓰기', '토요일 오전 한 주 기록 정리하기']],
  [/영성|신앙|기도|말씀|묵상|예배/, ['매일 아침 10분 말씀 읽기', '주 1회 묵상 노트 쓰기', '주일 예배 뒤 한 줄 감사 적기']],
  [/학습|배움|공부|외국어|영어|민첩/, ['평일 출근 전 20분 공부하기', '주 1회 배운 것 한 장으로 정리하기', '이달 강의 하나 골라 끝까지 듣기']],
  [/마음|쉼|휴식|명상/, ['매일 자기 전 5분 숨 고르기', '주 1회 휴대폰 없이 30분 산책', '일요일 저녁 한 주 마음 돌아보기']],
  [/가족|아이|자녀|부부|배우자|아내|남편/, ['주 1회 가족과 저녁 산책', '아이와 하루 10분 눈 맞추고 대화하기', '주말 하루는 가족과 한 끼 같이 만들기']],
  [/부모|어머니|아버지|장인|장모/, ['주 1회 부모님께 안부 전화', '한 달에 한 번 찾아뵙기', '부모님 사진 한 장 함께 찍기']],
  [/친구|동료|관계|이웃|공동체|모임|나눔|봉사/, ['한 달에 한 번 친구와 식사 약속 잡기', '주 1회 고마운 사람에게 짧은 메시지 보내기', '이달 모임 하나에 빠지지 않고 가기']],
  [/저축|돈|재정|가계|투자|노후|자산/, ['월급날 저축 자동이체 확인하기', '매주 일요일 가계부 10분 정리', '이달 안 쓰는 구독 하나 해지하기']],
  [/일|업무|커리어|전문|사업|강의|직장/, ['매주 월요일 아침 30분 한 주 일 계획 세우기', '하루 업무 끝에 10분 내일 할 일 적기', '이달 일하며 배운 것 한 장 정리하기']],
];
const PLAN_EXAMPLES_BY_DOMAIN = {
  self_dev: ['주 3회 아침 30분 걷기', '매일 자기 전 책 10쪽 읽기', '토요일 오전 1시간 배운 것 정리하기'],
  relationship: ['주 1회 가족과 저녁 산책', '주 1회 부모님께 안부 전화', '한 달에 한 번 친구와 식사 약속 잡기'],
  work_finance: ['매주 월요일 아침 30분 한 주 일 계획 세우기', '월급날 저축 자동이체 확인하기', '매주 일요일 가계부 10분 정리'],
};
/** 블록 키워드에 맞는 월 실천계획 예시(최대 4줄). 이미 적은 줄은 뺀다 */
export function planExamples(domain, keyword = '', written = '') {
  const kw = String(keyword || '');
  const hit = PLAN_EXAMPLES_BY_WORD.find(([re]) => re.test(kw));
  const lines = hit ? hit[1] : (PLAN_EXAMPLES_BY_DOMAIN[domain] || []);
  const have = new Set(String(written || '').split('\n').map((x) => x.trim()).filter(Boolean));
  return lines.filter((l) => !have.has(l)).slice(0, 4);
}

/** 같은 영역 안에서 한 칸 앞(-1)·뒤(+1) 자리. 끝이면 null */
export function neighborPosition(position, delta) {
  const p = Number(position) + delta;
  return p >= 1 && p <= SLOTS_PER_DOMAIN ? p : null;
}

const isDomain = (key) => DOMAINS.some((d) => d.key === key);

/** 사용 중 블록을 영역별 3칸 격자로. 빈 칸은 null */
export function buildGrid(blocks = []) {
  const grid = Object.fromEntries(DOMAINS.map((d) => [d.key, Array(SLOTS_PER_DOMAIN).fill(null)]));
  for (const b of blocks) {
    if (b.status !== 'active' || !isDomain(b.domain)) continue;
    const i = Number(b.position) - 1;
    if (i >= 0 && i < SLOTS_PER_DOMAIN && !grid[b.domain][i]) grid[b.domain][i] = b;
  }
  return grid;
}

/** 격자를 지도 순서(영역 → 자리)로 펼친 사용 중 블록 목록 */
export function orderedBlocks(blocks = []) {
  const grid = buildGrid(blocks);
  return DOMAINS.flatMap((d) => grid[d.key].filter(Boolean));
}

export const hasAnyBlock = (blocks = []) => blocks.some((b) => b.status === 'active');

/** 블록의 그해 진행 중 목표(없으면 null) */
export function currentGoal(goals = [], blockId, year) {
  return goals.find((g) => g.block_id === blockId && Number(g.year) === Number(year) && g.status === 'in_progress') || null;
}

/** 블록의 그해 끝난 목표(이룸·바꿈) — 최근 것이 위 */
export function goalHistory(goals = [], blockId, year) {
  return goals
    .filter((g) => g.block_id === blockId && Number(g.year) === Number(year) && g.status !== 'in_progress')
    .sort((a, b) => String(b.finished_at || '').localeCompare(String(a.finished_at || '')));
}

/** 블록의 그달 계획 행(없으면 null) */
export function planFor(plans = [], blockId, monthStart) {
  return plans.find((p) => p.block_id === blockId && p.month_start === monthStart) || null;
}

/** 'YYYY-MM-DD' → 그달 1일 'YYYY-MM-01' */
export function monthStartOf(dateStr) {
  const m = /^(\d{4})-(\d{2})/.exec(String(dateStr || ''));
  if (!m) throw new Error(`날짜 형식이 아닙니다: ${dateStr}`);
  return `${m[1]}-${m[2]}-01`;
}

/** 달 이동: monthStart에서 delta개월 */
export function shiftMonth(monthStart, delta) {
  const [y, m] = monthStart.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, '0')}-01`;
}

/** 저장 시각(UTC ISO) → 사용자 시간대 기준 「M월 D일」. 한국 자정 전후에 하루 밀리지 않게 */
export function formatMonthDay(iso, timeZone = 'Asia/Seoul') {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, month: 'numeric', day: 'numeric' }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${Number(get('month'))}월 ${Number(get('day'))}일`;
}

/** 입력값 다듬기·검사. 문제가 없으면 { ok:true, value }, 있으면 { ok:false, message } */
export function cleanKeyword(raw) {
  const value = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!value) return { ok: false, message: '키워드를 한 단어라도 적어 주세요.' };
  if (value.length > LIMITS.keyword) return { ok: false, message: `키워드는 ${LIMITS.keyword}자까지입니다.` };
  return { ok: true, value };
}

export function cleanMeaning(raw) {
  const value = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!value) return { ok: true, value: null }; // 선택 입력
  if (value.length > LIMITS.meaning) return { ok: false, message: `의미 한 줄은 ${LIMITS.meaning}자까지입니다.` };
  return { ok: true, value };
}

/** 올해 목표를 한 줄씩. 줄바꿈이 있으면 그대로, 없으면 괄호 밖 쉼표·「/」에서 나눈다(숫자 사이 1,000·5/10은 그대로) */
export function goalLines(text) {
  const t = String(text ?? '');
  const tidy = (list) => list.map((x) => x.trim()).filter(Boolean);
  if (/\n/.test(t.trim())) return tidy(t.split('\n'));
  const out = [''];
  let depth = 0;
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i];
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    const inNumber = /\d/.test(t[i - 1] || '') && /\d/.test(t[i + 1] || '');
    if (depth === 0 && (ch === ',' || ch === '/') && !inNumber) out.push('');
    else out[out.length - 1] += ch;
  }
  return tidy(out);
}

/** 한 줄로 보여 줄 때(실천계획 머리띠·돌아보기·월간 리뷰) */
export const goalOneLine = (text) => goalLines(text).join(' / ');

/** 올해 목표를 읽을 해 — 보는 해·그 전해(가져오기) + 실천계획 달의 해·그 전해(1월의 지난달 돌아보기) */
export function goalYears(year, monthStart) {
  const my = Number(String(monthStart).slice(0, 4));
  return [...new Set([year, year - 1, my, my - 1])];
}

/** 켜 둔 화면에서 날이 바뀌었다 — 「오늘이 속한 해·달」을 보고 있었으면 새 해·달로 옮긴다(2027-01-01). 일부러 연 다른 해·달은 그대로 */
export function rollDay({ today, year, month }, now) {
  const y = (d) => Number(d.slice(0, 4)); const m = (d) => `${d.slice(0, 7)}-01`;
  return { today: now, year: year === y(today) ? y(now) : year, month: month === m(today) ? m(now) : month };
}

export function cleanGoal(raw) {
  const value = String(raw ?? '').split('\n').map((x) => x.trim()).filter(Boolean).join('\n');
  if (!value) return { ok: false, message: '올해 목표를 한 줄 적어 주세요.' };
  if (value.length > LIMITS.goal) return { ok: false, message: `올해 목표는 ${LIMITS.goal}자까지입니다.` };
  return { ok: true, value };
}

export function cleanPlan(raw) {
  const value = String(raw ?? '').replace(/\s+$/g, '');
  if (!value.trim()) return { ok: true, value: null }; // 빈 칸 = 이번 달은 쉬어 가는 블록
  if (value.length > LIMITS.plan) return { ok: false, message: `실천계획은 ${LIMITS.plan}자까지입니다.` };
  return { ok: true, value };
}

/**
 * 블록에 걸린 일과 안 걸린 일 나누기.
 * 내려놓은 블록에 걸려 있던 일은 「안 걸린 것」으로 본다(지도에서 사라졌으므로).
 */
export function splitByBlock(items = [], blocks = []) {
  const active = new Set(blocks.filter((b) => b.status === 'active').map((b) => b.id));
  const byBlock = new Map();
  const unlinked = [];
  for (const it of items) {
    if (it.block_id && active.has(it.block_id)) {
      if (!byBlock.has(it.block_id)) byBlock.set(it.block_id, []);
      byBlock.get(it.block_id).push(it);
    } else {
      unlinked.push(it);
    }
  }
  return { byBlock, unlinked };
}

/** 반복업무가 지금도 도는가 — 끝난 날짜가 지났으면 계획 화면에서 뺀다 */
export function isRecurringActive(task, today) {
  if (task.deleted_at) return false;
  return !task.end_date || task.end_date >= today;
}

/** 반복업무 주기를 한국어로 */
export function describeRepeat(task) {
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  const c = task.repeat_config || {};
  switch (task.repeat_type) {
    case 'daily': return '매일';
    case 'weekdays': return '평일마다';
    case 'weekends': return '주말마다';
    case 'weekly': return Number.isInteger(c.day_of_week) ? `매주 ${days[c.day_of_week]}요일` : '매주';
    case 'monthly': return c.day_of_month ? `매월 ${c.day_of_month}일` : '매월';
    default: return '반복';
  }
}
