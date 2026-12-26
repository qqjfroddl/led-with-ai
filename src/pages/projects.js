import { groupByCategory } from '../utils/collectionFormat.js';
import { sortProjects, planProjectMove, planProjectStep } from '../utils/projectOrder.js';
import { setupProjectDrag } from '../utils/projectDrag.js';
import { toast } from '../utils/toast.js';
import { confirmDialog } from '../utils/confirm.js';
import { supabase } from '../config/supabase.js';
import { getCurrentProfile } from '../utils/auth.js';
import { getToday, getDDay } from '../utils/date.js';
import { escapeHtml } from '../utils/reflectionMarkdown.js';
import { PROJECT_VIEW_STORAGE_KEY, readViewMode, saveViewMode } from '../utils/listViewMode.js';

// 동기화 플래그 (무한 루프 방지)
let syncingTodo = false;
let syncingProjectTask = false;

// 할일 등록 중 플래그 (동시 실행 방지)
let registeringProjectTasks = false;

// 이벤트 리스너 중복 등록 방지 플래그
let projectEventsBound = false;
let projectEventHandler = null; // 이벤트 핸들러 참조 저장

// 수정 모드 관리
let editingProjectTaskId = null;

// 현재 활성 탭 (in_progress / completed)
let activeProjectTab = 'in_progress';

// 보기 방식 (card / list) — 기기별로 기억
let projectViewMode = readViewMode(PROJECT_VIEW_STORAGE_KEY);

// 현재 펼쳐진 프로젝트 ID
let expandedProjectId = null;

// 화면에 보이는 프로젝트(정렬된 것)와 순서 저장 중 여부
let shownProjects = [];
let movingProject = false;

export async function renderProjects() {
  const profile = await getCurrentProfile();
  if (!profile) {
    return '<div class="error">로그인이 필요합니다.</div>';
  }

  const html = `
    <div class="card">
      <div class="card-header">
        <div class="d-flex ai-center gap-0_75rem">
          <div class="w-40px h-40px d-flex ai-center jc-center">
            <i class="w-24px h-24px sw-2_5" data-lucide="folder-kanban"></i>
          </div>
          <div class="fx-1">
            <div class="card-title m-0">프로젝트</div>
            <p class="c-muted fz-0_9rem m-0_25rem-0-0-0">카드를 누르면 할일이 펼쳐집니다. 왼쪽 손잡이를 끌면 순서와 영역을 바꿀 수 있습니다</p>
          </div>
          <button id="add-project-btn" class="btn btn-primary p-0_5rem-1rem fz-0_9rem">
            <i class="w-16px h-16px" data-lucide="plus"></i>
            추가
          </button>
        </div>
      </div>

      <div class="d-block" id="projects-content">
        <!-- 진행중/완료 탭 + 보기 방식 (공용 스타일: styles/collection.css) -->
        <div class="lc-bar" id="projects-tabs">
          <div class="lc-tabs" role="tablist" aria-label="프로젝트 상태">
            <button id="tab-in-progress" class="project-tab lc-tab" role="tab" data-tab="in_progress" aria-selected="true">
              진행중 <span class="lc-count" id="in-progress-count">0</span>
            </button>
            <button id="tab-completed" class="project-tab lc-tab" role="tab" data-tab="completed" aria-selected="false">
              완료 <span class="lc-count" id="completed-count">0</span>
            </button>
          </div>
          <div class="lc-seg" role="group" aria-label="보기 방식">
            <button class="project-view-btn" data-view="card" title="카드로 보기" aria-pressed="true">
              <i data-lucide="layout-grid"></i><span class="lc-seg-label">카드</span>
            </button>
            <button class="project-view-btn" data-view="list" title="리스트로 보기" aria-pressed="false">
              <i data-lucide="list"></i><span class="lc-seg-label">리스트</span>
            </button>
          </div>
        </div>

        <!-- 프로젝트 목록 (카드: lc-board / 리스트: lc-stack, 영역별 묶음) -->
        <div class="lc-board" id="projects-grid" style="--lc-col: 280px;"></div>

        <!-- 빈 상태 -->
        <div class="lc-empty d-none" id="projects-empty">
          <i data-lucide="folder-x"></i>
          <p class="lc-empty-title" id="projects-empty-title">진행중인 프로젝트가 없습니다</p>
          <p class="lc-empty-desc" id="projects-empty-desc">새 프로젝트를 추가하여 시작하세요</p>
        </div>

        <!-- 선택한 프로젝트 상세 -->
        <div class="d-none mt-1rem" id="project-detail"></div>
      </div>
    </div>

    <!-- 프로젝트 추가/수정 모달 (심플 버전) -->
    <div class="pos-fixed t-0 l-0 r-0 b-0 bg-rgba42_38_34_0_5 z-1000 d-none ai-center jc-center" id="project-modal">
      <div class="bg-surface br-16px p-1_5rem w-90pct maxw-520px sh-0-20px-60px-rgba42_38_34_0_3">
        <div class="d-flex ai-center jc-space-between mb-1_25rem">
          <h3 class="m-0 fz-1_25rem fwt-700 c-text" id="project-modal-title">프로젝트 추가</h3>
          <button class="bg-transparent bd-none p-0_25rem cur-pointer c-muted2 tr-color-0_2s" id="project-modal-close">
            <i class="w-24px h-24px" data-lucide="x"></i>
          </button>
        </div>
        
        <div class="d-flex gap-0_75rem ai-center fwrap-wrap">
          <input class="fx-1 minw-180px p-0_75rem-1rem bd-2px-solid-line br-10px fz-1rem tr-border-color-0_2s ol-none" type="text" id="project-name-input" placeholder="프로젝트 이름" onfocus="this.style.borderColor='var(--t-accent)'" onblur="this.style.borderColor='var(--t-line)'">
          <select class="p-0_75rem-1rem bd-2px-solid-line br-10px fz-0_95rem bg-surface cur-pointer minw-120px" id="project-category-input">
            <option value="work_finance">업무/재정</option>
            <option value="relationship">가족/관계</option>
            <option value="self_dev">자기계발</option>
          </select>
          <button class="p-0_75rem-1_5rem bg-accent c-white bd-none br-10px fz-1rem fwt-600 cur-pointer ws-nowrap sh-0-4px-12px-rgba42_38_34_0_15 tr-transform-0_2s_box-shadow-0_2s hover-lift" id="project-modal-save">
            <i class="w-18px h-18px mr-0_25rem va--3px" data-lucide="check"></i>
            저장
          </button>
        </div>
        <button class="d-none" id="project-modal-cancel"></button>
      </div>
    </div>

    <!-- 프로젝트 할일 날짜 선택 모달 -->
    <div id="project-task-date-overlay" class="date-overlay hidden">
      <div id="project-task-date-modal" class="date-modal">
        <div class="date-modal-header">
          <span>마감날짜 선택</span>
          <button id="project-task-date-close" class="date-close-btn">
            <i data-lucide="x"></i>
          </button>
        </div>
        <div class="date-modal-body">
          <input type="text" id="project-task-date-calendar-input" readonly />
        </div>
        <div class="date-modal-footer">
          <button id="project-task-date-today-modal" class="btn btn-secondary">
            <i data-lucide="sun"></i>
            오늘
          </button>
          <button id="project-task-date-close-footer" class="btn btn-primary">닫기</button>
        </div>
      </div>
    </div>
  `;

  return {
    html,
    onMount: async () => {
      // 이벤트 바인딩 플래그 초기화 (페이지가 다시 렌더링될 때마다)
      projectEventsBound = false;
      await loadProjects(profile);
      setupEventHandlers(profile);
    }
  };
}

