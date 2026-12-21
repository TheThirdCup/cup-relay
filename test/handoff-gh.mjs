import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { GITHUB_API, createGhFetch } from '../gh.mjs';
import { newKey, repository } from '../store.mjs';

const identity = 'gh version 2.107.0 (2026-12-10)\nhttps://github.com/cli/cli/releases/tag/v2.107.0\n';
const file = `/contents/relay/handoff/v1/${'a'.repeat(32)}.bin`;
const catalog = '/contents/relay/handoff/v1/_catalog.bin';
const outline = '/contents/relay/handoff/v1/_outline.bin';
const BASE = GITHUB_API + '/repos/sample-owner/relay-data';
const numericBase = 'https://api.github.com/repositories/123456789';
const meta = { id: 123456789, full_name: 'sample-owner/relay-data', private: true, visibility: 'private',
  default_branch: 'main', owner: { type: 'User' }, archived: false, fork: false };

function wrapper({ platform = 'darwin', wrongVersion = false, status = 200, code = 0, data = {},
  delay = false, config = {}, responseSize } = {}) {
  const calls = [], candidates = [];
  const fetch = createGhFetch({ platform,
    env: { HOME: '/account', PATH: '/untrusted', GH_TOKEN: 'dummy-a', GITHUB_TOKEN: 'dummy-b',
      GH_ENTERPRISE_TOKEN: 'dummy-c', GH_DEBUG: 'api', GH_HOST: 'unknown.invalid', HTTPS_PROXY: 'https://unknown.invalid',
      GH_CONFIG_DIR: '/account/cli', GH_PAGER: 'dummy-cmd', ...config },
    resolveBinary: async path => { candidates.push(path); return path; },
    spawnImpl: (exe, args, options) => {
      calls.push({ exe, args, options });
      const shell = `process.stdout.write(${JSON.stringify(wrongVersion ? 'NodeGH 2.8.9' : identity)})`;
      const result = args[0] === '--version' ? shell : delay ? 'setInterval(()=>{},1000)' : `
        const result = ${JSON.stringify(data)};
        const args = JSON.parse(${JSON.stringify(JSON.stringify(args))});
        const respond = () => {
          if (${code} !== 4) {
            process.stdout.write(${JSON.stringify(`HTTP/2.0 ${status} Synthetic\nContent-Type: application/json\r\n\r\n`)});
            process.stdout.write(${responseSize ? `'x'.repeat(${responseSize})` : 'JSON.stringify(result)'});
          }
          process.stderr.write('synthetic untrusted notice');
          process.exitCode = ${code};
        };
        if (args.includes('--input')) {
          let body = '';
          process.stdin.setEncoding('utf8');
          process.stdin.on('data', chunk => body += chunk);
          process.stdin.on('end', () => { result.stdin = body; respond(); });
        } else { respond(); }
      `;
      // DSH Desktop may run these tests under Electron's Node mode. The gh
      // environment must not inherit this, but the synthetic Node child needs it.
      return spawn(process.execPath, ['--eval', result], {
        ...options, cwd: process.cwd(), env: { ...options.env, ELECTRON_RUN_AS_NODE: '1' },
      });
    },
  });
  return { fetch, calls, candidates };
}

test('only known official gh is invoked; credentials, debug, shell and user PATH are not inherited', async () => {
  const { fetch, calls, candidates } = wrapper({ data: meta });
  const repo = await repository({ repo:'sample-owner/relay-data', key: newKey(), fetchImpl: fetch });
  await repo.verify();
  assert.deepEqual(candidates, ['/opt/homebrew/bin/gh']);
  assert.deepEqual(calls.map(call => call.args[0]), ['--version', 'api', 'api']);
  for (const { exe, args, options } of calls) {
    assert.equal(exe, '/opt/homebrew/bin/gh');
    assert.equal(options.shell, false);
    assert.equal(options.env.HOME, '/account');
    assert.equal(options.env.GH_CONFIG_DIR, '/account/cli');
    assert.equal(options.env.GH_HOST, 'github.com');
    assert.equal(options.env.GH_PROMPT_DISABLED, '1');
    assert.equal(options.env.GH_PAGER, '');
    assert.notEqual(options.env.PATH, '/untrusted');
    for (const variable of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GH_DEBUG', 'HTTPS_PROXY']) {
      assert.equal(options.env[variable], undefined);
    }
    if (args[0] === 'api') assert.deepEqual(args.slice(-2), ['--', BASE]);
  }
  await assert.rejects(repository({ repo:'sample-owner/relay-data', key: newKey(), fetchImpl: wrapper({ data: { ...meta, private: false } }).fetch }),
    { code: 'REPO_REFUSED' });
});

test('Windows only probes GitHub CLI executables and rejects nonofficial wrappers', async () => {
  const { fetch, calls, candidates } = wrapper({ platform: 'win32', wrongVersion: true,
    config: { ProgramFiles: 'D:\\Program Files', PATH: 'C:\\node_modules\\.bin' } });
  await assert.rejects(fetch(BASE), { code: 'GH_UNSUPPORTED' });
  assert.deepEqual(candidates, ['D:\\Program Files\\GitHub CLI\\gh.exe', 'C:\\Program Files\\GitHub CLI\\gh.exe']);
  assert.deepEqual(calls.map(({ args }) => args), [['--version'], ['--version']]);

  const noExe = createGhFetch({ platform: 'win32', env: {}, resolveBinary: async () => 'C:\\npm\\gh.cmd',
    spawnImpl() { assert.fail('must not start gh.cmd'); } });
  await assert.rejects(noExe(BASE), { code: 'GH_NOT_FOUND' });
});

