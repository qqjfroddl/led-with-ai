// 루틴 설정(영역·시각·알림·성찰 연결) DB 입출력 — 인생관리 2.0 2단계(supabase/create_v2_phase2.sql)
// 루틴 행은 달마다 다시 만들어지므로 설정은 「시간대(slot) + 제목」을 열쇠로 둔다.
import { supabase } from '../config/supabase.js';
import { isNotMigrated } from './lifeBlocksRepo.js';

export const SLOTS = ['morning', 'daytime', 'night'];
export const AREAS = [
  { key: 'work', label: 'Work' },
  { key: 'job', label: 'Job' },
  { key: 'self_dev', label: 'Growth' },
  { key: 'personal', label: 'Personal' },
];

export const settingKey = (slot, title) => `${slot}\u0000${String(title ?? '').trim()}`;

/** 내 루틴 설정 전부 → Map(settingKey → 행). 테이블이 없으면(마이그레이션 전) 빈 Map + notMigrated */
export async function loadRoutineSettings(userId) {
  const { data, error } = await supabase.from('routine_settings').select('*').eq('user_id', userId);
  if (error) {
    if (isNotMigrated(error)) return { map: new Map(), notMigrated: true };
    throw error;
  }
  return { map: new Map((data || []).map((r) => [settingKey(r.slot, r.title), r])), notMigrated: false };
}

/** 한 루틴의 설정 저장(없으면 만들고 있으면 고침). 알림을 켜려면 시각이 있어야 한다(DB 제약과 같음) */
export async function saveRoutineSetting(userId, { slot, title, area = null, time_of_day = null, remind = false, reflection_link = false }) {
  if (!SLOTS.includes(slot)) throw new Error('시간대가 올바르지 않습니다');
  const t = String(title ?? '').trim();
  if (!t) throw new Error('루틴 이름이 비었습니다');
  const row = { user_id: userId, slot, title: t, area: area || null, time_of_day: time_of_day || null, remind: !!(remind && time_of_day), reflection_link: !!reflection_link };
  const { data, error } = await supabase.from('routine_settings').upsert(row, { onConflict: 'user_id,slot,title' }).select().single();
  if (error) throw error;
  return data;
}

/** 'HH:MM:SS' → 'HH:MM' */
export const hhmm = (t) => (t ? String(t).slice(0, 5) : '');
