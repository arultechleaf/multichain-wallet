import { test } from 'node:test';
import assert from 'node:assert/strict';
const risk = await import('../.test-build-security/txRisk.js');
const A = '0x1111111111111111111111111111111111111111';
const B = '0x2222222222222222222222222222222222222222';
const pad = (addr) => addr.slice(2).padStart(64, '0');
const uint = (n) => n.toString(16).padStart(64, '0');
test('unlimited approve is red, exact approve is yellow, revoke is green', () => {
  const unlimited = '0x095ea7b3' + pad(B) + 'f'.repeat(64);
  assert.equal(risk.assessTxRisk({ to: A, data: unlimited }).level, 'red');
  const exact = '0x095ea7b3' + pad(B) + uint(1000n);
  assert.equal(risk.assessTxRisk({ to: A, data: exact, simulation: 'ok' }).level, 'yellow');
  const revoke = '0x095ea7b3' + pad(B) + uint(0n);
  assert.equal(risk.assessTxRisk({ to: A, data: revoke, simulation: 'ok' }).level, 'green');
  assert.equal(risk.decodeCall(exact).spender, B);
});
test('setApprovalForAll true is red, false is green', () => {
  const on = '0xa22cb465' + pad(B) + uint(1n);
  const off = '0xa22cb465' + pad(B) + uint(0n);
  assert.equal(risk.assessTxRisk({ to: A, data: on }).level, 'red');
  assert.equal(risk.assessTxRisk({ to: A, data: off, simulation: 'ok' }).level, 'green');
});
test('permit typed data: unlimited red, limited yellow', () => {
  const mk = (value) => ({ primaryType: 'Permit', message: { spender: B, value: String(value), deadline: '9999999999' } });
  assert.equal(risk.assessTxRisk({ method: 'eth_signTypedData_v4', typedData: mk((1n << 256n) - 1n) }).level, 'red');
  assert.equal(risk.assessTxRisk({ method: 'eth_signTypedData_v4', typedData: mk(1000n) }).level, 'yellow');
});
test('transferFrom from someone else, contract creation, chain mismatch, eth_sign are red', () => {
  const tf = '0x23b872dd' + pad(B) + pad(A) + uint(5n);
  assert.equal(risk.assessTxRisk({ from: A, to: B, data: tf }).level, 'red');
  assert.equal(risk.assessTxRisk({ to: null, data: '0x60806040' }).level, 'red');
  assert.equal(risk.assessTxRisk({ to: A, chainId: 1, expectedChainId: 137 }).level, 'red');
  assert.equal(risk.assessTxRisk({ method: 'eth_sign' }).level, 'red');
});
test('address poisoning lookalike is red, first-time recipient yellow, known recipient green', () => {
  const known = '0xabcd000000000000000000000000000000001234';
  const lookalike = '0xabcd999999999999999999999999999999991234';
  assert.equal(risk.isLookalike(lookalike, [known]), known);
  assert.equal(risk.assessTxRisk({ to: lookalike, knownAddresses: [known] }).level, 'red');
  assert.equal(risk.assessTxRisk({ to: B, knownAddresses: [known] }).level, 'yellow');
  assert.equal(risk.assessTxRisk({ to: known, knownAddresses: [known], simulation: 'ok' }).level, 'green');
});
test('unknown contract call and unavailable simulation are labelled unknown (yellow)', () => {
  const r = risk.assessTxRisk({ to: A, data: '0xdeadbeef' + uint(1n), simulation: 'unknown' });
  assert.equal(r.level, 'yellow');
  assert.ok(r.findings.some((f) => /unknown/i.test(f.title + f.detail)));
});
test('simulation revert is red; testnet does not hide red', () => {
  assert.equal(risk.assessTxRisk({ to: A, simulation: 'revert', simulationDetail: 'execution reverted' }).level, 'red');
  const unlimited = '0x095ea7b3' + pad(B) + 'f'.repeat(64);
  assert.equal(risk.assessTxRisk({ to: A, data: unlimited, isTestnet: true }).level, 'red');
});
test('value plus data is yellow; plain known transfer with ok simulation is green', () => {
  const transfer = '0xa9059cbb' + pad(B) + uint(10n);
  assert.equal(risk.assessTxRisk({ to: A, valueWei: '1000', data: transfer, simulation: 'ok' }).level, 'yellow');
  assert.equal(risk.assessTxRisk({ to: B, valueWei: '1000', knownAddresses: [B], simulation: 'ok' }).level, 'green');
});
