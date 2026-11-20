export const geometryErrors = {
  equal_points: '这两个点重合，无法作直线。',
  parallel: '这两个对象所在的直线平行，没有交点。',
  coincident: '两个对象有重合部分，无法确定唯一交点。',
  no_intersection: '这两个对象没有交点。',
  outside_domain: '点超出了选定对象允许的范围。',
  invalid_branch: '所选交点分支不存在。',
  zero_radius: '圆的半径必须大于零。',
  wrong_type: '对象类型不适用于此操作。',
};
export const freePointOptions = [
  { id: 'line', label: '线上' },
  { id: 'circle', label: '圆上' },
  { id: 'grid', label: '格子内' },
];
export const verdicts = {
  AC: ['通过'],
  WA: ['答案有误', '至少一项几何条件未满足。请重新选择答案后提交。'],
  INVALID: ['构造无效', '这组操作无法合法重放。'],
  UNCERTAIN: ['数值不确定', '在本题的最高精度下无法确定结果。'],
  RESOURCE_LIMIT: ['计算超限', '本次构造超出了计算资源上限。'],
};
export const kindNames = { Point: '点', Line: '直线', Ray: '射线', Segment: '线段', Circle: '圆' };

export function canSnapGridCrossing(problem, type) {
  return Boolean(problem.grid?.intersections && problem.tools.intersect &&
    problem.tools.pairs.includes(type === 'Circle' ? 'linear-circle' : 'linear-linear'));
}

export function resultError(result) {
  return result.error || geometryErrors[result.code] || verdicts[result.status]?.[1] || '无法完成操作，请重试。';
}

export async function api(path, { method = 'GET', data, key, keepalive = false } = {}) {
  const headers = {};
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (key) headers.Authorization = 'Bearer ' + key;
  const response = await fetch(new URL('.' + path, import.meta.url), {
    method, headers, keepalive, body: data === undefined ? undefined : JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(resultError(result));
  return result;
}

export function node(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
}

export function labelFor(problem, id) {
  const initial = problem.objects.find(item => item.id === id);
  if (initial) return initial.label || initial.id;
  if (id.startsWith('gp:')) return '(' + id.split(':').slice(1).join(', ') + ')';
  if (id.startsWith('gx:')) return '网格竖线 ' + id.slice(3);
  if (id.startsWith('gy:')) return '网格横线 ' + id.slice(3);
  if (id.startsWith('gc:')) return '格子 (' + id.split(':').slice(1).join(', ') + ')';
  return id;
}
