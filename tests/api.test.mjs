import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.mjs';
import { applyVariant } from '../server/judge.mjs';
import { demo, demoConstruction, demoReferenceConstruction, demoVerification,
  demoLargerRadius, demoLargerRadiusDefinition, demoLargerRadiusVerification } from '../server/problems.mjs';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const key = 'test-admin-key';
async function start(dbPath = ':memory:') {
  const { server } = createApp({ dbPath, adminKey: key });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  return {
    url,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

function participant(url, cookie = '') {
  return {
    get cookie() { return cookie; },
    async req(path, method = 'GET', data, headers = {}) {
      const request = new Headers(headers);
      if (cookie) request.set('cookie', cookie);
      if (data !== undefined) request.set('content-type', 'application/json');
      const response = await fetch(url + path, { method, headers: request, body: data === undefined ? undefined : JSON.stringify(data) });
      const set = response.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: response.status, body: await response.json(), set };
    },
  };
}

const path = '/api/problems/' + demo.id;
const admin = { Authorization: 'Bearer ' + key };
const visibility = (c, id, published = true) =>
  c.req('/api/admin/problems/' + id + '/visibility', 'PUT', { published }, admin);
const payload = (ops = [], extra = {}, revision = 1) => ({ revision, ir: { version: 1, ops }, ...extra });
const correct = { M: 's1', N: 's5' };

test('迁移两道题的 ID，保留草稿、提交、旧版本和可见性', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'geometry-oj-rename-'));
  const file = join(directory, 'test.sqlite');
  let app;
  try {
    app = await start(file);
    const alice = participant(app.url);
    await alice.req('/api/problems');
    const session = alice.cookie.split('=')[1].split('.')[0];
    await app.close();
    app = null;

    const old = 'tianjin-2018-minimum-rotation';
    const oldHidden = 'grid-equal-angles-2019';
    const firstSpec = { ...demo, id: old, title: '2018' };
    const latestSpec = { ...firstSpec, title: '2018 改版' };
    const draft = { version: 1, ops: demoConstruction, cursor: 4, hidden: [], answers: { M: 's1' }, view: null };
    const db = new DatabaseSync(file);
    try {
      const insertProblem = db.prepare('INSERT INTO problems (id, revision, spec, published, sort_order) VALUES (?, ?, ?, ?, ?)');
      insertProblem.run(old, 2, JSON.stringify(latestSpec), 1, 9);
      insertProblem.run(oldHidden, 1, JSON.stringify({ ...demo, id: oldHidden, title: '2019' }), 0, 10);
      db.prepare('INSERT INTO problem_versions VALUES (?, ?, ?)').run(old, 1, JSON.stringify(firstSpec));
      db.prepare('INSERT INTO progress(participant, problem, revision, draft) VALUES (?, ?, 1, ?)').run(session, old, JSON.stringify(draft));
      db.prepare(`INSERT INTO submissions (id, participant, problem, revision, submitted, status, precision, steps, construction)
        VALUES (1, ?, ?, 1, '2026-11-22T00:00:00.000Z', 'AC', 100, 5, ?)`)
        .run(session, old, JSON.stringify({ ir: { version: 1, ops: demoConstruction }, answers: correct }));
    } finally { db.close(); }

    app = await start(file);
    const resumed = participant(app.url, alice.cookie);
    const canonical = '/api/problems/minimum-rotation';
    const legacy = '/api/problems/' + old;
    const redirect = await fetch(app.url + '/?p=' + old + '&kind=view', { redirect: 'manual' });
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.get('location'), '?p=minimum-rotation&kind=view');
    const problems = await resumed.req('/api/admin/problems', 'GET', undefined, admin);
    assert.deepEqual(problems.body.slice(-2).map(row => [row.problem.id, row.problem.title, row.revision, row.published]),
      [['minimum-rotation', '2018 改版', 2, true], ['equal-angles', '2019', 1, false]]);
    assert.equal((await resumed.req('/api/problems/' + oldHidden)).status, 404);
    assert.equal((await resumed.req('/api/problems/equal-angles')).status, 404);
    assert.equal((await resumed.req(legacy)).body.id, 'minimum-rotation');
    assert.deepEqual((await resumed.req(canonical + '/submissions')).body.map(row => [row.id, row.revision, row.status]), [[1, 1, 'AC']]);
    assert.deepEqual((await resumed.req(legacy + '/progress')).body.previous, { revision: 1, steps: 4 });
    const restored = await resumed.req(legacy + '/restore', 'POST', { revision: 2, generation: 0, source: 'draft', id: 1 });
    assert.equal(restored.status, 200);
    assert.deepEqual(restored.body.draft, draft);
    assert.deepEqual((await resumed.req(canonical + '/progress')).body.draft, draft);
    assert.equal((await resumed.req('/api/admin/problems', 'PUT', { problem: firstSpec, revision: null }, admin)).status, 409);
    await app.close();
    app = null;
    const archived = new DatabaseSync(file, { readOnly: true });
    try {
      const versions = archived.prepare('SELECT id, revision, spec FROM problem_versions WHERE id = ? ORDER BY revision').all('minimum-rotation');
      assert.deepEqual(versions.map(row => [row.id, row.revision, JSON.parse(row.spec).id]),
        [['minimum-rotation', 1, 'minimum-rotation'], ['minimum-rotation', 2, 'minimum-rotation']]);
    } finally { archived.close(); }
  } finally {
    if (app) await app.close();
    for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
    rmdirSync(directory);
  }
});

