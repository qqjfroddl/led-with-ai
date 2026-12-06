import { filterAreaSelect } from '../shell/todoAreasStore.js';
import { toast } from '../utils/toast.js';
import { confirmDialog } from '../utils/confirm.js';
import { supabase } from '../config/supabase.js';
import { getCurrentProfile } from '../utils/auth.js';
import { getToday } from '../utils/date.js';
import { escapeHtml } from '../utils/reflectionMarkdown.js';
import {
  RECURRING_VIEW_STORAGE_KEY,
  splitRecurringByStatus,
  normalizeRecurringViewMode
} from '../utils/recurringStatus.js';

// 진행중/완료 탭 · 보기 방식(카드/리스트)
let activeRecurringTab = 'in_progress';
let recurringViewMode = readRecurringViewMode();
let recurringTasksCache = [];

function readRecurringViewMode() {
  try {
    return normalizeRecurringViewMode(localStorage.getItem(RECURRING_VIEW_STORAGE_KEY));
  } catch {
    return 'card';
  }
}

function todayFor(profile) {
  return getToday(profile?.timezone || 'Asia/Seoul');
}

// 이벤트 리스너 중복 등록 방지 플래그
let recurringEventsBound = false;
let recurringEventHandler = null; // 이벤트 핸들러 참조 저장

// 수정 모드 관리
let editingRecurringTaskId = null;

// 등록 중 플래그 (동시 실행 방지)
let registeringRecurringTasks = false;

