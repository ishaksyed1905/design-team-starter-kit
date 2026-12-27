import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { detect, install } from '../setup.mjs';
import { answers, html, project } from './helpers.mjs';

async function ready(t, files = html, change = {}) {
  const p = project(t, files);
  await install(p.dir, { ...detect(p.dir).config, ...change }, answers(false));
  p.git('add', '-A');
  p.git('commit', '-qm', 'start');
  const node = (script, ...args) => spawnSync('node', [join(p.dir, 'workflow/scripts', script), ...args], { cwd: p.dir, encoding: 'utf8' });
  return { ...p, node, load: (path) => import(pathToFileURL(join(p.dir, path)).href) };
}

// ---- names, owners, overlaps, approvals

let flow;
before(async () => { flow = await import('../kit/workflow/scripts/flow.mjs'); });

test('branch names suit any title and never reuse a taken one', () => {
  assert.equal(flow.branchName('sam', 'Home hero!', '2026-12-28', []), 'sam/home-hero');
  assert.equal(flow.branchName('sam', 'الرئيسية', '2026-12-28', []), 'sam/work-2026-12-28');
  assert.equal(flow.branchName('sam', 'Home hero', '2026-12-28', ['sam/home-hero', 'sam/home-hero-2']), 'sam/home-hero-3');
  assert.doesNotMatch(flow.branchName('a', 'one two three four five six seven eight nine ten', 'd', []), /-$/);
});

const owners = [
  { screen: 'Home', owner: 'sam', files: ['src/home/'] },
  { screen: 'My trips', owner: 'maya', files: ['src/trips/', 'src/Trip.tsx'] },
  { screen: 'الرئيسية', owner: 'sama', files: [] },
];

test('reads the owners table, skipping empty and example rows', () => {
  const md = '# Owners\n\n| Screen | Owner | Files |\n|---|---|---|\n| Home | @sam | `src/home/` |\n| My trips | maya | src/trips/, `src/Trip.tsx` |\n| _Example_ | _name_ | _src/x/_ |\n| Pass | | |\n';
  assert.deepEqual(flow.parseOwners(md), owners.slice(0, 2));
});

test('finds the owner from a plain description', () => {
  assert.deepEqual(flow.ownersFor('home hero', owners).map((o) => o.owner), ['sam']);
  assert.deepEqual(flow.ownersFor('new card for My Trips', owners).map((o) => o.owner), ['maya']);
  assert.deepEqual(flow.ownersFor('homework page', owners), []);
  assert.deepEqual(flow.ownersFor('تحسين الرئيسية', owners).map((o) => o.owner), ['sama']);
});

test("lists changes to other people's screens", () => {
  assert.deepEqual(flow.othersScreens(['src/home/Hero.tsx', 'src/Trip.tsx', 'src/homes/x.ts', 'a.md'], owners, 'Sam'), [
    { screen: 'My trips', owner: 'maya', files: ['src/Trip.tsx'] },
  ]);
});

test('overlaps lists only files both sides change', () => {
  const pr = { number: 1, files: ['a.ts', 'b.ts'] };
  assert.deepEqual(flow.overlaps(['b.ts'], [pr]), [{ number: 1, files: ['b.ts'] }]);
  assert.deepEqual(flow.overlaps(['c.ts'], [pr]), []);
});

test('an open pull request is the current one, a merged one only if this branch still holds some of its work', () => {
  const merged = { number: 5, state: 'MERGED', commits: ['a', 'b', 'c'] };
  const open = { number: 9, state: 'OPEN', commits: ['d'] };
  assert.equal(flow.currentPr([merged, open], () => true).number, 9);
  assert.deepEqual(flow.currentPr([merged], (c) => c !== 'c'), { ...merged, held: 'b' }); // c was added online and never downloaded
  assert.equal(flow.currentPr([merged], () => false), null); // a new branch that reuses the name
  assert.equal(flow.currentPr([{ number: 4, state: 'CLOSED', commits: ['x'] }], () => true), null);
});