async function loadProjects(profile) {
  try {
    // 모든 프로젝트 조회
    const { data: projects, error } = await supabase
      .from('projects')
      .select('*')
      .eq('user_id', profile.id)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (error) throw error;

    // 각 프로젝트의 할일 통계 조회
    const projectsWithStats = await Promise.all(
      (projects || []).map(async (project) => {
        const { data: tasks } = await supabase
          .from('project_tasks')
          .select('id, is_done, due_date')
          .eq('project_id', project.id)
          .is('deleted_at', null);

        const tasksList = tasks || [];
        const totalCount = tasksList.length;
        const completedCount = tasksList.filter(t => t.is_done).length;
        const isCompleted = totalCount > 0 && completedCount === totalCount;

        return {
          ...project,
          totalCount,
          completedCount,
          isCompleted
        };
      })
    );

    // 진행중/완료 분류
    const inProgressProjects = sortProjects(projectsWithStats).filter(p => !p.isCompleted);
    const completedProjects = sortProjects(projectsWithStats).filter(p => p.isCompleted);

    // 카운트 업데이트
    const inProgressCountEl = document.getElementById('in-progress-count');
    const completedCountEl = document.getElementById('completed-count');
    if (inProgressCountEl) inProgressCountEl.textContent = inProgressProjects.length;
    if (completedCountEl) completedCountEl.textContent = completedProjects.length;

    // 현재 탭에 따라 표시할 프로젝트 결정
    const projectsToShow = activeProjectTab === 'in_progress' ? inProgressProjects : completedProjects;

    shownProjects = projectsToShow;

    const projectsGrid = document.getElementById('projects-grid');
    const projectsEmpty = document.getElementById('projects-empty');
    const emptyTitle = document.getElementById('projects-empty-title');
    const emptyDesc = document.getElementById('projects-empty-desc');

    if (projectsToShow.length === 0) {
      if (projectsGrid) projectsGrid.style.display = 'none';
      if (projectsEmpty) projectsEmpty.style.display = 'block';
      if (emptyTitle) {
        emptyTitle.textContent = activeProjectTab === 'in_progress' 
          ? '진행중인 프로젝트가 없습니다' 
          : '완료된 프로젝트가 없습니다';
      }
      if (emptyDesc) {
        emptyDesc.textContent = activeProjectTab === 'in_progress'
          ? '새 프로젝트를 추가하여 시작하세요'
          : '프로젝트를 완료하면 여기에 표시됩니다';
      }
      // 상세 영역 숨김
      const projectDetail = document.getElementById('project-detail');
      if (projectDetail) projectDetail.style.display = 'none';
      expandedProjectId = null;
      if (window.lucide?.createIcons) window.lucide.createIcons();
      return;
    }

    if (projectsGrid) projectsGrid.style.display = '';
    if (projectsEmpty) projectsEmpty.style.display = 'none';
    updateViewStyles();

    // 카드 그리드 / 리스트 렌더링
    if (projectsGrid) {
      // 영역별로 묶어 그린다 (반복업무·오늘 화면과 같은 문법)
      projectsGrid.className = `${projectViewMode === 'list' ? 'lc-stack' : 'lc-board'}`;
      const groups = groupByCategory(projectsToShow, PROJECT_CATEGORY_ORDER);
      const known = PROJECT_CATEGORY_ORDER.map((key) => groups.find((g) => g.key === key) || { key, items: [] });
      const others = groups.filter((g) => !PROJECT_CATEGORY_ORDER.includes(g.key));
      projectsGrid.innerHTML = [...known, ...others]
        .map(renderProjectGroup)
        .join('');
    }

    // 펼쳐진 프로젝트가 있으면 상세 영역 렌더링
    if (expandedProjectId) {
      const expandedProject = projectsToShow.find(p => p.id === expandedProjectId);
      if (expandedProject) {
        await renderProjectDetail(expandedProject, profile);
      } else {
        // 현재 탭에 해당 프로젝트가 없으면 접기
        expandedProjectId = null;
        const projectDetail = document.getElementById('project-detail');
        if (projectDetail) projectDetail.style.display = 'none';
      }
    }

    if (window.lucide?.createIcons) window.lucide.createIcons();

  } catch (error) {
    console.error('Error loading projects:', error);
    toast('프로젝트를 불러오는 중 오류가 발생했습니다.');
  }
}

// 영역 이름·아이콘·색 (카드·리스트·상세가 함께 쓴다)
const PROJECT_CATEGORY_ORDER = ['work_finance', 'self_dev', 'relationship'];
const PROJECT_CATEGORY = {
  self_dev: { label: '자기계발', icon: 'book-open', color: 'var(--t-cat-growth)' },
  relationship: { label: '가족/관계', icon: 'heart', color: 'var(--t-cat-personal)' },
  work_finance: { label: '업무/재정', icon: 'briefcase', color: 'var(--t-cat-work)' }
};

function getProjectCategory(key) {
  return PROJECT_CATEGORY[key] || { label: key || '기타', icon: 'folder', color: 'var(--t-muted)' };
}

// 영역 묶음 하나 — 빈 영역은 숨겨 두었다가 끄는 동안에만 놓을 자리로 보인다
function renderProjectGroup(group) {
  const cat = getProjectCategory(group.key);
  return `
    <section class="lc-group${group.items.length ? '' : ' is-empty'}" data-category="${escapeHtml(group.key)}" style="--lc-color: ${cat.color};" aria-label="${escapeHtml(cat.label)}">
      <h3 class="lc-group-head"><i data-lucide="${cat.icon}"></i>${escapeHtml(cat.label)}<span class="lc-group-count">${group.items.length}</span></h3>
      ${group.items.map((p, i) => renderProjectItem(p, i, group.items.length)).join('')}
      ${group.items.length ? '' : '<p class="lc-drop-hint">여기에 놓으면 이 영역으로 옮깁니다</p>'}
    </section>
  `;
}

// 프로젝트 하나 — 카드·리스트 보기가 같은 마크업, 배치만 CSS로 바꾼다
function renderProjectItem(project, index, count) {
  const progress = project.totalCount > 0 ? Math.round((project.completedCount / project.totalCount) * 100) : 0;
  const isExpanded = expandedProjectId === project.id;
  const id = escapeHtml(project.id);
  const taskNote = project.totalCount === 0
    ? '할일 없음'
    : `할일 ${project.totalCount}개 중 ${project.completedCount}개 완료`;
  return `
    <div class="project-card-compact lc-item${isExpanded ? ' is-selected expanded' : ''}${project.isCompleted ? ' is-done' : ''}" data-project-id="${id}" aria-expanded="${isExpanded}" title="눌러서 할일 보기">
      <div class="lc-item-top">
        ${project.isCompleted ? '' : `
        <div class="lc-move">
          <button type="button" class="project-grip" tabindex="-1" title="끌어서 순서·영역 바꾸기" aria-label="${escapeHtml(project.name)} 끌어서 옮기기"><i data-lucide="grip-vertical"></i></button>
          <button type="button" class="project-step" data-dir="-1" data-project-id="${id}" title="위로 이동" aria-label="${escapeHtml(project.name)} 위로 이동"${index === 0 ? ' disabled' : ''}><i data-lucide="chevron-up"></i></button>
          <button type="button" class="project-step" data-dir="1" data-project-id="${id}" title="아래로 이동" aria-label="${escapeHtml(project.name)} 아래로 이동"${index === count - 1 ? ' disabled' : ''}><i data-lucide="chevron-down"></i></button>
        </div>`}
        <div class="lc-item-main">
          <h4 class="lc-title">${escapeHtml(project.name)}</h4>
          <div class="lc-meta"><span>${taskNote}</span></div>
        </div>
        <i class="lc-chev" data-lucide="${isExpanded ? 'chevron-up' : 'chevron-down'}"></i>
      </div>
      <div class="lc-progress" aria-label="진행률 ${progress}%">
        <div class="lc-progress-track"><div class="lc-progress-fill" style="width: ${progress}%;"></div></div>
        <span class="lc-progress-num">${progress}%</span>
      </div>
    </div>
  `;
}

