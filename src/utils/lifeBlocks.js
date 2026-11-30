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

export function cleanGoal(raw) {
  const value = String(raw ?? '').trim();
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
