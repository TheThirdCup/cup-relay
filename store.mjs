import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { GITHUB_API, ghFetch, normalizeHandoffRepo, validHandoffBranch } from './gh.mjs';

export { normalizeHandoffRepo };

const DIR = 'relay/handoff/v1';
const CATALOG = '_catalog.bin';
const OUTLINE = '_outline.bin';
const MESSAGE = 'Add encrypted handoff';
const MAX_RECORDS = 256;
const INDEX_ATTEMPTS = 4;
const MAX_PLAINTEXT = 256 * 1024;
const MAX_TREE_RESPONSE = 2 * 1024 * 1024;
const MAX_FILE_RESPONSE = 512 * 1024;
const VERSION = 1;
const OVERHEAD = 1 + 12 + 16;
const ID = /^[0-9a-f]{32}(?![\s\S])/;
const SHA = /^[0-9a-f]{40}(?![\s\S])/;
const ENTRY = /^[0-9a-f]{32}\.bin(?![\s\S])/;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function failure(code) {
  return Object.assign(new Error(code), { code });
}

function check(value, code) {
  if (!value) throw failure(code);
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function named(value, re) {
  return typeof value === 'string' && re.test(value);
}

export function newKey() {
  return randomBytes(32).toString('base64url');
}

function parseKey(value) {
  check(named(value, /^[A-Za-z0-9_-]{43}$/), 'KEY_REQUIRED');
  const key = Buffer.from(value, 'base64url');
  check(key.length === 32 && key.toString('base64url') === value, 'KEY_REQUIRED');
  return key;
}

function pathFor(id) {
  return `${DIR}/${id}.bin`;
}

function aad({ id: repoId, branch }, path) {
  return Buffer.from(JSON.stringify(['cup-relay-handoff', VERSION, repoId, branch, path]));
}

function encodeRecord(record) {
  check(object(record), 'BAD_RECORD');
  let plain, snapshot;
  try {
    plain = Buffer.from(JSON.stringify(record, (_, value) => {
      if (value === undefined || typeof value === 'function' || typeof value === 'symbol' ||
          (typeof value === 'number' && !Number.isFinite(value))) throw failure('BAD_RECORD');
      return value;
    }));
    snapshot = JSON.parse(plain.toString('utf8'));
  } catch {
    throw failure('BAD_RECORD');
  }
  check(object(snapshot), 'BAD_RECORD');
  check(plain.length <= MAX_PLAINTEXT, 'RECORD_LIMIT');
  return { plain, snapshot };
}

function seal(key, scope, path, plain) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
  cipher.setAAD(aad(scope, path));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.of(VERSION), nonce, cipher.getAuthTag(), body]);
}

function open(key, scope, path, bytes) {
  check(bytes.length > OVERHEAD && bytes.length <= MAX_PLAINTEXT + OVERHEAD && bytes[0] === VERSION, 'BAD_ENVELOPE');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(1, 13), { authTagLength: 16 });
    decipher.setAAD(aad(scope, path));
    decipher.setAuthTag(bytes.subarray(13, OVERHEAD));
    const record = JSON.parse(utf8.decode(Buffer.concat([decipher.update(bytes.subarray(OVERHEAD)), decipher.final()])));
    check(object(record), 'BAD_RECORD');
    return record;
  } catch {
    throw failure('DECRYPT_FAILED');
  }
}

function decodeFile(file) {
  check(file?.encoding === 'base64' && typeof file.content === 'string' &&
    Number.isSafeInteger(file.size) && file.size > OVERHEAD && file.size <= MAX_PLAINTEXT + OVERHEAD, 'BAD_FILE');
  const content = file.content.replace(/[\r\n]/g, '');
  const bytes = Buffer.from(content, 'base64');
  check(bytes.length === file.size && bytes.toString('base64') === content, 'BAD_FILE');
  return bytes;
}

async function responseJson(response, limit) {
  const reader = response.body?.getReader();
  check(reader, 'BAD_RESPONSE');
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw failure('RESPONSE_LIMIT');
      }
      chunks.push(value);
    }
    return JSON.parse(utf8.decode(Buffer.concat(chunks, size)));
  } catch (error) {
    throw failure(error?.code === 'RESPONSE_LIMIT' ? 'RESPONSE_LIMIT' : 'BAD_RESPONSE');
  } finally {
    reader.releaseLock();
  }
}

const unreadable = new Set(['BAD_RESPONSE', 'RESPONSE_LIMIT', 'BAD_FILE', 'BAD_ENVELOPE', 'DECRYPT_FAILED', 'MISSING_FILE']);
const ghErrors = new Set(['GH_NOT_FOUND', 'GH_UNSUPPORTED', 'GH_NOT_AUTHENTICATED', 'RESPONSE_LIMIT']);

