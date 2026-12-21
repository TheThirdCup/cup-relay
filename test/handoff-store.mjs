import assert from 'node:assert/strict';
import { createCipheriv, createHash } from 'node:crypto';
import { test } from 'node:test';
import { newKey, repository } from '../store.mjs';

const DIR = 'relay/handoff/v1';
const TOKEN = `github_pat_${'x'.repeat(40)}`;
const META = { id: 123456789, full_name: 'sample-owner/relay-data', private: true, visibility: 'private',
  default_branch: 'main', owner: { type: 'User' }, archived: false, fork: false };
const first = 'a'.repeat(32), second = 'b'.repeat(32), third = 'c'.repeat(32);
const sha = digit => digit.repeat(40);
const path = id => `${DIR}/${id}.bin`;
const payload = { title: 'Synthetic private clue: 雾', body: ['handoff', 1, true] };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const missing = () => json({}, 404);
const tree = name => ({ path: name, mode: '040000', type: 'tree' });
const shaOf = data => createHash('sha1').update(data).digest('hex');

function stub() {
  const files = new Map(), seen = [], writes = [], trees = new Map();
  const state = { meta: META, repo: META.full_name, repoId: META.id, files, seen, writes, extraRows: [], next: undefined, treeTruncated: false };
  state.fetchImpl = async (url, options) => {
    const discovery = `https://api.github.com/repos/${state.repo.toLowerCase()}`;
    const base = `https://api.github.com/repositories/${state.repoId}`;
    assert.ok(url === discovery || url.startsWith(`${base}/`));
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers.Authorization, `Bearer ${TOKEN}`);
    assert.ok(options.signal instanceof AbortSignal);
    const suffix = url === discovery ? '' : url.slice(base.length);
    seen.push(`${options.method} ${suffix}`);
    if (state.next) {
      const override = await state.next(suffix, options);
      if (override !== undefined) return override;
    }
    if (suffix === '') return json(state.meta);
    if (suffix.startsWith('/git/trees/')) {
      const ref = suffix.slice('/git/trees/'.length);
      if (ref === encodeURIComponent(`refs/heads/${state.meta.default_branch}`)) {
        let rows = [...Array.from(files, ([id, data]) => ({
          path: `${id}.bin`, mode: '100644', type: 'blob', sha: shaOf(data), size: data.length,
        })), ...state.extraRows];
        if (rows.length) {
          for (const name of ['v1', 'handoff', 'relay']) {
            const frozen = JSON.stringify(rows), revision = shaOf(frozen);
            trees.set(revision, JSON.parse(frozen));
            rows = [{ ...tree(name), sha: revision }];
          }
        }
        return json({ tree: rows, truncated: state.treeTruncated });
      }
      assert.ok(trees.has(ref));
      return json({ tree: trees.get(ref), truncated: state.treeTruncated });
    }
    if (suffix.startsWith('/git/blobs/')) {
      const ref = suffix.slice('/git/blobs/'.length);
      const bytes = [...files.values()].find(value => shaOf(value) === ref);
      return bytes ? json({ sha: ref, encoding: 'base64', size: bytes.length, content: bytes.toString('base64') }) : missing();
    }
    const target = new URL(url);
    const entry = /\/contents\/relay\/handoff\/v1\/([0-9a-f]{32}|_catalog|_outline)\.bin$/.exec(target.pathname);
    assert.ok(entry, suffix);
    const id = entry[1];
    assert.equal(options.method, 'PUT');
    assert.equal(target.search, '');
    const body = JSON.parse(options.body);
    const replacing = Object.hasOwn(body, 'sha');
    assert.deepEqual(Object.keys(body).sort(), ['branch', 'content', 'message', ...(replacing ? ['sha'] : [])]);
    assert.equal(body.branch, state.meta.default_branch);
    assert.equal(body.message, id === '_catalog' ? 'Update encrypted handoff index' :
      id === '_outline' ? 'Update encrypted handoff outline' : 'Add encrypted handoff');
    writes.push({ id, body });
    const previous = files.get(id);
    if ((replacing && (!previous || shaOf(previous) !== body.sha)) || (!replacing && previous)) return json({}, 422);
    if (replacing) assert.ok(id === '_catalog' || id === '_outline');
    const bytes = Buffer.from(body.content, 'base64');
    files.set(id, bytes);
    return json({ content: { path: path(id), sha: shaOf(bytes) } }, replacing ? 200 : 201);
  };
  return state;
}

