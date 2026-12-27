import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** A throwaway project with these files, in its own git repo. */
export function project(t, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim();
  const write = (path, content) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.test');
  for (const [path, content] of Object.entries(files)) write(path, content);
  return { dir, git, write, read: (path) => readFileSync(join(dir, path), 'utf8') };
}

export const html = { 'index.html': '<h1>Hi</h1>' };
export const answers = (yes) => ({ replace: async () => yes, approve: async () => true });
