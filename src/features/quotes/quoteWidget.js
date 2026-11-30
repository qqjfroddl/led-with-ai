// 오늘의 문장 위젯 — DOM (2026-11-29, 장준식)
// mountQuote(el, { userId, getToday, chipsHost }) → 떼는 함수. getToday()는 사용자 시간대 기준 'YYYY-MM-DD'.
// chipsHost를 주면 묶음 칩(인생관리·명언·책·성경·내 문장)을 그 자리(카드 제목 옆)에 그린다 — 2026-11-30 소장님 피드백
// 위계: 문장 본문(가장 크게) > 출처 > 묶음 칩·버튼 > 묶음 설명(가장 조용하게). 색은 테마 토큰만(quotes.css).
// 기기 저장(localStorage, 실패해도 동작): led-quote-set = 고른 묶음, led-quote-next = 그날 「다른 문장」 누른 횟수
import { confirmDialog } from '../../utils/confirm.js';
import {
  MINE, MAX_MINE_LENGTH, LONG_QUOTE, esc, visibleSets, resolveSet, quotesForSet,
  pickIndex, nextOffset, offsetToShow, readOffset, writeOffset, cleanMine,
} from './quotePick.js';
import { loadQuotes, addMine, removeMine } from './quotesRepo.js';

const SET_KEY = 'led-quote-set';
const NEXT_KEY = 'led-quote-next';

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장 못 해도 화면은 동작 */ } },
  getJson(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
};

const svg = (d, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
const ICON = {
  next: svg('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>', 15),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 15),
  trash: svg('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>', 15),
  quote: svg('<path d="M3 21c3 0 7-1 7-8V5H3v7h4c0 4-2 6-4 6"/><path d="M14 21c3 0 7-1 7-8V5h-7v7h4c0 4-2 6-4 6"/>', 22),
  alert: svg('<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>', 18),
};

