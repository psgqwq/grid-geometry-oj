const point = (id, x, y) => ({ id, type: 'Point', x, y });

function frame(xNumerator, xDenominator, dx, dy) {
  // P moves along EF, which has equation x+3y=7. D can move independently.
  const yNumerator = 7 * xDenominator - xNumerator;
  return [
    point('P', `${xNumerator}/${xDenominator}`, `${yNumerator}/${3 * xDenominator}`),
    point('D', dx, dy),
  ];
}

const main = frame(1117, 3187, '12241/3191', '17591/3197');
const variants = [
  frame(827, 3761, '14711/3851', '20269/3821'),
  frame(1723, 3767, '14539/4051', '22877/4027'),
].map(points => points.map(({ id, x, y }) => ({ id, x, y })));

const ops = [
  { id: 's1', op: 'line', args: ['E', 'gp:2:5'] },
  { id: 's2', op: 'intersect', args: ['s1', 'PD'], branch: 0 },
  { id: 's3', op: 'line', args: ['B', 's2'] },
  { id: 's4', op: 'intersect', args: ['s3', 'omega'], branch: 1 },
  { id: 's5', op: 'line', args: ['A', 'C'] },
  { id: 's6', op: 'line', args: ['B', 'gp:3:1'] },
  { id: 's7', op: 'intersect', args: ['s5', 's6'], branch: 0 },
  { id: 's8', op: 'line', args: ['s7', 's4'] },
  { id: 's9', op: 'intersect', args: ['s8', 'omega'], branch: 0 },
  { id: 's10', op: 'line', args: ['B', 's9'] },
  { id: 's11', op: 'intersect', args: ['s10', 'PF'], branch: 0 },
];

export const gridRotationPointsProblem = {
  version: 1,
  id: 'grid-right-isosceles-mbn',
  title: '2022',
  statement: [
    '（2022 年天津市中考第 18 题第Ⅱ问）如图，在每个小正方形的边长为 $1$ 的网格中，圆上的点 $A,B,C$ 和 $\\angle DPF$ 的一边上的点 $E,F$ 均在格点上。',
    '点 $M,N$ 分别在射线 $PD,PF$ 上，满足 $\\angle MBN=90^\\circ$ 且 $BM=BN$。请用无刻度的直尺，在图中的网格内画出 $M,N$。',
    '作图完成后，依次选择 $M$ 和 $N$ 提交。',
  ].join('\n\n'),
  definition: [
    '从网格左下角数格，A=(3,4)、B=(5,4)、C=(5,1)、E=(1,2)、F=(4,1)。过 A、B、C 的圆的圆心为 (4,5/2)，半径平方为 13/4。',
    'EF 所在直线的方程为 x+3y=7。在 E 的左侧选取横坐标为 1117/3187 的点 P。射线 PD 的方向由 D=(12241/3191,17591/3197) 给出。复核图形沿 EF 改变 P 的位置，并独立改变 D，使射线 PD 的斜率也随之变化。',
    '评测检查答案点在对应的射线及给定网格内，并检查 BM、BN 等长且垂直。',
  ].join('\n'),
  objects: [
    point('A', '3', '4'), point('B', '5', '4'), point('C', '5', '1'),
    point('E', '1', '2'), point('F', '4', '1'), ...main,
    { id: 'omega', label: '圆 ABC', type: 'Circle', x: '4', y: '5/2', radiusSquared: '13/4' },
    { id: 'PD', type: 'Ray', a: 'P', b: 'D' },
    { id: 'PF', type: 'Ray', a: 'P', b: 'F' },
  ],
  grid: { xMin: 0, xMax: 7, yMin: 0, yMax: 6, points: true, intersections: true },
  view: { xMin: -.45, xMax: 7.45, yMin: -.45, yMax: 6.45 },
  tools: { line: true, intersect: true, pairs: ['linear-linear', 'linear-circle', 'circle-circle'] },
  maxSteps: 30,
  precision: { start: 100, max: 1000 },
  tolerance: '0.000000000000000000000000000001',
  answers: [{ id: 'M', type: 'Point' }, { id: 'N', type: 'Point' }],
  alternatives: [[
    { op: 'onObject', args: ['@M', 'PD'] },
    { op: 'onObject', args: ['@N', 'PF'] },
    { op: 'insideGrid', args: ['@M'] },
    { op: 'insideGrid', args: ['@N'] },
    { op: 'perpendicular', args: ['B', '@M', 'B', '@N'] },
    { op: 'equalLength', args: ['B', '@M', 'B', '@N'] },
  ]],
  verification: { varyFreePoints: true, variants },
  referenceAnswer: [
    '1. 从网格左下角数格，取格点 G=(2,5)、H=(7,0)。以 B 为中心顺时针旋转 90°，F 与 H 分别对应 G 与 E。H 在直线 PF 上，所以旋转后的直线是 EG。作 EG，与射线 PD 交于 M。',
    '2. 作直线 BM，取它与已知圆除 B 外的交点 S。',
    '3. 取格点 K=(3,1)。作 AC 与 BK，两条直径交于圆心 O。作 OS，取它与已知圆除 S 外的交点 T。',
    '4. 作 BT，与射线 PF 交于 N。ST 是直径，所以 BM 与 BN 垂直。将 M 绕 B 逆时针转 90° 得到的点在直线 PF 上，又在 BT 上，正是 N，因而 BM=BN。',
  ].join('\n'),
  referenceConstruction: {
    version: 1, ops, cursor: ops.length, hidden: [], answers: { M: 's2', N: 's11' }, view: null,
  },
};
