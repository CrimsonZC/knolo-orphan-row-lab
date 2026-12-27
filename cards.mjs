// SPDX-License-Identifier: Apache-2.0
// All prose and fixtures are original. See the README for the SQLite references.
export const cards = {
  late: {
    query: 'Why did enabling foreign keys halfway through a migration leave a dangling parcel?',
    title: 'Enabling foreign keys halfway through a migration',
    method: 'Insert parcel 41 for missing batch 7 after asking for enforcement inside BEGIN.',
    explanation: 'The connection started with enforcement off. Changing foreign_keys during a transaction had no effect. Read the setting before BEGIN, not after an attempted fix. Reject this copy: parcel 41 survived without its batch.',
    decision: 'BLOCK',
  },
  deferred: {
    query: 'What should an importer do about a deferred constraint rejection at commit?',
    title: 'Deferred constraint rejection at commit',
    method: 'Enable enforcement before BEGIN. Insert parcel 41 for missing batch 7 and attempt COMMIT.',
    explanation: 'A deferred relationship can stay unresolved until commit. Here COMMIT returned extended code 787 and the transaction remained active. The importer explicitly rolled back; no parcel was persisted. An empty database afterward does not mean the import succeeded.',
    decision: 'ROLLED BACK',
  },
  repaired: {
    query: 'Can a child inserted before its parent be repaired in time for a clean import?',
    title: 'A child inserted before its parent, repaired in time',
    method: 'Enable enforcement before BEGIN. Insert parcel 41, then insert its missing batch 7 before committing.',
    explanation: 'The first foreign key check flags the parcel. The second, after inserting batch 7 in the same transaction, is empty. A successful COMMIT and a clean post-commit check establish the fixture result. An intermediate exception list alone would give the wrong decision.',
    decision: 'PASS',
  },
  legacy: {
    query: 'How can matching table counts hide a legacy orphan after enforcement is restored?',
    title: 'Matching table counts hide a legacy orphan',
    method: 'Create parcel 41 referencing missing batch 7 before enabling enforcement. Enable it, begin a transaction, and add unrelated batch 8.',
    explanation: 'Enforcement does not repair existing rows. Both tables contain one row and the unrelated COMMIT succeeds, but batch 8 does not satisfy a reference to 7. Reject the copy until a full foreign_key_check is clean. Never guess the replacement key.',
    decision: 'BLOCK',
  },
};

export function renderCard(key, row) {
  const card = cards[key];
  return [
    '# ' + card.title,
    '',
    card.decision + ' — ' + card.explanation,
    '',
    'Fixture: SQLite in memory. parcel.batch_id references batch.id; DEFERRABLE INITIALLY DEFERRED.',
    card.method,
    'Evidence: foreign_keys=' + row.enabled + '; integrity_check=' + row.integrity.join(',')
      + '; pre-commit violations=' + row.beforeCommit.length + '; COMMIT=' + row.commit
      + '; persisted violations=' + row.persisted.length + '; parcels=' + row.parcels
      + '; batches=' + row.batches + '.',
    'Scope: this experiment checks one foreign key. An integrity_check result of ok is not a foreign-key check.',
    'Reference: https://www.sqlite.org/pragma.html#pragma_foreign_key_check',
    '',
  ].join('\n');
}
