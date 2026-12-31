// 로그인 화면(brandLogo.js)과 신청 페이지(apply.html)는 같은 로고를 쓴다 — 한쪽만 바뀌는 것을 막는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brandLogoHtml } from '../src/components/brandLogo.js';

const flat = (s) => s.replace(/>\s+</g, '><').trim();

test('신청 페이지 로고가 로그인 화면 로고와 같다', () => {
  const html = readFileSync(new URL('../apply.html', import.meta.url), 'utf8');
  assert.ok(flat(html).includes(flat(brandLogoHtml())));
});

test('9블록 로고: 칸 9개, 가운데 한 칸만 진하다', () => {
  const logo = brandLogoHtml();
  assert.equal(logo.match(/<rect /g).length, 9);
  assert.equal(logo.match(/c1-on/g).length, 1);
});
