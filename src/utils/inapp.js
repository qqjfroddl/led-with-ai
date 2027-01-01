/* 카카오톡처럼 「앱 안의 브라우저」에서 열렸는지 알아보고, 바깥 브라우저로 여는 길과 홈 화면에 추가하는 법을 알려 준다.
   (순수 계산, 시험 대상 — tests/inapp.test.js) 뱃심 대장간(fit-game)의 같은 파일과 내용이 같다.
   앱 안의 브라우저에서는 구글이 로그인을 거절한다(「액세스 차단됨」). 그래서 로그인 화면에서 먼저 바깥 브라우저로 보낸다. */

// [표시, 알아보는 글자, 이름]. 네이버·다음 앱은 제대로 된 브라우저라 넣지 않는다
const APPS = [
  ['kakao', /KAKAOTALK/i, '카카오톡'],
  ['line', /\bLine\//i, '라인'],
  ['instagram', /Instagram/i, '인스타그램'],
  ['facebook', /FBAN|FBAV|FB_IAB/i, '페이스북'],
  ['band', /\bBAND\//i, '밴드'],
];

/** 앱 안의 브라우저면 { app, name, os }, 아니면 null */
export function detectInApp(ua = '') {
  const os = /iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : 'other';
  for (const [app, re, name] of APPS) if (re.test(ua)) return { app, name, os };
  if (os === 'android' && /; wv\)/.test(ua)) return { app: 'other', name: '다른 앱', os }; // 이름 모를 안드로이드 앱 안의 브라우저
  return null;
}

/** 바깥 브라우저로 바로 여는 주소. 그런 길이 없는 곳(아이폰의 인스타그램 등)은 null → 손으로 여는 법만 안내한다 */
export function externalUrl(info, href) {
  if (!info) return null;
  if (info.app === 'kakao') return `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}`;
  const u = new URL(href);
  if (info.app === 'line') { u.searchParams.set('openExternalBrowser', '1'); return u.toString(); }
  if (info.os === 'android') return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(':', '')};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end`;
  return null;
}

/** 손으로 바깥 브라우저를 여는 법(한 문장) */
export function manualSteps(info) {
  if (!info) return '';
  if (info.app === 'kakao') return info.os === 'ios'
    ? '화면 아래쪽 공유 단추(네모에서 화살표가 나오는 모양)를 누르고 「Safari로 열기」를 눌러 주세요.'
    : '화면 아래쪽(또는 오른쪽 위) 점 세 개 단추를 누르고 「다른 브라우저로 열기」를 눌러 주세요.';
  if (info.app === 'instagram' || info.app === 'facebook') return '오른쪽 위 점 세 개 단추를 누르고 「외부 브라우저에서 열기」를 눌러 주세요.';
  return '화면의 점 세 개 단추 메뉴에서 「다른 브라우저로 열기」를 눌러 주세요. 없으면 주소를 복사해 크롬이나 사파리에 붙여 넣어 주세요.';
}

/** 홈 화면에 추가하는 법. [{ who, how }] */
export function homeSteps(ua = '') {
  const ios = { who: '아이폰 (사파리)', how: '화면 아래 가운데 공유 단추(네모에서 화살표가 나오는 모양) → 목록을 올려 「홈 화면에 추가」 → 「추가」' };
  const and = { who: '안드로이드 (크롬·삼성 인터넷)', how: '오른쪽 위(삼성 인터넷은 아래) 메뉴 → 「홈 화면에 추가」 또는 「앱 설치」 → 「추가」' };
  return /iPhone|iPad|iPod/i.test(ua) ? [ios] : /Android/i.test(ua) ? [and] : [ios, and];
}
