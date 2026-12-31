// Supabase Edge Function: 9블록 AI 추천 (인생관리 2.0, 2026-11-30)
// kind: meaning(의미 한 줄 — 모습·이유·사람형) | goal(올해 목표) | plan(이번 달 실천계획 행동). 후보 3개만 돌려주고 저장은 사람이 한다.
// 문장 기준: 세중 회신 2026-11-30(책 Ch04 영역 질문 · 브랜드 금지어). 하루 상한은 모든 AI 합쳐 10번(scope='ai_daily', 2026-12-21). block_suggest는 통계용.
// 배포: Supabase 대시보드 › Edge Functions(또는 `supabase functions deploy ai-block-suggest`). 비밀: GEMINI_API_KEY(기존)
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
// 2026-12-22 모델 교체(소장님 「모델 교체 하자」): 구글이 2.5-flash·2.5-flash-lite를 새 사용자에게 닫음 → 3.5 계열로.
// 기본 3.5-flash-lite(생각 없이 5~9초, 시험 18회 실패 0), 막히면 3.5-flash. 바꾸려면 비밀값 GEMINI_MODEL·GEMINI_FALLBACK_MODEL만 넣으면 된다(재배포 불필요).
const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODEL = Deno.env.get('GEMINI_FALLBACK_MODEL') || 'gemini-3.5-flash';
const PROMPT_VERSION = 'block_suggest_v6'; // v5: 써 둔 초안이 있으면 평가 + 다듬은 안(2026-12-01 소장님 요청). v6: 의미도 평가, 한 화면 세 칸(cells)을 한 번으로 셈(2026-12-31 소장님)

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info, apikey',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...corsHeaders } });

// ━━━━━━━━━━━━━━ 순수 규칙(테스트 대상 — tests/block-suggest.test.js가 이 구간을 그대로 읽는다) ━━━━━━━━━━━━━━
// @rules-start
const DOMAINS = {
  self_dev: { label: '자기계발', q: '나는 어떤 사람으로 성장하고 싶은가?' },
  relationship: { label: '가족·관계', q: '후회하지 않으려면, 나는 누구와 어떤 추억을 쌓아야 하는가?' },
  work_finance: { label: '업무·재정', q: '일과 돈에서 궁극적으로 원하는 모습은 무엇인가?' },
};
// 프롬프트에 넣는 결 예시(세중 회신). 모델이 그대로 베끼면 걸러 낸다
const EXAMPLE_SETS = [
  { domain: '자기계발', keyword: '건강', lines: ['오후에도 지치지 않고 하루를 끝까지 쓰는 몸', '하고 싶은 일을 몸 때문에 미루지 않도록', '오래도록 내 발로 걷고 싶은 곳에 가는 나'] },
  { domain: '가족·관계', keyword: '벚꽃 사진', lines: ['해마다 한 장씩 쌓이는 우리 가족의 기록', '지나고 나서 꺼내 볼 봄날이 남도록', '가족과 같은 자리에서 맞는 해마다의 봄'] },
  { domain: '업무·재정', keyword: '저축', lines: ['돈 걱정 대신 하고 싶은 일을 고를 수 있는 여유', '건강한 재정으로 흔들리지 않는 일상을 지키기 위해', '가족과 나에게 숨 쉴 틈을 주는 든든함'] },
];
const EXAMPLES = EXAMPLE_SETS.flatMap((x) => x.lines);
/** 사용자 키워드와 겹치지 않는 결 예시 두 묶음 — 같은 키워드면 모델이 예시를 베낀다(2026-11-30 실측) */
function examplesFor(keyword: string) {
  const k = keyword.replace(/\s/g, '');
  return EXAMPLE_SETS.filter((x) => !k.includes(x.keyword.replace(/\s/g, '')) && !x.keyword.replace(/\s/g, '').includes(k)).slice(0, 2);
}
const BANNED = ['갓생', '미라클모닝', '최적화', '챌린지', '시간 관리', '시간관리', '뒤처지', '도태', '살아남', '완벽한', '최고의', '점수', '달성률', '순위', '부자', '대박', '경제적 자유'];