function connect(st, key = newKey(), extra = {}) {
  return repository({ repo:'sample-owner/relay-data', token: TOKEN, key, fetchImpl: st.fetchImpl, ...extra });
}

test('newKey generates canonical, independent 32-byte base64url keys', () => {
  const a = newKey(), b = newKey();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(a, 'base64url').length, 32);
  assert.equal(Buffer.from(a, 'base64url').toString('base64url'), a);
  assert.notEqual(a, b);
});

test('repository metadata and explicit credentials must match before content operations', async () => {
  for (const change of [
    { id: 0 }, { private: false }, { visibility: 'internal' }, { full_name: 'another/private' },
    { default_branch: 'main?recursive=1' }, { archived: true }, { fork: true },
  ]) {
    const st = stub();
    st.meta = { ...META, ...change };
    await assert.rejects(connect(st), { code: 'REPO_REFUSED' });
    assert.deepEqual(st.seen, ['GET ']);
  }
  const st = stub();
  await assert.rejects(connect(st, `${newKey()}=`), { code: 'KEY_REQUIRED' });
  await assert.rejects(connect(st, newKey(), { token: 'unrelated' }), { code: 'TOKEN_REQUIRED' });
  await assert.rejects(connect(st, newKey(), { token: `${TOKEN}\n` }), { code: 'TOKEN_REQUIRED' });
  assert.deepEqual(st.seen, []);
  const repo = await connect(st);
  st.meta = { ...META, private: false };
  await assert.rejects(repo.put(first, payload), { code: 'REPO_REFUSED' });
  await assert.rejects(repo.list(), { code: 'REPO_REFUSED' });
  assert.deepEqual(st.seen, ['GET ', 'GET ', 'GET ']);
});

test('strict custom repo discovery binds ID, branch and Git object access', async () => {
  const st = stub(), key = newKey();
  for (const repo of [null, '', ' next/repo', 'next/repo\n', 'https://github.com/next/repo', 'next/repo?x',
    'next/repo#x', 'next/repo/extra', 'n--ext/repo', 'next/..', 'next/.', 'next/%2e', 'next\\repo', 'next/repo{a}']) {
    await assert.rejects(connect(st, key, { repo }), { code: 'BAD_REPO' });
  }
  assert.deepEqual(st.seen, []);
  st.repo = 'Next/Private.repo';
  st.repoId = 42;
  const custom = { ...META, id: st.repoId, full_name: st.repo, default_branch: 'release/Dec-21', owner: { type: 'Organization' } };
  for (const change of [{ id: 0 }, { id: 2 ** 53 }, { id: '42' }, { full_name: 'other/repo' }, { default_branch: '../x' },
    { default_branch: 'x%2Fy' }, { default_branch: 'main\n' }, { default_branch: 'x{owner}' }, { default_branch: 'HEAD' }]) {
    st.meta = { ...custom, ...change };
    await assert.rejects(connect(st, key, { repo: st.repo }), { code: 'REPO_REFUSED' });
  }
  st.meta = custom;
  const repo = await connect(st, key, { repo: 'NEXT/private.REPO' });
  await repo.put(first, payload);
  assert.equal(st.writes[0].body.branch, 'release/Dec-21');
  assert.ok(st.seen.includes('GET /git/trees/refs%2Fheads%2Frelease%2FDec-21'));
  assert.deepEqual(await repo.list(), [payload]);
  for (const change of [{ id: 43 }, { default_branch: 'next' }]) {
    st.meta = { ...custom, ...change };
    const before = st.seen.length;
    await assert.rejects(repo.list(), { code: 'REPO_REFUSED' });
    await assert.rejects(repo.put(second, payload), { code: 'REPO_REFUSED' });
    assert.deepEqual(st.seen.slice(before), ['GET ', 'GET ']);
  }
  const issues = [];
  for (const change of [{ id: 43 }, { default_branch: 'next' }]) {
    st.meta = { ...custom, ...change };
    st.repoId = st.meta.id;
    assert.deepEqual(await (await connect(st, key, { repo: st.repo, onUnreadable: event => issues.push(event) })).list(), []);
  }
  assert.deepEqual(issues, [1, 2].map(() => ({ id: first, code: 'DECRYPT_FAILED' })));
});

