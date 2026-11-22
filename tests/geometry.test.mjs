import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replay } from '../server/engine.mjs';
import { compileScene, validateProblem } from '../server/schema.mjs';
import { demo, demoConstruction, demoReferenceConstruction, demoVerification, shortestPerimeterProblem } from '../server/problems.mjs';
import { equilateralChordProblem, semicircleAngleProblem } from '../server/added-problems.mjs';
import { archiveProblems } from '../server/grid-archive-problems.mjs';
import { judgeConstruction } from '../server/judge.mjs';

const normal = { start: 100, max: 1000 };
const ir = (ops = []) => ({ version: 1, ops });
const solve = (problem, ops, answers) => replay(compileScene(validateProblem(problem), ir(ops), { answers }), problem.precision);
const point = (id, x, y = '0') => ({ id, type: 'Point', x, y });
const line = (id, a, b) => ({ id, type: 'Line', a, b });
const circle = (id, x, y, radiusSquared) => ({ id, type: 'Circle', x, y, radiusSquared });

function raw(objects, ops = [], pair = null) {
  const mode = pair ? 'probe' : 'preview';
  return replay([mode, objects.length, ...objects, ops.length, ...ops, ...(pair ? [pair] : [])].join('\n') + '\n', normal);
}

const fixture = [
  'A P -5 0', 'B P 5 0', 'O P 0 0', 'U P 4 0', 'V P 8 0',
  'I P -5 0.1', 'J P 5 0.1', 'K P 5 1', 'S P 5 0.000000000000000000000000001',
  'L L A B', 'rev L B A', 'par L I J', 'near L I S',
  'ray R O B', 'away R A I', 'seg S O U', 'next S U V', 'gap S B V', 'overlap S O B',
  'c C 0 0 25', 'c2 C 6 0 25', 'c3 C 10 0 25', 'c4 C 0 0 25',
  'tangent C 0 0.1 0.01', 'small C 0 0 1', 'disjoint C 11 0 25', 'off C 9 15 1',
];
const probe = (a, b, ops) => raw(fixture, ops, [a, b].join(' '));
const coordinates = result => result.candidates.map(({ branch, x, y }) => [branch, Number(x), Number(y)]);

test('附图第二问固定数据自洽，五步 AC，错选 WA', async () => {
  const problem = validateProblem(demo);
  const tangent = await replay(compileScene(problem, ir(), { probe: ['PA', 'omega'] }), normal);
  assert.deepEqual(coordinates(tangent), [[0, 4, 3]]);
  const consistent = structuredClone(problem);
  consistent.answers = [{ id: 'A', type: 'Point' }];
  consistent.tolerance = '0';
  consistent.alternatives = [[
    { op: 'samePoint', args: ['@A', 'A'] },
    { op: 'equalLength', args: ['A', 'B', 'B', 'C'] },
  ]];
  assert.equal((await solve(consistent, [], { A: 'A' })).status, 'AC');
  assert.equal((await solve(problem, demoConstruction, { M: 's1', N: 's5' })).status, 'AC');
  assert.equal((await solve(problem, demoConstruction, { M: 'C', N: 'A' })).status, 'WA');
});

test('2025 题参考作图以几何关系定位，外接圆缩小时仍精确通过', async () => {
  const changed = structuredClone(demo);
  for (const [id, replacement] of Object.entries({
    B: { x: '1.36', y: '1.68' }, C: { x: '4.264', y: '1.152' }, omega: { x: '2.9', y: '1.9', radiusSquared: '2.42' },
  })) Object.assign(changed.objects.find(object => object.id === id), replacement);
  for (const problem of [demo, changed]) {
    const { ops, answers } = demoReferenceConstruction;
    assert.equal((await solve({ ...problem, tolerance: '0' }, ops, answers)).status, 'AC');
  }
});

test('两道新增作图题以几何条件验收，半圆裁掉不可用的下半圈', async () => {
  const equilateral = equilateralChordProblem, arc = semicircleAngleProblem;
  for (const problem of [equilateral, arc]) {
    const { ops, answers } = problem.referenceConstruction;
    const result = await solve(problem, ops, answers);
    assert.equal(result.status, 'AC', problem.id + ' ' + JSON.stringify(result));
    const incorrect = { ...answers, [problem.answers[0].id]: 'A' };
    assert.equal((await solve(problem, ops, incorrect)).status, 'WA');
  }
  const reference = arc.referenceConstruction;
  assert.equal((await solve({ ...arc, tolerance: '0' }, reference.ops, reference.answers)).status, 'AC');
  const cut = ir([{ id: 's1', op: 'line', args: ['gp:4:0', 'gp:4:5'] }]);
  const result = await replay(compileScene(arc, cut, { probe: ['s1', 'omega'] }), arc.precision);
  assert.deepEqual(result.candidates.map(item => item.branch), [1]);
  const lower = ir([{ id: 's1', op: 'pointOnCircle', args: ['omega'], t: '-0.5', side: 1 }]);
  assert.equal((await replay(compileScene(arc, lower), arc.precision)).code, 'outside_domain');
});

