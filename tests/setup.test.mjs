import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { detect, install, workerName } from '../setup.mjs';
import { answers, html, project } from './helpers.mjs';

const configFor = (t, files) => detect(project(t, files).dir).config;

test('recognises an Expo app', (t) => {
  const c = configFor(t, { 'package.json': { dependencies: { expo: '~58.0.0' }, devDependencies: { typescript: '6' } }, 'tsconfig.json': '{}', 'package-lock.json': '{}' });
  assert.equal(c.build, 'npx expo export -p web --output-dir dist');
  assert.equal(c.output, 'dist');
  assert.equal(c.singlePage, true);
  assert.equal(c.install, 'npm ci');
  assert.deepEqual(c.checks, ['npx tsc --noEmit']);
});

test('recognises a Vite app and its own scripts', (t) => {
  const c = configFor(t, { 'package.json': { scripts: { build: 'vite build', typecheck: 'tsc', lint: 'eslint .', test: 'vitest' }, devDependencies: { vite: '6', eslint: '9' } }, 'pnpm-lock.yaml': '' });
  assert.equal(c.build, 'npm run build');
  assert.equal(c.output, 'dist');
  assert.equal(c.singlePage, true);
  assert.match(c.install, /pnpm install --frozen-lockfile/);
  assert.deepEqual(c.checks, ['npm run typecheck', 'npm run lint', 'npm test']);
});

test('recognises Next.js and says when it cannot be previewed yet', (t) => {
  const pkg = { scripts: { build: 'next build' }, dependencies: { next: '15' } };
  const missing = detect(project(t, { 'package.json': pkg }).dir);
  assert.equal(missing.config.output, 'out');
  assert.equal(missing.config.singlePage, false);
  assert.match(missing.notes.join(' '), /output: 'export'/);
  const ready = detect(project(t, { 'package.json': pkg, 'next.config.mjs': "export default { output: 'export' }" }).dir);
  assert.doesNotMatch(ready.notes.join(' '), /output: 'export'/);
});

test('recognises plain HTML', (t) => {
  const c = configFor(t, html);
  assert.equal(c.build, '');
  assert.equal(c.output, '.');
  assert.equal(c.install, '');
  assert.deepEqual(c.checks, []);
});

test("ignores npm's placeholder test", (t) => {
  const c = configFor(t, { 'package.json': { scripts: { test: 'echo "Error: no test specified" && exit 1' } }, ...html });
  assert.deepEqual(c.checks, []);
});

test('preview names are always valid and short', () => {
  assert.equal(workerName('Visit Qatar!', 'x'), 'visit-qatar-preview');
  assert.equal(workerName('الرئيسية', 'my-folder'), 'my-folder-preview');
  assert.equal(workerName('الرئيسية', 'مجلد'), 'project-preview');
  assert.equal(workerName('2026 Site', 'x'), 'p-2026-site-preview');
  assert.ok(`pr-99999-${workerName('a very long project name that keeps going on and on for ever', 'x')}`.length <= 63);
});

test('adds everything, with nothing left to fill in by hand', async (t) => {
  const p = project(t, html);
  const { config } = detect(p.dir);
  const r = await install(p.dir, { ...config, name: 'Say "Hi" & <Go>' }, answers(false));
  for (const f of ['workflow/config.json', 'workflow/owners.md', 'workflow/kickoff.md', 'workflow/guide.md', 'workflow/claude.md', 'workflow/previews.md', 'workflow/githooks/pre-push', 'workflow/preview/src/index.js', 'workflow/preview/wrangler.jsonc', 'workflow/preview/package-lock.json', 'workflow/preview/.gitignore', 'workflow/scripts/flow.mjs', 'workflow/scripts/run.mjs', '.claude/skills/start/SKILL.md', '.claude/skills/share/SKILL.md', '.claude/skills/finish/SKILL.md', '.github/workflows/pull-request.yml', '.github/workflows/preview-cleanup.yml', 'CLAUDE.md']) {
    assert.ok(existsSync(join(p.dir, f)), f);
    assert.doesNotMatch(p.read(f), /__[A-Z_]+__/, f);
  }
  assert.ok(statSync(join(p.dir, 'workflow/githooks/pre-push')).mode & 0o100);
  assert.equal(p.git('config', 'core.hooksPath'), 'workflow/githooks');
  assert.ok(r.created.length > 15);
});

