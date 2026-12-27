import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { parseOwners } from '../kit/workflow/scripts/flow.mjs';
import { findScreens } from '../setup.mjs';
import { html, project } from './helpers.mjs';

const setup = (...args) => spawnSync('node', [new URL('../setup.mjs', import.meta.url).pathname, ...args], { encoding: 'utf8' });
const names = (p) => findScreens(p.dir).map((s) => `${s.name}:${s.files}`);
const page = 'export default () => null';

test('--auto sets a project up without asking anything', (t) => {
  const p = project(t, { 'index.html': '<h1>Hi</h1>', 'tickets/index.html': '<h1>Tickets</h1>' });
  p.git('add', '-A');
  p.git('commit', '-qm', 'one');
  const r = setup(p.dir, '--auto');
  assert.equal(r.status, 0, r.stderr);
  assert.match(p.read('workflow/owners.md'), /\| Home \| \| index\.html \|\n\| Tickets \| \| tickets\/ \|/);
  assert.deepEqual(parseOwners(p.read('workflow/owners.md')), []); // it never guesses who owns a screen
  assert.match(p.read('workflow/kickoff.md'), /\*\*Working on it:\*\*\n/);
  assert.match(r.stdout, /Screens found:\n {2}Home\n {2}Tickets/);
  assert.match(r.stdout, /People in the project's history:\n {2}T\n/);
  assert.equal(p.git('log', '--oneline').split('\n').length, 1); // nothing is saved to git
});

test('--auto turns a plain project folder into a git project', (t) => {
  const p = project(t, html);
  rmSync(join(p.dir, '.git'), { recursive: true });
  assert.equal(setup(p.dir, '--auto').status, 0);
  assert.equal(p.git('branch', '--show-current'), 'main');
  assert.ok(existsSync(join(p.dir, 'workflow/kickoff.md')));
});

test('--auto leaves a folder that is not a project alone', (t) => {
  for (const files of [{}, { 'notes.txt': 'hello', 'one/package.json': {} }]) {
    const p = project(t, files);
    rmSync(join(p.dir, '.git'), { recursive: true });
    const r = setup(p.dir, '--auto');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /doesn't look like a project yet/);
    assert.ok(!existsSync(join(p.dir, '.git')) && !existsSync(join(p.dir, 'workflow')));
  }
});

test('--auto does not start a second git project inside another', (t) => {
  const p = project(t, { 'app/index.html': 'hi' });
  assert.equal(setup(join(p.dir, 'app'), '--auto').status, 1);
  assert.ok(!existsSync(join(p.dir, 'app/.git')) && !existsSync(join(p.dir, 'app/workflow')));
});

test('running --auto again keeps what the team changed', (t) => {
  const p = project(t, html);
  setup(p.dir, '--auto');
  const owners = p.read('workflow/owners.md').replace(/\| Home .*\n/, '');
  p.write('workflow/owners.md', owners);
  assert.equal(setup(p.dir, '--auto').status, 0);
  assert.equal(p.read('workflow/owners.md'), owners);
});

test('answers add owners to the screens it found, but never change one', (t) => {
  const p = project(t, { 'index.html': 'x', 'map.html': 'x' });
  setup(p.dir, '--auto');
  const box = project(t, { 'a.json': { screens: [{ name: 'home', owner: '@sam' }] }, 'b.json': { screens: [{ name: 'Home', owner: 'lee' }, { name: 'Map', owner: 'kim', files: 'other/' }] } });
  for (const f of ['a.json', 'b.json']) assert.equal(setup(p.dir, '--answers', join(box.dir, f)).status, 0);
  assert.match(p.read('workflow/owners.md'), /\| Home \| sam \| index\.html \|\n\| Map \| kim \| map\.html \|/);
});

test('finds screens in each kind of project', (t) => {
  assert.deepEqual(names(project(t, { 'package.json': { dependencies: { next: '15' } }, 'app/page.tsx': page, 'app/(shop)/my-trips/page.tsx': page, 'app/trips/[id]/page.tsx': page, 'app/api/route.ts': page, 'app/layout.tsx': page })), ['Home:app/page.tsx', 'My trips:app/(shop)/my-trips/', 'Trips detail:app/trips/[id]/']);
  assert.deepEqual(names(project(t, { 'package.json': { dependencies: { next: '15' } }, 'pages/index.js': page, 'pages/_app.js': page, 'pages/about.js': page, 'pages/api/x.js': page })), ['Home:pages/index.js', 'About:pages/about.js']);
  assert.deepEqual(names(project(t, { 'package.json': { dependencies: { expo: '54', 'expo-router': '6' } }, 'app/_layout.tsx': page, 'app/(tabs)/index.tsx': page, 'app/(tabs)/tickets.tsx': page, 'app/+not-found.tsx': page })), ['Home:app/(tabs)/index.tsx', 'Tickets:app/(tabs)/tickets.tsx']);
  assert.deepEqual(names(project(t, { 'package.json': { dependencies: { vite: '7' } }, 'index.html': 'x', 'src/screens/HomeScreen.tsx': page, 'src/screens/MyTrips.tsx': page, 'src/screens/MyTrips.test.tsx': page })), ['Home:src/screens/HomeScreen.tsx', 'My trips:src/screens/MyTrips.tsx']);
  assert.deepEqual(names(project(t, { 'package.json': { dependencies: { vite: '7' } }, 'index.html': 'x', 'src/App.tsx': page })), []);
});

test('the skill works from wherever it is installed, and sets up before it asks', () => {
  const skill = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
  assert.match(skill, /^---\nname: setup-project\n/);
  assert.doesNotMatch(skill, /~\/research/);
  assert.ok(skill.indexOf('--auto') > 0 && skill.indexOf('--auto') < skill.indexOf('--answers'));
  assert.match(skill, /Never invite/);
});