test('四题参考图通过复核，碰巧正确的作图和直接点坐标被拒绝', async () => {
  const p25 = { ...demo, verification: demoVerification, referenceConstruction: demoReferenceConstruction };
  for (const p of [equilateralChordProblem, shortestPerimeterProblem, p25, semicircleAngleProblem]) {
    const { ops, answers } = validateProblem(p).referenceConstruction;
    assert.equal((await judgeConstruction(p, ir(ops), answers)).status, 'AC', p.id);
  }
  const bakedIn = ir(demoConstruction);
  const roles = { M: 's1', N: 's5' };
  assert.equal((await solve(p25, bakedIn.ops, roles)).status, 'AC');
  assert.equal((await judgeConstruction(p25, bakedIn, roles)).code, 'coordinate_dependency');

  const onlyFree = { ...demo, verification: { varyFreePoints: true, variants: [] } };
  const guessed = ir([
    { id: 's1', op: 'pointInCell', args: ['gc:6:0'], u: '0.4', v: '0.6' },
    { id: 's2', op: 'pointInCell', args: ['gc:4:3'], u: '0.96', v: '0.48' },
  ]);
  assert.equal((await solve(onlyFree, guessed.ops, { M: 's1', N: 's2' })).status, 'AC');
  assert.equal((await judgeConstruction(onlyFree, guessed, { M: 's1', N: 's2' })).code, 'coordinate_dependency');

  const auxiliary = { ...onlyFree, answers: [{ id: 'X', type: 'Point' }] };
  auxiliary.alternatives = [[{ op: 'samePoint', args: ['@X', 'A'] }]];
  const arbitraryGuide = ir([
    { id: 's1', op: 'pointOnLine', args: ['PA'], t: '1.25' },
    { id: 's2', op: 'line', args: ['P', 's1'] },
    { id: 's3', op: 'intersect', args: ['s2', 'BA'], branch: 0 },
  ]);
  assert.equal((await judgeConstruction(auxiliary, arbitraryGuide, { X: 's3' })).status, 'AC');
});

test('2018 至 2022 年五道题的参考作图通过评测和题目复核', async () => {
  assert.deepEqual(archiveProblems.map(problem => problem.title), ['2018', '2019', '2020', '2021', '2022']);
  for (const problem of archiveProblems) {
    const { ops, answers } = validateProblem(problem).referenceConstruction;
    const solution = ir(ops);
    const accepted = await judgeConstruction(problem, solution, answers);
    assert.equal(accepted.status, 'AC', problem.title + ' ' + JSON.stringify(accepted));
    const wrong = { ...answers, [problem.answers[0].id]: 'A' };
    const rejected = await judgeConstruction(problem, solution, wrong);
    assert.equal(rejected.status, 'WA', problem.title + ' ' + JSON.stringify(rejected));
  }

  const rotation = archiveProblems[0];
  const { ops, answers } = rotation.referenceConstruction;
  assert.equal((await solve({ ...rotation, tolerance: '0' }, ops, answers)).status, 'AC');
  const guessed = ir([{ id: 's1', op: 'pointInCell', args: ['gc:3:6'], u: '0.76', v: '0.68' }]);
  assert.equal((await solve(rotation, guessed.ops, { P: 's1' })).status, 'AC');
  assert.equal((await judgeConstruction(rotation, guessed, { P: 's1' })).code, 'coordinate_dependency');
});

test('直线、线段、射线及近乎平行的输入遵守各自的定义域', async () => {
  assert.deepEqual(coordinates(await probe('L', 'away')), [[0, -5, 0]]);
  assert.equal((await probe('L', 'par')).code, 'parallel');
  assert.equal((await probe('L', 'rev')).code, 'coincident');
  assert.equal((await probe('L', 'near')).status, 'OK');
  assert.deepEqual(coordinates(await probe('seg', 'next')), [[0, 4, 0]]);
  assert.equal((await probe('seg', 'gap')).code, 'no_intersection');
  assert.equal((await probe('seg', 'overlap')).code, 'coincident');
  assert.equal((await probe('seg', 'away')).code, 'outside_domain');
  assert.equal((await raw(fixture, ['s1 line A A'])).code, 'equal_points');
});