test('启动入口隔离选手站点和本机后台', async () => {
  const cli = spawn(process.execPath, [fileURLToPath(new URL('../server/index.mjs', import.meta.url))], {
    env: { ...process.env, OJ_HOST: '127.0.0.1', OJ_PORT: '0', OJ_ADMIN_PORT: '0',
      OJ_DB: ':memory:', OJ_ADMIN_KEY: key, OJ_SECURE_COOKIE: '1', OJ_COOKIE_PATH: '/grid/', OJ_RATE_LIMIT: '1',
      OJ_WEB_ADMIN_ORIGIN: 'https://psgqwq.tech' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  const closed = once(cli, 'close');
  let stdout = '', stderr = '', timer;
  cli.stderr.on('data', chunk => { stderr += chunk; });
  try {
    const [url, adminUrl] = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('CLI 未能启动\n' + stderr)), 5000);
      cli.once('close', code => reject(new Error('CLI 提前退出 ' + code + '\n' + stderr)));
      cli.once('error', reject);
      cli.stdout.on('data', chunk => {
        stdout += chunk;
        const origins = [...stdout.matchAll(/http:\/\/127\.0\.0\.1:\d+/g)].map(match => match[0]);
        if (origins.length === 2) resolve(origins);
      });
    });
    const home = await fetch(url);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('set-cookie'), /Path=\/grid\/;.*; Secure/);
    const html = await home.text();
    assert.match(html, /<title>格点作图<\/title>/);
    assert.match(html, /<span>格点作图<\/span><\/a>/);
    assert.match(html, /<header class="topbar" hidden>/);
    assert.doesNotMatch(html, /几何作图 OJ/);
    assert.doesNotMatch(html, /href="\/admin"/);
    const asset = await fetch(url + '/app.js');
    assert.equal(asset.status, 200);
    assert.match(await asset.text(), /mountWorkspace/);
    assert.match(await (await fetch(url + '/workspace.js')).text(), /mountBoard/);
    const forwarded = { ...admin, 'x-forwarded-host': new URL(adminUrl).host, 'x-forwarded-for': '127.0.0.1' };
    for (const path of ['/admin', '/admin.js', '/api/admin/problems']) {
      assert.equal((await fetch(url + path, { headers: forwarded })).status, 404);
    }
    assert.equal((await fetch(adminUrl + '/admin')).status, 200);
    assert.equal((await fetch(adminUrl + '/admin.js')).status, 200);
    assert.equal((await fetch(adminUrl + '/api/admin/problems')).status, 401);
    assert.equal((await fetch(adminUrl + '/api/admin/problems', { headers: admin })).status, 200);
    const publicHost = { Host: 'psgqwq.tech' };
    const webAuth = { ...publicHost, Authorization: 'Basic ' + Buffer.from('grid-admin:' + key).toString('base64') };
    const proxied = (origin, route, headers) => new Promise((resolve, reject) => {
      httpRequest(origin + route, { headers }, res => {
        res.resume();
        res.once('end', () => resolve(res));
        res.once('error', reject);
      }).once('error', reject).end();
    });
    for (const asset of ['/', '/admin.js', '/api/admin/problems']) {
      const challenge = await proxied(adminUrl, asset, publicHost);
      assert.equal(challenge.statusCode, 401);
      assert.match(challenge.headers['www-authenticate'], /^Basic /);
      assert.match(challenge.headers['x-robots-tag'], /noindex/);
      const authorized = await proxied(adminUrl, asset, webAuth);
      assert.equal(authorized.statusCode, 200);
      assert.equal(authorized.headers['cache-control'], 'no-store');
    }
    assert.equal((await proxied(url, '/api/admin/problems', webAuth)).statusCode, 404);
    assert.equal((await proxied(adminUrl, '/api/admin/problems', { ...publicHost, ...admin })).statusCode, 401);
    assert.equal((await proxied(adminUrl, '/api/admin/problems', { ...webAuth, Origin: 'http://psgqwq.tech' })).statusCode, 403);
    // Invalid request bodies exercise admission control without consuming engine time.
    const submit = ip => fetch(url + path + '/submissions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-grid-client-ip': ip }, body: '{}',
    });
    for (let i = 0; i < 12; i++) assert.equal((await submit('192.0.2.100')).status, 400);
    const throttled = await submit('192.0.2.100');
    assert.equal(throttled.status, 429);
    assert.match(throttled.headers.get('retry-after'), /^\d+$/);
    assert.equal((await submit('192.0.2.101')).status, 400);
  } finally {
    clearTimeout(timer);
    cli.kill();
    await closed;
  }
});