test('legacy main ciphertext is readable and an equal retry uses the bounded blob path', async () => {
  const st = stub(), key = newKey();
  const nonce = Buffer.alloc(12, 42);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), nonce, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(JSON.stringify(['cup-relay-handoff', 1, 123456789, 'main', path(first)])));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
  st.files.set(first, Buffer.concat([Buffer.of(1), nonce, cipher.getAuthTag(), encrypted]));
  st.next = suffix => suffix.startsWith('/contents/') ? json({ type: 'file', encoding: 'none', content: '' }) : undefined;
  const repo = await connect(st, key);
  assert.deepEqual(await repo.list(), [payload]);
  await repo.put(first, payload);
  assert.ok(st.seen.some(value => value.startsWith('GET /git/blobs/')));
  assert.ok(st.seen.every(value => !value.includes('/contents/')));
  assert.equal(st.writes.length, 0);
});

test('empty private tree, encrypted roundtrip, no metadata leak in request, no overwrite', async () => {
  const st = stub(), key = newKey(), repo = await connect(st, key);
  assert.deepEqual(await repo.list(), []);
  await repo.put(first, payload);
  await repo.put(second, payload);
  assert.equal(st.writes.length, 2);
  const firstBytes = st.files.get(first), secondBytes = st.files.get(second);
  assert.equal(firstBytes[0], 1);
  for (const bytes of [firstBytes, secondBytes]) assert.equal(bytes.includes(Buffer.from(payload.title)), false);
  assert.notDeepEqual(firstBytes.subarray(1, 13), secondBytes.subarray(1, 13));
  assert.equal(JSON.stringify(st.writes).includes(payload.title), false);
  assert.equal(JSON.stringify(st.writes).includes(key), false);
  assert.equal(JSON.stringify(st.writes).includes(TOKEN), false);
  assert.deepEqual(await (await connect(st, key)).list(), [payload, payload]);
  await repo.put(first, { body: payload.body, title: payload.title });
  await assert.rejects(repo.put(first, { ...payload, other: 'different' }), { code: 'ID_CONFLICT' });
  assert.equal(st.writes.length, 2);
  assert.deepEqual(st.files.get(first), firstBytes);
});

test('unreadable records are isolated and reports contain only opaque IDs and error codes', async () => {
  const st = stub(), key = newKey(), issues = [], repo = await connect(st, key, { onUnreadable: event => issues.push(event) });
  await repo.put(first, payload);
  await repo.put(second, { body: 'synthetic' });
  st.files.set(third, st.files.get(first)); // same valid ciphertext, different path (AAD must reject it)
  const wrongKey = await connect(st, newKey(), { onUnreadable: event => issues.push(event) });
  assert.deepEqual(await wrongKey.list(), []);
  assert.deepEqual(issues.splice(0), [first, second, third].map(id => ({ id, code: 'DECRYPT_FAILED' })));
  const bad = Buffer.from(st.files.get(second));
  bad[bad.length - 1] ^= 1;
  st.files.set(second, bad);
  const bogus = 'd'.repeat(32);
  st.extraRows.push({ path: `${bogus}.bin`, type: 'blob', mode: '120000', sha: sha('a'), size: 64 }, { path: 'README.md' });
  assert.deepEqual(await repo.list(), [payload]);
  assert.deepEqual(issues, [{ id: second, code: 'DECRYPT_FAILED' }, { id: third, code: 'DECRYPT_FAILED' }, { id: bogus, code: 'BAD_FILE' }]);
  await assert.rejects(repo.put(second, { body: 'synthetic' }), { code: 'ID_CONFLICT' });
});

