// AI 함수 6개 — 모델 교체(2026-12-22)와 성찰 프롬프트 개정의 불변 조건
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const FNS = ['ai-weekly-reflection', 'ai-monthly-reflection', 'ai-yearly-reflection', 'ai-monthly-plan', 'ai-yearly-goal-feedback', 'ai-block-suggest'];
const src = Object.fromEntries(FNS.map((f) => [f, readFileSync(new URL(`../supabase/functions/${f}/index.ts`, import.meta.url), 'utf8')]));
const fnText = (s, name) => { const i = s.indexOf(`function ${name}(`); const re = /\n(?:(?:async )?function [A-Za-z]|serve\(|\/\/ ━)/g; re.lastIndex = i + 1; const m = re.exec(s); return s.slice(i, m ? m.index : s.length); };
const load = (s, names) => new Function(stripTypeScriptTypes(names.map((n) => fnText(s, n)).join('\n')) + `; return { ${names.join(', ')} };`)();

test('여섯 함수 모두 기본 모델이 3.5 계열(2.5는 구글이 새 사용자에게 닫음)', () => {
  for (const f of FNS) {
    assert.match(src[f], /GEMINI_MODEL'\) \|\| 'gemini-3\.5-flash-lite'/, f);
    assert.match(src[f], /GEMINI_FALLBACK_MODEL'\) \|\| 'gemini-3\.5-flash'/, f);
    assert.doesNotMatch(src[f], /parts\?\.\[0\]\?\.text/, `${f}: 첫 조각만 읽으면 생각 조각에 걸릴 수 있다`);
  }
});

test('thinkingFor: 2.5는 budget, 3.x는 level, 3.x에 budget을 주지 않는다', () => {
  const { thinkingFor } = load(src['ai-block-suggest'], ['thinkingFor']);
  assert.deepEqual(thinkingFor('gemini-2.5-flash', 'minimal'), { thinkingBudget: 0 });
  assert.equal(thinkingFor('gemini-2.5-flash', 'low'), undefined);
  assert.deepEqual(thinkingFor('gemini-3.5-flash-lite', 'minimal'), { thinkingLevel: 'minimal' });
  assert.deepEqual(thinkingFor('gemini-3.5-flash', 'low'), { thinkingLevel: 'low' });
  for (const f of FNS) assert.match(src[f], /thinkingFor\(model, '(minimal|low)'\)/, f);
});

test('geminiText: 생각 조각은 빼고 이어 붙인다', () => {
  const { geminiText } = load(src['ai-weekly-reflection'], ['geminiText']);
  assert.equal(geminiText({ candidates: [{ content: { parts: [{ text: '생각', thought: true }, { text: '답 ' }, { text: '이어짐' }] } }] }), '답 이어짐');
  assert.equal(geminiText({}), '');
});

test('escapeRawNewlinesInJsonStrings: 문자열 안 개행만 고친다', () => {
  for (const f of ['ai-monthly-plan', 'ai-yearly-goal-feedback']) {
    const { escapeRawNewlinesInJsonStrings: fix } = load(src[f], ['escapeRawNewlinesInJsonStrings']);
    const raw = '{\n  "self_dev": "1. 걷기\n2. 영어",\n  "q": "그가 \\"안녕\\"\n했다"\n}';
    assert.deepEqual(JSON.parse(fix(raw)), { self_dev: '1. 걷기\n2. 영어', q: '그가 "안녕"\n했다' }, f);
    const ok = '{"a": "x\\ny", "b": 1}';
    assert.equal(fix(ok), ok, `${f}: 이미 맞는 JSON은 그대로`);
  }
});

test('성찰 코칭 원칙은 세 함수가 글자까지 같다(함수마다 따로 배포되므로 한 벌씩 있다)', () => {
  const pick = (f) => src[f].match(/const REFLECTION_PRINCIPLES = `([^`]*)`;/)?.[1];
  const w = pick('ai-weekly-reflection');
  assert.ok(w && w.includes('저항') && w.includes('내려놓기'));
  assert.equal(pick('ai-monthly-reflection'), w);
  assert.equal(pick('ai-yearly-reflection'), w);
  for (const f of ['ai-weekly-reflection', 'ai-monthly-reflection', 'ai-yearly-reflection']) {
    assert.doesNotMatch(src[f], /숫자는 절대 사용하지 마세요|SMART 목표 설정/, `${f}: 옛 지시가 남아 있다`);
  }
});
