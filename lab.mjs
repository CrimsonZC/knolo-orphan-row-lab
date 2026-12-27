// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { runExperiments } from './sqlite.mjs';
import { cards, renderCard } from './cards.mjs';
import { json, read, sha, workspace } from './knolo.mjs';

const root = realpathSync(dirname(fileURLToPath(import.meta.url)));
const keys = Object.keys(cards);
const args = process.argv.slice(2);
const capture = args.length === 1 && args[0] === '--capture';
assert.ok(capture || !args.length, 'Usage: node lab.mjs [--capture]');
const target = join(root, 'proof');
const rows = runExperiments();
const home = mkdtempSync(join(root, '.replay-'));

function bindCase(key, hit, bundle) {
  const r = bundle.receipt;
  assert.equal(r.query, cards[key].query, 'wrong question for ' + key);
  assert.equal(r.queryResult.resultRoot, hit.resultRoot, 'wrong search result for ' + key);
  assert.deepEqual(r.returned, [{ objectId: hit.objectId, start: hit.start, end: hit.end }]);
  assert.deepEqual(r.queryResult.hits, [{ objectId: hit.objectId, kind: 'chunk' }]);
  assert.equal(hit.excerpt.split('\n')[0], 'source: skills/' + key + '/SKILL.md');
  assert.ok(hit.excerpt.endsWith(renderCard(key, rows[key]).trimEnd()), 'case text differs: ' + key);
  const expected = rows[key].commit === 'rejected:787' ? 'ROLLED BACK'
    : rows[key].persisted.length ? 'BLOCK' : 'PASS';
  assert.equal(cards[key].decision, expected);
}

try {
  const { cli, config, build, withMcp } = workspace(home);
  const { image, pin } = build(rows);
  const hits = await withMcp(async search => {
    const all = {};
    for (const key of keys) {
      const result = await search(cards[key].query);
      assert.equal(result.hits.length, 1);
      const hit = result.hits[0];
      assert.equal(hit.stateRoot, pin.stateRoot);
      assert.match(hit.receiptId, /^qr_[a-f0-9]+$/);
      all[key] = hit;
    }
    return all;
  });
  assert.equal(new Set(keys.map(key => hits[key].objectId)).size, keys.length);

  const summary = { pin, rows, outputs: {} };
  function replay(key, path) {
    const b = read(path);
    assert.deepEqual(b.redacted, { caller: true });
    assert.ok(!('caller' in b.receipt) && !('recordDigest' in b.receipt));
    const verify = JSON.parse(cli('receipt', 'verify', path, '--pack', image));
    const cite = JSON.parse(cli('receipt', 'cite', path, '--pack', image));
    assert.equal(verify.ok, true);
    assert.equal(verify.redactedCaller, true);
    assert.equal(verify.decision, 'allow');
    assert.equal(verify.integrity, 'record-and-replay');
    assert.equal(verify.receiptId, b.receipt.receiptId);
    assert.equal(verify.byteSha256, pin.sha256);
    assert.equal(verify.stateRoot, pin.stateRoot);
    assert.deepEqual(cite.pack, { byteSha256: pin.sha256, stateRoot: pin.stateRoot });
    assert.equal(cite.bundleSha256, 'sha256-' + sha(readFileSync(path)));
    bindCase(key, hits[key], b);
    return { verify, cite };
  }

  const fresh = {};
  for (const key of keys) {
    const file = key + '.receipt.json';
    const out = join(home, file);
    cli('receipt', 'export', hits[key].receiptId, '--config', config, '--redact', '--out', out);
    const current = replay(key, out);
    fresh[key] = read(out);
    assert.equal(current.verify.receiptId, hits[key].receiptId);
    summary.outputs[key] = capture ? current : replay(key, join(target, file));
    const r = rows[key];
    console.log(key.padEnd(9), 'integrity=' + r.integrity[0], 'commit=' + r.commit,
      'persisted=' + r.persisted.length, cards[key].decision, '| receipt verified and cited');
  }

  // These are two UNMODIFIED, valid bundles. Only their proposed use is wrong.
  for (const [left, right] of [['legacy', 'repaired'], ['repaired', 'legacy']]) {
    assert.throws(() => bindCase(left, hits[left], fresh[right]), /wrong question/);
  }
  console.log('PASS: both swapped receipts rejected by case binding, not by the CLI.');

  if (capture) {
    mkdirSync(target); // never overwrite a supplied proof
    copyFileSync(image, join(target, 'skills.v5'));
    for (const key of keys) {
      const file = key + '.receipt.json';
      copyFileSync(join(home, file), join(target, file));
    }
    writeFileSync(join(target, 'results.json'), json(summary), { flag: 'wx' });
  } else {
    assert.deepEqual(readFileSync(join(target, 'skills.v5')), readFileSync(image));
    assert.deepEqual(summary, read(join(target, 'results.json')));
  }
  console.log('sha256:', pin.sha256, '\nstateRoot:', pin.stateRoot);
} finally {
  // Only remove the private workspace created by this run, never the submitted evidence.
  if (dirname(home) === root && basename(home).startsWith('.replay-') && realpathSync(home) === home) {
    rmSync(home, { recursive: true, maxRetries: 3 });
  }
}