test('concurrent create and lost response recover by verifying original plaintext', async () => {
  const st = stub(), key = newKey(), repo = await connect(st, key), other = await connect(st, key);
  await Promise.all([repo.put(first, payload), other.put(first, payload)]);
  const conflicts = await Promise.allSettled([repo.put(second, { a: 1 }), other.put(second, { a: 2 })]);
  assert.equal(conflicts.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(conflicts.find(result => result.status === 'rejected').reason.code, 'ID_CONFLICT');
  st.next = (suffix, options) => {
    if (options.method !== 'PUT') return;
    st.files.set(third, Buffer.from(JSON.parse(options.body).content, 'base64'));
    throw new Error('Lost synthetic response');
  };
  await repo.put(third, payload);
  assert.equal(st.files.size, 3);
  assert.equal((await repo.list()).length, 3);
});

test('a missing blob is reported individually but access failures are not mistaken for an empty list', async () => {
  const st = stub(), issues = [], repo = await connect(st, newKey(), { onUnreadable: event => issues.push(event) });
  await repo.put(first, payload);
  const blob = `/git/blobs/${shaOf(st.files.get(first))}`;
  st.next = suffix => suffix === blob ? missing() : undefined;
  assert.deepEqual(await repo.list(), []);
  assert.deepEqual(issues.splice(0), [{ id: first, code: 'MISSING_FILE' }]);
  st.next = suffix => suffix === blob ? json({}, 403) : undefined;
  await assert.rejects(repo.list(), { code: 'ACCESS_OR_LIMIT' });
  assert.deepEqual(issues, []);
});

test('bounded listings, body limit, cancellation, bad inputs and redirect fail closed', async () => {
  const st = stub(), controller = new AbortController();
  const repo = await connect(st, newKey(), { signal: controller.signal });
  const calls = st.seen.length;
  await assert.rejects(repo.put(`${first}/../`, payload), { code: 'BAD_ID' });
  await assert.rejects(repo.put(`${first}\n`, payload), { code: 'BAD_ID' });
  await assert.rejects(repo.put(first, { bad: undefined }), { code: 'BAD_RECORD' });
  await assert.rejects(repo.put(first, { text: 'z'.repeat(256 * 1024) }), { code: 'RECORD_LIMIT' });
  assert.equal(st.seen.length, calls);
  await repo.put(first, payload);
  st.extraRows = Array.from({ length: 255 }, (_, i) => ({ path: `unused_${i}` }));
  assert.deepEqual(await repo.list(), [payload]);
  await repo.put(first, payload);
  await assert.rejects(repo.put(second, payload), { code: 'LIST_LIMIT' });
  assert.equal(st.writes.length, 1);
  st.extraRows.push({ path: 'one_too_many' });
  await assert.rejects(repo.list(), { code: 'LIST_LIMIT' });
  st.treeTruncated = true;
  await assert.rejects(repo.list(), { code: 'LIST_LIMIT' });
  st.next = suffix => suffix.startsWith('/git/trees/') ? new Response('z'.repeat(2 * 1024 * 1024 + 1)) : undefined;
  await assert.rejects(repo.list(), { code: 'RESPONSE_LIMIT' });
  st.next = () => Response.redirect('https://example.invalid', 302);
  await assert.rejects(repo.list(), { code: 'REDIRECT_REFUSED' });
  controller.abort();
  const before = st.seen.length;
  await assert.rejects(repo.list(), { name: 'AbortError' });
  assert.equal(st.seen.length, before);
});

const info = (id, date = '2026-12-21T00:00:00.000Z') => ({ id, author: '测试署名', date });
function withBody(meta, body = '合成正文') { return { ...meta, body }; }
function legacy(st, key, item, id = item.id) {
  const nonce = Buffer.alloc(12, id.charCodeAt(0));
  // A fresh nonce per fixture encryption, even when testing replacement of a given path.
  nonce.writeUInt32BE(legacyNonce++);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), nonce, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(JSON.stringify(['cup-relay-handoff', 1, st.meta.id, st.meta.default_branch, path(id)])));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(item)), cipher.final()]);
  st.files.set(id, Buffer.concat([Buffer.of(1), nonce, cipher.getAuthTag(), encrypted]));
}
let legacyNonce = 0;
const blobs = (state, offset) => state.seen.slice(offset).filter(entry => entry.startsWith('GET /git/blobs/'));
const blobOf = (state, id) => `GET /git/blobs/${shaOf(state.files.get(id))}`;

