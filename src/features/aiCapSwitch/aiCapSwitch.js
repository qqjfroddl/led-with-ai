// 관리자 › AI 하루 10번 제한 스위치 (2026-12-21, 장준식)
// 소장님: "켜면 지금처럼 10개 제한, 끄면 무제한 — 교육 중에 사람들이 온전히 쓸 수 있게".
// 값은 app_settings(key='ai_daily_cap', value={on:boolean}) 한 줄. 서버(AI 함수 @daily-cap)가 매 호출 때 읽는다.
// 읽기 실패·행 없음은 「켜짐」으로 본다 — 서버도 같은 규칙(안전 쪽).
import { supabase } from '../../config/supabase.js';
import { toast } from '../../utils/toast.js';

export const CAP_KEY = 'ai_daily_cap';
let state = { on: true, updated_at: null, loaded: false, saving: false };

/** 서버 값 → 켜짐 여부 (서버와 같은 규칙: on === false 일 때만 꺼짐) */
export function capIsOn(value) { return value?.on !== false; }

function fmt(ts) {
  if (!ts) return '';
  try { return new Date(ts).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

function paint(host) {
  const { on, updated_at, loaded, saving } = state;
  host.innerHTML = `
    <section class="ai-cap" data-on="${on}" aria-labelledby="ai-cap-title">
      <div class="ai-cap-text">
        <h2 id="ai-cap-title" class="ai-cap-title">AI 하루 10번 제한</h2>
        <p class="ai-cap-desc">${on
          ? '<b>켜짐</b> — 모든 AI 기능을 합쳐 한 사람 하루 10번까지 씁니다.'
          : '<b>꺼짐</b> — 모든 사용자가 횟수 제한 없이 씁니다. 교육이 끝나면 다시 켜 주세요.'}</p>
        ${updated_at ? `<p class="ai-cap-meta">마지막 변경 ${fmt(updated_at)}</p>` : ''}
      </div>
      <button type="button" class="ai-cap-switch" role="switch" aria-checked="${on}" aria-labelledby="ai-cap-title"
        ${!loaded || saving ? 'disabled' : ''} data-ai-cap-toggle>
        <span class="ai-cap-knob" aria-hidden="true"></span>
        <span class="ai-cap-state">${!loaded ? '확인 중' : on ? '켜짐' : '꺼짐'}</span>
      </button>
    </section>`;
  host.querySelector('[data-ai-cap-toggle]')?.addEventListener('click', () => toggle(host));
}

async function load(host) {
  const { data, error } = await supabase.from('app_settings').select('value, updated_at').eq('key', CAP_KEY).maybeSingle();
  if (error) console.warn('[aiCapSwitch] 읽기 실패', error.message);
  state = { ...state, on: capIsOn(data?.value), updated_at: data?.updated_at || null, loaded: !error };
  if (error) host.dataset.error = error.message;
  paint(host);
}

async function toggle(host) {
  if (state.saving) return;
  const next = !state.on;
  state = { ...state, saving: true };
  paint(host);
  const { data: u } = await supabase.auth.getUser();
  const { data, error } = await supabase.from('app_settings')
    .upsert({ key: CAP_KEY, value: { on: next }, updated_by: u?.user?.id || null }, { onConflict: 'key' })
    .select('value, updated_at').single();
  if (error) {
    state = { ...state, saving: false };
    paint(host);
    toast(`바꾸지 못했습니다: ${error.message}`, 'error');
    return;
  }
  state = { ...state, saving: false, on: capIsOn(data?.value), updated_at: data?.updated_at };
  paint(host);
  toast(state.on ? 'AI 하루 10번 제한을 켰습니다.' : 'AI 횟수 제한을 껐습니다. 교육이 끝나면 다시 켜 주세요.', 'success');
}

/** 관리자 화면을 그릴 때마다 부른다(전체를 다시 그리므로) — 값은 처음 한 번만 읽고 이후엔 기억한 값으로 */
export function mountAiCapSwitch(host = document.getElementById('ai-cap-switch')) {
  if (!host) return;
  paint(host);
  if (!state.loaded && !host.dataset.loading) { host.dataset.loading = '1'; load(host); }
}
