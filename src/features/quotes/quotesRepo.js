// 오늘의 문장 — Supabase 입출력 (2026-11-29, 장준식)
// 테이블(supabase/create_v2_phase2.sql): quote_sets·quotes(승인 사용자 읽기 전용), user_quotes(본인만 읽기·쓰기·지우기)
// 한 번 불러 캐시한다 — 위젯을 다시 그려도(오늘 화면 재방문) 다시 요청하지 않는다. 실패하면 캐시를 비워 「다시 시도」가 새로 부른다.
// 테이블이 아직 없으면(마이그레이션 전) 오류 대신 { notMigrated: true }를 돌려준다.
import { supabase } from '../../config/supabase.js';
import { isNotMigrated } from '../../services/lifeBlocksRepo.js';
import { cleanMine } from './quotePick.js';

const cache = new Map(); // userId → Promise<{ notMigrated, sets, quotes, mine }>

class QuotesError extends Error {
  constructor(error, action) {
    super(`${action}: ${error?.message || error}`);
    this.cause = error;
    this.notMigrated = isNotMigrated(error);
  }
}

async function fetchAll(userId) {
  const [sets, quotes, mine] = await Promise.all([
    supabase.from('quote_sets').select('id, label, note, sort, enabled').order('sort'),
    supabase.from('quotes').select('id, set_id, sort, body, source, topic, enabled').order('sort'),
    supabase.from('user_quotes').select('id, body, created_at').eq('user_id', userId).order('created_at'),
  ]);
  const errs = [sets.error, quotes.error, mine.error].filter(Boolean);
  // 셋은 같은 마이그레이션 파일로 함께 생긴다 — 하나라도 없으면 아직 안 연 것으로 본다
  if (errs.some(isNotMigrated)) return { notMigrated: true, sets: [], quotes: [], mine: [] };
  if (errs.length) throw new QuotesError(errs[0], '오늘의 문장 불러오기');
  return { notMigrated: false, sets: sets.data || [], quotes: quotes.data || [], mine: mine.data || [] };
}

/** 묶음·문장·내 문장을 한 번에(캐시). force면 다시 부른다 */
export function loadQuotes(userId, { force = false } = {}) {
  const key = String(userId || '');
  if (!key) return Promise.reject(new Error('로그인 사용자 id가 없습니다.'));
  if (force) cache.delete(key);
  if (!cache.has(key)) {
    const p = fetchAll(key).catch((e) => { cache.delete(key); throw e; });
    cache.set(key, p);
  }
  return cache.get(key);
}

/** 캐시가 이미 채워졌으면 그 값을 동기적으로 쓰기 위한 확인용 */
export function hasCache(userId) {
  return cache.has(String(userId || ''));
}

async function patchCache(userId, fn) {
  const key = String(userId);
  if (!cache.has(key)) return;
  const data = await cache.get(key).catch(() => null);
  if (data) cache.set(key, Promise.resolve(fn(data)));
}

/** 내 문장 추가 → 추가된 행 */
export async function addMine(userId, text) {
  const c = cleanMine(text);
  if (!c.ok) throw new Error(c.error);
  const { data, error } = await supabase.from('user_quotes')
    .insert({ user_id: userId, body: c.value })
    .select('id, body, created_at').single();
  if (error) throw new QuotesError(error, '내 문장 저장');
  await patchCache(userId, (d) => ({ ...d, mine: [...d.mine, data] }));
  return data;
}

/** 내 문장 지우기 (RLS가 본인 것만 허용하지만 user_id도 함께 건다) */
export async function removeMine(userId, id) {
  const { error } = await supabase.from('user_quotes').delete().eq('id', id).eq('user_id', userId);
  if (error) throw new QuotesError(error, '내 문장 지우기');
  await patchCache(userId, (d) => ({ ...d, mine: d.mine.filter((q) => String(q.id) !== String(id)) }));
}

/** 로그아웃·하네스용 */
export function clearQuotesCache() {
  cache.clear();
}
