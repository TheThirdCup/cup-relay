import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { win32 } from 'node:path';

export const GITHUB_API = 'https://api.github.com';
const REPO = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}\/[a-z0-9_.-]{1,100}(?![\s\S])/i;
const WRITE = /^\/contents\/relay\/handoff\/v1\/(?:[0-9a-f]{32}|_catalog|_outline)\.bin(?![\s\S])/;
const GIT_OBJECT = /^\/git\/(?:trees|blobs)\/[0-9a-f]{40}(?![\s\S])/;
const ROOT_TREE = '/git/trees/refs%2Fheads%2F';
const MAX_BODY = 512 * 1024;
const MAX_HEADERS = 32 * 1024;
const MAX_TREE = 2 * 1024 * 1024;
const MAX_STDERR = 32 * 1024;
const OFFICIAL = /^gh version (\d+\.\d+\.\d+) \(\d{4}-\d{2}-\d{2}\)\r?\nhttps:\/\/github\.com\/cli\/cli\/releases\/tag\/v\1\r?\n?$/;

function failure(code) {
  return Object.assign(new Error(code), { code });
}

// GitHub.com slugs only, not URLs, enterprise hosts, or gh endpoint templates.
export function normalizeHandoffRepo(value) {
  if (typeof value !== 'string' || !REPO.test(value) || /\/(?:\.|\.\.)(?![\s\S])/.test(value)) throw failure('BAD_REPO');
  return value.toLowerCase();
}

export function validHandoffBranch(value) {
  return typeof value === 'string' && value.length <= 255 && value !== 'HEAD' &&
    !value.startsWith('-') && !value.endsWith('.') && !value.includes('..') &&
    value.split('/').every(part => /^[A-Za-z0-9_.-]+(?![\s\S])/.test(part) &&
      !part.startsWith('.') && !part.endsWith('.lock'));
}

function allowedSuffix(url, method, body) {
  if (typeof url !== 'string') return null;
  const discovery = `${GITHUB_API}/repos/`;
  if (url.startsWith(discovery) && method === 'GET' && body === undefined) {
    try { normalizeHandoffRepo(url.slice(discovery.length)); return ''; } catch { return null; }
  }
  const numeric = `${GITHUB_API}/repositories/`;
  if (!url.startsWith(numeric)) return null;
  const [, id, suffix] = /^([1-9][0-9]{0,15})(\/[^\r\n]*)(?![\s\S])/.exec(url.slice(numeric.length)) ?? [];
  if (!Number.isSafeInteger(Number(id))) return null;
  if (method === 'PUT' && typeof body === 'string' && WRITE.test(suffix)) return suffix;
  if (method !== 'GET' || body !== undefined) return null;
  if (GIT_OBJECT.test(suffix)) return suffix;
  if (!suffix.startsWith(ROOT_TREE)) return null;
  const branch = suffix.slice(ROOT_TREE.length).replaceAll('%2F', '/');
  return validHandoffBranch(branch) && encodeURIComponent(branch) === suffix.slice(ROOT_TREE.length) ? suffix : null;
}

function ghEnvironment(platform, source) {
  // Do not copy the parent environment: no token, debug, pager, proxy or
  // arbitrary PATH goes to gh. Keep home/config/keyring lookup available.
  const env = {};
  for (const name of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH',
    'SystemRoot', 'WINDIR', 'TMP', 'TEMP', 'TMPDIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS', 'DISPLAY', 'WAYLAND_DISPLAY', 'GH_CONFIG_DIR']) {
    if (source[name]) env[name] = source[name];
  }
  const systemRoot = env.SystemRoot || 'C:\\Windows';
  return Object.assign(env, {
    PATH: platform === 'win32' ? win32.join(systemRoot, 'System32') : '/usr/bin:/bin:/usr/sbin:/sbin',
    GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1',
    GH_NO_EXTENSION_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false', GH_PAGER: '', PAGER: '', NO_COLOR: '1',
  });
}

function locations(platform, env) {
  if (platform === 'win32') {
    return [...new Set([env.ProgramW6432, env.ProgramFiles, env['ProgramFiles(x86)'], 'C:\\Program Files']
      .filter(path => /^[a-z]:\\/i.test(path ?? ''))
      .map(path => win32.join(path, 'GitHub CLI', 'gh.exe')))];
  }
  return platform === 'darwin'
    ? ['/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/opt/local/bin/gh', '/usr/bin/gh']
    : ['/usr/bin/gh', '/usr/local/bin/gh', '/home/linuxbrew/.linuxbrew/bin/gh'];
}

async function installedBinary(candidate, platform) {
  try {
    const binary = await realpath(candidate);
    if (platform === 'win32' && !/\.exe$/i.test(binary)) return null;
    return (await stat(binary)).isFile() ? binary : null;
  } catch {
    return null;
  }
}