function nonempty(value, max) {
  return typeof value === 'string' && value.length <= max && value.trim().length > 0;
}

function validDate(date) {
  return named(date, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z(?![\s\S])/) && Number.isFinite(Date.parse(date));
}

function metadata(record, id) {
  if (record.id !== id || !nonempty(record.author, 80) || !validDate(record.date) ||
      (record.device !== undefined && !nonempty(record.device, 60))) return null;
  return { id, author: record.author, date: record.date, ...(record.device !== undefined ? { device: record.device } : {}) };
}

function outlineValue(value) {
  check(object(value) && nonempty(value.author, 80) && validDate(value.date) && typeof value.body === 'string', 'BAD_OUTLINE');
  return { body: value.body, author: value.author, date: value.date };
}

function validFile(row) {
  return row.type === 'blob' && row.mode === '100644' && named(row.sha, SHA) && Number.isSafeInteger(row.size) &&
    row.size > OVERHEAD && row.size <= MAX_PLAINTEXT + OVERHEAD;
}

function unpackIndex(saved) {
  check(saved.schema === 1 && Array.isArray(saved.entries) && saved.entries.length <= MAX_RECORDS, 'BAD_INDEX');
  const entries = new Map();
  for (const row of saved.entries) {
    check(object(row) && named(row.id, ID) && named(row.sha, SHA) && !entries.has(row.id), 'BAD_INDEX');
    const entry = metadata(row, row.id);
    check(entry, 'BAD_INDEX');
    entries.set(row.id, { ...entry, sha: row.sha });
  }
  return entries;
}

