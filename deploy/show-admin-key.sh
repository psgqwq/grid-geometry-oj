#!/bin/sh
set -eu
exec /opt/grid-oj/runtime/bin/node --input-type=module - <<'NODE'
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('/var/lib/grid-oj/geometry.sqlite', { readOnly: true });
try {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('admin-key');
  if (!row) throw new Error('管理员密钥尚未生成');
  process.stdout.write(row.value + '\n');
} finally {
  db.close();
}
NODE
