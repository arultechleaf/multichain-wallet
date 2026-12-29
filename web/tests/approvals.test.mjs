import test from 'node:test';
import assert from 'node:assert/strict';
const core = await import('../.test-build/approvals-core.js');
const OWNER = '0x1111111111111111111111111111111111111111';
const SPENDER = '0x2222222222222222222222222222222222222222';
const TOKEN = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const topic = (a) => '0x' + a.slice(2).toLowerCase().padStart(64, '0');
const word = (v) => '0x' + v.toString(16).padStart(64, '0');

test('decodes ERC-20 Approval log', () => {
  const d = core.decodeApprovalLog({ address: TOKEN, topics: [core.APPROVAL_TOPIC, topic(OWNER), topic(SPENDER)], data: word(1000000n) });
  assert.equal(d.owner, OWNER); assert.equal(d.spender, SPENDER);
  assert.equal(d.token, TOKEN.toLowerCase()); assert.equal(d.allowance, 1000000n);
});
test('rejects malformed / wrong-topic logs', () => {
  assert.equal(core.decodeApprovalLog({ address: TOKEN, topics: [core.APPROVAL_FOR_ALL_TOPIC, topic(OWNER), topic(SPENDER)], data: word(1n) }), null);
  assert.equal(core.decodeApprovalLog({ address: 'nope', topics: [core.APPROVAL_TOPIC, topic(OWNER), topic(SPENDER)], data: word(1n) }), null);
  assert.equal(core.decodeApprovalLog({ address: TOKEN, topics: [core.APPROVAL_TOPIC, topic(OWNER)], data: word(1n) }), null);
});
test('decodes ApprovalForAll log', () => {
  const d = core.decodeApprovalForAllLog({ address: TOKEN, topics: [core.APPROVAL_FOR_ALL_TOPIC, topic(OWNER), topic(SPENDER)], data: word(1n) });
  assert.equal(d.operator, SPENDER); assert.equal(d.approved, true);
});
test('revoke calldata sets allowance / approval to zero for exact spender', () => {
  assert.equal(core.encodeRevokeErc20(SPENDER), '0x095ea7b3' + SPENDER.slice(2).padStart(64, '0') + '0'.repeat(64));
  assert.equal(core.encodeRevokeNft(SPENDER), '0xa22cb465' + SPENDER.slice(2).padStart(64, '0') + '0'.repeat(64));
  assert.throws(() => core.encodeRevokeErc20('0x123'));
});
test('unlimited detection and formatting', () => {
  assert.equal(core.isUnlimitedAllowance((1n << 256n) - 1n), true);
  assert.equal(core.isUnlimitedAllowance(1000000n), false);
  assert.equal(core.formatAllowance((1n << 256n) - 1n, 6), 'Unlimited');
  assert.equal(core.formatAllowance(1500000n, 6), '1.5');
  assert.equal(core.formatAllowance(1000000n, 6), '1');
});
test('validateRevokeTarget enforces chain/token/spender/account', () => {
  const ok = core.validateRevokeTarget({ chainId: 1, token: TOKEN, spender: SPENDER, account: OWNER }, 1);
  assert.equal(ok.spender, SPENDER);
  assert.throws(() => core.validateRevokeTarget({ chainId: 137, token: TOKEN, spender: SPENDER, account: OWNER }, 1), /Chain mismatch/);
  assert.throws(() => core.validateRevokeTarget({ chainId: 1, token: core.ZERO_ADDRESS, spender: SPENDER, account: OWNER }, 1));
  assert.throws(() => core.validateRevokeTarget({ chainId: 1, token: TOKEN, spender: OWNER, account: OWNER }, 1));
  assert.throws(() => core.validateRevokeTarget({ chainId: 1, token: TOKEN, spender: 'bad', account: OWNER }, 1));
});