test('实际 HTTP 的 AC、WA、草稿持久化、版本和参赛者隔离', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'geometry-oj-api-'));
  const file = join(directory, 'test.sqlite');
  let app = await start(file);
  try {
    const alice = participant(app.url);
    const bob = participant(app.url);
    const problem = await alice.req(path);
    assert.equal(problem.status, 200);
    assert.match(problem.set, /HttpOnly; SameSite=Lax/);
    assert.equal(problem.body.alternatives, undefined);
    assert.equal(problem.body.definition, undefined);
    assert.equal(problem.body.referenceAnswer, undefined);
    assert.equal(problem.body.referenceConstruction, undefined);
    assert.equal(problem.body.objects.find(p => p.id === 'C').x, '4.288');

    const presentation = { hidden: ['s2'], view: { x: 3, y: 2, scale: 71 } };
    const ac = await alice.req(path + '/submissions', 'POST', payload(demoConstruction, { answers: correct, presentation }));
    assert.equal(ac.status, 201);
    assert.equal(ac.body.status, 'AC');
    const wa = await alice.req(path + '/submissions', 'POST', payload(demoConstruction, { answers: { M: 'C', N: 'A' } }));
    assert.equal(wa.body.status, 'WA');
    const draft = { version: 1, ops: demoConstruction, cursor: 4, hidden: ['s2'], answers: { M: 's1' }, view: { x: 3, y: 2, scale: 75 } };
    assert.equal((await alice.req(path + '/progress', 'PUT', { revision: 1, draft })).status, 200);
    assert.deepEqual((await bob.req(path + '/submissions')).body, []);
    assert.equal((await bob.req(path + '/progress')).body.draft, null);
    const fake = participant(app.url, alice.cookie.slice(0, -1) + (alice.cookie.endsWith('a') ? 'b' : 'a'));
    assert.deepEqual((await fake.req(path + '/submissions')).body, []);
    assert.notEqual(fake.cookie, alice.cookie);

    await app.close();
    app = await start(file);
    const resumed = participant(app.url, alice.cookie);
    assert.deepEqual((await resumed.req(path + '/progress')).body.draft, draft);
    assert.deepEqual((await resumed.req(path + '/submissions')).body.map(item => item.status), ['WA', 'AC']);

    const privateRows = await resumed.req('/api/admin/problems', 'GET', undefined, admin);
    assert.equal(privateRows.body[0].problem.alternatives.length, 1);
    const unchanged = await resumed.req('/api/admin/problems', 'PUT', { problem: demo, revision: 1 }, admin);
    assert.equal(unchanged.status, 200);
    assert.deepEqual(unchanged.body, { revision: 1 });
    assert.deepEqual((await resumed.req(path + '/progress')).body.draft, draft);
    const annotated = { ...demo, referenceAnswer: '用直尺作出参考交点。' };
    const savedReference = await resumed.req('/api/admin/problems', 'PUT', { problem: annotated, revision: 1 }, admin);
    assert.deepEqual(savedReference.body, { revision: 1 });
    assert.equal((await resumed.req('/api/admin/problems', 'GET', undefined, admin)).body[0].problem.referenceAnswer,
      annotated.referenceAnswer);
    const unchangedProgress = (await resumed.req(path + '/progress')).body;
    assert.equal(unchangedProgress.problem.referenceAnswer, undefined);
    assert.deepEqual(unchangedProgress.draft, draft);
    const withoutReference = { ...demo };
    delete withoutReference.referenceAnswer;
    const cleared = await resumed.req('/api/admin/problems', 'PUT', { problem: withoutReference, revision: 1 }, admin);
    assert.deepEqual(cleared.body, { revision: 1 });
    assert.equal((await resumed.req('/api/admin/problems', 'GET', undefined, admin)).body[0].problem.referenceAnswer, undefined);
    const updated = { ...demo, title: '更新后的题目' };
    const published = await resumed.req('/api/admin/problems', 'PUT', { problem: updated, revision: 1 }, admin);
    assert.deepEqual(published.body, { revision: 2 });
    const newProgress = (await resumed.req(path + '/progress')).body;
    assert.equal(newProgress.draft, null);
    assert.equal(newProgress.problem.revision, 2);
    assert.deepEqual(newProgress.previous, { revision: 1, steps: 4 });
    assert.deepEqual((await resumed.req(path + '/submissions')).body.map(item => item.revision), [1, 1]);
    assert.equal((await resumed.req(path + '/preview', 'POST', payload())).status, 409);
    assert.equal((await resumed.req(path + '/progress', 'PUT', { revision: 1, draft })).status, 200);
    assert.equal((await resumed.req('/api/admin/problems', 'PUT', { problem: updated, revision: 1 }, admin)).status, 409);

    const otherBrowser = participant(app.url, bob.cookie);
    const restore = (c, source, id, generation, revision = 2) =>
      c.req(path + '/restore', 'POST', { revision, generation, source, id });
    assert.equal((await restore(otherBrowser, 'submission', ac.body.id, 0)).status, 404);
    assert.equal((await restore(otherBrowser, 'draft', 1, 0)).status, 404);
    const newerDraft = { version: 1, ops: [], cursor: 0, hidden: [], answers: {}, view: null };
    assert.equal((await resumed.req(path + '/progress', 'PUT', { revision: 2, draft: newerDraft })).status, 200);
    const restoredOldDraft = await restore(resumed, 'draft', 1, 0);
    assert.equal(restoredOldDraft.status, 200);
    assert.deepEqual(restoredOldDraft.body.draft, draft);
    assert.equal(restoredOldDraft.body.generation, 1);
    assert.equal(restoredOldDraft.body.objects.some(object => object.id === 's5'), false);
    assert.equal((await resumed.req(path + '/progress', 'PUT', { revision: 2, draft: newerDraft })).status, 409);
    assert.equal((await restore(resumed, 'submission', ac.body.id, 0)).status, 409);
    const restoredSubmission = await restore(resumed, 'submission', ac.body.id, 1);
    assert.equal(restoredSubmission.status, 200);
    const expected = { version: 1, ops: demoConstruction, cursor: 5, answers: correct, ...presentation };
    assert.deepEqual(restoredSubmission.body.draft, expected);
    assert.deepEqual((await resumed.req(path + '/progress')).body.draft, expected);

    const changed = structuredClone(updated);
    changed.objects.find(object => object.id === 'P').x = '3.1';
    assert.deepEqual((await resumed.req('/api/admin/problems', 'PUT', { problem: changed, revision: 2 }, admin)).body, { revision: 3 });
    assert.equal((await restore(resumed, 'submission', ac.body.id, 0, 3)).status, 422);
    assert.equal((await resumed.req(path + '/progress')).body.draft, null);
  } finally {
    if (app) await app.close();
    for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
    rmdirSync(directory);
  }
});

