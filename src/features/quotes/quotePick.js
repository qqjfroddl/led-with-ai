// 오늘의 문장 — 순수 로직 (2026-11-29, 장준식)
// DOM·Supabase·시계를 모른다. 날짜는 'YYYY-MM-DD' 문자열로 받는다(사용자 시간대 기준 날짜는 호출하는 쪽이 만든다).
// 테스트: tests/quotes.test.js
//
// 하루 한 문장 규칙:
//   dayNumber('YYYY-MM-DD') = 1970-01-01부터 센 날 수(UTC 달력 기준 — 시간대와 무관하게 날짜 문자열만 본다)
//   오늘의 번호 = (dayNumber + 다른문장 누른 횟수) mod 묶음 길이  → 같은 날엔 같은 문장, 다음 날은 다음 문장
//   묶음 안 순서는 sort 오름차순(같으면 id) — DB에서 받은 순서에 기대지 않는다.

export const DEFAULT_SET = 'book';
export const MINE = 'mine';
export const MINE_LABEL = '내 문장';
export const MINE_SOURCE = '내가 적은 문장';
export const MAX_MINE_LENGTH = 300; // user_quotes.body CHECK와 같게
export const LONG_QUOTE = 60; // 이보다 길면 글자를 한 단계 줄인다(시안 v11과 같은 기준)

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD'가 실제 있는 날짜인가 */
export function isDate(s) {
  const m = DATE_RE.exec(String(s ?? ''));
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** 1970-01-01 = 0. 잘못된 날짜면 null */
export function dayNumber(dateStr) {
  if (!isDate(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

const mod = (n, len) => ((n % len) + len) % len;

/** 그날 보여 줄 번호. 문장이 없으면 -1 */
export function pickIndex(dateStr, length, offset = 0) {
  const len = Math.floor(Number(length) || 0);
  if (len <= 0) return -1;
  const day = dayNumber(dateStr);
  if (day === null) return -1;
  return mod(day + (Math.floor(Number(offset) || 0)), len);
}

/** 그날 보여 줄 문장. 없으면 null */
export function pickQuote(list, dateStr, offset = 0) {
  const i = pickIndex(dateStr, list?.length || 0, offset);
  return i < 0 ? null : list[i];
}

/** 「다른 문장」 한 번 누른 뒤의 offset (묶음 길이로 돌아온다) */
export function nextOffset(offset, length) {
  const len = Math.floor(Number(length) || 0);
  if (len <= 1) return 0;
  return mod((Math.floor(Number(offset) || 0)) + 1, len);
}

/** 그날 index번째 문장이 보이게 하는 offset — 내 문장을 막 추가했을 때 그 문장을 보여 주는 데 쓴다 */
export function offsetToShow(dateStr, index, length) {
  const len = Math.floor(Number(length) || 0);
  const day = dayNumber(dateStr);
  if (len <= 0 || day === null) return 0;
  return mod(Number(index) - day, len);
}

const bySort = (a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0) || String(a.id).localeCompare(String(b.id));

/**
 * 칩으로 보일 묶음: enabled=false는 숨기고 sort 순, 맨 끝에 「내 문장」.
 * @returns {{id:string,label:string,note:string|null}[]}
 */
export function visibleSets(sets) {
  const db = (Array.isArray(sets) ? sets : [])
    .filter((s) => s && s.id && s.id !== MINE && s.enabled !== false)
    .sort(bySort)
    .map((s) => ({ id: String(s.id), label: String(s.label || s.id), note: setNote(s) }));
  return [...db, { id: MINE, label: MINE_LABEL, note: null }];
}

/** 묶음 설명 줄. 성경은 번역본(개역개정)을 반드시 밝힌다 — DB note에 빠져 있어도 붙인다 */
export function setNote(set) {
  const note = (set?.note ?? '').toString().trim();
  if (set?.id === 'bible' && !note.includes('개역개정')) return note ? `${note} · 개역개정` : '개역개정';
  return note || null;
}

/** 저장해 둔 묶음이 지금도 보이면 그것, 아니면 기본(인생관리), 그것도 없으면 첫 칩 */
export function resolveSet(saved, visible) {
  const ids = (visible || []).map((s) => s.id);
  if (saved && ids.includes(saved)) return saved;
  if (ids.includes(DEFAULT_SET)) return DEFAULT_SET;
  return ids[0] || MINE;
}

/**
 * 한 묶음의 문장 목록(보여 줄 모양으로 정리)
 * @returns {{id:string,body:string,source:string|null,topic:string|null,mine:boolean}[]}
 */
export function quotesForSet(setId, { quotes = [], mine = [] } = {}) {
  if (setId === MINE) {
    return [...(mine || [])]
      .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id)))
      .map((q) => ({ id: String(q.id), body: String(q.body || ''), source: MINE_SOURCE, topic: null, mine: true }));
  }
  return (quotes || [])
    .filter((q) => q && q.set_id === setId && q.enabled !== false && String(q.body || '').trim())
    .sort(bySort)
    .map((q) => ({ id: String(q.id), body: String(q.body).trim(), source: q.source || null, topic: q.topic || null, mine: false }));
}

/** 내 문장 입력 검사: 앞뒤 공백·연속 공백 정리, 1~300자 */
export function cleanMine(text) {
  const value = String(text ?? '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  if (!value) return { ok: false, value, error: '문장을 적어 주세요.' };
  if ([...value].length > MAX_MINE_LENGTH) return { ok: false, value, error: `${MAX_MINE_LENGTH}자까지 적을 수 있습니다.` };
  return { ok: true, value, error: null };
}

/**
 * 「다른 문장」 기기 저장 값 읽기. 저장한 날이 오늘이 아니면 0(그날 기본 문장)으로 돌아간다.
 * saved 모양: { date:'YYYY-MM-DD', offsets: { book: 2, … } }
 */
export function readOffset(saved, dateStr, setId) {
  if (!saved || saved.date !== dateStr) return 0;
  const n = Number(saved.offsets?.[setId]);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

/** 「다른 문장」 기기 저장 값 쓰기 — 다른 날 값은 버린다(쌓이지 않게) */
export function writeOffset(saved, dateStr, setId, offset) {
  const base = saved && saved.date === dateStr ? { ...saved.offsets } : {};
  base[setId] = Math.max(0, Math.floor(Number(offset) || 0));
  return { date: dateStr, offsets: base };
}

/** HTML 이스케이프 — 사용자 글(내 문장)과 DB 글 모두 이걸 거쳐 화면에 넣는다 */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