function cleanInput(s: unknown, max: number) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function buildPrompt(domain: string, keyword: string, meaning: string) {
  const d = (DOMAINS as any)[domain] || DOMAINS.self_dev;
  const money = domain === 'work_finance' ? '\n- 재정·돈에 관한 문장에는 「건강하게」 결을 지킨다(부·대박·경제적 자유 같은 말 금지).' : '';
  return `사용자가 「${d.label}」 영역의 관심 키워드로 「${keyword}」를 적었다.${meaning ? ` 지금 적어 둔 한 줄: 「${meaning}」(참고만, 그대로 반복하지 말 것).` : ''}
이 관심이 왜 중요한지를 담은 「의미 한 줄」 후보 3개를 만든다.
기준 질문: "이 관심이 나에게 왜 중요한가?" + "${d.q}"

규칙
- 한국어 한 줄, 15~30자 안팎. 명사형 「~하는 ○○」(상태·모습)를 기본으로.
- 3개는 결을 달리한다: ① 모습형(그 관심이 잘 된 나의 상태) ② 이유형(「~하도록」「~이 남도록」처럼 왜 소중한가) ③ 사람형(누구와·누구에게).
- 「~을 지킨다」 같은 다짐형은 많아야 1개. 「~하자/~해라/~해야 한다」 명령·당위 금지.
- 숫자·기한 금지(그건 올해 목표의 몫).
- 키워드에 없는 가족 구성(배우자·자녀·부모)을 지어내지 않는다. 사람형은 키워드에 사람이 없으면 「곁의 사람」「소중한 사람」처럼 열어 둔다.
- 금지어: 갓생, 미라클모닝, 최적화, 루틴 챌린지, 시간 관리, 뒤처지지 않으려면, 도태, 살아남기, 완벽한, 최고의, 점수, 달성률, 순위.${money}
- 신앙 어휘는 키워드에 있을 때만 그 말을 따른다.
- 훈계·설교 톤, 영어, 이모지, 느낌표 금지.

결 예시(다른 키워드의 예 — 문장을 가져다 쓰지 말고 결만 참고해, 「${keyword}」로 새로 쓴다):
${examplesFor(keyword).map((x) => `- ${x.domain} · ${x.keyword}: ${JSON.stringify(x.lines)}`).join('\n')}

JSON 배열(문자열 3개)로만 답한다.`;
}

const KINDS = ['meaning', 'goal', 'plan'];
const COMMON_RULES = `- 키워드에 없는 가족 구성(배우자·자녀·부모)을 지어내지 않는다.
- 금지어: 갓생, 미라클모닝, 최적화, 루틴 챌린지, 시간 관리, 뒤처지지 않으려면, 도태, 살아남기, 완벽한, 최고의, 점수, 달성률, 순위.
- 훈계·설교 톤, 영어, 이모지, 느낌표 금지. JSON 배열(문자열 3개)로만 답한다.`;

/** ② 올해 목표 후보 — 책 Ch05: SMART로 다듬되 「시작되는 크기」, 블록당 하나 */
function buildGoalPrompt(domain: string, keyword: string, meaning: string, year: number) {
  const d = (DOMAINS as any)[domain] || DOMAINS.self_dev;
  const money = domain === 'work_finance' ? '\n- 돈에 관한 목표는 「건강하게」 결(부·대박·경제적 자유 금지).' : '';
  return `「${d.label}」 영역의 관심 블록 「${keyword}」${meaning ? `(의미: ${meaning})` : ''}에서 ${year}년에 집중할 「올해 목표」 후보 3개를 만든다.
규칙
- 한 문장, 15~45자. 무엇을 얼마나(횟수·양) 또는 언제까지가 드러나게(구체적·잴 수 있게).
- 작게 시작할 수 있는 크기로. 야심 찬 목표보다 「이번 주에 바로 시작되는」 목표가 낫다.
- 3개는 크기를 달리한다: ① 가장 작게 시작하는 안 ② 보통 ③ 조금 도전하는 안(그래도 현실적으로).
- 「~하기」 또는 「~한다」로 끝낸다.${money}
${COMMON_RULES}`;
}

