import { chordFrames } from './chord-cases.mjs';

const P = (id, x, y) => ({ id, type: 'Point', x, y });
const S = (id, a, b) => ({ id, type: 'Segment', a, b });
const answer = id => ({ id, type: 'Point' });
const defaultTools = { line: true, intersect: true, pairs: ['linear-linear', 'linear-circle', 'circle-circle'] };
const precision = { start: 100, max: 1000 };
const tolerance = '0.000000000000000000000000000001';

function construction(draw) {
  const ops = [];
  function add(op, a, b, branch) {
    const id = 's' + (ops.length + 1);
    const step = { id, op, args: [a, b] };
    if (op === 'intersect') step.branch = branch;
    ops.push(step);
    return id;
  }
  const line = (a, b) => add('line', a, b);
  const meet = (a, b, branch = 0) => add('intersect', a, b, branch);
  const answers = draw(line, meet);
  return { version: 1, ops, cursor: ops.length, hidden: [], answers, view: null };
}

const inGrid = (xMax, yMax) => ({ xMin: 0, xMax, yMin: 0, yMax, points: true, intersections: true });
const viewOf = (xMax, yMax) => ({ xMin: -.45, xMax: xMax + .45, yMin: -.45, yMax: yMax + .45 });

const equilateralReference = construction((line, meet) => {
  // Translate a point of AC by B−A using two central reflections, then draw the parallel through B.
  const u = meet('AC', 'gy:4');
  const reflected = meet(line(u, 'gp:3:3'), 'gy:2');
  const center = meet(line('gp:5:3', 'gp:6:5'), 'gy:4');
  const w = meet(line(reflected, center), 'gy:6');
  const throughB = line('B', w);
  // Pappus constructs the chord through D parallel to AB.
  const a1 = meet(line('D', 'gp:7:7'), 'gy:5');
  const b1 = meet(line('D', 'gp:3:5'), 'gy:7');
  const x1 = meet(line(a1, 'gp:8:7'), line(b1, 'gp:2:5'));
  const d1 = meet(line('D', x1), 'omega', 0);
  // Use AC and throughB to construct the chord through D1 parallel to AC.
  const v = meet('AC', 'gy:6');
  const a2 = meet(line(d1, v), 'gy:4');
  const b2 = meet(line(d1, 'B'), 'gy:6');
  const x2 = meet(line(a2, w), line(b2, u));
  const d2 = meet(line(d1, x2), 'omega', 1);
  return { Q: meet(line('C', d2), throughB) };
});

export const equilateralChordProblem = {
  version: 1, id: 'equilateral-cpq', title: '第18题（2）· 作等边三角形 CPQ',
  statement: [
    '如图，在每个小正方形边长为 $1$ 的网格中，等边三角形 $ABC$ 内接于圆，且点 $A$、$B$ 均在格点上。',
    '点 $D$ 在圆上，线段 $AB$ 与 $CD$ 相交于点 $P$。请用无刻度直尺在图中的网格内作出点 $Q$，使 $\\triangle CPQ$ 为等边三角形。',
    '作图后选中 $Q$ 并提交。',
  ].join('\n\n'),
  definition: [
    '以网格左下角为 (0,0)。A=(2,2)，B=(7,4)。C 由向量 AB 绕 A 逆时针转 60° 得到，在 AB 的左侧。外接圆圆心为 ABC 的重心，半径平方为 29/3。',
    '按原图固定 D 的位置。取 AP/AB=3/10+(√2−1)/1000，再取从 C 经 P 的射线与圆的另一交点为 D。两组复核图也分别由 AB 上不同的 P 和对应的 D 得到。含根式的坐标保留 155 位小数。',
    '判题直接比较 CP、CQ、PQ 的长度，并检查 Q 在网格内。参考图通过圆上的两次镜像确定方向，无需预知 AP:PB。',
  ].join('\n'),
  objects: [
    P('A', '2', '2'), P('B', '7', '4'),
    P('C', '2.76794919243112270647255365849412763305719474618961937194419302054806698309119996291885381324275142432437385858459329697003005490500104752118834448790562635',
      '7.33012701892219323381861585376468091735701313452595157013951744862983254227200009270286546689312143918906535353851675757492486273749738119702913878023593412'),
    ...chordFrames[0].map(({ id, x, y }) => P(id, x, y)),
    S('AB', 'A', 'B'), S('BC', 'B', 'C'), S('AC', 'A', 'C'), S('CD', 'C', 'D'),
    { id: 'omega', label: '外接圆', type: 'Circle', radiusSquared: '29/3',
      x: '3.92264973081037423549085121949804254435239824872987312398139767351602232769706665430628460441425047477479128619486443232334335163500034917372944816263520878',
      y: '4.44337567297406441127287195125489363911900437817531719004650581620994418075733336423428848896437381306302178451283891919164162091249912706567637959341197804' },
  ],
  grid: inGrid(8, 8), view: viewOf(8, 8), tools: defaultTools, maxSteps: 55, precision, tolerance,
  answers: [answer('Q')],
  alternatives: [[
    { op: 'equalLength', args: ['C', 'P', 'C', '@Q'] },
    { op: 'equalLength', args: ['C', 'P', 'P', '@Q'] },
    { op: 'insideGrid', args: ['@Q'] },
  ]],
  verification: { varyFreePoints: true, variants: chordFrames.slice(1) },
  referenceAnswer: [
    '构造从网格左下角数格。以下格点只用来定出平行线和两次中心对称。',
    '1. 取 U=AC∩第 4 条横格线。沿 U 与格点 (3,3) 确定的直线，在第 2 条横格线上取 E。取格点 (5,3) 与 (6,5) 连线和第 4 条横格线的交点 T。沿 ET 在第 6 条横格线上取 W。两次中心对称使 UW 与 AB 等长同向，BW 因而平行 AC。',
    '2. 将 D 与格点 (7,7) 相连交第 5 条横格线于 X，将 D 与 (3,5) 相连交第 7 条横格线于 Y。连 X 与 (8,7)、Y 与 (2,5)，交于 Z。由帕普斯定理，DZ 平行 AB。取 DZ 与圆的另一交点 D₁。',
    '3. 取 V=AC∩第 6 条横格线。将 D₁ 与 V 相连交第 4 条横格线于 X′，将 D₁ 与 B 相连交第 6 条横格线于 Y′。连 X′W、Y′U，交于 Z′。同理 D₁Z′ 平行 AC。取 D₁Z′ 与圆的另一交点 D₂。',
    '4. 取 CD₂ 与 BW 的交点为 Q。D 到 D₁、D₁ 到 D₂ 分别关于 AB、AC 的垂直平分线镜像，两次镜像把圆上的 D 绕圆心旋转 120°。由圆周角定理，CD₂ 是将 CP 绕 C 转 60° 得到的方向。AB 绕 C 转 60° 后经过 B 且平行 AC，所以得到的 Q 同时在 BW 上。',
  ].join('\n'),
  referenceConstruction: equilateralReference,
};

