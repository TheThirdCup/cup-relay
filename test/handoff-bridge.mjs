import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { HANDOFF_RPC_PATH, registerHandoffBridge } from '../bridge.mjs';
import { createHandoff } from '../service.mjs';
import { newKey } from '../store.mjs';

const DESKTOP_COOKIE = `dsh-desktop-session=${'x'.repeat(43)}`; // fake fixture
const trustedOwner = Object.freeze({principal: {kind: 'owner'}, signal: new AbortController().signal});
const tokenOwner = Object.freeze({principal: {kind: 'owner'}, signal: new AbortController().signal});
const input = {method: 'history', args: {}};
const fallback = options => Object.hasOwn(options, 'raw') ? options.raw : JSON.stringify(options.body ?? input);

function fixture(dispatch) {
  let route;
  let removed = false;
  const calls = [];
  let admissions = 0;
  const dispose = registerHandoffBridge({
    effect(install) {return install();},
    webServer: {register(value) {route = value; return () => {removed = true;};}},
    get(key) { assert.equal(key, 'connection:authentication'); return {
      authenticate({headers}) {
        admissions++;
        assert.deepEqual(Object.keys(headers), ['cookie']);
        return headers.cookie === DESKTOP_COOKIE ? {peer: trustedOwner} : {rejection: 401};
      },
    }; },
  }, async (method, args) => {
    calls.push([method, args]);
    return dispatch ? dispatch(method, args) : {records: ['demo']};
  });
  return {
    route, dispose, calls, get removed() {return removed;}, get admissions() {return admissions;},
    async request(options = {}) {
      const req = Object.assign(Readable.from([Buffer.from(fallback(options))]), {
        method: options.verb ?? 'POST', url: options.url ?? HANDOFF_RPC_PATH,
        socket: {remoteAddress: options.address ?? '127.0.0.1', destroyed: false},
        headers: {'content-type': 'application/json', cookie: DESKTOP_COOKIE, ...options.headers},
      });
      const res = {
        writeHead(status, headers) {this.status = status; this.headers = headers;},
        end(body) {this.body = JSON.parse(body);},
      };
      await route.handler(req, res, Object.hasOwn(options, 'peer') ? options.peer : trustedOwner);
      req.destroy();
      return res;
    },
  };
}

test('the saved key is returned only on confirmed local Desktop reveal, without a write or network', async t => {
  const key=newKey();
  let saved={kind:'grant',payload:{key,settings:{},drafts:[],published:[]}};
  const app=createHandoff({readRecord:async()=>saved,modifyRecord:async()=>assert.fail('credential write')},{repository:async()=>assert.fail('network')});
  t.after(app.dispose);
  const f=fixture(app.dispatch);
  const body={method:'revealKey',args:{confirmed:true}};
  for(const peer of [null,tokenOwner]) {const denied=await f.request({peer,body});assert.equal(denied.status,403);assert.ok(!JSON.stringify(denied.body).includes(key));}
  assert.equal((await f.request({body:{method:'revealKey',args:{}}})).status,400);
  assert.ok(!JSON.stringify((await f.request({body:{method:'status',args:{}}})).body).includes(key));
  const result=await f.request({body});assert.equal(result.headers['Cache-Control'],'no-store');assert.deepEqual(result.body,{ok:true,value:{key}});
  saved=undefined;assert.equal((await f.request({body})).status,400);
});

test('effect owns one exact auth-required, global JSON route', async () => {
  const f = fixture();
  assert.equal(f.route.kind, 'exact');
  assert.equal(f.route.path, '/cup-relay-handoff/rpc');
  assert.equal(f.route.auth, 'required');
  const res = await f.request();
  assert.equal(res.status, 200);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.deepEqual(res.body, {ok: true, value: {records: ['demo']}});
  assert.deepEqual(f.calls, [['history', {}]]);
  f.dispose();
  assert.equal(f.removed, true);
  assert.equal((await f.request()).status, 403);
  assert.equal(f.calls.length, 1);
});

test('rejects unauthenticated, non-owner, alternate owner, revoked, or non-local requests', async () => {
  const f = fixture();
  const revoked = new AbortController(); revoked.abort();
  for (const options of [
    {peer: undefined},
    {peer: {...trustedOwner, principal: {kind: 'guest'}}},
    {peer: {...trustedOwner, signal: revoked.signal}},
    {peer: tokenOwner}, // Same principal kind and claimed private Cookie, different verified peer.
    {address: '192.0.2.101', headers: {'x-forwarded-for': '127.0.0.1'}},
    {headers: {cookie: 'dsh-auth-browser=dummy'}},
    {headers: {cookie: `dsh-desktop-session=${'y'.repeat(43)}`}},
    {headers: {cookie: `${DESKTOP_COOKIE}; ${DESKTOP_COOKIE}`}},
    {headers: {origin: 'http://127.0.0.1'}},
    {headers: {'sec-fetch-site': 'same-origin'}},
  ]) {
    const res = await f.request(options);
    assert.equal(res.status, 403);
    assert.equal(res.body.ok, false);
    assert.equal(res.headers['Cache-Control'], 'no-store');
  }
  assert.equal(f.calls.length, 0);
  assert.equal(f.admissions, 2);
});

test('rejects unknown dispatch names, invalid envelopes and large requests', async () => {
  const f = fixture();
  for (const [options, code] of [
    [{verb: 'GET'}, 405],
    [{url: `${HANDOFF_RPC_PATH}?x=1`}, 400],
    [{headers: {'content-type': 'text/plain'}}, 415],
    [{headers: {'content-encoding': 'gzip'}}, 415],
    [{body: {method: '__proto__', args: {}}}, 400],
    [{body: {method: 'status', args: [], extra: 1}}, 400],
    ...['draft', 'stage', 'discard', 'publish', 'send', 'skipOutline'].map(method=>[{body: {method, args: {}}}, 400]),
    [{raw: Buffer.from([255])}, 400],
    [{headers: {'content-length': '131073'}}, 413],
    [{raw: 'x'.repeat(131073)}, 413],
  ]) assert.equal((await f.request(options)).status, code);
  assert.equal(f.calls.length, 0);
});

test('passes only documented UI operations and their args to the Host', async () => {
  const f = fixture();
  const methods = ['status', 'history', 'openHistory', 'probeHistory', 'check', 'checkAuth', 'newKey', 'revealKey', 'saveSettings','readOutline','publishOutline'];
  const args = {project: 'demo'};
  for (const method of methods) {
    assert.equal((await f.request({body: {method, args}})).status, 200);
  }
  assert.deepEqual(f.calls, methods.map(method => [method, args]));
});

test('does not reflect arbitrary exceptions, nor return values after unloading', async () => {
  const unsafe = fixture(() => {throw new Error('secret credential');});
  const failure = await unsafe.request();
  assert.equal(failure.status, 400);
  assert.equal(failure.body.ok, false);
  assert.doesNotMatch(failure.body.error, /secret credential/);

  const safeMessage = 'GitHub 授权失败。';
  const safe = fixture(() => {throw new Error(safeMessage);});
  assert.deepEqual((await safe.request()).body, {ok: false, error: safeMessage});

  const {promise: started, resolve: start} = Promise.withResolvers();
  const {promise: pending, resolve: finish} = Promise.withResolvers();
  const f = fixture(() => {start(); return pending;});
  const reply = f.request();
  await started;
  f.dispose();
  finish({text: 'plain text'});
  assert.equal((await reply).status, 403);
});
