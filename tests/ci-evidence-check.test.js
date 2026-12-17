import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCiEvidence, selectCiInstaller } from '../tooling/ci-evidence-check.mjs';
const head = 'a'.repeat(40);
test('CI evidence rejects stale phase5', () =>
  assert.throws(
    () =>
      validateCiEvidence({
        head,
        phase5: { status: 'passed', commit: 'b'.repeat(40) },
        playwright: { status: 'passed', commit: head },
      }),
    /stale/i,
  ));
test('CI evidence requires both gates passed', () =>
  assert.throws(
    () =>
      validateCiEvidence({
        head,
        phase5: { status: 'failed', commit: head },
        playwright: { status: 'passed', commit: head },
      }),
    /passed/i,
  ));
test('CI evidence rejects missing installer', () => assert.throws(() => selectCiInstaller([]), /installer not found/i));
