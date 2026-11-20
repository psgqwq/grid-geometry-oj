export const constraints = {
  samePoint: ['Point', 'Point'],
  distinct: ['Point', 'Point'],
  collinear: ['Point', 'Point', 'Point'],
  perpendicular: ['Point', 'Point', 'Point', 'Point'],
  equalLength: ['Point', 'Point', 'Point', 'Point'],
  lengthRatio: ['Point', 'Point', 'Point', 'Point'],
  onRay: ['Point', 'Point', 'Point'],
  onExtension: ['Point', 'Point', 'Point'],
  onObject: ['Point', ['Line', 'Ray', 'Segment', 'Circle']],
  sameLine: ['Line', 'Line'],
  sameCircle: ['Circle', 'Circle'],
  equalAngle: ['Point', 'Point', 'Point', 'Point', 'Point', 'Point'],
  insideGrid: ['Point'],
};

export const demo = {
  version: 1,
  id: 'grid-straightedge',
  title: '作出点 M、N',
  statement: [
    '在边长为 $1$ 的正方形网格中，点 $P$、$A$ 都在格点上。直线 $PA$ 与 $\\triangle ABC$ 的外接圆相切于 $A$，且 $AB=BC$。',
    '',
    '用无刻度直尺作出点 $M$ 和 $N$，使它们满足以下条件：',
    '',
    '- $M$ 在射线 $BC$ 上，$N$ 在线段 $BA$ 越过 $A$ 的延长线上。',
    '- $CM=2AN$，且 $MN\\perp BA$。',
    '',
    '作图后按 $M$、$N$ 的顺序选取答案点，再提交评测。',
  ].join('\n'),
  definition: [
    '以网格左下角为原点，格长为 1。取 P=(3,4)、A=(4,3)，外接圆圆心 (14/5,9/5)，半径平方 72/25。',
    'B 是直线 y−3=(x−4)/2 与圆除 A 外的交点。C 是 A 关于圆心与 B 的连线的对称点。',
    '这给出 B=(28/25,39/25)、C=(536/125,123/125)；所有已知量都能用有限小数精确表示。',
  ].join('\n'),
  referenceAnswer: [
    '以网格左下角为 (0,0)，向右为 x 正方向，向上为 y 正方向。',
    '',
    '由切割线定理，M 是切线 PA 与射线 BC 延长到 C 外的交点。一个简证是令 L=AB=BC、t=BM/L、θ=∠ABC，则切割线定理给出 t(2cosθ−1)=1。把 M 投影到 BA 得 BN=tLcosθ，所以 CM=2AN。',
    '',
    '1. 取直线 PA 与射线 BC 的交点为 M。',
    '2. 取格点 S=(5,1)，作直线 MS。',
    '3. 过格点 (2,3)、(4,1) 作斜格线，并与 MS 求交得 H。按格数可见，H 是 M 关于 S 的对称点。',
    '4. 作直线 AH，再与经过格点 (5,4)、(6,3) 的斜格线求交得 K。K 是 H 关于 A 的对称点。',
    '5. 作直线 MK，与射线 BA 的交点就是 N。两次中心对称使 MK 平行于 SA。由图中格数，SA 与 BA 垂直。',
    '',
    '在答案槽依次选第一个交点 M 和最后一个交点 N，再提交。',
  ].join('\n'),
  objects: [
    { id: 'P', type: 'Point', x: '3', y: '4' },
    { id: 'A', type: 'Point', x: '4', y: '3' },
    { id: 'B', type: 'Point', x: '1.12', y: '1.56' },
    { id: 'C', type: 'Point', x: '4.288', y: '0.984' },
    { id: 'PA', type: 'Line', a: 'P', b: 'A' },
    { id: 'BA', type: 'Ray', a: 'B', b: 'A' },
    { id: 'BC', type: 'Ray', a: 'B', b: 'C' },
    { id: 'AC', type: 'Segment', a: 'A', b: 'C' },
    { id: 'omega', label: '外接圆', type: 'Circle', x: '2.8', y: '1.8', radiusSquared: '2.88' },
  ],
  grid: { xMin: 0, xMax: 7, yMin: 0, yMax: 5, points: true, intersections: true },
  view: { xMin: -0.48, xMax: 7.48, yMin: -0.48, yMax: 5.48 },
  tools: { line: true, intersect: true, pairs: ['linear-linear', 'linear-circle', 'circle-circle'] },
  maxSteps: 24,
  precision: { start: 100, max: 1000 },
  tolerance: '0.000000000000000000000000000001',
  answers: [{ id: 'M', type: 'Point' }, { id: 'N', type: 'Point' }],
  alternatives: [[
    { op: 'onRay', args: ['@M', 'B', 'C'] },
    { op: 'onExtension', args: ['@N', 'B', 'A'] },
    { op: 'lengthRatio', args: ['C', '@M', 'A', '@N'], factor: '2' },
    { op: 'perpendicular', args: ['@M', '@N', 'B', 'A'] },
  ]],
};

