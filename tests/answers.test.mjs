import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { parseOwners } from '../kit/workflow/scripts/flow.mjs';
import { html, project } from './helpers.mjs';

const setup = (...args) => spawnSync('node', [new URL('../setup.mjs', import.meta.url).pathname, ...args], { encoding: 'utf8' });
const full = {
  name: 'Museum Guide', people: 'Lee (lead), Sam, Kim', languages: ['English', 'Arabic'], audience: 'Families', goal: 'Plan a visit', firstShow: 'Home, on Thursday',
  sharedOwner: '@sam', screens: [{ name: 'Home', owner: 'lee', files: 'src/home/' }, { name: 'Map | list', owner: '' }],
  reviews: 'Lee and Sam swap', designFiles: 'Figma', chat: 'Slack',
};
function withAnswers(t, p, given) {
  const box = project(t, { 'answers.json': given });
  return setup(p.dir, '--answers', join(box.dir, 'answers.json'));
}

test('--detect reports what it found and changes nothing', (t) => {
  const p = project(t, html);
  const r = setup(p.dir, '--detect');
  assert.equal(r.status, 0);
  const found = JSON.parse(r.stdout);
  assert.equal(found.config.output, '.');
  assert.equal(found.alreadySetUp, false);
  assert.ok(!existsSync(join(p.dir, 'workflow')));
});

test('answers fill in the settings, the kickoff page and the owners', (t) => {
  const p = project(t, html);
  const r = withAnswers(t, p, full);
  assert.equal(r.status, 0, r.stderr);
  const config = JSON.parse(p.read('workflow/config.json'));
  assert.equal(config.previewName, 'museum-guide-preview');
  assert.deepEqual(config.languages, ['English', 'Arabic']);
  assert.equal(config.audience, undefined);
  const kickoff = p.read('workflow/kickoff.md');
  for (const line of ['**Working on it:** Lee (lead), Sam, Kim', '**For whom:** Families', '**What they should be able to do:** Plan a visit', '**First thing we need to show, and when:** Home, on Thursday', 'previews: Lee and Sam swap', '**Design files:** Figma', '**Team chat:** Slack']) assert.ok(kickoff.includes(line), line);
  const owners = parseOwners(p.read('workflow/owners.md'));
  assert.deepEqual(owners.map((o) => [o.screen, o.owner]), [['Shared parts', 'sam'], ['Home', 'lee']]);
  assert.match(p.read('workflow/owners.md'), /\| Map \/ list \| \| \|/);
  assert.doesNotMatch(p.read('workflow/owners.md'), /_Example/);
});

test('skipped questions stay blank for later', (t) => {
  const p = project(t, html);
  assert.equal(withAnswers(t, p, { name: 'Tiny' }).status, 0);
  assert.match(p.read('workflow/kickoff.md'), /\*\*For whom:\*\*\n/);
  assert.match(p.read('workflow/owners.md'), /_Example: Home_/);
});

test('answers never replace what the team already wrote', (t) => {
  const p = project(t, html);
  withAnswers(t, p, full);
  assert.equal(withAnswers(t, p, { ...full, audience: 'Someone else', screens: [{ name: 'home', owner: 'other' }, { name: 'Tickets', owner: 'kim' }] }).status, 0);
  assert.match(p.read('workflow/kickoff.md'), /For whom:\*\* Families/);
  assert.deepEqual(parseOwners(p.read('workflow/owners.md')).map((o) => `${o.screen}:${o.owner}`), ['Shared parts:sam', 'Home:lee', 'Tickets:kim']);
});

test('bad answers stop before anything is written', (t) => {
  for (const bad of [{ name: 'x', screens: 'Home' }, { nmae: 'x' }, { name: 'x', languages: 'English' }]) {
    const p = project(t, html);
    assert.equal(withAnswers(t, p, bad).status, 1);
    assert.ok(!existsSync(join(p.dir, 'workflow')));
  }
});

test('the skills ask before they do anything', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const skill = read('skill/setup-project/SKILL.md');
  assert.match(skill, /^---\nname: setup-project\n/);
  assert.ok(skill.indexOf('## 1. Ask') < skill.indexOf('--answers'));
  const start = read('kit/.claude/skills/start/SKILL.md');
  assert.match(start, /If at least one screen has an owner, say nothing/); // or it would ask on every start
  assert.ok(start.indexOf('kickoff.md') > 0 && start.indexOf('kickoff.md') < start.indexOf('git fetch'));
});