test('各题默认开放任取点，服务端校验来源和定义域', async () => {
  const app = await start();
  try {
    const c = participant(app.url);
    const onLine = { id: 's1', op: 'pointOnLine', args: ['BA'], t: '0.5' };
    const onCircle = { id: 's1', op: 'pointOnCircle', args: ['omega'], t: '0.5', side: -1 };
    const inCell = { id: 's1', op: 'pointInCell', args: ['gc:3:1'], u: '0.7', v: '0.25' };
    for (const op of [onLine, onCircle, inCell]) {
      const result = await c.req(path + '/preview', 'POST', payload([op]));
      assert.equal(result.body.status, 'OK');
      assert.equal(result.body.objects.at(-1).type, 'Point');
    }
    for (const op of [
      { ...onLine, args: ['s2'] },
      { ...onLine, args: ['omega'] },
      { ...onLine, t: 0.5 },
      { ...onCircle, side: 0 },
      { ...inCell, args: ['gc:7:1'] },
      { ...inCell, x: 3.7, y: 1.25 },
    ]) assert.equal((await c.req(path + '/preview', 'POST', payload([op]))).status, 400);
    for (const op of [
      { ...onLine, t: '-0.1' },
      { ...onLine, t: '1.1', args: ['AC'] },
      { ...onCircle, t: '1.0000000000000000000000000000000000000001' },
      { ...inCell, u: '1.01' },
      { ...inCell, v: '-0.01' },
    ]) {
      const result = await c.req(path + '/preview', 'POST', payload([op]));
      assert.equal(result.body.status, 'INVALID');
      assert.equal(result.body.code, 'outside_domain');
    }
    const independent = { ...demo, id: 'always-free-points', grid: { ...demo.grid, points: false, intersections: false },
      tools: { line: false, intersect: false, pairs: [] } };
    assert.equal((await c.req('/api/admin/problems', 'PUT', { problem: independent, revision: null }, admin)).status, 201);
    assert.equal((await visibility(c, independent.id)).status, 200);
    const nextPath = '/api/problems/' + independent.id;
    const onGridLine = { ...onLine, args: ['gx:3'] };
    for (const op of [onLine, onCircle, inCell, onGridLine]) {
      const result = await c.req(nextPath + '/preview', 'POST', payload([op]));
      assert.equal(result.body.status, 'OK');
    }
    const noGrid = { ...independent, id: 'without-grid', grid: null };
    assert.equal((await c.req('/api/admin/problems', 'PUT', { problem: noGrid, revision: null }, admin)).status, 201);
    assert.equal((await visibility(c, noGrid.id)).status, 200);
    for (const op of [onLine, onCircle, inCell]) {
      const result = await c.req('/api/problems/' + noGrid.id + '/preview', 'POST', payload([op]));
      assert.equal(result.status, op.op === 'pointInCell' ? 400 : 200);
    }
  } finally { await app.close(); }
});

