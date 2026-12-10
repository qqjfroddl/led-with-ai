// 월간 성찰(돌아보기) — 순수 로직(테스트 대상)
// 2026-12-10 소장님 결정(시안 C): 블록별로 「성취한 것 · 아쉬운 것 · 다음 달에 이어갈 것」 세 칸,
//   그달 25일부터 카드를 펼친다. 다음 달 초에는 지난달 돌아보기를 한 번 권한다(건너뛰기 가능).
// 저장: block_monthly_plans.result_text 한 칸에 [제목] 구획으로 묶어 넣는다(DB 구조 변경 없음).
//   v1 월간 결과의 「[성취한 것] / [아쉬운 점]」 틀과 같은 모양이라 사람이 읽어도 그대로 읽힌다.
import { monthStartOf, shiftMonth } from './lifeBlocks.js';

export const REVIEW_FIELDS = [
  { key: 'good', label: '성취한 것' },
  { key: 'miss', label: '아쉬운 것' },
  { key: 'next', label: '다음 달에 이어갈 것' },
];
export const REVIEW_LIMIT = 4000;     // result_text CHECK와 같다
export const REVIEW_OPEN_DAY = 25;    // 그달 이날부터 돌아보기 카드를 펼친다
export const PREV_NUDGE_UNTIL_DAY = 10; // 다음 달 이날까지 「지난달 돌아보기」를 권한다

// 머리말 → 칸. 예전 틀의 「아쉬운 점」도 같은 칸으로 읽는다
const HEADS = new Map([
  ['성취한 것', 'good'], ['아쉬운 것', 'miss'], ['아쉬운 점', 'miss'], ['다음 달에 이어갈 것', 'next'], ['이어갈 것', 'next'],
]);
const HEAD_RE = /^\s*\[([^\]]+)\]\s*$/;

/** result_text → { good, miss, next }. 머리말 없는 글은 「성취한 것」으로 본다(지우지 않는다) */
export function parseReview(text) {
  const out = { good: '', miss: '', next: '' };
  if (!text) return out;
  let cur = 'good';
  const buf = { good: [], miss: [], next: [] };
  for (const line of String(text).split('\n')) {
    const m = HEAD_RE.exec(line);
    if (m && HEADS.has(m[1].trim())) { cur = HEADS.get(m[1].trim()); continue; }
    buf[cur].push(line);
  }
  for (const k of Object.keys(out)) out[k] = buf[k].join('\n').trim();
  return out;
}

/** { good, miss, next } → result_text. 모두 비면 null(= 아직 안 돌아봄) */
export function serializeReview(fields = {}) {
  const parts = REVIEW_FIELDS
    .map(({ key, label }) => [label, String(fields[key] ?? '').trim()])
    .filter(([, v]) => v)
    .map(([label, v]) => `[${label}]\n${v}`);
  return parts.length ? parts.join('\n\n') : null;
}

/** 저장 전 검사 */
export function cleanReview(fields) {
  const value = serializeReview(fields);
  if (value && value.length > REVIEW_LIMIT) return { ok: false, message: `돌아보기는 세 칸 합쳐 ${REVIEW_LIMIT}자까지입니다.` };
  return { ok: true, value };
}

export const isReviewed = (row) => {
  const r = parseReview(row?.result_text);
  return !!(r.good || r.miss || r.next);
};

/** 그 달 돌아볼 블록 — 계획을 적었거나 이미 돌아본 블록(블록 순서는 blocks 그대로) */
export function reviewRows(blocks = [], plans = [], monthStart) {
  return blocks
    .map((b) => ({ block: b, plan: plans.find((p) => p.block_id === b.id && p.month_start === monthStart) || null }))
    .filter(({ plan }) => plan && (String(plan.plan_text || '').trim() || isReviewed(plan)));
}

export function reviewProgress(rows = []) {
  return { total: rows.length, done: rows.filter((r) => isReviewed(r.plan)).length };
}

const bare = (l) => String(l).replace(/^[\s·•\-*]+|^\d+[.)]\s*/g, '').trim();

/** 지난달 「이어갈 것」 중 이번 달 계획에 아직 없는 줄 */
export function carryLines(prevResultText, currentPlanText = '') {
  const have = new Set(String(currentPlanText || '').split('\n').map(bare).filter(Boolean));
  const seen = new Set();
  return parseReview(prevResultText).next.split('\n').map(bare)
    .filter((l) => l && !have.has(l) && !seen.has(l) && seen.add(l));
}

/** 계획 글 끝에 한 줄 더하기 — 위 줄 글머리(·, - 등)를 따른다 */
export function appendPlanLine(planText, line) {
  const lines = String(planText || '').split('\n').filter((l) => l.trim());
  const prefix = lines.at(-1)?.match(/^[\s·•\-*]+/)?.[0] || '';
  return [...lines, prefix + line].join('\n');
}

const lastDay = (ms) => { const [y, m] = ms.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };

/**
 * 돌아보기 카드를 어떻게 보일지.
 * @returns {{mode:'none'}|{mode:'open'|'quiet', month:string, nudge?:'end'|'prev', daysLeft?:number}}
 *  - 지난달을 보는 중 → 그 달 펼침
 *  - 이번 달 25일부터 → 펼침 + 「○일 남았어요」
 *  - 이번 달 초(10일까지) 지난달에 덜 돌아본 블록이 있고 건너뛰지 않았으면 → 지난달 펼침 + 권유
 *  - 그 밖의 이번 달 → 한 줄로 접힘(미리 쓰기 가능) · 앞으로 올 달 → 없음
 */
export function reviewView({ today, viewMonth, prevPending = false, prevSkipped = false }) {
  const thisMonth = monthStartOf(today);
  if (viewMonth > thisMonth) return { mode: 'none' };
  if (viewMonth < thisMonth) return { mode: 'open', month: viewMonth };
  const day = Number(today.slice(8, 10));
  if (day >= REVIEW_OPEN_DAY) return { mode: 'open', month: viewMonth, nudge: 'end', daysLeft: lastDay(viewMonth) - day };
  if (day <= PREV_NUDGE_UNTIL_DAY && prevPending && !prevSkipped) return { mode: 'open', month: shiftMonth(viewMonth, -1), nudge: 'prev' };
  return { mode: 'quiet', month: viewMonth };
}
