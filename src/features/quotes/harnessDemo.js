// 오늘의 문장 시연 화면 (2026-11-29, 장준식) — 하네스 ?page=quote 전용. 앱 번들에는 들어가지 않는다.
// 가짜 DB(window.__db)에 supabase/seed_quotes.json에서 묶음마다 몇 문장씩 넣는다. window.__seed로 미리 넣은 표는 건드리지 않는다.
// 시연 도구(세션 저장 → 새로고침해도 유지): 날짜 하루 넘기기 · 마이그레이션 전 · 성경 끄기 · 첫 불러오기 실패 · 느린 불러오기 · 다시 그리기(캐시 확인)
import seed from '../../../supabase/seed_quotes.json';
import { supabase } from '../../config/supabase.js';
import { mountQuote } from './index.js';

const TOOL_KEY = 'lq-demo';
const ss = {
  get() { try { return JSON.parse(sessionStorage.getItem(TOOL_KEY) || '{}'); } catch { return {}; } },
  set(v) { try { sessionStorage.setItem(TOOL_KEY, JSON.stringify(v)); } catch { /* 무시 */ } },
};
const PER_SET = { book: 8, saying: 8, bible: 6 };

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function fillDb(tools) {
  const db = window.__db;
  if (!db) return;
  if (!db.quote_sets) {
    db.quote_sets = [
      { id: 'book', label: '인생관리', note: '박재현 · 인생관리시스템', sort: 1, enabled: true },
      { id: 'saying', label: '명언', note: null, sort: 2, enabled: true },
      { id: 'bible', label: '성경', note: '네비게이토 주제별 성경 60구절 · 개역개정', sort: 3, enabled: !tools.bibleOff },
    ];
  }
  if (!db.quotes) {
    db.quotes = [];
    for (const [setId, n] of Object.entries(PER_SET)) {
      seed[setId].slice(0, n).forEach(([body, source, topic], i) => db.quotes.push({
        id: `${setId}-${i + 1}`, set_id: setId, sort: i + 1, body,
        source: setId === 'book' ? `박재현 · ${source}` : source, topic: topic || null, enabled: true,
      }));
    }
  }
  db.user_quotes ||= [];
  if (tools.missing) db.__missing = ['quote_sets', 'quotes', 'user_quotes'];
}

// 실패·지연 흉내: 가짜 supabase.from을 감싼다(하네스에서만)
function wrapClient(tools) {
  const orig = supabase.from;
  let failLeft = tools.failOnce ? 1 : 0;
  supabase.from = (table) => {
    const q = orig(table);
    if (!/^(quote_sets|quotes|user_quotes)$/.test(table)) return q;
    const then = q.then;
    q.then = (res, rej) => {
      const fail = failLeft > 0 && table === 'quotes' && (failLeft -= 1, true);
      const wait = tools.slow ? 1500 : 0;
      return new Promise((r) => setTimeout(r, wait))
        .then(() => (fail ? { data: null, error: { code: '', message: 'Failed to fetch (시연: 네트워크 실패)' } } : then.call(q, (x) => x)))
        .then(res, rej);
    };
    return q;
  };
}

export async function renderDemo() {
  const tools = ss.get();
  tools.date ||= '2026-11-29';
  fillDb(tools);
  wrapClient(tools);

  const toggle = (k, label) => `<button type="button" data-tool="${k}" aria-pressed="${!!tools[k]}">${label}</button>`;
  const html = `
  <style>
    .demo { display: grid; gap: 16px; grid-template-columns: minmax(0, 420px) minmax(0, 1fr); align-items: start; word-break: keep-all; }
    @media (max-width: 768px) { .demo { grid-template-columns: minmax(0, 1fr); } }
    .demo-card { background: var(--t-surface); border: 1px solid var(--t-line); border-radius: var(--t-radius-lg); padding: 1.1rem; box-shadow: var(--t-shadow); color: var(--t-text); min-width: 0; }
    .demo-card h2 { margin: 0 0 .75rem; font-size: 1rem; }
    .demo-tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 10px; border: 1px dashed var(--t-warn-line); border-radius: 10px; background: var(--t-warn-soft); font-size: .78rem; color: var(--t-warn); }
    .demo-tools b { width: 100%; }
    .demo-tools button { min-height: 32px; padding: 0 10px; border: 1px solid var(--t-warn-line); border-radius: 999px; background: var(--t-surface); color: var(--t-text); font: inherit; cursor: pointer; }
    .demo-tools button[aria-pressed="true"] { background: var(--t-warn); color: var(--t-surface); border-color: var(--t-warn); }
    .demo-log { margin-top: 10px; font-size: .72rem; color: var(--t-muted); }
  </style>
  <div class="demo">
    <section class="demo-card" aria-labelledby="demo-h-quote">
      <h2 id="demo-h-quote">오늘의 문장</h2>
      <div id="demo-quote"></div>
    </section>
    <section aria-label="시연 도구">
      <div class="demo-tools" role="group" aria-label="시연 도구">
        <b>시연 도구 · 오늘 <span id="demo-date">${tools.date}</span></b>
        <button type="button" data-day="-1">하루 전</button>
        <button type="button" data-day="1">하루 뒤</button>
        ${toggle('missing', '마이그레이션 전')}
        ${toggle('bibleOff', '성경 끄기')}
        ${toggle('failOnce', '첫 불러오기 실패')}
        ${toggle('slow', '느린 불러오기')}
        <button type="button" data-remount>다시 그리기(캐시)</button>
        <button type="button" data-reset>모두 지우기</button>
      </div>
      <p class="demo-log">DB 읽기 횟수: <b id="demo-reads">0</b></p>
    </section>
  </div>`;

  async function onMount() {
    const host = document.getElementById('demo-quote');
    const opts = { userId: 'u1', getToday: () => ss.get().date || tools.date };
    let unmount = mountQuote(host, opts);
    const reads = () => (window.__db?.log || []).filter((l) => /quote/.test(l.table) && l.op === 'select').length;
    const showReads = () => { document.getElementById('demo-reads').textContent = reads(); };
    setInterval(showReads, 300);

    document.querySelector('.demo-tools').addEventListener('click', (e) => {
      const day = e.target.closest('[data-day]');
      if (day) {
        const t = ss.get(); t.date = addDays(t.date || tools.date, Number(day.dataset.day)); ss.set(t);
        document.getElementById('demo-date').textContent = t.date;
        unmount(); unmount = mountQuote(host, opts); // 오늘 화면을 다시 그린 것과 같다(캐시 사용)
      }
      const tool = e.target.closest('[data-tool]');
      if (tool) { const t = ss.get(); t[tool.dataset.tool] = !t[tool.dataset.tool]; ss.set(t); location.reload(); }
      if (e.target.closest('[data-remount]')) { unmount(); unmount = mountQuote(host, opts); }
      if (e.target.closest('[data-reset]')) {
        try { sessionStorage.removeItem(TOOL_KEY); localStorage.removeItem('led-quote-set'); localStorage.removeItem('led-quote-next'); } catch { /* 무시 */ }
        location.reload();
      }
    });
    window.__lq = { reads, remount: () => { unmount(); unmount = mountQuote(host, opts); } };
  }

  return { html, onMount };
}