// 순서·영역 이동 저장. 바뀐 프로젝트만 고치고, 실패하면 저장된 상태로 다시 그린다
async function applyProjectMove(updates, profile) {
  if (updates.length === 0 || movingProject) return;
  movingProject = true;
  try {
    const results = await Promise.all(updates.map(({ id, patch }) =>
      supabase.from('projects').update(patch).eq('id', id).eq('user_id', profile.id)));
    const failed = results.find((res) => res.error);
    if (failed) throw failed.error;
    const moved = updates.find((u) => u.patch.category);
    if (moved) toast(`${getProjectCategory(moved.patch.category).label} 영역으로 옮겼습니다.`);
  } catch (error) {
    console.error('Error moving project:', error);
    toast('프로젝트를 옮기는 중 오류가 발생했습니다.');
  } finally {
    await loadProjects(profile);
    movingProject = false;
  }
}

// 프로젝트 상세 영역 렌더링
async function renderProjectDetail(project, profile) {
  const projectDetail = document.getElementById('project-detail');
  if (!projectDetail) return;

  // 할일 목록 조회
  const { data: tasks, error } = await supabase
    .from('project_tasks')
    .select('*')
    .eq('project_id', project.id)
    .is('deleted_at', null)
    .order('is_done', { ascending: true })
    .order('start_date', { ascending: true, nullsFirst: false })
    .order('display_order', { ascending: true, nullsFirst: false })
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true });

  if (error) {
    console.error('Error loading project tasks:', error);
    return;
  }

  const cat = getProjectCategory(project.category);
  const tasksList = tasks || [];

  projectDetail.innerHTML = `
    <div class="lc-detail${project.isCompleted ? ' is-done' : ''}" style="--lc-color: ${cat.color};">
      <div class="lc-detail-head">
        <h3 class="lc-detail-title">${escapeHtml(project.name)} <span class="lc-detail-sub">할일</span></h3>
        <div class="lc-actions">
          ${project.isCompleted ? `
            <button class="reopen-project-btn lc-act is-main" data-project-id="${project.id}">
              <i data-lucide="rotate-ccw"></i>다시 진행
            </button>
          ` : ''}
          <button class="edit-project-btn lc-icon-btn" title="프로젝트 수정" aria-label="프로젝트 수정" data-project-id="${project.id}">
            <i class="w-16px h-16px" data-lucide="pencil"></i>
          </button>
          <button class="delete-project-btn lc-icon-btn is-danger" title="프로젝트 삭제" aria-label="프로젝트 삭제" data-project-id="${project.id}">
            <i class="w-16px h-16px" data-lucide="trash-2"></i>
          </button>
        </div>
      </div>

      <div class="mb-1rem maxh-400px ovy-auto" id="project-tasks-${project.id}">
        ${tasksList.map(task => renderProjectTask(task, project.category)).join('')}
        ${tasksList.length === 0 ? `
          <div class="ta-center p-2rem-1rem c-muted2">
            <i class="w-32px h-32px m-0-auto-0_5rem op-0_5" data-lucide="clipboard-list"></i>
            <p class="fz-0_9rem m-0">등록된 할일이 없습니다</p>
          </div>
        ` : ''}
      </div>

      ${!project.isCompleted ? `
        <div class="d-flex gap-0_5rem mb-1rem">
          <input class="fx-1 p-0_625rem br-8px fz-0_95rem bg-surface" type="text" id="project-task-input-${project.id}" placeholder="할일을 입력하세요... (Enter로 추가)" style="border: 1px solid var(--t-line2);">
          <button class="add-project-task-btn p-0_625rem-1rem bd-none br-8px fwt-600 cur-pointer" data-project-id="${project.id}" style="background: var(--t-accent); color: var(--t-on-accent);">
            <i class="w-16px h-16px" data-lucide="plus"></i>
          </button>
        </div>

        <button class="register-todos-btn lc-act is-main" data-project-id="${project.id}">
          <i data-lucide="calendar-check"></i>오늘 할일로 등록하기
        </button>
      ` : ''}
    </div>
  `;

  projectDetail.style.display = 'block';

  if (window.lucide?.createIcons) window.lucide.createIcons();

  // 수정 모드 입력 필드에 Enter/Escape 키 이벤트 바인딩
  document.querySelectorAll('.project-task-edit-input').forEach(input => {
    const newInput = input.cloneNode(true);
    input.parentNode.replaceChild(newInput, input);
    
    newInput.addEventListener('keydown', async (e) => {
      if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중 엔터는 맥 크롬에서 한 번 더 온다 — 두 번 처리 방지(2026-12-01)
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        const taskId = newInput.closest('.project-task-item')?.dataset?.taskId;
        if (taskId) {
          await saveProjectTaskEdit(taskId, newInput.value.trim(), profile);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        editingProjectTaskId = null;
        await loadProjects(profile);
      }
    });
    
    setTimeout(() => {
      newInput.focus();
      newInput.select();
    }, 10);
  });

  // 할일 추가 입력 필드에 Enter 키 이벤트 바인딩
  const taskInput = document.getElementById(`project-task-input-${project.id}`);
  if (taskInput) {
    const newInput = taskInput.cloneNode(true);
    taskInput.parentNode.replaceChild(newInput, taskInput);
    
    newInput.addEventListener('keypress', async (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (newInput.value.trim()) {
          await addProjectTask(project.id, newInput.value.trim(), profile);
        }
      }
    });
  }
}

function renderProjectTask(task, projectCategory) {
  const isEditing = editingProjectTaskId === task.id;
  
  /*
   * 날짜 표시 — 마감일을 앞세운다.
   *
   * ⭐ 할일에서 행동을 부르는 값은 「언제 시작했나」가 아니라 「언제까지인가」다.
   *    그래서 기간을 그대로 적던 것에 더해 마감일 기준 D-day를 함께 낸다.
   * ⚠️ end_date만 있는 할일은 종전에 **아무 날짜도 표시되지 않았다** —
   *    분기가 (start+end) / (start) / (due) 셋뿐이라 end 단독이 어디에도 안 걸렸다.
   *    아래 endOnly 분기가 그 구멍을 막는다.
   * ⚠️ due_date는 구(舊) 필드다. 표기는 종전대로 (구)를 유지하되,
   *    의미상 마감일이 맞으므로 D-day 계산에는 end_date 다음 순위로 쓴다.
   */
  const deadline = task.end_date || task.due_date || null;
  const dday = task.is_done ? null : getDDay(deadline); // 끝난 할일에 D+ 경고를 띄우지 않는다

  let dateLabel = '';
  if (task.start_date && task.end_date) {
    dateLabel = `${task.start_date} ~ ${task.end_date}`;
  } else if (task.end_date) {
    dateLabel = `~${task.end_date}`; // 마감일만 — 시작일이 없다는 뜻을 물결로 드러낸다
  } else if (task.start_date) {
    dateLabel = `${task.start_date}`;
  } else if (task.due_date) {
    dateLabel = `${task.due_date} (구)`;
  }

  // 지난 마감은 색으로 가른다 — 숫자만으로는 지났다는 사실이 눈에 안 들어온다
  const ddayBadge = dday
    ? `<span class="fz-0_7rem p-0_15rem-0_4rem br-4px fwt-600 fs-0 ws-nowrap ${
        dday.overdue ? 'bg-danger-soft c-danger' : 'bg-accent-soft c-accent'
      }">${dday.label}</span>`
    : '';

  const dateText = dateLabel;
  const dateDisplay = dateLabel
    ? `<span class="fz-0_75rem ${task.due_date && !task.end_date && !task.start_date ? 'c-muted2' : 'c-muted'}">${dateLabel}</span>`
    : '';

  return `
    <div class="project-task-item lc-task" data-task-id="${task.id}">
      <!-- 첫 번째 줄: 체크박스 + 제목 + 날짜(PC용) + 버튼들 -->
      <div class="project-task-row d-flex ai-center gap-0_75rem minw-0">
        <input type="checkbox" ${task.is_done ? 'checked' : ''} class="project-task-checkbox w-20px h-20px cur-pointer fs-0" data-task-id="${task.id}"  ${isEditing ? 'disabled' : ''}>
        ${isEditing ? `
          <input type="text" class="project-task-edit-input" value="${task.title.replace(/"/g, '&quot;')}">
        ` : `
          <span class="project-task-title fx-1 minw-0 wb-break-word ow-break-word ${task.is_done ? 'td-line-through c-muted2' : 'c-text cur-pointer'}" data-task-id="${task.id}">${task.title}</span>
          ${dateText ? `<span class="project-task-date-pc fz-0_75rem c-muted ws-nowrap fs-0 ml-0_5rem">${dateText}</span>` : ''}
          ${ddayBadge ? `<span class="project-task-dday-pc fs-0 ml-0_5rem">${ddayBadge}</span>` : ''}
        `}
        ${!isEditing ? `
          <button class="project-task-dates-btn lc-icon-btn" data-task-id="${task.id}" title="시작일/종료일 설정">
            <i class="w-18px h-18px" data-lucide="calendar-range"></i>
          </button>
          <button class="project-task-edit-btn lc-icon-btn" data-task-id="${task.id}" title="수정">
            <i class="w-16px h-16px" data-lucide="pencil"></i>
          </button>
        ` : `
          <button class="project-task-save-btn bg-transparent bd-none c-success cur-pointer p-0_25rem fs-0" data-task-id="${task.id}">
            <i class="w-18px h-18px" data-lucide="check"></i>
          </button>
          <button class="project-task-cancel-btn bg-transparent bd-none c-danger cur-pointer p-0_25rem fs-0" data-task-id="${task.id}">
            <i class="w-18px h-18px" data-lucide="x"></i>
          </button>
        `}
        <button class="project-task-delete-btn lc-icon-btn is-danger" data-task-id="${task.id}" title="삭제" ${isEditing ? 'disabled' : ''}>
          <i class="w-16px h-16px" data-lucide="trash-2"></i>
        </button>
      </div>
      
      <!-- 두 번째 줄: 날짜 표시 (모바일용) -->
      ${dateDisplay ? `
        <div class="project-task-date-mobile mt-0_5rem pl-2_45rem d-flex ai-center gap-0_5rem">
          ${dateDisplay}
          ${ddayBadge}
        </div>
      ` : ''}
    </div>
  `;
}