test('直线与圆的分支跟随定义方向，切点合并，裁剪后保留分支编号', async () => {
  assert.deepEqual(coordinates(await probe('L', 'c')), [[0, -5, 0], [1, 5, 0]]);
  assert.deepEqual(coordinates(await probe('c', 'rev')), [[0, 5, 0], [1, -5, 0]]);
  assert.deepEqual(coordinates(await probe('ray', 'c')), [[1, 5, 0]]);
  assert.deepEqual(coordinates(await probe('L', 'tangent')), [[0, 0, 0]]);
  assert.equal((await probe('L', 'off')).code, 'no_intersection');
  assert.equal((await probe('seg', 'c')).code, 'outside_domain');
  assert.equal((await raw(fixture, ['s1 intersect L tangent 1'])).code, 'invalid_branch');
});

test('圆圆求交、相切、重合、包含、外离及底层作圆', async () => {
  assert.deepEqual(coordinates(await probe('c', 'c2')), [[0, 3, 4], [1, 3, -4]]);
  assert.deepEqual(coordinates(await probe('c2', 'c')), [[0, 3, -4], [1, 3, 4]]);
  assert.deepEqual(coordinates(await probe('c', 'c3')), [[0, 5, 0]]);
  assert.equal((await probe('c', 'c4')).code, 'coincident');
  assert.equal((await probe('c', 'small')).code, 'no_intersection');
  assert.equal((await probe('c', 'disjoint')).code, 'no_intersection');
  assert.equal((await raw(fixture, ['s1 circle O A A'])).code, 'zero_radius');
  assert.deepEqual(coordinates(await probe('L', 's1', ['s1 circle O A B'])), [[0, -10, 0], [1, 10, 0]]);
});

function equality(objects, precision, tolerance) {
  return {
    ...structuredClone(demo), id: 'precision', objects, precision, tolerance, grid: null,
    answers: [{ id: 'X', type: 'Point' }], alternatives: [[{ op: 'samePoint', args: ['@X', 'T'] }]],
  };
}

test('自由点按线性参数、圆周参数和网格单元重放，可作为后续构造的输入', async () => {
  const ops = [
    { id: 's1', op: 'pointOnLine', args: ['PA'], t: '2.5' },
    { id: 's2', op: 'pointOnLine', args: ['BA'], t: '2' },
    { id: 's3', op: 'pointOnLine', args: ['AC'], t: '0.5' },
    { id: 's4', op: 'pointOnLine', args: ['gy:2'], t: '0.25' },
    { id: 's5', op: 'pointInCell', args: ['gc:6:4'], u: '0.25', v: '0.75' },
    { id: 's6', op: 'line', args: ['s1', 's5'] },
    { id: 's7', op: 'pointOnLine', args: ['s6'], t: '0.5' },
  ];
  const scene = await replay(compileScene(demo, ir(ops)), normal);
  assert.equal(scene.status, 'OK');
  assert.deepEqual(scene.objects.filter(p => p.id.startsWith('s') && p.type === 'Point').map(({ x, y }) => [x, y]),
    [['5.5', '1.5'], ['6.88', '4.44'], ['4.144', '1.992'], ['1.75', '2'], ['6.25', '4.75'], ['5.875', '3.125']]);
  const rings = await raw(fixture, ['s1 pointOnCircle c 0.5 1', 's2 pointOnCircle c 0.5 -1', 's3 pointOnCircle c -1 1']);
  assert.deepEqual(rings.objects.slice(-3).map(({ x, y }) => [x, y]), [['3', '4'], ['-3', '4'], ['0', '-5']]);

  const circleProblem = equality([circle('C', '0', '0', '2')], normal, '0');
  circleProblem.alternatives = [[{ op: 'onObject', args: ['@X', 'C'] }]];
  const onCircle = { id: 's1', op: 'pointOnCircle', args: ['C'], t: '-0.333333333333333333333333333333', side: 1 };
  assert.equal((await solve(circleProblem, [onCircle], { X: 's1' })).status, 'AC');
});

