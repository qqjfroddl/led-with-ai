// 루틴 세부 설정 패널 (2026-11-29, 장준식) — 목표관리 화면에 붙는 독립 모듈.
// 루틴마다 영역(오늘 화면에서 할일과 같은 색)·시각·🔔 알림·성찰 연결을 정한다.
// 바꾸면 줄마다 0.5초 묶어 바로 저장하고, 줄 끝에 「저장 중…」「저장됨」「저장 실패 — 다시」를 보인다.
// DB 입출력은 services/routineSettingsRepo.js 만 쓴다(테이블이 없으면 조용한 안내).
import { loadRoutineSettings, saveRoutineSetting, settingKey, AREAS } from '../../services/routineSettingsRepo.js';
import {
  buildRows, countRows, rowKey, normalizeSetting, applyChange, createRowSaver, esc, SAVE_DELAY_MS,
} from './settingsLogic.js';

// 인라인 SVG(외부 아이콘 의존 없음). 색은 currentColor
const svg = (d, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
const ICON = {
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0',
  link: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.5 2.5L16 9.5',
  x: 'M18 6 6 18M6 6l12 12',
  check: 'M20 6 9 17l-5-5',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  retry: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
};

let uid = 1; // 한 화면에 패널이 둘 이상 붙어도 제목 id가 겹치지 않게
const LEAD = '루틴은 매일(또는 정한 요일) 하는 습관입니다. 영역을 고르면 오늘 화면에서 할일과 같은 색으로 보입니다.';

/**
 * 패널을 el 안에 그린다.
 * @param {HTMLElement} el
 * @param {{ userId: string, routines: object, delay?: number }} opts
 * @returns {Function & { refresh(routines): void, destroy(): void }} 떼는 함수(.refresh 로 루틴 목록 다시 그리기)
 */
export function mountRoutineSettings(el, { userId, routines, delay = SAVE_DELAY_MS } = {}) {
  if (!el) throw new Error('mountRoutineSettings: 붙일 요소가 없습니다');
  let alive = true;
  let phase = 'loading'; // loading | ready | notMigrated | error
  let current = routines || {};
  let groups = buildRows(current);
  let rowsByIdx = []; // data-row 번호 → 줄 정보(열쇠에 NUL이 있어 속성에 넣지 않는다)
  const settings = new Map(); // 열쇠 → 화면 설정(정규화된 값)
  const savers = new Map(); // 열쇠 → 저장기(refresh 뒤에도 유지)

  el.innerHTML = `<section class="rs" aria-labelledby="rs-title-${uid}">
      <header class="rs-head">
        <h3 class="rs-title" id="rs-title-${uid}">루틴 세부 설정</h3>
        <p class="rs-lead">${LEAD}</p>
      </header>
      <div class="rs-body" data-rs-body></div>
    </section>`;
  const body = el.querySelector('[data-rs-body]');
  uid += 1;

  const settingOf = (key) => settings.get(key) || normalizeSetting(null);

  function saverFor(item) {
    let s = savers.get(item.key);
    if (s) return s;
    s = createRowSaver({
      delay,
      save: (value) => saveRoutineSetting(userId, { slot: item.slot, title: item.title, ...value }),
      onStatus: () => paintStatus(item.key),
    });
    savers.set(item.key, s);
    return s;
  }

  // ── 그리기 ──
  function areaOptions(sel) {
    return `<option value=""${sel ? '' : ' selected'}>선택 안 함</option>`
      + AREAS.map((a) => `<option value="${a.key}"${sel === a.key ? ' selected' : ''}>${esc(a.label)}</option>`).join('');
  }

  function rowHtml(item, idx) {
    const s = settingOf(item.key);
    const name = esc(item.title);
    return `<li class="rs-row" data-row="${idx}" data-area="${s.area || ''}">
        <div class="rs-top">
          <span class="rs-dot" aria-hidden="true"></span>
          <span class="rs-name">${name}</span>
          ${item.weekend && !item.weekday ? '<span class="rs-tag">주말</span>' : ''}
          <span class="rs-status" data-rs-status aria-live="polite"></span>
        </div>
        <div class="rs-ctrls">
          <label class="rs-field">
            <span class="rs-lbl">영역</span>
            <select class="rs-select" data-rs="area" aria-label="${name} 영역">${areaOptions(s.area)}</select>
          </label>
          <span class="rs-field rs-timefield">
            <label class="rs-field-in"><span class="rs-lbl">시각</span>
              <input class="rs-time" type="time" data-rs="time" value="${s.time_of_day || ''}" aria-label="${name} 시각"></label>
            <button type="button" class="rs-clear" data-rs="clear-time" aria-label="${name} 시각 지우기" title="시각 지우기"${s.time_of_day ? '' : ' hidden'}>${svg(ICON.x, 14)}</button>
          </span>
          <span class="rs-toggles">
            <button type="button" class="rs-toggle" data-rs="remind" aria-pressed="${s.remind}" aria-label="${name} 알림"${s.time_of_day ? '' : ' disabled title="시각을 먼저 정하세요"'}>${svg(ICON.bell)}<span>알림</span></button>
            <button type="button" class="rs-toggle" data-rs="reflection" aria-pressed="${s.reflection_link}" aria-label="${name} 성찰 연결" title="하루 성찰을 저장하면 이 루틴을 자동 체크">${svg(ICON.link)}<span>성찰 연결</span></button>
          </span>
        </div>
      </li>`;
  }

  function render() {
    if (!alive) return;
    if (phase === 'loading') { body.innerHTML = '<p class="rs-quiet" role="status">불러오는 중…</p>'; return; }
    if (phase === 'notMigrated') { body.innerHTML = '<p class="rs-quiet rs-soon" data-rs-state="soon">루틴 세부 설정은 곧 열립니다.</p>'; return; }
    if (phase === 'error') {
      body.innerHTML = `<div class="rs-quiet rs-loadfail" data-rs-state="loadfail" role="alert">설정을 불러오지 못했습니다.
        <button type="button" class="rs-btn" data-rs="reload">${svg(ICON.retry)}다시 불러오기</button></div>`;
      return;
    }
    rowsByIdx = [];
    if (!countRows(groups)) {
      body.innerHTML = '<p class="rs-quiet" data-rs-state="empty">먼저 위에서 월간 데일리 루틴을 적어 주세요.</p>';
      return;
    }
    body.innerHTML = groups.map((g) => `<div class="rs-slot">
        <h4 class="rs-slot-h">${esc(g.label)}</h4>
        <ul class="rs-list">${g.items.map((it) => { rowsByIdx.push(it); return rowHtml(it, rowsByIdx.length - 1); }).join('')}</ul>
      </div>`).join('')
      + `<ul class="rs-notes">
          <li>${svg(ICON.bell)}<span>알림을 켠 루틴은 그 시각에 폰으로 알려 드려요. 먼저 「꾸미기 › 폰 알림」에서 이 기기 알림을 켜 주세요(아이폰은 홈 화면에 추가한 앱에서).</span></li>
          <li>${svg(ICON.link)}<span>「성찰 연결」을 켜면 하루 성찰을 저장할 때 그 루틴이 자동으로 체크됩니다. (예: 성찰노트)</span></li>
        </ul>`;
    rowsByIdx.forEach((it) => paintStatus(it.key));
  }

  function rowEl(key) {
    const idx = rowsByIdx.findIndex((it) => it.key === key);
    return idx < 0 ? null : body.querySelector(`.rs-row[data-row="${idx}"]`);
  }

  function paintStatus(key) {
    if (!alive) return;
    const li = rowEl(key);
    const box = li?.querySelector('[data-rs-status]');
    if (!box) return;
    const s = savers.get(key);
    const st = s?.status || 'idle';
    li.dataset.state = st;
    if (st === 'waiting' || st === 'saving') box.innerHTML = '<span class="rs-st rs-st-saving"><i class="rs-spin" aria-hidden="true"></i>저장 중…</span>';
    else if (st === 'saved') box.innerHTML = `<span class="rs-st rs-st-ok">${svg(ICON.check, 12)}저장됨</span>`;
    else if (st === 'error') box.innerHTML = `<button type="button" class="rs-st rs-st-err" data-rs="retry"${s.busy ? ' disabled' : ''}>${svg(ICON.alert, 12)}저장 실패 — 다시</button>`;
    else box.innerHTML = '';
  }

  // 화면의 한 줄을 설정값에 맞춘다(입력 칸 자체는 다시 그리지 않는다 — 포커스·입력 중 값 보존)
  function syncRow(li, s) {
    li.dataset.area = s.area || '';
    const remind = li.querySelector('[data-rs="remind"]');
    remind.setAttribute('aria-pressed', String(s.remind));
    remind.disabled = !s.time_of_day;
    if (s.time_of_day) remind.removeAttribute('title'); else remind.title = '시각을 먼저 정하세요';
    li.querySelector('[data-rs="reflection"]').setAttribute('aria-pressed', String(s.reflection_link));
    li.querySelector('[data-rs="clear-time"]').hidden = !s.time_of_day;
    const time = li.querySelector('[data-rs="time"]');
    if (!s.time_of_day && time.value) time.value = '';
  }

  function change(li, field, value) {
    const item = rowsByIdx[Number(li.dataset.row)];
    if (!item) return;
    const before = settingOf(item.key);
    const next = applyChange(before, field, value);
    settings.set(item.key, next);
    syncRow(li, next);
    saverFor(item).schedule(next);
  }

  // ── 이벤트(위임) ──
  function onChange(e) {
    const t = e.target;
    const li = t.closest?.('.rs-row');
    if (!li || !body.contains(li)) return;
    if (t.dataset.rs === 'area') change(li, 'area', t.value);
    if (t.dataset.rs === 'time') change(li, 'time', t.value);
  }
  function onClick(e) {
    const btn = e.target.closest?.('button[data-rs]');
    if (!btn || !el.contains(btn) || btn.disabled) return;
    const act = btn.dataset.rs;
    if (act === 'reload') { load(); return; }
    const li = btn.closest('.rs-row');
    if (!li) return;
    const item = rowsByIdx[Number(li.dataset.row)];
    if (!item) return;
    const s = settingOf(item.key);
    if (act === 'remind') change(li, 'remind', !s.remind);
    else if (act === 'reflection') change(li, 'reflection', !s.reflection_link);
    else if (act === 'clear-time') { change(li, 'time', ''); li.querySelector('[data-rs="time"]').focus(); }
    else if (act === 'retry') { btn.disabled = true; savers.get(item.key)?.retry(); }
  }
  el.addEventListener('change', onChange);
  el.addEventListener('click', onClick);

  // ── 불러오기 ──
  async function load() {
    phase = 'loading'; render();
    if (!userId) { phase = 'error'; render(); return; }
    try {
      const { map, notMigrated } = await loadRoutineSettings(userId);
      if (!alive) return;
      if (notMigrated) { phase = 'notMigrated'; render(); return; }
      for (const [k, row] of map) if (!savers.get(k)?.busy) settings.set(k, normalizeSetting(row));
      phase = 'ready';
    } catch (err) {
      if (!alive) return;
      console.warn('[루틴 세부 설정] 불러오기 실패', err);
      phase = 'error';
    }
    render();
  }
  load();

  function destroy() {
    if (!alive) return;
    for (const s of savers.values()) { s.flush(); s.close(); }
    alive = false;
    el.removeEventListener('change', onChange);
    el.removeEventListener('click', onClick);
    el.innerHTML = '';
  }
  destroy.destroy = destroy;
  /** 목표관리에서 루틴 목록이 바뀌었을 때 — 설정·저장 상태는 그대로 두고 줄만 다시 그린다 */
  destroy.refresh = (next) => {
    if (!alive) return;
    current = next || {};
    groups = buildRows(current);
    if (phase === 'ready') render();
  };
  return destroy;
}

// repo 열쇠와 패널 열쇠가 같은 모양인지 — 다르면 불러온 설정이 줄에 안 붙는다(개발 중 즉시 발견용)
if (settingKey('morning', ' 물 ') !== rowKey('morning', ' 물 ')) console.error('[루틴 세부 설정] settingKey 모양이 바뀌었습니다');
