// supabase/functions/ai-block-suggest/index.ts의 순수 규칙 구간(@rules-start~end)을 그대로 읽어 시험한다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const src = readFileSync(new URL('../supabase/functions/ai-block-suggest/index.ts', import.meta.url), 'utf8');
const rules = stripTypeScriptTypes(src.slice(src.indexOf('// @rules-start'), src.indexOf('// @rules-end')));
const R = new Function(`${rules}; return { DOMAINS, buildPrompt, cleanSuggestions, seoulDay, cleanInput, EXAMPLES, examplesFor };`)();

test('세 영역 키가 앱(lifeBlocks DOMAINS)과 같다', async () => {
  const { DOMAINS } = await import('../src/utils/lifeBlocks.js');
  assert.deepEqual(Object.keys(R.DOMAINS).sort(), DOMAINS.map((d) => d.key).sort());
});

test('프롬프트: 영역 질문·키워드·금지 규칙·재정 단서', () => {
  const p = R.buildPrompt('work_finance', '저축', '');
  assert.match(p, /업무·재정/); assert.match(p, /「저축」/); assert.match(p, /건강하게/); assert.match(p, /숫자·기한 금지/);
  assert.doesNotMatch(R.buildPrompt('self_dev', '건강', ''), /건강하게」 결/);
  assert.match(R.buildPrompt('relationship', '벚꽃 사진', '봄 기록'), /지금 적어 둔 한 줄: 「봄 기록」/);
});

test('cleanSuggestions: 3개까지, 숫자·금지어·중복·꾸밈 제거', () => {
  assert.deepEqual(R.cleanSuggestions('```json\n["오후에도 지치지 않는 몸", "하고 싶은 일을 미루지 않도록!", "1년에 10kg 빼는 나", "갓생 사는 아침", "오후에도 지치지 않는 몸", "곁의 사람과 오래 걷는 나", "넷째"]\n```'),
    ['오후에도 지치지 않는 몸', '하고 싶은 일을 미루지 않도록', '곁의 사람과 오래 걷는 나']);
  assert.deepEqual(R.cleanSuggestions('엉망'), []);
  assert.deepEqual(R.cleanSuggestions({ suggestions: ['「소중한 사람과 맞는 봄」'] }), ['소중한 사람과 맞는 봄']);
});

test('하루 열쇠는 서울 날짜', () => {
  assert.equal(R.seoulDay(new Date('2026-11-30T15:30:00Z')), '2026-12-01');
  assert.equal(R.cleanInput('  건강   관리 ', 40), '건강 관리');
});

test('예시 문장을 그대로 베낀 후보는 버리고, 프롬프트는 베끼지 말라고 한다', () => {
  assert.deepEqual(R.cleanSuggestions([R.EXAMPLES[0], '아침마다 가볍게 일어나는 몸', R.EXAMPLES[1]]), ['아침마다 가볍게 일어나는 몸']);
  const p = R.buildPrompt('self_dev', '건강', '');
  assert.match(p, /가져다 쓰지 말고/);
  assert.doesNotMatch(p, /· 건강:/); // 같은 키워드 예시는 넣지 않는다
  assert.equal(R.examplesFor('건강 관리').length, 2);
  assert.ok(R.examplesFor('독서').every((x) => x.lines.length === 3));
});