test('坐标判题按角色接受正确构造，标准坐标只在管理员接口可见', async () => {
  const app = await start();
  try {
    const c = participant(app.url);
    const problem = { ...demo, id: 'coordinate-judge', tolerance: '0',
      answerPoints: { M: { x: '6.4', y: '0.6' }, N: { x: '4.96', y: '3.48' } } };
    delete problem.alternatives;
    const save = p => c.req('/api/admin/problems', 'PUT', { problem: p, revision: null }, admin);
    assert.equal((await save(problem)).status, 201);
    const privateRows = await c.req('/api/admin/problems', 'GET', undefined, admin);
    assert.deepEqual(privateRows.body.find(row => row.problem.id === problem.id).problem.answerPoints, problem.answerPoints);
    const apiPath = '/api/problems/' + problem.id;
    assert.equal((await c.req(apiPath)).status, 404);
    assert.equal((await visibility(c, problem.id)).status, 200);
    assert.equal((await c.req(apiPath)).body.answerPoints, undefined);
    const preview = await c.req(apiPath + '/preview', 'POST', payload());
    assert.equal(preview.body.objects.length, problem.objects.length);
    const probe = await c.req(apiPath + '/probe', 'POST', payload([], { pair: ['target:M', 'PA'] }));
    assert.equal(probe.status, 400);

    const verdict = answers => c.req(apiPath + '/submissions', 'POST', payload(demoConstruction, { answers }));
    assert.equal((await verdict(correct)).body.status, 'AC');
    assert.equal((await verdict({ M: 's5', N: 's1' })).body.status, 'WA');
    assert.equal((await verdict({ M: 'target:M', N: 's5' })).status, 400);
    const draft = { version: 1, ops: demoConstruction, cursor: 5, hidden: [], answers: { M: 's1' }, view: null };
    assert.equal((await c.req(apiPath + '/progress', 'PUT', { revision: 1, draft })).status, 200);
    assert.deepEqual((await c.req(apiPath + '/progress')).body.draft, draft);
    for (const patch of [
      { alternatives: demo.alternatives },
      { answerPoints: { M: { x: '6.4', y: '0.6' } } },
      { answerPoints: { ...problem.answerPoints, M: { x: 6.4, y: '0.6' } } },
      { answers: [{ id: 'M', type: 'Line' }, problem.answers[1]] },
    ]) assert.equal((await save({ ...problem, id: 'invalid-grading', ...patch })).status, 400);
    assert.equal((await save({ ...demo, id: 'too-many-groups', alternatives: [demo.alternatives[0], demo.alternatives[0]] })).status, 400);
  } finally { await app.close(); }
});