test('running it twice changes nothing', async (t) => {
  const p = project(t, { ...html, 'package.json': { name: 'x' } });
  const { config } = detect(p.dir);
  await install(p.dir, config, answers(false));
  p.git('add', '-A');
  p.git('commit', '-qm', 'kit');
  const again = await install(p.dir, detect(p.dir).config, { replace: async (f) => assert.fail(`asked about ${f}`), approve: async () => assert.fail('asked') });
  assert.deepEqual(again.created, []);
  assert.equal(p.git('status', '--porcelain'), '');
});

test("never touches the team's own pages, and keeps the settings", async (t) => {
  const p = project(t, html);
  await install(p.dir, { ...detect(p.dir).config, name: 'First' }, answers(false));
  p.write('workflow/owners.md', 'ours');
  p.write('workflow/kickoff.md', 'ours too');
  assert.equal(detect(p.dir).config.name, 'First');
  await install(p.dir, detect(p.dir).config, answers(true));
  assert.equal(p.read('workflow/owners.md'), 'ours');
  assert.equal(p.read('workflow/kickoff.md'), 'ours too');
});

test('asks before replacing a file that differs, and keeps it on a no', async (t) => {
  const p = project(t, { ...html, '.github/workflows/pull-request.yml': 'mine' });
  const { config } = detect(p.dir);
  const no = await install(p.dir, config, answers(false));
  assert.deepEqual(no.kept, ['.github/workflows/pull-request.yml']);
  assert.equal(p.read('.github/workflows/pull-request.yml'), 'mine');
  await install(p.dir, config, answers(true));
  assert.notEqual(p.read('.github/workflows/pull-request.yml'), 'mine');
});

test('adds one line to an existing CLAUDE.md and keeps the rest', async (t) => {
  const p = project(t, { ...html, 'CLAUDE.md': '# Ours\nKeep this' });
  const { config } = detect(p.dir);
  await install(p.dir, config, answers(false));
  await install(p.dir, config, answers(false));
  assert.equal(p.read('CLAUDE.md'), '# Ours\nKeep this\n\n@workflow/claude.md\n');
});

test('leaves existing files alone when the additions are declined', async (t) => {
  const p = project(t, { ...html, 'CLAUDE.md': 'x', 'package.json': '{"name":"x"}' });
  const r = await install(p.dir, detect(p.dir).config, { replace: async () => false, approve: async () => false });
  assert.equal(p.read('CLAUDE.md'), 'x');
  assert.equal(p.read('package.json'), '{"name":"x"}');
  assert.match(r.todo.join('\n'), /CLAUDE\.md/);
});

test('turns on the push reminder for everyone, without breaking an existing setup', async (t) => {
  const fresh = project(t, { ...html, 'package.json': '{\n    "name": "x"\n}\n' });
  await install(fresh.dir, detect(fresh.dir).config, answers(false));
  assert.match(JSON.parse(fresh.read('package.json')).scripts.prepare, /core\.hooksPath workflow\/githooks/);
  assert.match(fresh.read('package.json'), /^ {4}"name"/m);

  const husky = project(t, { ...html, 'package.json': { scripts: { prepare: 'husky' } } });
  husky.git('config', 'core.hooksPath', '.husky/_');
  const r = await install(husky.dir, detect(husky.dir).config, answers(true));
  assert.equal(JSON.parse(husky.read('package.json')).scripts.prepare, 'husky');
  assert.equal(husky.git('config', 'core.hooksPath'), '.husky/_');
  assert.match(r.todo.join('\n'), /pre-push/);
});

test('refuses a folder that is not the top of a git project', async (t) => {
  const p = project(t, { 'sub/index.html': 'x' });
  await assert.rejects(install(join(p.dir, 'sub'), detect(join(p.dir, 'sub')).config, answers(false)), /git/);
  assert.deepEqual(readdirSync(join(p.dir, 'sub')), ['index.html']);
  assert.equal(readFileSync(join(p.dir, 'sub/index.html'), 'utf8'), 'x');
});

test('asks its questions, and changes nothing if they are not all answered', (t) => {
  const run = (p, input) => spawnSync('node', [new URL('../setup.mjs', import.meta.url).pathname, p.dir], { input, encoding: 'utf8' });
  const p = project(t, { ...html, 'CLAUDE.md': 'x' });
  assert.equal(run(p, 'My Site\nEnglish, Arabic\n').status, 1);
  assert.ok(!existsSync(join(p.dir, 'workflow')));
  assert.equal(run(p, 'My Site\nmy-site-2\nEnglish, Arabic\n\n\n\n\ny\n').status, 0);
  assert.match(p.read('workflow/guide.md'), /in English and Arabic/);
  assert.match(p.read('workflow/preview/wrangler.jsonc'), /"my-site-2-preview"/);
  assert.match(p.read('CLAUDE.md'), /@workflow/);
});