/** Sam's banner was squashed into main, then a teammate removed it. Sam is still on the old branch. */
async function finishedBranch(t) {
  const p = await ready(t, { ...html, 'home.txt': 'plain\n' });
  const save = (path, text) => { p.write(path, text); p.git('add', path); p.git('commit', '-qm', `${path}: ${text}`); };
  p.git('switch', '-qc', 'sam/home');
  save('home.txt', 'banner\n');
  const old = p.git('rev-parse', 'HEAD');
  p.git('switch', '-q', 'main');
  p.write('home.txt', 'banner\n');
  p.git('commit', '-qam', 'Banner (#5)'); // the squash: same change, different commit
  save('home.txt', 'plain\n');
  p.git('update-ref', 'refs/remotes/origin/main', 'main');
  p.git('switch', '-q', 'sam/home');
  writeFileSync(join(p.dir, '.git/gh'), `#!/bin/sh\necho '[{"number":5,"state":"MERGED","url":"u","headRefOid":"${old}","commits":[{"oid":"${old}"}]}]'\n`);
  chmodSync(join(p.dir, '.git/gh'), 0o755);
  const cmd = (...args) => spawnSync('node', ['workflow/scripts/flow.mjs', ...args], { cwd: p.dir, encoding: 'utf8', env: { ...process.env, PATH: `${join(p.dir, '.git')}:${process.env.PATH}` } });
  return { ...p, save, cmd };
}

test('a reused branch name is not mistaken for finished work', async (t) => {
  const p = await finishedBranch(t);
  assert.equal(p.cmd('pr').stdout.trim(), 'MERGED #5 u');
  p.git('switch', '-qC', 'sam/home', 'main');
  assert.equal(p.cmd('pr').stdout.trim(), 'NONE');
});

test("moving on from a finished branch keeps the teammate's later change", async (t) => {
  const p = await finishedBranch(t);
  p.save('new.txt', 'more\n');
  const before = p.git('rev-parse', 'HEAD');
  const r = p.cmd('move-on', 'sam/more');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(p.git('branch', '--show-current'), 'sam/more');
  assert.equal(p.read('home.txt'), 'plain\n');
  assert.equal(p.read('new.txt'), 'more\n');
  assert.equal(p.git('diff', '--name-only', 'origin/main'), 'new.txt');
  assert.equal(p.git('rev-parse', 'sam/home'), before); // the old branch is still there
});

test('moving on waits for unsaved work to be saved', async (t) => {
  const p = await finishedBranch(t);
  p.write('home.txt', 'unsaved');
  assert.equal(p.cmd('move-on', 'sam/more').status, 1);
  assert.equal(p.read('home.txt'), 'unsaved');
  assert.equal(p.git('branch', '--show-current'), 'sam/home');
});

test('an approval counts for the latest version, even after a comment', () => {
  const r = (user, state, commit = 'new') => ({ user, state, commit });
  assert.deepEqual(flow.approval([r('a', 'APPROVED'), r('a', 'COMMENTED')], 'new'), { approved: ['a'], blocked: [] });
  assert.deepEqual(flow.approval([r('a', 'APPROVED', 'old')], 'new'), { approved: [], blocked: [] });
  assert.deepEqual(flow.approval([r('a', 'APPROVED'), r('b', 'CHANGES_REQUESTED', 'old')], 'new'), { approved: ['a'], blocked: ['b'] });
  assert.deepEqual(flow.approval([r('a', 'CHANGES_REQUESTED', 'old'), r('a', 'APPROVED')], 'new'), { approved: ['a'], blocked: [] });
  assert.deepEqual(flow.approval([r('a', 'APPROVED'), r('a', 'DISMISSED')], 'new'), { approved: [], blocked: [] });
});

test('tidy-main resets main only when nothing would be lost', async (t) => {
  const p = await ready(t);
  p.git('update-ref', 'refs/remotes/origin/main', 'main');
  p.write('index.html', 'not uploaded');
  p.git('commit', '-qam', 'local');
  const local = p.git('rev-parse', 'main');
  assert.equal(p.node('flow.mjs', 'tidy-main').status, 1); // on main
  p.git('switch', '-q', '--no-track', '-c', 'me/a', 'origin/main');
  assert.equal(p.node('flow.mjs', 'tidy-main').status, 1); // does not hold the commit
  assert.equal(p.git('rev-parse', 'main'), local);
  p.git('switch', '-q', '-c', 'me/b', 'main');
  assert.equal(p.node('flow.mjs', 'tidy-main').status, 0);
  assert.equal(p.git('rev-parse', 'main'), p.git('rev-parse', 'origin/main'));
  assert.equal(p.git('rev-parse', 'me/b'), local);
});

// ---- building and checking

test('plain HTML publishes the site and nothing private', async (t) => {
  const p = await ready(t, { ...html, 'صور/a.txt': 'x', 'css/a.css': 'x', '.env': 'SECRET', 'README.md': 'x', 'package.json': '{}' });
  p.write('untracked.txt', 'x');
  const r = p.node('run.mjs', 'build');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(join(p.dir, 'workflow/preview/dist')).sort(), ['css', 'index.html', 'صور'].sort());
});