export const demoConstruction = [
  { id: 's1', op: 'intersect', args: ['PA', 'BC'], branch: 0 },
  { id: 's2', op: 'line', args: ['gp:2:4', 'gp:7:3'] },
  { id: 's3', op: 'intersect', args: ['s2', 'gx:5'], branch: 0 },
  { id: 's4', op: 'line', args: ['s1', 's3'] },
  { id: 's5', op: 'intersect', args: ['s4', 'BA'], branch: 0 },
];

const demoGeometrySteps = [
  { id: 's1', op: 'intersect', args: ['PA', 'BC'], branch: 0 },
  { id: 's2', op: 'line', args: ['s1', 'gp:5:1'] },
  { id: 's3', op: 'line', args: ['gp:2:3', 'gp:4:1'] },
  { id: 's4', op: 'intersect', args: ['s2', 's3'], branch: 0 },
  { id: 's5', op: 'line', args: ['A', 's4'] },
  { id: 's6', op: 'line', args: ['gp:5:4', 'gp:6:3'] },
  { id: 's7', op: 'intersect', args: ['s5', 's6'], branch: 0 },
  { id: 's8', op: 'line', args: ['s1', 's7'] },
  { id: 's9', op: 'intersect', args: ['s8', 'BA'], branch: 0 },
];

export const demoReferenceConstruction = {
  version: 1, ops: demoGeometrySteps, cursor: demoGeometrySteps.length,
  hidden: [], answers: { M: 's1', N: 's9' }, view: null,
};

// These two radii keep the grid directions and the original circle/tangent conditions.
export const demoVerification = {
  varyFreePoints: true,
  variants: [
    [
      { id: 'B', x: '1.36', y: '1.68' },
      { id: 'C', x: '4.264', y: '1.152' },
      { id: 'omega', x: '2.9', y: '1.9', radiusSquared: '2.42' },
    ],
    [
      { id: 'B', x: '0.952', y: '1.476' },
      { id: 'C', x: '4.3048', y: '0.8664' },
      { id: 'omega', x: '2.73', y: '1.73', radiusSquared: '3.2258' },
    ],
  ],
};

export const demoLargerRadius = [
  { id: 'B', x: '5488/4915', y: '7659/4915' },
  { id: 'C', x: '105386/24575', y: '24123/24575' },
  { id: 'omega', x: '2751/983', y: '1768/983', radiusSquared: '2789522/966289' },
];

export const demoLargerRadiusDefinition = [
  '以网格左下角为 (0,0)，P=(3,4)，A=(4,3)。取 s=1181/983，外接圆圆心为 A−(s,s)，半径平方为 2s²，因此 PA 在 A 处与圆相切。',
  'B 为斜率 1/2 的直线 AB 与圆除 A 外的交点。C 为 A 关于圆心与 B 的连线的对称点，所以 AB=BC。',
  '更新前的图形也作为一组复核数据。新旧图形使用同样的格点方向和几何条件。',
].join('\n');

export const demoLargerRadiusVerification = {
  varyFreePoints: true,
  variants: [
    demo.objects.filter(item => ['B', 'C', 'omega'].includes(item.id)).map(({ type, label, ...values }) => values),
    ...demoVerification.variants,
  ],
};

const shortestPerimeterSteps = [
  { id: 's1', op: 'intersect', args: ['BC', 'gy:1'], branch: 0 },
  { id: 's2', op: 'intersect', args: ['omega', 'gy:3'], branch: 1 },
  { id: 's3', op: 'line', args: ['s1', 's2'] },
  { id: 's4', op: 'intersect', args: ['s3', 'AC'], branch: 0 },
  { id: 's5', op: 'line', args: ['gp:2:3', 'G'] },
  { id: 's6', op: 'intersect', args: ['s5', 'AC'], branch: 0 },
  { id: 's7', op: 'line', args: ['gp:0:3', 's6'] },
  { id: 's8', op: 'intersect', args: ['s7', 'AB'], branch: 0 },
];