// `token` must be a dedicated fine-grained PAT, scoped by the user to Contents
// read/write on this one repository. The token's spelling cannot prove its scope.
// `onUnreadable`, if supplied, receives { id, code } once per skipped entry per list.
export async function repository({ repo, token, key,
  fetchImpl = token === undefined ? ghFetch : globalThis.fetch, signal, onUnreadable } = {}) {
  const name = normalizeHandoffRepo(repo);
  const discovery = `${GITHUB_API}/repos/${name}`;
  check(token === undefined || named(token, /^github_pat_[A-Za-z0-9_]{30,240}(?![\s\S])/), 'TOKEN_REQUIRED');
  const secret = parseKey(key);
  check(typeof fetchImpl === 'function' && (onUnreadable === undefined || typeof onUnreadable === 'function'), 'BAD_CONFIG');

  async function request(url, { body, missing = false, limit = MAX_FILE_RESPONSE } = {}) {
    signal?.throwIfAborted();
    const deadline = AbortSignal.timeout(15000);
    const effectiveSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    let response;
    try {
      response = await fetchImpl(url, {
        method: body ? 'PUT' : 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store', signal: effectiveSignal,
        headers: {
          ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }), Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'CupRelay-Handoff',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (token === undefined && ghErrors.has(error?.code)) throw failure(error.code);
      throw failure(body ? 'WRITE_UNKNOWN' : 'NETWORK');
    }
    signal?.throwIfAborted();
    const status = response?.status;
    if (response?.redirected || (status >= 300 && status < 400) || (response?.url && response.url !== url) ||
        status !== (body && body.sha === undefined ? 201 : 200)) {
      if (response?.body) void response.body.cancel().catch(() => {});
      check(!response?.redirected && !(status >= 300 && status < 400) &&
        (!response?.url || response.url === url), 'REDIRECT_REFUSED');
      if (!body && missing && status === 404) return null;
      check(![401, 403, 429].includes(status), 'ACCESS_OR_LIMIT');
      if (body && [409, 422].includes(status)) throw failure('WRITE_CONFLICT');
      throw failure(body ? 'WRITE_UNKNOWN' : 'READ_FAILED');
    }
    try {
      return await responseJson(response, limit);
    } finally {
      signal?.throwIfAborted();
    }
  }

  async function resolveRepo() {
    const meta = await request(discovery);
    check(Number.isSafeInteger(meta?.id) && meta.id > 0 &&
      typeof meta.full_name === 'string' && meta.full_name.toLowerCase() === name &&
      meta.private === true && meta.visibility === 'private' && meta.archived === false && meta.fork === false &&
      validHandoffBranch(meta.default_branch), 'REPO_REFUSED');
    return { id: meta.id, branch: meta.default_branch };
  }

  const scope = await resolveRepo();
  // Use stable numeric routing for all content traffic; never trust URLs from the response.
  const base = `${GITHUB_API}/repositories/${scope.id}`;

  async function validateRepo() {
    const current = await resolveRepo();
    check(current.id === scope.id && current.branch === scope.branch, 'REPO_REFUSED');
  }

  // Non-recursive Git Trees are not paginated. Reject truncation instead of
  // silently reading an incomplete directory (Contents listing caps at 1000).
  async function tree(ref) {
    const value = await request(`${base}/git/trees/${ref}`, { limit: MAX_TREE_RESPONSE });
    check(value?.truncated === false, value?.truncated === true ? 'LIST_LIMIT' : 'BAD_TREE');
    check(Array.isArray(value.tree) && value.tree.every(row => typeof row?.path === 'string'), 'BAD_TREE');
    return value.tree;
  }

  async function directory() {
    let rows = await tree(encodeURIComponent(`refs/heads/${scope.branch}`));
    for (const segment of DIR.split('/')) {
      const matches = rows.filter(row => row.path === segment);
      if (matches.length === 0) return [];
      const [row] = matches;
      check(matches.length === 1 && row.type === 'tree' && row.mode === '040000' && named(row.sha, SHA), 'BAD_TREE');
      rows = await tree(row.sha);
    }
    return rows;
  }

  async function readFile(path, row) {
    check(validFile(row), 'BAD_FILE');
    const blob = await request(`${base}/git/blobs/${row.sha}`, { missing: true });
    check(blob, 'MISSING_FILE');
    check(blob.sha === row.sha && blob.size === row.size, 'BAD_FILE');
    return open(secret, scope, path, decodeFile(blob));
  }

  function quotaCount(rows) {
    return rows.filter(row => row.path !== CATALOG && row.path !== OUTLINE).length;
  }

  function recordRows(rows) {
    check(quotaCount(rows) <= MAX_RECORDS, 'LIST_LIMIT');
    const entries = new Map();
    for (const row of rows) {
      if (!ENTRY.test(row.path)) continue;
      const id = row.path.slice(0, 32);
      check(!entries.has(id), 'BAD_TREE');
      entries.set(id, row);
    }
    return entries;
  }

  function findFile(rows, name) {
    const found = rows.filter(row => row.path === name);
    check(found.length <= 1, 'BAD_TREE');
    return found[0];
  }

  async function get(id) {
    check(named(id, ID), 'BAD_ID');
    await validateRepo();
    const row = findFile(await directory(), `${id}.bin`);
    return row ? readFile(pathFor(id), row) : null;
  }

  async function handoffIds() {
    await validateRepo();
    return [...recordRows(await directory())].filter(([,row])=>validFile(row)).map(([id])=>id);
  }

  async function list() {
    await validateRepo();
    const entries = recordRows(await directory());
    const out = [];
    for (const [id, row] of entries) {
      let record;
      try {
        record = await readFile(pathFor(id), row);
      } catch (error) {
        signal?.throwIfAborted();
        if (!unreadable.has(error?.code)) throw error;
        onUnreadable?.({ id, code: error.code });
        continue;
      }
      out.push(record);
    }
    return out;
  }

  async function readIndex(rows, strict = false) {
    const row = findFile(rows, CATALOG);
    if (!row) return { entries: new Map() };
    try {
      return { revision: row.sha, entries: unpackIndex(await readFile(`${DIR}/${CATALOG}`, row)) };
    } catch (error) {
      signal?.throwIfAborted();
      if (!unreadable.has(error?.code) && error?.code !== 'BAD_INDEX') throw error;
      if (strict) throw failure('INDEX_UNREADABLE');
      return { entries: new Map() };
    }
  }

  async function reconcile(rows, previous, known) {
    const entries = [];
    let skipped = 0;
    for (const [id, row] of rows) {
      const indexed = previous.get(id);
      try {
        check(validFile(row), 'BAD_FILE');
        if (indexed?.sha === row.sha) {
          entries.push(indexed);
          continue;
        }
        const entry = known?.id === id && known.sha === row.sha ? known :
          metadata(await readFile(pathFor(id), row), id);
        check(entry, 'BAD_METADATA');
        entries.push({ ...entry, sha: row.sha });
      } catch (error) {
        signal?.throwIfAborted();
        if (!unreadable.has(error?.code) && error?.code !== 'BAD_METADATA') throw error;
        skipped++;
      }
    }
    entries.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    return { entries, unreadable: skipped };
  }

  async function catalog() {
    await validateRepo();
    const rows = await directory();
    const records = recordRows(rows);
    const index = await readIndex(rows);
    const { entries, unreadable } = await reconcile(records, index.entries);
    return { entries: entries.map(({ sha, ...entry }) => entry), unreadable };
  }

  async function writeFile(path, plain, message, revision) {
    await validateRepo();
    const result = await request(`${base}/contents/${path}`, { body: {
      message, branch: scope.branch, content: seal(secret, scope, path, plain).toString('base64'),
      ...(revision === undefined ? {} : { sha: revision }),
    } });
    check(result?.content?.path === path && named(result?.content?.sha, SHA), 'WRITE_UNKNOWN');
    return result.content.sha;
  }

  async function updateIndex(known) {
    for (let attempt = 0; attempt < INDEX_ATTEMPTS; attempt++) {
      await validateRepo();
      // The manifest and every candidate come from one pinned directory tree.
      const rows = await directory();
      const records = recordRows(rows);
      check(records.get(known.id)?.sha === known.sha, 'INDEX_NOT_VISIBLE');
      const index = await readIndex(rows, true);
      const { entries } = await reconcile(records, index.entries, known);
      if (index.entries.size === entries.length && entries.every(entry => isDeepStrictEqual(index.entries.get(entry.id), entry))) return;
      const { plain } = encodeRecord({ schema: 1, entries });
      try {
        await writeFile(`${DIR}/${CATALOG}`, plain, 'Update encrypted handoff index', index.revision);
        return;
      } catch (error) {
        signal?.throwIfAborted();
        if (error?.code !== 'WRITE_CONFLICT') throw error;
        // Re-read both the catalog revision and records. Never retry a stale payload.
      }
    }
    throw failure('INDEX_CONFLICT');
  }

  async function readOutline() {
    await validateRepo();
    const row = findFile(await directory(), OUTLINE);
    if (!row) return { found: false };
    const value = outlineValue(await readFile(`${DIR}/${OUTLINE}`, row));
    return { found: true, revision: row.sha, ...value };
  }

  async function writeOutline(value, revision) {
    check(revision === null || named(revision, SHA), 'BAD_REVISION');
    const { plain, snapshot } = encodeRecord(outlineValue(value));
    const current = await readOutline();
    check((current.found ? current.revision : null) === revision, 'OUTLINE_CONFLICT');
    let next;
    try {
      next = await writeFile(`${DIR}/${OUTLINE}`, plain, 'Update encrypted handoff outline', revision ?? undefined);
    } catch (error) {
      if (error?.code === 'WRITE_CONFLICT') throw failure('OUTLINE_CONFLICT');
      throw error;
    }
    return { found: true, revision: next, ...snapshot };
  }

  async function put(id, record) {
    check(named(id, ID), 'BAD_ID');
    const { plain, snapshot } = encodeRecord(record);
    const path = pathFor(id), entry = metadata(snapshot, id);

    async function existing(rows) {
      const row = findFile(rows, `${id}.bin`);
      if (!row) return;
      let previous;
      try {
        // Contents JSON can omit inline bytes, and may represent a symlink as a file.
        // Use the same checked regular Git blob as list instead.
        previous = await readFile(path, row);
      } catch (error) {
        signal?.throwIfAborted();
        if (!unreadable.has(error?.code)) throw error;
        throw failure('ID_CONFLICT');
      }
      check(isDeepStrictEqual(previous, snapshot), 'ID_CONFLICT');
      return row.sha;
    }

    await validateRepo();
    const rows = await directory();
    let sha = await existing(rows);
    if (!sha) {
      // Preflight quota is not atomic across independent writers racing at capacity.
      if (quotaCount(rows) >= MAX_RECORDS) {
        sha = await existing(await directory());
        check(sha, 'LIST_LIMIT');
      } else {
        // Authenticate an existing index before adding indexable data with a new key.
        if (entry) await readIndex(rows, true);
        try {
          // No sha: GitHub's Contents API must create, never replace this path.
          sha = await writeFile(path, plain, MESSAGE);
        } catch (error) {
          signal?.throwIfAborted();
          if (!['WRITE_CONFLICT', 'WRITE_UNKNOWN', 'BAD_RESPONSE', 'RESPONSE_LIMIT'].includes(error?.code)) throw error;
          // The other client may have won the create, or our own response got lost.
          await validateRepo();
          sha = await existing(await directory());
          check(sha, error.code === 'WRITE_CONFLICT' ? 'WRITE_CONFLICT' : 'WRITE_UNKNOWN');
        }
      }
    }
    if (entry) await updateIndex({ ...entry, sha });
  }

  return { list, put, catalog, get, handoffIds, readOutline, writeOutline, verify: validateRepo };
}