test('catalog is encrypted metadata only; get downloads one requested body and list stays compatible', async () => {
  const st = stub(), key = newKey(), repo = await connect(st, key);
  const a = info(first), b = { ...info(second, '2026-12-22T00:00:00.000Z'), device: '合成设备' };
  await repo.put(first, withBody(a));
  await repo.put(second, withBody(b));
  assert.deepEqual(st.writes.map(w => w.id), [first, '_catalog', second, '_catalog']);
  assert.ok(st.writes[3].body.sha);
  const bytes = st.files.get('_catalog');
  for (const value of [a.author, a.date, b.device, withBody(a).body]) assert.equal(bytes.includes(Buffer.from(value)), false);
  let offset = st.seen.length;
  assert.deepEqual(await repo.catalog(), { entries: [b, a], unreadable: 0 });
  assert.deepEqual(blobs(st, offset), [blobOf(st, '_catalog')]);
  offset = st.seen.length;
  assert.deepEqual(await repo.get(first), withBody(a));
  assert.deepEqual(blobs(st, offset), [blobOf(st, first)]);
  offset = st.seen.length;
  assert.equal(await repo.get(third), null);
  assert.deepEqual(blobs(st, offset), []);
  assert.deepEqual(await repo.list(), [withBody(a), withBody(b)]);
});

test('missing or stale catalog reconciles legacy records by exact path and SHA without remote writes', async () => {
  const st = stub(), key = newKey(), repo = await connect(st, key);
  const a = info(first), b = info(second), c = info(third);
  legacy(st, key, withBody(a));
  assert.deepEqual(await repo.catalog(), { entries: [a], unreadable: 0 });
  assert.equal(st.writes.length, 0);
  await repo.put(second, withBody(b));
  legacy(st, key, withBody(c));
  let offset = st.seen.length;
  assert.deepEqual(await repo.catalog(), { entries: [a, b, c], unreadable: 0 });
  assert.deepEqual(blobs(st, offset), [blobOf(st, '_catalog'), blobOf(st, third)]);
  st.files.delete(third);
  const updated = { ...b, author: '更新' };
  legacy(st, key, withBody(updated)); // Same path and number of entries; SHA alone changes.
  offset = st.seen.length;
  assert.deepEqual(await repo.catalog(), { entries: [a, updated], unreadable: 0 });
  assert.deepEqual(blobs(st, offset), [blobOf(st, '_catalog'), blobOf(st, second)]);
  assert.equal(st.writes.length, 2);
  st.files.set(second, st.files.get(first)); // copied ciphertext authenticates only at its original path
  assert.deepEqual(await repo.catalog(), { entries: [a], unreadable: 1 });
  const wrong = await connect(st, newKey());
  assert.deepEqual(await wrong.catalog(), { entries: [], unreadable: 2 });
  await assert.rejects(wrong.put(third, withBody(c)), { code: 'INDEX_UNREADABLE' });
  assert.equal(st.writes.length, 2);
});

test('the check after a direct legacy write sees it without waiting for the catalog writer', async () => {
  const st = stub(), key = newKey(), repo = await connect(st, key);
  const a = info(first), b = info(second);
  await repo.put(first, withBody(a));
  let changed = false;
  st.next = suffix => {
    if (!changed && /^\/git\/trees\/[0-9a-f]{40}$/.test(suffix)) {
      changed = true;
      legacy(st, key, withBody(b));
    }
  };
  // A commit after the read's root lookup cannot be part of that snapshot.
  assert.deepEqual(await repo.catalog(), { entries: [a], unreadable: 0 });
  assert.equal(changed, true);
  assert.deepEqual(await repo.catalog(), { entries: [a, b], unreadable: 0 });
  assert.deepEqual(st.writes.map(w => w.id), [first, '_catalog']);
});