export async function renderRecurring() {
  const profile = await getCurrentProfile();
  if (!profile) {
    return '<div class="error">로그인이 필요합니다.</div>';
  }

  const html = `
    <div class="card bg-accent2-soft bd-2px-solid-accent2 sh-0-8px-24px-rgba42_38_34_0_07">
      <div class="card-header bdb-2px-solid-accent2-line pb-1rem mb-1_25rem">
        <div class="d-flex ai-center gap-0_75rem">
          <div class="w-40px h-40px bg-accent2 br-12px d-flex ai-center jc-center sh-0-4px-12px-rgba42_38_34_0_15">
            <i class="w-24px h-24px c-white sw-2_5" data-lucide="repeat"></i>
          </div>
          <div class="fx-1">
            <div class="card-title c-accent2 fz-1_5rem m-0">반복업무</div>
            <p class="c-muted fz-1rem m-0_25rem-0-0-0">반복되는 할일을 설정하고 관리하세요</p>
          </div>
          <button id="add-recurring-btn" class="btn btn-primary p-0_5rem-1rem fz-0_9rem">
            <i class="w-16px h-16px" data-lucide="plus"></i>
            추가
          </button>
        </div>
      </div>

      <div class="d-block" id="recurring-content">
        <!-- 진행중/완료 탭 + 보기 방식 -->
        <div class="d-flex ai-center gap-0_5rem mb-1_25rem fwrap-wrap">
          <div class="d-flex gap-0_5rem fx-1" style="min-width: 240px;">
            <button id="recurring-tab-in-progress" class="recurring-tab fx-1 p-0_75rem br-8px fwt-600 cur-pointer tr-all-0_2s" data-tab="in_progress" style="border: 2px solid var(--t-accent); background: var(--t-accent); color: var(--t-on-accent);">
              <i class="w-16px h-16px mr-0_5rem" data-lucide="loader"></i>
              진행중 (<span id="recurring-in-progress-count">0</span>)
            </button>
            <button id="recurring-tab-completed" class="recurring-tab fx-1 p-0_75rem br-8px fwt-600 cur-pointer tr-all-0_2s" data-tab="completed" style="border: 2px solid var(--t-line2); background: var(--t-bg2); color: var(--t-muted);">
              <i class="w-16px h-16px mr-0_5rem" data-lucide="check-circle"></i>
              완료 (<span id="recurring-completed-count">0</span>)
            </button>
          </div>
          <div class="d-flex fs-0" role="group" aria-label="보기 방식" style="border: 2px solid var(--t-line2); border-radius: 8px; overflow: hidden;">
            <button class="recurring-view-btn d-flex ai-center gap-0_25rem cur-pointer fwt-600 tr-all-0_2s" data-view="card" title="카드로 보기" aria-pressed="true" style="border: none; padding: 0.6rem 0.75rem; font-size: 0.85rem;">
              <i class="w-16px h-16px" data-lucide="layout-grid"></i>카드
            </button>
            <button class="recurring-view-btn d-flex ai-center gap-0_25rem cur-pointer fwt-600 tr-all-0_2s" data-view="list" title="리스트로 보기" aria-pressed="false" style="border: none; padding: 0.6rem 0.75rem; font-size: 0.85rem;">
              <i class="w-16px h-16px" data-lucide="list"></i>리스트
            </button>
          </div>
        </div>

        <!-- 반복업무 목록 (카드: 그리드 / 리스트: 세로 줄) -->
        <div class="d-grid gtc-repeatauto-fill_minmax280px_1fr gap-1rem mb-1rem" id="recurring-tasks-list"></div>

        <!-- 빈 상태 -->
        <div class="ta-center p-3rem-1rem c-muted2 d-none" id="recurring-empty">
          <i class="w-48px h-48px m-0-auto-1rem op-0_5" data-lucide="repeat"></i>
          <p class="fz-1_1rem mb-0_5rem" id="recurring-empty-title">진행중인 반복업무가 없습니다</p>
          <p class="fz-0_9rem" id="recurring-empty-desc">새 반복업무를 추가하여 시작하세요</p>
        </div>
      </div>
    </div>

    <!-- 반복업무 추가/수정 모달 -->
    <div class="d-none pos-fixed t-0 l-0 r-0 b-0 bg-rgba42_38_34_0_5 z-1000 ai-center jc-center" id="recurring-modal">
      <div class="bg-surface br-16px p-1_5rem w-90pct maxw-600px maxh-90vh ovy-auto sh-0-20px-60px-rgba42_38_34_0_3">
        <div class="d-flex ai-center jc-space-between mb-1_25rem">
          <h3 class="m-0 fz-1_25rem fwt-700 c-text" id="recurring-modal-title">반복업무 추가</h3>
          <button class="bg-transparent bd-none p-0_25rem cur-pointer c-muted2 tr-color-0_2s" id="recurring-modal-close">
            <i class="w-24px h-24px" data-lucide="x"></i>
          </button>
        </div>
        
        <div class="d-flex fd-column gap-1rem">
          <!-- 카테고리 선택 -->
          <div>
            <label class="d-block mb-0_5rem fwt-600 c-text">카테고리</label>
            <select class="w-100pct p-0_75rem-1rem bd-2px-solid-line br-10px fz-0_95rem bg-surface cur-pointer" id="recurring-category-input">
              <option value="work">Work</option>
              <option value="job">Job</option>
              <option value="self_dev">Growth</option>
              <option value="personal">Personal</option>
            </select>
          </div>

          <!-- 할일 입력 -->
          <div>
            <label class="d-block mb-0_5rem fwt-600 c-text">할일</label>
            <input class="w-100pct p-0_75rem-1rem bd-2px-solid-line br-10px fz-1rem tr-border-color-0_2s ol-none" type="text" id="recurring-title-input" placeholder="반복할 할일을 입력하세요" onfocus="this.style.borderColor='var(--t-accent)'" onblur="this.style.borderColor='var(--t-line)'">
          </div>

          <!-- 반복 주기 선택 -->
          <div>
            <label class="d-block mb-0_5rem fwt-600 c-text">반복 주기</label>
            <select class="w-100pct p-0_75rem-1rem bd-2px-solid-line br-10px fz-0_95rem bg-surface cur-pointer" id="recurring-repeat-type-input">
              <option value="daily">매일 (월~일)</option>
              <option value="weekdays">주중 매일 (월~금)</option>
              <option value="weekends">매주 주말 (토, 일)</option>
              <option value="weekly">주간 (특정 요일)</option>
              <option value="custom_weekly">주간 (여러 요일 선택)</option>
              <option value="monthly">월간 (특정 날짜)</option>
            </select>
          </div>

          <!-- 주간 선택 (주간 선택 시에만 표시) -->
          <div class="d-none" id="recurring-weekly-config">
            <label class="d-block mb-0_5rem fwt-600 c-text">요일 선택</label>
            <select class="w-100pct p-0_75rem-1rem bd-2px-solid-line br-10px fz-0_95rem bg-surface cur-pointer" id="recurring-weekly-day-input">
              <option value="0">일요일</option>
              <option value="1">월요일</option>
              <option value="2">화요일</option>
              <option value="3">수요일</option>
              <option value="4">목요일</option>
              <option value="5">금요일</option>
              <option value="6">토요일</option>
            </select>
          </div>

          <!-- 여러 요일 선택 (custom_weekly 선택 시에만 표시) -->
          <div class="d-none" id="recurring-custom-weekly-config">
            <label class="d-block mb-0_75rem fwt-600 c-text">요일 선택 (여러 개 가능)</label>
            <div class="d-grid gtc-repeat4_1fr gap-0_5rem">
              <label class="day-checkbox-label d-flex ai-center gap-0_5rem p-0_75rem bd-2px-solid-line br-8px cur-pointer tr-all-0_2s">
                <input type="checkbox" class="recurring-day-checkbox w-18px h-18px cur-pointer" value="1">
                <span class="fz-0_9rem fwt-500">월</span>
              </label>
              <label class="day-checkbox-label d-flex ai-center gap-0_5rem p-0_75rem bd-2px-solid-line br-8px cur-pointer tr-all-0_2s">
                <input type="checkbox" class="recurring-day-checkbox w-18px h-18px cur-pointer" value="2">
                <span class="fz-0_9rem fwt-500">화</span>
              </label>
              <label class="day-checkbox-label d-flex ai-center gap-0_5rem p-0_75rem bd-2px-solid-line br-8px cur-pointer tr-all-0_2s">
                <input type="checkbox" class="recurring-day-checkbox w-18px h-18px cur-pointer" value="3">
                <span class="fz-0_9rem fwt-500">수</span>
              </label>
              <label class="day-checkbox-label d-flex ai-center gap-0_5rem p-0_75rem bd-2px-solid-line br-8px cur-pointer tr-all-0_2s">
                <input type="checkbox" class="recurring-day-checkbox w-18px h-18px cur-pointer" value="4">
                <span class="fz-0_9rem fwt-500">목</span>
              </label>
              <label class="day-checkbox-label d-flex ai-center gap-0_5rem p-0_75rem bd-2px-solid-line br-8px cur-pointer tr-all-0_2s">
                <input type="checkbox" class="recurring-day-checkbox w-18px h-18px cur-pointer" value="5">
                <span class="fz-0_9rem fwt-500">금</span>
              </label>
              <label class="day-checkbox-label d-flex ai-center gap-0_5rem p-0_75rem bd-2px-solid-line br-8px cur-pointer tr-all-0_2s">
                <input type="checkbox" class="recurring-day-checkbox w-18px h-18px cur-pointer" value="6">
                <span class="fz-0_9rem fwt-500">토</span>
              </label>
              <label class="day-checkbox-label d-flex ai-center gap-0_5rem p-0_75rem bd-2px-solid-line br-8px cur-pointer tr-all-0_2s">
                <input type="checkbox" class="recurring-day-checkbox w-18px h-18px cur-pointer" value="0">
                <span class="fz-0_9rem fwt-500">일</span>
              </label>
            </div>
          </div>

          <!-- 월간 선택 (월간 선택 시에만 표시) -->
          <div class="d-none" id="recurring-monthly-config">
            <label class="d-block mb-0_5rem fwt-600 c-text">날짜 선택</label>
            <input class="w-100pct p-0_75rem-1rem bd-2px-solid-line br-10px fz-1rem tr-border-color-0_2s ol-none" type="number" id="recurring-monthly-day-input" min="1" max="31" placeholder="1~31" onfocus="this.style.borderColor='var(--t-accent)'" onblur="this.style.borderColor='var(--t-line)'">
          </div>

          <!-- 시작일 -->
          <div>
            <label class="d-block mb-0_5rem fwt-600 c-text">시작일</label>
            <input class="w-100pct p-0_75rem-1rem bd-2px-solid-line br-10px fz-1rem tr-border-color-0_2s ol-none" type="date" id="recurring-start-date-input" onfocus="this.style.borderColor='var(--t-accent)'" onblur="this.style.borderColor='var(--t-line)'">
          </div>

          <!-- 종료일 (선택) -->
          <div>
            <label class="d-block mb-0_5rem fwt-600 c-text">
              종료일 (선택)
              <span class="fwt-400 fz-0_85rem c-muted">(비워두면 3개월 후까지 등록)</span>
            </label>
            <input class="w-100pct p-0_75rem-1rem bd-2px-solid-line br-10px fz-1rem tr-border-color-0_2s ol-none" type="date" id="recurring-end-date-input" onfocus="this.style.borderColor='var(--t-accent)'" onblur="this.style.borderColor='var(--t-line)'">
          </div>

          <!-- 저장 버튼 -->
          <div class="d-flex gap-0_75rem mt-0_5rem">
            <button class="fx-1 p-0_75rem-1_5rem bg-accent c-white bd-none br-10px fz-1rem fwt-600 cur-pointer sh-0-4px-12px-rgba42_38_34_0_15 tr-transform-0_2s_box-shadow-0_2s hover-lift" id="recurring-modal-save">
              <i class="w-18px h-18px mr-0_25rem va--3px" data-lucide="check"></i>
              저장
            </button>
            <button class="p-0_75rem-1_5rem bg-bg2 c-text bd-none br-10px fz-1rem fwt-600 cur-pointer" id="recurring-modal-cancel">
              취소
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  return {
    html,
    onMount: async () => {
      // 이벤트 바인딩 플래그 초기화 (페이지가 다시 렌더링될 때마다)
      recurringEventsBound = false;
      await loadRecurringTasks(profile);
      setupEventHandlers(profile);
    }
  };
}

async function loadRecurringTasks(profile) {
  try {
    // 모든 반복업무 조회
    const { data: tasks, error } = await supabase
      .from('recurring_tasks')
      .select('*')
      .eq('user_id', profile.id)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (error) throw error;

    recurringTasksCache = tasks || [];
    renderRecurringTasks(profile);
  } catch (error) {
    console.error('Error loading recurring tasks:', error);
    toast('반복업무를 불러오는 중 오류가 발생했습니다.');
  }
}

// 캐시된 목록을 현재 탭·보기 방식으로 그린다 (탭·보기 전환은 DB 재조회 없이)
function renderRecurringTasks(profile) {
  const tasksList = document.getElementById('recurring-tasks-list');
  const emptyState = document.getElementById('recurring-empty');
  if (!tasksList) return;

  const today = todayFor(profile);
  const { inProgress, completed } = splitRecurringByStatus(recurringTasksCache, today);
  // 완료 탭은 최근에 끝난 것부터
  completed.sort((a, b) => (b.end_date || '').localeCompare(a.end_date || ''));

  const inProgressCount = document.getElementById('recurring-in-progress-count');
  const completedCount = document.getElementById('recurring-completed-count');
  if (inProgressCount) inProgressCount.textContent = inProgress.length;
  if (completedCount) completedCount.textContent = completed.length;
  updateRecurringTabStyles();
  updateRecurringViewStyles();

  const visible = activeRecurringTab === 'completed' ? completed : inProgress;

  if (visible.length === 0) {
    tasksList.style.display = 'none';
    if (emptyState) emptyState.style.display = 'block';
    const emptyTitle = document.getElementById('recurring-empty-title');
    const emptyDesc = document.getElementById('recurring-empty-desc');
    if (activeRecurringTab === 'completed') {
      if (emptyTitle) emptyTitle.textContent = '완료된 반복업무가 없습니다';
      if (emptyDesc) emptyDesc.textContent = '더 이상 하지 않는 반복업무에서 「완료」를 누르면 여기로 옮겨집니다';
    } else {
      if (emptyTitle) emptyTitle.textContent = '진행중인 반복업무가 없습니다';
      if (emptyDesc) emptyDesc.textContent = '새 반복업무를 추가하여 시작하세요';
    }
    if (window.lucide?.createIcons) window.lucide.createIcons();
    return;
  }

  if (emptyState) emptyState.style.display = 'none';
  const isCompletedTab = activeRecurringTab === 'completed';

  if (recurringViewMode === 'list') {
    tasksList.style.display = 'flex';
    tasksList.style.flexDirection = 'column';
    tasksList.style.gap = '0.5rem';
    tasksList.innerHTML = visible.map(task => renderRecurringTaskRow(task, isCompletedTab)).join('');
  } else {
    tasksList.style.display = 'grid';
    tasksList.style.flexDirection = '';
    tasksList.style.gap = '';
    tasksList.innerHTML = visible.map(task => renderRecurringTaskCard(task, isCompletedTab)).join('');
  }

  if (window.lucide?.createIcons) window.lucide.createIcons();
}

function updateRecurringTabStyles() {
  const tabInProgress = document.getElementById('recurring-tab-in-progress');
  const tabCompleted = document.getElementById('recurring-tab-completed');
  const setStyle = (el, active, activeColor) => {
    if (!el) return;
    el.style.background = active ? activeColor : 'var(--t-bg2)';
    el.style.borderColor = active ? activeColor : 'var(--t-line2)';
    el.style.color = active ? 'var(--t-on-accent)' : 'var(--t-muted)';
    el.setAttribute('aria-selected', active ? 'true' : 'false');
  };
  setStyle(tabInProgress, activeRecurringTab === 'in_progress', 'var(--t-accent)');
  setStyle(tabCompleted, activeRecurringTab === 'completed', 'var(--t-success)');
}

function updateRecurringViewStyles() {
  document.querySelectorAll('.recurring-view-btn').forEach(btn => {
    const active = btn.dataset.view === recurringViewMode;
    btn.style.background = active ? 'var(--t-accent)' : 'var(--t-surface)';
    btn.style.color = active ? 'var(--t-on-accent)' : 'var(--t-muted)';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

// 카드·리스트가 함께 쓰는 표시값
function getRecurringDisplay(task) {
  const categoryLabels = {
    work: 'Work',
    job: 'Job',
    self_dev: 'Growth',
    personal: 'Personal'
  };
  const categoryIcons = {
    work: 'briefcase',
    job: 'clipboard-list',
    self_dev: 'book-open',
    personal: 'home'
  };
  const categoryColors = {
    work: { bg: 'var(--t-cat-work-soft)', border: 'var(--t-cat-work-line)', gradient: 'var(--t-cat-work)' },
    job: { bg: 'var(--t-cat-job-soft)', border: 'var(--t-cat-job-line)', gradient: 'var(--t-cat-job)' },
    self_dev: { bg: 'var(--t-accent2-soft)', border: 'var(--t-accent2-line)', gradient: 'var(--t-accent2)' },
    personal: { bg: 'var(--t-cat-personal-soft)', border: 'var(--t-cat-personal-line)', gradient: 'var(--t-cat-personal)' }
  };
  const config = task.repeat_config || {};
  const repeatTypeLabels = {
    daily: '매일 (월~일)',
    weekdays: '주중 매일 (월~금)',
    weekends: '매주 주말 (토, 일)',
    weekly: `매주 ${getDayOfWeekLabel(config.day_of_week)}`,
    custom_weekly: formatCustomWeeklyLabel(config.days_of_week),
    monthly: `매월 ${config.day_of_month}일`
  };
  return {
    categoryLabel: categoryLabels[task.category] || task.category,
    icon: categoryIcons[task.category] || 'repeat',
    colors: categoryColors[task.category] || categoryColors.work,
    repeatLabel: repeatTypeLabels[task.repeat_type] || task.repeat_type,
    dateRange: `${task.start_date} ~ ${task.end_date || addMonthsStr(task.start_date, 3)}`
  };
}

function addMonthsStr(dateStr, months) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setMonth(d.getMonth() + months);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 리스트 보기의 한 줄
function renderRecurringTaskRow(task, isCompleted) {
  const { categoryLabel, icon, colors, repeatLabel, dateRange } = getRecurringDisplay(task);
  const id = escapeHtml(task.id);
  const actions = isCompleted
    ? `<button class="reactivate-recurring-btn d-flex ai-center gap-0_25rem cur-pointer fwt-600 fs-0" data-task-id="${id}" title="다시 진행" style="border: 1px solid var(--t-line2); background: var(--t-surface); color: var(--t-text); border-radius: 6px; padding: 0.35rem 0.6rem; font-size: 0.8rem;">
         <i class="w-14px h-14px" data-lucide="rotate-ccw"></i>다시 진행
       </button>`
    : `<button class="register-recurring-todos-btn d-flex ai-center cur-pointer fs-0" data-task-id="${id}" title="오늘 할일 등록하기" aria-label="오늘 할일 등록하기" style="border: none; background: var(--t-accent); color: var(--t-on-accent); border-radius: 6px; padding: 0.4rem;">
         <i class="w-16px h-16px" data-lucide="calendar-check"></i>
       </button>
       <button class="complete-recurring-btn d-flex ai-center gap-0_25rem cur-pointer fwt-600 fs-0" data-task-id="${id}" title="완료 — 더 이상 반복하지 않음" style="border: 1px solid var(--t-success); background: var(--t-surface); color: var(--t-success); border-radius: 6px; padding: 0.35rem 0.6rem; font-size: 0.8rem;">
         <i class="w-14px h-14px" data-lucide="check"></i>완료
       </button>`;

  return `
    <div class="recurring-task-row recurring-edit-target d-flex ai-center gap-0_75rem cur-pointer tr-all-0_2s" data-task-id="${id}" title="눌러서 수정" style="background: var(--t-surface); border: 1px solid ${colors.border}; border-left: 4px solid ${colors.gradient}; border-radius: 10px; padding: 0.6rem 0.75rem;${isCompleted ? ' opacity: 0.8;' : ''}">
      <div class="w-28px h-28px br-8px d-flex ai-center jc-center fs-0" style="background: ${colors.gradient};">
        <i class="w-16px h-16px c-white" data-lucide="${icon}"></i>
      </div>
      <div class="fx-1 minw-0">
        <div class="c-text fwt-600 wb-break-word" style="font-size: 0.95rem; line-height: 1.4;${isCompleted ? ' text-decoration: line-through; text-decoration-color: var(--t-muted2);' : ''}">${escapeHtml(task.title)}</div>
        <div class="d-flex ai-center fwrap-wrap c-muted" style="gap: 0.25rem 0.75rem; font-size: 0.75rem; margin-top: 0.15rem;">
          <span class="fwt-600" style="color: ${colors.gradient};">${escapeHtml(categoryLabel)}</span>
          <span class="d-inline-flex ai-center gap-0_25rem"><i class="w-12px h-12px" data-lucide="repeat"></i>${escapeHtml(repeatLabel)}</span>
          <span class="d-inline-flex ai-center gap-0_25rem"><i class="w-12px h-12px" data-lucide="calendar"></i>${escapeHtml(dateRange)}</span>
        </div>
      </div>
      <div class="d-flex ai-center gap-0_25rem fs-0">
        ${actions}
        <button class="delete-recurring-btn bg-transparent bd-none c-danger cur-pointer p-0_25rem fs-0" data-task-id="${id}" title="삭제" aria-label="삭제">
          <i class="w-16px h-16px" data-lucide="trash-2"></i>
        </button>
      </div>
    </div>
  `;
}

function renderRecurringTaskCard(task, isCompleted = false) {
  const { categoryLabel, colors, icon, repeatLabel, dateRange } = getRecurringDisplay(task);
  const id = escapeHtml(task.id);

  // 진행중: 「오늘 할일 등록하기」 + 「완료」 / 완료: 「다시 진행」
  const footerButtons = isCompleted
    ? `<button class="reactivate-recurring-btn w-100pct p-0_75rem br-8px fwt-600 cur-pointer tr-all-0_2s" data-task-id="${id}" style="border: 2px solid var(--t-line2); background: var(--t-surface); color: var(--t-text);">
          <i class="w-18px h-18px mr-0_5rem" data-lucide="rotate-ccw"></i>
          다시 진행
        </button>`
    : `<div class="d-flex gap-0_5rem">
          <button class="register-recurring-todos-btn fx-1 p-0_75rem bg-accent c-white bd-none br-8px fwt-600 cur-pointer sh-0-2px-8px-rgba42_38_34_0_15 tr-transform-0_2s_box-shadow-0_2s hover-lift-sm" data-task-id="${id}">
            <i class="w-18px h-18px mr-0_5rem" data-lucide="calendar-check"></i>
            오늘 할일 등록하기
          </button>
          <button class="complete-recurring-btn p-0_75rem br-8px fwt-600 cur-pointer tr-all-0_2s fs-0" data-task-id="${id}" title="완료 — 더 이상 반복하지 않음" style="border: 2px solid var(--t-success); background: var(--t-surface); color: var(--t-success);">
            <i class="w-18px h-18px mr-0_25rem" data-lucide="check"></i>
            완료
          </button>
        </div>`;

  return `
    <div class="recurring-task-card recurring-edit-target br-12px p-1rem tr-all-0_2s sh-0-2px-8px-rgba42_38_34_0_08 d-flex fd-column cur-pointer" data-task-id="${id}" title="눌러서 수정" style="background: ${colors.bg}; border: 2px solid ${colors.border};${isCompleted ? ' opacity: 0.85;' : ''}">
      <div class="d-flex ai-start gap-0_75rem mb-0_75rem">
        <div class="w-36px h-36px br-10px d-flex ai-center jc-center fs-0" style="background: ${colors.gradient};">
          <i class="w-20px h-20px c-white" data-lucide="${icon}"></i>
        </div>
        <div class="fx-1 minw-0">
          <h4 class="c-text fz-1rem fwt-600 m-0-0-0_5rem-0 lh-1_4 wb-break-word"${isCompleted ? ' style="text-decoration: line-through; text-decoration-color: var(--t-muted2);"' : ''}>${escapeHtml(task.title)}</h4>
          <div class="d-flex ai-center gap-0_5rem fwrap-wrap">
            <span class="fz-0_75rem p-0_125rem-0_5rem c-white br-999px fwt-500" style="background: ${colors.gradient};">${escapeHtml(categoryLabel)}</span>
            ${isCompleted ? '<span class="fz-0_75rem p-0_125rem-0_5rem br-999px fwt-600" style="background: var(--t-success); color: var(--t-on-accent);">완료</span>' : ''}
          </div>
        </div>
        <button class="delete-recurring-btn bg-transparent bd-none c-danger cur-pointer p-0_25rem fs-0" data-task-id="${id}" title="삭제" aria-label="삭제">
          <i class="w-16px h-16px" data-lucide="trash-2"></i>
        </button>
      </div>
      
      <div class="mt-auto pt-0_75rem" style="border-top: 1px dashed ${colors.border};">
        <div class="mb-0_75rem">
          <div class="fz-0_75rem c-muted mb-0_25rem d-flex ai-center gap-0_25rem">
            <i class="w-12px h-12px" data-lucide="repeat"></i>
            <span>${escapeHtml(repeatLabel)}</span>
          </div>
          <div class="fz-0_75rem c-muted d-flex ai-center gap-0_25rem">
            <i class="w-12px h-12px" data-lucide="calendar"></i>
            <span>${escapeHtml(dateRange)}</span>
          </div>
        </div>
        ${footerButtons}
      </div>
    </div>
  `;
}

function getDayOfWeekLabel(dayOfWeek) {
  const days = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
  return days[dayOfWeek] || '알 수 없음';
}

function formatCustomWeeklyLabel(daysOfWeek) {
  if (!daysOfWeek || !Array.isArray(daysOfWeek) || daysOfWeek.length === 0) {
    return '요일 미선택';
  }
  const dayLabels = ['일', '월', '화', '수', '목', '금', '토'];
  // 0~6 범위 검증 및 중복 제거
  const validDays = [...new Set(daysOfWeek.filter(d => d >= 0 && d <= 6))];
  if (validDays.length === 0) return '요일 미선택';
  // 요일 순서대로 정렬 (일요일부터)
  validDays.sort((a, b) => a - b);
  return '매주 ' + validDays.map(d => dayLabels[d]).join(', ');
}

function setupEventHandlers(profile) {
  // 반복업무 추가 버튼
  const addBtn = document.getElementById('add-recurring-btn');
  if (addBtn) {
    const newAddBtn = addBtn.cloneNode(true);
    addBtn.parentNode.replaceChild(newAddBtn, addBtn);
    newAddBtn.addEventListener('click', () => {
      if (window.openRecurringModal) {
        window.openRecurringModal(null, profile);
      } else {
        console.error('openRecurringModal function not found');
        toast('추가 기능을 불러오는 중 오류가 발생했습니다. 페이지를 새로고침해주세요.');
      }
    });
  }

  // 반복 주기 선택에 따른 UI 변경
  const repeatTypeInput = document.getElementById('recurring-repeat-type-input');
  if (repeatTypeInput) {
    const newInput = repeatTypeInput.cloneNode(true);
    repeatTypeInput.parentNode.replaceChild(newInput, repeatTypeInput);
    newInput.addEventListener('change', () => {
      const weeklyConfig = document.getElementById('recurring-weekly-config');
      const customWeeklyConfig = document.getElementById('recurring-custom-weekly-config');
      const monthlyConfig = document.getElementById('recurring-monthly-config');
      
      if (newInput.value === 'weekly') {
        if (weeklyConfig) weeklyConfig.style.display = 'block';
        if (customWeeklyConfig) customWeeklyConfig.style.display = 'none';
        if (monthlyConfig) monthlyConfig.style.display = 'none';
      } else if (newInput.value === 'custom_weekly') {
        if (weeklyConfig) weeklyConfig.style.display = 'none';
        if (customWeeklyConfig) customWeeklyConfig.style.display = 'block';
        if (monthlyConfig) monthlyConfig.style.display = 'none';
      } else if (newInput.value === 'monthly') {
        if (weeklyConfig) weeklyConfig.style.display = 'none';
        if (customWeeklyConfig) customWeeklyConfig.style.display = 'none';
        if (monthlyConfig) monthlyConfig.style.display = 'block';
      } else {
        if (weeklyConfig) weeklyConfig.style.display = 'none';
        if (customWeeklyConfig) customWeeklyConfig.style.display = 'none';
        if (monthlyConfig) monthlyConfig.style.display = 'none';
      }
    });
  }

  // 이벤트 위임: 반복업무 카드 내부 버튼들
  // 기존 이벤트 리스너 제거 (중복 방지)
  if (recurringEventHandler) {
    document.removeEventListener('click', recurringEventHandler);
    recurringEventHandler = null;
  }
  
  recurringEventsBound = true;

  // 이벤트 핸들러 함수 정의
  recurringEventHandler = async (e) => {
    // 반복업무 화면 밖의 클릭은 무시 (문서 전체에 걸린 위임 핸들러)
    if (!e.target.closest('#recurring-content')) return;

    // 진행중/완료 탭
    const tabBtn = e.target.closest('.recurring-tab');
    if (tabBtn) {
      activeRecurringTab = tabBtn.dataset.tab === 'completed' ? 'completed' : 'in_progress';
      renderRecurringTasks(profile);
      return;
    }

    // 보기 방식 (카드/리스트) — 이 기기에 기억
    const viewBtn = e.target.closest('.recurring-view-btn');
    if (viewBtn) {
      recurringViewMode = normalizeRecurringViewMode(viewBtn.dataset.view);
      try { localStorage.setItem(RECURRING_VIEW_STORAGE_KEY, recurringViewMode); } catch { /* 사생활 모드 등 */ }
      renderRecurringTasks(profile);
      return;
    }

    // 반복업무 삭제 버튼
    if (e.target.closest('.delete-recurring-btn')) {
      const btn = e.target.closest('.delete-recurring-btn');
      const taskId = btn.dataset.taskId;
      if (await confirmDialog('연결된 할일(지난 기록 포함)도 함께 삭제됩니다. 더 이상 하지 않는 일이라면 「완료」를 누르세요 — 지난 기록이 남습니다.', { title: '이 반복업무를 삭제할까요?', confirmText: '삭제', danger: true })) {
        await deleteRecurringTask(taskId, profile);
      }
      return;
    }

    // 완료 — 오늘로 종료, 내일 이후 미완료 할일 정리
    if (e.target.closest('.complete-recurring-btn')) {
      const btn = e.target.closest('.complete-recurring-btn');
      if (await confirmDialog('오늘까지의 기록은 그대로 남고, 내일부터 미리 등록돼 있던 미완료 할일만 정리됩니다. 완료 탭에서 언제든 다시 진행할 수 있습니다.', { title: '이 반복업무를 완료할까요?', confirmText: '완료' })) {
        await completeRecurringTask(btn.dataset.taskId, profile);
      }
      return;
    }

    // 다시 진행 — 완료 탭에서 진행중으로
    if (e.target.closest('.reactivate-recurring-btn')) {
      const btn = e.target.closest('.reactivate-recurring-btn');
      await reactivateRecurringTask(btn.dataset.taskId, profile);
      return;
    }

    // 오늘 할일 등록 버튼
    if (e.target.closest('.register-recurring-todos-btn')) {
      const btn = e.target.closest('.register-recurring-todos-btn');
      const taskId = btn.dataset.taskId;
      // 중복 실행 방지
      if (!registeringRecurringTasks) {
        await registerRecurringTaskToTodos(taskId, profile);
      }
      return;
    }

    // 카드·줄 본문을 누르면 수정
    const editTarget = e.target.closest('.recurring-edit-target');
    if (editTarget && window.openRecurringModal) {
      window.openRecurringModal(editTarget.dataset.taskId, profile);
    }
  };
  
  // 이벤트 리스너 등록
  document.addEventListener('click', recurringEventHandler);

  // 모달 이벤트
  setupRecurringModalEvents(profile);
}

function setupRecurringModalEvents(profile) {
  const modal = document.getElementById('recurring-modal');
  const closeBtn = document.getElementById('recurring-modal-close');
  const cancelBtn = document.getElementById('recurring-modal-cancel');
  const saveBtn = document.getElementById('recurring-modal-save');
  const categoryInput = document.getElementById('recurring-category-input');
  const titleInput = document.getElementById('recurring-title-input');
  const repeatTypeInput = document.getElementById('recurring-repeat-type-input');
  const weeklyDayInput = document.getElementById('recurring-weekly-day-input');
  const monthlyDayInput = document.getElementById('recurring-monthly-day-input');
  const startDateInput = document.getElementById('recurring-start-date-input');
  const endDateInput = document.getElementById('recurring-end-date-input');

  let currentTaskId = null;

  const closeModal = () => {
    if (modal) modal.style.display = 'none';
    currentTaskId = null;
    if (titleInput) titleInput.value = '';
    if (categoryInput) categoryInput.value = 'work';
    if (repeatTypeInput) repeatTypeInput.value = 'weekdays';
    if (weeklyDayInput) weeklyDayInput.value = '1';
    if (monthlyDayInput) monthlyDayInput.value = '1';
    if (startDateInput) startDateInput.value = '';
    if (endDateInput) endDateInput.value = '';
    
    // 체크박스 초기화
    const checkboxes = document.querySelectorAll('.recurring-day-checkbox');
    checkboxes.forEach(cb => cb.checked = false);
    
    // 설정 UI 숨기기
    const weeklyConfig = document.getElementById('recurring-weekly-config');
    const customWeeklyConfig = document.getElementById('recurring-custom-weekly-config');
    const monthlyConfig = document.getElementById('recurring-monthly-config');
    if (weeklyConfig) weeklyConfig.style.display = 'none';
    if (customWeeklyConfig) customWeeklyConfig.style.display = 'none';
    if (monthlyConfig) monthlyConfig.style.display = 'none';
  };

  if (closeBtn) closeBtn.onclick = closeModal;
  if (cancelBtn) cancelBtn.onclick = closeModal;
  
  // 모달 배경 클릭 시 닫기
  if (modal) {
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };
  }

  if (saveBtn) {
    saveBtn.onclick = async () => {
      if (!titleInput || !titleInput.value.trim()) {
        toast('할일을 입력해주세요.');
        titleInput?.focus();
        return;
      }

      if (!startDateInput || !startDateInput.value) {
        toast('시작일을 선택해주세요.');
        startDateInput?.focus();
        return;
      }

      // 반복 설정 구성
      let repeatConfig = {};
      if (repeatTypeInput.value === 'weekly') {
        if (!weeklyDayInput || !weeklyDayInput.value) {
          toast('요일을 선택해주세요.');
          return;
        }
        repeatConfig = { day_of_week: parseInt(weeklyDayInput.value) };
      } else if (repeatTypeInput.value === 'custom_weekly') {
        // 체크박스에서 선택된 요일 수집
        const checkboxes = document.querySelectorAll('.recurring-day-checkbox:checked');
        const selectedDays = Array.from(checkboxes).map(cb => parseInt(cb.value));
        
        // 검증: 최소 1개 선택
        if (selectedDays.length === 0) {
          toast('최소 1개 이상의 요일을 선택해주세요.');
          return;
        }
        
        // 검증: 0~6 범위 체크 및 중복 제거
        const validDays = [...new Set(selectedDays.filter(d => d >= 0 && d <= 6))];
        if (validDays.length === 0) {
          toast('올바른 요일을 선택해주세요.');
          return;
        }
        
        // 요일 순서대로 정렬
        validDays.sort((a, b) => a - b);
        repeatConfig = { days_of_week: validDays };
      } else if (repeatTypeInput.value === 'monthly') {
        if (!monthlyDayInput || !monthlyDayInput.value || parseInt(monthlyDayInput.value) < 1 || parseInt(monthlyDayInput.value) > 31) {
          toast('날짜를 1~31 사이로 입력해주세요.');
          return;
        }
        repeatConfig = { day_of_month: parseInt(monthlyDayInput.value) };
      }

      try {
        const taskData = {
          user_id: profile.id,
          category: categoryInput.value,
          title: titleInput.value.trim(),
          repeat_type: repeatTypeInput.value,
          repeat_config: repeatConfig,
          start_date: startDateInput.value,
          end_date: endDateInput.value || null
        };

        if (currentTaskId) {
          // 수정
          const { error } = await supabase
            .from('recurring_tasks')
            .update(taskData)
            .eq('id', currentTaskId);

          if (error) throw error;

          // 이미 등록해 둔 할일과 맞춘다 (오늘 이후 미완료만 — 지난 기록·완료한 할일은 건드리지 않음)
          await syncRecurringTodosAfterEdit(currentTaskId, taskData, profile);
        } else {
          // 추가
          const { error } = await supabase
            .from('recurring_tasks')
            .insert(taskData);

          if (error) throw error;
        }

        closeModal();
        await loadRecurringTasks(profile);
      } catch (error) {
        console.error('Error saving recurring task:', error);
        toast('반복업무 저장 중 오류가 발생했습니다.');
      }
    };
  }

  window.openRecurringModal = async (taskId, prof) => {
    currentTaskId = taskId;
    if (modal) modal.style.display = 'flex';
    filterAreaSelect(categoryInput); // 꺼 둔 할일 영역은 새로 고를 수 없게(수정이면 아래에서 원래 값을 살린다)

    if (taskId) {
      // 수정 모드
      const titleEl = document.getElementById('recurring-modal-title');
      if (titleEl) titleEl.textContent = '반복업무 수정';
      
      const { data: task, error } = await supabase
        .from('recurring_tasks')
        .select('*')
        .eq('id', taskId)
        .single();

      if (!error && task) {
        if (categoryInput) { filterAreaSelect(categoryInput, task.category); categoryInput.value = task.category; }
        if (titleInput) titleInput.value = task.title;
        if (repeatTypeInput) {
          repeatTypeInput.value = task.repeat_type;
          // 반복 주기 변경 이벤트 트리거
          repeatTypeInput.dispatchEvent(new Event('change'));
        }
        if (weeklyDayInput && task.repeat_config.day_of_week !== undefined) {
          weeklyDayInput.value = task.repeat_config.day_of_week.toString();
        }
        // custom_weekly 체크박스 설정
        if (task.repeat_type === 'custom_weekly' && task.repeat_config.days_of_week) {
          const daysOfWeek = task.repeat_config.days_of_week;
          const checkboxes = document.querySelectorAll('.recurring-day-checkbox');
          checkboxes.forEach(cb => {
            cb.checked = daysOfWeek.includes(parseInt(cb.value));
          });
        }
        if (monthlyDayInput && task.repeat_config.day_of_month !== undefined) {
          monthlyDayInput.value = task.repeat_config.day_of_month.toString();
        }
        if (startDateInput) startDateInput.value = task.start_date;
        if (endDateInput) endDateInput.value = task.end_date || '';
      }
    } else {
      // 추가 모드
      const titleEl = document.getElementById('recurring-modal-title');
      if (titleEl) titleEl.textContent = '반복업무 추가';
      
      // 오늘 날짜를 기본 시작일로 설정
      const today = getToday(prof.timezone || 'Asia/Seoul');
      if (startDateInput) startDateInput.value = today;
    }

    if (window.lucide?.createIcons) window.lucide.createIcons();
    
    // 입력 필드에 포커스
    setTimeout(() => titleInput?.focus(), 100);
  };
}

async function deleteRecurringTask(taskId, profile) {
  try {
    // 연결된 todos를 soft delete
    await supabase
      .from('todos')
      .update({ deleted_at: new Date().toISOString() })
      .eq('recurring_task_id', taskId)
      .is('deleted_at', null);

    // 반복업무 soft delete
    const { error } = await supabase
      .from('recurring_tasks')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', taskId);

    if (error) throw error;
    await loadRecurringTasks(profile);
  } catch (error) {
    console.error('Error deleting recurring task:', error);
    toast('반복업무 삭제 중 오류가 발생했습니다.');
  }
}

// 반복업무 완료: 종료일을 오늘로 넣고, 미리 등록해 둔 내일 이후의 미완료 할일만 정리한다.
// 지난 기록·오늘 할일·완료한 할일은 남는다 (삭제와 달리 실적이 사라지지 않는다).
async function completeRecurringTask(taskId, profile) {
  const today = todayFor(profile);
  try {
    const { error } = await supabase
      .from('recurring_tasks')
      .update({ end_date: today })
      .eq('id', taskId);
    if (error) throw error;

    const { error: todoError } = await supabase
      .from('todos')
      .update({ deleted_at: new Date().toISOString() })
      .eq('recurring_task_id', taskId)
      .eq('is_done', false)
      .gt('date', today)
      .is('deleted_at', null);
    if (todoError) throw todoError;

    toast('반복업무를 완료했습니다. 완료 탭에서 볼 수 있습니다.');
    await loadRecurringTasks(profile);
  } catch (error) {
    console.error('Error completing recurring task:', error);
    toast('반복업무 완료 처리 중 오류가 발생했습니다.');
  }
}

// 다시 진행: 오늘부터 새로 시작한다 (종료일 비움).
// 시작일을 오늘로 옮기는 이유 — 옛 시작일을 두면 「오늘 할일 등록하기」가 완료 이후 빈 기간까지 지난 할일로 채운다.
async function reactivateRecurringTask(taskId, profile) {
  const today = todayFor(profile);
  try {
    const { error } = await supabase
      .from('recurring_tasks')
      .update({ start_date: today, end_date: null })
      .eq('id', taskId);
    if (error) throw error;

    activeRecurringTab = 'in_progress';
    toast('다시 진행합니다. 「오늘 할일 등록하기」를 누르면 할일이 다시 등록됩니다.');
    await loadRecurringTasks(profile);
  } catch (error) {
    console.error('Error reactivating recurring task:', error);
    toast('다시 진행 처리 중 오류가 발생했습니다.');
  }
}

// 수정 후 이미 등록해 둔 할일 맞추기 — 오늘 이후의 미완료 할일만 대상
//  · 제목·카테고리 변경 → 반영
//  · 종료일 단축·반복 주기 변경 → 더 이상 해당하지 않는 내일 이후 할일 정리
async function syncRecurringTodosAfterEdit(taskId, taskData, profile) {
  const today = todayFor(profile);
  try {
    await supabase
      .from('todos')
      .update({ title: taskData.title, category: taskData.category })
      .eq('recurring_task_id', taskId)
      .eq('is_done', false)
      .gte('date', today)
      .is('deleted_at', null);

    const { data: futureTodos, error } = await supabase
      .from('todos')
      .select('id, date')
      .eq('recurring_task_id', taskId)
      .eq('is_done', false)
      .gt('date', today)
      .is('deleted_at', null);
    if (error) throw error;

    const staleIds = (futureTodos || [])
      .filter(todo => !shouldCreateTodoToday(taskData, todo.date))
      .map(todo => todo.id);
    if (staleIds.length > 0) {
      await supabase
        .from('todos')
        .update({ deleted_at: new Date().toISOString() })
        .in('id', staleIds);
    }
  } catch (error) {
    // 반복업무 자체는 저장됐다 — 할일 동기화만 실패
    console.error('Error syncing recurring todos:', error);
    toast('반복업무는 저장됐지만 등록된 할일을 맞추는 중 오류가 발생했습니다.');
  }
}

// 반복 주기 계산 함수
function shouldCreateTodoToday(recurringTask, today) {
  const { repeat_type, repeat_config, start_date, end_date } = recurringTask;
  
  // 시작일 체크
  if (start_date && today < start_date) return false;
  
  // 종료일 체크
  if (end_date && today > end_date) return false;
  
  // 반복 주기별 체크
  switch (repeat_type) {
    case 'daily':
      // 매일 (월~일) - 모든 요일
      return true;
    
    case 'weekdays':
      // 월~금 체크
      const dayOfWeek = new Date(today + 'T00:00:00').getDay();
      return dayOfWeek >= 1 && dayOfWeek <= 5; // 월요일(1) ~ 금요일(5)
    
    case 'weekends':
      // 토, 일 체크
      const dayOfWeekWeekends = new Date(today + 'T00:00:00').getDay();
      return dayOfWeekWeekends === 0 || dayOfWeekWeekends === 6; // 일요일(0) 또는 토요일(6)
    
    case 'weekly':
      // 특정 요일 체크
      const targetDay = repeat_config.day_of_week; // 0=일요일, 1=월요일, ...
      return new Date(today + 'T00:00:00').getDay() === targetDay;
    
    case 'custom_weekly':
      // 여러 요일 선택 체크 (NEW!)
      const daysOfWeek = repeat_config.days_of_week || []; // [1,3,5] 형식
      if (!Array.isArray(daysOfWeek) || daysOfWeek.length === 0) return false;
      const currentDay = new Date(today + 'T00:00:00').getDay();
      return daysOfWeek.includes(currentDay);
    
    case 'monthly':
      // 특정 날짜 체크
      const targetDate = repeat_config.day_of_month;
      return new Date(today + 'T00:00:00').getDate() === targetDate;
    
    default:
      return false;
  }
}

// 날짜 범위 내의 모든 날짜를 순회하는 함수
function* iterateDates(startDate, endDate) {
  const start = new Date(startDate + 'T00:00:00');
  const end = new Date(endDate + 'T00:00:00');
  const current = new Date(start);
  
  while (current <= end) {
    const year = current.getFullYear();
    const month = String(current.getMonth() + 1).padStart(2, '0');
    const day = String(current.getDate()).padStart(2, '0');
    yield `${year}-${month}-${day}`;
    current.setDate(current.getDate() + 1);
  }
}

async function registerRecurringTaskToTodos(taskId, profile) {
  // 동시 실행 방지
  if (registeringRecurringTasks) {
    console.log('이미 등록 중입니다. 잠시 후 다시 시도해주세요.');
    return;
  }
  
  registeringRecurringTasks = true;
  
  try {
    // 반복업무 정보 조회
    const { data: recurringTask, error: taskError } = await supabase
      .from('recurring_tasks')
      .select('*')
      .eq('id', taskId)
      .single();

    if (taskError) throw taskError;

    // 시작일과 종료일 설정
    const startDate = recurringTask.start_date;
    let endDate;
    if (recurringTask.end_date) {
      endDate = recurringTask.end_date;
    } else {
      // 종료일이 없으면 시작일 기준 3개월 후까지
      const start = new Date(startDate + 'T00:00:00');
      const threeMonthsLater = new Date(start);
      threeMonthsLater.setMonth(threeMonthsLater.getMonth() + 3);
      const year = threeMonthsLater.getFullYear();
      const month = String(threeMonthsLater.getMonth() + 1).padStart(2, '0');
      const day = String(threeMonthsLater.getDate()).padStart(2, '0');
      endDate = `${year}-${month}-${day}`;
    }

    // 시작일부터 종료일까지 모든 날짜를 순회하며 할일 생성
    const todosToInsert = [];
    const datesToCheck = [];
    
    // 먼저 모든 날짜를 수집
    for (const date of iterateDates(startDate, endDate)) {
      // 해당 날짜에 할일을 생성해야 하는지 확인
      if (!shouldCreateTodoToday(recurringTask, date)) {
        continue; // 해당 날짜는 스킵
      }
      datesToCheck.push(date);
    }
    
    if (datesToCheck.length === 0) {
      toast('등록할 할일이 없습니다. 해당 날짜가 없습니다.');
      return;
    }
    
    // 이미 등록된 할일 조회 (중복 체크용) - 한 번에 조회
    const { data: existingTodos, error: existingError } = await supabase
      .from('todos')
      .select('date')
      .eq('recurring_task_id', taskId)
      .in('date', datesToCheck)
      .is('deleted_at', null);

    if (existingError) throw existingError;

    const existingDates = new Set(existingTodos?.map(t => t.date) || []);

    // 중복되지 않는 날짜만 등록할 목록에 추가
    for (const date of datesToCheck) {
      // 이미 등록된 할일인지 확인
      if (existingDates.has(date)) {
        continue; // 이미 등록되어 있으면 스킵
      }

      // 등록할 할일 목록에 추가
      todosToInsert.push({
        user_id: profile.id,
        date: date,
        category: recurringTask.category,
        title: recurringTask.title,
        recurring_task_id: taskId,
        is_done: false
      });
    }

    if (todosToInsert.length === 0) {
      toast('등록할 할일이 없습니다. 모든 날짜에 이미 등록되어 있거나 해당 날짜가 없습니다.');
      return;
    }

    // todos에 일괄 등록
    const { error: insertError } = await supabase
      .from('todos')
      .insert(todosToInsert);

    if (insertError) throw insertError;

    toast(`${todosToInsert.length}개의 할일이 등록되었습니다.`);
    await loadRecurringTasks(profile);
  } catch (error) {
    console.error('Error registering recurring task:', error);
    toast('할일 등록 중 오류가 발생했습니다.');
  } finally {
    // 플래그 해제
    registeringRecurringTasks = false;
  }
}

