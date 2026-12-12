import { api, canSnapGridCrossing, freePointOptions, kindNames, labelFor, node, resultError, verdicts } from './core.js';
import { icon } from './icons.js';
import { markdown } from './markdown.js';
import { mountBoard } from './board.js';

async function loadPractice() {
  const list = await api('/api/problems');
  const query = new URLSearchParams(location.search);
  const id = query.get('p') || list[0]?.id;
  if (!id) return null;
  const path = '/api/problems/' + encodeURIComponent(id);
  const [saved, initialAttempts] = await Promise.all([
    api(path + '/progress'), api(path + '/submissions'),
  ]);
  const problem = saved.problem || await api(path);
  return { list, id, path, saved, initialAttempts, problem };
}

export async function mountWorkspace(container, reference = null) {
  const data = reference
    ? { list: [], saved: { draft: structuredClone(reference.draft) }, initialAttempts: [], problem: reference.problem }
    : await loadPractice();
  if (!data) { container.replaceChildren(node('p', 'loading', '暂无题目。')); return; }
  const { list, id, path, saved, initialAttempts, problem } = data;
  const readOnly = Boolean(reference && !reference.apply);
  const signal = reference?.signal;
  let draft = saved.draft || { version: 1, ops: [], cursor: 0, hidden: [], answers: {}, view: null };
  let generation = saved.generation ?? 0;
  let objects = [], selected = [], pending = null, mode = 'select', answerRole = null;
  let working = false, saveTimer = null, toSave = null, saveRequest = null, attempts = initialAttempts;
  let restoring = false, restoreSource = null;
  let alertText = '', verdict = null;
  const alias = id => labelFor(problem, id);
  const crossingName = args => args.map(alias).join(' ∩ ');
  const gridCrossings = problem.objects.some(item => item.type !== 'Point' && canSnapGridCrossing(problem, item.type));
  const freeOptions = freePointOptions.filter(option => option.id !== 'grid' || problem.grid);
  let freeTarget = 'line';
  const ir = (ops = draft.ops.slice(0, draft.cursor)) => ({ version: 1, ops });
  const send = (name, extra = {}, ops) => reference ? reference.preview(ir(ops), extra.pair) : api(path + '/' + name, {
    method: 'POST', data: { revision: problem.revision, ir: ir(ops), ...extra },
  });
  const tool = (name, glyph, label, key, prefix = '') => `<button type="button" class="tool" data-mode="${name}" aria-label="${prefix}${label}" aria-keyshortcuts="${key}" title="${prefix}${label} (${key})">${icon(glyph)}<span>${prefix ? `<span class="tool-prefix">${prefix}</span>` : ''}${label}</span></button>`;
  const small = (id, glyph, label) => `<button type="button" class="icon-button" id="${id}" aria-label="${label}" title="${label}">${icon(glyph)}</button>`;
  const closeSidebar = small('close-sidebar', 'panel', '收起侧栏');

  container.className = 'workspace';
  container.innerHTML = `
    <aside class="sidebar" id="sidebar" aria-label="作图侧栏">
      ${reference ? '' : `<div class="rail-head">
        <div class="brand">${icon('mark')}格点作图</div>
        ${closeSidebar}
      </div>`}
      <section class="exercise" aria-labelledby="problem-title">
        <div class="problem-nav">
          <span class="problem-caption">题目</span>
          <div class="problem-picker">
            <h1 id="problem-title"></h1>
            ${reference ? '' : icon('chevron')}
            <select id="pick-problem" aria-label="切换题目" ${reference ? 'hidden' : ''}></select>
          </div>
          <div class="problem-arrows" ${list.length < 2 ? 'hidden' : ''}>
            ${small('previous-problem', 'previous', '上一题')}${small('next-problem', 'next', '下一题')}
          </div>
          ${reference ? closeSidebar : ''}
          <button class="text-button" id="toggle-statement" aria-controls="statement" aria-expanded="true">题面${icon('chevron')}</button>
          <button class="text-button" id="toggle-records" aria-controls="records" aria-expanded="false">${icon('history')}记录<span id="mobile-steps"></span></button>
        </div>
        <div class="statement prose" id="statement"></div>
      </section>
      <section class="records" id="records" aria-label="作图记录">
        <div class="section-head">
          ${reference ? '<h2>构造历史</h2>' : `<nav class="record-tabs" aria-label="切换记录">
            <button type="button" id="show-history" aria-controls="history" aria-pressed="true">构造历史</button>
            <button type="button" id="show-attempts" aria-controls="attempt-items" aria-pressed="false">提交记录<span id="attempt-count"></span></button>
          </nav>`}
          <span id="step-count"></span>
          ${small('close-records', 'close', '关闭记录')}
        </div>
        <div class="record-scroll" id="history">
          <button type="button" class="secondary history-restore" id="restore-previous" hidden></button>
          <div class="history-list" id="timeline"></div>
          <details class="known-list" open>
            <summary>已知对象${icon('chevron')}</summary><div id="known-items"></div>
          </details>
        </div>
        <div id="attempt-items" hidden></div>
      </section>
      <section class="answers" aria-labelledby="answer-heading">
        <div id="verdict" role="status" hidden></div>
        <h2 id="answer-heading">最终答案</h2>
        <div class="answer-slots" id="answer-slots"></div>
        <button type="button" class="primary" id="submit" ${readOnly ? 'hidden' : ''}>${reference ? '采用此参考图' : '提交评测'}</button>
      </section>
    </aside>
    <section class="main-column" aria-label="几何画板">
      <div class="toolbar">
        ${small('open-sidebar', 'panel', '展开侧栏')}
        <div class="tools" role="group" aria-label="作图工具" ${readOnly ? 'hidden' : ''}>
          ${tool('select', 'cursor', '浏览', 'V')}
          ${problem.tools.line ? tool('line', 'line', '作线', 'L', '过两点') : ''}
          ${problem.tools.intersect ? tool('intersect', 'intersect', '求交点', 'X') : ''}
          <button type="button" class="tool free-tool" data-mode="free" aria-label="任取点" aria-controls="free-targets" aria-expanded="false" aria-keyshortcuts="F" title="任取点 (F)">
            ${icon('free')}<span>任取点</span>${icon('chevron')}
          </button>
          <div id="free-targets" class="free-targets" role="group" aria-label="取点位置" hidden>
            ${freeOptions.map(({ id, label }) => `<button type="button" data-free-target="${id}">${icon(id)}${label}${icon('check')}</button>`).join('')}
          </div>
        </div>
        <div class="history-controls" role="group" aria-label="历史操作">
          ${readOnly ? `<button type="button" class="text-button" id="undo">${icon('previous')}上一步</button>
            <span id="replay-step"></span>
            <button type="button" class="text-button" id="redo">下一步${icon('next')}</button>`
            : small('undo', 'undo', '撤销') + small('redo', 'redo', '重做')}
        </div>
      </div>
      <div class="board-actions" role="group" aria-label="画板视图">
        ${small('zoom-out', 'minus', '缩小')}<span id="zoom-level" title="相对于初始视图的缩放比例"></span>${small('zoom-in', 'plus', '放大')}${small('fit', 'fit', '重置视图')}
      </div>
      <div class="board-viewport" id="board"></div>
      <div class="board-footer">
        <p id="tool-hint"></p>
        <p class="feedback" id="feedback" aria-live="polite" hidden></p>
        <div id="branch-actions" class="branch-actions" hidden></div>
        <span id="snap-info"></span>
        <span id="save-status" aria-live="polite"></span>
      </div>
    </section>
    <dialog class="restore-dialog" id="restore-dialog" aria-labelledby="restore-title" aria-describedby="restore-warning">
      <form method="dialog">
        <h2 id="restore-title">恢复作图记录</h2>
        <p id="restore-warning">恢复会覆盖当前作图进度和已选答案，且无法撤销。</p>
        <div class="restore-actions">
          <button class="secondary" value="cancel" autofocus>取消</button>
          <button class="primary" value="restore">覆盖并恢复</button>
        </div>
      </form>
    </dialog>`;

  const get = selector => container.querySelector(selector);
  const picker = get('#pick-problem');
  const freeTool = get('.free-tool');
  const freeMenu = get('#free-targets');
  const recordToggle = get('#toggle-records');
  const statementToggle = get('#toggle-statement');
  const compact = matchMedia('(max-width: 760px)');
  const shortLandscape = matchMedia('(max-width: 760px) and (max-height: 520px)');
  const saveStatus = get('#save-status');
  const zoomLevel = get('#zoom-level');
  const snapInfo = get('#snap-info');
  const objectRows = new Map();
  let hoveredRow = null, lastCursor = -1;
  for (const option of list) {
    const item = node('option', '', option.title);
    item.value = option.id;
    picker.append(item);
  }
  if (id) picker.value = id;
  function navigate(value) {
    location.search = '?p=' + encodeURIComponent(value);
  }
  picker.addEventListener('change', () => navigate(picker.value));
  const problemIndex = list.findIndex(entry => entry.id === id);
  for (const [selector, offset] of [['#previous-problem', -1], ['#next-problem', 1]]) {
    const destination = list[problemIndex + offset];
    const control = get(selector);
    control.disabled = !destination;
    if (destination) control.addEventListener('click', () => navigate(destination.id));
  }
  get('#problem-title').textContent = problem.title;
  get('#problem-title').title = problem.title;
  markdown(get('#statement'), problem.statement);
  function showAttempts(open) {
    if (reference || get('#history').hidden === open) return;
    get('#history').hidden = open;
    get('#attempt-items').hidden = !open;
    get('#show-attempts').setAttribute('aria-pressed', String(open));
    get('#show-history').setAttribute('aria-pressed', String(!open));
    if (!open) revealCurrentStep();
  }
  get('#show-attempts')?.addEventListener('click', () => showAttempts(true));
  get('#show-history')?.addEventListener('click', () => showAttempts(false));

  function showRecords(open) {
    if (container.classList.contains('records-open') === open) return;
    recordToggle.setAttribute('aria-expanded', String(open));
    container.classList.toggle('records-open', open);
    if (open) {
      showFreeMenu(false);
      revealCurrentStep();
    } else board.highlight(null);
  }
  recordToggle.addEventListener('click', () => showRecords(!container.classList.contains('records-open')));
  get('#close-records').addEventListener('click', () => {
    showRecords(false);
    recordToggle.focus();
  });
  function showStatement(open) {
    container.classList.toggle('statement-collapsed', !open);
    statementToggle.setAttribute('aria-expanded', String(open));
  }
  statementToggle.addEventListener('click', () => showStatement(container.classList.contains('statement-collapsed')));
  shortLandscape.addEventListener('change', () => showStatement(!shortLandscape.matches), { signal });
  showStatement(!shortLandscape.matches);
  function collapseSidebar(collapsed) {
    container.classList.toggle('sidebar-collapsed', collapsed);
    get(collapsed ? '#open-sidebar' : '#close-sidebar').focus({ preventScroll: true });
  }
  get('#close-sidebar').addEventListener('click', () => collapseSidebar(true));
  get('#open-sidebar').addEventListener('click', () => collapseSidebar(false));
  const restorePrevious = get('#restore-previous');
  if (saved.previous) {
    restorePrevious.hidden = false;
    restorePrevious.textContent = `恢复第 ${saved.previous.revision} 版草稿（${saved.previous.steps} 步）`;
    restorePrevious.addEventListener('click', () => requestRestore('draft', saved.previous.revision));
  }
  const restoreDialog = get('#restore-dialog');
  restoreDialog.addEventListener('close', () => {
    const source = restoreSource;
    restoreSource = null;
    if (source && restoreDialog.returnValue === 'restore') void restore(source);
  });

  const board = mountBoard(get('#board'), {
    pick: model => void pick(model),
    changeView: view => { draft.view = view; scheduleSave(true); },
    showZoom: percent => {
      const value = percent ? percent + '%' : '<1%';
      if (zoomLevel.textContent !== value) zoomLevel.textContent = value;
    },
    hover: model => {
      const row = objectRows.get(model?.id);
      if (row !== hoveredRow) {
        hoveredRow?.classList.remove('on-board');
        hoveredRow = row;
        hoveredRow?.classList.add('on-board');
      }
      let hint = '';
      if (model?.branch !== undefined) hint = '点击确认候选交点';
      else if (model?.freeOp) hint = '任取点 · ' + alias(model.id);
      else if (model?.crossing) hint = '交点 · ' + crossingName(model.crossing);
      else if (model) hint = '已吸附 · ' + alias(model.id);
      if (snapInfo.textContent !== hint) snapInfo.textContent = hint;
    },
  });
  signal?.addEventListener('abort', () => board.destroy(), { once: true });
  board.setProblem(problem, draft.view);

  function updateSaveStatus(text, error = '') {
    saveStatus.textContent = text;
    if (error) saveStatus.title = error;
    else saveStatus.removeAttribute('title');
    const parent = get(compact.matches && !error ? '#records' : '.board-footer');
    if (saveStatus.parentElement !== parent) parent.append(saveStatus);
  }

  function adaptLayout() {
    showRecords(false);
    get(compact.matches ? '.board-footer' : '.answers').prepend(get('#verdict'));
    updateSaveStatus(saveStatus.textContent, saveStatus.title);
    const help = get('#tool-hint');
    help.textContent = help.title = hint();
  }
  compact.addEventListener('change', adaptLayout, { signal });
  saveStatus.textContent = reference ? '' : '进度自动保存';
  adaptLayout();

  function feedback(message = '', kind = 'error') {
    alertText = message;
    const target = get('#feedback');
    target.className = 'feedback ' + kind;
    target.hidden = !message;
    target.textContent = target.title = message;
  }

  function hint() {
    if (working) return '正在计算…';
    if (pending) return '请选择一个候选交点。';
    if (compact.matches) {
      if (mode === 'free') return { line: '轻点线上任意位置取点', circle: '轻点圆周取点', grid: '轻点格子内任意位置取点' }[freeTarget];
      if (mode === 'line' && !selected.length) return '依次选择两个点作直线';
      if (mode === 'intersect' && !selected.length) return '依次选择两个相交的对象';
      if (mode === 'answer') return `选择${kindNames[answerRole.type]}作为答案 ${answerRole.id}`;
    }
    if (mode === 'free') {
      return {
        line: '靠近一条线，出现吸附标记后点击取点。',
        circle: '靠近圆周，出现吸附标记后点击取点。',
        grid: '移到某个格子内，点击所需位置取点。',
      }[freeTarget];
    }
    if (mode === 'line') {
      return selected.length ? '已选择 ' + alias(selected[0]) + '，请选择第二个点。' : gridCrossings
        ? '依次点两个点。格点、已知图形与格线的交点可直接点选。' : '依次点击两个已知点、构造点或允许的格点。';
    }
    if (mode === 'intersect') return selected.length ? '已选择 ' + alias(selected[0]) + '，请点击第二个对象。' :
      problem.grid?.intersections ? '分别点两个对象。可以点格线，再点一条线或圆。' : '分别点击两个线或圆上的位置。';
    if (mode === 'answer') return '点击画板上的' + kindNames[answerRole.type] + '作为答案 ' + answerRole.id + '。' +
      (answerRole.type === 'Point' && gridCrossings ? '可直接点选已知图形与格线的交点。' : '');
    return compact.matches ? '轻点查看对象，拖动画板平移' : '点击查看对象 · 拖动平移 · 滚轮缩放';
  }

  function eyeButton(id) {
    const hidden = draft.hidden.includes(id);
    const button = node('button', 'icon-button eye-button');
    button.type = 'button';
    button.title = (hidden ? '显示 ' : '隐藏 ') + alias(id);
    button.setAttribute('aria-label', button.title);
    button.disabled = working || readOnly;
    button.classList.toggle('is-hidden', hidden);
    button.innerHTML = icon(hidden ? 'hidden' : 'eye');
    button.addEventListener('click', () => toggleHidden(id));
    return button;
  }

  function revealCurrentStep() {
    const scroller = get('.record-scroll');
    const current = get('.history-row.current');
    if (!current || !scroller.clientHeight) return;
    const row = current.getBoundingClientRect();
    const area = scroller.getBoundingClientRect();
    if (row.bottom > area.bottom) scroller.scrollTop += row.bottom - area.bottom;
    else if (row.top < area.top) scroller.scrollTop -= area.top - row.top;
  }

  function registerObject(row, id) {
    objectRows.set(id, row);
    row.addEventListener('pointerenter', () => board.highlight(id));
    row.addEventListener('pointerleave', () => board.highlight(null));
  }

  function renderTimeline() {
    const timeline = get('#timeline');
    const scroller = get('.record-scroll');
    const previousScroll = scroller.scrollTop;
    objectRows.clear();
    timeline.replaceChildren();
    for (const [index, op] of [null, ...draft.ops].entries()) {
      const row = node('div', 'history-row' + (draft.cursor === index ? ' current' : '') + (index > draft.cursor ? ' future' : ''));
      const button = node('button', 'history-jump');
      button.type = 'button';
      button.disabled = working;
      if (draft.cursor === index) button.setAttribute('aria-current', 'step');
      button.dataset.step = index;
      let description = '初始图形';
      if (op?.op === 'line') description = '过 ' + op.args.map(alias).join('、') + ' 作线 → ' + op.id;
      else if (op?.op === 'intersect') description = crossingName(op.args) + ' → ' + op.id + (op.branch > 0 ? '（分支 2）' : '');
      else if (op) description = '在 ' + alias(op.args[0]) + (op.op === 'pointInCell' ? ' 内' : ' 上') + '任取点 → ' + op.id;
      button.title = description;
      const number = node('span', 'step-number', index);
      if (!op) number.innerHTML = icon('grid');
      button.append(number, node('span', 'step-description', description));
      button.addEventListener('click', () => void jump(index));
      row.append(button);
      if (op && index <= draft.cursor) {
        if (!readOnly) row.append(eyeButton(op.id));
        registerObject(row, op.id);
      }
      timeline.append(row);
    }
    const known = get('#known-items');
    known.replaceChildren();
    for (const item of problem.objects) {
      const row = node('div', 'known-row');
      const choice = node('button', 'known-choice');
      choice.innerHTML = icon(item.type.toLowerCase());
      choice.title = alias(item.id);
      choice.append(node('span', 'object-name', choice.title));
      row.classList.toggle('selected', selected.includes(item.id));
      choice.type = 'button';
      choice.disabled = working || draft.hidden.includes(item.id);
      choice.append(node('span', 'muted', kindNames[item.type]));
      choice.addEventListener('click', () => {
        showRecords(false);
        void pick(item);
      });
      row.append(choice);
      if (!readOnly) row.append(eyeButton(item.id));
      registerObject(row, item.id);
      known.append(row);
    }
    scroller.scrollTop = previousScroll;
    if (lastCursor !== draft.cursor) revealCurrentStep();
    lastCursor = draft.cursor;
  }

  function renderAttempts() {
    if (reference) return;
    get('#attempt-count').textContent = attempts.length ? '(' + attempts.length + ')' : '';
    const target = get('#attempt-items');
    target.replaceChildren();
    if (!attempts.length) { target.append(node('p', 'muted', '还没有提交。')); return; }
    for (const row of attempts) {
      const item = node('div', 'attempt-row');
      const time = new Date(row.submitted);
      item.append(node('span', 'status-tag ' + row.status, row.status),
        node('span', '', verdicts[row.status]?.[0] || row.status),
        node('span', 'muted', row.steps + ' 步 · ' + (row.revision === problem.revision ? '' : '版本 ' + row.revision + ' · ') + new Intl.DateTimeFormat('zh-CN', {
          month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
        }).format(time)));
      const restoreButton = node('button', 'text-button restore-attempt', '恢复');
      restoreButton.type = 'button';
      restoreButton.setAttribute('aria-label', '恢复提交 #' + row.id);
      restoreButton.addEventListener('click', () => requestRestore('submission', row.id));
      item.append(restoreButton);
      target.append(item);
    }
  }

  function chosen(role) { return Object.hasOwn(draft.answers, role.id) ? draft.answers[role.id] : null; }

  function render() {
    const help = get('#tool-hint');
    help.textContent = help.title = hint();
    if (mode !== 'free' && !freeMenu.hidden) showFreeMenu(false);
    get('#step-count').textContent = `${draft.cursor} / ${problem.maxSteps} 步`;
    recordToggle.title = `构造历史 · ${draft.cursor} / ${problem.maxSteps} 步`;
    get('#mobile-steps').textContent = `${draft.cursor} 步`;
    if (readOnly) get('#replay-step').textContent = `${draft.cursor} / ${draft.ops.length}`;
    get('#board').dataset.mode = mode;
    get('#undo').disabled = working || draft.cursor === 0;
    get('#redo').disabled = working || draft.cursor === draft.ops.length;
    get('#submit').disabled = working || readOnly || (!reference && !problem.answers.every(chosen));
    restorePrevious.disabled = working;
    for (const button of container.querySelectorAll('.restore-attempt')) button.disabled = working;
    for (const button of container.querySelectorAll('[data-mode]')) {
      if (button.tagName !== 'BUTTON') continue;
      button.setAttribute('aria-pressed', button.dataset.mode === mode);
      button.disabled = working || readOnly;
    }
    const slots = get('#answer-slots');
    slots.replaceChildren();
    for (const role of problem.answers) {
      const value = chosen(role);
      const b = node('button', 'answer-slot' + (value ? ' filled' : ''));
      b.type = 'button';
      b.disabled = working || readOnly;
      b.dataset.role = role.id;
      b.setAttribute('aria-pressed', mode === 'answer' && answerRole?.id === role.id);
      b.append(node('strong', '', role.id), node('span', '', value ? alias(value) : '选' + kindNames[role.type]));
      b.title = role.id + ' · ' + (value ? alias(value) : '选择' + kindNames[role.type]);
      b.setAttribute('aria-label', b.title);
      b.addEventListener('click', () => changeMode('answer', role));
      slots.append(b);
    }
    const branches = get('#branch-actions');
    branches.hidden = !pending;
    branches.replaceChildren();
    if (pending) {
      branches.append(node('span', '', '候选交点'));
      for (const candidate of pending.candidates) {
        const button = node('button', 'secondary', '交点 ' + (candidate.branch + 1));
        button.type = 'button';
        button.disabled = working;
        button.addEventListener('click', () => void confirmBranch(candidate.branch));
        branches.append(button);
      }
      const cancel = node('button', 'text-button', '取消');
      cancel.type = 'button';
      cancel.disabled = working;
      cancel.addEventListener('click', cancelBranches);
      branches.append(cancel);
    }
    for (const button of container.querySelectorAll('[data-free-target]')) {
      button.setAttribute('aria-pressed', button.dataset.freeTarget === freeTarget);
      button.disabled = working;
    }
    renderTimeline();
    const marker = get('#verdict');
    marker.hidden = !verdict;
    marker.replaceChildren();
    if (verdict) {
      const [title, detail] = verdicts[verdict.status];
      const message = verdict.code === 'coordinate_dependency'
        ? '当前图形通过，但复核时未满足条件。请检查作图是否依赖固定坐标或某次任取点。' : detail;
      marker.className = 'verdict ' + verdict.status;
      const copy = node('div', 'verdict-copy');
      copy.append(node('strong', '', title));
      if (message) copy.append(node('span', '', message));
      marker.append(node('span', 'status-tag ' + verdict.status, verdict.status), copy);
    }
    board.setScene({ objects, hidden: draft.hidden, selected, candidates: pending?.candidates || [], answers: draft.answers,
      mode, type: answerRole?.type || null, freeTarget });
  }

  function changeMode(next, role = null) {
    if (working || readOnly) return;
    if (compact.matches) verdict = null;
    showFreeMenu(false);
    showRecords(false);
    mode = next;
    answerRole = role;
    selected = [];
    pending = null;
    feedback();
    render();
  }

  function showFreeMenu(open) {
    freeMenu.hidden = !open;
    freeTool.setAttribute('aria-expanded', String(open));
  }

  function toggleFreeTool() {
    if (working || readOnly) return;
    if (mode !== 'free') changeMode('free');
    showFreeMenu(freeMenu.hidden);
  }

  function cancelBranches() {
    if (working) return;
    if (!pending?.direct) selected = [];
    pending = null;
    feedback();
    render();
  }

  function toggleHidden(id) {
    if (working || readOnly) return;
    const hidden = new Set(draft.hidden);
    if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
    draft.hidden = [...hidden];
    selected = selected.filter(value => value !== id);
    pending = null;
    scheduleSave();
    render();
  }

  function pruneAnswers() {
    const ids = new Set([...problem.objects, ...draft.ops.slice(0, draft.cursor)].map(item => item.id));
    draft.answers = Object.fromEntries(Object.entries(draft.answers).filter(([, id]) => ids.has(id) || id.startsWith('gp:')));
  }

  async function jump(cursor) {
    if (working || cursor < 0 || cursor > draft.ops.length || cursor === draft.cursor) return;
    await run(async () => {
      const result = await send('preview', {}, draft.ops.slice(0, cursor));
      if (result.status !== 'OK') throw new Error(resultError(result));
      draft.cursor = cursor;
      showAttempts(false);
      verdict = null;
      selected = [];
      pending = null;
      if (!readOnly) pruneAnswers();
      objects = result.objects;
      scheduleSave();
    });
  }

  async function run(action) {
    working = true;
    feedback();
    render();
    try { await action(); }
    catch (error) { feedback(error.message); }
    finally { working = false; render(); }
  }

  function requestRestore(source, id) {
    if (working || restoreDialog.open) return;
    restoreSource = { source, id };
    restoreDialog.returnValue = 'cancel';
    restoreDialog.showModal();
  }

  async function restore(source) {
    if (working) return;
    restoring = true;
    clearTimeout(saveTimer);
    await run(async () => {
      await saveRequest;
      const result = await api(path + '/restore', {
        method: 'POST', data: { revision: problem.revision, generation, ...source },
      });
      toSave = null;
      draft = result.draft;
      generation = result.generation;
      objects = result.objects;
      verdict = null;
      mode = 'select';
      answerRole = null;
      selected = [];
      pending = null;
      board.setProblem(problem, draft.view);
      showAttempts(false);
      showRecords(false);
      updateSaveStatus('进度已恢复');
      feedback('已恢复作图记录。', 'success');
    });
    restoring = false;
    if (toSave) void flush();
  }

  async function append(...additions) {
    if (draft.cursor + additions.length > problem.maxSteps) throw new Error('已达到本题的作图步数上限。');
    const next = additions.map((op, index) => ({ id: 's' + (draft.cursor + index + 1), ...op }));
    const ops = [...draft.ops.slice(0, draft.cursor), ...next];
    const result = await send('preview', {}, ops);
    if (result.status !== 'OK') throw new Error(resultError(result));
    const obsolete = new Set(draft.ops.slice(draft.cursor).map(item => item.id));
    draft.hidden = draft.hidden.filter(id => !obsolete.has(id));
    draft.ops = ops;
    draft.cursor += next.length;
    showAttempts(false);
    verdict = null;
    pruneAnswers();
    objects = result.objects;
    selected = [];
    pending = null;
    scheduleSave();
    return next.at(-1).id;
  }

  function chooseAnswer(id) {
    if (chosen(answerRole) !== id) verdict = null;
    draft.answers = { ...draft.answers, [answerRole.id]: id };
    answerRole = problem.answers.find(role => !chosen(role)) || null;
    mode = answerRole ? 'answer' : 'select';
    selected = [];
    pending = null;
    feedback();
    scheduleSave();
  }

  async function useCrossing(args, branch) {
    const op = { op: 'intersect', args, branch };
    if (mode === 'line' && selected.length) {
      const id = 's' + (draft.cursor + 1);
      await append(op, { op: 'line', args: [selected[0], id] });
      return;
    }
    const id = await append(op);
    if (mode === 'line') selected = [id];
    if (mode === 'answer') chooseAnswer(id);
  }

  async function pickCrossing(model) {
    const needed = mode === 'line' && selected.length ? 2 : 1;
    if (draft.cursor + needed > problem.maxSteps) { feedback('剩余步数不足以记录交点和所需构造。'); return; }
    await run(async () => {
      const args = model.crossing;
      const result = await send('probe', { pair: args });
      if (result.status !== 'OK') throw new Error(resultError(result));
      const branch = board.nearestCrossingBranch(model, result.candidates);
      if (branch === null) pending = { args, candidates: result.candidates, direct: true };
      else await useCrossing(args, branch);
    });
  }

  async function confirmBranch(branch) {
    if (working || !pending) return;
    const { args, direct } = pending;
    await run(() => direct ? useCrossing(args, branch) : append({ op: 'intersect', args, branch }));
  }

  async function pick(model) {
    if (working) return;
    if (!model) {
      if (mode !== 'select') feedback('未选中可用对象，请靠近目标后再点击。', 'notice');
      else if (alertText) feedback();
      return;
    }
    if (model.branch !== undefined) { await confirmBranch(model.branch); return; }
    if (pending) return;
    const { id, type } = model;
    if (mode === 'select') {
      feedback(model.crossing ? '交点 · ' + crossingName(model.crossing) : alias(id) + ' · ' + kindNames[type], 'notice');
      return;
    }
    if (mode === 'free') {
      if (model.freeOp) await run(() => append(model.freeOp));
      else feedback('请在画板上点选目标位置。', 'notice');
      return;
    }
    if (model.crossing) { await pickCrossing(model); return; }
    if (mode === 'answer') {
      if (type !== answerRole.type || /^g[xy]:/.test(id)) { feedback('请点选' + kindNames[answerRole.type] + '。'); return; }
      chooseAnswer(id);
      render();
      return;
    }
    if (draft.cursor >= problem.maxSteps) { feedback('已达到本题的作图步数上限。'); return; }
    if ((mode === 'line') !== (type === 'Point')) {
      feedback(mode === 'line' ? '请选择点。' : '请选择直线、射线、线段或圆。');
      return;
    }
    if (selected.includes(id)) { feedback('请选择另一个对象。'); return; }
    if (!selected.length) { selected = [id]; feedback(); render(); return; }
    const args = [selected[0], id];
    if (mode === 'line') await run(() => append({ op: 'line', args }));
    else {
      await run(async () => {
        const result = await send('probe', { pair: args });
        if (result.status !== 'OK') throw new Error(resultError(result));
        if (result.candidates.length === 1) await append({ op: 'intersect', args, branch: result.candidates[0].branch });
        else { selected = args; pending = { args, candidates: result.candidates }; }
      });
    }
  }

  function scheduleSave(delay = false) {
    if (reference) return;
    toSave = structuredClone(draft);
    updateSaveStatus('正在保存…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void flush(), delay ? 250 : 0);
  }

  function flush(keepalive = false) {
    if (saveRequest || restoring || !toSave) return saveRequest;
    const snapshot = toSave;
    toSave = null;
    saveRequest = saveSnapshot(snapshot, keepalive);
    return saveRequest;
  }

  async function saveSnapshot(snapshot, keepalive) {
    let success = false;
    try {
      await api(path + '/progress', { method: 'PUT', data: { revision: problem.revision, draft: snapshot, generation }, keepalive });
      success = true;
      updateSaveStatus(toSave ? '正在保存…' : '进度已保存');
    } catch (error) {
      toSave ||= snapshot;
      updateSaveStatus('保存失败', error.message);
    } finally {
      saveRequest = null;
      if (success && toSave) void flush(keepalive);
    }
  }

  const start = await send('preview');
  if (signal?.aborted) return;
  if (start.status !== 'OK') throw new Error(resultError(start));
  objects = start.objects;
  container.querySelectorAll('button[data-mode]').forEach(button => {
    button.addEventListener('click', button === freeTool ? toggleFreeTool : () => changeMode(button.dataset.mode));
  });
  container.querySelectorAll('[data-free-target]').forEach(button => button.addEventListener('click', () => {
    if (working) return;
    freeTarget = button.dataset.freeTarget;
    changeMode('free');
    freeTool.focus({ preventScroll: true });
  }));
  document.addEventListener('pointerdown', event => {
    if (!freeMenu.hidden && !freeMenu.contains(event.target) && !freeTool.contains(event.target)) showFreeMenu(false);
    if (container.classList.contains('records-open') && !event.target.closest('#records, #toggle-records, #restore-dialog')) showRecords(false);
  }, { signal });
  get('#undo').addEventListener('click', () => void jump(draft.cursor - 1));
  get('#redo').addEventListener('click', () => void jump(draft.cursor + 1));
  get('#zoom-in').addEventListener('click', () => board.zoom(1.25));
  get('#zoom-out').addEventListener('click', () => board.zoom(0.8));
  get('#fit').addEventListener('click', () => board.fit());
  get('#submit').addEventListener('click', () => {
    if (reference) {
      reference.apply?.(structuredClone(draft));
      return;
    }
    void run(async () => {
      const ops = draft.ops.slice(0, draft.cursor);
      const visibleIds = new Set([...problem.objects, ...ops].map(item => item.id));
      const presentation = { hidden: draft.hidden.filter(id => visibleIds.has(id)), view: draft.view };
      const result = await send('submissions', { answers: draft.answers, presentation }, ops);
      verdict = result;
      if (result.status !== 'AC') {
        draft.answers = {};
        scheduleSave();
      }
      attempts = [result, ...attempts].slice(0, 10);
      renderAttempts();
    });
  });
  if (!reference) {
    window.addEventListener('online', () => void flush());
    window.addEventListener('pagehide', () => void flush(true));
  }
  document.addEventListener('keydown', event => {
    if (restoreDialog.open || event.target.closest?.('input,textarea,select,[contenteditable]') || working) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
      event.preventDefault();
      void jump(draft.cursor + (key === 'y' || event.shiftKey ? 1 : -1));
    } else if (key === 'escape') {
      if (container.classList.contains('records-open')) {
        event.preventDefault();
        showRecords(false);
        recordToggle.focus();
      } else if (!freeMenu.hidden) {
        event.preventDefault();
        showFreeMenu(false);
        freeTool.focus({ preventScroll: true });
      } else if (pending) cancelBranches(); else changeMode('select');
    }
    else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      const target = { v: 'select', l: 'line', x: 'intersect', f: 'free' }[key];
      if (target === 'free') toggleFreeTool();
      else if (target && container.querySelector(`button[data-mode="${target}"]`)) changeMode(target);
    }
  }, { signal });
  renderAttempts();
  render();
}