test('HTTP 拒绝越权构造、伪造坐标、越界或未生成的 ID、错误版本与超限请求', async () => {
  const app = await start();
  try {
    const c = participant(app.url);
    assert.equal((await c.req('/api/admin/problems')).status, 401);
    assert.equal((await c.req(path + '/preview', 'POST', payload(), { origin: 'https://other.invalid' })).status, 403);
    for (const op of [
      { id: 's1', op: 'point', args: [], x: '6.4', y: '0.6' },
      { id: 's1', op: 'circle', args: ['A', 'B', 'C'] },
      { id: 's1', op: 'line', args: ['s2', 'B'] },
      { id: 'forged', op: 'line', args: ['A', 'B'] },
      { id: 's1', op: 'line', args: ['gp:8:3', 'A'] },
      { id: 's1', op: 'line', args: ['gp:02:4', 'A'] },
      { id: 's1', op: 'line', args: ['gx:2', 'A'] },
      { id: 's1', op: 'line', args: ['A', 'B'], coordinates: [2, 3] },
      { id: 's1', op: 'intersect', args: ['gx:4', 'gy:3'], branch: 0 },
      { id: 's1', op: 'intersect', args: ['PA', 'omega'], branch: 2 },
    ]) {
      assert.equal((await c.req(path + '/preview', 'POST', payload([op]))).status, 400, JSON.stringify(op));
    }
    assert.equal((await c.req(path + '/preview', 'POST', { ...payload(), ir: { version: 2, ops: [] } })).status, 400);
    assert.equal((await c.req(path + '/preview', 'POST', payload(Array(25).fill(demoConstruction[0])))).status, 400);
    assert.equal((await c.req(path + '/submissions', 'POST', payload(demoConstruction, { answers: { ...correct, x: 6.4 } }))).status, 400);
    assert.equal((await c.req(path + '/submissions', 'POST', payload(demoConstruction, { answers: { M: { x: 6.4, y: .6 }, N: 's5' } }))).status, 400);
    assert.equal((await c.req(path + '/preview', 'POST', { ...payload(), ignored: 'x'.repeat(410000) })).status, 413);

    const badIntersection = [{ id: 's1', op: 'intersect', args: ['PA', 'omega'], branch: 1 }];
    const invalid = await c.req(path + '/preview', 'POST', payload(badIntersection));
    assert.equal(invalid.body.status, 'INVALID');
    assert.equal(invalid.body.code, 'invalid_branch');
    assert.equal(invalid.body.step, 1);
    const progress = { version: 1, ops: badIntersection, cursor: 0, hidden: [], answers: {}, view: null };
    assert.equal((await c.req(path + '/progress', 'PUT', { revision: 1, draft: progress })).status, 422);
  } finally { await app.close(); }
});

