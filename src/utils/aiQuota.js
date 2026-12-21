// 하루 AI 사용 횟수 안내 (2026-12-21, 장준식) — 모든 AI 기능을 합쳐 한 사람 하루 10번(서버: supabase/functions/*/index.ts @daily-cap).
// AI를 한 번 쓰면 작은 알림으로 「AI · 오늘 n번 남았어요」를 잠깐 보여 준다(소장님: "너무 크지 않고 인지할 정도로만").
// 성찰처럼 성공하자마자 화면을 새로 읽는 곳이 있어, 알림을 잠깐 저장해 두었다가 새로 읽은 뒤에도 한 번 보여 준다.
import { toast } from './toast.js';

const NOTE_KEY = 'led-ai-daily-note';
const NOTE_TTL = 8000; // 새로 읽기까지 걸리는 시간 넉넉히. 그보다 오래된 건 버린다

/** 응답의 ai_daily → 알림 문구. 관리자(remaining=null)는 「오늘 n번째」, 옛 응답은 빈 문자열 */
export function aiDailyMessage(info) {
  if (!info) return '';
  if (info.remaining == null) {
    if (!info.used) return '';
    return info.mode === 'open' ? `AI · 오늘 ${info.used}번째 (지금은 제한 없음)` : `AI · 오늘 ${info.used}번째 (관리자 제한 없음)`;
  }
  return info.remaining > 0 ? `AI · 오늘 ${info.remaining}번 남았어요` : 'AI · 오늘 다 썼어요. 내일 다시 쓸 수 있어요';
}

const mini = (msg, type = 'info') => toast(msg, type, { duration: 2600, mini: true });

/** AI 성공 응답을 받으면 부른다 */
export function noteAiDaily(body) {
  const msg = aiDailyMessage(body?.ai_daily);
  if (!msg) return;
  mini(msg);
  try { sessionStorage.setItem(NOTE_KEY, JSON.stringify({ msg, t: Date.now() })); } catch { /* 저장 막힘 — 그 자리 알림만 */ }
}

/** 화면을 새로 읽은 직후 — 방금 쓴 AI 알림이 사라졌으면 다시 보여 준다 */
export function flushAiDailyNote(now = Date.now()) {
  let v = null;
  try { v = JSON.parse(sessionStorage.getItem(NOTE_KEY) || 'null'); sessionStorage.removeItem(NOTE_KEY); } catch { return; }
  if (v?.msg && now - v.t < NOTE_TTL) mini(v.msg);
}

/** 하루 횟수를 다 쓴 응답이면 작은 알림을 띄우고 표시된 오류를 던진다(호출부의 오류 알림은 aiFailToast로 건너뛴다) */
export function checkAiDailyLimit(response, body) {
  if (response?.status !== 429 || body?.error !== 'daily_limit') return;
  const msg = body.message || '오늘 AI는 10번까지 쓸 수 있어요. 내일 다시 써 보세요.';
  mini(`AI · 오늘은 다 썼어요 (하루 ${body.limit || 10}번)`, 'warn'); // 알림은 짧게, 긴 문구는 오류 메시지로
  const e = new Error(msg);
  e.aiDailyLimit = true;
  throw e;
}

/** AI 실패 알림 — 하루 횟수 초과는 이미 알렸으니 건너뛴다 */
export function aiFailToast(prefix, error) {
  if (error?.aiDailyLimit) return;
  toast(prefix + (error?.message || ''), 'error');
}