test('catalog CAS races preserve concurrent records and explicitly report exhausted CAS without hiding a saved record', async () => {
  const st = stub(), key = newKey(), repo = await connect(st, key), other = await connect(st, key);
  const a = info(first), b = info(second), c = info(third);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let attempts = 0;
  st.next = async suffix => {
    if (!suffix.endsWith('/_catalog.bin') || ++attempts > 2) return;
    if (attempts === 2) release();
    await gate;
  };
  await Promise.all([repo.put(first, withBody(a)), other.put(second, withBody(b))]);
  assert.equal(attempts, 2);
  assert.deepEqual(st.writes.filter(w => w.id === '_catalog').map(w => w.body.sha), [undefined, undefined]);
  assert.deepEqual(await repo.catalog(), { entries: [a, b], unreadable: 0 });
  let conflicts = 0;
  st.next = suffix => {
    if (!suffix.endsWith('/_catalog.bin')) return;
    conflicts++;
    return json({}, 409);
  };
  await assert.rejects(repo.put(third, withBody(c)), { code: 'INDEX_CONFLICT' });
  assert.equal(conflicts, 4);
  assert.deepEqual(await repo.catalog(), { entries: [a, b, c], unreadable: 0 });
  st.next = undefined;
  const recordWrites = st.writes.filter(w => w.id === third).length;
  await repo.put(third, withBody(c));
  assert.equal(st.writes.filter(w => w.id === third).length, recordWrites);
  const offset = st.seen.length;
  assert.deepEqual(await repo.catalog(), { entries: [a, b, c], unreadable: 0 });
  assert.deepEqual(blobs(st, offset), [blobOf(st, '_catalog')]);
});

test('outline revisions use encrypted create and compare-and-swap, separating missing, wrong key, and permission', async () => {
  const st = stub(), key = newKey(), repo = await connect(st, key), other = await connect(st, key);
  const { id, ...meta } = info(first), value = withBody(meta, '合成大纲');
  assert.deepEqual(await repo.readOutline(), { found: false });
  await assert.rejects(repo.writeOutline(value), { code: 'BAD_REVISION' });
  await assert.rejects(repo.writeOutline(value, sha('a')), { code: 'OUTLINE_CONFLICT' });
  const saved = await repo.writeOutline(value, null);
  assert.deepEqual(await other.readOutline(), { found: true, revision: saved.revision, ...value });
  assert.equal(st.files.get('_outline').includes(Buffer.from(value.body)), false);
  assert.equal(st.files.get('_outline').includes(Buffer.from(value.author)), false);
  assert.equal(st.writes[0].body.sha, undefined);
  const wrong = await connect(st, newKey());
  await assert.rejects(wrong.readOutline(), { code: 'DECRYPT_FAILED' });
  await assert.rejects(wrong.writeOutline(value, saved.revision), { code: 'DECRYPT_FAILED' });
  await assert.rejects(repo.writeOutline(value, null), { code: 'OUTLINE_CONFLICT' });
  const [a, b] = await Promise.allSettled([repo.writeOutline(withBody(meta, '甲'), saved.revision),
    other.writeOutline(withBody(meta, '乙'), saved.revision)]);
  assert.deepEqual([a.status, b.status].sort(), ['fulfilled', 'rejected']);
  assert.equal([a, b].find(item => item.status === 'rejected').reason.code, 'OUTLINE_CONFLICT');
  const updated = [a, b].find(item => item.status === 'fulfilled').value;
  assert.equal(st.writes[1].body.sha, saved.revision);
  assert.notEqual(updated.revision, saved.revision);
  assert.deepEqual(await repo.readOutline(), updated);
  assert.deepEqual(await repo.catalog(), { entries: [], unreadable: 0 });
  const blob = blobOf(st, '_outline').slice(4);
  st.next = suffix => suffix === blob ? json({}, 403) : undefined;
  await assert.rejects(repo.readOutline(), { code: 'ACCESS_OR_LIMIT' });
  st.next = suffix => suffix === blob ? missing() : undefined;
  await assert.rejects(repo.readOutline(), { code: 'MISSING_FILE' });
});
