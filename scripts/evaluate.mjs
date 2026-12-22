import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { archiveProblems } from '../server/grid-archive-problems.mjs';
import { replay } from '../server/engine.mjs';
import { judgeConstruction } from '../server/judge.mjs';
import { compileScene, InputError, payloadFields, validateProblem } from '../server/schema.mjs';

const readJSON = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const example = name => readJSON(new URL('../examples/' + name, import.meta.url));
const problems = [...archiveProblems, ...example('published-problems.json')].map(validateProblem);
const byId = new Map(problems.map(p => [p.id, p]));
assert.equal(byId.size, problems.length, 'Duplicate problem ID');

// Export only the fields a solver needs. Keep answer keys and verification data local.
function task({ id, title, statement, objects, grid, tools, maxSteps, answers }) {
  return { id, title, statement, objects, grid, tools, maxSteps, answers };
}

async function evaluate(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('Expected a nonempty JSON array');
  const seen = new Set();
  for (const row of rows) {
    if (!byId.has(row?.id)) throw new Error('Unknown or missing problem ID');
    if (seen.has(row.id)) throw new Error('Repeated problem ID: ' + row.id);
    seen.add(row.id);
  }
  const results = [];
  for (const row of rows) {
    const { id, ir, answers } = row;
    try {
      payloadFields(row, ['id', 'ir', 'answers'], 'submission');
      const verdict = await judgeConstruction(byId.get(id), ir, answers);
      results.push({ id, steps: ir.ops.length, ...verdict });
    } catch (err) {
      if (!(err instanceof InputError) || err.status !== 400) throw err;
      results.push({ id, status: 'INPUT_ERROR', message: err.message });
    }
  }
  const accepted = results.filter(r => r.status === 'AC').length;
  const missing = problems.filter(p => !seen.has(p.id)).map(p => p.id);
  return { accepted, submitted: rows.length, total: problems.length, missing, results };
}

async function check() {
  const references = problems.map(({ id, referenceConstruction: ref }) => ({
    id, ir: { version: ref.version, ops: ref.ops.slice(0, ref.cursor) }, answers: ref.answers,
  }));
  const report = await evaluate(references);
  assert.equal(report.accepted, problems.length, JSON.stringify(report.results));
  const short = await evaluate(example('short-construction.json'));
  assert.equal(short.results[0].id, 'minimum-rotation');
  assert.equal(short.results[0].steps, 3);
  assert.equal(short.results[0].status, 'AC');

  // A free point at the projected coordinates should fail when its parameters move.
  const p = byId.get('minimum-rotation');
  const ir = { version: 1, ops: [
    { id: 's1', op: 'pointInCell', args: ['gc:3:6'], u: '0.76', v: '0.68' },
  ] };
  const answers = { P: 's1' };
  const initial = await replay(compileScene(p, ir, { answers }), p.precision);
  const verified = await judgeConstruction(p, ir, answers);
  assert.equal(initial.status, 'AC');
  assert.equal(verified.status, 'WA');
  assert.equal(verified.code, 'coordinate_dependency');
  return { references: report, shorterConstruction: short.results[0], freePoint: { initial, verified } };
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--tasks') {
  console.log(JSON.stringify(problems.map(task), null, 2));
} else if (args.length === 1 && args[0] === '--check') {
  console.log(JSON.stringify(await check(), null, 2));
} else if (args.length === 2 && args[0] === '--score') {
  console.log(JSON.stringify(await evaluate(readJSON(args[1])), null, 2));
} else {
  console.error('Usage: node scripts/evaluate.mjs --tasks | --check | --score FILE');
  process.exitCode = 2;
}
