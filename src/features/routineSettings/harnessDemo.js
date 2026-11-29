// 루틴 세부 설정 시연 화면 (2026-11-29, 장준식) — 하네스 ?page=rset 전용. 앱 번들에는 들어가지 않는다.
//   ?page=rset              가짜 루틴(평일+주말)으로 패널
//   ?page=rset&case=empty   루틴 0개
//   ?page=rset&case=missing 테이블 없음(마이그레이션 전)
// 가짜 DB(window.__db)는 메모리라 새로고침하면 사라진다 → 떠날 때 sessionStorage에 담았다가 다시 채운다(「새로고침 뒤 유지」 확인용).
import { mountRoutineSettings } from './index.js';

const KEY = 'rset-demo-db';
const ROUTINES = {
  morning: ['물 한 잔', '스트레칭 <b>10분</b>', '물 한 잔'],
  daytime: ['점심 뒤 산책'],
  night: ['성찰노트', '자기 전 휴대폰 멀리 두고 종이책 30분 읽기 — 긴 이름 줄바꿈 확인용'],
  weekend: { morning: ['물 한 잔', '주말 대청소'], night: ['성찰노트'] },
};

export async function renderDemo() {
  const qs = new URLSearchParams(location.search);
  const kase = qs.get('case');
  const html = `
  <style>
    .rset-demo { max-width: 720px; margin: 0 auto; word-break: keep-all; }
    .rset-card { background: var(--t-surface); border: 1px solid var(--t-line); border-radius: var(--t-radius-lg); padding: 1.1rem; box-shadow: var(--t-shadow); color: var(--t-text); }
    .rset-tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 12px; padding: 10px; border: 1px dashed var(--t-warn-line); border-radius: 10px; background: var(--t-warn-soft); font-size: .78rem; color: var(--t-warn); }
    .rset-tools button { min-height: 32px; padding: 0 10px; border: 1px solid var(--t-warn-line); border-radius: 999px; background: var(--t-surface); color: var(--t-text); font: inherit; cursor: pointer; }
  </style>
  <div class="rset-demo">
    <div class="rset-card"><div id="rset-host"></div></div>
    <div class="rset-tools" role="group" aria-label="시연 도구">
      <b>시연 도구</b>
      <button type="button" data-t="fail">저장 실패 흉내: <span id="rset-fail">끔</span></button>
      <button type="button" data-t="add">루틴 하나 더(refresh)</button>
      <button type="button" data-t="reset">가짜 DB 비우기</button>
    </div>
  </div>`;

  async function onMount() {
    const db = window.__db;
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (saved && !(window.__seed?.routine_settings)) db.routine_settings = saved;
    } catch { /* 무시 */ }
    if (kase === 'missing') db.__missing = [...(db.__missing || []), 'routine_settings'];
    window.addEventListener('beforeunload', () => {
      try { sessionStorage.setItem(KEY, JSON.stringify(db.routine_settings || [])); } catch { /* 무시 */ }
    });

    let routines = kase === 'empty' ? { morning: [], daytime: [], night: [] } : structuredClone(ROUTINES);
    const host = document.getElementById('rset-host');
    const detach = mountRoutineSettings(host, { userId: 'u1', routines });
    window.__rset = { detach, db };

    document.querySelector('.rset-tools').addEventListener('click', (e) => {
      const t = e.target.closest('[data-t]')?.dataset.t;
      if (t === 'fail') {
        const on = (db.__missing || []).includes('routine_settings');
        db.__missing = on ? db.__missing.filter((x) => x !== 'routine_settings') : [...(db.__missing || []), 'routine_settings'];
        document.getElementById('rset-fail').textContent = on ? '끔' : '켬';
      }
      if (t === 'add') {
        routines = { ...routines, daytime: [...(routines.daytime || []), `새 루틴 ${(routines.daytime || []).length + 1}`] };
        detach.refresh(routines);
      }
      if (t === 'reset') {
        db.routine_settings = [];
        try { sessionStorage.removeItem(KEY); } catch { /* 무시 */ }
        location.reload();
      }
    });
  }
  return { html, onMount };
}
