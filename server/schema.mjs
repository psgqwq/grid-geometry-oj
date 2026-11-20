import { constraints } from './problems.mjs';

export const tiers = [100, 200, 500, 1000];
const kinds = ['Point', 'Line', 'Segment', 'Ray', 'Circle'];
const pairKinds = ['linear-linear', 'linear-circle', 'circle-circle'];
const tag = { Point: 'P', Line: 'L', Segment: 'S', Ray: 'R', Circle: 'C' };
const opFields = {
  line: [], intersect: ['branch'], pointOnLine: ['t'], pointOnCircle: ['t', 'side'], pointInCell: ['u', 'v'],
};
const reserved = /^s\d+$/;
const named = /^[A-Za-z][A-Za-z0-9_-]{0,23}$/;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function require(ok, message) {
  if (!ok) throw new InputError(message);
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function object(value, fields, label, optional = []) {
  require(record(value), `${label}必须是对象`);
  require(Object.keys(value).every(key => fields.includes(key) || optional.includes(key)) &&
    fields.every(key => Object.hasOwn(value, key)), `${label}字段有缺漏或包含未知字段`);
}

function array(value, min, max, label) {
  require(Array.isArray(value) && value.length >= min && value.length <= max, `${label}数量应为 ${min}–${max}`);
  return value;
}

function string(value, max, label, allowEmpty = false) {
  require(typeof value === 'string' && value.length <= max && (allowEmpty || value.trim()), `${label}格式或长度无效`);
  return value;
}

function integer(value, min, max, label) {
  require(Number.isSafeInteger(value) && value >= min && value <= max, `${label}应为 ${min}–${max} 的整数`);
  return value;
}

function boolean(value, label) {
  require(typeof value === 'boolean', `${label}必须是布尔值`);
}

function decimal(value, label, lower = 'any') {
  require(typeof value === 'string' && value.length <= 1250 && /^[+-]?\d+(?:\.\d+)?$/.test(value),
    `${label}必须用十进制字符串表示，最多 1250 个字符`);
  if (lower !== 'any') {
    const zero = !/[1-9]/.test(value);
    require((!value.startsWith('-') || zero) && (lower !== 'positive' || !zero), `${label}超出有效范围`);
  }
}

function coordinate(value, label, lower = 'any') {
  if (typeof value !== 'string' || !value.includes('/')) return decimal(value, label, lower);
  require(value.length <= 1250 && /^[+-]?\d+\/\d+$/.test(value), `${label}必须是十进制数或分数字符串`);
  const [numerator, denominator] = value.split('/');
  require(/[1-9]/.test(denominator), `${label}的分母必须大于零`);
  if (lower === 'positive') {
    require(!numerator.startsWith('-') && /[1-9]/.test(numerator), `${label}必须大于零`);
  }
}

function fractionParts(value) {
  if (value.includes('/')) return value.split('/').map(part => BigInt(part));
  const [integer, decimals = ''] = value.split('.');
  return [BigInt(integer + decimals), 10n ** BigInt(decimals.length)];
}

// Convert authored positions to the grid frame. Grid handles keep their integer indices.
export function gridCoordinates(origin = { x: '0', y: '0' }) {
  const offset = [fractionParts(origin.x), fractionParts(origin.y)];
  function relative(value, [offsetNumerator, offsetDenominator]) {
    const [numerator, denominator] = fractionParts(value);
    const top = numerator * offsetDenominator - offsetNumerator * denominator;
    const bottom = denominator * offsetDenominator;
    let gcd = top < 0n ? -top : top;
    let remainder = bottom;
    while (remainder) [gcd, remainder] = [remainder, gcd % remainder];
    return gcd === bottom ? String(top / gcd) : `${top / gcd}/${bottom / gcd}`;
  }
  return item => Object.hasOwn(item, 'x')
    ? { ...item, x: relative(item.x, offset[0]), y: relative(item.y, offset[1]) } : item;
}

const matchesType = (type, expected) => Array.isArray(expected) ? expected.includes(type) : type === expected;

export function validateProblem(p) {
  object(p, ['version', 'id', 'title', 'statement', 'definition', 'objects', 'grid', 'view',
    'tools', 'maxSteps', 'precision', 'tolerance', 'answers'], '题目',
    ['alternatives', 'answerPoints', 'referenceAnswer', 'referenceConstruction', 'verification']);
  require(p.version === 1, '不支持该题目版本');
  require(typeof p.id === 'string' && p.id.length <= 40 && slug.test(p.id), '题目 ID 只接受小写英文字母、数字和连字符');
  string(p.title, 90, '题目名称');
  string(p.statement, 10000, '题面');
  string(p.definition, 6000, '数学定义');
  if (Object.hasOwn(p, 'referenceAnswer')) string(p.referenceAnswer, 10000, '参考答案', true);
  const types = new Map();
  for (const item of array(p.objects, 1, 80, '已知对象')) {
    require(record(item) && kinds.includes(item.type), '初始对象类型无效');
    const fields = ['id', 'type'];
    const semicircle = item.type === 'Circle' && Object.hasOwn(item, 'diameter');
    if (item.type === 'Point') fields.push('x', 'y');
    else if (item.type === 'Circle') fields.push(...(semicircle ? ['diameter'] : ['x', 'y', 'radiusSquared']));
    else fields.push('a', 'b');
    object(item, fields, '初始对象', ['label']);
    require(typeof item.id === 'string' && named.test(item.id) && !reserved.test(item.id) && !types.has(item.id),
      '初始对象 ID 重复或格式无效');
    if (item.label !== undefined) string(item.label, 24, '对象名称');
    if (semicircle) array(item.diameter, 2, 2, '半圆的直径端点');
    else if (item.type === 'Point' || item.type === 'Circle') {
      coordinate(item.x, `${item.id}.x`);
      coordinate(item.y, `${item.id}.y`);
      if (item.type === 'Circle') coordinate(item.radiusSquared, `${item.id}.radiusSquared`, 'positive');
    }
    types.set(item.id, item.type);
  }
  for (const item of p.objects.filter(item => ['Line', 'Segment', 'Ray'].includes(item.type))) {
    require(item.a !== item.b && types.get(item.a) === 'Point' && types.get(item.b) === 'Point',
      `${item.id} 应引用两个不同的初始点`);
  }
  for (const item of p.objects.filter(item => item.diameter)) {
    const [from, to] = item.diameter;
    require(from !== to && types.get(from) === 'Point' && types.get(to) === 'Point', '半圆须引用两个不同的直径端点');
  }
  if (Object.hasOwn(p, 'verification')) {
    object(p.verification, ['varyFreePoints', 'variants'], '作图复核');
    boolean(p.verification.varyFreePoints, '任取点复核');
    const movable = new Map(p.objects.filter(item => Object.hasOwn(item, 'x')).map(item => [item.id, item]));
    for (const variant of array(p.verification.variants, 0, 4, '复核图形')) {
      const seen = new Set();
      for (const item of array(variant, 1, movable.size, '复核对象')) {
        require(record(item) && movable.has(item.id) && !seen.has(item.id), '未知或重复的复核对象');
        const original = movable.get(item.id);
        const circle = original.type === 'Circle';
        object(item, circle ? ['id', 'x', 'y', 'radiusSquared'] : ['id', 'x', 'y'], '复核对象');
        coordinate(item.x, '复核坐标 x');
        coordinate(item.y, '复核坐标 y');
        if (circle) coordinate(item.radiusSquared, '复核圆的半径平方', 'positive');
        seen.add(item.id);
      }
    }
  }
  if (p.grid !== null) {
    object(p.grid, ['xMin', 'xMax', 'yMin', 'yMax', 'points', 'intersections'], '网格', ['origin']);
    for (const key of ['xMin', 'xMax', 'yMin', 'yMax']) integer(p.grid[key], -50, 50, `网格 ${key}`);
    require(p.grid.xMin < p.grid.xMax && p.grid.yMin < p.grid.yMax, '网格范围无效');
    boolean(p.grid.points, '格点权限');
    boolean(p.grid.intersections, '网格线求交权限');
    if (Object.hasOwn(p.grid, 'origin')) {
      object(p.grid.origin, ['x', 'y'], '网格原点');
      coordinate(p.grid.origin.x, '网格原点 x');
      coordinate(p.grid.origin.y, '网格原点 y');
    }
  }
  object(p.view, ['xMin', 'xMax', 'yMin', 'yMax'], '初始视图');
  for (const key of ['xMin', 'xMax', 'yMin', 'yMax']) {
    require(Number.isFinite(p.view[key]) && Math.abs(p.view[key]) <= 100000, `视图 ${key} 无效`);
  }
  require(p.view.xMax - p.view.xMin >= 0.01 && p.view.yMax - p.view.yMin >= 0.01, '初始视图范围过小');
  object(p.tools, ['line', 'intersect', 'pairs'], '工具权限');
  boolean(p.tools.line, '直尺权限');
  boolean(p.tools.intersect, '求交权限');
  array(p.tools.pairs, 0, 3, '求交组合');
  require(p.tools.pairs.every(pair => pairKinds.includes(pair)) && new Set(p.tools.pairs).size === p.tools.pairs.length,
    '求交组合无效');
  integer(p.maxSteps, 0, 160, '作图上限');
  object(p.precision, ['start', 'max'], '精度配置');
  require(tiers.includes(p.precision.start) && tiers.includes(p.precision.max) && p.precision.start <= p.precision.max,
    '精度请选择 100、200、500 或 1000 位，并确保上限不小于起始值');
  decimal(p.tolerance, '判题容差', 'nonnegative');
  const roles = new Map();
  for (const role of array(p.answers, 1, 8, '答案')) {
    object(role, ['id', 'type'], '答案角色');
    require(typeof role.id === 'string' && named.test(role.id) && !roles.has('@' + role.id) && kinds.includes(role.type),
      '答案角色 ID 或类型无效');
    roles.set('@' + role.id, role.type);
  }
  if (Object.hasOwn(p, 'referenceConstruction')) validateProgress(p, p.referenceConstruction);
  const coordinateMode = Object.hasOwn(p, 'answerPoints');
  require(coordinateMode !== Object.hasOwn(p, 'alternatives'), '请选择一种判题方式');
  if (coordinateMode) {
    object(p.answerPoints, p.answers.map(role => role.id), '标准答案点');
    for (const role of p.answers) {
      require(role.type === 'Point', '坐标判题只接受点类型的答案');
      const point = p.answerPoints[role.id];
      object(point, ['x', 'y'], `标准答案 ${role.id}`);
      coordinate(point.x, `标准答案 ${role.id}.x`);
      coordinate(point.y, `标准答案 ${role.id}.y`);
    }
    return p;
  }
  require(Array.isArray(p.alternatives) && p.alternatives.length === 1, '约束判题需要一组条件');
  for (const rule of array(p.alternatives[0], 1, 24, '数学约束')) {
    require(record(rule) && typeof rule.op === 'string' && Object.hasOwn(constraints, rule.op), '未知数学约束');
    object(rule, rule.op === 'lengthRatio' ? ['op', 'args', 'factor'] : ['op', 'args'], '数学约束');
    const signature = constraints[rule.op];
    if (rule.op === 'insideGrid') require(p.grid, '网格内约束需要配置网格');
    array(rule.args, signature.length, signature.length, rule.op);
    for (const [i, ref] of rule.args.entries()) {
      require(typeof ref === 'string' && matchesType(roles.get(ref) || types.get(ref), signature[i]),
        `${rule.op} 的第 ${i + 1} 个引用不存在或类型错误`);
    }
    if (rule.op === 'lengthRatio') decimal(rule.factor, '长度倍率', 'positive');
  }
  return p;
}

function initialRow(item) {
  const type = tag[item.type];
  if (type === 'P') return [item.id, type, item.x, item.y];
  if (item.diameter) return [item.id, 'H', ...item.diameter];
  if (type === 'C') return [item.id, type, item.x, item.y, item.radiusSquared];
  return [item.id, type, item.a, item.b];
}

export function compileScene(p, ir, { probe, answers } = {}) {
  object(ir, ['version', 'ops'], '构造指令');
  require(ir.version === 1, '不支持该指令版本');
  array(ir.ops, 0, p.maxSteps, '构造步骤');
  const types = new Map(p.objects.map(item => [item.id, item.type]));
  const builtin = new Map();
  const grid = p.grid;
  const relative = grid?.origin ? gridCoordinates(grid.origin) : item => item;

  function lattice(id, x, y) { builtin.set(id, [id, 'P', String(x), String(y)]); }

  function resolve(id, allowGridLine = false) {
    string(id, 32, '对象 ID');
    if (types.has(id)) return types.get(id);
    const point = /^gp:(-?\d{1,2}):(-?\d{1,2})$/.exec(id);
    if (grid?.points && point) {
      const x = Number(point[1]), y = Number(point[2]);
      if (id === `gp:${x}:${y}` && x >= grid.xMin && x <= grid.xMax && y >= grid.yMin && y <= grid.yMax) {
        lattice(id, x, y);
        return 'Point';
      }
    }
    const match = /^(gx|gy):(-?\d{1,2})$/.exec(id);
    if (allowGridLine && grid && match) {
      const [, axis, raw] = match;
      const coordinate = Number(raw);
      const v = axis === 'gx';
      const low = v ? grid.xMin : grid.yMin, high = v ? grid.xMax : grid.yMax;
      if (id === `${axis}:${coordinate}` && coordinate >= low && coordinate <= high) {
        const pointA = v ? [coordinate, grid.yMin] : [grid.xMin, coordinate];
        const pointB = v ? [coordinate, grid.yMax] : [grid.xMax, coordinate];
        const a = `gp:${pointA.join(':')}`, b = `gp:${pointB.join(':')}`;
        lattice(a, ...pointA);
        lattice(b, ...pointB);
        builtin.set(id, [id, 'S', a, b]);
        return 'Segment';
      }
    }
    throw new InputError('对象 ID 未经授权或尚未构造');
  }

  function intersectionArgs(args) {
    require(p.tools.intersect, '本题未开放求交工具');
    array(args, 2, 2, '求交参数');
    const pair = args.map(id => resolve(id, grid?.intersections));
    require(pair.every(type => type !== 'Point') && args[0] !== args[1], '请选择两个不同的线或圆');
    require(!args.every(id => /^g[xy]:/.test(id)), '网格线之间的交点由格点权限控制');
    const circleCount = pair.filter(type => type === 'Circle').length;
    require(p.tools.pairs.includes(pairKinds[circleCount]), '本题未开放此类对象求交');
  }

  function freePointRow(item) {
    array(item.args, 1, 1, '任取点参数');
    const [source] = item.args;
    if (item.op === 'pointInCell') {
      require(grid, '本题没有网格');
      string(source, 32, '格子 ID');
      const cell = /^gc:(-?\d{1,2}):(-?\d{1,2})$/.exec(source);
      require(cell, '格子 ID 无效');
      const x = Number(cell[1]), y = Number(cell[2]);
      require(source === `gc:${x}:${y}` && x >= grid.xMin && x < grid.xMax && y >= grid.yMin && y < grid.yMax,
        '格子不在题目网格内');
      decimal(item.u, '格子内横向参数');
      decimal(item.v, '格子内纵向参数');
      return [item.id, item.op, x, y, item.u, item.v];
    }
    decimal(item.t, '任取点参数');
    if (item.op === 'pointOnLine') {
      require(['Line', 'Segment', 'Ray'].includes(resolve(source, true)), '请指定直线、线段或射线');
      return [item.id, item.op, source, item.t];
    }
    require(resolve(source) === 'Circle', '请指定一个圆');
    require(item.side === 1 || item.side === -1, '圆上任取点的半圆参数无效');
    return [item.id, item.op, source, item.t, item.side];
  }

  const steps = ir.ops.map((item, index) => {
    require(record(item) && typeof item.op === 'string' && Object.hasOwn(opFields, item.op), '构造操作未授权');
    object(item, ['id', 'op', 'args', ...opFields[item.op]], '构造步骤');
    require(item.id === `s${index + 1}`, '步骤 ID 无效或重复');
    let row;
    if (item.op === 'line') {
      require(p.tools.line, '本题未开放直尺工具');
      array(item.args, 2, 2, '构造参数');
      require(item.args.every(id => resolve(id) === 'Point') && item.args[0] !== item.args[1], '请选择两个不同的点');
      row = [item.id, item.op, ...item.args];
    } else if (item.op === 'intersect') {
      intersectionArgs(item.args);
      integer(item.branch, 0, 1, '交点分支');
      row = [item.id, item.op, ...item.args, item.branch];
    } else {
      row = freePointRow(item);
    }
    types.set(item.id, item.op === 'line' ? 'Line' : 'Point');
    return row;
  });

  if (probe !== undefined) intersectionArgs(probe);
  if (answers !== undefined) {
    object(answers, p.answers.map(role => role.id), '答案');
    for (const role of p.answers) {
      require(resolve(answers[role.id]) === role.type, `答案 ${role.id} 应为 ${role.type}`);
    }
  }

  const initial = [
    ...p.objects.filter(item => item.type === 'Point').map(item => initialRow(relative(item))),
    ...p.objects.filter(item => item.type !== 'Point').map(item => initialRow(relative(item))),
    ...[...builtin.values()].sort((a, b) => Number(b[1] === 'P') - Number(a[1] === 'P')),
  ];
  let mode = 'preview';
  let extra = [];
  if (probe !== undefined) {
    mode = 'probe';
    extra = [probe];
  } else if (answers !== undefined) {
    mode = 'solve';
    let groups = p.alternatives;
    if (!groups) {
      groups = [p.answers.map(role => {
        const target = 'target:' + role.id;
        const { x, y } = relative(p.answerPoints[role.id]);
        initial.push([target, 'P', x, y]);
        return { op: 'samePoint', args: ['@' + role.id, target] };
      })];
    }
    extra = [[p.tolerance, groups.length]];
    if (groups.some(group => group.some(rule => rule.op === 'insideGrid'))) {
      initial.push(['bounds:min', 'P', grid.xMin, grid.yMin], ['bounds:max', 'P', grid.xMax, grid.yMax]);
    }
    for (const group of groups) {
      extra.push([group.length]);
      for (const rule of group) {
        const args = rule.args.map(ref => ref.startsWith('@') ? answers[ref.slice(1)] : ref);
        if (rule.op === 'insideGrid') args.push('bounds:min', 'bounds:max');
        extra.push([rule.op, args.length, ...args,
          ...(rule.op === 'lengthRatio' ? [rule.factor] : [])]);
      }
    }
  }
  require(initial.length + steps.length <= 500, '对象数量超出上限');
  return [
    mode, [initial.length], ...initial, [steps.length], ...steps, ...extra,
  ].map(row => Array.isArray(row) ? row.join(' ') : row).join('\n') + '\n';
}

export function validateProgress(problem, payload) {
  object(payload, ['version', 'ops', 'cursor', 'hidden', 'answers', 'view'], '作图进度');
  compileScene(problem, { version: payload.version, ops: payload.ops });
  integer(payload.cursor, 0, payload.ops.length, '历史位置');
  const ids = new Set([...problem.objects, ...payload.ops].map(item => item.id));
  for (const id of array(payload.hidden, 0, ids.size, '隐藏对象')) require(ids.has(id), '隐藏对象 ID 无效');
  require(new Set(payload.hidden).size === payload.hidden.length, '隐藏对象重复');
  require(record(payload.answers) && Object.keys(payload.answers).length <= problem.answers.length, '答案进度无效');
  for (const [role, id] of Object.entries(payload.answers)) {
    const spec = problem.answers.find(item => item.id === role);
    require(Boolean(spec), '答案角色无效');
    const validation = { ...problem, answers: [spec], alternatives: [] };
    compileScene(validation, { version: payload.version, ops: payload.ops.slice(0, payload.cursor) }, { answers: { [role]: id } });
  }
  if (payload.view !== null) {
    object(payload.view, ['x', 'y', 'scale'], '画板视图');
    require(Number.isFinite(payload.view.x) && Math.abs(payload.view.x) <= 1e7 &&
      Number.isFinite(payload.view.y) && Math.abs(payload.view.y) <= 1e7 &&
      Number.isFinite(payload.view.scale) && payload.view.scale >= 0.005 && payload.view.scale <= 5000, '画板视图超出范围');
  }
  return payload;
}

export function payloadFields(value, fields, label, optional) { object(value, fields, label, optional); }