test('管理员可预览、创建题目，权限和高精度定义由服务端验证', async () => {
  const app = await start();
  try {
    const c = participant(app.url);
    const problem = structuredClone(demo);
    problem.id = 'new-problem';
    problem.grid.points = false;
    problem.tools.pairs = ['linear-linear'];
    const choice = { problem };
    assert.equal((await c.req('/api/admin/preview', 'POST', choice, admin)).body.status, 'OK');
    const saved = await c.req('/api/admin/problems', 'PUT', { ...choice, revision: null }, admin);
    assert.equal(saved.status, 201);
    assert.equal((await c.req('/api/problems')).body.length, 1);
    assert.equal((await visibility(c, problem.id)).status, 200);
    assert.equal((await c.req('/api/problems')).body.length, 2);
    const created = '/api/problems/new-problem';
    const gp = { id: 's1', op: 'line', args: ['gp:4:3', 'B'] };
    assert.equal((await c.req(created + '/preview', 'POST', payload([gp]))).status, 400);
    assert.equal((await c.req(created + '/probe', 'POST', payload([], { pair: ['PA', 'omega'] }))).status, 400);
    const bad = structuredClone(problem);
    bad.objects[0].x = 3;
    assert.equal((await c.req('/api/admin/preview', 'POST', { problem: bad }, admin)).status, 400);
    const degenerate = structuredClone(problem);
    Object.assign(degenerate.objects[0], { x: '4', y: '3' });
    const result = await c.req('/api/admin/preview', 'POST', { problem: degenerate }, admin);
    assert.equal(result.status, 422);
    assert.equal(result.body.code, 'equal_points');
  } finally { await app.close(); }
});

test('题目初次保存默认隐藏，排序包含所有题目，显示和隐藏立即生效', async () => {
  const app = await start();
  try {
    const c = participant(app.url);
    const first = { ...demo, id: 'new-z' };
    const second = { ...demo, id: 'new-a' };
    for (const problem of [first, second]) {
      const record = await c.req('/api/admin/problems', 'PUT', { problem, revision: null }, admin);
      assert.equal(record.status, 201);
    }
    const listedIds = async () => (await c.req('/api/problems')).body.map(row => row.id);
    assert.deepEqual(await listedIds(), [demo.id]);
    assert.equal((await c.req('/api/problems/' + first.id + '/progress')).status, 404);
    const ordered = [second.id, demo.id, first.id];
    const sort = ids => c.req('/api/admin/problems/order', 'PUT', { ids }, admin);
    assert.equal((await sort(ordered.slice(1))).status, 409);
    assert.equal((await sort([demo.id, demo.id, first.id])).status, 400);
    assert.equal((await c.req('/api/admin/problems/order', 'PUT', { ids: ordered })).status, 401);
    assert.deepEqual((await sort(ordered)).body.ids, ordered);
    const rows = (await c.req('/api/admin/problems', 'GET', undefined, admin)).body;
    assert.deepEqual(rows.map(row => [row.problem.id, row.revision, row.published]),
      [[second.id, 1, false], [demo.id, 1, true], [first.id, 1, false]]);
    await visibility(c, first.id);
    await visibility(c, second.id);
    assert.deepEqual(await listedIds(), ordered);
    await visibility(c, demo.id, false);
    assert.deepEqual(await listedIds(), [second.id, first.id]);
    assert.equal((await c.req(path + '/preview', 'POST', payload())).status, 404);
    await visibility(c, demo.id);
    assert.deepEqual(await listedIds(), ordered);
    assert.equal((await c.req(path)).body.revision, 1);
  } finally { await app.close(); }
});

test('管理员可预览参考图，保存时重放校验且沿用题目版本', async () => {
  const app = await start();
  try {
    const c = participant(app.url);
    const drawing = { ...demoReferenceConstruction, hidden: ['s2'] };
    const problem = { ...demo, referenceConstruction: drawing };
    const preview = { problem, ir: { version: drawing.version, ops: drawing.ops } };
    assert.equal((await c.req('/api/admin/preview', 'POST', preview)).status, 401);
    const result = await c.req('/api/admin/preview', 'POST', preview, admin);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.objects.filter(object => object.id === 's1' || object.id === 's9'),
      [{ id: 's1', type: 'Point', x: '6.4', y: '0.6' }, { id: 's9', type: 'Point', x: '4.96', y: '3.48' }]);
    const save = p => c.req('/api/admin/problems', 'PUT', { problem: p, revision: 1 }, admin);
    assert.deepEqual((await save(problem)).body, { revision: 1 });
    const rows = (await c.req('/api/admin/problems', 'GET', undefined, admin)).body;
    assert.deepEqual(rows[0].problem.referenceConstruction, drawing);
    const progress = await c.req(path + '/progress');
    assert.equal(progress.body.problem.referenceConstruction, undefined);
    const invalid = structuredClone(problem);
    invalid.referenceConstruction.ops[0].branch = 1;
    const rejected = await save(invalid);
    assert.equal(rejected.status, 422);
    assert.equal(rejected.body.code, 'invalid_branch');
  } finally { await app.close(); }
});