/** ③ 이번 달 실천계획 후보 — 책 Ch06 「Thing → Action」: 오늘 저녁 당장 할 수 있는 행동 */
function buildPlanPrompt(domain: string, keyword: string, goal: string, month: string) {
  const d = (DOMAINS as any)[domain] || DOMAINS.self_dev;
  return `「${d.label}」 영역의 관심 블록 「${keyword}」의 올해 목표는 「${goal || '(아직 없음)'}」이다. ${month} 한 달 동안 할 실천 행동 후보 3개를 만든다.
규칙
- 행동 한 줄, 10~35자. 「오늘 저녁에 당장 할 수 있는 일」 수준의 구체적 행동(Thing이 아니라 Action).
- 언제·얼마나가 드러나면 좋다(예: 「점심 뒤 15분 걷기」). 「~하기」로 끝낸다.
- 3개는 서로 다른 행동으로. 목표 문장을 그대로 되풀이하지 않는다.
${COMMON_RULES}`;
}

/** 모델 응답 → 후보 3개까지. 금지어·숫자·너무 짧거나 긴 것·중복·문장부호 꾸밈을 걸러 낸다 */
function cleanSuggestions(raw: unknown, kind = 'meaning') {
  const [min, max] = kind === 'goal' ? [8, 70] : kind === 'plan' ? [5, 60] : [6, 45];
  let arr: unknown = raw;
  if (typeof raw === 'string') {
    const m = raw.replace(/```json|```/g, '').match(/\[[\s\S]*\]/);
    try { arr = m ? JSON.parse(m[0]) : []; } catch { arr = []; }
  }
  if (!Array.isArray(arr)) arr = (arr as any)?.suggestions || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of arr as unknown[]) {
    const s = String(x ?? '').replace(/^[\s"'「『\-•\d.)]+|[\s"'」』!.]+$/g, '').replace(/\s+/g, ' ').trim();
    if (s.length < min || s.length > max) continue;
    if (kind === 'meaning' && /\d/.test(s)) continue; // 숫자·기한은 목표·계획의 몫
    if (BANNED.some((w) => s.includes(w))) continue;
    if (/[!🀀-🫿]/u.test(s)) continue;
    if (seen.has(s) || EXAMPLES.includes(s)) continue;
    seen.add(s); out.push(s);
    if (out.length === 3) break;
  }
  return out;
}

// ━━ 초안 다듬기(v5): 목표·실천계획 칸에 이미 적은 내용이 있으면 무작위 후보 대신 그 글을 평가하고 더 좋게 고친 안을 준다
const REVIEW_RULES = `- 평가(feedback)는 한두 문장, 80자 안팎. 잘된 점 하나를 먼저, 고치면 좋아질 점 하나를 이어서. 훈계·점수 매기기 금지.
- 사용자의 뜻과 말을 최대한 살린다. 다른 주제로 바꾸지 않는다.`;

/** 초안 줄 나누기 — 앞의 글머리표(· • - 1.)는 떼고 빈 줄은 버린다. 10줄까지 */
function draftLines(draft: string) {
  return String(draft || '').split(/\n/).map((l) => l.replace(/^[\s·•\-*]+|^\d+[.)]\s*/g, '').trim()).filter(Boolean).slice(0, 10);
}

/** ① 의미 한 줄 — 초안 평가·다듬기(v6) */
function buildMeaningReviewPrompt(domain: string, keyword: string, draft: string) {
  const d = (DOMAINS as any)[domain] || DOMAINS.self_dev;
  const money = domain === 'work_finance' ? '\n- 돈에 관한 문장은 「건강하게」 결(부·대박·경제적 자유 금지).' : '';
  return `「${d.label}」 영역의 관심 「${keyword}」이 왜 중요한지, 사용자가 의미 한 줄을 이렇게 적었다: 「${draft}」
할 일
1) 되고 싶은 모습이 눈에 그려지는가, 나의 이유가 담겼는가로 이 한 줄을 평가한다.
2) 뜻을 살려 다듬은 한 줄 3개를 쓴다: ① 초안의 말을 살린 안 ② 그 관심이 잘 된 어느 날의 장면이 보이는 안 ③ 그래서 무엇이 좋은지 드러나는 안.
규칙
- 한국어 한 줄, 15~30자 안팎. 「~하는 나」「~하는 몸」「~하는 시간」「~할 수 있는 여유」처럼 사람·상태로 끝내거나 「~하도록」으로 끝낸다.
- 「~하기」「모습」「이유」「의미」「삶」으로 끝내지 않는다. 초안이 「잘하기」「살기」로 끝나면 그 말을 자연스럽게 바꾼다.
- 소리 내어 읽었을 때 사람이 실제로 할 말로 쓴다. 「~하자/~해야 한다」 명령·당위 금지.
- 숫자·기한 금지(그건 올해 목표의 몫). 평가에서도 숫자나 기한을 넣으라고 하지 않는다.
${REVIEW_RULES}${money}
- 평가는 초안에서 좋은 점부터 말한다. 「드러나지 않습니다」처럼 모자란 점으로 시작하지 않는다.
- 적지 않은 가족 구성(배우자·자녀·부모)을 지어내지 않는다. 신앙 어휘는 사용자가 썼을 때만 따른다.
- 금지어: 갓생, 미라클모닝, 최적화, 루틴 챌린지, 시간 관리, 뒤처지지 않으려면, 도태, 살아남기, 완벽한, 최고의, 점수, 달성률, 순위.
- 영어, 이모지, 느낌표 금지.

결 예시(다른 키워드의 예 — 문장을 가져다 쓰지 말고 결만 참고한다):
${examplesFor(keyword).map((x) => `- ${x.keyword}: ${JSON.stringify(x.lines)}`).join('\n')}

JSON 객체로만 답한다: {"feedback": "평가", "suggestions": ["안1", "안2", "안3"]}`;
}

