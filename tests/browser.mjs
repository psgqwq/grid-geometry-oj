import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { createApp } from '../server/index.mjs';
import { demo, demoReferenceConstruction } from '../server/problems.mjs';
import { equilateralChordProblem, semicircleAngleProblem } from '../server/added-problems.mjs';

const work = fileURLToPath(new URL('../work/', import.meta.url));
mkdirSync(work, { recursive: true });
const profile = mkdtempSync(join(work, 'browser-test-'));
const candidates = [
  join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
  join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
  '/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const binary = process.env.OJ_BROWSER || candidates.find(existsSync);
if (!binary) throw new Error('找不到 Chrome、Chromium 或 Edge，请设置 OJ_BROWSER。');

const key = 'browser-tests-admin-key';
const { server, adminServer } = createApp({ dbPath: ':memory:', adminKey: key, separateAdmin: true });
const listeners = [server, adminServer];
await Promise.all(listeners.map(listener => new Promise(resolve => listener.listen(0, '127.0.0.1', resolve))));
const address = 'http://127.0.0.1:' + server.address().port;
const adminAddress = 'http://127.0.0.1:' + adminServer.address().port;
const browser = spawn(binary, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
let stderr = '', spawnError = null, exit = false, session;
browser.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-3000); });
browser.on('error', error => { spawnError = error; });
browser.on('exit', () => { exit = true; });

async function waitFor(fn, description) {
  const end = Date.now() + 12000;
  while (Date.now() < end) {
    if (spawnError) throw spawnError;
    if (exit) throw new Error('无头浏览器已退出。\n' + stderr);
    const result = await fn();
    if (result) return result;
    await pause(60);
  }
  throw new Error('等待超时：' + description + '\n' + stderr);
}

async function protocol(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map(), exceptions = [];
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails);
    if (pending.has(message.id)) pending.get(message.id)(message);
  });
  return {
    exceptions,
    close() { socket.close(); },
    async call(method, params = {}) {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('CDP 超时：' + method));
        }, 5000);
        pending.set(id, message => {
          clearTimeout(timer);
          pending.delete(id);
          if (message.error) reject(new Error(method + ': ' + message.error.message)); else resolve(message.result);
        });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}