test('a site that was never saved in git is not called ready', async (t) => {
  const p = await ready(t, html);
  p.git('rm', '-q', '--cached', 'index.html');
  const r = p.node('run.mjs', 'build');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /git add/);
});

test('a plain subfolder is filtered in the same way', async (t) => {
  const p = await ready(t, { 'site/index.html': 'x', 'site/a.css': 'x', 'site/.env': 'S', 'site/Brief.MD': 'x', 'other.txt': 'x' }, { output: 'site' });
  assert.equal(p.node('run.mjs', 'build').status, 0);
  assert.deepEqual(readdirSync(join(p.dir, 'workflow/preview/dist')).sort(), ['a.css', 'index.html']);
});

test('a built project publishes its output folder, fresh each time', async (t) => {
  const p = await ready(t, { 'package.json': '{}', 'make.mjs': "import fs from 'node:fs'; fs.mkdirSync('out/a',{recursive:true}); fs.writeFileSync('out/index.html','x'); fs.writeFileSync('out/a/b.js','x')" }, { build: 'node make.mjs', output: 'out' });
  assert.equal(p.node('run.mjs', 'build').status, 0);
  p.write('workflow/preview/dist/old.js', 'x');
  assert.equal(p.node('run.mjs', 'build').status, 0);
  assert.ok(existsSync(join(p.dir, 'workflow/preview/dist/a/b.js')));
  assert.ok(!existsSync(join(p.dir, 'workflow/preview/dist/old.js')));
});

test('a build problem stops with a clear message', async (t) => {
  const fails = await ready(t, html, { build: 'exit 3', output: 'out' });
  assert.equal(fails.node('run.mjs', 'build').status, 1);
  const empty = await ready(t, html, { build: 'mkdir -p out', output: 'out' });
  assert.match(empty.node('run.mjs', 'build').stderr, /index\.html/);
  const outside = await ready(t, html, { output: '../' });
  assert.match(outside.node('run.mjs', 'build').stderr, /inside the project/);
});

test('checks all run, and one failure fails them', async (t) => {
  const p = await ready(t, html, { checks: ['exit 1', 'echo second-ran'] });
  const r = p.node('run.mjs', 'checks');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /second-ran/);
  assert.equal((await ready(t)).node('run.mjs', 'checks').status, 0);
});

test('checks do not read an old preview build', async (t) => {
  const p = await ready(t, html, { checks: ['test ! -e workflow/preview/dist'] });
  assert.equal(p.node('run.mjs', 'build').status, 0);
  assert.equal(p.node('run.mjs', 'checks').status, 0);
});

// ---- the password page

async function gate(t, name = 'Demo') {
  const p = await ready(t, html, { name });
  const worker = (await p.load('workflow/preview/src/index.js')).default;
  const ASSETS = { fetch: async () => new Response('app', { headers: { 'content-type': 'text/html' } }) };
  const send = (path, env, init) => worker.fetch(new Request(`https://p.test${path}`, init), { ASSETS, ...env });
  const signIn = (path, password, env) => send(path, env, { method: 'POST', body: new URLSearchParams({ password }) });
  return { send, signIn };
}

test('without a password the preview stays closed', async (t) => {
  const { send, signIn } = await gate(t);
  assert.equal((await send('/', {})).status, 503);
  assert.equal((await signIn('/', 'undefined', {})).status, 503);
  assert.equal((await signIn('/', '', { SITE_PASSWORD: '' })).status, 503);
});

