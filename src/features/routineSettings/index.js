// 루틴 세부 설정 공개 입구 (2026-11-29, 장준식) — 목표관리 화면은 이 파일만 import 한다.
//   import { mountRoutineSettings } from '../features/routineSettings/index.js';
//   const detach = mountRoutineSettings(el, { userId, routines });
//   detach.refresh(newRoutines);  // 루틴 목록이 바뀌면
//   detach();                     // 화면을 떠날 때(기다리던 저장은 바로 보낸다)
// CSS는 여기서 한 번 불러온다(Vite가 번들에 넣는다).
import './routineSettings.css';

export { mountRoutineSettings } from './routineSettingsPanel.js';
export { buildRows, SLOT_LABELS } from './settingsLogic.js';