test('only name discovery and bounded numeric endpoints can start a process', async () => {
  const { fetch, calls } = wrapper();
  for (const url of [BASE + '/', BASE + '\n', BASE + '/issues', BASE + '/../x', BASE + '/%2E', BASE + '/git/trees/{branch}',
    numericBase + '/git/trees/refs%2Fheads%2Fmain?recursive=1', numericBase + file + '?ref=other', numericBase + file + '#x',
    numericBase + '/git/trees/refs%2Fheads%2F..%2Fx', numericBase + '/git/trees/refs%2Fheads%2Fbranch{owner}',
    numericBase + '/git/trees/refs%2Fheads%2Fmain%252Fsecret', numericBase + '/git/trees/refs%2Fheads%2Fmain\n',
    numericBase + '/git/trees/refs%2Fheads%2F/main', numericBase.replace('123456789', '9007199254740992') + file,
    BASE.replace('api.github.com', 'x.invalid'), BASE.replace('api.github.com', 'api.github.com@x.invalid')]) {
    await assert.rejects(fetch(url), { code: 'GH_REQUEST_REFUSED' });
  }
  for (const options of [{ method: 'DELETE' }, { method: 'GET', body: '{}' }, { method: 'PUT', body: '{}' }]) {
    await assert.rejects(fetch(BASE, options), { code: 'GH_REQUEST_REFUSED' });
  }
  await assert.rejects(fetch(numericBase + file, { method: 'PUT', body: 'x'.repeat(512 * 1024 + 1) }), { code: 'GH_REQUEST_REFUSED' });
  assert.equal(calls.length, 0);
});

test('alternate slug, safe qualified branch and numeric blob are forwarded literally', async () => {
  const { fetch, calls } = wrapper();
  for (const url of ['https://api.github.com/repos/other-owner/log.private', numericBase + '/git/trees/refs%2Fheads%2Frelease%2FA-B.1',
    numericBase + '/git/blobs/' + 'c'.repeat(40)]) {
    assert.equal((await fetch(url)).status, 200);
    assert.deepEqual(calls.at(-1).args.slice(-2), ['--', url]);
  }
});

test('PUT is sent only through stdin and gh HTTP statuses survive an error exit', async () => {
  const { fetch, calls } = wrapper({ status: 201 });
  const body = JSON.stringify({ content: 'synthetic ciphertext' });
  const response = await fetch(numericBase + file, { method: 'PUT', body, headers: { Authorization: 'not forwarded' } });
  assert.ok(response instanceof Response);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { stdin: body });
  assert.equal(calls[1].args.includes(body), false);
  assert.equal(calls[1].args.includes('not forwarded'), false);
  assert.deepEqual(calls[1].args.slice(-4), ['--input', '-', '--', numericBase + file]);
  for (const status of [301, 401, 403, 404, 409, 422, 429, 500]) {
    assert.equal((await wrapper({ status, code: 1 }).fetch(BASE)).status, status);
  }
  await assert.rejects(repository({ repo:'sample-owner/relay-data', key: newKey(), fetchImpl: wrapper({ status: 301, code: 1 }).fetch }), { code: 'REDIRECT_REFUSED' });
  await assert.rejects(repository({ repo:'sample-owner/relay-data', key: newKey(), fetchImpl: wrapper({ code: 4 }).fetch }), { code: 'GH_NOT_AUTHENTICATED' });
});

test('only the two fixed metadata destinations are added to the PUT allowlist', async () => {
  const { fetch, calls } = wrapper({ status: 200 });
  const body = JSON.stringify({ sha: 'a'.repeat(40), content: 'synthetic ciphertext' });
  for (const path of [catalog, outline]) {
    const response = await fetch(numericBase + path, { method: 'PUT', body });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { stdin: body });
    assert.deepEqual(calls.at(-1).args.slice(-2), ['--', numericBase + path]);
  }
  const count = calls.length;
  for (const path of [outline + '?ref=other', catalog + '#x', outline.replace('_outline', '_other'),
    catalog.replace('_catalog', '%5Fcatalog'), outline.replace('/v1/', '/v2/')]) {
    await assert.rejects(fetch(numericBase + path, { method: 'PUT', body }), { code: 'GH_REQUEST_REFUSED' });
  }
  await assert.rejects(fetch(numericBase + catalog), { code: 'GH_REQUEST_REFUSED' });
  assert.equal(calls.length, count);
});

test('stdout limits and cancellation stop the local transport', async () => {
  for (const [url, limit] of [[BASE, 512 * 1024], [numericBase + '/git/trees/refs%2Fheads%2Fmain', 2 * 1024 * 1024]]) {
    await assert.rejects(wrapper({ responseSize: limit + 1 }).fetch(url), { code: 'RESPONSE_LIMIT' });
  }
  const { fetch } = wrapper({ delay: true });
  await assert.rejects(fetch(BASE, { signal: AbortSignal.timeout(500) }), { name: 'TimeoutError' });
});