function setupEventHandlers(profile) {
  // 프로젝트 추가 버튼
  const addProjectBtn = document.getElementById('add-project-btn');
  if (addProjectBtn) {
    const newAddBtn = addProjectBtn.cloneNode(true);
    addProjectBtn.parentNode.replaceChild(newAddBtn, addProjectBtn);
    newAddBtn.addEventListener('click', () => openProjectModal(null, profile));
  }

  // 탭 전환 버튼
  const tabInProgress = document.getElementById('tab-in-progress');
  const tabCompleted = document.getElementById('tab-completed');
  
  if (tabInProgress) {
    const newTab = tabInProgress.cloneNode(true);
    tabInProgress.parentNode.replaceChild(newTab, tabInProgress);
    newTab.addEventListener('click', async () => {
      activeProjectTab = 'in_progress';
      expandedProjectId = null;
      updateTabStyles();
      await loadProjects(profile);
    });
  }
  
  if (tabCompleted) {
    const newTab = tabCompleted.cloneNode(true);
    tabCompleted.parentNode.replaceChild(newTab, tabCompleted);
    newTab.addEventListener('click', async () => {
      activeProjectTab = 'completed';
      expandedProjectId = null;
      updateTabStyles();
      await loadProjects(profile);
    });
  }

  // 이벤트 위임: 프로젝트 카드 내부 버튼들
  // 기존 이벤트 리스너 제거 (중복 방지)
  if (projectEventHandler) {
    document.removeEventListener('click', projectEventHandler);
    projectEventHandler = null;
  }
  
  projectEventsBound = true;

  setupProjectDrag(document.getElementById('projects-grid'), ({ id, category, beforeId }) =>
    applyProjectMove(planProjectMove(shownProjects, id, category, beforeId), profile));

  // 이벤트 핸들러 함수 정의
  projectEventHandler = async (e) => {
    // 프로젝트 추가 버튼
    if (e.target.closest('#add-project-btn')) {
      openProjectModal(null, profile);
      return;
    }

    // 보기 방식 전환 (카드 / 리스트)
    const viewBtn = e.target.closest('.project-view-btn');
    if (viewBtn) {
      const mode = viewBtn.dataset.view === 'list' ? 'list' : 'card';
      if (mode !== projectViewMode) {
        projectViewMode = mode;
        saveViewMode(PROJECT_VIEW_STORAGE_KEY, mode);
        await loadProjects(profile);
      }
      return;
    }

    // 순서 ↑↓ 단추
    const stepBtn = e.target.closest('.project-step');
    if (stepBtn) {
      const { projectId, dir } = stepBtn.dataset;
      await applyProjectMove(planProjectStep(shownProjects, projectId, Number(dir)), profile);
      // 다시 그린 뒤에도 같은 단추에서 이어 누를 수 있게(끝에 닿으면 반대쪽)
      const again = [...document.querySelectorAll('.project-step:not(:disabled)')].filter((b) => b.dataset.projectId === projectId);
      (again.find((b) => b.dataset.dir === dir) || again[0])?.focus({ preventScroll: true });
      return;
    }

    // 프로젝트 카드 클릭 (펼치기/접기)
    const cardCompact = e.target.closest('.project-card-compact');
    if (cardCompact && !e.target.closest('button') && !e.target.closest('input') && !e.target.closest('.project-task-checkbox')) {
      const projectId = cardCompact.dataset.projectId;
      if (expandedProjectId === projectId) {
        // 이미 펼쳐진 카드 클릭 시 접기
        expandedProjectId = null;
        const projectDetail = document.getElementById('project-detail');
        if (projectDetail) projectDetail.style.display = 'none';
      } else {
        // 다른 카드 클릭 시 펼치기
        expandedProjectId = projectId;
      }
      await loadProjects(profile);
      return;
    }

    // 다시 진행하기 버튼
    if (e.target.closest('.reopen-project-btn')) {
      const btn = e.target.closest('.reopen-project-btn');
      const projectId = btn.dataset.projectId;
      await reopenProject(projectId, profile);
      return;
    }

    // 프로젝트 할일 추가
    if (e.target.closest('.add-project-task-btn')) {
      const btn = e.target.closest('.add-project-task-btn');
      const projectId = btn.dataset.projectId;
      const input = document.getElementById(`project-task-input-${projectId}`);
      if (input && input.value.trim()) {
        await addProjectTask(projectId, input.value.trim(), profile);
        input.value = '';
      }
    }

    // 프로젝트 할일 체크박스
    if (e.target.classList.contains('project-task-checkbox')) {
      const taskId = e.target.dataset.taskId;
      const checked = e.target.checked;
      await toggleProjectTask(taskId, checked, profile);
    }

    // 프로젝트 할일 제목 클릭 (수정 모드 진입)
    if (e.target.classList.contains('project-task-title')) {
      const taskId = e.target.dataset.taskId;
      editingProjectTaskId = taskId;
      await loadProjects(profile);
    }

    // 프로젝트 할일 날짜 범위 버튼
    if (e.target.closest('.project-task-dates-btn')) {
      const btn = e.target.closest('.project-task-dates-btn');
      const taskId = btn.dataset.taskId;
      openProjectTaskDateRangePicker(taskId, profile);
    }

    // (구) 단일 날짜 버튼 (하위 호환성)
    if (e.target.closest('.project-task-date-btn')) {
      const btn = e.target.closest('.project-task-date-btn');
      const taskId = btn.dataset.taskId;
      openProjectTaskDatePicker(taskId, profile);
    }

    // 프로젝트 할일 수정 버튼 (수정 모드 진입)
    if (e.target.closest('.project-task-edit-btn')) {
      const btn = e.target.closest('.project-task-edit-btn');
      const taskId = btn.dataset.taskId;
      editingProjectTaskId = taskId;
      await loadProjects(profile);
    }

    // 프로젝트 할일 저장 버튼
    if (e.target.closest('.project-task-save-btn')) {
      const btn = e.target.closest('.project-task-save-btn');
      const taskId = btn.dataset.taskId;
      const taskItem = btn.closest('.project-task-item');
      const input = taskItem.querySelector('.project-task-edit-input');
      if (input) {
        await saveProjectTaskEdit(taskId, input.value.trim(), profile);
      }
    }

    // 프로젝트 할일 취소 버튼
    if (e.target.closest('.project-task-cancel-btn')) {
      editingProjectTaskId = null;
      await loadProjects(profile);
    }

    // 프로젝트 할일 삭제 버튼
    if (e.target.closest('.project-task-delete-btn')) {
      const btn = e.target.closest('.project-task-delete-btn');
      const taskId = btn.dataset.taskId;
      if (await confirmDialog('이 할일을 삭제하시겠습니까?', { confirmText: '삭제', danger: true })) {
        await deleteProjectTask(taskId, profile);
      }
    }

    // 프로젝트 수정 버튼
    if (e.target.closest('.edit-project-btn')) {
      const btn = e.target.closest('.edit-project-btn');
      const projectId = btn.dataset.projectId;
      await openProjectModal(projectId, profile);
    }

    // 프로젝트 삭제 버튼
    if (e.target.closest('.delete-project-btn')) {
      const btn = e.target.closest('.delete-project-btn');
      const projectId = btn.dataset.projectId;
      if (await confirmDialog('이 프로젝트를 삭제하시겠습니까? 연결된 할일도 함께 삭제됩니다.', { confirmText: '삭제', danger: true })) {
        await deleteProject(projectId, profile);
      }
    }

    // 오늘 할일 등록 버튼
    if (e.target.closest('.register-todos-btn')) {
      const btn = e.target.closest('.register-todos-btn');
      const projectId = btn.dataset.projectId;
      await registerProjectTasksToTodos(projectId, profile);
    }
  };
  
  // 이벤트 리스너 등록
  document.addEventListener('click', projectEventHandler);

  // 프로젝트 모달 이벤트
  setupProjectModalEvents(profile);
}

