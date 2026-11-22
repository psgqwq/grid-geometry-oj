const point = (id, x, y) => ({ id, type: 'Point', x, y });
const segment = (id, a, b) => ({ id, type: 'Segment', a, b });
const answer = id => ({ id, type: 'Point' });
const grid = (xMax, yMax) => ({ xMin: 0, xMax, yMin: 0, yMax, points: true, intersections: true });
const view = (xMax, yMax) => ({ xMin: -.45, xMax: xMax + .45, yMin: -.45, yMax: yMax + .45 });
const tools = { line: true, intersect: true, pairs: ['linear-linear', 'linear-circle', 'circle-circle'] };
const precision = { start: 100, max: 1000 };
const tolerance = '0.000000000000000000000000000001';

function construction(draw) {
  const ops = [];
  function add(op, args, options) {
    const id = 's' + (ops.length + 1);
    ops.push({ id, op, args, ...options });
    return id;
  }
  const line = (a, b) => add('line', [a, b]);
  const meet = (a, b, branch = 0) => add('intersect', [a, b], { branch });
  const answers = draw(line, meet);
  return { version: 1, ops, cursor: ops.length, hidden: [], answers, view: null };
}

function lengthFrame(numerator) {
  // B lies on y = 2; O must remain the midpoint of AB in each frame.
  return [
    { id: 'B', x: numerator + '/1009', y: '2' },
    { id: 'O', x: ((numerator + 1009) / 2) + '/1009', y: '3/2' },
  ];
}

const lengthReference = construction((line, meet) => {
  const t = meet(line('A', 'C'), 'gy:4');
  const m = meet(line('B', t), 'gy:3');
  const k = meet(line('O', m), 'omega', 1);
  const bk = line('B', k);
  const x = meet(bk, 'gy:3');
  const y = meet(bk, 'gy:5');
  const h = meet(line('C', y), 'gy:4');
  const v = meet(line(x, h), 'gy:5');
  return { P: meet(line('C', v), 'AB') };
});

export const semicircleLengthCopyProblem = {
  version: 1, id: 'semicircle-transfer-ac', title: '2021',
  statement: [
    '如图，在每个小正方形边长为 $1$ 的网格中，$\\triangle ABC$ 的顶点 $A$、$C$ 均落在格点上，点 $B$ 在网格线上。',
    '以 $AB$ 为直径的半圆的圆心为 $O$。在线段 $AB$ 上作出一点 $P$，使 $AP=AC$。请用无刻度的直尺完成作图。',
    '作图后选中 $P$ 并提交。',
  ].join('\n\n'),
  definition: [
    '以网格左下角为 (0,0)。由原图取 A=(1,1)、C=(2,3)。原题只给出 B 在网格线上，这里将 B 放在图中第二条横格线上，取 B=(5987/1009,2)，接近图示位置。O 为 AB 的中点，半圆取有向直径 A→B 的左半边。',
    '两组复核图改动 B 的横向位置并同步更新 O。各图均满足原题给出的条件，参考作图在每组图形中使用同一组直尺步骤。',
  ].join('\n'),
  objects: [
    point('A', '1', '1'), point('C', '2', '3'),
    ...lengthFrame(5987).map(({ id, x, y }) => point(id, x, y)),
    segment('AB', 'A', 'B'), segment('AC', 'A', 'C'), segment('BC', 'B', 'C'),
    { id: 'omega', label: '半圆 AB', type: 'Circle', diameter: ['A', 'B'] },
  ],
  grid: grid(7, 6), view: view(7, 6), tools, maxSteps: 45, precision, tolerance,
  answers: [answer('P')],
  alternatives: [[
    { op: 'onObject', args: ['@P', 'AB'] },
    { op: 'equalLength', args: ['A', '@P', 'A', 'C'] },
  ]],
  verification: { varyFreePoints: true, variants: [lengthFrame(5849), lengthFrame(6143)] },
  referenceAnswer: [
    '横格线按从网格下边往上数的高度标记，下边界高度为 0。',
    '1. 延长 AC，交高度 4 的横格线于 T。连接 BT，交高度 3 的横格线于 M。图中的 B、M、T 所在横线间距相等，所以 M 是 BT 的中点。O 是 AB 的中点，故 OM∥AC。延长 OM 交半圆弧于 K，K 取在射线 OM 上。',
    '2. 作直线 BK，分别交高度 3、5 的横格线于 X、Y。连接 CY，交高度 4 的横格线于 H。延长 XH 至高度 5 的横格线，交于 V。H 同时是 CY 和 XV 的中点，因此 CV∥XY∥BK。',
    '3. 取直线 CV 与线段 AB 的交点为 P。由 AP∥OB、AC∥OK、PC∥BK，三角形 APC 与 OBK 相似。OB=OK，所以 AP=AC。',
  ].join('\n'),
  referenceConstruction: lengthReference,
};