export const shortestPerimeterProblem = {
  version: 1,
  id: 'shortest-perimeter-mnp',
  title: '第18题（2）· 作出周长最短的三角形',
  statement: [
    '如图，在每个小正方形边长为 $1$ 的网格中，点 $A$、$F$、$G$ 均在格点上，点 $E$ 在一条水平网格线上。',
    '圆经过点 $A$、$E$、$F$。图中的切线 $BC$ 经过圆与水平网格线的交点，分别与 $AE$、$AF$ 的延长线交于 $B$、$C$。',
    '',
    '在 $\\triangle ABC$ 中，点 $M$ 在边 $BC$ 上，点 $N$ 在边 $AB$ 上，点 $P$ 在边 $AC$ 上。请用无刻度直尺作出 $M$、$N$、$P$，使 $\\triangle MNP$ 的周长最短。',
    '',
    '完成后按 $M$、$N$、$P$ 的顺序选取答案点并提交。',
  ].join('\n'),
  definition: [
    '按从网格左下角数格的编号记横纵位置。网格共 7 列、6 行，A=(5,5)，F=(5,1)，G=(6,4)。',
    '按原图，AB 经过格点 (1,2)，E 在第 3 条横格线上，所以 E=(7/3,3)。',
    '按网格编号，圆心为 (53/12,3)，半径平方为 625/144。圆在过 F 的横格线上除 F 外的交点是 (23/6,1)，其切线方程为 7x+24y=305/6。它与 AE、AF 的延长线分别交于 B=(5/6,15/8)、C=(5,95/144)。',
    '后台坐标将网格左下角记为 (-265/72,-21/32)，所有点一起平移。圆心在这个坐标系中为 (53/72,75/32)。',
  ].join('\n'),
  objects: [
    { id: 'A', type: 'Point', x: '95/72', y: '139/32' },
    { id: 'B', type: 'Point', x: '-205/72', y: '39/32' },
    { id: 'C', type: 'Point', x: '95/72', y: '1/288' },
    { id: 'E', type: 'Point', x: '-97/72', y: '75/32' },
    { id: 'F', type: 'Point', x: '95/72', y: '11/32' },
    { id: 'G', type: 'Point', x: '167/72', y: '107/32' },
    { id: 'AB', type: 'Segment', a: 'A', b: 'B' },
    { id: 'BC', type: 'Segment', a: 'B', b: 'C' },
    { id: 'AC', type: 'Segment', a: 'A', b: 'C' },
    { id: 'AG', type: 'Segment', a: 'A', b: 'G' },
    { id: 'omega', label: '圆 AEF', type: 'Circle', x: '53/72', y: '75/32', radiusSquared: '625/144' },
  ],
  grid: { xMin: 0, xMax: 7, yMin: 0, yMax: 6, points: true, intersections: true, origin: { x: '-265/72', y: '-21/32' } },
  view: { xMin: -0.46, xMax: 7.46, yMin: -0.46, yMax: 6.46 },
  tools: { line: true, intersect: true, pairs: ['linear-linear', 'linear-circle', 'circle-circle'] },
  maxSteps: 30,
  precision: { start: 100, max: 1000 },
  tolerance: '0.000000000000000000000000000001',
  answers: [{ id: 'M', type: 'Point' }, { id: 'N', type: 'Point' }, { id: 'P', type: 'Point' }],
  alternatives: [[
    { op: 'onObject', args: ['@M', 'BC'] },
    { op: 'perpendicular', args: ['A', '@M', 'B', 'C'] },
    { op: 'onObject', args: ['@N', 'AB'] },
    { op: 'perpendicular', args: ['C', '@N', 'A', 'B'] },
    { op: 'onObject', args: ['@P', 'AC'] },
    { op: 'perpendicular', args: ['B', '@P', 'A', 'C'] },
  ]],
  verification: { varyFreePoints: true, variants: [] },
  referenceAnswer: [
    'ABC 是锐角三角形。由垂足三角形的最小周长性质，M、N、P 分别为 A、C、B 在对边上的垂足。',
    '以下用从网格左下角数格的编号定位。',
    '',
    '1. 取 BC 与过 F 的横格线的交点为 M。它也就是 BC 与圆 AEF 的切点。',
    '2. 取圆 AEF 与过 E 的横格线的右侧交点为 Q。',
    '3. 过 M、Q 作直线。',
    '4. 取直线 MQ 与 AC 的交点为 P。',
    '5. 过 G 和格点 (2,3) 作直线。这个格点在过 E 的横格线上。',
    '6. 取这条直线与 AC 的交点为 H。',
    '7. 过 H 和格点 (0,3) 作直线。这个格点在同一条横格线的左端。',
    '8. 取上一步直线与 AB 的交点为 N。',
    '',
    '按网格编号表示，M=(23/6,1)、N=(35/12,55/16)、P=(5,15/8)。判题用对边上的垂足关系。',
  ].join('\n'),
  referenceConstruction: {
    version: 1, ops: shortestPerimeterSteps, cursor: shortestPerimeterSteps.length,
    hidden: [], answers: { M: 's1', N: 's8', P: 's4' }, view: null,
  },
};
