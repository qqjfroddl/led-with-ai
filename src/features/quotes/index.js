// 오늘의 문장 공개 입구 (2026-11-29, 장준식) — 오늘 화면은 이 파일만 import 한다.
//   import { mountQuote } from '../features/quotes/index.js';
//   const unmount = mountQuote(el, { userId: user.id, getToday: () => todayStr });
// CSS는 여기서 한 번 불러온다(Vite가 번들에 넣는다).
import './quotes.css';

export { mountQuote } from './quoteWidget.js';
export { loadQuotes, clearQuotesCache } from './quotesRepo.js';
export { dayNumber, pickIndex, pickQuote } from './quotePick.js';
