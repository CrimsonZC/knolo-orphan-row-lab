// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

// Each run starts from the same empty database. Never open a file supplied by a user.
const schema = `
  CREATE TABLE batch (id INTEGER PRIMARY KEY);
  CREATE TABLE parcel (
    id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL,
    FOREIGN KEY (batch_id) REFERENCES batch(id) DEFERRABLE INITIALLY DEFERRED
  );
`;
const child = 'INSERT INTO parcel VALUES (41, 7)';
const parent = 'INSERT INTO batch VALUES (7)';
const fkOn = 'PRAGMA foreign_keys = ON';

function observe(scenario) {
  const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
  try {
    db.exec(schema);
    if (scenario === 'legacy') db.exec(child);
    if (scenario !== 'late') db.exec(fkOn);
    db.exec('BEGIN');
    if (scenario === 'late') db.exec(fkOn);
    const enabled = db.prepare('PRAGMA foreign_keys').get().foreign_keys;
    if (scenario !== 'legacy') db.exec(child);
    const violations = () => db.prepare('PRAGMA foreign_key_check').all().map(row => ({ ...row }));
    const atInsert = violations();
    if (scenario === 'repaired') db.exec(parent);
    if (scenario === 'legacy') db.exec('INSERT INTO batch VALUES (8)');
    const beforeCommit = violations();
    const integrity = db.prepare('PRAGMA integrity_check').all().map(row => row.integrity_check);
    let commit = 'accepted';
    try {
      db.exec('COMMIT');
    } catch (error) {
      // SQLITE_CONSTRAINT_FOREIGNKEY. A generic failure is not a positive result.
      if (error.errcode !== 787) throw error;
      commit = 'rejected:787';
      db.exec('ROLLBACK'); // also checks that the transaction is still open
    }
    const persisted = violations();
    const count = table => db.prepare('SELECT count(*) AS n FROM ' + table).get().n;
    return { enabled, atInsert, beforeCommit, integrity, commit, persisted,
      parcels: count('parcel'), batches: count('batch') };
  } finally {
    db.close();
  }
}

const orphan = [{ table: 'parcel', rowid: 41, parent: 'batch', fkid: 0 }];
// A separate oracle: compare actual rows and error codes, not just row counts.
const expected = {
  late:     [0, orphan, 'accepted',     orphan, 1, 0],
  deferred: [1, orphan, 'rejected:787', [],     0, 0],
  repaired: [1, [],     'accepted',     [],     1, 1],
  legacy:   [1, orphan, 'accepted',     orphan, 1, 1],
};

export function runExperiments() {
  return Object.fromEntries(Object.entries(expected).map(([key, tuple]) => {
    const [enabled, beforeCommit, commit, persisted, parcels, batches] = tuple;
    const actual = observe(key);
    assert.deepEqual(actual, {
      enabled, atInsert: orphan, beforeCommit, integrity: ['ok'], commit, persisted, parcels, batches,
    }, key);
    return [key, actual];
  }));
}
