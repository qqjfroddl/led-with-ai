// 프로젝트 끌어 옮기기 — 손잡이(.project-grip)를 끌어 같은 영역의 순서를 바꾸거나 다른 영역으로 보낸다.
// 포인터 이벤트라 마우스·손가락이 같은 코드로 움직인다. 저장은 onDrop에 맡긴다.
const START_PX = 5;   // 이만큼 움직여야 끌기(단순 클릭과 구분)
const EDGE_PX = 90;   // 화면 위·아래 끝에 가까우면 자동으로 스크롤(폰은 영역이 위아래로 쌓인다)

export function setupProjectDrag(grid, onDrop) {
  if (!grid || grid.dataset.dragBound) return;
  grid.dataset.dragBound = '1';
  let d = null;

  const distance = (r, x, y) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));

  const findTarget = (x, y) => {
    const g = grid.getBoundingClientRect();
    if (x < g.left - 24 || x > g.right + 24 || y < g.top - 24 || y > g.bottom + 24) return null; // 목록 밖 = 취소
    const group = [...grid.querySelectorAll('.lc-group')]
      .map((el) => ({ el, dist: distance(el.getBoundingClientRect(), x, y) }))
      .sort((a, b) => a.dist - b.dist)[0]?.el;
    if (!group) return null;
    const items = [...group.querySelectorAll('.project-card-compact')].filter((el) => el !== d.item);
    const before = items.find((el) => { const r = el.getBoundingClientRect(); return y < r.top + r.height / 2; });
    return { group, before: before || null, last: items[items.length - 1] || null };
  };

  const paint = () => {
    d.target = findTarget(d.x, d.y);
    grid.querySelectorAll('.is-drop-target').forEach((el) => { if (el !== d.target?.group) el.classList.remove('is-drop-target'); });
    d.line.hidden = !d.target;
    if (!d.target) return;
    const { group, before, last } = d.target;
    group.classList.add('is-drop-target');
    const g = group.getBoundingClientRect();
    const top = before ? before.getBoundingClientRect().top
      : last ? last.getBoundingClientRect().bottom
        : group.querySelector('.lc-drop-hint').getBoundingClientRect().top;
    d.line.style.cssText = `left:${g.left + 10}px;width:${Math.max(g.width - 10, 24)}px;top:${top - 1}px`;
  };

  const tick = () => {
    if (!d?.active) return;
    const dy = d.y < EDGE_PX ? -8 : d.y > window.innerHeight - EDGE_PX ? 8 : 0;
    if (dy) { window.scrollBy(0, dy); paint(); }
    d.raf = requestAnimationFrame(tick);
  };

  const finish = (drop) => {
    if (!d) return;
    const { active, item, target, line, raf } = d;
    cancelAnimationFrame(raf);
    line?.remove();
    grid.classList.remove('is-dragging');
    grid.querySelectorAll('.is-drop-target').forEach((el) => el.classList.remove('is-drop-target'));
    item.classList.remove('is-dragged');
    document.removeEventListener('keydown', onKey, true);
    d = null;
    if (drop && active && target) {
      onDrop({ id: item.dataset.projectId, category: target.group.dataset.category, beforeId: target.before?.dataset.projectId ?? null });
    }
  };
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } }

  grid.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.project-grip');
    if (!grip || d || e.button > 0) return;
    d = { item: grip.closest('.project-card-compact'), pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, active: false };
    grip.setPointerCapture(e.pointerId);
    document.addEventListener('keydown', onKey, true);
  });
  grid.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.pointerId) return;
    d.x = e.clientX; d.y = e.clientY;
    if (!d.active) {
      if (Math.hypot(d.x - d.x0, d.y - d.y0) < START_PX) return;
      d.active = true;
      d.line = document.createElement('div');
      d.line.className = 'lc-drop-line';
      document.body.appendChild(d.line);
      d.item.classList.add('is-dragged');
      // 비어 있던 영역이 위에 나타나도 잡은 항목이 손 밑에서 밀려나지 않게 스크롤로 맞춘다
      const top = d.item.getBoundingClientRect().top;
      grid.classList.add('is-dragging');
      window.scrollBy(0, d.item.getBoundingClientRect().top - top);
      d.raf = requestAnimationFrame(tick);
    }
    paint();
  });
  grid.addEventListener('pointerup', (e) => { if (e.pointerId === d?.pointerId) finish(true); });
  grid.addEventListener('pointercancel', (e) => { if (e.pointerId === d?.pointerId) finish(false); });
}
