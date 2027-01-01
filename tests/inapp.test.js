// 카카오톡 등 앱 안의 브라우저 판별과, 로그인 화면 안내가 맞게 나오는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectInApp, externalUrl, manualSteps, homeSteps } from '../src/utils/inapp.js';
import { inAppNoticeHtml } from '../src/components/inappNotice.js';

// 앱 안의 브라우저 판별. 글자는 각 앱이 실제로 붙이는 꼴을 옮긴 것이다
const UA = {
  kakaoIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK/25.9.1 (INAPP)',
  kakaoAnd: 'Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36;KAKAOTALK/25.9.1 (INAPP)',
  instaIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 355.0.0.29.78 (iPhone15,2; iOS 18_1; ko_KR; ko; scale=3.00; 1179x2556; 660000000)',
  fbAnd: 'Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/485.0.0.70.77;]',
  lineIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.16.0',
  wvAnd: 'Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36',
  safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  chromeAnd: 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  naver: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 NAVER(inapp; search; 2000; 12.10.1; 15PRO)',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
};

test('앱 안의 브라우저: 카카오톡·인스타그램·페이스북·라인·이름 모를 앱을 알아보고, 보통 브라우저는 그냥 둔다', () => {
  assert.deepEqual(detectInApp(UA.kakaoIos), { app: 'kakao', name: '카카오톡', os: 'ios' });
  assert.deepEqual(detectInApp(UA.kakaoAnd), { app: 'kakao', name: '카카오톡', os: 'android' });
  assert.equal(detectInApp(UA.instaIos).app, 'instagram'); assert.equal(detectInApp(UA.fbAnd).app, 'facebook'); assert.equal(detectInApp(UA.lineIos).app, 'line');
  assert.equal(detectInApp(UA.wvAnd).app, 'other');
  for (const k of ['safari', 'chromeAnd', 'samsung', 'naver', 'mac']) assert.equal(detectInApp(UA[k]), null, k);
  assert.equal(detectInApp(''), null); assert.equal(detectInApp(), null);
});

test('앱 안의 브라우저: 바깥 브라우저로 여는 주소', () => {
  const href = 'https://example.com/game/?a=1&b=가';
  assert.equal(externalUrl(detectInApp(UA.kakaoIos), href), `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}`);
  assert.equal(externalUrl(detectInApp(UA.kakaoAnd), href), `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}`);
  assert.equal(new URL(externalUrl(detectInApp(UA.lineIos), href)).searchParams.get('openExternalBrowser'), '1');
  const intent = externalUrl(detectInApp(UA.fbAnd), 'https://example.com/game/?a=1');
  assert.ok(intent.startsWith('intent://example.com/game/?a=1#Intent;scheme=https;') && intent.endsWith(';end'));
  assert.equal(externalUrl(detectInApp(UA.instaIos), href), null, '아이폰 인스타그램은 바로 여는 길이 없다 → 손으로 여는 법만');
  assert.equal(externalUrl(null, href), null);
});

test('앱 안의 브라우저: 손으로 여는 법과 홈 화면 추가 안내가 기기에 맞게 나온다', () => {
  assert.match(manualSteps(detectInApp(UA.kakaoIos)), /Safari로 열기/); assert.match(manualSteps(detectInApp(UA.kakaoAnd)), /다른 브라우저로 열기/);
  assert.match(manualSteps(detectInApp(UA.instaIos)), /외부 브라우저/); assert.equal(manualSteps(null), '');
  assert.equal(homeSteps(UA.safari).length, 1); assert.match(homeSteps(UA.safari)[0].how, /홈 화면에 추가/);
  assert.match(homeSteps(UA.chromeAnd)[0].who, /안드로이드/); assert.equal(homeSteps(UA.mac).length, 2);
});

test('로그인 화면 안내: 카카오톡이면 「다른 브라우저로 열기」가 있고, 보통 브라우저면 아무것도 넣지 않는다', () => {
  const html = inAppNoticeHtml(detectInApp(UA.kakaoAnd), 'https://example.com/index.html');
  assert.match(html, /카카오톡 안에서 열렸습니다/); assert.match(html, /data-inapp="open"/); assert.match(html, /data-inapp="copy"/);
  const insta = inAppNoticeHtml(detectInApp(UA.instaIos), 'https://example.com/');
  assert.doesNotMatch(insta, /data-inapp="open"/, '바로 여는 길이 없으면 단추를 보여 주지 않는다'); assert.match(insta, /주소 복사/);
  assert.equal(inAppNoticeHtml(detectInApp(UA.safari), 'https://example.com/'), '');
});
