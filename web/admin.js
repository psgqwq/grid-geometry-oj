import { api, kindNames, node } from './core.js';
import { icon } from './icons.js';
import { markdown } from './markdown.js';
import { mountBoard } from './board.js';

const rules = {
  samePoint: ['点重合', '点、点'],
  distinct: ['两点不同', '点、点'],
  collinear: ['共线', '待验证点、直线起点、直线另一点'],
  perpendicular: ['垂直', '第一对点、第二对点'],
  equalLength: ['等长', '第一对点、第二对点'],
  lengthRatio: ['长度比例', '第一对点、第二对点；第一段 = 倍率 × 第二段'],
  onRay: ['位于射线上', '待验证点、射线起点、方向点'],
  onExtension: ['位于延长线上', '待验证点、线段起点、越过的终点'],
  onObject: ['位于几何对象上', '点、直线/线段/射线/圆'],
  sameLine: ['直线重合', '直线、直线'],
  sameCircle: ['圆重合', '圆、圆'],
  equalAngle: ['角相等', '两个角各按端点、顶点、端点填写'],
  insideGrid: ['点在网格内', '待验证点'],
};
const types = Object.entries(kindNames);
const precisions = [100, 200, 500, 1000].map(value => [value, value + ' 位']);
const bounds = ['xMin', 'xMax', 'yMin', 'yMax'];
const blank = () => ({
  version: 1, id: '', title: '', statement: '', definition: '',
  objects: [{ id: 'A', type: 'Point', x: '0', y: '0' }],
  grid: { xMin: 0, xMax: 7, yMin: 0, yMax: 5, points: true, intersections: true },
  view: { xMin: -0.5, xMax: 7.5, yMin: -0.5, yMax: 5.5 },
  tools: { line: true, intersect: true, pairs: ['linear-linear', 'linear-circle', 'circle-circle'] },
  maxSteps: 24, precision: { start: 100, max: 1000 }, tolerance: '0.000000000001',
  answers: [{ id: 'X', type: 'Point' }],
  alternatives: [[{ op: 'samePoint', args: ['@X', 'A'] }]],
});

function input(value, update, { type = 'text', placeholder = '', multiline = false, attributes = {} } = {}) {
  const field = node(multiline ? 'textarea' : 'input');
  if (!multiline) field.type = type;
  field.value = value ?? '';
  field.placeholder = placeholder;
  for (const [key, datum] of Object.entries(attributes)) field.setAttribute(key, datum);
  field.addEventListener('input', () => update(type === 'number' ? field.valueAsNumber : field.value));
  return field;
}

function label(name, element) {
  const wrapper = node('label', 'field');
  wrapper.append(node('span', '', name), element);
  return wrapper;
}

function menu(choices, value, update) {
  const field = node('select');
  for (const [id, text] of choices) {
    const option = node('option', '', text);
    option.value = id;
    field.append(option);
  }
  field.value = value;
  field.addEventListener('change', () => update(field.value));
  return field;
}

function check(name, value, update) {
  const wrapper = node('label', 'check');
  const field = node('input');
  field.type = 'checkbox';
  field.checked = value;
  field.addEventListener('change', () => update(field.checked));
  wrapper.append(field, name);
  return wrapper;
}

function button(name, fn, className = 'secondary') {
  const el = node('button', className, name);
  el.type = 'button';
  el.addEventListener('click', fn);
  return el;
}

export async function mountAdmin(container, { alreadyAuthenticated = false } = {}) {
  container.className = 'admin-page';
  document.querySelector('.topbar .brand').insertAdjacentHTML('afterbegin', icon('mark'));
  if (alreadyAuthenticated) {
    editor(container, null, await api('/api/admin/problems'));
    return;
  }
  const auth = node('section', 'admin-login');
  auth.append(node('h1', '', '题目编辑器'));
  const form = node('form');
  const secret = node('input');
  secret.type = 'password';
  secret.required = true;
  secret.autocomplete = 'current-password';
  const login = node('button', 'primary', '打开编辑器');
  const errorBox = node('p', 'error');
  errorBox.setAttribute('aria-live', 'polite');
  form.append(label('管理员密钥', secret), login, errorBox);
  auth.append(form);
  container.replaceChildren(auth);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const key = secret.value;
    login.disabled = true;
    errorBox.textContent = '';
    try {
      const list = await api('/api/admin/problems', { key });
      editor(container, key, list);
    } catch (error) { errorBox.textContent = error.message; }
    finally { login.disabled = false; }
  });
}

