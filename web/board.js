import { canSnapGridCrossing, labelFor } from './core.js';

function svg(tag, attrs = {}) {
  const item = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, value);
  return item;
}

const space = (x, y) => ({ x, y });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

function clip(origin, direction, kind, width, height) {
  let low = kind === 'Line' ? -Infinity : 0;
  let high = kind === 'Segment' ? 1 : Infinity;
  for (const [p, d, limit] of [[origin.x, direction.x, width], [origin.y, direction.y, height]]) {
    if (d === 0) {
      if (p < 0 || p > limit) return null;
      continue;
    }
    const a = -p / d, b = (limit - p) / d;
    low = Math.max(low, Math.min(a, b));
    high = Math.min(high, Math.max(a, b));
  }
  if (!Number.isFinite(low + high) || low > high) return null;
  return [space(origin.x + low * direction.x, origin.y + low * direction.y),
    space(origin.x + high * direction.x, origin.y + high * direction.y)];
}

function nearestOnSegment(p, [a, b]) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (!length2) return a;
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / length2, 0, 1);
  return space(a.x + t * dx, a.y + t * dy);
}

const distanceToSegment = (p, ends) => distance(p, nearestOnSegment(p, ends));

function onArcSide(point, circle) {
  if (!circle.diameter) return true;
  const [a, b] = circle.diameter;
  const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
  return cross <= 1e-7 * distance(a, b);
}

function nearestOnCircle(p, circle) {
  const r = distance(p, circle.p);
  if (!r) return circle.diameter?.[0] ?? space(circle.p.x + circle.radius, circle.p.y);
  const onRing = space(circle.p.x + (p.x - circle.p.x) * circle.radius / r,
    circle.p.y + (p.y - circle.p.y) * circle.radius / r);
  if (onArcSide(onRing, circle)) return onRing;
  const [a, b] = circle.diameter;
  return distance(p, a) < distance(p, b) ? a : b;
}

function decimalString(value) {
  const [mantissa, exponent] = Math.abs(value).toString().split('e');
  if (exponent === undefined) return String(value);
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = whole + fraction;
  const split = whole.length + Number(exponent);
  const sign = value < 0 ? '-' : '';
  if (split <= 0) return sign + '0.' + '0'.repeat(-split) + digits;
  if (split >= digits.length) return sign + digits + '0'.repeat(split - digits.length);
  return sign + digits.slice(0, split) + '.' + digits.slice(split);
}

function crossingPositions(gridLine, curve) {
  const [axis, along] = gridLine.vertical ? ['x', 'y'] : ['y', 'x'];
  const [a, b] = gridLine.ends;
  const fixed = a[axis];
  const pixelEpsilon = 1e-7;
  let values;
  if (curve.type === 'Circle') {
    const offset = Math.abs(fixed - curve.p[axis]);
    const gap = curve.radius - offset;
    if (gap < -pixelEpsilon) return [];
    const shift = Math.sqrt(Math.max(0, gap) * (curve.radius + offset));
    values = shift ? [curve.p[along] - shift, curve.p[along] + shift] : [curve.p[along]];
  } else {
    const [start, end] = curve.ends;
    const delta = end[axis] - start[axis];
    if (delta === 0 || fixed < Math.min(start[axis], end[axis]) - pixelEpsilon ||
        fixed > Math.max(start[axis], end[axis]) + pixelEpsilon) return [];
    const t = clamp((fixed - start[axis]) / delta, 0, 1);
    values = [start[along] + t * (end[along] - start[along])];
  }
  const min = Math.min(a[along], b[along]), max = Math.max(a[along], b[along]);
  return values.filter(value => value >= min - pixelEpsilon && value <= max + pixelEpsilon)
    .map(value => ({ [axis]: fixed, [along]: value })).filter(point => onArcSide(point, curve));
}