const semicircleReference = construction((line, meet) => {
  const m = meet('BC', line('gp:1:2', 'gp:4:3'));
  const r = meet(line('gp:0:0', 'B'), 'gy:2');
  const n = meet(line('A', m), line(r, 'gp:6:0'));
  return { M: m, N: n };
});

export const semicircleAngleProblem = {
  version: 1, id: 'semicircle-equal-angles', title: '第18题（Ⅱ）· 半圆中的等角作图',
  statement: [
    '如图，在每个小正方形边长为 $1$ 的网格中，点 $A$、$B$ 均在格点上，点 $C$ 在网格线上，以 $AC$ 为直径的半圆经过点 $B$。',
    '点 $M$ 在线段 $BC$ 上，点 $N$ 在线段 $AM$ 上，满足 $\\angle BNM=\\angle CNM=\\angle ACB$。请用无刻度直尺作出点 $M$、$N$。',
    '作图后按 $M$、$N$ 的顺序选取答案点并提交。',
  ].join('\n\n'),
  definition: [
    '以网格左下角为 (0,0)，A=(1,1)，B=(3,4)。C 在竖格线 x=7 上。由直径所对的圆周角为直角，BC 垂直 AB，所以 C=(7,4/3)。半圆为有向直径 A→C 的左半边。',
    '判题直接检查 M 在线段 BC 上、N 在线段 AM 上，以及三个角相等。',
  ].join('\n'),
  objects: [P('A', '1', '1'), P('B', '3', '4'), P('C', '7', '4/3'),
    S('AB', 'A', 'B'), S('BC', 'B', 'C'), S('AC', 'A', 'C'),
    { id: 'omega', label: '半圆 AC', type: 'Circle', diameter: ['A', 'C'] }],
  grid: inGrid(8, 5), view: viewOf(8, 5), tools: defaultTools, maxSteps: 30, precision, tolerance,
  answers: [answer('M'), answer('N')],
  alternatives: [[
    { op: 'onObject', args: ['@M', 'BC'] },
    { op: 'onRay', args: ['@N', 'A', '@M'] },
    { op: 'onRay', args: ['@N', '@M', 'A'] },
    { op: 'equalAngle', args: ['B', '@N', '@M', 'A', 'C', 'B'] },
    { op: 'equalAngle', args: ['C', '@N', '@M', 'A', 'C', 'B'] },
  ]],
  verification: { varyFreePoints: true, variants: [] },
  referenceAnswer: [
    '以网格左下角为 (0,0) 数格。由直角和图中格数，AB:BC=3:4，所以 tan∠ACB=3/4。',
    '1. 过格点 (1,2)、(4,3) 作直线，与 BC 交于 M。这条辅助线取到了靠 B 的三等分点。',
    '2. 过网格左下角 (0,0) 和 B 作直线，与第 2 条横格线交于 R。作 AM 及经过 R、格点 (6,0) 的直线，两线交于 N。',
    '验算时用 AB、BC 所在的两条垂线作坐标轴，以 AB 的长度为单位。令 B=(0,0)、A=(1,0)、C=(0,4/3)。设 M=(0,m)、N=(1−s,sm)。将 NM 方向各转动 ∠ACB 后分别经过 B、C，可得 m=4/9、s=33/97。换回网格编号，M=(13/3,28/9)、N=(207/97,500/291)，恰为上述作图的交点。',
  ].join('\n'),
  referenceConstruction: semicircleReference,
};
