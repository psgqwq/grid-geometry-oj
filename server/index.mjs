import { createServer } from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { isIP } from 'node:net';
import { isDeepStrictEqual } from 'node:util';
import { demo, demoReferenceConstruction } from './problems.mjs';
import { compileScene, gridCoordinates, InputError, payloadFields, validateProblem, validateProgress } from './schema.mjs';
import { executable, replay } from './engine.mjs';
import { applyVariant, judgeConstruction } from './judge.mjs';
import { canonicalProblemId, migrateProblemIds } from './problem-ids.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const bodyLimit = 400 * 1024;
const submissionLimit = 10;
const empty = { version: 1, ops: [] };
const types = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/admin', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ...['app', 'workspace', 'board', 'markdown', 'admin', 'core', 'icons'].map(name => [`/${name}.js`, [`${name}.js`, 'text/javascript; charset=utf-8']]),
]);

function clientProblem(row) {
  const { definition, alternatives, answerPoints, referenceAnswer, referenceConstruction, tolerance, verification, ...publicData } = JSON.parse(row.spec);
  return { ...publicData, revision: row.revision };
}

function capturedDraft({ ir, answers, presentation }) {
  return {
    version: ir.version, ops: ir.ops, cursor: ir.ops.length,
    hidden: presentation?.hidden ?? [], answers, view: presentation?.view ?? null,
  };
}

function initialGeometry(problem) {
  const relative = gridCoordinates(problem.grid?.origin);
  return new Map(problem.objects.map(({ id, label, ...geometry }) => [id, relative(geometry)]));
}

function sameSecret(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new InputError('请求格式应为 application/json', 415);
  }
  if (Number(req.headers['content-length']) > bodyLimit) {
    req.resume();
    throw new InputError('请求过大', 413);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > bodyLimit) {
      req.resume();
      throw new InputError('请求过大', 413);
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new InputError('JSON 请求格式无效'); }
}

function checkOrigin(req, expectedOrigin) {
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new InputError('跨站请求未获授权', 403);
  const origin = req.headers.origin;
  const allowed = expectedOrigin ? [expectedOrigin] : [`http://${req.headers.host}`, `https://${req.headers.host}`];
  if (origin && !allowed.includes(origin)) {
    throw new InputError('跨站请求未获授权', 403);
  }
}

function rateLimiter(requestsPerClient = 65) {
  const windowMs = 10000;
  const clients = new Map();
  let resetAt = 0;
  let total = 0;
  return (req, path) => {
    const now = Date.now();
    if (now >= resetAt) {
      resetAt = now + windowMs;
      clients.clear();
      total = 0;
    }
    const forwarded = req.headers['x-grid-client-ip'];
    const address = req.socket.remoteAddress === '127.0.0.1' &&
      typeof forwarded === 'string' && isIP(forwarded) ? forwarded : req.socket.remoteAddress;
    const counts = clients.get(address) || { requests: 0, submissions: 0 };
    const submit = req.method === 'POST' && path.endsWith('/submissions');
    if (total >= 180 || counts.requests >= requestsPerClient || (submit && counts.submissions >= 12)) {
      return Math.ceil((resetAt - now) / 1000);
    }
    total++;
    counts.requests++;
    if (submit) counts.submissions++;
    clients.set(address, counts);
    return 0;
  };
}

