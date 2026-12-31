// ai-block-suggest 함수 전체를 가짜 AI·가짜 DB로 돌린다 — 한 화면 세 칸을 한 번으로 세는지(2026-12-31)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

const src = readFileSync(new URL('../supabase/functions/ai-block-suggest/index.ts', import.meta.url), 'utf8').replace(/^import .*$/gm, '');
const js = transformSync(src, { loader: 'ts', format: 'esm' }).code;

function setup({ used = 0, gemini }) {
  const counts = new Map([['ai_daily', used]]); const prompts = [];
  const db = { auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
    from: (table) => { const w = {}; const q = { select: () => q, eq: (k, v) => { w[k] = v; return q; },
      single: async () => ({ data: { status: 'approved', role: 'user' } }),
      maybeSingle: async () => ({ data: table === 'profiles' ? { role: 'user' } : table === 'ai_usage_counters' && counts.has(w.scope) ? { count: counts.get(w.scope) } : null }),
      upsert: async (r) => { counts.set(r.scope, r.count); return {}; } }; return q; } };
  let handler;
  const fetchFake = async (url, o) => {
    const prompt = JSON.parse(o.body).contents[0].parts[0].text; prompts.push(prompt);
    const out = gemini(prompt);
    if (out instanceof Error) throw out;
    return out === null ? new Response('{}', { status: 400 }) : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }));
  };
  new Function('serve', 'createClient', 'Deno', 'fetch', 'console', js)((h) => { handler = h; }, () => db, { env: { get: () => 'x' } }, fetchFake, { error() {} });
  const post = async (body) => { const r = await handler(new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify(body) })); return { status: r.status, body: await r.json() }; };
  return { post, counts, prompts };
}
const three = ['오후에도 지치지 않는 몸', '하고 싶은 일을 미루지 않도록', '곁의 사람과 오래 걷는 나'];
const cell = (keyword, x = {}) => ({ domain: 'self_dev', keyword, ...x });

test('세 칸을 한 번에 받고 하루 횟수는 한 번만 센다', async () => {
  const { post, counts, prompts } = setup({ used: 3, gemini: () => three });
  const r = await post({ kind: 'meaning', cells: [cell('건강'), cell('독서'), cell('영어')] });
  assert.equal(r.status, 200); assert.equal(prompts.length, 3);
  assert.deepEqual(r.body.results.map((x) => x.suggestions), [three, three, three]);
  assert.equal(counts.get('ai_daily'), 4); assert.equal(r.body.ai_daily.remaining, 6);
});

test('의미를 적어 두었으면 한마디와 다듬은 안을 준다', async () => {
  const { post, prompts } = setup({ gemini: (p) => (/초안|이렇게 적었다/.test(p) ? { feedback: '모습이 보입니다', suggestions: three } : three) });
  const r = await post({ kind: 'meaning', cells: [cell('건강', { draft: '튼튼한 몸' }), cell('독서')] });
  assert.match(prompts[0], /의미 한 줄을 이렇게 적었다: 「튼튼한 몸」/);
  assert.deepEqual(r.body.results.map((x) => [x.review, x.feedback]), [[true, '모습이 보입니다'], [false, '']]);
});

test('한 칸이 실패하거나 연결이 끊겨도 나머지 칸은 준다. 다 실패하면 세지 않는다', async () => {
  const one = setup({ gemini: (p) => (p.includes('「독서」') ? new Error('끊김') : p.includes('「영어」') ? null : three) });
  const r = await one.post({ kind: 'meaning', cells: [cell('건강'), cell('독서'), cell('영어')] });
  assert.deepEqual(r.body.results.map(Boolean), [true, false, false]);
  const all = setup({ used: 2, gemini: () => null });
  const f = await all.post({ kind: 'goal', cells: [cell('건강')] });
  assert.equal(f.status, 502); assert.equal(all.counts.get('ai_daily'), 2);
});

test('네 칸째는 자르고, 다 쓴 날은 부르지 않고, 잘못된 칸은 막는다', async () => {
  const a = setup({ gemini: () => three });
  assert.equal((await a.post({ kind: 'meaning', cells: ['가', '나', '다', '라'].map((k) => cell(k)) })).body.results.length, 3);
  const b = setup({ used: 10, gemini: () => three });
  assert.equal((await b.post({ kind: 'meaning', cells: [cell('건강')] })).status, 429); assert.equal(b.prompts.length, 0);
  for (const cells of [[], [cell('')], [{ domain: 'x', keyword: '건강' }], [null]]) assert.equal((await a.post({ kind: 'meaning', cells })).status, 400);
});

test('예전 화면이 보내는 한 칸 요청도 그대로 답한다', async () => {
  const { post, counts } = setup({ gemini: () => ({ feedback: '좋습니다', items: [{ line: '점심 뒤 15분 걷기', replaces: '운동' }, { line: '자기 전 책 읽기', replaces: '' }] }) });
  const r = await post({ kind: 'plan', domain: 'self_dev', keyword: '건강', goal: '주 3회 걷기', month: '2026년 12월', draft: '운동' });
  assert.equal(r.status, 200); assert.equal(r.body.results, undefined);
  assert.deepEqual(r.body.suggestions, ['점심 뒤 15분 걷기', '자기 전 책 읽기']); assert.equal(r.body.items[0].replaces, '운동'); assert.equal(r.body.review, true);
  assert.equal(counts.get('ai_daily'), 1);
});