function setupProjectModalEvents(profile) {
  const modal = document.getElementById('project-modal');
  const closeBtn = document.getElementById('project-modal-close');
  const cancelBtn = document.getElementById('project-modal-cancel');
  const saveBtn = document.getElementById('project-modal-save');
  const nameInput = document.getElementById('project-name-input');
  const categoryInput = document.getElementById('project-category-input');

  let currentProjectId = null;

  const closeModal = () => {
    if (modal) modal.style.display = 'none';
    currentProjectId = null;
    if (nameInput) nameInput.value = '';
    if (categoryInput) categoryInput.value = 'work_finance'; // 등록 기본값 = 맨 위 업무/재정(2026-12-10 소장님)
  };

  if (closeBtn) closeBtn.onclick = closeModal;
  if (cancelBtn) cancelBtn.onclick = closeModal;
  
  // 모달 배경 클릭 시 닫기
  if (modal) {
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };
  }

  // Enter 키로 저장
  if (nameInput) {
    nameInput.onkeypress = (e) => {
      if (e.key === 'Enter' && saveBtn) {
        e.preventDefault();
        saveBtn.click();
      }
    };
  }

  if (saveBtn) {
    saveBtn.onclick = async () => {
      if (!nameInput || !nameInput.value.trim()) {
        toast('프로젝트 이름을 입력해주세요.');
        nameInput?.focus();
        return;
      }

      try {
        if (currentProjectId) {
          // 수정
          const { error } = await supabase
            .from('projects')
            .update({
              name: nameInput.value.trim(),
              category: categoryInput.value,
              // 영역을 바꾸면 옮겨 간 영역의 맨 위에 선다(순서값 비움)
              ...(shownProjects.some((p) => p.id === currentProjectId && p.category !== categoryInput.value) ? { display_order: null } : {})
            })
            .eq('id', currentProjectId);

          if (error) throw error;
        } else {
          // 추가
          const { error } = await supabase
            .from('projects')
            .insert({
              user_id: profile.id,
              name: nameInput.value.trim(),
              category: categoryInput.value
            });

          if (error) throw error;
        }

        closeModal();
        await loadProjects(profile);
      } catch (error) {
        console.error('Error saving project:', error);
        toast('프로젝트 저장 중 오류가 발생했습니다.');
      }
    };
  }

  window.openProjectModal = (projectId, prof) => {
    currentProjectId = projectId;
    if (modal) modal.style.display = 'flex';

    if (projectId) {
      // 수정 모드
      const titleEl = document.getElementById('project-modal-title');
      if (titleEl) titleEl.textContent = '프로젝트 수정';
      supabase
        .from('projects')
        .select('*')
        .eq('id', projectId)
        .single()
        .then(({ data, error }) => {
          if (!error && data) {
            if (nameInput) nameInput.value = data.name;
            if (categoryInput) categoryInput.value = data.category;
          }
        });
    } else {
      // 추가 모드
      const titleEl = document.getElementById('project-modal-title');
      if (titleEl) titleEl.textContent = '프로젝트 추가';
      if (nameInput) nameInput.value = '';
      if (categoryInput) categoryInput.value = 'work_finance'; // 등록 기본값 = 맨 위 업무/재정(2026-12-10 소장님)
    }

    if (window.lucide?.createIcons) window.lucide.createIcons();
    
    // 입력 필드에 포커스
    setTimeout(() => nameInput?.focus(), 100);
  };
}

let addingProjectTask = false; // 중복 실행 방지 플래그

async function addProjectTask(projectId, title, profile) {
  // 중복 실행 방지
  if (addingProjectTask) return;
  
  const input = document.getElementById(`project-task-input-${projectId}`);
  
  try {
    addingProjectTask = true;
    if (input) input.disabled = true;
    
    const { error } = await supabase
      .from('project_tasks')
      .insert({
        project_id: projectId,
        user_id: profile.id,
        title: title.trim()
      });

    if (error) throw error;
    
    // 입력 필드 초기화
    if (input) input.value = '';
    
    await loadProjects(profile);
    
    // 입력 필드에 포커스 유지
    setTimeout(() => {
      const newInput = document.getElementById(`project-task-input-${projectId}`);
      if (newInput) {
        newInput.focus();
      }
    }, 100);
  } catch (error) {
    console.error('Error adding project task:', error);
    toast('할일 추가 중 오류가 발생했습니다.');
  } finally {
    addingProjectTask = false;
    if (input) input.disabled = false;
  }
}

async function toggleProjectTask(taskId, isDone, profile) {
  if (syncingProjectTask) return;
  syncingProjectTask = true;

  try {
    // 프로젝트 할일 업데이트
    const { error: taskError } = await supabase
      .from('project_tasks')
      .update({
        is_done: isDone,
        done_at: isDone ? new Date().toISOString() : null
      })
      .eq('id', taskId);

    if (taskError) throw taskError;

    // 양방향 동기화: 연결된 todos도 모두 업데이트
    if (!syncingTodo) {
      syncingTodo = true;
      try {
        const { error: todoError } = await supabase
          .from('todos')
          .update({
            is_done: isDone,
            done_at: isDone ? new Date().toISOString() : null
          })
          .eq('project_task_id', taskId)
          .is('deleted_at', null)
          .is('carried_over_at', null)  // 이월된 원본은 제외
          .is('skipped_at', null);      // 포기된 원본은 제외

        if (todoError) throw todoError;
      } finally {
        syncingTodo = false;
      }
    }

    await loadProjects(profile);
  } catch (error) {
    console.error('Error toggling project task:', error);
    toast('할일 상태 변경 중 오류가 발생했습니다.');
  } finally {
    syncingProjectTask = false;
  }
}