export function createApp({
  dbPath = process.env.OJ_DB || join(root, 'data', 'geometry.sqlite'),
  adminKey = process.env.OJ_ADMIN_KEY,
  separateAdmin = false,
} = {}) {
  const cookiePath = process.env.OJ_COOKIE_PATH || '/';
  if (!/^\/(?:[a-z0-9_-]+\/)*$/i.test(cookiePath)) throw new Error('OJ_COOKIE_PATH 无效');
  const webAdmin = separateAdmin && process.env.OJ_WEB_ADMIN_ORIGIN;
  const adminOrigin = webAdmin ? new URL(webAdmin) : null;
  if (adminOrigin && (adminOrigin.protocol !== 'https:' || adminOrigin.origin !== webAdmin)) {
    throw new Error('OJ_WEB_ADMIN_ORIGIN 必须是 HTTPS 来源');
  }
  const limitPublic = process.env.OJ_RATE_LIMIT === '1' ? rateLimiter() : null;
  const limitAdminLogin = adminOrigin ? rateLimiter(12) : null;
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 2000;
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS problems(
      id TEXT PRIMARY KEY, revision INTEGER NOT NULL, spec TEXT NOT NULL,
      published INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS problem_versions(
      id TEXT NOT NULL, revision INTEGER NOT NULL, spec TEXT NOT NULL, PRIMARY KEY(id, revision)
    );
    CREATE TABLE IF NOT EXISTS progress(
      participant TEXT NOT NULL, problem TEXT NOT NULL, revision INTEGER NOT NULL, draft TEXT NOT NULL,
      generation INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(participant, problem, revision)
    );
    CREATE TABLE IF NOT EXISTS submissions(
      id INTEGER PRIMARY KEY, participant TEXT NOT NULL, problem TEXT NOT NULL, revision INTEGER NOT NULL,
      submitted TEXT NOT NULL, status TEXT NOT NULL, precision INTEGER, steps INTEGER NOT NULL, construction TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS submissions_history ON submissions(participant, problem, id DESC);
  `);
  function addColumns(table, schema) {
    const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
    for (const [name, definition] of Object.entries(schema)) {
      if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  }
  addColumns('progress', { generation: 'INTEGER NOT NULL DEFAULT 0' });
  addColumns('problems', { published: 'INTEGER NOT NULL DEFAULT 1', sort_order: 'INTEGER NOT NULL DEFAULT 0' });
  migrateProblemIds(db);
  function setting(key) {
    db.prepare('INSERT OR IGNORE INTO settings VALUES (?, ?)').run(key, randomBytes(32).toString('hex'));
    return db.prepare('SELECT value FROM settings WHERE key = ?').get(key).value;
  }
  adminKey ||= setting('admin-key');
  const webAuthorization = adminOrigin ? 'Basic ' + Buffer.from('grid-admin:' + adminKey).toString('base64') : null;
  const sessionKey = setting('session-key');
  const sample = validateProblem({ ...demo, referenceConstruction: demoReferenceConstruction });
  db.prepare('INSERT OR IGNORE INTO problems (id, revision, spec) VALUES (?, 1, ?)').run(demo.id, JSON.stringify(sample));
  db.exec('INSERT OR IGNORE INTO problem_versions SELECT id, revision, spec FROM problems');
  const find = db.prepare('SELECT * FROM problems WHERE id = ?');
  const list = db.prepare('SELECT * FROM problems ORDER BY sort_order, id');
  const publishedList = db.prepare('SELECT * FROM problems WHERE published = 1 ORDER BY sort_order, id');
  const archived = db.prepare('SELECT * FROM problem_versions WHERE id = ? AND revision = ?');
  const getProgress = db.prepare('SELECT draft, generation FROM progress WHERE participant = ? AND problem = ? AND revision = ?');
  const putProgress = db.prepare(`INSERT INTO progress (participant, problem, revision, draft, generation)
    SELECT ?, ?, ?, ?, ?
    WHERE COALESCE((SELECT generation FROM progress WHERE participant = ? AND problem = ? AND revision = ?), 0) = ?
    ON CONFLICT(participant, problem, revision) DO UPDATE SET draft = excluded.draft, generation = excluded.generation`);
  const replaceProgress = db.prepare(`INSERT INTO progress (participant, problem, revision, draft, generation)
    SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM problems WHERE id = ? AND revision = ? AND published = 1)
      AND COALESCE((SELECT generation FROM progress WHERE participant = ? AND problem = ? AND revision = ?), 0) = ?
    ON CONFLICT(participant, problem, revision) DO UPDATE SET draft = excluded.draft, generation = excluded.generation`);
  const pastProgress = db.prepare(`SELECT revision, json_extract(draft, '$.cursor') AS steps
    FROM progress WHERE participant = ? AND problem = ? AND revision < ?
      AND (json_array_length(draft, '$.ops') > 0 OR EXISTS (SELECT 1 FROM json_each(draft, '$.answers')))
    ORDER BY revision DESC LIMIT 1`);
  const getSubmission = db.prepare('SELECT revision, construction FROM submissions WHERE id = ? AND participant = ? AND problem = ?');
  const submissionHistory = db.prepare(`SELECT id, submitted, status, precision, steps, revision FROM submissions
    WHERE participant = ? AND problem = ? ORDER BY id DESC LIMIT ?`);
  const insertSubmission = db.prepare(`INSERT INTO submissions
    (participant, problem, revision, submitted, status, precision, steps, construction) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const trimSubmissions = db.prepare(`DELETE FROM submissions
    WHERE participant = ? AND problem = ? AND id < (
      SELECT id FROM submissions WHERE participant = ? AND problem = ?
      ORDER BY id DESC LIMIT 1 OFFSET ?
    )`);

  function signature(id) { return createHmac('sha256', sessionKey).update(id).digest('hex'); }

  function participant(req, res) {
    const token = /(?:^|;\s*)geometry_session=([a-f0-9]{32})\.([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
    if (token && sameSecret(token[2], signature(token[1]))) return token[1];
    const id = randomBytes(16).toString('hex');
    const secure = req.socket.encrypted || process.env.OJ_SECURE_COOKIE === '1' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `geometry_session=${id}.${signature(id)}; HttpOnly; SameSite=Lax; Path=${cookiePath}; Max-Age=31536000${secure}`);
    return id;
  }

  function requireAdmin(req) {
    if (!sameSecret(req.headers.authorization || '', 'Bearer ' + adminKey)) throw new InputError('管理员密钥无效', 401);
  }

  function getProblem(id) {
    const row = find.get(id);
    if (!row) throw new InputError('题目不存在', 404);
    return row;
  }

  function getPublishedProblem(id) {
    const row = getProblem(id);
    if (!row.published) throw new InputError('题目不存在或还未显示', 404);
    return row;
  }

  function ensureRevision(row, revision) {
    if (row.revision !== revision) throw new InputError('题目已更新，请重新打开页面', 409);
  }

  function ensureGeneration(user, id, revision, expected) {
    const generation = getProgress.get(user, id, revision)?.generation ?? 0;
    if (generation !== expected) throw new InputError('草稿已在另一处恢复，请刷新页面', 409);
  }

  async function api(req, res, path, webAdminAccess) {
    const method = req.method;
    checkOrigin(req, webAdminAccess ? adminOrigin.origin : null);
    if (path === '/api/problems' && method === 'GET') {
      participant(req, res);
      return json(res, 200, publishedList.all().map(row => {
        const { id, title, revision } = clientProblem(row);
        return { id, title, revision };
      }));
    }
    if (path.startsWith('/api/admin/')) {
      if (!webAdminAccess) requireAdmin(req);
      if (path === '/api/admin/problems' && method === 'GET') {
        return json(res, 200, list.all().map(row => ({ problem: JSON.parse(row.spec),
          revision: row.revision, published: Boolean(row.published) })));
      }
      const visibility = /^\/api\/admin\/problems\/([a-z0-9-]{1,40})\/visibility$/.exec(path);
      if (visibility && method === 'PUT') {
        const input = await body(req);
        payloadFields(input, ['published'], '题目显示设置');
        if (typeof input.published !== 'boolean') throw new InputError('请选择显示或隐藏');
        const result = db.prepare('UPDATE problems SET published = ? WHERE id = ?').run(Number(input.published), visibility[1]);
        if (!result.changes) throw new InputError('题目不存在', 404);
        return json(res, 200, { published: input.published });
      }
      if (path === '/api/admin/problems/order' && method === 'PUT') {
        const input = await body(req);
        payloadFields(input, ['ids'], '题目排序');
        if (!Array.isArray(input.ids) || input.ids.some(id => typeof id !== 'string') ||
            new Set(input.ids).size !== input.ids.length) throw new InputError('题目顺序无效');
        db.exec('BEGIN IMMEDIATE');
        try {
          const ids = new Set(db.prepare('SELECT id FROM problems').all().map(row => row.id));
          if (ids.size !== input.ids.length || input.ids.some(id => !ids.has(id))) {
            throw new InputError('题目列表已改变，请刷新后排序', 409);
          }
          const updateOrder = db.prepare('UPDATE problems SET sort_order = ? WHERE id = ?');
          for (const [index, id] of input.ids.entries()) updateOrder.run(index, id);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        return json(res, 200, { ids: input.ids });
      }
      if ((path === '/api/admin/preview' && method === 'POST') || (path === '/api/admin/problems' && method === 'PUT')) {
        const input = await body(req);
        const previewing = method === 'POST';
        payloadFields(input, previewing ? ['problem'] : ['problem', 'revision'], '题目请求', previewing ? ['ir', 'pair'] : []);
        const problem = validateProblem(input.problem);
        if (canonicalProblemId(problem.id) !== problem.id) throw new InputError('此题目 ID 已迁移，请使用新 ID', 409);
        const reference = problem.referenceConstruction;
        let ir = empty;
        if (previewing && input.ir !== undefined) ir = input.ir;
        if (!previewing && reference) ir = { version: reference.version, ops: reference.ops };
        const result = await replay(compileScene(problem, ir, { probe: previewing ? input.pair : undefined }), problem.precision);
        if (result.status !== 'OK') return json(res, 422, result);
        if (previewing) return json(res, 200, result);
        if (problem.verification && reference && problem.answers.every(role => Object.hasOwn(reference.answers, role.id))) {
          const active = { version: reference.version, ops: reference.ops.slice(0, reference.cursor) };
          const judgment = await judgeConstruction(problem, active, reference.answers);
          if (judgment.status !== 'AC') return json(res, 422, {
            ...judgment, error: '参考作图未通过本题复核，请检查几何条件及复核图形。',
          });
        }
        const spec = JSON.stringify(problem);
        let revision;
        db.exec('BEGIN IMMEDIATE');
        try {
          const previous = find.get(problem.id);
          if (previous) {
            ensureRevision(previous, input.revision);
            revision = previous.revision;
            const { referenceAnswer: oldReference, referenceConstruction: oldDrawing, ...oldProblem } = JSON.parse(previous.spec);
            const { referenceAnswer: newReference, referenceConstruction: newDrawing, ...newProblem } = problem;
            if (!isDeepStrictEqual(oldProblem, newProblem)) revision++;
            if (revision !== previous.revision || oldReference !== newReference || !isDeepStrictEqual(oldDrawing, newDrawing)) {
              db.prepare('UPDATE problems SET spec = ?, revision = ? WHERE id = ?').run(spec, revision, problem.id);
              if (revision === previous.revision) {
                db.prepare('UPDATE problem_versions SET spec = ? WHERE id = ? AND revision = ?').run(spec, problem.id, revision);
              }
            }
          } else {
            if (input.revision !== null) throw new InputError('新题目版本应为空', 409);
            revision = 1;
            db.prepare(`INSERT INTO problems (id, revision, spec, published, sort_order)
              VALUES (?, ?, ?, 0, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM problems))`).run(problem.id, revision, spec);
          }
          db.prepare('INSERT OR IGNORE INTO problem_versions VALUES (?, ?, ?)').run(problem.id, revision, spec);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        return json(res, input.revision === null ? 201 : 200, { revision });
      }
    }
    const match = /^\/api\/problems\/([a-z0-9-]{1,40})(?:\/(preview|probe|progress|submissions|restore))?$/.exec(path);
    if (!match) throw new InputError('接口不存在', 404);
    const [, requestedId, action] = match;
    const id = canonicalProblemId(requestedId);
    const row = getPublishedProblem(id);
    const user = participant(req, res);
    const problem = JSON.parse(row.spec);
    if (!action && method === 'GET') return json(res, 200, clientProblem(row));
    if (action === 'progress' && method === 'GET') {
      const saved = getProgress.get(user, id, row.revision);
      return json(res, 200, { revision: row.revision, problem: clientProblem(row), draft: saved ? JSON.parse(saved.draft) : null,
        generation: saved?.generation ?? 0, previous: pastProgress.get(user, id, row.revision) ?? null });
    }
    if (action === 'submissions' && method === 'GET') {
      return json(res, 200, submissionHistory.all(user, id, submissionLimit));
    }
    if (action === 'progress' && method === 'PUT') {
      const input = await body(req);
      payloadFields(input, ['revision', 'draft'], '作图请求', ['generation']);
      const target = input.revision === row.revision ? row :
        Number.isSafeInteger(input.revision) && archived.get(id, input.revision);
      if (!target) ensureRevision(row, input.revision);
      const targetProblem = JSON.parse(target.spec);
      const expected = input.generation ?? 0;
      ensureGeneration(user, id, target.revision, expected);
      const draft = validateProgress(targetProblem, input.draft);
      const result = await replay(compileScene(targetProblem, { version: draft.version, ops: draft.ops }), targetProblem.precision);
      if (result.status !== 'OK') return json(res, 422, result);
      const saved = putProgress.run(user, id, target.revision, JSON.stringify(draft), expected, user, id, target.revision, expected);
      if (!saved.changes) throw new InputError('草稿已在另一处恢复，请刷新页面', 409);
      return json(res, 200, { saved: true });
    }
    if (action === 'restore' && method === 'POST') {
      const input = await body(req);
      payloadFields(input, ['revision', 'generation', 'source', 'id'], '恢复请求');
      ensureRevision(row, input.revision);
      ensureGeneration(user, id, row.revision, input.generation);
      if (!Number.isSafeInteger(input.id) || input.id <= 0 || !['submission', 'draft'].includes(input.source)) {
        throw new InputError('恢复记录无效');
      }
      let sourceRevision, draft;
      if (input.source === 'submission') {
        const submission = getSubmission.get(input.id, user, id);
        if (submission) {
          sourceRevision = submission.revision;
          const { ir, answers, presentation } = JSON.parse(submission.construction);
          draft = capturedDraft({ ir, answers, presentation });
        }
      } else if (input.id < row.revision) {
        const previous = getProgress.get(user, id, input.id);
        if (previous) {
          sourceRevision = input.id;
          draft = JSON.parse(previous.draft);
        }
      }
      if (!draft) throw new InputError('找不到这条作图记录', 404);
      if (sourceRevision !== row.revision) {
        const original = archived.get(id, sourceRevision);
        const former = original && initialGeometry(JSON.parse(original.spec));
        const matches = spec => isDeepStrictEqual(former, initialGeometry(spec));
        const compatible = former && (matches(problem) ||
          problem.verification?.variants.some(variant => matches(applyVariant(problem, variant))));
        if (!compatible) {
          throw new InputError('题目的初始图形已改变，这条记录适用于原版本', 422);
        }
      }
      try { validateProgress(problem, draft); }
      catch (error) {
        if (!(error instanceof InputError)) throw error;
        throw new InputError('这条记录与当前题目设置不兼容。' + error.message, 422);
      }
      const allSteps = await replay(compileScene(problem, { version: draft.version, ops: draft.ops }), problem.precision);
      if (allSteps.status !== 'OK') return json(res, 422, allSteps);
      const current = draft.cursor === draft.ops.length ? allSteps :
        await replay(compileScene(problem, { version: draft.version, ops: draft.ops.slice(0, draft.cursor) }), problem.precision);
      if (current.status !== 'OK') return json(res, 422, current);
      const generation = input.generation + 1;
      const saved = replaceProgress.run(user, id, row.revision, JSON.stringify(draft), generation, id, row.revision,
        user, id, row.revision, input.generation);
      if (!saved.changes) {
        ensureRevision(getPublishedProblem(id), input.revision);
        throw new InputError('草稿已在另一处恢复，请刷新页面', 409);
      }
      return json(res, 200, { draft, generation, objects: current.objects });
    }
    if (['preview', 'probe', 'submissions'].includes(action) && method === 'POST') {
      const input = await body(req);
      const fields = ['revision', 'ir'];
      if (action === 'probe') fields.push('pair');
      if (action === 'submissions') fields.push('answers');
      payloadFields(input, fields, '构造请求', action === 'submissions' ? ['presentation'] : []);
      ensureRevision(row, input.revision);
      const scene = compileScene(problem, input.ir, { probe: input.pair, answers: input.answers });
      if (input.presentation !== undefined) {
        payloadFields(input.presentation, ['hidden', 'view'], '提交时的显示设置');
        validateProgress(problem, capturedDraft(input));
      }
      const result = action === 'submissions'
        ? await judgeConstruction(problem, input.ir, input.answers, scene)
        : await replay(scene, problem.precision);
      if (action !== 'submissions') return json(res, 200, result);
      const record = { submitted: new Date().toISOString(), status: result.status, precision: result.precision,
        steps: input.ir.ops.length, revision: row.revision };
      db.exec('BEGIN IMMEDIATE');
      let insert;
      try {
        ensureRevision(getPublishedProblem(id), input.revision);
        insert = insertSubmission.run(user, id, row.revision, record.submitted, record.status, record.precision, record.steps,
          JSON.stringify({ ir: input.ir, answers: input.answers, presentation: input.presentation }));
        trimSubmissions.run(user, id, user, id, submissionLimit - 1);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return json(res, 201, { ...result, ...record, id: Number(insert.lastInsertRowid) });
    }
    throw new InputError('不支持该请求', 405);
  }

  async function handleRequest(req, res, allowAdmin, webAdminAccess = false) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const adminRoute = path === '/admin' || path === '/admin.js' ||
        path === '/api/admin' || path.startsWith('/api/admin/');
      if (adminRoute && !allowAdmin) return json(res, 404, { error: '页面不存在' });
      if (path.startsWith('/api/')) {
        if (webAdminAccess && !adminRoute) return json(res, 404, { error: '页面不存在' });
        if (!allowAdmin && limitPublic && ['POST', 'PUT'].includes(req.method)) {
          const retry = limitPublic(req, path);
          if (retry) {
            res.setHeader('Retry-After', retry);
            return json(res, 429, { error: '请求过于频繁，请稍后再试。' });
          }
        }
        return await api(req, res, path, webAdminAccess);
      }
      const asset = types.get(path);
      if (!asset || req.method !== 'GET') return json(res, 404, { error: '页面不存在' });
      if (path === '/' && !webAdminAccess) {
        const requestedId = url.searchParams.get('p');
        const id = canonicalProblemId(requestedId);
        if (id !== requestedId) {
          url.searchParams.set('p', id);
          res.writeHead(308, { Location: url.search, 'Cache-Control': 'no-store' });
          return res.end();
        }
      }
      if (asset[0] === 'index.html' && !webAdminAccess) participant(req, res);
      const content = readFileSync(join(root, 'web', asset[0]));
      res.writeHead(200, { 'Content-Type': asset[1], 'Cache-Control': webAdminAccess ? 'no-store' : 'no-cache' });
      res.end(content);
    } catch (error) {
      if (error instanceof InputError) json(res, error.status, { error: error.message });
      else {
        console.error(error);
        json(res, 500, { error: '服务器暂时无法完成计算' });
      }
    }
  }
  const options = { requestTimeout: 12000, headersTimeout: 7000, maxHeaderSize: 8192 };
  const server = createServer(options, (req, res) => handleRequest(req, res, !separateAdmin));
  const listeners = [server];
  const adminServer = separateAdmin ? createServer(options, (req, res) => {
    if (adminOrigin && req.headers.host === adminOrigin.host) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      if (sameSecret(req.headers.authorization || '', webAuthorization)) return handleRequest(req, res, true, true);
      if (req.headers.authorization) {
        const retry = limitAdminLogin(req, '');
        if (retry) {
          res.setHeader('Retry-After', retry);
          return json(res, 429, { error: '登录尝试过于频繁，请稍后再试。' });
        }
      }
      res.setHeader('WWW-Authenticate', 'Basic realm="Grid Admin", charset="UTF-8"');
      return json(res, 401, { error: '需要管理员身份' });
    }
    const port = req.socket.localPort;
    if (req.headers.host !== '127.0.0.1:' + port &&
        !(port === 80 && req.headers.host === '127.0.0.1')) {
      return json(res, 404, { error: '页面不存在' });
    }
    return handleRequest(req, res, true);
  }) : null;
  if (adminServer) listeners.push(adminServer);
  let openServers = listeners.length;
  for (const listener of listeners) {
    listener.on('close', () => {
      if (--openServers === 0) db.close();
    });
  }
  return { server, adminServer, adminKey };
}

if (process.argv[1] && existsSync(process.argv[1]) &&
    import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await start();

async function start() {
  if (!existsSync(executable)) {
    console.error('请先运行 node scripts/build.mjs');
    process.exitCode = 1;
    return;
  }
  const { server, adminServer, adminKey } = createApp({ separateAdmin: true });
  const host = process.env.OJ_HOST || '127.0.0.1';
  const port = Number(process.env.OJ_PORT || 4173);
  const adminPort = Number(process.env.OJ_ADMIN_PORT || 4174);
  await Promise.all([
    once(server.listen(port, host), 'listening'),
    once(adminServer.listen(adminPort, '127.0.0.1'), 'listening'),
  ]);
  console.log(`作图工作台 · http://${host}:${server.address().port}`);
  console.log(`本地题目编辑器 · http://127.0.0.1:${adminServer.address().port}/admin`);
  if (!process.env.OJ_ADMIN_KEY && process.env.OJ_LOG_ADMIN_KEY !== '0') {
    console.log(`本地管理员密钥 ${adminKey}`);
  }
}