test('启用题目的正式提交会复核作图，选手接口不返回复核图形', async () => {
  const app = await start();
  try {
    const c = participant(app.url);
    const problem = { ...demo, verification: demoVerification, referenceConstruction: demoReferenceConstruction };
    const saved = await c.req('/api/admin/problems', 'PUT', { problem, revision: 1 }, admin);
    assert.deepEqual(saved.body, { revision: 2 });
    assert.equal((await c.req(path)).body.verification, undefined);
    assert.equal((await c.req(path + '/progress')).body.problem.verification, undefined);
    const wrong = await c.req(path + '/submissions', 'POST', payload(demoConstruction, { answers: correct }, 2));
    assert.equal(wrong.body.status, 'WA');
    assert.equal(wrong.body.code, 'coordinate_dependency');
    const { ops, answers } = demoReferenceConstruction;
    const right = await c.req(path + '/submissions', 'POST', payload(ops, { answers }, 2));
    assert.equal(right.body.status, 'AC');
  } finally { await app.close(); }
});

test('2025 更换外接圆半径后可恢复旧参考作图并重新通过评测', async () => {
  const app = await start();
  try {
    const c = participant(app.url);
    const { ops, answers } = demoReferenceConstruction;
    const submit = (steps, selected, revision) =>
      c.req(path + '/submissions', 'POST', payload(steps, { answers: selected }, revision));
    const original = await submit(ops, answers, 1);
    assert.equal(original.body.status, 'AC');
    const oldShortcut = await submit(demoConstruction, correct, 1);
    assert.equal(oldShortcut.body.status, 'AC');
    const problem = {
      ...applyVariant(demo, demoLargerRadius),
      definition: demoLargerRadiusDefinition,
      verification: demoLargerRadiusVerification,
      referenceConstruction: demoReferenceConstruction,
    };
    const saved = await c.req('/api/admin/problems', 'PUT', { problem, revision: 1 }, admin);
    assert.deepEqual(saved.body, { revision: 2 });
    const restore = (id, generation) =>
      c.req(path + '/restore', 'POST', { revision: 2, generation, source: 'submission', id });
    const restored = await restore(original.body.id, 0);
    assert.equal(restored.status, 200);
    assert.deepEqual(restored.body.draft, demoReferenceConstruction);
    assert.equal(restored.body.objects.find(object => object.id === answers.M).x, '6.40284842319430315361139');
    assert.equal((await submit(ops, answers, 2)).body.status, 'AC');
    assert.equal((await submit(demoConstruction, correct, 2)).body.status, 'WA');
  } finally { await app.close(); }
});

test('同一选手的同一题跨版本只保留最近十次提交，淘汰后无法恢复', async () => {
  const app = await start();
  try {
    const alice = participant(app.url);
    const bob = participant(app.url);
    const submit = (c, revision) => c.req(path + '/submissions', 'POST', payload([], { answers: { M: 'C', N: 'A' } }, revision));
    const bobResult = await submit(bob, 1);
    assert.equal(bobResult.status, 201);
    const ids = [];
    for (let i = 0; i < 8; i++) {
      const result = await submit(alice, 1);
      assert.equal(result.status, 201);
      ids.push(result.body.id);
    }
    const saved = await alice.req('/api/admin/problems', 'PUT', {
      problem: { ...demo, title: '更新后的题目' }, revision: 1,
    }, admin);
    assert.deepEqual(saved.body, { revision: 2 });
    const current = await Promise.all(Array.from({ length: 4 }, () => submit(alice, 2)));
    for (const result of current) assert.equal(result.status, 201);
    ids.push(...current.map(result => result.body.id).sort((a, b) => a - b));
    const history = await alice.req(path + '/submissions');
    assert.deepEqual(history.body.map(row => row.id), ids.slice(-10).reverse());
    assert.deepEqual((await bob.req(path + '/submissions')).body.map(row => row.id), [bobResult.body.id]);
    const restore = id => alice.req(path + '/restore', 'POST', { revision: 2, generation: 0, source: 'submission', id });
    assert.equal((await restore(ids[0])).status, 404);
    assert.equal((await restore(ids[2])).status, 200);
  } finally { await app.close(); }
});