test('100、200、500、1000 位档位，900 位以上小数保持区分，容差边界可取等', async () => {
  const nearOne = '1.' + '0'.repeat(949) + '1';
  const distance = '0.' + '0'.repeat(949) + '1';
  assert.equal(Number(nearOne), 1);
  for (const digits of [100, 200, 500, 1000]) {
    const p = equality([point('T', '1'), point('P', nearOne)], { start: digits, max: digits }, '0');
    assert.deepEqual(await solve(p, [], { X: 'P' }), { precision: digits, status: 'WA' });
  }
  const p = equality([point('T', '1'), point('P', nearOne)], normal, distance);
  assert.equal((await solve(p, [], { X: 'P' })).status, 'AC');
  p.alternatives.push([{ op: 'samePoint', args: ['@X', 'P'] }]);
  p.tolerance = '0';
  assert.throws(() => validateProblem(p), /需要一组条件/);
  const legacy = compileScene(p, ir(), { answers: { X: 'P' } });
  assert.equal((await replay(legacy, normal)).status, 'AC');
});

test('标准答案坐标保持数百位精度，距离容差包含等号', async () => {
  const precise = '1.' + '0'.repeat(949) + '1';
  const p = equality([point('A', '1'), point('B', precise), point('C', '3', '4')], normal, '0');
  delete p.alternatives;
  p.answerPoints = { X: { x: precise, y: '0' } };
  assert.equal((await solve(p, [], { X: 'B' })).status, 'AC');
  assert.equal((await solve(p, [], { X: 'A' })).status, 'WA');
  p.answerPoints.X.x = '0';
  p.tolerance = '5';
  assert.equal((await solve(p, [], { X: 'C' })).status, 'AC');
  p.tolerance = '4.99999999999999999999999999999999';
  assert.equal((await solve(p, [], { X: 'C' })).status, 'WA');
});

test('第18题第二问的圆与 BC 精确相切，八步作图得到三个垂足', async () => {
  const problem = validateProblem(shortestPerimeterProblem);
  const { ops, answers } = problem.referenceConstruction;
  const tangent = await replay(compileScene(problem, ir(), { probe: ['BC', 'omega'] }), problem.precision);
  assert.equal(tangent.status, 'OK');
  assert.equal(tangent.candidates.length, 1);
  assert.deepEqual(coordinates(tangent), [[0, 23 / 6, 1]]);
  const alongGrid = await replay(compileScene(problem, ir(), { probe: ['BC', 'gy:1'] }), problem.precision);
  assert.deepEqual(alongGrid.candidates, tangent.candidates);
  assert.equal((await solve({ ...problem, tolerance: '0' }, ops, answers)).status, 'AC');
  assert.equal((await solve(problem, ops, { M: 's4', N: 's8', P: 's1' })).status, 'WA');

  const feet = { ...problem, tolerance: '0', alternatives: [[
    { op: 'onObject', args: ['@M', 'BC'] }, { op: 'perpendicular', args: ['A', '@M', 'B', 'C'] },
    { op: 'onObject', args: ['@N', 'AB'] }, { op: 'perpendicular', args: ['C', '@N', 'A', 'B'] },
    { op: 'onObject', args: ['@P', 'AC'] }, { op: 'perpendicular', args: ['B', '@P', 'A', 'C'] },
  ]] };
  delete feet.answerPoints;
  assert.equal((await solve(feet, ops, answers)).status, 'AC');
  const malformed = structuredClone(problem);
  malformed.objects.find(object => object.id === 'E').x = '7/0';
  assert.throws(() => validateProblem(malformed), /分母必须大于零/);
});

test('无理数消去时从初始图形重算，最高精度无法确定则返回 UNCERTAIN', async () => {
  const sqrt2 = '1.414213562373095048801688724209698078569671875376948073176679737990732478462107038850387534327641572735013846230912297024924836055850737212644121497';
  const p = equality([point('A', '0'), point('B', '3'), point('T', sqrt2), line('L', 'A', 'B'),
    circle('C', '0', '0', '2')], { start: 100, max: 100 }, '0');
  const op = { id: 's1', op: 'intersect', args: ['L', 'C'], branch: 1 };
  assert.equal((await solve(p, [op], { X: 's1' })).status, 'UNCERTAIN');
  p.precision.max = 1000;
  assert.deepEqual(await solve(p, [op], { X: 's1' }), { precision: 200, status: 'WA' });
  p.answers.push({ id: 'Y', type: 'Point' });
  p.alternatives = [[{ op: 'samePoint', args: ['@X', '@Y'] }]];
  assert.deepEqual(await solve(p, [op, { ...op, id: 's2' }], { X: 's1', Y: 's2' }),
    { precision: 1000, status: 'UNCERTAIN' });
});
