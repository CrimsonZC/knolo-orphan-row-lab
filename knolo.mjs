// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { stateRoot } from '@knolo/core';
import { cards, renderCard } from './cards.mjs';

export const json = value => JSON.stringify(value, null, 2) + '\n';
export const read = path => JSON.parse(readFileSync(path, 'utf8'));
export const sha = data => createHash('sha256').update(data).digest('hex');
const bin = (packageName, name) => fileURLToPath(
  new URL('./node_modules/@knolo/' + packageName + '/bin/' + name + '.mjs', import.meta.url)
);

export function workspace(home) {
  // Only this synthetic home is visible to box. Do not inherit an agent's config or tokens.
  const env = {
    HOME: home, USERPROFILE: home, GROK_HOME: join(home, 'grok'),
    TMP: home, TEMP: home, TMPDIR: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home,
  };
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  const options = { cwd: home, env, windowsHide: true, timeout: 30000 };
  function run(program, args) {
    const r = spawnSync(process.execPath, [program, ...args], { ...options, encoding: 'utf8' });
    if (r.error) throw r.error;
    assert.equal(r.status, 0, args[0] + ': ' + r.stderr + r.stdout);
    return r.stdout.trim();
  }

  const cli = (...args) => run(bin('cli', 'knolo'), args);
  const config = join(home, 'mount.json');
  function build(rows) {
    const src = join(home, 'skills');
    const boxConfig = join(home, 'box.json');
    const output = join(home, 'shared');
    mkdirSync(env.GROK_HOME);
    for (const key of Object.keys(cards)) {
      const dir = join(src, key);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'SKILL.md'), renderCard(key, rows[key]));
    }
    const box = (...args) => run(bin('box', 'knolo-box'), [...args, '--config', boxConfig]);
    box('init', '--skills', src, '--tolerant');
    box('build');
    box('export', '--scope', 'skills', '--license', 'Apache-2.0', '--out', output);
    const image = join(output, 'skills.v5');
    const bytes = readFileSync(image);
    const pin = { sha256: sha(bytes), stateRoot: stateRoot(bytes) };
    cli('verify', image);
    const mount = {
      id: 'sqlite', path: image, ...pin, policyPath: join(home, '.knolo', 'box', 'policy.json'),
      agents: ['lab'], principal: 'box:reader',
    };
    writeFileSync(config, json({ agentId: 'lab', auditDir: join(home, 'audit'), mounts: [mount] }));
    return { image, pin };
  }

  // Use the published stdio server. Keep exactly one request in flight.
  async function withMcp(callback) {
    const child = spawn(process.execPath, [bin('mcp', 'knolo-mcp'), '--config', config], options);
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })[Symbol.asyncIterator]();
    let errors = '';
    child.stderr.setEncoding('utf8').on('data', s => { errors = (errors + s).slice(-2048); });
    const exited = new Promise(resolve => {
      child.once('error', e => { errors = e.message; resolve(-1); });
      child.once('close', resolve);
    });
    let id = 0;
    const send = data => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
    async function call(method, params) {
      send({ id: ++id, method, params });
      for (;;) {
        const line = await lines.next();
        if (line.done) throw new Error('MCP stopped: ' + errors);
        const msg = JSON.parse(line.value);
        if (msg.id === undefined) continue;
        assert.equal(msg.id, id);
        assert.equal(msg.error, undefined, JSON.stringify(msg.error));
        return msg.result;
      }
    }
    try {
      await call('initialize', {
        protocolVersion: '2025-06-18', capabilities: {},
        clientInfo: { name: 'orphan-row-lab', version: '1.0.0' },
      });
      send({ method: 'notifications/initialized' });
      return await callback(async query => {
        const r = await call('tools/call', { name: 'knolo_search', arguments: { query, limit: 1 } });
        assert.ok(!r.isError, JSON.stringify(r.content));
        return r.structuredContent ?? JSON.parse(r.content.find(item => item.type === 'text').text);
      });
    } finally {
      child.stdin.end();
      assert.equal(await exited, 0, errors);
    }
  }
  return { cli, config, build, withMcp };
}
