import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { executable } from '../server/engine.mjs';
import { createApp } from '../server/index.mjs';
import { demo, demoReferenceConstruction } from '../server/problems.mjs';
import { validateProblem } from '../server/schema.mjs';

if (!existsSync(executable)) throw new Error('请先运行 node scripts/build.mjs 编译几何引擎。');
const args = process.argv.slice(2);
const drafts = args[0] === '--drafts';
if (args.length && (!drafts || args.length !== 1)) throw new Error('用法：node scripts/import-problems.mjs [--drafts]');
const catalog = new URL('../examples/published-problems.json', import.meta.url);
const selection = drafts
  ? (await import('../server/grid-archive-problems.mjs')).archiveProblems
  : JSON.parse(readFileSync(catalog, 'utf8'));
const problems = selection.map(validateProblem);
const defaultSample = validateProblem({ ...demo, referenceConstruction: demoReferenceConstruction });
const { server, adminKey } = createApp({ adminKey: randomBytes(32).toString('hex') });
const path = '/api/admin/problems';
try {
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  async function request(path, body) {
    const headers = { Authorization: 'Bearer ' + adminKey };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'PUT', headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? result.code ?? 'HTTP ' + response.status);
    return result;
  }

  const existing = await request(path);
  const currentById = new Map(existing.map(row => [row.problem.id, row]));
  const sample = currentById.get(demo.id);
  const replaceSample = !drafts && sample?.revision === 1 && isDeepStrictEqual(sample.problem, defaultSample);
  for (const problem of problems) {
    const current = currentById.get(problem.id);
    if (current && !(problem.id === demo.id && replaceSample)) {
      console.log('已存在，跳过：' + problem.title + ' (' + problem.id + ')');
      continue;
    }
    try {
      await request(path, { problem, revision: current?.revision ?? null });
      if (!drafts && !current) await request(path + '/' + problem.id + '/visibility', { published: true });
      console.log((drafts ? '已导入隐藏题：' : '已导入：') + problem.title);
    } catch (error) {
      throw new Error(problem.title + ' 导入失败：' + error.message, { cause: error });
    }
  }
  if (replaceSample && existing.length === 1) {
    await request(path + '/order', { ids: problems.map(problem => problem.id) });
  }
} finally {
  await new Promise(resolve => server.close(resolve));
}
