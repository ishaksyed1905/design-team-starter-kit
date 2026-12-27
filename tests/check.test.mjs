import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { html, project } from './helpers.mjs';

/** Runs the checks with stand-ins for the tools, so no real account is touched. */
function check(t, tools, dir) {
  const box = project(t);
  for (const [name, body] of Object.entries(tools)) {
    box.write(`bin/${name}`, `#!/bin/sh\n${body}\n`);
    chmodSync(join(box.dir, 'bin', name), 0o755);
  }
  const args = [new URL('../check.mjs', import.meta.url).pathname, ...(dir ? [dir] : [])];
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', env: { HOME: box.dir, PATH: join(box.dir, 'bin') } });
  assert.equal(r.status, 0, r.stderr);
  return Object.fromEntries(JSON.parse(r.stdout).map((c) => [c.id, c]));
}
const git = 'case "$*" in --version) echo git version 2.50;; "config --global user.name") echo Lee;; "config --global user.email") echo lee@example.test;; *) exit 1;; esac';
const gh = 'case "$*" in "auth status"*) exit 0;; "api user --jq .login") echo lee;; "api user/orgs"*) echo studio;; *) exit 1;; esac';
const cf = `case "$*" in "accounts list") echo '[{"id":"abc123","name":"Studio"}]';; *) exit 1;; esac`;

test('says what is ready, and which accounts are signed in', (t) => {
  const c = check(t, { git, gh, cf });
  for (const id of ['node', 'git', 'github', 'cloudflare']) assert.equal(c[id].ok, true, id);
  assert.match(c.github.found, /lee/);
  assert.match(c.github.found, /studio/);
  assert.match(c.cloudflare.found, /Studio/);
});

test('says how to fix what is missing', (t) => {
  const none = check(t, {});
  for (const id of ['git', 'github', 'cloudflare']) {
    assert.equal(none[id].ok, false, id);
    assert.ok(none[id].fix, id);
  }
  const out = check(t, { git: 'case "$*" in --version) echo git;; *) exit 1;; esac', gh: 'exit 1', cf: 'exit 1' });
  assert.match(out.git.fix, /user\.name/);
  assert.match(out.github.fix, /gh auth login/);
  assert.match(out.cloudflare.fix, /cf auth login/);
});

test('looks at the project folder too, without changing it', (t) => {
  const p = project(t, html);
  const real = { git: `exec ${spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim()} "$@"`, gh, cf };
  const before = check(t, real, p.dir);
  assert.equal(before.repo.ok, true);
  assert.equal(before.online.ok, false);
  p.git('remote', 'add', 'origin', 'https://user:secret@example.test/studio/site.git');
  const after = check(t, real, p.dir);
  assert.equal(after.online.ok, true);
  assert.match(after.online.found, /studio\/site/);
  assert.doesNotMatch(JSON.stringify(after), /secret/);
  assert.equal(p.git('status', '--porcelain'), '?? index.html');
});

test('the skill asks for the name, the people and the accounts', () => {
  const skill = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
  for (const word of ['project called', 'Who is working on it', 'who leads', 'check.mjs', 'GitHub', 'Cloudflare']) assert.ok(skill.includes(word), word);
  assert.ok(skill.indexOf('check.mjs') < skill.indexOf('--answers'));
});

test("accepts a name set for this project only", (t) => {
  const p = project(t, html);
  const real = `exec ${spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim()} "$@"`;
  assert.equal(check(t, { git: real, gh, cf }, p.dir).git.found, 'Saves work as T');
  assert.equal(check(t, { git: real, gh, cf }).git.ok, false); // without the folder, only the computer's own name counts
});
