import test from 'node:test';
import assert from 'node:assert/strict';
import { UPDATE_CHECK_INTERVAL_MS } from '../electron/update-policy.mjs';
import { updatePromptKey, shouldShowUpdatePrompt } from '../web/update-prompt.mjs';
test('checks every five minutes', () => assert.equal(UPDATE_CHECK_INTERVAL_MS, 300000));
test('deferring a version does not hide the next version or its downloaded state', () => {
  const v = { phase: 'available', availableVersion: '1.0.3' };
  const dismissed = updatePromptKey(v);
  assert.equal(shouldShowUpdatePrompt(v, dismissed), false);
  assert.equal(shouldShowUpdatePrompt({ ...v, availableVersion: '1.0.4' }, dismissed), true);
  assert.equal(shouldShowUpdatePrompt({ ...v, phase: 'downloaded' }, dismissed), true);
  assert.equal(shouldShowUpdatePrompt({ phase: 'error' }, null), false);
  assert.equal(shouldShowUpdatePrompt({ phase: 'error' }, null, true), true);
  assert.equal(shouldShowUpdatePrompt({ phase: 'current' }, null, true), false);
});