const shortestPathReference = construction((line, meet) => {
  const bPrime = meet(line('B', 'D'), line('gp:2:4', 'gp:5:2'));
  const e = meet(line('C', bPrime), 'omega', 1);
  const p = meet(line('B', e), 'AC');
  return { P: p, Q: meet(line(bPrime, p), 'BC') };
});

export const semicircleShortestPathProblem = {
  version: 1, id: 'semicircle-shortest-bpq', title: '2020',
  statement: [
    '如图，在每个小正方形边长为 $1$ 的网格中，$\\triangle ABC$ 的顶点 $A$、$C$ 均落在格点上，点 $B$ 在网格线上，且 $AB=\\frac53$。',
    '以 $BC$ 为直径的半圆与边 $AC$ 相交于点 $D$。点 $P$、$Q$ 分别是边 $AC$、$BC$ 上的动点。请用无刻度的直尺作出 $P$、$Q$，使 $BP+PQ$ 取得最小值。',
    '作图后分别选中 $P$、$Q$ 并提交。',
  ].join('\n\n'),
  definition: [
    '以网格左下角为 (0,0)，由原图取 A=(1,3)、C=(4,1)。B 在经过 A 的竖格线上、位于 A 下方，AB=5/3，故 B=(1,4/3)。',
    '以 B→C 为有向直径取其左半边为半圆。D 是半圆弧与 AC 除 C 外的交点，也是 B 到 AC 的垂足，坐标为 (23/13,97/39)。这些点均由题设和原图确定。',
  ].join('\n'),
  objects: [
    point('A', '1', '3'), point('B', '1', '4/3'), point('C', '4', '1'), point('D', '23/13', '97/39'),
    segment('AB', 'A', 'B'), segment('AC', 'A', 'C'), segment('BC', 'B', 'C'),
    { id: 'omega', label: '半圆 BC', type: 'Circle', diameter: ['B', 'C'] },
  ],
  grid: grid(6, 5), view: view(6, 5), tools, maxSteps: 36, precision, tolerance,
  answers: [answer('P'), answer('Q')],
  alternatives: [[
    { op: 'onObject', args: ['@P', 'AC'] },
    { op: 'onObject', args: ['@Q', 'BC'] },
    { op: 'perpendicular', args: ['@P', '@Q', 'B', 'C'] },
    { op: 'equalAngle', args: ['B', '@P', 'A', '@Q', '@P', 'C'] },
  ]],
  verification: { varyFreePoints: true, variants: [] },
  referenceAnswer: [
    '1. 延长 BD 与过格点 (2,4)、(5,2) 的直线相交，交点记为 B′。由直径所对的圆周角为直角，BD 垂直 AC。按图中格数和 AB=5/3，可以验证该格点直线平行 AC，且它与 AC 的间距等于 B 到 AC 的距离，所以 B′ 是 B 关于 AC 的对称点。',
    '2. 作直线 CB′，取它与半圆弧除 C 外的交点 E。作 BE，与 AC 交于 P。作 B′P，交 BC 于 Q。',
    '直径 BC 所对的圆周角保证 BE⊥CB′。关于 AC 反射后得到 B′P⊥BC，所以 Q 是 B′ 到 BC 的垂足。对边 AC 上任一点 P 都有 BP=B′P，因此 BP+PQ≥B′Q；取作图所得的 P、Q 时，两段连成同一条垂线，达到最小值。',
  ].join('\n'),
  referenceConstruction: shortestPathReference,
};
