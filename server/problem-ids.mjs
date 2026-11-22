const renamedIds = new Map([
  ['tianjin-2018-minimum-rotation', 'minimum-rotation'],
  ['grid-equal-angles-2019', 'equal-angles'],
]);

export function canonicalProblemId(id) {
  return renamedIds.get(id) ?? id;
}

export function migrateProblemIds(db) {
  const hasProblem = db.prepare('SELECT 1 FROM problems WHERE id = ?');
  if (![...renamedIds.keys()].some(id => hasProblem.get(id))) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    const updateProblem = db.prepare("UPDATE problems SET id = ?, spec = json_set(spec, '$.id', ?) WHERE id = ?");
    const updateVersions = db.prepare("UPDATE problem_versions SET id = ?, spec = json_set(spec, '$.id', ?) WHERE id = ?");
    const updateProgress = db.prepare('UPDATE progress SET problem = ? WHERE problem = ?');
    const updateSubmissions = db.prepare('UPDATE submissions SET problem = ? WHERE problem = ?');
    for (const [oldId, newId] of renamedIds) {
      if (!hasProblem.get(oldId)) continue;
      if (hasProblem.get(newId)) throw new Error('题目 ID 已存在，无法迁移：' + newId);
      updateProblem.run(newId, newId, oldId);
      updateVersions.run(newId, newId, oldId);
      updateProgress.run(newId, oldId);
      updateSubmissions.run(newId, oldId);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