/** ② 올해 목표 — 초안 평가·다듬기 */
function buildGoalReviewPrompt(domain: string, keyword: string, meaning: string, year: number, draft: string) {
  const d = (DOMAINS as any)[domain] || DOMAINS.self_dev;
  const money = domain === 'work_finance' ? '\n- 돈에 관한 목표는 「건강하게」 결(부·대박·경제적 자유 금지).' : '';
  return `「${d.label}」 영역의 관심 블록 「${keyword}」${meaning ? `(의미: ${meaning})` : ''}에 사용자가 ${year}년 「올해 목표」 초안을 이렇게 적었다: 「${draft}」
할 일
1) 책 5장 기준(구체적인가 · 잴 수 있는가 · 이번 주에 바로 시작되는 크기인가 · 블록의 의미와 이어지는가)으로 초안을 평가한다.
2) 초안의 뜻을 살려 더 좋은 올해 목표 3개를 쓴다: ① 초안을 가장 덜 바꾸고 다듬은 안 ② 더 작게 시작하는 안 ③ 조금 도전하는 안(그래도 현실적으로).
규칙
- 목표는 한 문장, 15~45자. 무엇을 얼마나(횟수·양) 또는 언제까지가 드러나게. 「~하기」 또는 「~한다」로 끝낸다.
${REVIEW_RULES}${money}
- 키워드에 없는 가족 구성(배우자·자녀·부모)을 지어내지 않는다.
- 금지어: 갓생, 미라클모닝, 최적화, 루틴 챌린지, 시간 관리, 뒤처지지 않으려면, 도태, 살아남기, 완벽한, 최고의, 점수, 달성률, 순위.
- 영어, 이모지, 느낌표 금지.
JSON 객체로만 답한다: {"feedback": "평가", "suggestions": ["안1", "안2", "안3"]}`;
}

/** ③ 이번 달 실천계획 — 초안 평가·다듬기. 고친 줄은 원래 줄(replaces)을 함께 돌려줘 화면이 그 줄을 바꿔 넣는다 */
function buildPlanReviewPrompt(domain: string, keyword: string, goal: string, month: string, lines: string[]) {
  const d = (DOMAINS as any)[domain] || DOMAINS.self_dev;
  return `「${d.label}」 영역의 관심 블록 「${keyword}」의 올해 목표는 「${goal || '(아직 없음)'}」이다. 사용자가 ${month} 실천계획 초안을 이렇게 적었다:
${lines.map((l) => `- ${l}`).join('\n')}
할 일
1) 책 6장 기준(「무엇(Thing)」이 아니라 오늘 저녁 당장 할 수 있는 「행동(Action)」인가 · 언제·얼마나가 드러나는가 · 올해 목표로 이어지는가)으로 초안을 평가한다.
2) 고칠 제안 3개를 쓴다. 가장 막연한 줄부터 행동으로 고쳐 쓰고(replaces에 그 원래 줄을 글자 그대로), 초안이 이미 좋으면 목표에 비어 있는 행동을 새로 더한다(replaces는 빈 문자열).
규칙
- 행동 한 줄, 10~35자. 「~하기」로 끝낸다. 3개는 서로 다른 행동.
${REVIEW_RULES}
- 금지어: 갓생, 미라클모닝, 최적화, 루틴 챌린지, 시간 관리, 뒤처지지 않으려면, 도태, 살아남기, 완벽한, 최고의, 점수, 달성률, 순위.
- 영어, 이모지, 느낌표 금지.
JSON 객체로만 답한다: {"feedback": "평가", "items": [{"line": "고친 행동", "replaces": "원래 줄 또는 빈 문자열"}]}`;
}

