// 9블록 한 걸음씩 쓰기 — 순수 로직(테스트 대상). 키워드 → 의미 → 올해 목표 → 이번 달
// 시안: AI-Team/_preview/인생관리앱_9블록_한걸음씩_시안_v0.4_20261231_준식.html (2026-12-31 소장님 승인)
import { DOMAINS, KEYWORD_EXAMPLES, buildGrid, currentGoal, goalLines, planFor, shiftMonth, cleanKeyword, cleanMeaning, cleanGoal, cleanPlan } from '../../utils/lifeBlocks.js';

export const STEPS = [
  { key: 'keyword', label: '키워드' },
  { key: 'meaning', label: '의미' },
  { key: 'goal', label: '올해 목표' },
  { key: 'plan', label: '이번 달' },
];
const KEYS = STEPS.map((s) => s.key);
const CLEAN = { keyword: cleanKeyword, meaning: cleanMeaning, goal: cleanGoal, plan: cleanPlan };

/** 저장된 자료 → 지도 순서 9칸. lastGoal·lastPlan은 지난해 목표·지난달 계획(prevPlans가 그 달 것이 아니면 빈칸). goal은 보는 해, monthGoal은 보는 달의 해 목표(1월에 12월 계획을 봐도 맞게) */
export function cellsFrom({ blocks = [], goals = [], plans = [] }, { year, month, prevPlans = [] }) {
  const grid = buildGrid(blocks);
  const text = (g) => (g ? goalLines(g.goal).join('\n') : '');
  return DOMAINS.flatMap((d, area) => grid[d.key].map((b, k) => ({
    i: area * 3 + k, area, domain: d.key, position: k + 1,
    id: b?.id || null,
    keyword: b?.keyword || '',
    meaning: b?.meaning || '',
    goal: b ? text(currentGoal(goals, b.id, year)) : '',
    monthGoal: b ? text(currentGoal(goals, b.id, Number(String(month).slice(0, 4)))) : '',
    lastGoal: b ? text(currentGoal(goals, b.id, year - 1)) : '',
    plan: b ? planFor(plans, b.id, month)?.plan_text || '' : '',
    lastPlan: b ? planFor(prevPlans, b.id, shiftMonth(month, -1))?.plan_text || '' : '',
  })));
}

/**
 * 작년 목표·지난달 계획을 복사해 넣을 칸(2027-01-01 소장님). 지금 비어 있는 칸만 — 이미 적은 글은 덮지 않는다.
 * 작년에 「이룸」·「바꿈」으로 닫은 목표는 cellsFrom이 빼 두었다. 지나간 해·달에는 복사하지 않는다
 */
export function copyable(cells, key, { year, month, today, draft = {} }) {
  if (key === 'goal' ? year < Number(today.slice(0, 4)) : key !== 'plan' || month.slice(0, 7) < today.slice(0, 7)) return [];
  return cells.map((c) => ({ i: c.i, id: c.id, value: (key === 'goal' ? c.lastGoal : c.lastPlan).trimEnd(), now: valueOf(c, key, draft) }))
    .filter((c) => c.id && c.value.trim() && !c.now.trim());
}

/** 쓰던 글(draft)이 있으면 그것, 없으면 저장된 글. draft = { 'goal:3': '글' } */
export const valueOf = (cell, key, draft = {}) => draft[`${key}:${cell.i}`] ?? cell[key];

/** 이 걸음에서 쓸 칸 — 의미부터는 키워드가 있는 칸만 */
export function cellsForStep(cells, step, area = null) {
  return cells.filter((c) => (area === null || c.area === area) && (step === 0 || c.id));
}
export const areasForStep = (cells, step) => [0, 1, 2].filter((a) => cellsForStep(cells, step, a).length);
export const countFilled = (cells, step) => cells.filter((c) => c[KEYS[step]].trim()).length;

/** 다음에 쓸 걸음 — 마지막으로 적은 걸음의 다음. 이달 계획까지 적었으면 null(중간을 건너뛴 사람을 재촉하지 않는다) */
export function nextStep(cells) {
  const last = [3, 2, 1, 0].find((s) => countFilled(cells, s));
  if (last === undefined) return 0;
  return last === 3 ? null : last + 1;
}

