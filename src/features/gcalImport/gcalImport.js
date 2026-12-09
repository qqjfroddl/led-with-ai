// 「구글 캘린더 가져오기」 (인생관리 2.0, 2026-11-30 소장님 확정 — 비공개 iCal 주소 방식)
// 오늘 할일 옆 버튼 → 그날 구글 일정 목록 → 골라서 「오늘 할일로」(시각 붙음, 같은 일정 두 번 안 들어감)
// 처음이면 비공개 주소 붙여넣기 화면. 주소는 저장만 하고 화면으로 다시 읽지 않는다(DB 칸 권한으로 막혀 있음)
import { filterAreaSelect } from '../../shell/todoAreasStore.js';
import './gcalImport.css';
import { supabase } from '../../config/supabase.js';
import { isNotMigrated } from '../../services/lifeBlocksRepo.js';
import { toast } from '../../utils/toast.js';
import { topDisplayOrders } from '../../utils/todoOrder.js';

export const FEED_URL_RE = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^\s]+\.ics$/;
const CATS = [['work', 'Work'], ['job', 'Job'], ['self_dev', 'Growth'], ['personal', 'Personal']];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmdd = (iso) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;
const CAT_KEY = 'led-gcal-cat';

let root = null;

function close() { root?.remove(); root = null; document.removeEventListener('keydown', onKey); }
function onKey(e) { if (e.key === 'Escape') close(); }

function shell(inner) {
  if (!root) {
    root = document.createElement('div');
    root.className = 'gi-wrap';
    root.innerHTML = '<div class="gi-dim" data-gi="close"></div><section class="gi" role="dialog" aria-modal="true" aria-labelledby="gi-title"></section>';
    document.body.appendChild(root);
    document.addEventListener('keydown', onKey);
  }
  root.querySelector('.gi').innerHTML = inner;
  window.lucide?.createIcons?.();
  return root.querySelector('.gi');
}

const head = (title) => `<div class="gi-head"><h2 id="gi-title">${title}</h2><button type="button" class="gi-x" data-gi="close" aria-label="닫기">✕</button></div>`;

/** 처음 연결·주소 관리 화면 */
function setupHtml(feeds = []) {
  return `${head('구글 캘린더 연결')}
    ${feeds.length ? `<ul class="gi-feeds">${feeds.map((f) => `<li><b>${esc(f.label)}</b>${f.last_error ? `<small class="gi-err">${esc(f.last_error)}</small>` : '<small>연결됨</small>'}<button type="button" class="gi-link" data-gi="del" data-id="${f.id}">빼기</button></li>`).join('')}</ul>` : ''}
    <ol class="gi-steps">
      <li>PC에서 <a href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noopener">구글 캘린더 설정</a>을 엽니다.</li>
      <li>왼쪽 「내 캘린더의 설정」에서 가져올 캘린더(예: 내 이름, 강의 캘린더)를 누릅니다.</li>
      <li>「캘린더 통합」 아래 <b>「iCal 형식의 비공개 주소」</b>를 복사합니다.</li>
      <li>아래 칸에 붙여넣고 「연결」을 누릅니다. 캘린더가 여러 개면 하나씩 넣습니다.</li>
    </ol>
    <form class="gi-form" data-gi-form>
      <input name="label" maxlength="40" placeholder="이름 (예: 내 캘린더, 강의)" aria-label="캘린더 이름">
      <input name="url" required placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" aria-label="iCal 비공개 주소" autocomplete="off" spellcheck="false">
      <p class="gi-note">이 주소는 「아는 사람은 내 캘린더를 볼 수 있는」 비밀 주소입니다. 앱은 저장만 하고 화면에 다시 보여 주지 않습니다. 다른 곳에 붙여넣지 마세요.</p>
      <p class="gi-err" data-gi-msg hidden></p>
      <div class="gi-acts">${feeds.length ? '<button type="button" class="gi-btn gi-ghost" data-gi="back">일정 보기</button>' : ''}<button type="submit" class="gi-btn gi-primary">연결</button></div>
    </form>`;
}