/** 초안 다듬기 응답 → {feedback, suggestions, items}. replaces는 초안에 실제로 있는 줄만 인정한다 */
function parseReview(raw: unknown, kind: string, lines: string[] = []) {
  let o: any = raw;
  if (typeof raw === 'string') {
    const m = raw.replace(/```json|```/g, '').match(/\{[\s\S]*\}/);
    try { o = m ? JSON.parse(m[0]) : {}; } catch { o = {}; }
  }
  o = o && typeof o === 'object' ? o : {};
  let feedback = String(o.feedback ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (BANNED.some((w) => feedback.includes(w)) || /[!🀀-🫿]/u.test(feedback)) feedback = '';
  if (kind === 'plan') {
    const raws = Array.isArray(o.items) ? o.items : [];
    const items: { line: string; replaces: string }[] = [];
    for (const it of raws) {
      const [line] = cleanSuggestions([typeof it === 'string' ? it : it?.line], 'plan');
      if (!line || items.some((x) => x.line === line) || lines.includes(line)) continue;
      const rep = String(it?.replaces ?? '').replace(/^[\s·•\-*]+|^\d+[.)]\s*/g, '').trim();
      items.push({ line, replaces: lines.includes(rep) && !items.some((x) => x.replaces === rep) ? rep : '' });
      if (items.length === 3) break;
    }
    return { feedback, suggestions: items.map((x) => x.line), items };
  }
  return { feedback, suggestions: cleanSuggestions(o.suggestions || [], kind), items: [] };
}

/** 요청의 칸 — 최대 3칸, 길이를 자르고 초안 줄까지 나눠 둔다 */
function readCells(raw: any[], kind: string) {
  return raw.slice(0, 3).map((c) => ({
    domain: String(c?.domain || ''),
    keyword: cleanInput(c?.keyword, 40),
    meaning: cleanInput(c?.meaning, 120),
    goal: cleanInput(c?.goal, 300),
    draft: kind === 'plan' ? '' : cleanInput(c?.draft, kind === 'goal' ? 300 : 120),
    lines: kind === 'plan' ? draftLines(String(c?.draft ?? '').slice(0, 1200)) : [],
  }));
}

/** 칸 하나의 지시문 — 써 둔 초안이 있으면 평가 + 다듬은 안, 없으면 처음부터 후보 3개 */
function promptFor(kind: string, c: ReturnType<typeof readCells>[number], year: number, month: string) {
  if (kind === 'goal') return c.draft ? buildGoalReviewPrompt(c.domain, c.keyword, c.meaning, year, c.draft) : buildGoalPrompt(c.domain, c.keyword, c.meaning, year);
  if (kind === 'plan') return c.lines.length ? buildPlanReviewPrompt(c.domain, c.keyword, c.goal, month, c.lines) : buildPlanPrompt(c.domain, c.keyword, c.goal, month);
  return c.draft ? buildMeaningReviewPrompt(c.domain, c.keyword, c.draft) : buildPrompt(c.domain, c.keyword, c.meaning);
}