async function saveProjectTaskEdit(taskId, newTitle, profile) {
  if (!newTitle.trim()) {
    toast('할일을 입력해주세요.');
    editingProjectTaskId = null;
    await loadProjects(profile);
    return;
  }

  try {
    // 프로젝트 할일 업데이트
    const { error: taskError } = await supabase
      .from('project_tasks')
      .update({ title: newTitle.trim() })
      .eq('id', taskId);

    if (taskError) throw taskError;

    // 동기화: 연결된 todos도 업데이트
    if (!syncingTodo) {
      syncingTodo = true;
      try {
        const { error: todoError } = await supabase
          .from('todos')
          .update({ title: newTitle.trim() })
          .eq('project_task_id', taskId);

        if (todoError) throw todoError;
      } finally {
        syncingTodo = false;
      }
    }

    editingProjectTaskId = null;
    await loadProjects(profile);
  } catch (error) {
    console.error('Error saving project task:', error);
    toast('할일 수정 중 오류가 발생했습니다.');
  }
}

function openProjectTaskDatePicker(taskId, profile) {
  const overlay = document.getElementById('project-task-date-overlay');
  const calendarInput = document.getElementById('project-task-date-calendar-input');

  if (!overlay || !calendarInput || !window.flatpickr) return;

  let currentTaskId = taskId;

  const closeOverlay = () => {
    if (overlay) {
      overlay.classList.add('hidden');
      overlay.style.display = 'none';
    }
    currentTaskId = null;
  };

  if (calendarInput._fp) {
    calendarInput._fp.destroy();
    calendarInput._fp = null;
  }

  calendarInput._fp = window.flatpickr(calendarInput, {
    inline: true,
    locale: window.flatpickr.l10ns?.ko,
    onChange: async (dates, dateStr) => {
      if (dateStr && currentTaskId) {
        await updateProjectTaskDate(currentTaskId, dateStr, profile);
        closeOverlay();
      }
    }
  });

  const closeBtn = document.getElementById('project-task-date-close');
  const closeFooterBtn = document.getElementById('project-task-date-close-footer');
  const todayBtn = document.getElementById('project-task-date-today-modal');

  if (closeBtn) closeBtn.onclick = closeOverlay;
  if (closeFooterBtn) closeFooterBtn.onclick = closeOverlay;
  if (todayBtn) {
    todayBtn.onclick = async () => {
      const today = getToday(profile.timezone || 'Asia/Seoul');
      await updateProjectTaskDate(currentTaskId, today, profile);
      closeOverlay();
    };
  }

  overlay.classList.remove('hidden');
  overlay.style.display = 'flex';
  if (window.lucide?.createIcons) window.lucide.createIcons();
}

async function updateProjectTaskDate(taskId, dueDate, profile) {
  try {
    const { error } = await supabase
      .from('project_tasks')
      .update({ due_date: dueDate })
      .eq('id', taskId);

    if (error) throw error;
    await loadProjects(profile);
  } catch (error) {
    console.error('Error updating project task date:', error);
    toast('마감날짜 설정 중 오류가 발생했습니다.');
  }
}

