import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { compileScene } from './schema.mjs';
import { replay } from './engine.mjs';

const freeFields = { pointOnLine: ['t'], pointOnCircle: ['t'], pointInCell: ['u', 'v'] };

function answerSubgraph(ir, answers) {
  const needed = new Set(Object.values(answers));
  for (const step of [...ir.ops].reverse()) {
    if (needed.has(step.id)) for (const id of step.args) needed.add(id);
  }
  const kept = ir.ops.filter(step => needed.has(step.id));
  const ids = new Map(kept.map((step, index) => [step.id, 's' + (index + 1)]));
  const remap = id => ids.get(id) ?? id;
  return {
    ir: { version: ir.version, ops: kept.map(step => ({ ...step, id: remap(step.id), args: step.args.map(remap) })) },
    answers: Object.fromEntries(Object.entries(answers).map(([role, id]) => [role, remap(id)])),
  };
}

function nudge(value, trial, id, field) {
  // A small convex move toward 0 or 1 keeps a free parameter inside its original domain.
  const [integer, decimals = ''] = value.split('.');
  const denominator = 10n ** BigInt(decimals.length);
  const numerator = BigInt(integer + decimals);
  const hash = createHash('sha256').update([trial, id, field].join(':')).digest();
  const weight = BigInt(1 + hash[0] % 19);
  const anchor = BigInt(hash[1] % 2);
  const perturbed = numerator * (1000000n - weight) + anchor * denominator * weight;
  const places = decimals.length + 6;
  const abs = perturbed < 0n ? -perturbed : perturbed;
  const digits = String(abs).padStart(places + 1, '0');
  const sign = perturbed < 0n ? '-' : '';
  const whole = sign + digits.slice(0, -places);
  const fraction = digits.slice(-places).slice(0, Math.max(0, 1249 - whole.length)).replace(/0+$/, '');
  return fraction ? whole + '.' + fraction : whole;
}

function varyPicks(ir, trial) {
  return { ...ir, ops: ir.ops.map(step => {
    const fields = freeFields[step.op];
    if (!fields) return step;
    return { ...step, ...Object.fromEntries(fields.map(field => [field, nudge(step[field], trial, step.id, field)])) };
  }) };
}

export function applyVariant(problem, variant) {
  const overrides = new Map(variant.map(item => [item.id, item]));
  return { ...problem, objects: problem.objects.map(item => ({ ...item, ...overrides.get(item.id) })) };
}

export async function judgeConstruction(problem, ir, answers, scene = compileScene(problem, ir, { answers })) {
  const end = performance.now() + 4000;
  const run = (spec, text) => replay(text, spec.precision, end - performance.now());
  const observed = await run(problem, scene);
  const verification = problem.verification;
  if (observed.status !== 'AC' || !verification) return observed;
  const relevant = answerSubgraph(ir, answers);
  const check = (spec, ops) => run(spec, compileScene(spec, ops, { answers: relevant.answers }));
  const onFailure = result => ['WA', 'INVALID'].includes(result.status)
    ? { status: 'WA', precision: result.precision, code: 'coordinate_dependency' } : result;

  for (const variant of verification.variants) {
    const result = await check(applyVariant(problem, variant), relevant.ir);
    if (result.status !== 'AC') return onFailure(result);
  }
  if (verification.varyFreePoints && relevant.ir.ops.some(step => Object.hasOwn(freeFields, step.op))) {
    for (const trial of [1, 2, 3]) {
      const result = await check(problem, varyPicks(relevant.ir, trial));
      if (result.status !== 'AC') return onFailure(result);
    }
  }
  return observed;
}