test('chooses checks that really check something', (t) => {
  const checks = (files) => configFor(t, files).checks;
  const ts = { typescript: '6' };
  assert.deepEqual(checks({ 'package.json': { dependencies: { next: '^16.5.3' }, devDependencies: ts }, 'tsconfig.json': '{}' }), ['npx next typegen && npx tsc --noEmit']);
  assert.deepEqual(checks({ 'package.json': { dependencies: { next: '15.5.1' }, devDependencies: ts }, 'tsconfig.json': '{}' }), ['npx next typegen && npx tsc --noEmit']);
  assert.deepEqual(checks({ 'package.json': { dependencies: { next: '^15.2.0' }, devDependencies: ts }, 'tsconfig.json': '{}' }), ['npx tsc --noEmit']);
  // a tsconfig that only points at others checks nothing by itself
  assert.deepEqual(checks({ 'package.json': { devDependencies: { vite: '7', ...ts } }, 'tsconfig.json': '{ "files": [], "references": [{ "path": "./a.json" }] }' }), ['npx tsc -b']);
  assert.deepEqual(checks({ 'package.json': { scripts: { lint: 'oxlint' }, devDependencies: { vite: '7' } } }), ['npm run lint']);
  assert.deepEqual(checks({ 'package.json': { scripts: { lint: 'next lint' }, dependencies: { next: '16' } } }), []);
});

test('keeps hooks that are already working', async (t) => {
  const own = project(t, { ...html, 'package.json': { name: 'x' } });
  own.write('.git/hooks/pre-push', '#!/bin/sh');
  chmodSync(join(own.dir, '.git/hooks/pre-push'), 0o755);
  const lfs = project(t, { ...html, 'package.json': { name: 'x' }, '.gitattributes': '*.psd filter=lfs diff=lfs merge=lfs -text' });
  for (const p of [own, lfs]) {
    const r = await install(p.dir, detect(p.dir).config, answers(true));
    assert.throws(() => p.git('config', '--local', 'core.hooksPath'));
    assert.equal(JSON.parse(p.read('package.json')).scripts, undefined);
    assert.match(r.todo.join('\n'), /pre-push/);
  }
});

test('does not take a work branch for the shared one', (t) => {
  const p = project(t, html);
  p.git('add', '-A');
  p.git('commit', '-qm', 'x');
  p.git('branch', '-m', 'master');
  p.git('switch', '-qc', 'sam/hero');
  assert.equal(detect(p.dir).config.mainBranch, 'master');
});

test('says when git would leave the commands out', async (t) => {
  const p = project(t, { ...html, '.gitignore': '.claude/\n' });
  const r = await install(p.dir, detect(p.dir).config, answers(true));
  assert.match(r.todo.join('\n'), /\.gitignore.*\.claude\/skills\/start/s);
});

test('never writes through a link or over a file in the way', async (t) => {
  const elsewhere = project(t, { 'CLAUDE.md': 'mine', 'skills/x': '' });
  const p = project(t, html);
  symlinkSync(join(elsewhere.dir, 'CLAUDE.md'), join(p.dir, 'CLAUDE.md'));
  symlinkSync(elsewhere.dir, join(p.dir, '.claude'));
  p.write('.github', 'a file, not a folder');
  const r = await install(p.dir, detect(p.dir).config, answers(true));
  assert.equal(elsewhere.read('CLAUDE.md'), 'mine');
  assert.deepEqual(readdirSync(join(elsewhere.dir, 'skills')), ['x']);
  assert.match(r.todo.join('\n'), /CLAUDE\.md/);
  assert.match(r.todo.join('\n'), /\.claude\/skills\/start/);
  assert.match(r.todo.join('\n'), /\.github\/workflows/);
  assert.ok(existsSync(join(p.dir, 'workflow/guide.md')));
});

test('changes package.json by one line and names a broken one', async (t) => {
  const text = '{\n  "name": "x",\n  "files": ["a", "b"],\n  "scripts": {\n    "dev": "vite"\n  }\n}\n';
  const p = project(t, { ...html, 'package.json': text });
  await install(p.dir, detect(p.dir).config, answers(true));
  const lines = p.read('package.json').split('\n');
  assert.equal(lines.filter((l) => !text.split('\n').includes(l)).length, 1);
  assert.throws(() => detect(project(t, { 'package.json': '{ oops' }).dir), /package\.json/);
});

test('newer Yarn is turned on before it is used', (t) => {
  assert.equal(configFor(t, { 'package.json': { packageManager: 'yarn@4.5.0' }, 'yarn.lock': '' }).install, 'corepack enable && yarn install --immutable');
});
