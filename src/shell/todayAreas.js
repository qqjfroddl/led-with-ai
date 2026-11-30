// 오늘 화면 — 할일 영역 켜고 끄기 반영 (2026-11-30 소장님 결정)
//  - 꺼진 영역 탭은 CSS(html[data-areas])가 숨긴다. 여기서는 「지금 고른 탭」이 꺼진 영역이면 켜진 첫 탭으로 옮긴다
//  - 하나만 켰고 보이는 영역 칸도 하나뿐이면 탭·칸 제목을 숨겨 「할일」 하나로(꺼진 영역에 남은 할일이 있으면 제목을 살린다)
import { getAreas } from './todoAreasStore.js';
import { pickArea } from '../utils/todoAreas.js';

const SINGLE_PLACEHOLDER = '할일을 입력하세요...';

function syncActiveTab() {
  const tabs = [...document.querySelectorAll('#category-tabs .category-tab')];
  if (!tabs.length) return;
  const active = tabs.find((t) => t.classList.contains('active'));
  const want = pickArea(getAreas(), active?.dataset.category);
  if (active?.dataset.category !== want) tabs.find((t) => t.dataset.category === want)?.click();
  const input = document.getElementById('todo-input');
  if (input && getAreas().length === 1) input.placeholder = SINGLE_PLACEHOLDER;
}

function markSections() {
  const content = document.getElementById('todos-content');
  if (!content) return;
  const visible = [...content.querySelectorAll('.category-section')].filter((s) => s.style.display !== 'none');
  content.classList.toggle('is-one-section', getAreas().length === 1 && visible.length <= 1);
}

let observer = null;
/** 오늘 화면을 그린 뒤 한 번 */
export function mountTodayAreas() {
  syncActiveTab();
  markSections();
  observer?.disconnect();
  const content = document.getElementById('todos-content');
  if (content) {
    observer = new MutationObserver(markSections);
    content.querySelectorAll('.category-section').forEach((s) => observer.observe(s, { attributes: true, attributeFilter: ['style'] }));
  }
}

window.addEventListener('led:todo-areas', () => { syncActiveTab(); markSections(); });