function run(spawnImpl, file, args, { env, cwd, signal, max, body }) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    let child;
    try {
      child = spawnImpl(file, args, { env, cwd, shell: false, windowsHide: true, stdio: [body ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    } catch {
      reject(failure('GH_FAILED'));
      return;
    }
    const chunks = [];
    let size = 0, stderrSize = 0, done = false;
    function stop(error) {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', abort);
      try { child.kill('SIGKILL'); } catch {}
      reject(error);
    }
    function abort() { stop(signal.reason); }
    child.on('error', () => stop(failure('GH_FAILED')));
    child.stdout.on('error', () => stop(failure('GH_FAILED')));
    child.stdout.on('data', bytes => {
      if (done) return;
      size += bytes.length;
      if (size > max) stop(failure('RESPONSE_LIMIT'));
      else chunks.push(bytes);
    });
    child.stderr.on('error', () => stop(failure('GH_FAILED')));
    child.stderr.on('data', bytes => {
      stderrSize += bytes.length;
      if (stderrSize > MAX_STDERR) stop(failure('GH_FAILED'));
    });
    child.on('close', (code, terminated) => {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', abort);
      if (terminated || code === null) reject(failure('GH_FAILED'));
      else resolve({ code, output: Buffer.concat(chunks, size) });
    });
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    if (child.stdin) {
      // A CLI that exits early (e.g. not logged in) can close stdin before
      // reading; the process exit and HTTP envelope are the actual evidence.
      child.stdin.on('error', () => {});
      if (!done) child.stdin.end(body);
    }
  });
}

function httpResponse({ code, output }, cap) {
  if (code === 4) throw failure('GH_NOT_AUTHENTICATED');
  const end = output.indexOf('\r\n\r\n');
  if (end < 0 || end > MAX_HEADERS) throw failure('GH_FAILED');
  // gh emits a Go status line with LF, then CRLF-delimited headers.
  const header = output.subarray(0, end).toString('latin1');
  const status = Number(/^HTTP\/(?:1\.[01]|2(?:\.0)?|3(?:\.0)?) ([2-5][0-9]{2})(?: [^\r\n]*)?(?:\r?\n|$)/.exec(header)?.[1]);
  if (!status || (code !== 0 && (code !== 1 || status < 300))) throw failure('GH_FAILED');
  const bytes = output.subarray(end + 4);
  if (bytes.length > cap) throw failure('RESPONSE_LIMIT');
  // No raw headers (or stderr) leave the wrapper. Store checks the status.
  return new Response([204, 205, 304].includes(status) ? null : bytes, { status });
}

// Dependency seam for offline process-level tests; production only uses ghFetch.
export function createGhFetch({ platform = process.platform, env = process.env, resolveBinary = installedBinary,
  spawnImpl = spawn } = {}) {
  let binary;
  return async function ghFetch(url, { method = 'GET', body, signal } = {}) {
    const suffix = allowedSuffix(url, method, body);
    if (suffix === null) throw failure('GH_REQUEST_REFUSED');
    if (body !== undefined && (!body.length || Buffer.byteLength(body) > MAX_BODY)) throw failure('GH_REQUEST_REFUSED');
    const timeout = AbortSignal.timeout(15000);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const childEnv = ghEnvironment(platform, env);
    const cwd = platform === 'win32' ? childEnv.PATH : '/';
    deadline.throwIfAborted();
    if (!binary) {
      let found = false;
      for (const candidate of locations(platform, env)) {
        deadline.throwIfAborted();
        const file = await resolveBinary(candidate, platform);
        if (!file || (platform === 'win32' && !/\.exe$/i.test(file))) continue;
        found = true;
        try {
          const probe = await run(spawnImpl, file, ['--version'], { env: childEnv, cwd, signal: deadline, max: 4096 });
          if (probe.code === 0 && OFFICIAL.test(probe.output.toString('utf8'))) {
            binary = file;
            break;
          }
        } catch {
          deadline.throwIfAborted();
        }
      }
      if (!binary) throw failure(found ? 'GH_UNSUPPORTED' : 'GH_NOT_FOUND');
    }
    const args = ['api', '--hostname', 'github.com', '--include', '--method', method,
      '--header', 'Accept: application/vnd.github+json', '--header', 'X-GitHub-Api-Version: 2022-11-28',
      '--header', 'User-Agent: CupRelay-Handoff'];
    if (body !== undefined) args.push('--header', 'Content-Type: application/json', '--input', '-');
    // A vetted absolute URL bypasses any locally configured gh api_host value.
    // gh can auto-follow HTTP redirects; it cannot replay a PUT body from stdin.
    args.push('--', url);
    const cap = suffix.startsWith('/git/trees/') ? MAX_TREE : MAX_BODY;
    return httpResponse(await run(spawnImpl, binary, args, { env: childEnv, cwd, signal: deadline, max: cap + MAX_HEADERS + 4, body }), cap);
  };
}

export const ghFetch = createGhFetch();