function listHtml({ date, events, feeds, done }) {
  const cat = (() => { try { return localStorage.getItem(CAT_KEY) || 'work'; } catch { return 'work'; } })();
  const bad = feeds.filter((f) => !f.ok);
  return `${head(`${mmdd(date)} 구글 일정`)}
    ${bad.map((f) => `<p class="gi-err">「${esc(f.label)}」: ${esc(f.error)}</p>`).join('')}
    ${events.length ? `<ul class="gi-list">${events.map((e) => {
      const got = done.has(e.key);
      return `<li><label class="${got ? 'is-got' : ''}"><input type="checkbox" value="${esc(e.key)}" ${got ? 'disabled checked' : ''}>
        <span class="gi-tm">${e.allDay ? '종일' : esc(e.start)}</span>
        <span class="gi-t">${esc(e.title)}${e.location ? `<small>${esc(e.location)}</small>` : ''}</span>
        <span class="gi-src">${got ? '가져옴' : esc(e.feed)}</span></label></li>`;
    }).join('')}</ul>` : `<p class="gi-empty">${mmdd(date)}에는 구글 일정이 없습니다.</p>`}
    <div class="gi-row"><label class="gi-cat">넣을 영역 <select data-gi-cat>${CATS.map(([v, l]) => `<option value="${v}"${v === cat ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <button type="button" class="gi-link" data-gi="manage">캘린더 연결 관리</button></div>
    <div class="gi-acts"><button type="button" class="gi-btn gi-ghost" data-gi="close">닫기</button><button type="button" class="gi-btn gi-primary" data-gi="import" disabled>고른 일정을 할일로</button></div>`;
}

export async function loadFeeds() {
  const { data, error } = await supabase.from('calendar_feeds').select('id, label, last_error').order('created_at');
  if (error) { if (isNotMigrated(error)) return null; throw error; }
  return data || [];
}

/** 기간 일정(주간계획 주간·월간 보기) → { feeds, days: {날짜: 일정[]} } */
export async function fetchRange(from, to) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(`/api/gcal-events?from=${from}&to=${to}`, { headers: { Authorization: `Bearer ${data?.session?.access_token || ''}` } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.ok) throw new Error(body.error || `http_${r.status}`);
  return body;
}

/** 연결한 캘린더가 바뀌면 주간계획 화면이 다시 읽는다 */
const feedsChanged = () => window.dispatchEvent(new CustomEvent('led:gcal-feeds'));

async function fetchEvents(date) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(`/api/gcal-events?date=${encodeURIComponent(date)}`, { headers: { Authorization: `Bearer ${data?.session?.access_token || ''}` } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.ok) throw new Error(body.error || `http_${r.status}`);
  return body;
}

/**
 * @param {{ userId:string, date:string, onImported?:()=>any }} o
 */
export async function openGcalImport({ userId, date, onImported }) {
  shell(`${head('구글 캘린더 가져오기')}<p class="gi-empty">불러오는 중…</p>`);
  let feeds;
  try { feeds = await loadFeeds(); } catch (e) { console.error(e); shell(`${head('구글 캘린더 가져오기')}<p class="gi-err">불러오지 못했습니다.</p>`); return; }
  if (feeds === null) { shell(`${head('구글 캘린더 가져오기')}<p class="gi-empty">구글 캘린더 가져오기는 곧 열립니다.</p>`); return; }

  const showSetup = () => { const el = shell(setupHtml(feeds)); bindSetup(el); el.querySelector('input[name=url]')?.focus(); };
  const showList = async () => {
    shell(`${head(`${mmdd(date)} 구글 일정`)}<p class="gi-empty">구글 캘린더를 읽는 중…</p>`);
    let body;
    try { body = await fetchEvents(date); } catch (e) { console.error('[gcal]', e); shell(`${head('구글 캘린더 가져오기')}<p class="gi-err">지금 구글 캘린더를 읽지 못했습니다. 잠시 뒤 다시 눌러 주세요.</p>`); return; }
    const keys = body.events.map((e) => e.key);
    let done = new Set();
    if (keys.length) {
      const { data } = await supabase.from('todos').select('calendar_event_key').eq('user_id', userId).eq('date', date).is('deleted_at', null).in('calendar_event_key', keys);
      done = new Set((data || []).map((t) => t.calendar_event_key));
    }
    const el = shell(listHtml({ date, events: body.events, feeds: body.feeds, done }));
    filterAreaSelect(el.querySelector('[data-gi-cat]')); // 꺼 둔 할일 영역 빼기
    const btn = el.querySelector('[data-gi="import"]');
    const sync = () => { const n = el.querySelectorAll('.gi-list input:checked:not(:disabled)').length; btn.disabled = !n; btn.textContent = n ? `고른 ${n}개를 할일로` : '고른 일정을 할일로'; };
    el.addEventListener('change', (e) => { if (e.target.matches('[data-gi-cat]')) { try { localStorage.setItem(CAT_KEY, e.target.value); } catch { /* 무시 */ } } sync(); });
    el.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-gi]')?.dataset.gi;
      if (act === 'manage') showSetup();
      if (act !== 'import') return;
      const picked = [...el.querySelectorAll('.gi-list input:checked:not(:disabled)')].map((i) => body.events.find((x) => x.key === i.value)).filter(Boolean);
      const category = el.querySelector('[data-gi-cat]').value;
      btn.disabled = true;
      let added = 0;
      // 가져온 일정은 같은 날짜·영역의 맨 위에, 캘린더 순서 그대로 쌓는다 (2026-12-10 소장님 지시 — 새 할일 추가와 같은 규칙)
      const { data: siblings, error: orderError } = await supabase.from('todos').select('display_order')
        .eq('user_id', userId).eq('date', date).eq('category', category).is('deleted_at', null)
        .not('display_order', 'is', null).order('display_order', { ascending: true }).limit(1);
      if (orderError) console.error('[gcal] 순서값 읽기 실패 — 맨 아래로 들어갑니다', orderError);
      const orders = orderError ? [] : topDisplayOrders((siblings || []).map((r) => r.display_order), picked.length);
      for (const [i, ev] of picked.entries()) {
        const row = { user_id: userId, date, category, title: ev.title, is_done: false, calendar_event_key: ev.key, ...(ev.allDay ? {} : { due_time: ev.start }), ...(orders.length ? { display_order: orders[i] } : {}) };
        const { error } = await supabase.from('todos').insert(row);
        if (!error) added++;
        else if (error.code !== '23505') { console.error('[gcal] 넣기 실패', error); toast('일부 일정을 넣지 못했습니다.'); }
      }
      close();
      if (added) toast(`구글 일정 ${added}개를 할일로 넣었습니다`, 'success');
      await onImported?.();
    });
  };

  function bindSetup(el) {
    el.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-gi]')?.dataset.gi;
      if (act === 'back') showList();
      if (act === 'del') {
        const { error } = await supabase.from('calendar_feeds').delete().eq('id', e.target.closest('[data-gi]').dataset.id);
        if (error) { toast('빼지 못했습니다.'); return; }
        feeds = await loadFeeds(); feedsChanged(); showSetup();
      }
    });
    el.querySelector('[data-gi-form]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      const url = f.url.value.trim();
      const msg = el.querySelector('[data-gi-msg]');
      if (!FEED_URL_RE.test(url)) { msg.hidden = false; msg.textContent = '「iCal 형식의 비공개 주소」(https://calendar.google.com/calendar/ical/…/basic.ics)를 붙여넣어 주세요. 공개 주소·웹 주소는 안 됩니다.'; return; }
      const { error } = await supabase.from('calendar_feeds').insert({ user_id: userId, label: f.label.value.trim() || '구글 캘린더', url });
      if (error) { console.error(error); msg.hidden = false; msg.textContent = '저장하지 못했습니다. 주소를 확인해 주세요.'; return; }
      toast('구글 캘린더를 연결했습니다', 'success');
      feeds = await loadFeeds();
      feedsChanged();
      showList();
    });
  }

  root.addEventListener('click', (e) => { if (e.target.closest('[data-gi="close"]')) close(); });
  if (!feeds.length) showSetup(); else showList();
}