export function mountQuote(el, { userId, getToday, chipsHost = null } = {}) {
  if (!el) throw new Error('mountQuote: 붙일 요소가 없습니다.');
  const today = () => {
    try { return String(getToday?.() || ''); } catch { return ''; }
  };
  const st = {
    status: 'loading', // loading | ready | error | notMigrated
    data: null,
    set: ls.get(SET_KEY),
    adding: false,
    addError: '',
    draft: '',
    manageOpen: false,
    deleting: null,
    lastDate: today(),
  };
  let dead = false;

  el.classList.add('lq-host');

  function offsetFor(date, setId) { return readOffset(ls.getJson(NEXT_KEY), date, setId); }
  function saveOffset(date, setId, n) { ls.set(NEXT_KEY, JSON.stringify(writeOffset(ls.getJson(NEXT_KEY), date, setId, n))); }

  function chipsHtml(sets, current) {
    return `<div class="lq-sets" role="group" aria-label="문장 묶음">${sets.map((s) => `
      <button type="button" class="lq-chip" data-lq-set="${esc(s.id)}" aria-pressed="${s.id === current}">${esc(s.label)}</button>`).join('')}
    </div>`;
  }

  function addFormHtml() {
    const err = st.addError ? `<p class="lq-error" id="lq-add-err" role="alert">${esc(st.addError)}</p>` : '';
    return `<form class="lq-add" data-lq-form novalidate>
        <input class="lq-input" name="body" maxlength="${MAX_MINE_LENGTH}" autocomplete="off" value="${esc(st.draft)}"
          placeholder="마음에 둔 문장을 적어 보세요" aria-label="내 문장 입력"${st.addError ? ' aria-invalid="true" aria-describedby="lq-add-err"' : ''}${st.adding ? ' disabled' : ''}>
        <button type="submit" class="lq-btn lq-primary" data-lq-act="add"${st.adding ? ' disabled aria-busy="true"' : ''}>${ICON.plus}<span>${st.adding ? '저장 중' : '추가'}</span></button>
      </form>${err}`;
  }

  function manageHtml(list) {
    if (!list.length) return '';
    return `<details class="lq-manage" data-lq-manage${st.manageOpen ? ' open' : ''}>
        <summary>내 문장 관리 <span>${list.length}개</span></summary>
        <ul class="lq-mine-list">${list.map((q) => `
          <li class="lq-mine-item"><span class="lq-mine-text">${esc(q.body)}</span>
            <button type="button" class="lq-icon" data-lq-del="${esc(q.id)}" aria-label="이 문장 지우기: ${esc(q.body.slice(0, 30))}" title="지우기"${st.deleting === q.id ? ' disabled aria-busy="true"' : ''}>${ICON.trash}</button></li>`).join('')}
        </ul>
      </details>`;
  }

  function readyHtml() {
    const sets = visibleSets(st.data.sets);
    const current = resolveSet(st.set, sets);
    const set = sets.find((s) => s.id === current);
    const list = quotesForSet(current, st.data);
    const date = today();
    const idx = pickIndex(date, list.length, offsetFor(date, current));
    const q = idx >= 0 ? list[idx] : null;
    const isMine = current === MINE;

    let body;
    if (!q) {
      body = isMine
        ? `<div class="lq-empty lq-empty-mine"><p class="lq-empty-title">내 문장을 적어 보세요</p>
             <p class="lq-empty-sub">좋아하는 문장을 넣어 두면 날마다 하나씩 보여 드립니다.</p></div>`
        : `<div class="lq-empty"><p class="lq-empty-sub">이 묶음에는 아직 문장이 없습니다.</p></div>`;
    } else {
      const long = [...q.body].length > LONG_QUOTE;
      body = `<figure class="lq-figure" data-lq-quote="${esc(q.id)}">
          ${q.topic ? `<p class="lq-topic">${esc(q.topic)}</p>` : ''}
          <blockquote class="lq-body${long ? ' is-long' : ''}"><p>${esc(q.body)}</p></blockquote>
          ${q.source ? `<figcaption class="lq-src">— ${esc(q.source)}</figcaption>` : ''}
        </figure>`;
    }
    const meta = [set?.note, list.length ? `${list.length}개` : ''].filter(Boolean).join(' · ');
    const nextBtn = list.length > 1
      ? `<button type="button" class="lq-btn" data-lq-act="next">${ICON.next}<span>다른 문장</span></button>` : '';
    return `${chipsHost ? '' : chipsHtml(sets, current)}
      <div class="lq-main" aria-live="polite">${body}</div>
      ${(meta || nextBtn) ? `<div class="lq-foot"><span class="lq-note">${esc(meta)}</span>${nextBtn}</div>` : ''}
      ${isMine ? addFormHtml() + manageHtml(list) : ''}`;
  }

  function render() {
    if (dead) return;
    const inHost = (n) => n && (el.contains(n) || chipsHost?.contains(n));
    const focusAct = inHost(document.activeElement)
      ? (document.activeElement.dataset.lqAct || (document.activeElement.dataset.lqSet ? `set:${document.activeElement.dataset.lqSet}` : null)
        || (document.activeElement.classList.contains('lq-input') ? 'input' : null))
      : null;
    let inner;
    if (st.status === 'loading') {
      inner = `<div class="lq-loading" aria-busy="true" aria-label="오늘의 문장 불러오는 중">
          <span class="lq-skel lq-skel-chips"></span><span class="lq-skel"></span><span class="lq-skel lq-skel-short"></span></div>`;
    } else if (st.status === 'notMigrated') {
      inner = `<div class="lq-empty lq-soon"><span class="lq-soon-icon">${ICON.quote}</span>
          <p class="lq-empty-title">오늘의 문장은 곧 열립니다</p>
          <p class="lq-empty-sub">인생관리·명언·성경 문장을 준비하고 있습니다.</p></div>`;
    } else if (st.status === 'error') {
      inner = `<div class="lq-empty lq-failed" role="alert"><span class="lq-failed-icon">${ICON.alert}</span>
          <p class="lq-empty-title">문장을 불러오지 못했습니다</p>
          <p class="lq-empty-sub">인터넷 연결을 확인한 뒤 다시 시도해 주세요.</p>
          <button type="button" class="lq-btn" data-lq-act="retry">다시 시도</button></div>`;
    } else {
      inner = readyHtml();
    }
    el.innerHTML = `<div class="lq" data-lq-state="${st.status}">${inner}</div>`;
    if (chipsHost) {
      const sets = st.status === 'ready' ? visibleSets(st.data.sets) : [];
      chipsHost.innerHTML = sets.length ? chipsHtml(sets, resolveSet(st.set, sets)) : '';
    }
    const det = el.querySelector('[data-lq-manage]');
    det?.addEventListener('toggle', () => { st.manageOpen = det.open; });
    if (focusAct) {
      const sel = focusAct === 'input' ? '.lq-input'
        : focusAct.startsWith('set:') ? `[data-lq-set="${CSS.escape(focusAct.slice(4))}"]` : `[data-lq-act="${focusAct}"]`;
      (el.querySelector(sel) || chipsHost?.querySelector(sel))?.focus();
    }
  }

  async function load(force = false) {
    st.status = 'loading';
    render();
    try {
      const data = await loadQuotes(userId, { force });
      if (dead) return;
      st.data = data;
      st.status = data.notMigrated ? 'notMigrated' : 'ready';
    } catch (e) {
      if (dead) return;
      console.warn('[오늘의 문장]', e);
      st.status = 'error';
    }
    render();
  }

  async function onAdd() {
    const input = el.querySelector('.lq-input');
    st.draft = input?.value || '';
    const c = cleanMine(st.draft);
    if (!c.ok) { st.addError = c.error; render(); el.querySelector('.lq-input')?.focus(); return; }
    st.adding = true; st.addError = ''; render();
    try {
      const row = await addMine(userId, c.value);
      st.data = await loadQuotes(userId); // 캐시에서 바로 온다(재요청 없음)
      if (dead) return;
      st.draft = '';
      const list = quotesForSet(MINE, st.data);
      const i = list.findIndex((q) => q.id === String(row.id));
      const date = today();
      if (i >= 0) saveOffset(date, MINE, offsetToShow(date, i, list.length)); // 방금 적은 문장을 보여 준다
    } catch (e) {
      console.warn('[오늘의 문장]', e);
      st.addError = '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
    }
    st.adding = false;
    render();
    el.querySelector('.lq-input')?.focus();
  }

  async function onDelete(id) {
    const q = st.data.mine.find((x) => String(x.id) === String(id));
    if (!q) return;
    const ok = await confirmDialog({
      title: '이 문장을 지울까요?',
      message: `「${q.body.length > 80 ? `${q.body.slice(0, 80)}…` : q.body}」\n\n지운 문장은 되돌릴 수 없습니다.`,
      confirmText: '지우기',
      danger: true,
    });
    if (!ok || dead) return;
    st.addError = '';
    st.deleting = String(id); render();
    try {
      await removeMine(userId, id);
      st.data = await loadQuotes(userId);
    } catch (e) {
      console.warn('[오늘의 문장]', e);
      st.addError = '지우지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
    }
    st.deleting = null;
    render();
  }

  function onClick(e) {
    const chip = e.target.closest('[data-lq-set]');
    if (chip) {
      st.set = chip.dataset.lqSet;
      st.addError = '';
      ls.set(SET_KEY, st.set);
      render();
      return;
    }
    const del = e.target.closest('[data-lq-del]');
    if (del) { onDelete(del.dataset.lqDel); return; }
    const act = e.target.closest('[data-lq-act]')?.dataset.lqAct;
    if (act === 'retry') load(true);
    if (act === 'next' && st.status === 'ready') {
      const sets = visibleSets(st.data.sets);
      const current = resolveSet(st.set, sets);
      const len = quotesForSet(current, st.data).length;
      const date = today();
      saveOffset(date, current, nextOffset(offsetFor(date, current), len));
      render();
    }
  }
  function onSubmit(e) {
    if (!e.target.closest('[data-lq-form]')) return;
    e.preventDefault();
    if (!st.adding) onAdd();
  }
  function onInput(e) {
    if (!e.target.classList?.contains('lq-input')) return;
    st.draft = e.target.value;
    if (st.addError) { st.addError = ''; e.target.removeAttribute('aria-invalid'); el.querySelector('.lq-error')?.remove(); }
  }
  // 자정을 넘겨 화면으로 돌아오면 그날 문장으로 바꾼다
  function onVisible() {
    if (document.visibilityState !== 'visible') return;
    const d = today();
    if (d !== st.lastDate) { st.lastDate = d; render(); }
  }

  el.addEventListener('click', onClick);
  chipsHost?.addEventListener('click', onClick);
  el.addEventListener('submit', onSubmit);
  el.addEventListener('input', onInput);
  document.addEventListener('visibilitychange', onVisible);
  load();

  return function unmount() {
    dead = true;
    el.removeEventListener('click', onClick);
    chipsHost?.removeEventListener('click', onClick);
    if (chipsHost) chipsHost.innerHTML = '';
    el.removeEventListener('submit', onSubmit);
    el.removeEventListener('input', onInput);
    document.removeEventListener('visibilitychange', onVisible);
    el.classList.remove('lq-host');
    el.innerHTML = '';
  };
}