/** 서울 기준 오늘 'YYYY-MM-DD' — 하루 상한을 세는 열쇠 */
function seoulDay(now: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
// @rules-end

// @daily-cap-start — 하루 AI 공용 상한(2026-12-21 소장님): 모든 AI 기능을 합쳐 한 사람 하루 10번, 관리자는 제한 없음(횟수는 셈).
// 관리자 페이지 스위치(app_settings ai_daily_cap.on=false)로 끄면 모두 제한 없음 — 교육 중용.
// 대시보드에서 함수별로 배포하므로 _shared 대신 6개 함수에 같은 블록을 둔다 — tests/ai-daily-cap.test.js가 여섯 벌이 같은지 검사한다.
const AI_DAILY_LIMIT = 10;
const AI_DAILY_SCOPE = 'ai_daily'; // ai_usage_counters.period_key = 서울 날짜 YYYY-MM-DD
function aiSeoulDay(d: Date = new Date()): string { return new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10); }
async function aiDailyRead(supabase: any, userId: string, day: string): Promise<number> {
  const { data } = await supabase.from('ai_usage_counters').select('count')
    .eq('user_id', userId).eq('scope', AI_DAILY_SCOPE).eq('period_key', day).maybeSingle();
  return data?.count || 0;
}
/** AI를 부르기 전에: 다 썼으면 blocked */
async function aiDailyCheck(supabase: any, userId: string) {
  const day = aiSeoulDay();
  const [used, prof, setting] = await Promise.all([
    aiDailyRead(supabase, userId, day),
    supabase.from('profiles').select('role').eq('id', userId).maybeSingle(),
    supabase.from('app_settings').select('value').eq('key', 'ai_daily_cap').maybeSingle(), // 관리자 스위치(교육 중 끄기)
  ]);
  const admin = prof?.data?.role === 'admin';
  const capOn = setting?.data?.value?.on !== false; // 못 읽거나 행이 없으면 제한을 건다(안전 쪽)
  const unlimited = admin || !capOn;
  const mode = admin ? 'admin' : capOn ? 'capped' : 'open';
  return { day, used, unlimited, mode, blocked: !unlimited && used >= AI_DAILY_LIMIT };
}
/** AI가 성공한 뒤에만 한 번 센다 — 응답에 그대로 싣는 값 */
async function aiDailyTake(supabase: any, userId: string, cap: { day: string; unlimited: boolean; mode?: string }) {
  const used = (await aiDailyRead(supabase, userId, cap.day)) + 1; // 그 사이 다른 기기에서 쓴 것까지 다시 읽어 센다
  await supabase.from('ai_usage_counters').upsert(
    { user_id: userId, scope: AI_DAILY_SCOPE, period_key: cap.day, count: used },
    { onConflict: 'user_id,scope,period_key' },
  );
  return { limit: AI_DAILY_LIMIT, used, remaining: cap.unlimited ? null : Math.max(0, AI_DAILY_LIMIT - used), mode: cap.mode || 'capped' };
}
function aiDailyBlocked(cap: { used: number }, headers: Record<string, string>) {
  return new Response(JSON.stringify({
    error: 'daily_limit', limit: AI_DAILY_LIMIT, used: cap.used, remaining: 0,
    message: `오늘 AI는 ${AI_DAILY_LIMIT}번까지 쓸 수 있어요. 내일 다시 써 보세요.`,
  }), { status: 429, headers: { 'Content-Type': 'application/json', ...headers } });
}
// @daily-cap-end

/**
 * 「생각」 설정 — 생각 토큰도 maxOutputTokens 안에서 나가므로, 켜 두면 답이 중간에 잘린다(3.5-flash 실측: 600 한도에서 생각 575 → 답 21토큰).
 * 2.5는 thinkingBudget, 3.x는 thinkingLevel(3.x에 thinkingBudget 0을 주면 400 오류).
 */
function thinkingFor(model: string, level: 'minimal' | 'low') {
  if (model.includes('2.5')) return level === 'minimal' ? { thinkingBudget: 0 } : undefined;
  if (/gemini-[3-9]/.test(model)) return { thinkingLevel: level };
  return undefined;
}

