// The small checks behind /start, /share and /finish. See workflow/guide.md.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** "Home hero!" by sam → "sam/home-hero", or "sam/home-hero-2" if that is taken. */
export function branchName(login, title, date, taken) {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  const base = `${login}/${slug || `work-${date}`}`;
  let name = base;
  for (let n = 2; taken.some((t) => same(t, name)); n++) name = `${base}-${n}`;
  return name;
}

/** The rows of workflow/owners.md that have a screen and an owner. Rows in _italics_ are examples. */
export function parseOwners(markdown) {
  return markdown
    .split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .map((line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()))
    .filter(([screen, owner]) => screen && owner && !/^[-: ]+$/.test(screen) && !/^_.*_$/.test(screen) && !same(screen, 'screen'))
    .map(([screen, owner, files = '']) => ({
      screen,
      owner: owner.replace(/^@/, ''),
      files: files.split(',').map((f) => f.replace(/`/g, '').trim()).filter(Boolean),
    }));
}

/** The owners whose screen name appears, as whole words, in a description. */
export function ownersFor(text, owners) {
  const words = (s) => ` ${s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).join(' ')} `;
  return owners.filter((o) => words(text).includes(words(o.screen)));
}

const belongsTo = (file, owner) => owner.files.some((f) => file === f || file.startsWith(f.endsWith('/') ? f : `${f}/`));

/** The changed files that belong to someone else's screen. */
export function othersScreens(files, owners, me) {
  return owners
    .filter((o) => !same(o.owner, me))
    .map((o) => ({ ...o, files: files.filter((f) => belongsTo(f, o)) }))
    .filter((o) => o.files.length > 0);
}

/** The pull requests that change any of these files, each with only the files in common. */
export function overlaps(files, prs) {
  const mine = new Set(files);
  return prs.map((pr) => ({ ...pr, files: pr.files.filter((f) => mine.has(f)) })).filter((pr) => pr.files.length > 0);
}

/**
 * The pull request to keep using: the open one, else a merged one whose work this branch still holds, else none.
 * `held` is the newest commit of the merged work on this branch. It may not be the last one, if more was added online.
 */
export function currentPr(prs, holds) {
  const open = prs.find((pr) => pr.state === 'OPEN');
  if (open) return open;
  return prs
    .filter((pr) => pr.state === 'MERGED')
    .map((pr) => ({ ...pr, held: pr.commits.findLast(holds) }))
    .find((pr) => pr.held) ?? null;
}

/** Who has approved this exact version, and who still wants changes. Later comments don't undo either. */
export function approval(reviews, head) {
  const latest = new Map();
  for (const r of reviews) if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) latest.set(r.user, r);
  const users = (test) => [...latest.values()].filter(test).map((r) => r.user);
  return {
    approved: users((r) => r.state === 'APPROVED' && r.commit === head),
    blocked: users((r) => r.state === 'CHANGES_REQUESTED'),
  };
}

// ---- the commands

const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
const git = (...args) => run('git', ...args);
const gh = (...args) => run('gh', ...args);
const here = (path) => fileURLToPath(new URL(path, import.meta.url));

const mainBranch = () => JSON.parse(readFileSync(here('../config.json'), 'utf8')).mainBranch;
const owners = () => (existsSync(here('../owners.md')) ? parseOwners(readFileSync(here('../owners.md'), 'utf8')) : []);
const me = () => gh('api', 'user', '--jq', '.login');
const branch = () => git('branch', '--show-current');

function contains(ref, commit) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', commit, ref], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function branchPr() {
  const list = gh('pr', 'list', '--head', branch(), '--state', 'all', '--json', 'number,state,url,headRefOid,commits');
  const prs = JSON.parse(list).map((pr) => ({ ...pr, commits: [...pr.commits.map((c) => c.oid), pr.headRefOid] }));
  // Squashed work never reaches the shared version as the same commits, so finding them here means this is the old branch.
  return currentPr(prs, (commit) => contains('HEAD', commit) && !contains(`origin/${mainBranch()}`, commit));
}

function stop(message) {
  console.error(message);
  process.exitCode = 1;
}

function takenNames() {
  return git('for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes/origin')
    .split('\n')
    .map((ref) => ref.replace(/^refs\/(heads|remotes\/origin)\//, ''));
}

function openPullRequests() {
  const list = gh('pr', 'list', '--limit', '100', '--json', 'number,title,author,files,headRefName');
  return JSON.parse(list)
    .filter((pr) => pr.headRefName !== branch())
    .map((pr) => ({ number: pr.number, title: pr.title, author: pr.author.login, files: pr.files.map((f) => f.path) }));
}

const describe = (pr, login, detail) =>
  `#${pr.number} ${pr.title} (${same(pr.author, login) ? 'yours' : pr.author}): ${detail}`;

function screensOf(files) {
  const known = owners().filter((o) => files.some((f) => belongsTo(f, o))).map((o) => o.screen);
  const rest = files.filter((f) => !owners().some((o) => belongsTo(f, o)));
  return [...known, ...rest.slice(0, 5), ...(rest.length > 5 ? [`and ${rest.length - 5} more files`] : [])].join(', ');
}

const commands = {
  /** Turns on the reminder that stops uploads straight to the shared version, unless other git hooks are in use. */
  reminder() {
    const { reminder } = JSON.parse(readFileSync(here('../config.json'), 'utf8'));
    if (!reminder || spawnSync('git', ['config', 'core.hooksPath']).status === 0) return;
    const folder = resolve(git('rev-parse', '--git-path', 'hooks'));
    if (existsSync(folder) && readdirSync(folder).some((f) => !f.endsWith('.sample') && !f.startsWith('.'))) return;
    git('config', 'core.hooksPath', 'workflow/githooks');
    console.log(`The reminder is on: it stops accidental uploads straight to ${mainBranch()}.`);
  },
  /** Names a new branch. */
  branch(...title) {
    const [login, today] = [me(), new Date().toISOString().slice(0, 10)];
    const first = branchName(login, title.join(' '), today, []);
    const name = branchName(login, title.join(' '), today, takenNames());
    console.log(name);
    if (name !== first) console.log(`(${first} already exists)`);
  },
  /** Says who owns the screen described. */
  owner(...text) {
    const login = me();
    const found = ownersFor(text.join(' '), owners());
    if (!found.length) console.log('No owner is listed for this.');
    for (const o of found) console.log(`${o.screen}: ${same(o.owner, login) ? 'yours' : o.owner}`);
  },
  /** Lists work that is open right now. */
  open() {
    const login = me();
    const prs = openPullRequests();
    if (!prs.length) console.log('There is no other open work.');
    for (const pr of prs) console.log(describe(pr, login, screensOf(pr.files)));
  },
  /** Says where this branch touches other people's screens or open work. */
  overlaps() {
    const login = me();
    const files = git('diff', '--name-only', '-z', `origin/${mainBranch()}...HEAD`).split('\0').filter(Boolean);
    const screens = othersScreens(files, owners(), login);
    const prs = overlaps(files, openPullRequests());
    if (!screens.length && !prs.length) console.log('No overlap with anyone else.');
    for (const o of screens) console.log(`${o.owner} owns ${o.screen}: ${o.files.join(', ')}`);
    for (const pr of prs) console.log(describe(pr, login, pr.files.join(', ')));
  },
  /** The pull request for this branch: OPEN, MERGED or NONE. */
  pr() {
    const pr = branchPr();
    console.log(pr ? `${pr.state} #${pr.number} ${pr.url}` : 'NONE');
  },
  /**
   * Leaves a finished branch: a new branch from the shared version, with only the commits made after the merge.
   * Merging instead would quietly bring back anything teammates have changed since. The old branch stays as it was.
   */
  'move-on'(name) {
    const old = branch();
    const pr = branchPr();
    if (!name || pr?.state !== 'MERGED') return stop('This branch is not finished work, or no new name was given. Nothing was changed.');
    if (git('status', '--porcelain', '--untracked-files=no')) return stop('Save the current changes on this branch first. Nothing was changed.');
    git('switch', '-q', '-c', name);
    if (spawnSync('git', ['rebase', '-q', '--onto', `origin/${mainBranch()}`, pr.held], { stdio: 'inherit' }).status !== 0) {
      return stop(`Someone changed the same lines. ${old} still has everything.`);
    }
    console.log(`Now on ${name}, with only the new work.`);
  },
  /** Who approved the version that is online now. */
  approval() {
    const { number, headRefOid } = JSON.parse(gh('pr', 'view', '--json', 'number,headRefOid'));
    const lines = gh('api', '--paginate', `repos/{owner}/{repo}/pulls/${number}/reviews`, '--jq', '.[] | {user: .user.login, state, commit: .commit_id} | tojson');
    const { approved, blocked } = approval(lines.split('\n').filter(Boolean).map((l) => JSON.parse(l)), headRefOid);
    console.log(`version: ${headRefOid}`);
    console.log(`approved by: ${approved.join(', ') || 'nobody yet'}`);
    console.log(`changes wanted by: ${blocked.join(', ') || 'nobody'}`);
  },
  /** Points the local shared branch back at the online one, but only once this branch holds everything it had. */
  'tidy-main'() {
    const main = mainBranch();
    if (!branch() || branch() === main || !contains('HEAD', main)) {
      return stop(`Left ${main} alone: this branch does not hold everything it has.`);
    }
    git('branch', '-f', main, `origin/${main}`);
    console.log(`${main} matches the shared version again.`);
  },
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [name, ...rest] = process.argv.slice(2);
  if (Object.hasOwn(commands, name ?? '')) commands[name](...rest);
  else {
    console.error(`Use: flow.mjs ${Object.keys(commands).join(' | ')}`);
    process.exitCode = 1;
  }
}