try {
  const portFile = join(profile, 'DevToolsActivePort');
  const port = await waitFor(() => existsSync(portFile) && readFileSync(portFile, 'utf8').split(/\r?\n/)[0], 'Edge/Chrome 启动');
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  session = await protocol(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  const call = (method, params) => session.call(method, params);
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }

  const has = selector => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
  const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent || ''`);
  const waitText = (selector, fragment) => waitFor(async () => (await text(selector)).includes(fragment), selector + ' ' + fragment);
  const object = id => `#board [data-object="${id}"]`;
  const ready = () => waitFor(() => has(object('A')), '作图画板初始化');

  async function clickAt([x, y]) {
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }

  async function press(key, modifiers = 0) {
    await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, modifiers });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key, modifiers });
  }

  async function click(selector) {
    const coords = await evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      element.scrollIntoView({block: 'nearest'});
      const b = element.getBoundingClientRect();
      return [b.x + b.width / 2, b.y + b.height / 2];
    })()`);
    await clickAt(coords);
  }

  function world(x, y) {
    return evaluate(`(() => {
      const svg = document.querySelector('#board svg');
      const rect = svg.getBoundingClientRect();
      const x0 = +svg.querySelector('[data-grid="gx:0"]').getAttribute('x1');
      const dx = +svg.querySelector('[data-grid="gx:1"]').getAttribute('x1') - x0;
      const y0 = +svg.querySelector('[data-grid="gy:0"]').getAttribute('y1');
      return [rect.x + x0 + dx * (${x}), rect.y + y0 - dx * (${y})];
    })()`);
  }

  const at = async (x, y) => clickAt(await world(x, y));
  const mode = name => click(`button[data-mode="${name}"]`);
  const step = n => waitFor(() => has(`[data-step="${n}"][aria-current="step"]:not(:disabled)`), '历史步骤 ' + n);
  const boardBounds = () => evaluate(`(() => {
    const { left, top, width, height } = document.querySelector('#board').getBoundingClientRect();
    return [left, top + window.scrollY, width, height];
  })()`);

  await call('Page.navigate', { url: address + '/' });
  await ready();
  assert.ok(await has('.topbar[hidden]'));
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.tools > button')].map(button => button.dataset.mode)"),
    ['select', 'line', 'intersect', 'free']);
  const desktopBoard = await boardBounds();
  await click('#close-sidebar');
  await waitFor(() => evaluate(`document.querySelector('#board svg').viewBox.baseVal.width === innerWidth`), '展开画板');
  assert.ok((await boardBounds())[2] > desktopBoard[2]);
  await click('#open-sidebar');
  await waitFor(() => evaluate(`document.querySelector('#board svg').viewBox.baseVal.width === Math.round(${desktopBoard[2]})`), '恢复画板');
  assert.deepEqual(await boardBounds(), desktopBoard);
  for (const [key, tool] of [['l', 'line'], ['x', 'intersect'], ['v', 'select'], ['f', 'free']]) {
    await press(key);
    assert.ok(await has(`button[data-mode="${tool}"][aria-pressed="true"]`));
  }
  assert.ok(await has('#free-targets:not([hidden])'));
  await press('Escape');
  assert.ok(await has('#free-targets[hidden]'));
  await press('Escape');
  assert.ok(await has('button[data-mode="select"][aria-pressed="true"]'));
  const [ax, ay] = await world(4, 3);
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: ax, y: ay });
  await waitFor(() => has('.known-row.on-board [aria-label="隐藏 A"]'), '画板悬停联动已知对象');
  await click('.known-choice[title="A"]');
  await waitText('#feedback', 'A · 点');
  assert.ok(await has('#board .snap-stroke.is-dot'));
  await mode('line');
  await at(.35, 4.55);
  await waitText('#feedback', '未选中可用对象');
  assert.ok((await text('#step-count')).startsWith('0 /'));
  assert.equal(await has(object('s1')), false);

  await mode('free');
  assert.ok(await has('.tools #free-targets:not([hidden])'));
  assert.deepEqual(await boardBounds(), desktopBoard);
  await at(3.7, 3.3);
  await step(1);
  assert.ok(await has('#free-targets[hidden]'));
  await waitText('[data-step="1"]', 'PA 上任取点');
  await mode('free');
  await click('[data-free-target="circle"]');
  assert.ok(await has('.free-tool[aria-expanded="false"]'));
  assert.deepEqual(await boardBounds(), desktopBoard);
  await at(1.6, 3);
  await step(2);
  await waitText('[data-step="2"]', '外接圆 上任取点');
  await mode('free');
  await click('[data-free-target="grid"]');
  assert.deepEqual(await boardBounds(), desktopBoard);
  await at(6.2, 4.4);
  await step(3);
  await waitText('[data-step="3"]', '格子 (6, 4) 内任取点');
  await at(-.3, 4.4);
  await waitText('#feedback', '未选中可用对象');
  assert.equal(await has(object('s4')), false);
  await click('#undo');
  await step(2);
  await click('#redo');
  await step(3);
  await press('z', 2);
  await step(2);
  await press('y', 2);
  await step(3);
  await click('[data-step="0"]');
  await step(0);

  await mode('select');
  assert.ok(await has('#board [data-grid-points]'));
  await at(0, 4.6);
  assert.match(await text('#feedback'), /网格竖线 0/, await text('#snap-info'));
  await at(2, 4);
  await waitText('#feedback', '(2, 4)');
  await at(3, 1.56 - (3 - 1.12) * 2 / 11);
  await waitText('#feedback', 'BC ∩ 网格竖线 3');
  await step(0);

  await mode('line');
  await at(3, 1.56 - (3 - 1.12) * 2 / 11);
  await step(1);
  await waitText('#tool-hint', '已选择 s1');
  await at(2, 1.4);
  await step(3);
  await waitText('[data-step="1"]', 'BC ∩ 网格竖线 3');
  await waitText('[data-step="2"]', 'BC ∩ 网格竖线 2');
  await waitText('[data-step="3"]', '过 s1、s2 作线');
  await click('[data-step="0"]');
  await step(0);

  await click('[data-role="M"]');
  await at(2.8 + Math.sqrt(2.88 - .04), 2);
  await step(1);
  await waitText('[data-step="1"]', '外接圆 ∩ 网格横线 2 → s1（分支 2）');
  assert.ok(await has('[data-role="M"].filled'));
  await click('[data-step="0"]');
  await step(0);
  assert.equal(await has('[data-role="M"].filled'), false);

  await mode('intersect');
  await at(2.8, 1.8 + Math.sqrt(2.88));
  await at(6.8, 2);
  await waitFor(() => has('#board [data-branch="0"]'), '候选交点 1');
  assert.ok(await has('#board [data-branch="1"]'));
  await click('#board [data-branch="1"]');
  await step(1);
  await click('#undo');
  await step(0);
  await click('#redo');
  await step(1);
  await click('#undo');
  await step(0);

  await at(3.4, 3.6);
  await at(3.3, 1.56 - (3.3 - 1.12) * 2 / 11);
  await step(1);
  await mode('line');
  await at(2, 4);
  await at(7, 3);
  await step(2);
  await mode('intersect');
  await at(5.75, 3.25);
  await at(5, 4.6);
  await step(3);
  await mode('line');
  await at(6.4, .6);
  await at(5, 3.4);
  await step(4);
  await mode('intersect');
  await at(5.55, 2.3);
  await at(6.3, 4.15);
  await step(5);
  assert.ok(await has(object('s5')));

  const before = await world(0, 0);
  await click('#zoom-in');
  assert.notDeepEqual(await world(0, 0), before);
  await click('#fit');
  assert.deepEqual(await world(0, 0), before);
  await mode('select');
  const [startX, startY] = await world(1, 4.6);
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: startX, y: startY, button: 'left', clickCount: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: startX + 45, y: startY + 20, button: 'left', buttons: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: startX + 45, y: startY + 20, button: 'left', clickCount: 1 });
  assert.notDeepEqual(await world(0, 0), before);
  await click('#fit');
  await click('[aria-label="隐藏 s2"]');
  assert.equal(await has(object('s2')), false);
  await click('[aria-label="显示 s2"]');
  assert.ok(await has(object('s2')));

  await click('#undo');
  await step(4);
  await waitText('#save-status', '进度已保存');
  await call('Page.reload');
  await ready();
  await step(4);
  assert.equal(await has(object('s5')), false);
  await click('#redo');
  await step(5);

  await click('[data-role="M"]');
  await at(4.288, .984);
  await at(4, 3);
  assert.ok(await has('#board [data-object="C"].is-answer'));
  assert.ok(await has('#board [data-object="A"].is-answer'));
  await click('#submit');
  await waitFor(() => has('#verdict.WA'), '错误答案 WA');
  assert.equal(await has('#board .is-answer, #board .answer-label, .answer-slot.filled'), false);
  assert.ok(await has(object('C')));
  assert.ok(await has(object('A')));
  await waitText('#save-status', '进度已保存');
  await call('Page.reload');
  await ready();
  await step(5);
  assert.equal(await has('#board .is-answer, .answer-slot.filled'), false);
  assert.equal(await text('#attempt-count'), '(1)');
  await click('[data-role="M"]');
  await at(6.4, .6);
  await click('[data-role="N"]');
  await at(4.96, 3.48);
  await click('#submit');
  await waitFor(() => has('#verdict.AC'), '五步构造 AC');
  assert.equal(await text('#verdict'), 'AC通过');
  assert.ok(await has('#board [data-object="s1"].is-answer'));
  assert.ok(await has('#board [data-object="s5"].is-answer'));
  await waitText('#save-status', '进度已保存');

  await mode('free');
  await click('[data-free-target="grid"]');
  await at(6.2, 4.4);
  await step(6);
  await click('#show-attempts');
  assert.ok(await has('#history[hidden]'));
  assert.equal(await evaluate('document.querySelectorAll(".attempt-row").length'), 2);
  assert.deepEqual(await boardBounds(), desktopBoard);
  await click('#show-history');
  assert.ok(await has('#history:not([hidden])'));
  await click('#show-attempts');
  await click('.attempt-row:first-child .restore-attempt');
  assert.ok(await has('#restore-dialog[open]'));
  await click('#restore-dialog [value="cancel"]');
  assert.ok(await has(object('s6')));
  await click('.attempt-row:first-child .restore-attempt');
  await click('#restore-dialog [value="restore"]');
  await step(5);
  assert.equal(await has(object('s6')), false);
  assert.equal(await has('#redo:disabled'), true);
  await waitText('#save-status', '进度已恢复');
  assert.ok(await has('#show-history[aria-pressed="true"]'));
  if (process.env.OJ_SCREENSHOTS) {
    const result = await call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(work, 'desktop.png'), Buffer.from(result.data, 'base64'));
  }
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await waitFor(() => evaluate('window.innerWidth === 390'), '窄屏布局');
  const narrowBoard = await boardBounds();
  await waitText('#tool-hint', '轻点');
  await click('#toggle-statement');
  assert.ok((await boardBounds())[3] > narrowBoard[3]);
  await click('#toggle-statement');
  assert.deepEqual(await boardBounds(), narrowBoard);
  await click('#toggle-records');
  assert.ok(await has('#toggle-records[aria-expanded="true"]'));
  assert.ok(await has('#records #save-status'));
  assert.deepEqual(await boardBounds(), narrowBoard);
  await click('#close-records');
  assert.ok(await has('#toggle-records[aria-expanded="false"]'));
  await mode('free');
  assert.ok(await has('#free-targets:not([hidden])'));
  assert.deepEqual(await boardBounds(), narrowBoard);
  assert.ok(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'));
  await click('[data-free-target="line"]');
  assert.ok(await has('#free-targets[hidden]'));
  assert.deepEqual(await boardBounds(), narrowBoard);
  await click('#toggle-records');
  await at(2, 1.4);
  assert.ok(await has('#toggle-records[aria-expanded="false"]'));
  await step(5);
  assert.deepEqual(await boardBounds(), narrowBoard);
  if (process.env.OJ_SCREENSHOTS) {
    const narrow = await call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(work, 'mobile.png'), Buffer.from(narrow.data, 'base64'));
  }
  await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 1, mobile: false });
  await waitFor(() => evaluate('window.innerWidth === 320'), '手机小屏布局');
  assert.ok(await evaluate(`['.toolbar','.answers','.problem-nav'].every(selector => {
    const el = document.querySelector(selector);
    return el.scrollWidth <= el.clientWidth;
  })`));
  const smallBoard = await boardBounds();
  await mode('select');
  await click('#submit');
  await waitFor(() => has('.board-footer #verdict.AC:not([hidden])'), '手机判题反馈');
  assert.deepEqual(await boardBounds(), smallBoard);
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await call('Page.reload');
  await ready();
  await waitFor(() => has('[data-role="N"].filled'), '答案点刷新恢复');
  assert.equal(await text('#attempt-count'), '(3)');

  const published = await fetch(adminAddress + '/api/admin/problems', {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify({ revision: 1, problem: { ...demo, title: '样题新版', referenceConstruction: demoReferenceConstruction } }),
  });
  assert.deepEqual(await published.json(), { revision: 2 });
  await call('Page.reload');
  await ready();
  await step(0);
  await waitText('#restore-previous', '恢复第 1 版草稿（5 步）');
  await click('#restore-previous');
  await click('#restore-dialog [value="restore"]');
  await step(5);
  assert.ok(await has(object('s5')));
  assert.equal(await text('#attempt-count'), '(3)');

  await call('Page.navigate', { url: adminAddress + '/admin' });
  await waitFor(() => has('form input[type="password"]'), '管理员登录');
  await evaluate(`document.querySelector('form input[type="password"]').value = ${JSON.stringify(key)}`);
  await click('form .primary');
  await waitFor(() => has('#admin-preview'), '题目编辑器界面');
  await click('#admin-preview');
  await waitFor(() => has('#preview-board [data-object="A"]'), '管理员预览图形');
  assert.ok(await has('#preview-statement math'));
  assert.ok(await has('#preview-help[hidden]'));
  await click('[data-tab="judge"]');
  assert.equal(await evaluate("document.querySelector('#judging-mode').value"), 'constraints');
  assert.match(await evaluate("document.querySelector('#reference-answer').value"), /中心对称/);
  await click('#preview-reference-drawing');
  await ready();
  await step(9);
  assert.ok(await has('#board [data-object="s9"].is-answer'));
  await click('[data-step="0"]');
  await step(0);
  assert.equal(await has(object('s9')), false);
  await click('[data-step="9"]');
  await step(9);
  assert.ok(await has('#board [data-object="s9"].is-answer'));
  await click('#close-reference-drawing');
  await waitFor(async () => !await has('.reference-dialog'), '关闭参考图');
  assert.equal((await text('#fields')).includes('添加备选答案组'), false);
  await click('#new-problem');
  await evaluate(`(() => {
    const values = ['browser-example', '浏览器新题', '选择 $A$。', '点 A 的精确位置为 (0,0)。'];
    document.querySelectorAll('#fields input, #fields textarea').forEach((field, index) => {
      field.value = values[index];
      field.dispatchEvent(new Event('input', {bubbles: true}));
    });
  })()`);
  await click('[data-tab="judge"]');
  await evaluate(`(() => {
    const menu = document.querySelector('#judging-mode');
    menu.value = 'coordinates';
    menu.dispatchEvent(new Event('change', {bubbles: true}));
    document.querySelectorAll('[data-answer-coordinate]').forEach(field => {
      field.value = '0';
      field.dispatchEvent(new Event('input', {bubbles: true}));
    });
    const reference = document.querySelector('#reference-answer');
    if (reference.value) throw new Error('新题的参考答案应当默认留空');
    reference.value = '点选 A 即可。';
    reference.dispatchEvent(new Event('input', {bubbles: true}));
  })()`);
  assert.equal((await text('#fields')).includes('添加约束'), false);
  await click('#edit-reference-drawing');
  await ready();
  await mode('free');
  await click('[data-free-target="grid"]');
  await at(1.5, 2.5);
  await step(1);
  await click('[data-role="X"]');
  await at(0, 0);
  await click('#submit');
  await waitText('#admin-feedback', '已采用此参考图');
  await click('#save-problem');
  await waitText('#admin-feedback', '已保存，版本 1');
  assert.ok(await has('#published option[value="browser-example"]'));
  await click('[data-tab="text"]');
  await evaluate(`(() => {
    const title = document.querySelectorAll('#fields input')[1];
    title.value = '浏览器已修改题目';
    title.dispatchEvent(new Event('input', {bubbles: true}));
  })()`);
  await click('#save-problem');
  await waitText('#admin-feedback', '已保存，版本 2');
  assert.equal(await text('#published option[value="browser-example"]'), '浏览器已修改题目');
  const managedProblem = '[data-managed-problem="browser-example"]';
  await waitText(managedProblem, '已隐藏');
  await click(managedProblem + ' [aria-label^="上移"]');
  await waitText('#admin-feedback', '题目顺序已保存');
  assert.ok(await has('#managed-problems > ' + managedProblem + ':first-child'));
  await click(managedProblem + ' [data-visibility]');
  await waitText(managedProblem, '已显示');
  const publicList = await (await fetch(address + '/api/problems')).json();
  assert.equal(publicList[0].id, 'browser-example');
  const adminList = await (await fetch(adminAddress + '/api/admin/problems', { headers: { Authorization: 'Bearer ' + key } })).json();
  assert.equal(adminList[0].problem.referenceAnswer, '点选 A 即可。');
  assert.equal(adminList[0].problem.referenceConstruction.ops[0].op, 'pointInCell');
  assert.equal(adminList[0].problem.referenceConstruction.answers.X, 'A');
  await call('Page.navigate', { url: address + '/?p=browser-example' });
  await ready();
  await click('[data-role="X"]');
  await at(1, 1);
  await click('#submit');
  await waitFor(() => has('#verdict.WA'), '坐标判题 WA');
  await click('[data-role="X"]');
  await at(0, 0);
  await click('#submit');
  await waitFor(() => has('#verdict.AC'), '坐标判题 AC');
  for (const problem of [equilateralChordProblem, semicircleAngleProblem]) {
    const headers = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
    const request = data => ({ method: 'PUT', headers, body: JSON.stringify(data) });
    const created = await fetch(adminAddress + '/api/admin/problems', request({ problem, revision: null }));
    assert.equal(created.status, 201);
    const shown = await fetch(adminAddress + '/api/admin/problems/' + problem.id + '/visibility', request({ published: true }));
    assert.equal(shown.status, 200);
    await call('Page.navigate', { url: address + '/?p=' + problem.id });
    await ready();
    await waitText('#problem-title', problem.title);
    assert.ok(await has(object('omega')));
  }
  assert.ok(await evaluate(`(() => {
    const arc = document.querySelector('#board path[data-object="omega"]');
    const length = arc.getTotalLength();
    const middle = arc.getPointAtLength(length / 2);
    return middle.y < arc.getPointAtLength(0).y && middle.y < arc.getPointAtLength(length).y;
  })()`));
  await click('#previous-problem');
  await waitText('#problem-title', equilateralChordProblem.title);
  await ready();
  await click('#next-problem');
  await waitText('#problem-title', semicircleAngleProblem.title);
  await ready();
  assert.ok(await has('#next-problem:disabled'));
  assert.deepEqual(session.exceptions, [], '浏览器脚本错误');
  console.log('浏览器端到端通过：选手作图与评测、历史恢复、后台显示排序、绘制参考图及逐步预览。');
} finally {
  if (session) {
    try { await session.call('Browser.close'); } catch {}
    session.close();
  }
  if (!exit && browser.pid) browser.kill();
  await Promise.all(listeners.map(listener => new Promise(resolve => {
    listener.close(resolve);
    listener.closeAllConnections();
  })));
}