/**
 * 쓰던 글 → 저장할 일 목록. 저장된 글과 같으면 뺀다.
 * 하나라도 잘못됐으면 { error, key, i }만 돌려주고 아무것도 저장하지 않게 한다.
 * createdIds: 이번에 새로 만든 블록 — 단어를 지우면 자리를 비워 준다. 그 밖의 블록은 지도에서 「내려놓기」로만 뺀다
 */
export function changesFrom(cells, draft, createdIds = []) {
  const ops = [];
  for (const key of KEYS) {
    for (const c of cells) {
      const raw = draft[`${key}:${c.i}`];
      if (raw === undefined || (key !== 'keyword' && !c.id)) continue; // 블록이 그 사이 없어진 칸(다른 기기에서 내려놓음)
      const base = { key, i: c.i, raw, cell: c };
      if (!raw.trim()) {
        if (!c[key].trim()) continue;
        if (key !== 'keyword') { ops.push({ ...base, type: 'clear' }); continue; }
        const written = ['meaning', 'goal', 'plan'].some((k) => valueOf(c, k, draft).trim());
        if (createdIds.includes(c.id) && !written) { ops.push({ ...base, type: 'release' }); continue; }
        return { error: `「${c.keyword}」 칸의 단어가 비었습니다. 단어를 적어 주세요. 이 관심을 그만두려면 지도에서 칸을 눌러 「블록 내려놓기」를 고르세요.`, key, i: c.i };
      }
      const v = CLEAN[key](raw);
      if (!v.ok) return { error: v.message, key, i: c.i };
      if (v.value === c[key]) continue;
      ops.push({ ...base, type: 'set', value: v.value });
    }
  }
  return { ops };
}

/**
 * AI 후보를 눌렀을 때 칸에 들어갈 글. 의미는 한 줄이라 바꾸고, 계획은 한 줄씩 더한다(고친 줄이면 그 줄을 바꾼다).
 * 올해 목표는 누를 때마다 쌓이고, 들어 있는 후보를 다시 누르면 그 줄만 빠진다(2026-12-31 소장님).
 * offered: 지금 보이는 후보들 — 쉼표가 든 후보 한 줄을 옛 「쉼표로 나눈 목표」로 잘못 쪼개지 않게 한다
 */
export function applyPick({ kind, value = '', text, replaces = '', offered = [] }) {
  if (kind === 'plan') {
    const lines = value.split('\n').map((x) => x.trim()).filter(Boolean);
    const bare = (l) => l.replace(/^[\s·•\-*]+|^\d+[.)]\s*/g, '').trim();
    const head = (l) => l?.match(/^[\s·•\-*]+/)?.[0] || '';
    const at = replaces ? lines.findIndex((l) => bare(l) === replaces) : -1;
    if (at >= 0) { lines[at] = head(lines[at]) + text; return lines.join('\n'); }
    return lines.map(bare).includes(text) ? value : [...lines, head(lines.at(-1)) + text].join('\n');
  }
  if (kind === 'goal') {
    const lines = [text, ...offered].includes(value.trim()) ? [value.trim()] : goalLines(value);
    return (lines.includes(text) ? lines.filter((l) => l !== text) : [...lines, text]).join('\n');
  }
  return text;
}

/** 받아 둔 AI 후보를 다시 보여 줘도 되는가 — 그 뒤로 글을 직접 고쳤으면 새로 받는다 */
export const aiFresh = (entry, value) => !!entry && (value === entry.seen || value === entry.after);

