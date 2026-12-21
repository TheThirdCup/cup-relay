/** Global, Desktop-only entry point for the owner UI (DSH 0.3.0-rc.4). */
export const HANDOFF_RPC_PATH = '/cup-relay-handoff/rpc';

const MAX_REQUEST_BYTES = 128 * 1024;
const METHODS = new Set(['status', 'history', 'openHistory', 'probeHistory', 'check', 'checkAuth', 'newKey', 'revealKey', 'saveSettings','readOutline','publishOutline']);
const DESKTOP_COOKIE = /^dsh-desktop-session=[A-Za-z0-9_-]{43}$/u;
const LOOPBACK = new Set(['127.0.0.1', '::ffff:127.0.0.1', '::1']);
const INVALID = '交接请求格式不正确。';
const TOO_LARGE = '交接请求太大。';
const FORBIDDEN = '续杯交接只允许在本机 DSH 桌面端操作。';
const FAILED = '续杯操作未完成，请核对输入或稍后重试。';

// Only messages known not to contain inputs, credentials, paths or stack traces
// can cross this boundary. Do not forward arbitrary exception messages.
const PUBLIC_ERRORS = new Set([
  '交接记录格式不正确。', '提交号须为十六进制 Git 提交号，未推送请写在未完成中。',
  '最多设置 20 个个人项目。', '项目编号必须唯一，只允许小写英数及连接符。',
  '定时分钟数必须为 0（关闭）或 5 至 1440。', '请先在续杯设置个人项目、专用 GitHub 令牌与共享密钥。',
  '交接密钥格式不对；请使用续杯生成的密钥。', '请使用专供私有交接仓库的 fine-grained GitHub 令牌。',
  '请先设置交接凭据，并手动加入这个个人项目。', '交接历史达到本版读取上限，请检查仓库。',
  '该项目未在本机交接白名单内。', '没有待发布的交接草稿。', '交接草稿不能包含本机密钥或令牌。',
  '请先发布或丢弃受影响的草稿，再更换密钥或移除项目。', '草稿已变更，请重新查看后发布。',
  '草稿已变更，请重新查看后丢弃。',
  '无法解密，请核对共享密钥。', '交接编号冲突，未覆盖。', 'GitHub 授权失败。', '目标仓库校验失败。',
  'GitHub 操作未完成，请检查网络、授权和共享密钥；草稿未丢弃。',
  '请输入 GitHub 项目地址或 owner/repo。', '请先设置共享交接密钥。', '本机已有共享密钥，不会覆盖。',
  '请输入存放交接的 GitHub 私有仓库。', '请先发布或丢弃待发草稿，再更换仓库或密钥。',
  '请选择有效的时区。',
  '请先确认显示共享密钥。',
  '总纲已被更新，请加载最新版本再合并。', '无法读取或保存协作总纲，请检查网络、权限和共享密钥。', '请先读取要编辑的总纲版本。', '总纲不能包含本机密钥或令牌。', '总纲正文为空、过长或含疑似凭据。',
  '这份内容已发布，本机待发草稿保持不变。',
  '请先发布或丢弃待发草稿，再更换密钥。', '请确认这是个人项目，不含公司资料。', '待发草稿达到上限，请先处理已有草稿。',
  'GitHub 授权失败或请求受限。', '目标仓库校验失败；未发送交接。', '找不到官方 GitHub CLI，请安装后登录 GitHub。',
  '当前 gh 不是受支持的官方 GitHub CLI。', '请先在本机用官方 GitHub CLI 登录。',
  ...['署名', '设备名', '已完成', '未完成', '接手第一步', '分支', '提交', '项目名', '交接正文'].flatMap(label => [
    `${label}必须是文字。`, `${label}为空、过长或含疑似凭据。`,
  ]),
]);

function isDesktopOwner(req, peer, authentication) {
  if (peer?.principal?.kind !== 'owner' || peer.signal?.aborted !== false ||
      !LOOPBACK.has(req.socket?.remoteAddress) || req.socket.destroyed) return false;

  // Electron's trusted main process rewrites these headers and injects its
  // private credential. Browser-token and API-token providers ALSO issue owner
  // principals; neither owner, loopback, nor seeing a cookie name proves Desktop.
  if (req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined) return false;
  const cookie = req.headers.cookie;
  if (typeof cookie !== 'string' || !DESKTOP_COOKIE.test(cookie)) return false;
  try {
    // Ask DSH's verifier again with *only* the Desktop credential. Comparing
    // the admitted Peer object (not a caller-supplied ID) ties both admissions.
    return authentication.authenticate({ headers: { cookie }, socket: req.socket }).peer === peer &&
      !peer.signal.aborted;
  } catch {
    return false;
  }
}

function reply(res, status, payload, headers = {}) {
  if (res.destroyed || res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

const failure = (res, status, error, headers) => reply(res, status, { ok: false, error }, headers);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

async function readRequest(req) {
  const contentLength = req.headers['content-length'];
  if (contentLength !== undefined && Number(contentLength) > MAX_REQUEST_BYTES) return { oversized: true };
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.byteLength;
    if (bytes > MAX_REQUEST_BYTES) return { oversized: true };
    chunks.push(chunk);
  }
  const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
  if (!object(body) || Object.keys(body).length !== 2 || !Object.hasOwn(body, 'method') ||
      !Object.hasOwn(body, 'args') || !METHODS.has(body.method) || !object(body.args)) return {};
  return { body };
}

/** Requires `webServer` and `connection.authentication` in the Host inject list. */
export function registerHandoffBridge(ctx, dispatch) {
  if (typeof dispatch !== 'function') throw new TypeError('handoff dispatcher is required');
  const authentication = ctx['connection.authentication'];
  if (typeof authentication?.authenticate !== 'function') throw new TypeError('DSH authentication service is required');
  return ctx.effect(() => {
    let active = true;
    const unregister = ctx.webServer.register({
      kind: 'exact', path: HANDOFF_RPC_PATH, auth: 'required',
      async handler(req, res, peer) {
        if (!active || !isDesktopOwner(req, peer, authentication)) return failure(res, 403, FORBIDDEN);
        if (req.method !== 'POST') return failure(res, 405, '交接接口只接受 POST。', { Allow: 'POST' });
        if (req.url !== HANDOFF_RPC_PATH) return failure(res, 400, INVALID);
        if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(req.headers['content-type'] ?? '') ||
            req.headers['content-encoding'] !== undefined) return failure(res, 415, INVALID);
        let request;
        try { request = await readRequest(req); } catch { return failure(res, 400, INVALID); }
        if (request.oversized) {
          res.shouldKeepAlive = false;
          return failure(res, 413, TOO_LARGE);
        }
        if (!request.body) return failure(res, 400, INVALID);
        if (res.destroyed) return;
        if (!active || peer.signal.aborted) return failure(res, 403, FORBIDDEN);
        const { method, args } = request.body;
        try {
          const value = await dispatch(method, args);
          if (!active || peer.signal.aborted) return failure(res, 403, FORBIDDEN);
          return reply(res, 200, { ok: true, value: value ?? null });
        } catch (error) {
          if (!active || peer.signal.aborted) return failure(res, 403, FORBIDDEN);
          return failure(res, 400, PUBLIC_ERRORS.has(error?.message) ? error.message : FAILED);
        }
      },
    });
    return () => { active = false; unregister(); };
  }, 'cup-relay: Desktop handoff RPC');
}