export function mountBoard(element, { pick, changeView, hover, showZoom }) {
  const root = svg('svg', { role: 'img', 'aria-label': '几何画板', 'data-testid': 'geometry-svg' });
  const gridLayer = svg('g'), linesLayer = svg('g'), pointsLayer = svg('g'), overlay = svg('g');
  root.append(gridLayer, linesLayer, pointsLayer, overlay);
  element.replaceChildren(root);
  let problem, width = 0, height = 0, fits = true;
  let view = { x: 0, y: 0, scale: 80 };
  let scene = { objects: [], hidden: [], selected: [], answers: {}, candidates: [], mode: 'select', type: null, freeTarget: null };
  let models = [], grids = [], cursor = null, hovered = null, drag = null, spaceDown = false;
  let highlighted = null;

  const project = p => space(width / 2 + (Number(p.x) - view.x) * view.scale,
    height / 2 - (Number(p.y) - view.y) * view.scale);
  const unproject = p => space(view.x + (p.x - width / 2) / view.scale,
    view.y - (p.y - height / 2) / view.scale);

  function lineElement(ends, attrs) {
    return svg('line', { x1: ends[0].x, y1: ends[0].y, x2: ends[1].x, y2: ends[1].y, ...attrs });
  }

  function modelElement(m, opts = {}) {
    if (m.type === 'Point') return svg('circle', { cx: m.p.x, cy: m.p.y, r: 4.3, ...opts });
    if (m.diameter) {
      const [a, b] = m.diameter;
      return svg('path', { d: `M ${a.x} ${a.y} A ${m.radius} ${m.radius} 0 0 1 ${b.x} ${b.y}`, ...opts });
    }
    if (m.type === 'Circle') return svg('circle', { cx: m.p.x, cy: m.p.y, r: m.radius, ...opts });
    return lineElement(m.ends, opts);
  }

  function answerRoles(id) {
    return Object.entries(scene.answers).filter(([, value]) => value === id).map(([role]) => role);
  }

  function addPoint(m, label, labels) {
    const cls = m.source ? 'given' : 'made';
    const roles = answerRoles(m.id);
    const classes = `geometry-point ${cls}${roles.length ? ' is-answer' : ''}`;
    pointsLayer.append(modelElement(m, { class: classes, 'data-object': m.id }));
    labels.push({ p: m.p, label: roles.length ? roles.join('/') : label, style: roles.length ? 'answer-label' : cls,
      priority: roles.length ? 0 : m.source ? 1 : 2 });
  }

  function paintLabels(labels) {
    const occupied = labels.map(({ p }) => ({ left: p.x - 6, right: p.x + 6, top: p.y - 6, bottom: p.y + 6 }));
    const curves = models.filter(model => model.type !== 'Point');
    for (const { p, label, style } of labels.sort((a, b) => a.priority - b.priority)) {
      const span = [...label].reduce((sum, letter) => sum + (letter.codePointAt(0) > 255 ? 17 : style === 'made' ? 8 : 11), 0);
      const slots = [[10, -9], [-10 - span, -9], [10, 20], [-10 - span, 20],
        [12, 5], [-12 - span, 5], [-span / 2, -13], [-span / 2, 24]];
      let best, bestClearance = -1;
      for (const [dx, dy] of slots) {
        const x = p.x + dx, y = p.y + dy;
        const bounds = { left: x - 2, right: x + span + 2, top: y - 15, bottom: y + 4 };
        if (bounds.left < 0 || bounds.top < 0 || bounds.right > width || bounds.bottom > height) continue;
        if (occupied.some(b => bounds.left < b.right && b.left < bounds.right && bounds.top < b.bottom && b.top < bounds.bottom)) continue;
        const center = space(x + span / 2, y - 5);
        let clearance = 12;
        for (const curve of curves) {
          const gap = curve.ends ? distanceToSegment(center, curve.ends) : distance(center, nearestOnCircle(center, curve));
          clearance = Math.min(clearance, gap);
          if (clearance <= bestClearance) break;
        }
        if (clearance > bestClearance) {
          best = { x, y, bounds };
          bestClearance = clearance;
        }
        if (bestClearance >= 12) break;
      }
      if (!best) continue;
      const text = svg('text', { x: best.x, y: best.y, class: 'point-label ' + style });
      text.textContent = label;
      pointsLayer.append(text);
      occupied.push(best.bounds);
    }
  }

  function gridModels() {
    const grid = problem.grid;
    if (!grid) return [];
    const corner = project(space(grid.xMin, grid.yMax));
    const opposite = project(space(grid.xMax, grid.yMin));
    gridLayer.append(svg('rect', { x: corner.x, y: corner.y, width: opposite.x - corner.x,
      height: opposite.y - corner.y, class: 'grid-paper' }));
    const result = [];
    for (const vertical of [true, false]) {
      const min = vertical ? grid.xMin : grid.yMin, max = vertical ? grid.xMax : grid.yMax;
      for (let coordinate = min; coordinate <= max; coordinate++) {
        const ends = vertical ? [project(space(coordinate, grid.yMin)), project(space(coordinate, grid.yMax))]
          : [project(space(grid.xMin, coordinate)), project(space(grid.xMax, coordinate))];
        const [origin, end] = ends;
        const model = { id: `g${vertical ? 'x' : 'y'}:${coordinate}`, type: 'Segment', ends, vertical,
          origin, direction: space(end.x - origin.x, end.y - origin.y) };
        gridLayer.append(lineElement(ends, { class: 'grid-line', 'data-grid': model.id }));
        result.push(model);
      }
    }
    if (grid.points && view.scale >= 15) {
      const visibleStart = unproject(space(-2, height + 2));
      const visibleEnd = unproject(space(width + 2, -2));
      const dots = [];
      for (let x = Math.max(grid.xMin, Math.ceil(visibleStart.x)); x <= Math.min(grid.xMax, visibleEnd.x); x++) {
        for (let y = Math.max(grid.yMin, Math.ceil(visibleStart.y)); y <= Math.min(grid.yMax, visibleEnd.y); y++) {
          const p = project({ x, y });
          dots.push(`M${p.x} ${p.y}h.01`);
        }
      }
      gridLayer.append(svg('path', { d: dots.join(' '), class: 'grid-point-marks', 'data-grid-points': '' }));
    }
    return result;
  }

  function paint() {
    if (!problem || width <= 0 || height <= 0) return;
    showZoom?.(Math.round(view.scale / fittedScale() * 100));
    gridLayer.replaceChildren();
    linesLayer.replaceChildren();
    pointsLayer.replaceChildren();
    grids = gridModels();
    models = [];
    const labels = [];
    for (const item of scene.objects) {
      if (scene.hidden.includes(item.id)) continue;
      const m = { id: item.id, type: item.type, source: !/^s\d+$/.test(item.id) };
      if (m.type === 'Point') {
        m.p = project(item);
        if (!Number.isFinite(m.p.x + m.p.y) || m.p.x < -12 || m.p.x > width + 12 || m.p.y < -12 || m.p.y > height + 12) continue;
        addPoint(m, labelFor(problem, item.id), labels);
      } else {
        if (m.type === 'Circle') {
          m.p = project(item.center);
          m.radius = Number(item.radius) * view.scale;
          if (item.diameter) m.diameter = item.diameter.map(project);
          if (!Number.isFinite(m.p.x + m.p.y + m.radius)) continue;
        } else {
          m.origin = project(item.origin);
          m.direction = space(Number(item.direction.x) * view.scale, -Number(item.direction.y) * view.scale);
          m.ends = clip(m.origin, m.direction, m.type, width, height);
          if (!m.ends) continue;
        }
        const classes = `geometry-curve ${m.source ? 'given' : 'made'}${m.type === 'Circle' ? ' ring' : ''}${answerRoles(m.id).length ? ' is-answer' : ''}`;
        linesLayer.append(modelElement(m, { class: classes, 'data-object': m.id }));
      }
      models.push(m);
    }
    for (const id of new Set([...scene.selected, ...Object.values(scene.answers)])) {
      if (!id.startsWith('gp:')) continue;
      const [, x, y] = id.split(':');
      const m = { id, type: 'Point', p: project(space(x, y)) };
      if (answerRoles(id).length) addPoint(m, '', labels);
    }
    paintLabels(labels);
    setHover(cursor ? hit(cursor) : null);
  }

  function candidateModel(candidate) {
    return { ...candidate, p: project(candidate), type: 'Point', id: 'branch:' + candidate.branch };
  }

  function nearestCrossingBranch(model, candidates) {
    const ranked = candidates.map(candidate => ({
      branch: candidate.branch,
      error: distance(candidate, model.world) * model.scale,
    })).sort((a, b) => a.error - b.error);
    if (!Number.isFinite(ranked[0]?.error) || ranked[0].error > 2) return null;
    if (ranked.length > 1 && ranked[1].error - ranked[0].error < 4) return null;
    return ranked[0].branch;
  }

  function paintOverlay() {
    overlay.replaceChildren();
    if (highlighted) {
      const model = models.find(item => item.id === highlighted);
      if (model) overlay.append(modelElement(model, { class: `snap-stroke ${model.type === 'Point' ? 'is-dot' : ''}` }));
    }
    for (const id of scene.selected) {
      let model = [...models, ...grids].find(m => m.id === id);
      if (!model && id.startsWith('gp:')) {
        const [, x, y] = id.split(':');
        model = { p: project(space(x, y)), type: 'Point' };
      }
      if (model) overlay.append(modelElement(model, { class: `selection-stroke ${model.type === 'Point' ? 'is-dot' : ''}` }));
    }
    scene.candidates.forEach(candidate => {
      const m = candidateModel(candidate);
      overlay.append(modelElement(m, { class: `candidate-dot ${hovered?.id === m.id ? 'hovered' : ''}`, 'data-branch': candidate.branch }));
      const label = svg('text', { x: m.p.x + 11, y: m.p.y - 9, class: 'point-label candidate-label' });
      label.textContent = candidate.branch + 1;
      overlay.append(label);
    });
    if (hovered && hovered.branch === undefined) {
      const point = hovered.type === 'Point';
      if (hovered.cell) {
        const corner = project({ x: hovered.cell.x, y: hovered.cell.y + 1 });
        overlay.append(svg('rect', { x: corner.x, y: corner.y, width: view.scale, height: view.scale, class: 'free-cell-preview' }));
      }
      overlay.append(modelElement(hovered, { class: `snap-stroke ${point ? 'is-dot' : ''}`, 'data-hover': hovered.id }));
    }
  }

  function freePointHit(p) {
    const target = scene.freeTarget;
    if (!target) return null;
    if (target === 'grid') {
      const grid = problem.grid;
      const world = unproject(p);
      if (!grid || world.x < grid.xMin || world.x > grid.xMax || world.y < grid.yMin || world.y > grid.yMax) return null;
      const x = Math.min(Math.floor(world.x), grid.xMax - 1);
      const y = Math.min(Math.floor(world.y), grid.yMax - 1);
      const id = `gc:${x}:${y}`;
      const freeOp = { op: 'pointInCell', args: [id], u: decimalString(world.x - x), v: decimalString(world.y - y) };
      return { id, type: 'Point', p, cell: { x, y }, freeOp };
    }
    let chosen, chosenPoint, closest = 11;
    const sources = target === 'line' ? [...models, ...grids] : models;
    for (const source of sources) {
      let onSource;
      if (target === 'line' && source.ends) {
        onSource = nearestOnSegment(p, source.ends);
      } else if (target === 'circle' && source.type === 'Circle') {
        if (source.radius === 0) continue;
        onSource = nearestOnCircle(p, source);
      }
      if (!onSource) continue;
      const d = distance(p, onSource);
      if (d < closest) { chosen = source; chosenPoint = onSource; closest = d; }
    }
    if (!chosen) return null;
    const id = chosen.id;
    let freeOp;
    if (target === 'line') {
      const { direction, origin, type } = chosen;
      const axis = Math.abs(direction.x) >= Math.abs(direction.y) ? 'x' : 'y';
      let t = (chosenPoint[axis] - origin[axis]) / direction[axis];
      if (!Number.isFinite(t)) return null;
      if (type === 'Segment') t = clamp(t, 0, 1);
      if (type === 'Ray') t = Math.max(t, 0);
      freeOp = { op: 'pointOnLine', args: [id], t: decimalString(t) };
    } else {
      const sx = chosenPoint.x - chosen.p.x, sy = chosenPoint.y - chosen.p.y;
      let dx = sx, dy = -sy;
      if (chosen.diameter) {
        const [a, b] = chosen.diameter;
        const length = distance(a, b);
        dx = (sx * (b.x - a.x) + sy * (b.y - a.y)) / length;
        dy = Math.max(0, (sx * (b.y - a.y) - sy * (b.x - a.x)) / length);
      }
      const t = clamp(dy / (chosen.radius + Math.abs(dx)), -1, 1);
      freeOp = { op: 'pointOnCircle', args: [id], t: decimalString(t), side: dx < 0 ? -1 : 1 };
    }
    return { id, type: 'Point', p: chosenPoint, freeOp };
  }

  function hit(p) {
    if (scene.candidates.length) {
      return scene.candidates.map(candidateModel).map(m => [m, distance(m.p, p)])
        .sort((a, b) => a[1] - b[1]).find(([, d]) => d <= 17)?.[0] || null;
    }
    const mode = scene.mode;
    if (mode === 'free') return freePointHit(p);
    const points = mode === 'line' || mode === 'select' || (mode === 'answer' && scene.type === 'Point');
    const curves = mode === 'intersect' || mode === 'select' || (mode === 'answer' && scene.type !== 'Point');
    const grid = problem.grid;
    let best = null, score = Infinity;
    function consider(m, d, reach, bias = 0) {
      if (!scene.selected.includes(m.id) && d <= reach && d + bias < score) { best = m; score = d + bias; }
    }
    for (const m of models) {
      if (mode === 'answer' && scene.type !== m.type) continue;
      if (m.type === 'Point' && points) consider(m, distance(p, m.p), 12, -5);
      else if (curves && m.type === 'Circle') consider(m, distance(p, nearestOnCircle(p, m)), 9, mode === 'select' ? 3 : 0);
      else if (curves && m.ends) consider(m, distanceToSegment(p, m.ends), 9, mode === 'select' ? 3 : 0);
    }
    if (points && grid?.points) {
      const world = unproject(p);
      const x = Math.round(world.x), y = Math.round(world.y);
      if (x >= grid.xMin && x <= grid.xMax && y >= grid.yMin && y <= grid.yMax) {
        const m = { id: `gp:${x}:${y}`, type: 'Point', p: project({ x, y }) };
        consider(m, distance(p, m.p), 11, 1);
      }
    }
    if (grid?.intersections) {
      const canPickLine = mode === 'select' || (mode === 'intersect' && !scene.selected.some(id => /^g[xy]:/.test(id)));
      const sources = points
        ? models.filter(m => m.source && m.type !== 'Point' && canSnapGridCrossing(problem, m.type)) : [];
      for (const gridLine of grids) {
        const d = distanceToSegment(p, gridLine.ends);
        if (canPickLine) consider(gridLine, d, 7, 2);
        if (d > 10) continue;
        for (const curve of sources) {
          const args = [curve.id, gridLine.id];
          for (const [index, pos] of crossingPositions(gridLine, curve).entries()) {
            const point = { id: `cross:${curve.id}:${gridLine.id}:${index}`, type: 'Point',
              p: pos, crossing: args, world: unproject(pos), scale: view.scale };
            consider(point, distance(p, pos), 10, 1.5);
          }
        }
      }
    }
    return best;
  }

  function setHover(model) {
    hovered = model;
    hover(model);
    paintOverlay();
  }

  function fittedScale() {
    const bounds = problem.view;
    return clamp(Math.min((width - 32) / (bounds.xMax - bounds.xMin), (height - 32) / (bounds.yMax - bounds.yMin)), 0.005, 5000);
  }

  function fit(announce = true) {
    fits = true;
    if (!problem || !width || !height) return;
    const b = problem.view;
    view = {
      x: (b.xMin + b.xMax) / 2, y: (b.yMin + b.yMax) / 2,
      scale: fittedScale(),
    };
    paint();
    if (announce) changeView(null);
  }

  function zoom(factor, anchor = space(width / 2, height / 2)) {
    const coord = unproject(anchor);
    const scale = clamp(view.scale * factor, 0.005, 5000);
    view = { scale, x: clamp(coord.x - (anchor.x - width / 2) / scale, -1e7, 1e7),
      y: clamp(coord.y + (anchor.y - height / 2) / scale, -1e7, 1e7) };
    fits = false;
    paint();
    changeView({ ...view });
  }

  function local(event) {
    const rect = root.getBoundingClientRect();
    return space(event.clientX - rect.left, event.clientY - rect.top);
  }
  const resize = new ResizeObserver(() => {
    width = element.clientWidth;
    height = element.clientHeight;
    root.setAttribute('viewBox', `0 0 ${width} ${height}`);
    if (fits) fit(false); else paint();
  });
  resize.observe(element);
  root.addEventListener('wheel', event => {
    event.preventDefault();
    zoom(clamp(Math.exp(-event.deltaY * 0.0014), 0.65, 1.54), local(event));
  }, { passive: false });
  root.addEventListener('contextmenu', event => event.preventDefault());
  root.addEventListener('pointerdown', event => {
    if (!problem || ![0, 1, 2].includes(event.button)) return;
    drag = { start: local(event), view: { ...view }, moved: false, forced: event.button !== 0 || spaceDown };
    root.setPointerCapture(event.pointerId);
  });
  root.addEventListener('pointermove', event => {
    cursor = local(event);
    if (drag && (drag.forced || event.pointerType === 'touch' || scene.mode === 'select') &&
      (drag.moved || distance(drag.start, cursor) > 4)) {
      drag.moved = true;
      fits = false;
      view.x = clamp(drag.view.x - (cursor.x - drag.start.x) / view.scale, -1e7, 1e7);
      view.y = clamp(drag.view.y + (cursor.y - drag.start.y) / view.scale, -1e7, 1e7);
      element.classList.add('dragging');
      paint();
      return;
    }
    if (problem) setHover(hit(cursor));
  });
  root.addEventListener('pointerup', event => {
    if (!drag) return;
    if (drag.moved) changeView({ ...view });
    else if (!drag.forced && distance(local(event), drag.start) <= 6) pick(hit(local(event)));
    drag = null;
    element.classList.remove('dragging');
  });
  root.addEventListener('pointercancel', () => {
    if (drag?.moved) changeView({ ...view });
    drag = null;
    element.classList.remove('dragging');
  });
  root.addEventListener('pointerleave', () => { cursor = null; setHover(null); });
  const onKey = event => {
    if (event.code !== 'Space' || event.target.closest?.('button,input,textarea,select,a,[contenteditable]')) return;
    spaceDown = event.type === 'keydown';
    if (spaceDown && element.matches(':hover')) event.preventDefault();
  };
  const onBlur = () => { spaceDown = false; };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('blur', onBlur);

  return {
    setProblem(next, savedView = null) {
      problem = next;
      fits = savedView === null;
      if (savedView) { view = { ...savedView }; paint(); }
      else fit(false);
    },
    setScene(next) { highlighted = null; scene = { ...scene, ...next }; paint(); },
    highlight(id) { highlighted = id; paintOverlay(); },
    zoom, fit, nearestCrossingBranch,
    destroy() {
      resize.disconnect();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onBlur);
    },
  };
}