// ━━ 완성된 예시 두 사람(가상 인물). 정민수는 표준교안 「정민수 차장의 9블록」, 이서연은 준식이 쓴 초안
const person = (rows) => rows.map(([keyword, meaning, goal, plan]) => ({ keyword, meaning, goal, plan }));
export const PEOPLE = {
  work: { tab: '직장인 정민수', name: '직장인 정민수 차장', cells: person([
    ['건강', '오후에도 지치지 않고 하루를 끝까지 쓰는 몸', '주 3회 걷기, 5kg 감량', '월·수·금 점심 먹고 30분 걷기'],
    ['영어', '해외 바이어와 통역 없이 이야기하는 나', 'OPIc IM2 취득', '출근길 20분 영어 듣기'],
    ['독서', '생각의 폭을 넓혀 주는 시간', '한 달 2권', '자기 전 책 10쪽'],
    ['아이들과의 시간', '「아빠랑 놀던 게 좋았다」고 아이들이 기억하는 것', '토요일 오전 아이들과', '토요일 아침마다 같이 공원 가기'],
    ['부모님', '계실 때 자주 얼굴 보여 드리는 아들', '격주 본가 방문', '둘째·넷째 일요일 점심 같이 먹기'],
    ['오랜 친구', '힘들 때 연락할 수 있는 사람들을 곁에 두기', '분기 1회 친구 모임', '이번 주에 모임 날짜 묻기'],
    ['영업 전문성', '고객이 먼저 찾는 담당자', '핵심 고객 10곳 방문', '고객 2곳에 방문 약속 잡기'],
    ['AI 활용', '반복 업무는 AI에 맡기고 고객에게 시간을 쓰는 사람', '주간보고 자동화', '금요일마다 주간보고 초안을 AI로 써 보기'],
    ['노후 준비', '은퇴 후에도 하고 싶은 일을 고를 수 있는 여유', '연금저축 월 50만원', '월급날 자동이체 걸어 두기'],
  ]) },
  stu: { tab: '대학생 이서연', name: '대학교 3학년 이서연', cells: person([
    ['체력', '시험 기간에도 무너지지 않는 몸', '주 2회 운동', '화·목 수업 끝나고 체육관 40분'],
    ['영어', '다른 나라 친구와 편하게 이야기하는 나', '교환학생 지원 점수 만들기', '아침마다 20분 듣기'],
    ['글쓰기', '내 생각을 내 말로 적는 시간', '한 달에 두 편 쓰기', '일요일 저녁 30분 쓰기'],
    ['가족', '떨어져 살아도 자주 이야기하는 사이', '한 달에 한 번 집에 가기', '일요일마다 전화하기'],
    ['친구', '졸업해도 계속 만날 사람들', '방학마다 함께 여행 한 번', '시험 끝나는 날 밥 약속 잡기'],
    ['동아리', '함께 만드는 재미를 배우는 곳', '가을 공연 끝까지 함께하기', '수요일 모임 빠지지 않기'],
    ['전공 공부', '배운 것을 남에게 설명할 수 있는 나', '평점 3.8', '수업 있는 날 30분 복습'],
    ['진로 찾기', '잘하는 일로 누군가를 돕는 직업', '현직자 5명 만나기', '선배 한 명에게 만나자고 연락하기'],
    ['용돈 관리', '하고 싶은 일을 돈 때문에 미루지 않기', '100만원 모으기', '일요일마다 쓴 돈 적기'],
  ]) },
};
const STUDENT_WORK_CHIPS = ['전공 공부', '진로 찾기', '자격증', '아르바이트', '용돈 관리', '저축'];
export function keywordChips(area, who, usedWords) {
  const used = new Set(usedWords.map((w) => w.replace(/\s/g, '').toLowerCase()));
  const list = who === 'stu' && area === 2 ? STUDENT_WORK_CHIPS : KEYWORD_EXAMPLES[DOMAINS[area].key];
  return list.filter((w) => !used.has(w.replace(/\s/g, '').toLowerCase()));
}

const KEYWORD_ASK = ['나는 어떤 사람으로 성장하고 싶은가요?', '누구와 어떤 추억을 쌓고 싶은가요?', '일과 돈에서 내가 바라는 모습은?'];
export function askText(step, area, { who, year, month }) {
  if (step === 1) return '나에게 왜 중요한가요?';
  if (step === 2) return `${year}년에 무엇을 이루고 싶나요?`;
  if (step === 3) return `${Number(String(month).slice(5, 7))}월에는 무엇을 할까요?`;
  return who === 'stu' && area === 2 ? '공부와 진로, 돈에서 내가 바라는 모습은?' : KEYWORD_ASK[area];
}