test('only the right password opens the preview', async (t) => {
  const { send, signIn } = await gate(t, 'A <b>&"');
  const env = { SITE_PASSWORD: 'pw' };
  const page = await send('/home', env);
  assert.equal(page.status, 401);
  assert.match(await page.text(), /A &lt;b&gt;&amp;&quot;/);
  for (const path of ['/icon-192.png', '/manifest.webmanifest']) assert.equal((await send(path, env)).status, 401);
  assert.match(await (await send('/robots.txt', env)).text(), /Disallow: \//);
  assert.equal((await signIn('/home', 'no', env)).status, 401);
  const ok = await signIn('//evil.test/x', 'pw', env);
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/evil.test/x');
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.equal(await (await send('/home', env, { headers: { cookie } })).text(), 'app');
  assert.equal((await send('/home', { SITE_PASSWORD: 'new' }, { headers: { cookie } })).status, 401);
});

test('removing previews skips missing ones and still reports real failures', async (t) => {
  const p = await ready(t);
  writeFileSync(join(p.dir, 'npx'), '#!/bin/sh\ncase "$5" in pr-1) ;; pr-2) echo "[code: 10025]" >&2; exit 1;; *) echo "Authentication error" >&2; exit 1;; esac\n');
  chmodSync(join(p.dir, 'npx'), 0o755);
  const run = (...n) => spawnSync('sh', [join(p.dir, 'workflow/preview/remove.sh'), ...n], { encoding: 'utf8', env: { ...process.env, PATH: `${p.dir}:${process.env.PATH}` } });
  assert.equal(run('1', '2').status, 0);
  assert.equal(run('3', '1').status, 1);
  assert.match(run('3', '1').stdout, /pr-1: removed/);
});

test('pushes to the shared branch are stopped, whatever it is called', async (t) => {
  const p = await ready(t, html, { mainBranch: 'master' });
  const push = (...refs) => spawnSync('sh', [join(p.dir, 'workflow/githooks/pre-push')], { input: refs.map((r) => `x 1 refs/heads/${r} 2\n`).join(''), encoding: 'utf8' });
  assert.equal(push('a/home', 'master').status, 1);
  assert.match(push('master').stderr, /\/share/);
  assert.equal(push('a/home', 'main', 'master-plan').status, 0);
  // the very first upload of a new project: there is nothing online yet to protect
  const first = spawnSync('sh', [join(p.dir, 'workflow/githooks/pre-push')], { input: `x 1 refs/heads/master ${'0'.repeat(40)}\n`, encoding: 'utf8' });
  assert.equal(first.status, 0);
});

test('a badly pasted key is explained before it is used', async (t) => {
  const p = await ready(t);
  const yml = join(p.dir, '.github/workflows/pull-request.yml');
  const script = execFileSync('ruby', ['-ryaml', '-e', 'puts YAML.load_file(ARGV[0])["jobs"]["preview"]["steps"].find { |s| s["name"] == "Check the Cloudflare key" }&.fetch("run")', yml], { encoding: 'utf8' });
  const run = (key) => spawnSync('bash', ['-e'], { input: script || 'exit 9', encoding: 'utf8', env: { ...process.env, CLOUDFLARE_API_TOKEN: key } });
  const key = 'aB3-_'.repeat(8); // 40 characters, the shortest real key
  assert.equal(run(key).status, 0);
  // an account or token ID has 32, the Global API Key 37
  for (const bad of [` ${key}`, `${key}\nx`, `Bearer ${key}`, 'a'.repeat(32), 'a'.repeat(37)]) {
    const r = run(bad);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /only the key itself/);
  }
});

test('the GitHub files are valid', async (t) => {
  const p = await ready(t);
  for (const f of ['pull-request.yml', 'preview-cleanup.yml']) {
    const jobs = JSON.parse(execFileSync('ruby', ['-ryaml', '-rjson', '-e', 'puts YAML.load_file(ARGV[0])["jobs"].to_json', join(p.dir, '.github/workflows', f)], { encoding: 'utf8' }));
    for (const job of Object.values(jobs)) for (const step of job.steps) {
      if (step.run) assert.equal(spawnSync('bash', ['-n'], { input: step.run }).status, 0, step.name);
    }
  }
});

test('/start turns on the upload reminder by itself, unless the project or person has other hooks', (t) => {
  const flowIn = (p) => execFileSync('node', [join(p.dir, 'workflow/scripts/flow.mjs'), 'reminder'], { cwd: p.dir, encoding: 'utf8' });
  const make = (reminder) => project(t, {
    'workflow/config.json': { mainBranch: 'main', reminder },
    'workflow/scripts/flow.mjs': readFileSync(new URL('../kit/workflow/scripts/flow.mjs', import.meta.url), 'utf8'),
  });
  const hooks = (p) => { try { return p.git('config', 'core.hooksPath'); } catch { return ''; } };
  const on = make(true);
  assert.match(flowIn(on), /reminder is on/);
  assert.equal(hooks(on), 'workflow/githooks');
  assert.equal(flowIn(on), ''); // says it once only
  const off = make(false);
  assert.equal(flowIn(off), '');
  assert.equal(hooks(off), '');
  const other = make(true);
  other.git('config', 'core.hooksPath', 'mine');
  assert.equal(flowIn(other), '');
  assert.equal(hooks(other), 'mine');
  const own = make(true);
  own.write('.git/hooks/pre-commit', '#!/bin/sh\n');
  assert.equal(flowIn(own), '');
  assert.equal(hooks(own), '');
  assert.match(readFileSync(new URL('../kit/.claude/skills/start/SKILL.md', import.meta.url), 'utf8'), /flow\.mjs reminder/);
});
