// 오늘 화면 루틴 줄 꾸밈(인생관리 2.0 2단계): 영역 색 꼬리표 · 시각 · 알림 표시, 성찰 저장 → 연결된 루틴 자동 체크.
// 설정은 routine_settings(시간대+제목 열쇠). 테이블이 없으면(마이그레이션 전) 아무것도 하지 않는다.
import { loadRoutineSettings, settingKey, AREAS, hhmm } from '../services/routineSettingsRepo.js';

const AREA_LABEL = Object.fromEntries(AREAS.map((a) => [a.key, a.label]));
const SLOT_OF = { 'morning-routines-list': 'morning', 'daytime-routines-list': 'daytime', 'night-routines-list': 'night' };
let settings = new Map();
let observer = null;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function slotOf(item) {
  const list = item.closest('[id$="-routines-list"]');
  return SLOT_OF[list?.id] || null;
}
function titleOf(item) { return (item.querySelector(':scope > span')?.textContent || '').trim(); }

function decorate(item) {
  const s = settings.get(settingKey(slotOf(item), titleOf(item)));
  let tag = item.querySelector(':scope > .rt-meta');
  if (!s || (!s.area && !s.time_of_day)) { tag?.remove(); return; }
  if (!tag) {
    tag = document.createElement('span');
    tag.className = 'rt-meta';
    item.querySelector(':scope > span')?.insertAdjacentElement('afterend', tag);
  }
  tag.innerHTML = [
    s.time_of_day ? `<span class="rt-time">${s.remind ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg>' : ''}${esc(hhmm(s.time_of_day))}</span>` : '',
    s.area ? `<span class="rt-area" data-area="${esc(s.area)}">${esc(AREA_LABEL[s.area] || '')}</span>` : '',
  ].join('');
  tag.setAttribute('aria-label', [s.time_of_day ? `${hhmm(s.time_of_day)}${s.remind ? ' 알림' : ''}` : '', s.area ? `${AREA_LABEL[s.area]} 영역` : ''].filter(Boolean).join(', '));
}

const decorateAll = () => document.querySelectorAll('.routine-item[data-routine-id]').forEach(decorate);

/** 오늘 화면을 그릴 때 한 번 */
export async function mountRoutineExtras(userId) {
  try {
    const r = await loadRoutineSettings(userId);
    settings = r.map;
  } catch (e) {
    console.warn('[routine-extras] 설정을 불러오지 못함', e);
    settings = new Map();
  }
  observer?.disconnect();
  const root = document.getElementById('today-routines-section');
  if (!root) return;
  observer = new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (n.nodeType !== 1 || n.closest?.('.rt-meta, .ft-slot')) continue;
      if (n.matches?.('.routine-item')) decorate(n); else n.querySelectorAll?.('.routine-item[data-routine-id]').forEach(decorate);
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  decorateAll();
}

/** 성찰을 저장한 직후: 「성찰 연결」 켠 루틴 중 아직 안 한 것을 체크(기존 체크 처리를 그대로 탄다). 체크한 수를 돌려준다 */
export function checkReflectionLinked() {
  let n = 0;
  document.querySelectorAll('.routine-item[data-routine-id]').forEach((item) => {
    const s = settings.get(settingKey(slotOf(item), titleOf(item)));
    const box = item.querySelector('input[type="checkbox"]');
    if (s?.reflection_link && box && !box.checked && !box.disabled) { box.click(); n++; }
  });
  return n;
}
