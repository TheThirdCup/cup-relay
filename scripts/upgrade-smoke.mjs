import assert from 'node:assert/strict';
import { HANDOFF_RPC_PATH } from '../bridge.mjs';

const input = process.argv[2];
if (!input) throw new Error('Usage: npm run smoke:upgrade -- http://127.0.0.1:<DSH-port>');
const origin = new URL(input);
assert.equal(origin.protocol, 'http:', 'Expected a local DSH HTTP address');
assert.ok(['127.0.0.1', '[::1]'].includes(origin.hostname), 'Only loopback addresses are allowed');
assert.ok(origin.port && origin.pathname === '/' && !origin.search && !origin.hash &&
  !origin.username && !origin.password, 'Pass only the DSH origin and port, without credentials');

const response = await fetch(new URL(HANDOFF_RPC_PATH, origin), {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ method: 'status', args: {} }),
  redirect: 'error',
  signal: AbortSignal.timeout(5000),
});
await response.body?.cancel();
assert.ok([401, 403].includes(response.status), `Expected unauthenticated request to be denied; got HTTP ${response.status}`);
console.log(`Unauthenticated loopback request denied (HTTP ${response.status}).`);
console.log('Still required: confirm the bundle is active, then open history from DSH Desktop and check recent handoffs. Do not send a test handoff.');
