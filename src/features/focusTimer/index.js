// 집중 타이머 공개 입구 (2026-11-29, 장준식) — 오늘 화면은 이 파일만 import 한다.
//   import { initFocusTimer, mountWidget, startFor, spentBadgeHtml, playButtonHtml } from '../features/focusTimer/index.js';
// CSS는 여기서 한 번 불러온다(Vite가 번들에 넣는다).
import './focusTimer.css';

export {
  initFocusTimer, mountWidget, startFor, getSpent, spentBadgeHtml, playButtonHtml,
  getDayTotal, isRunning, destroy, refreshNow, FREE, pushAlsoOn,
} from './timerWidget.js';
export { createLocalStore } from './timerStore.js';
export { formatMinutes } from './timerCore.js';