// 시작일/종료일 범위 선택 모달
async function openProjectTaskDateRangePicker(taskId, profile) {
  // 모달 HTML 생성 (처음 호출 시만)
  if (!document.getElementById('project-task-daterange-overlay')) {
    const modalHTML = `
      <div id="project-task-daterange-overlay" class="hidden d-none pos-fixed ins-0 bg-rgba42_38_34_0_5 z-999 ai-center jc-center">
        <div class="bg-surface br-12px p-1_5rem maxw-500px w-90pct maxh-80vh ovy-auto sh-0-8px-16px-rgba42_38_34_0_1_0-20px-48-ee337">
          <div class="d-flex ai-center jc-space-between mb-1rem pb-0_75rem bdb-2px-solid-line">
            <h3 class="fz-1_25rem fwt-700 c-text m-0">시작일/종료일 설정</h3>
            <button class="bg-transparent bd-none cur-pointer p-0_25rem" id="project-task-daterange-close" title="닫기">
              <i class="w-24px h-24px c-muted" data-lucide="x"></i>
            </button>
          </div>
          
          <div class="mb-1rem">
            <label class="d-block fwt-600 c-text2 mb-0_5rem">시작일</label>
            <input class="w-100pct p-0_75rem bd-2px-solid-line2 br-8px fz-1rem cur-pointer" type="text" id="project-task-startdate-input" readonly placeholder="시작일 선택...">
          </div>
          
          <div class="mb-1rem">
            <label class="d-block fwt-600 c-text2 mb-0_5rem">종료일</label>
            <input class="w-100pct p-0_75rem bd-2px-solid-line2 br-8px fz-1rem cur-pointer" type="text" id="project-task-enddate-input" readonly placeholder="종료일 선택...">
          </div>
          
          <div class="d-flex gap-0_75rem mt-1_5rem">
            <button id="project-task-daterange-save" class="btn btn-primary fx-1 p-0_75rem br-8px fz-1rem fwt-600">저장</button>
            <button id="project-task-daterange-clear" class="btn btn-secondary fx-1 p-0_75rem br-8px fz-1rem fwt-600">날짜 지우기</button>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHTML);
  }

  const overlay = document.getElementById('project-task-daterange-overlay');
  const startDateInput = document.getElementById('project-task-startdate-input');
  const endDateInput = document.getElementById('project-task-enddate-input');

  if (!overlay || !startDateInput || !endDateInput || !window.flatpickr) return;

  let currentTaskId = taskId;

  /*
   * 이미 설정된 날짜를 먼저 불러와 채운다.
   * ⚠️ 이게 없으면 저장이 화면에서 고른 값으로 두 칸을 통째로 덮어쓴다 —
   *    마감일만 고치려던 사용자가 시작일을 모르는 사이에 지우게 된다.
   *    (마감일 단독 저장을 허용하면서 같이 필요해진 장치다)
   */
  let selectedStartDate = null;
  let selectedEndDate = null;
  try {
    const { data: current, error } = await supabase
      .from('project_tasks')
      .select('start_date, end_date')
      .eq('id', taskId)
      .single();
    if (error) throw error;
    if (current) {
      selectedStartDate = current.start_date || null;
      selectedEndDate = current.end_date || null;
    }
  } catch (error) {
    // 못 불러와도 모달은 연다. 다만 빈 칸으로 열리므로 덮어쓰기 위험은 종전과 같다
    console.error('Error loading project task dates:', error);
  }

  const closeOverlay = () => {
    if (overlay) {
      overlay.classList.add('hidden');
      overlay.style.display = 'none';
    }
    if (startDateInput._fp) {
      startDateInput._fp.destroy();
      startDateInput._fp = null;
    }
    if (endDateInput._fp) {
      endDateInput._fp.destroy();
      endDateInput._fp = null;
    }
    currentTaskId = null;
    selectedStartDate = null;
    selectedEndDate = null;
  };

  // 기존 flatpickr 인스턴스 제거
  if (startDateInput._fp) {
    startDateInput._fp.destroy();
    startDateInput._fp = null;
  }
  if (endDateInput._fp) {
    endDateInput._fp.destroy();
    endDateInput._fp = null;
  }

  // 불러온 값을 입력칸에 먼저 채운다 (달력에는 defaultDate로 넘긴다)
  startDateInput.value = selectedStartDate || '';
  endDateInput.value = selectedEndDate || '';

  // 시작일 선택
  startDateInput._fp = window.flatpickr(startDateInput, {
    locale: window.flatpickr.l10ns?.ko,
    dateFormat: 'Y-m-d',
    defaultDate: selectedStartDate || null,
    onChange: (dates, dateStr) => {
      selectedStartDate = dateStr;
      
      // 종료일이 비어있으면 시작일과 같은 날짜로 자동 설정 (UX 개선)
      if (!selectedEndDate) {
        selectedEndDate = dateStr;
        endDateInput.value = dateStr;
        if (endDateInput._fp) {
          endDateInput._fp.setDate(dateStr);
        }
      }
      
      // 종료일이 시작일보다 이전이면 초기화
      if (selectedEndDate && selectedEndDate < selectedStartDate) {
        selectedEndDate = null;
        endDateInput.value = '';
      }
    }
  });

  // 종료일 선택
  endDateInput._fp = window.flatpickr(endDateInput, {
    locale: window.flatpickr.l10ns?.ko,
    dateFormat: 'Y-m-d',
    defaultDate: selectedEndDate || null,
    onChange: (dates, dateStr) => {
      selectedEndDate = dateStr;
    }
  });

  // 저장 버튼
  const saveBtn = document.getElementById('project-task-daterange-save');
  if (saveBtn) {
    const newBtn = saveBtn.cloneNode(true);
    saveBtn.parentNode.replaceChild(newBtn, saveBtn);
    newBtn.onclick = async () => {
      /*
       * ⭐ 시작일 없이 「마감일만」 저장할 수 있다.
       *    종전에는 둘 다 필수였는데, 할일 대부분은 시작일이 의미 없고 마감일만 있다.
       *    없는 시작일을 억지로 채우게 하면 결국 아무 날짜도 안 넣게 된다.
       * ⚠️ 시작일만 넣는 경우는 종전 그대로 허용한다(자동으로 종료일이 같은 날로 채워진다).
       */
      if (!selectedStartDate && !selectedEndDate) {
        toast('시작일 또는 마감일을 선택해주세요.');
        return;
      }
      if (selectedStartDate && selectedEndDate && selectedEndDate < selectedStartDate) {
        toast('종료일은 시작일보다 이후여야 합니다.');
        return;
      }
      await updateProjectTaskDateRange(currentTaskId, selectedStartDate, selectedEndDate, profile);
      closeOverlay();
    };
  }

  // 날짜 지우기 버튼
  const clearBtn = document.getElementById('project-task-daterange-clear');
  if (clearBtn) {
    const newBtn = clearBtn.cloneNode(true);
    clearBtn.parentNode.replaceChild(newBtn, clearBtn);
    newBtn.onclick = async () => {
      if (await confirmDialog('시작일/종료일을 지우시겠습니까?', { confirmText: '지우기', danger: true })) {
        await updateProjectTaskDateRange(currentTaskId, null, null, profile);
        closeOverlay();
      }
    };
  }

  // 닫기 버튼
  const closeBtn = document.getElementById('project-task-daterange-close');
  if (closeBtn) {
    const newBtn = closeBtn.cloneNode(true);
    closeBtn.parentNode.replaceChild(newBtn, closeBtn);
    newBtn.onclick = closeOverlay;
  }

  overlay.classList.remove('hidden');
  overlay.style.display = 'flex';
  if (window.lucide?.createIcons) window.lucide.createIcons();
}

async function updateProjectTaskDateRange(taskId, startDate, endDate, profile) {
  try {
    const { error } = await supabase
      .from('project_tasks')
      .update({ 
        start_date: startDate,
        end_date: endDate
      })
      .eq('id', taskId);

    if (error) throw error;
    await loadProjects(profile);
  } catch (error) {
    console.error('Error updating project task date range:', error);
    toast('시작일/종료일 설정 중 오류가 발생했습니다.');
  }
}

async function deleteProjectTask(taskId, profile) {
  try {
    console.log('[DeleteProjectTask] Starting deletion for task:', taskId);
    
    // 연결된 todos를 soft delete (반복업무와 동일하게)
    const { data: deletedTodos, error: todosError } = await supabase
      .from('todos')
      .update({ deleted_at: new Date().toISOString() })
      .eq('project_task_id', taskId)
      .is('deleted_at', null)
      .select('id');
    
    if (todosError) {
      console.error('[DeleteProjectTask] Error deleting todos:', todosError);
      // 에러가 발생해도 프로젝트 할일 삭제는 계속 진행
      console.warn('[DeleteProjectTask] Continuing with task deletion despite todos error');
    } else {
      console.log('[DeleteProjectTask] Deleted todos count:', deletedTodos?.length || 0);
      if (deletedTodos && deletedTodos.length > 0) {
        console.log('[DeleteProjectTask] Successfully deleted todos:', deletedTodos.map(t => t.id));
      }
    }

    // 프로젝트 할일 soft delete
    const { error } = await supabase
      .from('project_tasks')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', taskId);

    if (error) throw error;
    
    console.log('[DeleteProjectTask] Task deleted successfully');
    await loadProjects(profile);
    
    // 오늘 탭이 열려있으면 자동 새로고침 (프로젝트 전체 삭제와 동일하게)
    const currentHash = location.hash;
    if (currentHash === '#/today' || currentHash === '' || currentHash === '#/') {
      console.log('[DeleteProjectTask] Refreshing today page...');
      const { router } = await import('../router.js');
      if (router) {
        router.handleRoute();
      }
    }
  } catch (error) {
    console.error('[DeleteProjectTask] Error deleting project task:', error);
    console.error('[DeleteProjectTask] Error details:', JSON.stringify(error, null, 2));
    toast('할일 삭제 중 오류가 발생했습니다: ' + (error.message || '알 수 없는 오류'));
  }
}

async function deleteProject(projectId, profile) {
  try {
    console.log('[DeleteProject] Starting deletion for project:', projectId);
    
    // 연결된 project_tasks 조회 (프로젝트 삭제 전에 조회해야 함)
    const { data: tasks, error: tasksError } = await supabase
      .from('project_tasks')
      .select('id')
      .eq('project_id', projectId)
      .is('deleted_at', null);

    if (tasksError) {
      console.error('[DeleteProject] Error fetching project tasks:', tasksError);
      // 에러가 발생해도 todos 삭제는 시도
    }

    console.log('[DeleteProject] Found project tasks:', tasks?.length || 0);

    // project_tasks가 있으면 해당 taskIds로 todos 삭제 (반복업무와 동일한 패턴)
    if (tasks && tasks.length > 0) {
      const taskIds = tasks.map(t => t.id);
      console.log('[DeleteProject] Deleting todos for taskIds:', taskIds);
      
      // 연결된 todos를 soft delete (반복업무와 동일하게)
      const { data: deletedTodos, error: todosError } = await supabase
        .from('todos')
        .update({ deleted_at: new Date().toISOString() })
        .in('project_task_id', taskIds)
        .is('deleted_at', null)
        .select('id');
      
      if (todosError) {
        console.error('[DeleteProject] Error deleting todos:', todosError);
        console.error('[DeleteProject] Todos error details:', JSON.stringify(todosError, null, 2));
        // 에러가 발생해도 프로젝트 삭제는 계속 진행 (사용자 경험을 위해)
        console.warn('[DeleteProject] Continuing with project deletion despite todos error');
      } else {
        console.log('[DeleteProject] Deleted todos count:', deletedTodos?.length || 0);
        if (!deletedTodos || deletedTodos.length === 0) {
          console.warn('[DeleteProject] No todos were deleted. This might indicate a problem.');
          console.warn('[DeleteProject] TaskIds used:', taskIds);
        } else {
          console.log('[DeleteProject] Successfully deleted todos:', deletedTodos.map(t => t.id));
        }
      }
    } else {
      console.log('[DeleteProject] No project tasks found, skipping todos deletion');
    }

    // 프로젝트 soft delete
    const { error } = await supabase
      .from('projects')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', projectId);

    if (error) {
      console.error('[DeleteProject] Error deleting project:', error);
      throw error;
    }

    console.log('[DeleteProject] Project deleted successfully');

    await loadProjects(profile);
    
    // 오늘 탭이 열려있으면 자동 새로고침 (반복업무처럼 router를 통해)
    const currentHash = location.hash;
    if (currentHash === '#/today' || currentHash === '' || currentHash === '#/') {
      console.log('[DeleteProject] Refreshing today page...');
      const { router } = await import('../router.js');
      if (router) {
        router.handleRoute();
      }
    }
  } catch (error) {
    console.error('[DeleteProject] Error deleting project:', error);
    console.error('[DeleteProject] Error details:', JSON.stringify(error, null, 2));
    toast('프로젝트 삭제 중 오류가 발생했습니다: ' + (error.message || '알 수 없는 오류'));
  }
}

// 날짜 범위 내의 모든 날짜를 순회하는 함수 (recurring.js와 동일)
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

async function registerProjectTasksToTodos(projectId, profile) {
  // 동시 실행 방지
  if (registeringProjectTasks) {
    console.log('이미 등록 중입니다. 잠시 후 다시 시도해주세요.');
    return;
  }
  
  registeringProjectTasks = true;
  
  // UI 피드백: 버튼 비활성화 및 텍스트 변경
  const button = document.querySelector(`.btn-register-project-tasks[data-project-id="${projectId}"]`);
  const originalText = button ? button.textContent : '';
  if (button) {
    button.disabled = true;
    button.textContent = '등록 중...';
  }
  
  try {
    // 프로젝트 정보 조회 (카테고리 매핑용)
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('category')
      .eq('id', projectId)
      .single();

    if (projectError) throw projectError;

    // 카테고리 매핑 (프로젝트 → 할일)
    const categoryMap = {
      'self_dev': 'self_dev',      // Growth → Growth
      'relationship': 'personal',   // 관계 → Personal
      'work_finance': 'work'        // 업무/재정 → Work
    };
    const todoCategory = categoryMap[project.category] || 'work';

    // 프로젝트의 미완료 할일만 조회
    const { data: tasks, error: tasksError } = await supabase
      .from('project_tasks')
      .select('*')
      .eq('project_id', projectId)
      .is('deleted_at', null)
      .eq('is_done', false)  // 미완료 할일만 필터링
      .order('start_date', { ascending: true, nullsFirst: false })
      .order('display_order', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });

    if (tasksError) throw tasksError;

    if (!tasks || tasks.length === 0) {
      toast('등록할 할일이 없습니다.');
      return;
    }

    // 등록할 날짜들을 모두 수집 (오늘 이후 날짜만)
    const datesToCheck = [];
    const taskDateMap = new Map(); // { date: [taskIds] }
    
    // 오늘 날짜 계산 (타임존 고려) - CDN Luxon 사용
    const timezone = profile.timezone || 'Asia/Seoul';
    const today = window.luxon.DateTime.now().setZone(timezone).toISODate(); // YYYY-MM-DD
    
    for (const task of tasks) {
      // start_date와 end_date가 있으면 그 범위의 모든 날짜 (오늘 이후만)
      if (task.start_date && task.end_date) {
        for (const date of iterateDates(task.start_date, task.end_date)) {
          // 오늘 이후 날짜만 등록 (오늘 포함)
          if (date >= today) {
            datesToCheck.push(date);
            if (!taskDateMap.has(date)) {
              taskDateMap.set(date, []);
            }
            taskDateMap.get(date).push(task.id);
          }
        }
      }
      // start_date만 있으면 그 날짜만 (오늘 이후만)
      else if (task.start_date) {
        if (task.start_date >= today) {
          datesToCheck.push(task.start_date);
          if (!taskDateMap.has(task.start_date)) {
            taskDateMap.set(task.start_date, []);
          }
          taskDateMap.get(task.start_date).push(task.id);
        }
      }
      // 마감일만 있으면 마감일 당일에 등록 (오늘 이후만)
      // ⚠️ 이 분기가 없으면 「마감일만」 지정한 할일이 어느 날짜에도 안 잡혀 오늘 화면에 영영 안 뜬다
      else if (task.end_date) {
        if (task.end_date >= today) {
          datesToCheck.push(task.end_date);
          if (!taskDateMap.has(task.end_date)) {
            taskDateMap.set(task.end_date, []);
          }
          taskDateMap.get(task.end_date).push(task.id);
        }
      }
      // due_date가 있으면 그 날짜만 (하위 호환성, 오늘 이후만)
      else if (task.due_date) {
        if (task.due_date >= today) {
          datesToCheck.push(task.due_date);
          if (!taskDateMap.has(task.due_date)) {
            taskDateMap.set(task.due_date, []);
          }
          taskDateMap.get(task.due_date).push(task.id);
        }
      }
    }

    if (datesToCheck.length === 0) {
      toast('오늘 이후 등록할 할일이 없습니다.');
      return;
    }

    // 중복 제거
    const uniqueDates = [...new Set(datesToCheck)];

    // 이미 등록된 할일 조회 (한 번의 쿼리로 모든 날짜와 task_id 조합 체크)
    const taskIds = tasks.map(t => t.id);
    const { data: existingTodos, error: existingError } = await supabase
      .from('todos')
      .select('date, project_task_id')
      .in('project_task_id', taskIds)
      .in('date', uniqueDates)
      .is('deleted_at', null)
      .is('carried_over_at', null)  // 이월된 원본 할일 제외
      .is('skipped_at', null);      // 포기된 원본 할일 제외

    if (existingError) throw existingError;

    // 이미 등록된 (날짜, task_id) 조합을 Set으로 저장
    const existingSet = new Set();
    if (existingTodos && existingTodos.length > 0) {
      existingTodos.forEach(todo => {
        existingSet.add(`${todo.date}:${todo.project_task_id}`);
      });
    }

    // 새로 등록할 할일들 수집
    const todosToInsert = [];
    for (const [date, taskIdsForDate] of taskDateMap.entries()) {
      for (const taskId of taskIdsForDate) {
        const key = `${date}:${taskId}`;
        if (!existingSet.has(key)) {
          const task = tasks.find(t => t.id === taskId);
          if (task) {
            todosToInsert.push({
              user_id: profile.id,
              date: date,
              category: todoCategory,
              title: task.title,
              project_task_id: task.id,
              is_done: false
            });
          }
        }
      }
    }

    // 새로 등록할 할일이 있으면 일괄 삽입
    if (todosToInsert.length > 0) {
      const { error: insertError } = await supabase
        .from('todos')
        .insert(todosToInsert);

      if (insertError) throw insertError;

      toast(`${todosToInsert.length}개의 할일이 등록되었습니다.`);
    } else {
      toast('모든 할일이 이미 등록되어 있습니다.');
    }

    await loadProjects(profile);
  } catch (error) {
    console.error('Error registering project tasks:', error);
    toast('할일 등록 중 오류가 발생했습니다.');
  } finally {
    registeringProjectTasks = false;
    // UI 피드백: 버튼 복구
    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }
  }
}

// 탭 스타일 업데이트
function updateTabStyles() {
  document.querySelectorAll('.project-tab').forEach(tab => {
    tab.setAttribute('aria-selected', tab.dataset.tab === activeProjectTab ? 'true' : 'false');
  });
}

function updateViewStyles() {
  document.querySelectorAll('.project-view-btn').forEach(btn => {
    btn.setAttribute('aria-pressed', btn.dataset.view === projectViewMode ? 'true' : 'false');
  });
}

// 프로젝트 다시 진행하기 (완료 → 진행중)
async function reopenProject(projectId, profile) {
  try {
    // 첫 번째 미완료 할일 찾기 또는 마지막 할일을 미완료로 변경
    const { data: tasks, error: tasksError } = await supabase
      .from('project_tasks')
      .select('id')
      .eq('project_id', projectId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(1);

    if (tasksError) throw tasksError;

    if (tasks && tasks.length > 0) {
      // 마지막 할일을 미완료로 변경
      const { error: updateError } = await supabase
        .from('project_tasks')
        .update({ is_done: false, done_at: null })
        .eq('id', tasks[0].id);

      if (updateError) throw updateError;

      // 연결된 todos도 미완료로 변경
      await supabase
        .from('todos')
        .update({ is_done: false, done_at: null })
        .eq('project_task_id', tasks[0].id);
    }

    // 진행중 탭으로 전환
    activeProjectTab = 'in_progress';
    expandedProjectId = projectId;
    updateTabStyles();
    await loadProjects(profile);
  } catch (error) {
    console.error('Error reopening project:', error);
    toast('프로젝트 다시 진행 중 오류가 발생했습니다.');
  }
}

