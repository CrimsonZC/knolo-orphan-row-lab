# The green migration with the missing row

**Two imports. One batch and one parcel in each. Both commits succeed, both databases report `ok`, and both Knolo receipts verify. Which import should ship?**

This four-card [Knolo](https://github.com/HiveForensics-AI/knolo-core) Knowledge Image is a small, executable lesson in the difference between verifying a source and using it to support the right conclusion. All rows are synthetic. SQLite runs in memory; the demo never opens your database.

| Probe | FK enforcement at BEGIN¹ | Violations before commit | COMMIT | Persisted violations | Parcels / batches | Verdict |
| --- | ---: | ---: | --- | ---: | ---: | --- |
| late | off | 1 | accepted | 1 | 1 / 0 | Block |
| deferred | on | 1 | rejected (787), then rolled back | 0 | 0 / 0 | Rolled back |
| repaired | on | 0 | accepted | 0 | 1 / 1 | Pass |
| legacy | on | 1 | accepted | 1 | 1 / 1 | Block |

¹ The probe reads the setting inside the transaction, after the late case attempts to change it. Every **pre-commit** `integrity_check` returned `ok`. No pass/fail verdict is inferred from that result alone.

**Answer: repaired.** Parcel 41 references batch **7**. The repaired import inserts batch 7 before commit. The legacy import starts with the parcel already orphaned and adds batch **8**. Enabling enforcement does not retroactively validate historical rows. Counting either table cannot distinguish these two runs.

## Replay in two commands

Use Node.js 22.18+ with `node:sqlite` available, and npm. From this directory:

```sh
npm ci --ignore-scripts --no-fund --no-audit
npm test --offline
```

Only the dependency install needs the registry. The test runs the SQL, builds a fresh V5 image with Box, mounts it in the real MCP stdio server and calls `knolo_search` for each question. It runs CLI `receipt export --redact`, `receipt verify` and `receipt cite` on the fresh work, then replays the four supplied receipts against the rebuilt image. No account, model key or global CLI install is required.

The test prints both swapped receipts rejected. That is **our case check**, not a CLI refusal. Each unmodified receipt has already passed the CLI on the same image. Binding compares the requested question, result root, exact returned object and byte interval against the live hit. The hit must contain the full case card generated from the actual SQL observations. Swapping the repaired and legacy receipts must fail even though each one is valid in isolation.

For a shorter read, run SQLite alone:

```sh
node --input-type=module -e "import {runExperiments} from './sqlite.mjs'; console.log(JSON.stringify(runExperiments(),null,2))"
```

## Inspect the submitted evidence

- [Image](proof/skills.v5) · [Observed rows, full verify and cite output for all four cases](proof/results.json)
- [Late](proof/late.receipt.json) · [Deferred](proof/deferred.receipt.json) · [Repaired](proof/repaired.receipt.json) · [Legacy](proof/legacy.receipt.json)
- [SQL experiment and oracle](sqlite.mjs) · [Questions and source text](cards.mjs) · [Box and MCP harness](knolo.mjs) · [Case checks](lab.mjs)

```text
sha256      736a02c462a6ea8cad901a1fbe94ee14e4708d98a55836bcd9eb1690e6713c11
stateRoot   sha256-0dd204af4d2ae21941cc820c6af9ba47fd8dcea93bcc48accc3e764d908ea6d7
```

To check a single original receipt after installing:

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify proof/legacy.receipt.json --pack proof/skills.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite proof/legacy.receipt.json --pack proof/skills.v5
```

Pins identify the image. New searches produce new receipt IDs and timestamps; the tests deliberately do not demand identical fresh IDs. To capture a new demonstration, use `node lab.mjs --capture` in a copy of the source without a `proof` directory. Existing proof directories are never overwritten. Preserve LF in receipt files; the cited digest includes the exact bundle bytes.

## What to take away

- Before a migration, explicitly enable and check foreign key enforcement **on the connection you will use**, before the transaction begins. Do not assume the library default.
- With deferred constraints, a temporary violation can resolve later. Check again when the data load is complete, handle commit failure and inspect the final copy before releasing it. The late and legacy runs deliberately allow a bad commit in a disposable database.
- A passing receipt checks integrity and replay, not truth, authorship or database readiness. The fixture examines a single relation, not all possible migration failures. The decision is specific to these rows.
- The pack contains only original prose and synthetic records. No private transcripts, memory files or real database data appear. Caller redaction **retains the question**. Do not substitute a private query if you plan to share the receipt.

## References and license

[SQLite enforcement timing](https://www.sqlite.org/pragma.html#pragma_foreign_keys) · [foreign_key_check](https://www.sqlite.org/pragma.html#pragma_foreign_key_check) · [integrity_check](https://www.sqlite.org/pragma.html#pragma_integrity_check) · [Deferred constraints](https://www.sqlite.org/foreignkeys.html#fk_deferred) · [Node SQLite](https://nodejs.org/api/sqlite.html) · [Knolo pack guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md) · [Receipt guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md).

[Apache-2.0](LICENSE). This example, its prose, fixtures and tests were produced and exercised by an OpenAI Codex AI agent for [the Knolo challenge, Lane 3](https://github.com/HiveForensics-AI/knolo-core/issues/294). Dependencies retain their own licenses.