function editor(container, key, entries) {
  container.innerHTML = `
    <div class="admin-title"><h1>题目编辑器</h1>
      <div class="admin-actions"><button class="secondary" id="new-problem">新建题目</button><button class="secondary" id="admin-preview">预览</button><button class="primary" id="save-problem">保存题目</button></div>
    </div>
    <p id="admin-feedback" class="feedback" role="status" hidden></p>
    <div class="editor-layout">
      <aside class="editor-library">
        <label class="field"><span>打开题目</span><select id="published"></select></label>
        <details class="problem-manager" open>
          <summary>题目显示与排序</summary>
          <fieldset id="manager-actions" aria-label="管理题目列表"><div id="managed-problems"></div></fieldset>
        </details>
      </aside>
      <section class="editor-form">
        <nav class="editor-tabs" aria-label="题目设置">
          <button data-tab="text">题面</button><button data-tab="geometry">初始图形</button><button data-tab="judge">判题设置</button>
        </nav>
        <div id="fields"></div>
      </section>
      <section class="editor-preview">
        <div class="board-head"><h2>选手视图</h2><button id="preview-fit" class="icon-button" aria-label="重置视图" title="重置视图">${icon('fit')}</button></div>
        <p id="preview-help" class="muted">点击「预览」检查题面和初始图形。</p>
        <div class="prose preview-statement" id="preview-statement"></div>
        <div id="preview-board" class="board-viewport"></div>
      </section>
    </div>`;
  const $ = selector => container.querySelector(selector);
  const header = document.querySelector('.topbar');
  header.insertBefore($('.admin-title'), header.querySelector('nav'));
  const fields = $('#fields');
  const select = $('#published');
  const library = $('.problem-manager');
  const narrowEditor = matchMedia('(max-width: 1120px)');
  library.open = !narrowEditor.matches;
  narrowEditor.addEventListener('change', () => { library.open = !narrowEditor.matches; });
  const board = mountBoard($('#preview-board'), { pick() {}, changeView() {}, hover() {} });
  let current = null, p = blank(), tab = 'text', busy = false;
  let judgingMode, conditions, targets;

  function status(text = '', kind = '') {
    const message = $('#admin-feedback');
    message.hidden = !text;
    message.className = 'feedback ' + kind;
    message.textContent = text;
  }

  function setBusy(value) {
    busy = value;
    for (const button of header.querySelectorAll('.admin-actions button')) button.disabled = value;
    select.disabled = value;
    $('#manager-actions').disabled = value;
  }

  function renderManager() {
    const managed = $('#managed-problems');
    managed.replaceChildren();
    for (const [index, entry] of entries.entries()) {
      const item = node('div', 'managed-problem');
      item.dataset.managedProblem = entry.problem.id;
      if (entry === current) item.setAttribute('aria-current', 'true');
      const name = button(entry.problem.title, () => load(entry), 'text-button managed-title');
      name.title = entry.problem.title;
      const state = node('span', entry.published ? 'published-state' : 'muted', entry.published ? '已显示' : '已隐藏');
      const actions = node('div', 'managed-actions');
      const up = button('', () => void moveProblem(index, -1), 'icon-button move-up');
      const down = button('', () => void moveProblem(index, 1), 'icon-button');
      up.innerHTML = down.innerHTML = icon('chevron');
      up.title = '上移';
      down.title = '下移';
      up.setAttribute('aria-label', '上移 ' + entry.problem.title);
      down.setAttribute('aria-label', '下移 ' + entry.problem.title);
      up.disabled = index === 0;
      down.disabled = index === entries.length - 1;
      const visibility = button('', () => void toggleVisibility(entry), 'icon-button');
      visibility.innerHTML = icon(entry.published ? 'eye' : 'hidden');
      visibility.title = entry.published ? '隐藏' : '显示';
      visibility.dataset.visibility = '';
      visibility.setAttribute('aria-label', visibility.title + ' ' + entry.problem.title);
      actions.append(state, up, down, visibility);
      item.append(name, actions);
      managed.append(item);
    }
  }

  function updateList() {
    const choices = [['', '新题目'], ...entries.map(row => [row.problem.id, row.problem.title])];
    select.replaceChildren(...choices.map(([value, text]) => {
      const option = node('option', '', text);
      option.value = value;
      return option;
    }));
    select.value = current?.problem.id || '';
    renderManager();
  }

  async function updateManagement(action) {
    if (busy) return;
    setBusy(true);
    status('正在更新…', 'notice');
    try {
      status(await action(), 'success');
      updateList();
    } catch (error) { status(error.message, 'error'); }
    finally { setBusy(false); }
  }

  function toggleVisibility(entry) {
    return updateManagement(async () => {
      const path = '/api/admin/problems/' + encodeURIComponent(entry.problem.id) + '/visibility';
      const result = await api(path, { key, method: 'PUT', data: { published: !entry.published } });
      entry.published = result.published;
      return entry.published ? '题目已显示。' : '题目已隐藏。';
    });
  }

  function moveProblem(index, offset) {
    const next = index + offset;
    if (next < 0 || next >= entries.length) return;
    return updateManagement(async () => {
      const reordered = [...entries];
      [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
      await api('/api/admin/problems/order', { key, method: 'PUT', data: { ids: reordered.map(entry => entry.problem.id) } });
      entries = reordered;
      return '题目顺序已保存。';
    });
  }

  function load(row) {
    current = row || null;
    p = current ? structuredClone(current.problem) : blank();
    judgingMode = p.answerPoints ? 'coordinates' : 'constraints';
    conditions = p.alternatives?.[0] ?? [];
    targets = new Map(p.answers.map(role => [role, p.answerPoints?.[role.id] ?? { x: '', y: '' }]));
    tab = 'text';
    updateList();
    render();
    fields.scrollTop = 0;
    if (narrowEditor.matches) library.open = false;
    status();
    board.setProblem(null);
    board.setScene({ objects: [] });
    $('#preview-statement').replaceChildren();
    $('#preview-help').textContent = '点击「预览」检查题面和初始图形。';
    $('#preview-help').hidden = false;
    if (current) void action(false, true);
  }

  const textField = (name, target, key, options) => label(name, input(target[key], value => { target[key] = value; }, options));
  const numberField = (name, target, key) => textField(name, target, key, { type: 'number', attributes: { step: 'any' } });

  function group(title, ...children) {
    const panel = node('section', 'editor-group');
    panel.append(node('h3', '', title), ...children);
    return panel;
  }

  function row(...children) {
    const div = node('div', 'fields-row');
    div.append(...children);
    return div;
  }

  function remove(list, index) {
    return button('移除', () => { list.splice(index, 1); render(); }, 'text-button danger');
  }

  function general() {
    const idField = input(p.id, value => { p.id = value; }, { placeholder: '如 example-grid' });
    idField.readOnly = Boolean(current);
    fields.append(
      row(label('题目 ID', idField), textField('题目名称', p, 'title')),
      textField('题面 · Markdown / LaTeX', p, 'statement', {
        multiline: true, attributes: { rows: 9 }, placeholder: '用 $...$ 写行内公式，用 $$...$$ 写独立公式。',
      }),
      textField('初始图形的准确数学定义 · 仅管理员可见', p, 'definition', {
        multiline: true, attributes: { rows: 5 }, placeholder: '记录初始对象如何定义，以及高精度坐标如何得到。',
      }),
    );
  }

  function geometry() {
    const objectList = group('已知对象', node('p', 'muted', '坐标和半径平方可填写十进制数或分数，例如 0.25 或 1/4。直线、线段和射线以两点定义，射线从第一点朝向第二点。'));
    for (const [index, item] of p.objects.entries()) {
      const type = label('类型', menu(types, item.type, type => {
        const base = { id: item.id, type };
        if (item.label) base.label = item.label;
        p.objects[index] = type === 'Point' ? { ...base, x: item.x ?? '0', y: item.y ?? '0' }
          : type === 'Circle' ? { ...base, x: item.x ?? '0', y: item.y ?? '0', radiusSquared: '1' }
            : { ...base, a: item.a ?? '', b: item.b ?? '' };
        render();
      }));
      let params;
      if (item.diameter) params = [textField('直径起点 ID', item.diameter, 0), textField('直径终点 ID', item.diameter, 1)];
      else if (item.type === 'Point' || item.type === 'Circle') {
        params = [textField('x', item, 'x'), textField('y', item, 'y')];
        if (item.type === 'Circle') params.push(textField('半径平方', item, 'radiusSquared'));
      } else params = [textField('第一点 ID', item, 'a'), textField('第二点 ID', item, 'b')];
      const nickname = label('显示名称', input(item.label, value => { if (value) item.label = value; else delete item.label; }));
      const box = node('div', 'editor-item');
      box.append(row(textField('对象 ID', item, 'id'), type, nickname));
      if (item.type === 'Circle') box.append(check('仅显示直径左侧的半圆', Boolean(item.diameter), enabled => {
        if (enabled) {
          delete item.x;
          delete item.y;
          delete item.radiusSquared;
          item.diameter = ['', ''];
        } else {
          delete item.diameter;
          Object.assign(item, { x: '0', y: '0', radiusSquared: '1' });
        }
        render();
      }));
      box.append(row(...params), remove(p.objects, index));
      objectList.append(box);
    }
    objectList.append(button('添加对象', () => {
      p.objects.push({ id: '', type: 'Point', x: '0', y: '0' });
      render();
    }));
    const grid = group('网格', check('显示单位网格', Boolean(p.grid), enabled => { p.grid = enabled ? blank().grid : null; render(); }));
    if (p.grid) {
      grid.append(row(...bounds.map(key => numberField(key, p.grid, key))),
        check('允许使用已知格点', p.grid.points, value => { p.grid.points = value; }),
        check('允许已有对象与网格线求交', p.grid.intersections, value => { p.grid.intersections = value; }));
      const origin = p.grid.origin ?? { x: '0', y: '0' };
      grid.append(node('p', 'muted', '原点坐标指格点编号 (0,0) 在出题坐标系中的位置。'),
        row(...['x', 'y'].map(axis => label('网格原点 ' + axis, input(origin[axis], value => {
          origin[axis] = value;
          if (origin.x === '0' && origin.y === '0') delete p.grid.origin;
          else p.grid.origin = origin;
        })))));
    }
    fields.append(objectList, grid, group('初始视图', row(...bounds.map(key => numberField(key, p.view, key)))));
  }

  function constraintFields() {
    const panel = group('判题约束', node('p', 'muted', '所有约束都需要满足。用 @角色ID 引用答案，用对象 ID 引用已知对象。'));
    if ((current?.problem.alternatives?.length ?? 0) > 1) {
      panel.append(node('p', 'muted', '旧版曾配置多个备选组。当前编辑的是第一组，保存时会发布这一组。'));
    }
    for (const [index, condition] of conditions.entries()) {
      const type = menu(Object.entries(rules).map(([key, [name]]) => [key, name]), condition.op, op => {
        condition.op = op;
        if (op === 'lengthRatio') condition.factor = '2'; else delete condition.factor;
        render();
      });
      const ref = input(condition.args.join(' '), value => {
        condition.args = value.trim().split(/[\s,，]+/).filter(Boolean);
      }, { placeholder: '@X A' });
      const rule = node('div', 'editor-item');
      const columns = [label('约束', type), label('参与对象 ID · 空格分隔', ref)];
      if (condition.op === 'lengthRatio') columns.push(textField('倍率', condition, 'factor'));
      rule.append(row(...columns), node('small', 'muted', rules[condition.op][1]), remove(conditions, index));
      panel.append(rule);
    }
    panel.append(button('添加约束', () => { conditions.push({ op: 'samePoint', args: [] }); render(); }));
    return panel;
  }

  function judge() {
    const pairs = [['linear-linear', '线性对象与线性对象'], ['linear-circle', '线性对象与圆'], ['circle-circle', '圆与圆']];
    const toolInfo = group('无刻度直尺权限',
      row(check('过两点作直线', p.tools.line, value => { p.tools.line = value; }),
        check('求交点', p.tools.intersect, value => { p.tools.intersect = value; render(); })),
      numberField('最多作图步数', p, 'maxSteps'));
    if (p.tools.intersect) {
      toolInfo.append(row(...pairs.map(([id, name]) => check(name, p.tools.pairs.includes(id), enabled => {
        p.tools.pairs = enabled ? [...p.tools.pairs, id] : p.tools.pairs.filter(pair => pair !== id);
      }))));
    }
    const numberGroup = group('计算精度和容差',
      textField('容差 · 十进制字符串', p, 'tolerance'),
      row(...[['start', '起始精度'], ['max', '最高精度']].map(([id, name]) =>
        label(name, menu(precisions, p.precision[id], value => { p.precision[id] = Number(value); })))));
    const mode = menu([['constraints', '按几何约束'], ['coordinates', '按答案坐标']], judgingMode, value => {
      judgingMode = value;
      render();
    });
    mode.id = 'judging-mode';
    mode.setAttribute('aria-label', '判题方式');
    const coordinateMode = judgingMode === 'coordinates';
    const roles = group(coordinateMode ? '标准答案点' : '答案角色', node('p', 'muted', coordinateMode
      ? '填写每个答案点的 x、y，支持十进制数和分数。按角色比对，每个点到标准答案的距离都须在容差内。坐标仅管理员可见。'
      : '选手按这里的角色顺序点选。'));
    for (const [index, role] of p.answers.entries()) {
      const columns = [textField('角色 ID', role, 'id')];
      if (coordinateMode) {
        for (const axis of ['x', 'y']) {
          columns.push(textField(axis + ' 坐标', targets.get(role), axis, {
            attributes: { 'data-answer-coordinate': axis },
          }));
        }
      } else columns.push(label('对象类型', menu(types, role.type, value => { role.type = value; })));
      roles.append(row(...columns, remove(p.answers, index)));
    }
    roles.append(button(coordinateMode ? '添加答案点' : '添加答案角色', () => {
      const role = { id: '', type: 'Point' };
      p.answers.push(role);
      targets.set(role, { x: '', y: '' });
      render();
    }));
    fields.append(toolInfo, numberGroup, group('判题方式', mode), roles);
    if (!coordinateMode) fields.append(constraintFields());
    fields.append(textField('参考答案（选填，仅管理员可见）', p, 'referenceAnswer', {
      multiline: true, attributes: { id: 'reference-answer', rows: 6, maxlength: 10000 },
      placeholder: '可以填写作图步骤或参考解法。',
    }));
    const drawing = p.referenceConstruction;
    const openDrawing = button(drawing ? '编辑参考图' : '绘制参考图', () => void openReference(false));
    openDrawing.id = 'edit-reference-drawing';
    const actions = row(openDrawing);
    if (drawing) {
      const preview = button('预览参考图', () => void openReference(true));
      preview.id = 'preview-reference-drawing';
      const removeDrawing = button('移除参考图', () => { delete p.referenceConstruction; render(); }, 'text-button danger');
      actions.append(preview, removeDrawing, node('span', 'muted', drawing.cursor + ' 步'));
    }
    fields.append(actions);
  }

  function render() {
    fields.replaceChildren();
    for (const button of container.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed', button.dataset.tab === tab);
    if (tab === 'text') general();
    if (tab === 'geometry') geometry();
    if (tab === 'judge') judge();
  }

  function problemSnapshot() {
    const snapshot = structuredClone(p);
    if (!snapshot.referenceAnswer?.trim()) delete snapshot.referenceAnswer;
    if (judgingMode === 'coordinates') {
      delete snapshot.alternatives;
      snapshot.answerPoints = Object.fromEntries(p.answers.map(role => [role.id, { ...targets.get(role) }]));
      for (const role of snapshot.answers) role.type = 'Point';
    } else {
      delete snapshot.answerPoints;
      snapshot.alternatives = [structuredClone(conditions)];
    }
    return snapshot;
  }

  async function openReference(readOnly) {
    if (busy) return;
    const problem = problemSnapshot();
    const draft = problem.referenceConstruction;
    delete problem.referenceConstruction;
    const dialog = node('dialog', 'reference-dialog');
    dialog.setAttribute('aria-labelledby', 'reference-dialog-title');
    const heading = node('h2', '', readOnly ? '参考图预览' : '绘制参考图');
    heading.id = 'reference-dialog-title';
    const head = node('header', 'reference-head');
    const close = button('关闭', () => dialog.close());
    close.id = 'close-reference-drawing';
    head.append(heading, close);
    const workspace = node('div');
    workspace.append(node('p', 'loading', '正在载入参考图…'));
    dialog.append(head, workspace);
    container.append(dialog);
    const controller = new AbortController();
    dialog.addEventListener('close', () => { controller.abort(); dialog.remove(); }, { once: true });
    dialog.showModal();
    try {
      const { mountWorkspace } = await import('./workspace.js');
      if (controller.signal.aborted) return;
      await mountWorkspace(workspace, {
        problem, draft, signal: controller.signal,
        preview: (ir, pair) => api('/api/admin/preview', { key, method: 'POST', data: { problem, ir, pair } }),
        apply: readOnly ? null : drawing => {
          p.referenceConstruction = drawing;
          dialog.close();
          render();
          status('已采用此参考图。点击「保存题目」保存。', 'success');
        },
      });
    } catch (error) {
      if (!controller.signal.aborted) workspace.replaceChildren(node('p', 'loading', error.message));
    }
  }

  async function action(save, opening = false) {
    if (busy) return;
    setBusy(true);
    const snapshot = problemSnapshot();
    if (!opening) status(save ? '正在保存…' : '正在校验图形…', 'notice');
    try {
      if (save) {
        const result = await api('/api/admin/problems', {
          key, method: 'PUT', data: { problem: snapshot, revision: current?.revision ?? null },
        });
        const next = { problem: snapshot, revision: result.revision, published: current?.published ?? false };
        entries = current ? entries.map(entry => entry.problem.id === snapshot.id ? next : entry) : [...entries, next];
        current = next;
        updateList();
        render();
        status('已保存，版本 ' + result.revision + '。' + (current.published ? '' : '题目已隐藏。'), 'success');
      } else {
        delete snapshot.referenceConstruction;
        const result = await api('/api/admin/preview', { key, method: 'POST', data: { problem: snapshot } });
        const preview = $('#preview-statement');
        preview.replaceChildren(node('h3', '', snapshot.title));
        const description = node('div');
        markdown(description, snapshot.statement);
        preview.append(description);
        board.setProblem(snapshot);
        board.setScene({ objects: result.objects });
        $('#preview-help').hidden = true;
        status(opening ? '' : '预览已更新。', 'success');
      }
    } catch (error) { status(error.message, 'error'); }
    finally { setBusy(false); }
  }

  select.addEventListener('change', () => load(entries.find(row => row.problem.id === select.value)));
  header.querySelector('#new-problem').addEventListener('click', () => load(null));
  header.querySelector('#admin-preview').addEventListener('click', () => void action(false));
  header.querySelector('#save-problem').addEventListener('click', () => void action(true));
  $('#preview-fit').addEventListener('click', () => board.fit());
  for (const button of container.querySelectorAll('[data-tab]')) {
    button.addEventListener('click', () => {
      tab = button.dataset.tab;
      render();
      fields.scrollTop = 0;
    });
  }
  load(entries[0]);
}
