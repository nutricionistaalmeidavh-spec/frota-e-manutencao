import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

test('Windows installer build never auto-publishes in CI', () => {
  assert.match(pkg.scripts['build:win'], /--publish\s+never/);
});

test('publicacao de release exige acionamento manual na main', async () => {
  const flow = await readFile(new URL('../.github/workflows/entrega-frota-standalone.yml', import.meta.url), 'utf8');
  const triggers = flow.replace(/\r\n/g, '\n').match(/^on:\n([\s\S]*?)\n\S/m)?.[1] ?? '';
  assert.match(triggers, /^  workflow_dispatch:\s*$/m);
  assert.match(triggers, /publish_release:[\s\S]*?default: false/);
  assert.doesNotMatch(triggers, /^  (push|pull_request|schedule|workflow_call|release):/m);
  assert.match(flow.replace(/\r\n/g, '\n'), /standalone-windows:\n    if: github.ref == 'refs\/heads\/main'/);
  assert.match(
    flow.replace(/\r\n/g, '\n'),
    /Publicar GitHub Release para o updater\n        if: github.event_name == 'workflow_dispatch' && inputs.publish_release == true && github.ref == 'refs\/heads\/main'/,
  );
});

test('CI e gates GPS continuam automaticos para mudancas de codigo', async () => {
  for (const file of ['ci-frota-main.yml', 'tracking-linux.yml', 'tracking-runtime.yml']) {
    const flow = await readFile(new URL('../.github/workflows/' + file, import.meta.url), 'utf8');
    const triggers = flow.replace(/\r\n/g, '\n').match(/^on:\n([\s\S]*?)\n\S/m)?.[1] ?? '';
    assert.match(triggers, /^  push:/m);
    assert.match(triggers, /^  pull_request:/m);
    assert.doesNotMatch(flow, /gh release (create|edit)/);
  }
});
