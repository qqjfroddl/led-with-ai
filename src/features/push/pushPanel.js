// 꾸미기 패널 속 「폰 알림」 칸 — 이 기기 알림 켜기·끄기·시험, 하루 고정 알림 시각
import { toast } from '../../utils/toast.js';
import { pushSupport, currentSubscription, enablePush, disablePush, sendTestPush, loadDailyPrefs, saveDailyPrefs } from './pushClient.js';

const REASON = {
  'ios-needs-home': '아이폰은 Safari 아래 「공유」 → 「홈 화면에 추가」 → 홈 화면의 「인생관리」 아이콘으로 열어야 알림을 켤 수 있어요.',
  unsupported: '이 브라우저는 알림을 받을 수 없어요. 크롬·엣지·사파리(홈 화면 앱)에서 열어 주세요.',
  'not-configured': '알림 기능을 준비하고 있어요. 곧 열립니다.',
  denied: '알림이 차단돼 있어요. 브라우저(또는 폰 설정)의 사이트 알림을 「허용」으로 바꿔 주세요.',
};

export async function mountPushPanel(el, { userId }) {
  if (!el || !userId) return;
  const sup = pushSupport();
  const sub = sup.ok ? await currentSubscription() : null;
  const prefs = await loadDailyPrefs(userId).catch(() => ({ notMigrated: true }));
  if (prefs.notMigrated) {
    el.innerHTML = '<p class="look-note">폰 알림은 곧 열립니다.</p>';
    return;
  }
  const on = !!sub && Notification.permission === 'granted';
  el.innerHTML = `
    <div class="push-state ${on ? 'is-on' : ''}">이 기기 알림: <b>${on ? '켜짐' : '꺼짐'}</b></div>
    ${!sup.ok || sup.reason === 'denied' ? `<p class="look-note">${REASON[sup.reason] || REASON.unsupported}</p>` : ''}
    <div class="look-row">
      ${sup.ok && sup.reason !== 'denied' ? (on
        ? '<button type="button" class="look-chip" data-push="off">이 기기 알림 끄기</button><button type="button" class="look-chip" data-push="test">시험 알림 보내기</button>'
        : '<button type="button" class="look-chip is-on" data-push="on">이 기기에서 알림 받기</button>') : ''}
    </div>
    <div class="look-sub">매일 알림 (비우면 안 보냄)</div>
    <label class="push-time">아침 — 오늘 할일 정하기 <input type="time" data-pref="morning_time" value="${(prefs.morning_time || '').slice(0, 5)}"></label>
    <label class="push-time">밤 — 하루 성찰 <input type="time" data-pref="evening_time" value="${(prefs.evening_time || '').slice(0, 5)}"></label>
    <p class="look-note">루틴마다 알림은 「계획 › 루틴 관리 › 루틴 세부 설정」에서 시각과 함께 켭니다. 밤 성찰 알림은 그날 성찰을 이미 썼으면 오지 않아요.</p>`;

  el.querySelector('[data-push="on"]')?.addEventListener('click', async () => {
    const r = await enablePush(userId).catch((e) => ({ ok: false, reason: 'save-failed', error: e }));
    if (r.ok) toast('이 기기에서 알림을 받습니다.', 'success');
    else toast(REASON[r.reason] || '알림을 켜지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 'warn');
    mountPushPanel(el, { userId });
  });
  el.querySelector('[data-push="off"]')?.addEventListener('click', async () => {
    await disablePush();
    toast('이 기기 알림을 껐습니다.', 'success');
    mountPushPanel(el, { userId });
  });
  el.querySelector('[data-push="test"]')?.addEventListener('click', async () => {
    const r = await sendTestPush();
    if (r.ok && r.sent) toast('시험 알림을 보냈어요. 몇 초 안에 도착합니다.', 'success');
    else if (r.ok && r.throttled) toast('방금 보냈어요. 1분 뒤에 다시 눌러 주세요.', 'info');
    else toast('시험 알림을 보내지 못했습니다.', 'error');
  });
  el.querySelectorAll('[data-pref]').forEach((inp) => inp.addEventListener('change', async () => {
    const v = Object.fromEntries([...el.querySelectorAll('[data-pref]')].map((i) => [i.dataset.pref, i.value || null]));
    try { await saveDailyPrefs(userId, v); toast('매일 알림 시각을 저장했어요.', 'success'); } catch { toast('저장하지 못했습니다.', 'error'); }
  }));
}
