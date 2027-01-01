import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { workspaceStore } from '../desktop/store.mjs';
import { workspaceFile } from '../public/core.js';

test('desktop saves survive restart and retain a validated previous version', () => {
  const dir = mkdtempSync(path.join(tmpdir(),'arcana-store-'));
  const store = workspaceStore(dir);
  assert.equal(store.read(), null);
  const first = JSON.stringify(workspaceFile([], []));
  store.save(first);
  assert.throws(() => store.save('{}'));
  assert.equal(store.read(), first);
  store.save(first + '\n');
  assert.equal(workspaceStore(dir).read(), first + '\n');
  assert.equal(readFileSync(path.join(dir,'workspace.json.backup'),'utf8'), first);
});

test('unreadable desktop data blocks replacement', () => {
  const dir = mkdtempSync(path.join(tmpdir(),'arcana-store-'));
  const file = path.join(dir,'workspace.json');
  writeFileSync(file, '{');
  const store = workspaceStore(dir);
  assert.throws(() => store.read());
  assert.throws(() => store.save(JSON.stringify(workspaceFile([], []))));
  assert.equal(readFileSync(file,'utf8'), '{');
});
