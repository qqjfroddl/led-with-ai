// 하루 AI 공용 상한(모든 AI 합쳐 10번) — supabase/functions/*/index.ts 의 @daily-cap 블록을 꺼내 가짜 DB로 돌린다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { transformSync } from 'esbuild';

const FN_DIR = new URL('../supabase/functions/', import.meta.url);
const FNS = readdirSync(FN_DIR).filter((n) => n.startsWith('ai-'));
const blockOf = (name) => {
  const s = readFileSync(new URL(`${name}/index.ts`, FN_DIR), 'utf8');
  const m = s.match(/\/\/ @daily-cap-start[\s\S]*?\/\/ @daily-cap-end/);
  return m && m[0];
};

test('AI 함수 6개 모두 같은 하루 상한 블록을 쓴다', () => {
  assert.equal(FNS.length, 6, FNS.join(','));
  const blocks = FNS.map(blockOf);
  blocks.forEach((b, i) => assert.ok(b, `${FNS[i]}에 블록 없음`));
  blocks.forEach((b, i) => assert.equal(b, blocks[0], `${FNS[i]} 블록이 다름`));
  for (const n of FNS) {
    const s = readFileSync(new URL(`${n}/index.ts`, FN_DIR), 'utf8');
    assert.ok(s.includes('aiDailyCheck(supabase, user.id)') && s.includes('aiDailyBlocked(aiCap'), `${n}: 부르기 전 검사 없음`);
    assert.ok(s.includes('aiDailyTake(supabase, user.id, aiCap)'), `${n}: 성공 뒤 세기 없음`);
    assert.ok(s.indexOf('aiDailyCheck(supabase') < s.indexOf('generativelanguage'), `${n}: AI 호출 뒤에 검사함`);
  }
});

// 블록을 실행 가능한 모듈로
const js = transformSync(blockOf(FNS[0]) + '\nexport { aiSeoulDay, aiDailyCheck, aiDailyTake, aiDailyBlocked, AI_DAILY_LIMIT };', { loader: 'ts', format: 'esm' }).code;
const mod = await import('data:text/javascript,' + encodeURIComponent(js));

function fakeDb({ count = 0, role = 'user', setting } = {}) {
  const rows = new Map();
  if (count) rows.set('ai_daily', count);
  const writes = [];
  return {
    writes, rows,
    from(table) {
      const q = { filters: {}, eq(k, v) { this.filters[k] = v; return this; }, select() { return this; },
        async maybeSingle() {
          if (table === 'profiles') return { data: { role } };
          if (table === 'app_settings') return setting === 'error' ? { data: null, error: { message: 'no table' } } : { data: setting ? { value: setting } : null };
          const c = rows.get(this.filters.scope); return { data: c ? { count: c } : null };
        },
        async upsert(row) { writes.push(row); rows.set(row.scope, row.count); return {}; } };
      return q;
    },
  };
}

test('서울 날짜: UTC 15:00 이후는 다음 날', () => {
  assert.equal(mod.aiSeoulDay(new Date('2026-12-20T14:59:00Z')), '2026-12-20');
  assert.equal(mod.aiSeoulDay(new Date('2026-12-20T15:00:00Z')), '2026-12-21');
});

test('처음 쓰면 9번 남고, 10번째 뒤 0, 그다음은 막힌다', async () => {
  const db = fakeDb();
  let cap = await mod.aiDailyCheck(db, 'u1');
  assert.equal(cap.blocked, false);
  assert.deepEqual(await mod.aiDailyTake(db, 'u1', cap), { limit: 10, used: 1, remaining: 9, mode: 'capped' });
  db.rows.set('ai_daily', 9);
  cap = await mod.aiDailyCheck(db, 'u1');
  assert.equal(cap.blocked, false);
  assert.equal((await mod.aiDailyTake(db, 'u1', cap)).remaining, 0);
  cap = await mod.aiDailyCheck(db, 'u1');
  assert.equal(cap.blocked, true);
  const res = mod.aiDailyBlocked(cap, {});
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, 'daily_limit');
});

test('관리자는 10번을 넘어도 막히지 않고 횟수만 센다', async () => {
  const db = fakeDb({ count: 25, role: 'admin' });
  const cap = await mod.aiDailyCheck(db, 'u1');
  assert.equal(cap.blocked, false);
  assert.deepEqual(await mod.aiDailyTake(db, 'u1', cap), { limit: 10, used: 26, remaining: null, mode: 'admin' });
});

test('세는 순간 다시 읽는다 — 그 사이 다른 기기에서 쓴 것도 반영', async () => {
  const db = fakeDb({ count: 3 });
  const cap = await mod.aiDailyCheck(db, 'u1');
  db.rows.set('ai_daily', 5); // 다른 기기에서 두 번 더 씀
  assert.equal((await mod.aiDailyTake(db, 'u1', cap)).used, 6);
});

test('관리자 스위치를 끄면 10번이 넘어도 막히지 않는다(횟수는 셈)', async () => {
  const db = fakeDb({ count: 15, setting: { on: false } });
  const cap = await mod.aiDailyCheck(db, 'u1');
  assert.equal(cap.blocked, false);
  assert.deepEqual(await mod.aiDailyTake(db, 'u1', cap), { limit: 10, used: 16, remaining: null, mode: 'open' });
});

test('스위치를 켜거나·행이 없거나·못 읽으면 제한한다', async () => {
  for (const setting of [{ on: true }, undefined, 'error']) {
    const cap = await mod.aiDailyCheck(fakeDb({ count: 10, setting }), 'u1');
    assert.equal(cap.blocked, true, JSON.stringify(setting));
  }
});
