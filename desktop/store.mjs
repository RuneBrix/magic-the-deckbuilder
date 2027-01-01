import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { readWorkspaceFile } from '../public/core.js';

export function workspaceStore(directory) {
  const file = path.join(directory, 'workspace.json');
  function read() {
    try { return readFileSync(file, 'utf8'); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }
  }
  function replace(target, value) {
    const temp = target + '.tmp';
    writeFileSync(temp, value, { flush: true, mode: 0o600 });
    const check = readFileSync(temp, 'utf8');
    if (check !== value) throw Error('Incomplete workspace write');
    readWorkspaceFile(JSON.parse(check));
    renameSync(temp, target);
  }
  return {
    read() {
      const current = read();
      if (current !== null) readWorkspaceFile(JSON.parse(current));
      return current;
    },
    save(value) {
      if (typeof value !== 'string') throw Error('Invalid workspace');
      const current = read();
      if (current !== null) replace(file + '.backup', current);
      replace(file, value);
    }
  };
}