/** 응답 글자 — 생각 조각(thought)은 빼고 이어 붙인다 */
function geminiText(data: any): string {
  return (data?.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('');
}

/** 칸 하나의 추천 — 기본 모델 두 번, 막히면 예비 모델 두 번. 오류는 던지지 않고 빈 결과로(다른 칸을 살린다) */
async function suggestOne(kind: string, cell: ReturnType<typeof readCells>[number], year: number, month: string) {
  const review = !!cell.draft || cell.lines.length > 0;
  const out = { review, feedback: '', suggestions: [] as string[], items: [] as { line: string; replaces: string }[], model: GEMINI_MODEL, error: '' };
  const prompt = promptFor(kind, cell, year, month);
  const systemInstruction = `당신은 「인생관리시스템」 책의 9블록 작성을 돕는 조용한 글쓰기 도우미입니다. 사용자의 관심을 사용자의 말로 이어 줍니다. ${review ? 'JSON 객체' : 'JSON 배열'}로만 답합니다.`;
  for (const model of [GEMINI_MODEL, GEMINI_FALLBACK_MODEL]) {
    for (let attempt = 0; attempt < 2 && out.suggestions.length < 2; attempt++) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY! },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: review ? 0.6 : 0.9, maxOutputTokens: review ? 900 : 600, responseMimeType: 'application/json', thinkingConfig: thinkingFor(model, 'minimal') },
          }),
        });
        if (!r.ok) { out.error = `${model} ${r.status}`; if (r.status === 429 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 600 * (attempt + 1))); continue; } break; }
        const text = geminiText(await r.json());
        if (review) Object.assign(out, parseReview(text, kind, cell.lines));
        else out.suggestions = cleanSuggestions(text, kind);
        out.model = model;
      } catch (e) {
        console.error('[ai-block-suggest] 모델 호출', e);
        out.error = `${model} network`;
      }
    }
    if (out.suggestions.length >= 2) break;
  }
  return out;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return reply(401, { error: 'Authorization header required' });
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return reply(401, { error: 'Unauthorized' });

    const { data: profile } = await supabase.from('profiles').select('status, expires_at, role').eq('id', user.id).single();
    if (profile?.status !== 'approved') return reply(403, { error: 'User not approved' });
    const day = seoulDay(new Date());
    if (profile.expires_at && profile.expires_at < day) return reply(403, { error: 'User subscription expired' });

    const body = await req.json().catch(() => ({}));
    const kind = KINDS.includes(body.kind) ? body.kind : 'meaning';
    const month = cleanInput(body.month, 20) || day.slice(0, 7);
    const year = Number(body.year) || Number(day.slice(0, 4));
    // cells: 한 화면의 세 칸(최대 3)을 한 번에 — 하루 횟수도 한 번으로 센다. 없으면 예전처럼 한 칸
    const batch = Array.isArray(body.cells);
    const cells = readCells(batch ? body.cells : [body], kind);
    if (!cells.length || cells.some((c) => !(c.domain in DOMAINS))) return reply(400, { error: 'domain must be self_dev | relationship | work_finance' });
    if (cells.some((c) => !c.keyword)) return reply(400, { error: 'keyword is required' });

    // 하루 상한 — 2026-12-21부터 모든 AI 합쳐 10번(ai_daily). 성공한 추천만 센다. block_suggest는 기능별 통계로만 계속 센다
    const aiCap = await aiDailyCheck(supabase, user.id);
    if (aiCap.blocked) return aiDailyBlocked(aiCap, corsHeaders);
    const { data: counter } = await supabase.from('ai_usage_counters').select('count')
      .eq('user_id', user.id).eq('scope', 'block_suggest').eq('period_key', day).maybeSingle();
    const used = counter?.count || 0;

    const results = await Promise.all(cells.map((c) => suggestOne(kind, c, year, month)));
    const good = results.filter((r) => r.suggestions.length >= 2);
    if (!good.length) return reply(502, { error: 'ai_failed', message: '지금은 추천을 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.', detail: results[0].error });

    await supabase.from('ai_usage_counters').upsert(
      { user_id: user.id, scope: 'block_suggest', period_key: day, count: used + 1 },
      { onConflict: 'user_id,scope,period_key' },
    );
    const aiDaily = await aiDailyTake(supabase, user.id, aiCap);
    const common = { success: true, kind, remaining: aiDaily.remaining, used: aiDaily.used, ai_daily: aiDaily, model: good[0].model, prompt_version: PROMPT_VERSION };
    const view = ({ review, feedback, items, suggestions }: any) => ({ review, feedback, items, suggestions });
    // 세 칸 중 못 만든 칸은 null — 만든 칸은 그대로 보여 준다
    return reply(200, batch ? { ...common, results: results.map((r) => (r.suggestions.length >= 2 ? view(r) : null)) } : { ...common, ...view(good[0]) });
  } catch (e) {
    console.error('[ai-block-suggest]', e);
    return reply(500, { error: 'Internal server error' });
  }
});
